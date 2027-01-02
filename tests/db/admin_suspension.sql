-- Suspension: every way a member can write is closed, also through the messaging functions, and what should stay open does.
begin;
--include admin_setup.inc

-- Always undone, so each line starts from the same state. 'ok', or the hint / code of the refusal.
create function pg_temp.try(p_sql text) returns text language plpgsql as $$
declare h text;
begin
  begin
    execute p_sql;
    raise exception 'undo' using hint = 'ok';
  exception when others then
    get stacked diagnostics h = pg_exception_hint;
    return coalesce(nullif(h, ''), sqlstate || ' ' || sqlerrm);
  end;
end $$;

create temp table ids (name text primary key, id uuid not null);
grant select on ids to authenticated;
insert into ids select n, gen_random_uuid() from unnest(array['mine','theirs','theirs_open','comment','story','project','chat','group','msg','their_msg','request']) n;
create function pg_temp.i(p_name text) returns uuid language sql as $$ select id from ids where name = p_name $$;
insert into public.posts (id, user_id, content) values (pg_temp.i('mine'), pg_temp.id('member'), 'my post'), (pg_temp.i('theirs'), pg_temp.id('member2'), 'their post'), (pg_temp.i('theirs_open'), pg_temp.id('member2'), 'another');
insert into public.post_likes (post_id, user_id) values (pg_temp.i('theirs'), pg_temp.id('member'));
insert into public.post_comments (id, post_id, user_id, content) values (pg_temp.i('comment'), pg_temp.i('theirs'), pg_temp.id('member'), 'my comment');
insert into public.updates (id, user_id, category_id, content, media_type) values (pg_temp.i('story'), pg_temp.id('member'), 'general', 'my story', 'none');
insert into public.profile_projects (id, user_id, title) values (pg_temp.i('project'), pg_temp.id('member'), 'My project');
insert into public.conversations (id, type, name, created_by) values (pg_temp.i('chat'), 'direct', null, null), (pg_temp.i('group'), 'group', 'Group', pg_temp.id('member'));
insert into public.conversation_members (conversation_id, user_id, role) values
  (pg_temp.i('chat'), pg_temp.id('member'), 'member'), (pg_temp.i('chat'), pg_temp.id('member2'), 'member'),
  (pg_temp.i('group'), pg_temp.id('member'), 'admin'), (pg_temp.i('group'), pg_temp.id('member2'), 'member');
insert into public.messages (id, conversation_id, sender_id, content) values (pg_temp.i('msg'), pg_temp.i('chat'), pg_temp.id('member'), 'hello'), (pg_temp.i('their_msg'), pg_temp.i('chat'), pg_temp.id('member2'), 'hi');
insert into public.message_reactions (message_id, user_id, emoji) values (pg_temp.i('their_msg'), pg_temp.id('member'), '👍');
update public.profiles set is_private = true where id = pg_temp.id('member');
insert into public.follow_requests (id, follower_user_id, following_user_id, status) values (pg_temp.i('request'), pg_temp.id('member2'), pg_temp.id('member'), 'pending');
update public.profiles set bio = 'Hello', avatar_url = 'x', domains = '{d}', community_terms_accepted_at = now() where id = pg_temp.id('member');

create temp table writes (n serial, what text, sql text, stays boolean);
grant select on writes to authenticated;
insert into writes (what, sql, stays) values
 ('post', $$insert into public.posts (user_id, content) values (auth.uid(), 'new')$$, false),
 ('edit post', $$update public.posts set content = 'changed' where id = pg_temp.i('mine')$$, false),
 ('add picture', $$insert into public.post_media (post_id, media_url) values (pg_temp.i('mine'), 'x')$$, false),
 ('comment', $$insert into public.post_comments (post_id, user_id, content) values (pg_temp.i('theirs'), auth.uid(), 'new')$$, false),
 ('edit comment', $$update public.post_comments set content = 'changed' where id = pg_temp.i('comment')$$, false),
 ('like', $$insert into public.post_likes (post_id, user_id) values (pg_temp.i('theirs_open'), auth.uid())$$, false),
 ('share', $$insert into public.post_shares (post_id, sender_id, recipient_id) values (pg_temp.i('theirs'), auth.uid(), pg_temp.id('member2'))$$, false),
 ('story', $$insert into public.updates (user_id, category_id, content, media_type) values (auth.uid(), 'general', 'new', 'none')$$, false),
 ('channel message', $$insert into public.domain_messages (domain_id, channel_id, user_id, content) values ('d', 'c', auth.uid(), 'new')$$, false),
 ('join domain', $$insert into public.user_domains (user_id, domain_id) values (auth.uid(), 'technology')$$, false),
 ('follow', $$insert into public.follow_requests (follower_user_id, following_user_id, status) values (auth.uid(), pg_temp.id('member2'), 'pending')$$, false),
 ('accept follower', $$update public.follow_requests set status = 'accepted' where id = pg_temp.i('request')$$, false),
 ('message', $$insert into public.messages (conversation_id, sender_id, content) values (pg_temp.i('chat'), auth.uid(), 'new')$$, false),
 ('new chat', $$select public.get_or_create_direct_conversation(pg_temp.id('support'))$$, false),
 ('edit message', $$select public.edit_message(pg_temp.i('msg'), 'changed')$$, false),
 ('react', $$select public.set_message_reaction(pg_temp.i('their_msg'), '🔥')$$, false),
 ('new group', $$select public.create_group_conversation('New', array[pg_temp.id('member2')])$$, false),
 ('rename group', $$select public.rename_group(pg_temp.i('group'), 'Changed')$$, false),
 ('add to group', $$select public.add_group_members(pg_temp.i('group'), array[pg_temp.id('support')])$$, false),
 ('group admin', $$select public.set_group_admin(pg_temp.i('group'), pg_temp.id('member2'), true)$$, false),
 ('remove from group', $$select public.remove_group_member(pg_temp.i('group'), pg_temp.id('member2'))$$, false),
 ('name', $$update public.profiles set name = 'Changed' where id = auth.uid()$$, false),
 ('bio', $$update public.profiles set bio = 'Changed' where id = auth.uid()$$, false),
 ('photo', $$update public.profiles set avatar_url = 'y' where id = auth.uid()$$, false),
 ('profile upsert', $$insert into public.profiles (id, name, username) values (auth.uid(), 'Changed', 't_member') on conflict (id) do update set name = excluded.name$$, false),
 ('project', $$insert into public.profile_projects (user_id, title) values (auth.uid(), 'New')$$, false),
 ('edit project', $$update public.profile_projects set title = 'Changed' where id = pg_temp.i('project')$$, false),
 ('upload', $$insert into storage.objects (bucket_id, name, owner_id) values ('post-media', 'posts/' || auth.uid() || '/p/a.png', auth.uid()::text)$$, false),
 ('upload to chat', $$insert into storage.objects (bucket_id, name, owner_id) values ('chat-attachments', pg_temp.i('chat') || '/' || auth.uid() || '/a.png', auth.uid()::text)$$, false),
 ('report', $$insert into public.content_reports (reporter_id, target_type, target_id, reason) values (auth.uid(), 'post', pg_temp.i('theirs'), 'spam')$$, true),
 ('block', $$insert into public.blocked_users (blocker_user_id, blocked_user_id) values (auth.uid(), pg_temp.id('member2'))$$, true),
 ('delete post', $$delete from public.posts where id = pg_temp.i('mine')$$, true),
 ('delete comment', $$delete from public.post_comments where id = pg_temp.i('comment')$$, true),
 ('delete story', $$delete from public.updates where id = pg_temp.i('story')$$, true),
 ('delete project', $$delete from public.profile_projects where id = pg_temp.i('project')$$, true),
 ('unlike', $$delete from public.post_likes where user_id = auth.uid()$$, true),
 ('decline follower', $$update public.follow_requests set status = 'rejected' where id = pg_temp.i('request')$$, true),
 ('delete message', $$select public.delete_message(pg_temp.i('msg'))$$, true),
 ('take back reaction', $$select public.set_message_reaction(pg_temp.i('their_msg'), null)$$, true),
 ('leave group as its only admin', $$select public.remove_group_member(pg_temp.i('group'), auth.uid())$$, true),
 ('open an old chat', $$select public.get_or_create_direct_conversation(pg_temp.id('member2'))$$, true),
 ('read chat', $$select public.mark_conversation_read(pg_temp.i('chat'))$$, true),
 ('clear chat', $$select public.clear_conversation(pg_temp.i('chat'))$$, true),
 ('online', $$select public.touch_presence(true)$$, true),
 ('make private', $$update public.profiles set is_private = true, updated_at = now() where id = auth.uid()$$, true),
 ('theme', $$update public.profiles set appearance = 'dark' where id = auth.uid()$$, true),
 ('clear bio and photo', $$update public.profiles set bio = null, avatar_url = null where id = auth.uid()$$, true),
 ('phone number', $$insert into public.user_private_details (user_id) values (auth.uid()) on conflict (user_id) do update set updated_at = now()$$, true),
 ('own notices', $$select * from public.my_notices()$$, true),
 ('own suspension', $$select * from public.my_suspension()$$, true);

-- 1. Without a suspension every line works, so a refusal below can only come from the suspension.
set local role authenticated;
do $$
declare w record; r text;
begin
  perform pg_temp.login('member', 'aal1');
  for w in select * from writes order by n loop
    r := pg_temp.try(w.sql);
    assert r = 'ok', format('before: %s gave %s', w.what, r);
  end loop;
end $$;

-- 2. Suspended by a moderator: from this moment, with the login the member already has.
do $$
declare w record; r text; m text;
begin
  perform pg_temp.login('moderator');
  assert (public.admin_act_on_member(pg_temp.id('member'), 'suspend_member', 'Repeated spam in comments', 7)->>'ok')::boolean;
  perform pg_temp.login('member', 'aal1');
  for w in select * from writes order by n loop
    r := pg_temp.try(w.sql);
    -- A file has no trigger, so its refusal is the access rule.
    if w.stays then assert r = 'ok', format('should stay possible: %s gave %s', w.what, r);
    elsif w.what like 'upload%' then assert r like '42501%', format('%s gave %s', w.what, r);
    else assert r = 'suspended', format('should be refused: %s gave %s', w.what, r); end if;
  end loop;
  begin
    insert into public.posts (user_id, content) values (auth.uid(), 'new');
  exception when others then
    m := sqlerrm;
  end;
  assert m like 'Your account is suspended until % 20__. You can still read, report and block.' and length(m) < 140, m;
  assert (select reason from public.my_suspension()) = 'Repeated spam in comments' and (select ends_at from public.my_suspension()) between now() + interval '6 days 23 hours' and now() + interval '7 days 1 hour';
  -- The switches a member could reach do not matter.
  perform set_config('app.bypass', 'on', true), set_config('session_replication_role', 'replica', true);
  assert false, 'a member must not change session_replication_role';
exception when insufficient_privilege then null;
end $$;

-- 3. Others are not affected, cannot ask about someone else, and the member cannot end it.
do $$
begin
  perform pg_temp.login('member2', 'aal1');
  assert pg_temp.try($q$insert into public.posts (user_id, content) values (auth.uid(), 'new')$q$) = 'ok';
  assert not exists (select 1 from public.my_suspension());
  assert not has_function_privilege('authenticated', 'public.is_suspended(uuid)', 'execute'), 'nobody can look up who is suspended';
  assert not has_table_privilege('authenticated', 'public.member_suspensions', 'select,insert,update,delete');
  perform pg_temp.login('member', 'aal1');
  assert pg_temp.code($q$select public.admin_lift_suspension(auth.uid(), 'let me back in')$q$) = 'not_found';
end $$;

-- 4. It ends by itself, and lifting works at once.
reset role;
update public.member_suspensions set ends_at = now() - interval '1 second' where user_id = pg_temp.id('member');
set local role authenticated;
do $$
begin
  perform pg_temp.login('member', 'aal1');
  assert pg_temp.try($q$insert into public.posts (user_id, content) values (auth.uid(), 'new')$q$) = 'ok', 'ended';
  perform pg_temp.login('moderator');
  assert public.admin_lift_suspension(pg_temp.id('member'), 'a good reason')->>'message' = 'This member is not suspended';
  assert (public.admin_act_on_member(pg_temp.id('member'), 'suspend_member', 'Spam again', 30)->>'ok')::boolean, 'a new one after the old one ran out';
  perform pg_temp.login('moderator2');
  assert (public.admin_lift_suspension(pg_temp.id('member'), 'It was a mistake')->>'ok')::boolean;
  perform pg_temp.login('member', 'aal1');
  assert pg_temp.try($q$insert into public.posts (user_id, content) values (auth.uid(), 'new')$q$) = 'ok', 'lifted';
end $$;

-- 5. A table that members can write to is either covered or on this list on purpose.
reset role;
do $$
declare v text;
begin
  select string_agg(c.relname, ', ') into v from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
    and (has_table_privilege('authenticated', c.oid, 'insert') or has_any_column_privilege('authenticated', c.oid, 'insert') or has_table_privilege('authenticated', c.oid, 'update') or has_any_column_privilege('authenticated', c.oid, 'update'))
    and exists (select 1 from pg_policy p where p.polrelid = c.oid and p.polcmd in ('a', 'w', '*'))
    and not exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname like '%block_suspended%')
    and c.relname not in ('blocked_users', 'content_reports', 'conversation_settings', 'message_status', 'post_saves', 'push_subscriptions', 'update_views', 'user_private_details',
      'notifications'); -- creating one is closed by its access rule; marking as read stays open
  assert v is null, 'not covered by suspension: ' || v;
end $$;
rollback;
