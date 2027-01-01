-- Replies, comment likes and the "edited" mark: who may do what, and what a member cannot fake.
\set ON_ERROR_STOP on
begin;
--include admin_setup.inc
create function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlstate; end $$;
create function pg_temp.rows(p_sql text) returns bigint language plpgsql as $$
declare n bigint; begin execute p_sql; get diagnostics n = row_count; return n; end $$;

insert into public.posts (id, user_id, content) values
 ('00000000-0000-0000-0000-0000000f0001', pg_temp.id('member'), 'first'),
 ('00000000-0000-0000-0000-0000000f0002', pg_temp.id('member'), 'second');
insert into public.post_comments (id, post_id, user_id, content) values
 ('00000000-0000-0000-0000-0000000c0001', '00000000-0000-0000-0000-0000000f0001', pg_temp.id('member'), 'top'),
 ('00000000-0000-0000-0000-0000000c0002', '00000000-0000-0000-0000-0000000f0002', pg_temp.id('member'), 'elsewhere');

set local role authenticated;
select pg_temp.login('member2');
do $$
declare
  reply text := 'insert into public.post_comments (id, post_id, user_id, parent_id, content, edited_at) values (%L, %L, pg_temp.id(''member2''), %L, %L, now())';
  f1 text := '00000000-0000-0000-0000-0000000f0001'; c1 text := '00000000-0000-0000-0000-0000000c0001';
  r1 text := '00000000-0000-0000-0000-0000000c0011';
begin
  assert pg_temp.try(format(reply, r1, f1, c1, 'a reply')) = 'ok', 'a member can reply';
  assert (select edited_at is null from public.post_comments where id = r1::uuid), 'a new comment cannot claim to be edited';
  assert pg_temp.try(format(reply, gen_random_uuid(), f1, r1, 'deeper')) = '23514', 'replies stay one level deep';
  assert pg_temp.try(format(reply, gen_random_uuid(), f1, '00000000-0000-0000-0000-0000000c0002', 'x')) = '23514', 'the comment must be on the same post';
  assert pg_temp.try(format(reply, gen_random_uuid(), f1, c1, repeat('x', 1001))) = '23514', 'comments are limited to 1000 characters';
  assert pg_temp.try(format('update public.post_comments set parent_id = null where id = %L', r1)) <> 'ok'
    or (select parent_id from public.post_comments where id = r1::uuid) = c1::uuid, 'a reply cannot leave its thread';

  update public.post_comments set content = 'a better reply' where id = r1::uuid;
  assert (select edited_at is not null from public.post_comments where id = r1::uuid), 'an edit is marked';
  assert pg_temp.rows(format('update public.post_comments set content = ''mine now'' where id = %L', c1)) = 0, 'only the writer can edit';
  assert pg_temp.rows(format('delete from public.post_comments where id = %L', c1)) = 0, 'only the writer or the post owner can delete';

  -- Likes
  assert pg_temp.try(format('insert into public.comment_likes (comment_id, user_id) values (%L, pg_temp.id(''member2''))', c1)) = 'ok', 'can like';
  assert pg_temp.try(format('insert into public.comment_likes (comment_id, user_id) values (%L, pg_temp.id(''member2''))', c1)) = '23505', 'one like each';
  assert pg_temp.try(format('insert into public.comment_likes (comment_id, user_id) values (%L, pg_temp.id(''member''))', c1)) = '42501', 'not for someone else';

  -- "Replied to you": only for a reply that is there, to the person it answers
  assert public.is_valid_notification_event(pg_temp.id('member2'), pg_temp.id('member'), 'comment_reply', 'post', f1), 'reply event is real';
  assert not public.is_valid_notification_event(pg_temp.id('member2'), pg_temp.id('support'), 'comment_reply', 'post', f1), 'not to a bystander';
  assert not public.is_valid_notification_event(pg_temp.id('member2'), pg_temp.id('member'), 'comment_reply', 'post', '00000000-0000-0000-0000-0000000f0002'), 'not without a reply';
  insert into public.notifications (recipient_id, actor_id, type, title, message, entity_type, entity_id)
  values (pg_temp.id('member'), pg_temp.id('member2'), 'comment_reply', 'Win a prize', 'click here', 'post', f1);
end $$;

select pg_temp.login('member');
do $$
begin
  assert (select message from public.notifications where type = 'comment_reply') = 'replied: "a better reply"', 'the database writes the text';
  assert (select count(*) from public.comment_likes) = 1, 'the writer sees the like';
  assert pg_temp.rows('delete from public.comment_likes') = 0, 'nobody can take away someone else''s like';
  update public.posts set is_private = is_private where id = '00000000-0000-0000-0000-0000000f0001';
  assert (select edited_at is null from public.posts where id = '00000000-0000-0000-0000-0000000f0001'), 'changing who sees a post is not an edit';
  update public.posts set content = 'first, better' where id = '00000000-0000-0000-0000-0000000f0001';
  assert (select edited_at is not null from public.posts where id = '00000000-0000-0000-0000-0000000f0001'), 'changing the words is';
end $$;

-- A block hides likes and stops replies.
reset role;
insert into public.blocked_users (blocker_user_id, blocked_user_id) values (pg_temp.id('member'), pg_temp.id('member2'));
set local role authenticated;
do $$
begin
  assert (select count(*) from public.comment_likes) = 0, 'likes of a blocked member are hidden';
end $$;
select pg_temp.login('member2');
do $$
begin
  assert pg_temp.try('insert into public.post_comments (post_id, user_id, parent_id, content) values (''00000000-0000-0000-0000-0000000f0001'', pg_temp.id(''member2''), ''00000000-0000-0000-0000-0000000c0001'', ''again'')') <> 'ok', 'no reply after a block';
end $$;

-- Deleting a comment takes its replies and likes along.
reset role;
delete from public.post_comments where id = '00000000-0000-0000-0000-0000000c0001';
do $$
begin
  assert not exists (select 1 from public.post_comments where id = '00000000-0000-0000-0000-0000000c0011'), 'replies go with the comment';
  assert not exists (select 1 from public.comment_likes where comment_id = '00000000-0000-0000-0000-0000000c0001'), 'so do likes';
  assert not has_table_privilege('anon', 'public.comment_likes', 'select'), 'nothing for visitors';
end $$;
rollback;
