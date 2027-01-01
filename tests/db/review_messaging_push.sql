-- Findings of the December 2026 security review: messages, notifications and push.
\set ON_ERROR_STOP on
begin;
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
select ('00000000-0000-0000-0000-0000000000' || x)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x || '@example.test',
  jsonb_build_object('full_name', 'Member ' || x, 'username', 'member_' || x), now(), now()
from unnest(array['a1', 'b2', 'c3', 'd4']) x;
update public.profiles set community_terms_accepted_at = now() where id::text like '00000000-0000-0000-0000-0000000000%';
create function pg_temp.as_member(x text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-0000-0000-0000000000' || x, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.id(x text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || x)::uuid $$;
create function pg_temp.try(q text) returns text language plpgsql as $$
begin execute q; return 'ok'; exception when others then return sqlstate; end $$;
/* What an inbox received, newest first. */
create function pg_temp.inbox(x text, kind text) returns setof jsonb language sql as $$
  select payload from realtime.messages where topic = 'inbox:' || pg_temp.id(x) and event = kind order by inserted_at desc, id;
$$;
grant usage on schema realtime to authenticated;

set local role authenticated;
select pg_temp.as_member('a1');
create temp table g on commit drop as select public.create_group_conversation('Team', array[pg_temp.id('b2'), pg_temp.id('c3'), pg_temp.id('d4')]) as id;
grant select on g to authenticated;

-- Attachments the apps cannot read are refused.
reset role;
insert into storage.objects (bucket_id, name) select 'chat-attachments', id || '/' || pg_temp.id('a1') || '/x.jpg' from g;
set local role authenticated;
do $$
declare p text := (select id || '/' || pg_temp.id('a1') || '/x.jpg' from g);
begin
  assert pg_temp.try(format($q$insert into public.messages (conversation_id, sender_id, content, attachments) select id, pg_temp.id('a1'), '', %L::jsonb from g$q$,
    jsonb_build_array(jsonb_build_object('path', p, 'name', jsonb_build_array('x'), 'mime', 'image/jpeg', 'size', 1)))) = '22023', 'a list as a name';
  assert pg_temp.try(format($q$insert into public.messages (conversation_id, sender_id, content, attachments) select id, pg_temp.id('a1'), '', %L::jsonb from g$q$,
    jsonb_build_array(jsonb_build_object('path', p, 'name', 'x.jpg', 'mime', jsonb_build_object('a', 1), 'size', 1)))) = '22023', 'an object as a type';
  assert pg_temp.try(format($q$insert into public.messages (conversation_id, sender_id, content, attachments) select id, pg_temp.id('a1'), '', %L::jsonb from g$q$,
    jsonb_build_array(jsonb_build_object('path', p, 'name', 'x.jpg', 'mime', 'image/jpeg', 'size', 1)))) = 'ok', 'a normal attachment';
end $$;

-- C and D blocked each other. B replies to C: D sees the reply without the quote, in the live event and when reading.
select pg_temp.as_member('c3');
insert into public.messages (id, conversation_id, sender_id, content) select '55555555-5555-5555-5555-5555555555c3', id, pg_temp.id('c3'), 'secret of C' from g;
insert into public.blocked_users (blocker_user_id, blocked_user_id) values (pg_temp.id('c3'), pg_temp.id('d4'));
select pg_temp.as_member('b2');
insert into public.messages (id, conversation_id, sender_id, content, reply_to_id)
select '55555555-5555-5555-5555-5555555555b2', id, pg_temp.id('b2'), 'I agree', '55555555-5555-5555-5555-5555555555c3' from g;
reset role;
do $$ begin
  assert (select x -> 'message' ->> 'content' from pg_temp.inbox('d4', 'message') x where x -> 'message' ->> 'id' = '55555555-5555-5555-5555-5555555555b2') = 'I agree', 'D gets the reply';
  assert not exists (select 1 from pg_temp.inbox('d4', 'message') x where x -> 'message' ->> 'id' = '55555555-5555-5555-5555-5555555555b2' and x::text like '%secret of C%'), 'without the words of C';
  assert (select x #>> '{message,reply_to,content}' from pg_temp.inbox('a1', 'message') x where x -> 'message' ->> 'id' = '55555555-5555-5555-5555-5555555555b2') = 'secret of C', 'A sees the quote';
end $$;
set local role authenticated;
select pg_temp.as_member('d4');
do $$ begin
  assert public.get_messages((select id from g))::text not like '%secret of C%', 'the quote is also missing when D reads the chat';
  assert pg_temp.try($q$insert into public.messages (conversation_id, sender_id, content, reply_to_id) select id, pg_temp.id('d4'), 'reply', '55555555-5555-5555-5555-5555555555c3' from g$q$) = '22023', 'D cannot reply to C';
end $$;

-- Typing carries the real name, and stops for someone who was removed.
select pg_temp.as_member('b2');
select public.send_typing((select id from g), true);
do $$ begin
  assert not public.can_use_chat_topic('typing:' || (select id from g), false), 'the shared typing topic is closed';
  assert public.can_use_chat_topic('inbox:' || pg_temp.id('b2'), false), 'your own inbox is open';
  assert not public.can_use_chat_topic('inbox:' || pg_temp.id('a1'), false), 'the inbox of someone else is not';
end $$;
reset role;
do $$ begin
  assert (select x ->> 'user_id' from pg_temp.inbox('a1', 'typing') x limit 1) = pg_temp.id('b2')::text, 'A sees B typing';
  assert (select count(*) from pg_temp.inbox('c3', 'typing')) = 1, 'and so does C';
end $$;
set local role authenticated;
select pg_temp.as_member('a1');
select public.remove_group_member((select id from g), pg_temp.id('c3'));
select pg_temp.as_member('b2');
select public.send_typing((select id from g), true);
select pg_temp.as_member('c3');
do $$ begin assert pg_temp.try('select public.send_typing((select id from g), true)') = '42501', 'C is out and cannot type'; end $$;
reset role;
do $$ begin assert (select count(*) from pg_temp.inbox('c3', 'typing')) = 1, 'C hears nothing more'; end $$;

-- An empty answer to "make admin?" is not a yes or a no.
set local role authenticated;
select pg_temp.as_member('a1');
do $$ begin
  assert pg_temp.try($q$select public.set_group_admin((select id from g), pg_temp.id('a1'), null)$q$) = '22023', 'null is refused';
  assert (select role from public.conversation_members where user_id = pg_temp.id('a1') and conversation_id = (select id from g)) = 'admin', 'the last admin stays';
end $$;

-- Notifications: only real events, in our words, once.
reset role;
insert into public.posts (id, user_id, content) values ('11111111-1111-1111-1111-1111111111a1', pg_temp.id('a1'), 'post of A');
set local role authenticated;
select pg_temp.as_member('b2');
insert into public.post_likes (post_id, user_id) values ('11111111-1111-1111-1111-1111111111a1', pg_temp.id('b2'));
insert into public.post_comments (post_id, user_id, content) values ('11111111-1111-1111-1111-1111111111a1', pg_temp.id('b2'), 'A thoughtful comment that is rather long');
reset role;
update public.profiles set is_private = true where id = pg_temp.id('a1');
set local role authenticated;
select pg_temp.as_member('b2');
insert into public.follow_requests (id, follower_user_id, following_user_id, status) values ('66666666-6666-6666-6666-666666666666', pg_temp.id('b2'), pg_temp.id('a1'), 'pending');
create function pg_temp.notify(kind text, entity text, id text) returns text language sql as $$
  select pg_temp.try(format($q$insert into public.notifications (recipient_id, actor_id, type, title, message, entity_type, entity_id)
    values (pg_temp.id('a1'), pg_temp.id('b2'), %L, 'SINC Support', 'Your account is closed. Go to evil.example', %L, %L)$q$, kind, entity, id));
$$;
do $$ begin
  assert pg_temp.notify('post_like', 'post', '11111111-1111-1111-1111-1111111111a1') = 'ok', 'a real like';
  assert pg_temp.notify('post_like', 'post', '11111111-1111-1111-1111-1111111111a1') = 'ok', 'told twice';
  assert pg_temp.notify('post_comment', 'post', '11111111-1111-1111-1111-1111111111a1') = 'ok', 'a real comment';
  assert pg_temp.notify('follow_accepted', 'user', pg_temp.id('b2')::text) = '42501', 'A was not accepted by B';
  assert pg_temp.notify('system_alert', 'follow_request', '66666666-6666-6666-6666-666666666666') = '42501', 'an invented type on a real request';
  assert pg_temp.notify('post_like', 'follow_request', '66666666-6666-6666-6666-666666666666') = '42501', 'a type with the wrong kind of record';
  assert not public.is_valid_notification_event(pg_temp.id('c3'), pg_temp.id('a1'), 'post_like', 'post', 'x'), 'no questions about others';
end $$;
select pg_temp.as_member('a1');
do $$ begin
  assert (select count(*) from public.notifications where type = 'post_like') = 1, 'one unread notification for one event';
  assert (select title || '|' || message from public.notifications where type = 'post_like') = 'Post Liked|liked your post', 'the text is ours';
  assert (select message from public.notifications where type = 'post_comment') = 'commented: "A thoughtful comment that is r..."', 'the comment is quoted';
end $$;

-- Push addresses: only browser makers, and a shared browser belongs to who signed in last.
do $$ begin
  assert pg_temp.try($q$select public.save_push_subscription('https://attacker.example/collect', 'k', 'a', 'x')$q$) = '23514', 'any other server is refused';
  assert pg_temp.try($q$select public.save_push_subscription('https://fcm.googleapis.com.evil.example/x', 'k', 'a', 'x')$q$) = '23514', 'also one that looks alike';
  assert pg_temp.try($q$select public.save_push_subscription('https://fcm.googleapis.com/fcm/send/1', 'k', 'a', 'x')$q$) = 'ok', 'Chrome';
  assert pg_temp.try($q$select public.save_push_subscription('https://web.push.apple.com/abc', 'k', 'a', 'x')$q$) = 'ok', 'Safari';
end $$;
select pg_temp.as_member('d4');
do $$ begin
  assert pg_temp.try($q$select public.save_push_subscription('https://fcm.googleapis.com/fcm/send/1', 'guess', 'guess', 'x')$q$) = '42501', 'not without its keys';
  assert pg_temp.try($q$select public.save_push_subscription('https://fcm.googleapis.com/fcm/send/1', 'k', 'a', 'x')$q$) = 'ok', 'the same browser moves';
  assert pg_temp.try($q$select public.push_to_send(pg_temp.id('b2'), 'message', 'x', null, array[pg_temp.id('a1')])$q$) = '42501', 'members cannot call the push decision';
end $$;
reset role;
do $$ begin assert (select user_id from public.push_subscriptions where endpoint like '%/fcm/send/1') = pg_temp.id('d4'), 'it is now the browser of D'; end $$;

-- The push decision.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
create function pg_temp.push(actor text, kind text, entity text, event text, variadic recipients text[]) returns jsonb language sql as $$
  select public.push_to_send(pg_temp.id(actor), kind, entity, event, (select array_agg(pg_temp.id(r)) from unnest(recipients) r));
$$;
do $$
declare g text := (select id from g); post text := '11111111-1111-1111-1111-1111111111a1'; r jsonb;
begin
  r := pg_temp.push('b2', 'post_like', post, null, 'a1');
  assert r ->> 'title' = 'Post Liked' and r ->> 'body' = 'Member b2 liked your post' and jsonb_array_length(r -> 'subscriptions') = 1, 'a real like is sent: ' || r;
  assert jsonb_array_length(pg_temp.push('b2', 'post_like', post, null, 'a1') -> 'subscriptions') = 0, 'only once';
  assert pg_temp.push('d4', 'post_like', post, null, 'a1') ? 'refused', 'not by someone who did not like it';
  assert pg_temp.push('b2', 'post_like', post, null, 'd4') ? 'refused', 'not to someone else than the author';
  assert pg_temp.push('b2', 'follow_accepted', pg_temp.id('b2')::text, null, 'a1') ? 'refused', 'not an acceptance that never happened';
  assert pg_temp.push('b2', 'gift', post, null, 'a1') ? 'refused', 'not an unknown type';
  assert jsonb_array_length(pg_temp.push('b2', 'follow_request', '66666666-6666-6666-6666-666666666666', null, 'a1') -> 'subscriptions') = 1, 'a follow request';

  r := pg_temp.push('b2', 'message', g, '55555555-5555-5555-5555-5555555555b2', 'a1', 'c3', 'd4');
  assert r ->> 'title' = 'Team' and r ->> 'body' = 'Member b2: I agree' and r ->> 'url' = '/messages/' || g, 'a group message: ' || r;
  assert jsonb_array_length(r -> 'subscriptions') = 2, 'A and D are told, C has left';
  assert jsonb_array_length(pg_temp.push('b2', 'message', g, '55555555-5555-5555-5555-5555555555b2', 'a1') -> 'subscriptions') = 0, 'the same message once';
  assert pg_temp.push('d4', 'message', g, '55555555-5555-5555-5555-5555555555b2', 'a1') ? 'refused', 'not the message of someone else';

  assert pg_temp.push('a1', 'system', null, null, 'a1') ->> 'title' = 'SINC notifications are on', 'a test to yourself';
  assert pg_temp.push('a1', 'system', null, null, 'b2') ? 'refused', 'but not to others';
end $$;

-- Switched off, muted, blocked, old, or suspended: nothing is sent.
insert into public.messages (id, conversation_id, sender_id, content)
select ('77777777-7777-7777-7777-77777777777' || n)::uuid, g.id, pg_temp.id('b2'), 'n' || n from g, generate_series(1, 5) n;
insert into public.user_private_details (user_id, notification_preferences) values (pg_temp.id('a1'), '{"direct_messages":false}')
on conflict (user_id) do update set notification_preferences = excluded.notification_preferences;
do $$ begin assert jsonb_array_length(pg_temp.push('b2', 'message', (select id::text from g), '77777777-7777-7777-7777-777777777771', 'a1') -> 'subscriptions') = 0, 'switched off'; end $$;
update public.user_private_details set notification_preferences = '{}' where user_id = pg_temp.id('a1');
insert into public.conversation_settings (conversation_id, user_id, muted_until) select id, pg_temp.id('a1'), now() + interval '1 hour' from g
on conflict (conversation_id, user_id) do update set muted_until = excluded.muted_until;
do $$ begin assert pg_temp.push('b2', 'message', (select id::text from g), '77777777-7777-7777-7777-777777777772', 'a1') -> 'subscriptions' = '[]', 'muted'; end $$;
update public.conversation_settings set muted_until = null;
insert into public.blocked_users (blocker_user_id, blocked_user_id) values (pg_temp.id('a1'), pg_temp.id('b2'));
do $$ begin assert jsonb_array_length(pg_temp.push('b2', 'message', (select id::text from g), '77777777-7777-7777-7777-777777777773', 'a1') -> 'subscriptions') = 0, 'blocked'; end $$;
delete from public.blocked_users where blocker_user_id = pg_temp.id('a1');
update public.messages set created_at = now() - interval '11 minutes' where id = '77777777-7777-7777-7777-777777777774';
do $$ begin
  assert pg_temp.push('b2', 'message', (select id::text from g), '77777777-7777-7777-7777-777777777774', 'a1') ? 'refused', 'too old';
  assert jsonb_array_length(pg_temp.push('b2', 'message', (select id::text from g), '77777777-7777-7777-7777-777777777775', 'a1') -> 'subscriptions') = 1, 'and otherwise it is sent';
end $$;
select 'review_messaging_push: all assertions passed';
rollback;
