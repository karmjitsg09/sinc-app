-- Reports, decisions, warnings, removals, bans, team reports and blocked words, for every role.
begin;
--include admin_setup.inc
delete from public.content_reports;
create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated, service_role;
insert into ids select n, gen_random_uuid() from unnest(array['post','post2','post3','comment','story','channel','msg','other_msg','chat','team_post']) n;
create function pg_temp.i(p_name text) returns uuid language sql as $$ select id from ids where name = p_name $$;
-- Decides like the website does: with a request id.
create function pg_temp.request(p_id uuid default gen_random_uuid()) returns uuid language sql as $$ select set_config('request.headers', jsonb_build_object('x-sinc-admin-login', 'by-the-website', 'x-request-id', p_id)::text, true); select p_id $$;

insert into public.posts (id, user_id, content, image_url) values
  (pg_temp.i('post'), pg_temp.id('member'), 'bad post', 'http://x/storage/v1/object/public/post-media/posts/' || pg_temp.id('member') || '/' || pg_temp.i('post') || '/a.png'),
  -- Points at someone else's private file.
  (pg_temp.i('post2'), pg_temp.id('member'), 'sly post', 'http://x/storage/v1/object/public/post-media/posts/' || pg_temp.id('member2') || '/p/theirs.png'),
  (pg_temp.i('post3'), pg_temp.id('member'), 'third post', 'http://x/storage/v1/object/public/chat-attachments/' || pg_temp.i('chat') || '/' || pg_temp.id('member2') || '/b.png'),
  (pg_temp.i('team_post'), pg_temp.id('moderator'), 'by the team', null);
insert into public.post_comments (id, post_id, user_id, content) values (pg_temp.i('comment'), pg_temp.i('team_post'), pg_temp.id('member'), 'bad comment');
insert into public.updates (id, user_id, category_id, content, media_type) values (pg_temp.i('story'), pg_temp.id('member'), 'general', 'bad story', 'none');
insert into public.domain_messages (id, domain_id, channel_id, user_id, content) values (pg_temp.i('channel'), 'tech', 'general', pg_temp.id('member'), 'bad channel message');
insert into public.conversations (id, type) values (pg_temp.i('chat'), 'direct');
insert into public.conversation_members (conversation_id, user_id) values (pg_temp.i('chat'), pg_temp.id('member')), (pg_temp.i('chat'), pg_temp.id('member2'));
insert into storage.objects (bucket_id, name, owner_id, metadata) values
  ('post-media', 'posts/' || pg_temp.id('member') || '/' || pg_temp.i('post') || '/a.png', pg_temp.id('member')::text, '{"mimetype":"image/png"}'),
  ('post-media', 'posts/' || pg_temp.id('member2') || '/p/theirs.png', pg_temp.id('member2')::text, '{}'),
  ('chat-attachments', pg_temp.i('chat') || '/' || pg_temp.id('member') || '/a.png', pg_temp.id('member')::text, '{}'),
  ('chat-attachments', pg_temp.i('chat') || '/' || pg_temp.id('member2') || '/b.png', pg_temp.id('member2')::text, '{}');
insert into public.messages (id, conversation_id, sender_id, content, attachments) values
  (pg_temp.i('other_msg'), pg_temp.i('chat'), pg_temp.id('member2'), 'a private secret', '[]'),
  (pg_temp.i('msg'), pg_temp.i('chat'), pg_temp.id('member'), 'bad message', jsonb_build_array(jsonb_build_object('path', pg_temp.i('chat') || '/' || pg_temp.id('member') || '/a.png', 'name', 'photo.png', 'mime', 'image/png', 'size', 1)));

create temp table results (k text primary key, v jsonb);
grant all on results to authenticated, service_role;
set local role authenticated;

-- 1. Members report as before, and cannot pose as the team or skip ahead.
do $$
declare who text;
begin
  foreach who in array array['member2','support'] loop
    perform pg_temp.login(who, 'aal1');
    insert into public.content_reports (reporter_id, target_type, target_id, reason, details, origin, raised_by) values (auth.uid(), 'post', pg_temp.i('post'), case who when 'member2' then 'spam' else 'hate' end, 'why ' || who, 'support', auth.uid());
  end loop;
  perform pg_temp.login('member2', 'aal1');
  insert into public.content_reports (reporter_id, target_type, target_id, reason) select auth.uid(), k, pg_temp.i(n), 'harassment'
    from (values ('post','post2'),('post','post3'),('post','team_post'),('comment','comment'),('update','story'),('domain_message','channel'),('message','msg')) v(k, n);
  begin
    insert into public.content_reports (reporter_id, target_type, target_id, reason, origin, raised_by) values (null, 'profile', pg_temp.id('member'), 'spam', 'support', auth.uid());
    assert false, 'a member made a team report';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin assert (select count(*) from public.content_reports where origin = 'member' and raised_by is null and status = 'open' and reporter_id is not null) = 9; end $$;
update public.content_reports set created_at = now() - interval '30 hours' where target_id = pg_temp.i('msg');
set local role authenticated;

-- 2. Who may call what. Nobody without a working team login, and no role beyond its own list.
do $$
declare
  c record; who text; got text; want text;
begin
  for c in select * from (values
    ('select public.admin_reports(''waiting'')', 'owner,moderator'), ('select public.admin_reports(''completed'')', 'owner,moderator'),
    ('select public.admin_report(''post'', pg_temp.i(''post''))', 'owner,moderator'),
    ('select public.admin_open_file(''post'', pg_temp.i(''post''), 0)', 'owner,moderator'),
    ('select public.admin_decide_report(''post'', pg_temp.i(''post''), ''no_violation'', ''a good reason'')', 'owner,moderator'),
    ('select public.admin_decide_report(''post'', pg_temp.i(''post''), ''remove_content'', ''a good reason'')', 'owner,moderator'),
    ('select public.admin_decide_report(''post'', pg_temp.i(''post''), ''warn_member'', ''a good reason'')', 'owner,moderator'),
    ('select public.admin_decide_report(''post'', pg_temp.i(''post''), ''ask_owner'', ''a good reason'')', 'owner,moderator'),
    ('select public.admin_decide_report(''post'', pg_temp.i(''post''), ''suspend_member'', ''a good reason'', false, 30)', 'owner,moderator'),
    ('select public.admin_decide_report(''post'', pg_temp.i(''post''), ''suspend_member'', ''a good reason'', false, 31)', 'owner'),
    ('select public.admin_decide_report(''post'', pg_temp.i(''post''), ''ban_member'', ''a good reason'')', 'owner'),
    ('select public.admin_decide_report(''post'', pg_temp.i(''post''), ''delete_account'', ''a good reason'')', 'owner'),
    ('select public.admin_act_on_member(pg_temp.id(''member''), ''warn_member'', ''a good reason'')', 'owner,moderator'),
    ('select public.admin_act_on_member(pg_temp.id(''member''), ''suspend_member'', ''a good reason'', 3)', 'owner,moderator'),
    ('select public.admin_act_on_member(pg_temp.id(''member''), ''ban_member'', ''a good reason'')', 'owner'),
    ('select public.admin_act_on_member(pg_temp.id(''member''), ''delete_account'', ''a good reason'')', 'owner'),
    ('select public.admin_raise_report(pg_temp.id(''member''), ''spam'', ''a good reason'')', 'owner,moderator,support'),
    ('select public.admin_passed_reports()', 'owner,moderator,support'),
    ('select public.admin_words()', 'owner,moderator'), ('select public.admin_add_word(''zzz test'', ''other'')', 'owner,moderator')) v(sql, roles)
  loop
    foreach who in array array['owner','moderator','support','member','revoked','expired'] loop
      perform pg_temp.login(who);
      begin
        got := pg_temp.code(c.sql);
        raise exception 'undo';
      exception when raise_exception then null; end;
      want := case when who = any (string_to_array(c.roles, ',')) then 'ok' when who in ('owner','moderator','support') then 'not_allowed' else 'not_found' end;
      assert got = want, format('%s: %s got %s, not %s', who, c.sql, got, want);
    end loop;
    perform pg_temp.login('owner', 'aal1');
    assert pg_temp.code(c.sql) = 'not_found', 'an owner without a code: ' || c.sql;
    perform pg_temp.login(null);
    assert pg_temp.code(c.sql) = 'not_found', 'no user: ' || c.sql;
  end loop;
  -- The two that cannot be undone need a code from the last 5 minutes.
  perform pg_temp.login('owner', 'aal2', 301);
  assert pg_temp.code('select public.admin_act_on_member(pg_temp.id(''member''), ''ban_member'', ''a good reason'')') = 'code_needed';
  assert pg_temp.code('select public.admin_act_on_member(pg_temp.id(''member''), ''delete_account'', ''a good reason'')') = 'code_needed';
  assert not has_function_privilege('authenticated', 'public.admin_file_place(text,uuid,integer)', 'execute'), 'only the server learns where a file is';
end $$;

-- 3. The queue: one line per item, oldest first, no reporter anywhere, private messages not quoted.
do $$
declare v jsonb; d jsonb;
begin
  perform pg_temp.login('moderator');
  v := public.admin_reports('waiting');
  assert jsonb_array_length(v->'items') = 8, v->>'items';
  assert v->'items'->0->>'target_type' = 'message' and v->'items'->0->'excerpt' = 'null'::jsonb, 'oldest first, not quoted';
  assert (v->'counts') = '{"waiting": 8, "late": 1, "owner": 0}'::jsonb, v->>'counts';
  assert (select x->>'reports' = '2' and jsonb_array_length(x->'reasons') = 2 from jsonb_array_elements(v->'items') x where x->>'target_id' = pg_temp.i('post')::text), 'grouped';
  assert v::text not like '%t_member2%' and v::text not like '%t_support%' and v::text not like '%reporter%', 'no reporter in the list';
  d := public.admin_report('post', pg_temp.i('post'));
  assert jsonb_array_length(d->'reports') = 2 and d::text not like '%t_member2%' and d::text not like '%t_support%' and d::text not like '%' || pg_temp.id('member2') || '%', 'no reporter in the detail';
  assert d->'content'->'files'->0->>'name' = 'a.png' and d->'content'->>'files' not like '%posts/%', 'the browser gets a number and a name, no path';
  -- Exactly the reported message.
  d := public.admin_report('message', pg_temp.i('msg'));
  assert d->'content'->>'body' = 'bad message' and d::text not like '%a private secret%' and d::text not like '%' || pg_temp.i('chat') || '%', 'only that message';
  assert pg_temp.code('select public.admin_report(''message'', pg_temp.i(''other_msg''))') = 'not_found', 'a message nobody reported stays private';
  assert pg_temp.code('select public.admin_open_file(''message'', pg_temp.i(''other_msg''), 0)') = 'not_found';
  -- A member cannot point the team at someone else's file.
  assert public.admin_report('post', pg_temp.i('post2'))->'content'->'files' = '[]'::jsonb, 'not their folder';
  assert public.admin_report('post', pg_temp.i('post3'))->'content'->'files' = '[]'::jsonb, 'not that bucket';
  -- Opening a private file is logged, and a file that is not there is not found.
  assert pg_temp.code('select public.admin_open_file(''message'', pg_temp.i(''msg''), 0)') = 'ok';
  assert pg_temp.code('select public.admin_open_file(''message'', pg_temp.i(''msg''), 1)') = 'not_found';
  assert (select count(*) from jsonb_array_elements(public.admin_activity(null, 'open_attachment'))) = 1;
end $$;
set local role service_role;
do $$ begin
  assert public.admin_file_place('message', pg_temp.i('msg'), 0)->>'bucket' = 'chat-attachments';
  assert public.admin_file_place('message', pg_temp.i('other_msg'), 0) is null;
end $$;
set local role authenticated;

-- 4. Remove and warn together: all reports on the item close, one notice, one file job, and no double action.
do $$
declare v jsonb; r uuid := gen_random_uuid();
begin
  perform pg_temp.login('moderator'), pg_temp.request(r);
  v := public.admin_decide_report('post', pg_temp.i('post'), 'warn_member', 'Please keep it friendly', true);
  assert (v->>'ok')::boolean and jsonb_array_length(v->'operations') = 1, v::text;
  assert (public.admin_decide_report('post', pg_temp.i('post'), 'warn_member', 'Please keep it friendly', true)->>'ok')::boolean, 'the same request again is fine';
  perform pg_temp.request();
  assert public.admin_decide_report('post', pg_temp.i('post'), 'warn_member', 'Please keep it friendly')->>'message' = 'This was already decided';
  assert public.admin_report('post', pg_temp.i('post'))->>'state' = 'completed';
  assert public.admin_report('post', pg_temp.i('post'))->'removed'->>'body' = 'bad post', 'the text stays for 90 days';
  assert public.admin_reports('completed')->'items'->0->'decisions' = '["remove_content", "warn_member"]'::jsonb, public.admin_reports('completed')::text;
  perform pg_temp.login('member', 'aal1');
  assert (select count(*) from public.my_notices()) = 1 and (select kind || ' ' || content_type || ' ' || message from public.my_notices()) = 'warning post Please keep it friendly';
  perform public.confirm_notice((select id from public.my_notices()));
  assert not exists (select 1 from public.my_notices()), 'shown once';
end $$;
reset role;
do $$ begin
  assert not exists (select 1 from public.posts where id = pg_temp.i('post'));
  assert (select count(*) from public.content_reports where target_id = pg_temp.i('post') and status = 'actioned' and reviewed_at is not null and resolution_note is null) = 2, 'both closed, nothing written where the reporter can read';
  assert (select details->'files'->0->>'path' like 'posts/%/a.png' from public.admin_operations where kind = 'delete_files');
  assert (select count(*) from public.member_notices where user_id = pg_temp.id('member') and read_at is not null) = 1;
  assert (select count(*) from public.admin_log where action in ('remove_content','warn_member') and result = 'done') = 2;
end $$;
set local role authenticated;

-- 5. Every kind of content can be removed; the author loses it, others keep theirs.
do $$
declare k record;
begin
  perform pg_temp.login('moderator');
  for k in select * from (values ('comment','comment'),('update','story'),('domain_message','channel'),('message','msg')) v(t, n) loop
    perform pg_temp.request();
    assert (public.admin_decide_report(k.t, pg_temp.i(k.n), 'remove_content', 'Not allowed on SINC')->>'ok')::boolean, k.t;
  end loop;
  -- Already deleted by the member: say so, change nothing.
  assert public.admin_report('comment', pg_temp.i('comment'))->'content' = 'null'::jsonb;
end $$;
reset role;
do $$ begin
  assert not exists (select 1 from public.post_comments where id = pg_temp.i('comment')) and not exists (select 1 from public.updates where id = pg_temp.i('story')) and not exists (select 1 from public.domain_messages where id = pg_temp.i('channel'));
  assert (select content = '' and attachments = '[]' and deleted_at is not null from public.messages where id = pg_temp.i('msg'));
  assert (select content = 'a private secret' and deleted_at is null from public.messages where id = pg_temp.i('other_msg'));
  assert (select count(*) from public.removed_content where delete_after > now() + interval '89 days') = 5;
end $$;
set local role authenticated;

-- 6. Ask the owner: moves to the owner's list with the note and the name, and only an owner decides then.
do $$
declare v jsonb;
begin
  perform pg_temp.login('moderator'), pg_temp.request();
  assert (public.admin_decide_report('post', pg_temp.i('post2'), 'ask_owner', 'Third time, please ban')->>'ok')::boolean;
  v := public.admin_reports('owner');
  assert v->'items'->0->'asked' = '{"by": "t_moderator", "note": "Third time, please ban"}'::jsonb and v->'counts'->>'owner' = '1', v::text;
  assert pg_temp.code('select public.admin_decide_report(''post'', pg_temp.i(''post2''), ''no_violation'', ''a good reason'')') = 'not_allowed';
  -- About a colleague: a moderator can only ask an owner.
  assert pg_temp.code('select public.admin_decide_report(''post'', pg_temp.i(''team_post''), ''no_violation'', ''a good reason'')') = 'team_protected';
  assert pg_temp.code('select public.admin_decide_report(''post'', pg_temp.i(''team_post''), ''ask_owner'', ''a good reason'')') = 'ok';
  perform pg_temp.login('owner'), pg_temp.request();
  assert pg_temp.code('select public.admin_decide_report(''post'', pg_temp.i(''team_post''), ''suspend_member'', ''a good reason'', false, 3)') = 'team_protected', 'remove them from the team first';
  assert pg_temp.code('select public.admin_decide_report(''post'', pg_temp.i(''team_post''), ''no_violation'', ''a good reason'')') = 'ok';
  -- Remove and suspend, by the owner: now a moderator cannot touch it.
  perform pg_temp.request();
  assert pg_temp.code('select public.admin_decide_report(''post'', pg_temp.i(''post2''), ''suspend_member'', ''Third time this month'', true, 90)') = 'ok';
  perform pg_temp.login('moderator'), pg_temp.request();
  assert pg_temp.code('select public.admin_lift_suspension(pg_temp.id(''member''), ''a good reason'')') = 'not_allowed';
  assert pg_temp.code('select public.admin_act_on_member(pg_temp.id(''member''), ''suspend_member'', ''make it shorter'', 1)') = 'not_allowed';
end $$;

-- 7. Permanent ban and back, with the login work that belongs to each.
do $$
declare v jsonb;
begin
  perform pg_temp.login('owner'), pg_temp.request();
  v := public.admin_act_on_member(pg_temp.id('member'), 'ban_member', 'Threatened another member');
  assert (v->>'ok')::boolean and jsonb_array_length(v->'operations') = 1;
  insert into results values ('ban', v->'operations'->0);
  assert public.admin_act_on_member(pg_temp.id('member'), 'ban_member', 'Threatened another member', null)->>'ok' = 'true', 'same request';
  perform pg_temp.login('member', 'aal1');
  assert (select ends_at is null and reason = 'Threatened another member' from public.my_suspension());
  begin
    insert into public.posts (user_id, content) values (auth.uid(), 'x');
    assert false;
  exception when raise_exception then assert sqlerrm like 'Your account is permanently suspended%', sqlerrm; end;
  perform pg_temp.login('owner'), pg_temp.request();
  assert (public.admin_claim_operation((select (results.v #>> '{}')::uuid from results where k = 'ban'))->>'ok')::boolean;
end $$;
set local role service_role;
do $$ begin assert (public.admin_operation_work((select (results.v #>> '{}')::uuid from results where k = 'ban'))->>'banned')::boolean; end $$;
set local role authenticated;
do $$ begin
  perform pg_temp.login('owner'), pg_temp.request();
  assert jsonb_array_length(public.admin_lift_suspension(pg_temp.id('member'), 'Appeal accepted')->'operations') = 1;
end $$;
set local role service_role;
do $$ begin assert not (public.admin_operation_work((select (results.v #>> '{}')::uuid from results where k = 'ban'))->>'banned')::boolean, 'an old block that runs late follows the newer decision'; end $$;
reset role;
do $$ begin
  assert (select count(*) from public.member_suspensions where user_id = pg_temp.id('member')) = 2 and not exists (select 1 from public.member_suspensions where user_id = pg_temp.id('member') and closed_at is null), 'history kept, none open';
  begin
    insert into public.member_suspensions (user_id, reason, created_by_role) values (pg_temp.id('member'), 'one', 'owner'), (pg_temp.id('member'), 'two', 'owner');
    assert false, 'two open suspensions';
  exception when unique_violation then null; end;
end $$;
set local role authenticated;

-- 8. Support passes someone on: marked as from the team, no hourly limit, seen again only as their own list.
do $$
declare v jsonb;
begin
  perform pg_temp.login('support');
  for n in 1..25 loop
    perform pg_temp.request();
    assert (public.admin_raise_report(pg_temp.id('member2'), 'impersonation', 'Pretends to be a teacher')->>'ok')::boolean;
  end loop;
  assert jsonb_array_length(public.admin_passed_reports()) = 25 and public.admin_passed_reports()->0->>'state' = 'waiting';
  perform pg_temp.login('moderator');
  assert public.admin_passed_reports() = '[]'::jsonb;
  v := public.admin_report('profile', pg_temp.id('member2'));
  assert v->'reports'->0->>'origin' = 'support' and v->'reports'->0->>'raised_by' = 't_support', v->>'reports';
  assert (select x->>'from_team' = 'true' from jsonb_array_elements(public.admin_reports('waiting')->'items') x where x->>'target_type' = 'profile');
  -- Removing from a profile clears the photo, text and links, not the account.
  perform pg_temp.request();
  assert (public.admin_decide_report('profile', pg_temp.id('member2'), 'remove_content', 'Pretends to be a teacher')->>'ok')::boolean;
  perform pg_temp.login('support');
  assert public.admin_passed_reports()->0->>'state' = 'completed';
end $$;

-- 9. Deleting an account: writing stops now, every open report about them closes, the server does the rest.
do $$
declare v jsonb;
begin
  perform pg_temp.login('owner'), pg_temp.request();
  v := public.admin_decide_report('post', pg_temp.i('post3'), 'delete_account', 'Fake account');
  assert (v->>'ok')::boolean and jsonb_array_length(v->'operations') = 1, v::text;
end $$;
reset role;
do $$ begin
  assert public.is_suspended(pg_temp.id('member'));
  assert not exists (select 1 from public.content_reports where target_user_id = pg_temp.id('member') and status in ('open','reviewing','escalated'));
  assert (select kind || status from public.admin_operations where kind = 'delete_account') = 'delete_accountwaiting';
end $$;
delete from auth.users where id = pg_temp.id('member');
do $$ begin assert (select count(*) from public.admin_log where target_username = 't_member') > 5, 'the log outlives the account'; end $$;
set local role authenticated;

-- 10. Blocked words.
do $$
begin
  perform pg_temp.login('moderator');
  assert (public.admin_add_word('  Zorp   Coins ', 'scam')->>'ok')::boolean;
  assert public.admin_add_word('zorp coins', 'spam')->>'message' = 'This is already on the list';
  assert public.admin_add_word('!!', 'spam')->>'code' = 'invalid' and public.admin_add_word('x', 'spam')->>'code' = 'invalid' and public.admin_add_word('fine word', 'rude')->>'code' = 'invalid';
  assert public.admin_words('ZORP')->'items' = '[{"term": "zorp coins", "category": "scam"}]'::jsonb and public.admin_words(null, 'violence')->'items' @> '[]';
  perform pg_temp.login('member2', 'aal1');
  begin
    insert into public.posts (user_id, content) values (auth.uid(), 'Buy Zorp Coins now');
    assert false, 'the filter uses the new word';
  exception when raise_exception then null; end;
  assert not has_table_privilege('authenticated', 'public.moderation_blocked_terms', 'select');
  -- Private messages are not filtered.
  perform public.get_or_create_direct_conversation(pg_temp.id('support'));
  insert into public.messages (conversation_id, sender_id, content) values (public.get_or_create_direct_conversation(pg_temp.id('support')), auth.uid(), 'zorp coins');
  perform pg_temp.login('moderator');
  assert (public.admin_remove_word('zorp coins')->>'ok')::boolean and public.admin_remove_word('zorp coins')->>'code' = 'invalid';
  perform pg_temp.login('member2', 'aal1');
  insert into public.posts (user_id, content) values (auth.uid(), 'Buy Zorp Coins now');
end $$;

-- 11. The 90-day copy really goes, every night.
reset role;
update public.removed_content set delete_after = now() - interval '1 minute' where content_type = 'comment';
do $$ declare v integer := (select count(*) from public.removed_content where delete_after < now()); begin
  insert into public.removed_content (content_type, content_id, user_id, body, delete_after) values ('post', gen_random_uuid(), pg_temp.id('member2'), 'old', now() - interval '1 day');
  assert public.purge_removed_content() = v + 1, 'every old copy';
  assert not exists (select 1 from public.removed_content where delete_after < now()), 'none left';
  assert exists (select 1 from public.removed_content), 'newer copies stay';
  assert exists (select 1 from cron.job where command like '%purge_removed_content%' and active);
  assert not has_table_privilege('service_role', 'public.removed_content', 'select') and not has_table_privilege('authenticated', 'public.removed_content', 'select');
end $$;
rollback;
