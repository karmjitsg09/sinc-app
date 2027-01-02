-- Post settings: who sees, comments, counts likes and shares, enforced by the database. Mentions, and links to the comment.
\set ON_ERROR_STOP on
begin;
--include admin_setup.inc
create function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlstate; end $$;

-- member writes, member2 follows, support does not.
update public.profiles set is_private = false where id in (pg_temp.id('member'), pg_temp.id('member2'), pg_temp.id('support'));
delete from public.follow_requests where following_user_id = pg_temp.id('member');
insert into public.follow_requests (follower_user_id, following_user_id, status) values (pg_temp.id('member2'), pg_temp.id('member'), 'accepted');
insert into public.posts (id, user_id, content) values
 ('00000000-0000-0000-0000-0000000e0001', pg_temp.id('member'), 'plain'),
 ('00000000-0000-0000-0000-0000000e0002', pg_temp.id('member'), 'set');
insert into public.post_likes (post_id, user_id) select p, pg_temp.id(m) from
  unnest(array['00000000-0000-0000-0000-0000000e0001','00000000-0000-0000-0000-0000000e0002']::uuid[]) p, unnest(array['member2','moderator']) m;

do $$
declare r record;
begin
  select * into r from public.posts where id = '00000000-0000-0000-0000-0000000e0001';
  assert not r.only_me and r.comments_from = 'everyone' and not r.hide_like_count and r.allow_sharing and not r.allow_download
    and r.location is null and r.media_alt = '{}' and r.video_cover is null, 'an existing post keeps today''s behaviour';
end $$;

create function pg_temp.comment_on(n text) returns text language sql as $$
  select pg_temp.try(format('insert into public.post_comments (post_id, user_id, content) values (%L, auth.uid(), ''hi'')', '00000000-0000-0000-0000-0000000e' || n)) $$;
create function pg_temp.share_with(n text, who text) returns text language sql as $$
  select pg_temp.try(format('insert into public.post_shares (post_id, sender_id, recipient_id) values (%L, auth.uid(), pg_temp.id(%L))', '00000000-0000-0000-0000-0000000e' || n, who)) $$;
create function pg_temp.sees(n text) returns boolean language sql as $$
  select exists (select 1 from public.posts where id = ('00000000-0000-0000-0000-0000000e' || n)::uuid) $$;
create function pg_temp.likes(n text) returns bigint language sql as $$
  select count(*) from public.post_likes where post_id = ('00000000-0000-0000-0000-0000000e' || n)::uuid $$;
create function pg_temp.set_post(p_set text) returns void language plpgsql as $$
begin execute 'update public.posts set ' || p_set || ' where id = ''00000000-0000-0000-0000-0000000e0002'''; end $$;
set local role authenticated;

-- Comments ------------------------------------------------------------------
select pg_temp.login('member'); select pg_temp.set_post('comments_from = ''followers''');
select pg_temp.login('support');
do $$ begin
  assert pg_temp.comment_on('0001') = 'ok', 'everyone may comment by default';
  assert pg_temp.comment_on('0002') = '42501', 'not a follower: no comment';
  assert not (select p.may_comment from public.posts p where id = '00000000-0000-0000-0000-0000000e0002'), 'and the post says so';
  assert (select p.may_comment from public.posts p where id = '00000000-0000-0000-0000-0000000e0001'), 'the other one allows it';
end $$;
select pg_temp.login('member2');
do $$ begin assert pg_temp.comment_on('0002') = 'ok', 'a follower may'; end $$;
select pg_temp.login('member'); select pg_temp.set_post('comments_from = ''nobody''');
do $$ begin assert pg_temp.comment_on('0002') = 'ok', 'the author always may'; end $$;
select pg_temp.login('member2');
do $$ begin
  assert pg_temp.comment_on('0002') = '42501', 'comments are off, also for followers';
  assert pg_temp.try(format('insert into public.post_comments (post_id, user_id, parent_id, content) select post_id, auth.uid(), id, ''r'' from public.post_comments where post_id = %L and user_id = auth.uid()', '00000000-0000-0000-0000-0000000e0002')) = '42501', 'and for replies';
  assert (select count(*) from public.post_comments where post_id = '00000000-0000-0000-0000-0000000e0002') = 2, 'what was written stays';
end $$;

-- Likes ---------------------------------------------------------------------
select pg_temp.login('member'); select pg_temp.set_post('hide_like_count = true');
do $$ begin assert pg_temp.likes('0002') = 2, 'the author sees all likes'; end $$;
select pg_temp.login('member2');
do $$ begin
  assert pg_temp.likes('0002') = 1, 'others see only their own';
  assert pg_temp.likes('0001') = 2, 'a count that is not hidden is there';
end $$;
select pg_temp.login('support');
do $$ begin
  assert pg_temp.likes('0002') = 0, 'nothing that could be counted';
  assert pg_temp.try('insert into public.post_likes (post_id, user_id) values (''00000000-0000-0000-0000-0000000e0002'', auth.uid())') = 'ok', 'liking still works';
  assert pg_temp.try('insert into public.post_likes (post_id, user_id) values (''00000000-0000-0000-0000-0000000e0002'', auth.uid())') = '23505', 'once';
end $$;

-- Sharing -------------------------------------------------------------------
select pg_temp.login('member'); select pg_temp.set_post('allow_sharing = false');
do $$ begin assert pg_temp.share_with('0002', 'member2') = 'ok', 'the author may pass it on'; end $$;
select pg_temp.login('member2');
do $$ begin
  assert pg_temp.share_with('0001', 'support') = 'ok', 'sharing is on by default';
  assert pg_temp.share_with('0002', 'support') = '42501', 'sharing is off';
end $$;
reset role;
insert into public.conversations (id, type, created_by) values ('00000000-0000-0000-0000-0000000e00c1', 'direct', pg_temp.id('member'));
insert into public.conversation_members (conversation_id, user_id) values
 ('00000000-0000-0000-0000-0000000e00c1', pg_temp.id('member')), ('00000000-0000-0000-0000-0000000e00c1', pg_temp.id('member2'));
create function pg_temp.say(p_text text) returns text language sql as $$
  select pg_temp.try(format('insert into public.messages (conversation_id, sender_id, content) values (''00000000-0000-0000-0000-0000000e00c1'', auth.uid(), %L)', p_text)) $$;
set local role authenticated;
select pg_temp.login('member2');
do $$ begin
  assert pg_temp.say('https://x.test/post/00000000-0000-0000-0000-0000000e0001') = 'ok', 'a link to a post that may be shared';
  assert pg_temp.say('look: https://x.test/post/00000000-0000-0000-0000-0000000E0002 !') = '42501', 'not in a chat either';
  assert pg_temp.say('https://x.test/reels/00000000-0000-0000-0000-0000000e0002') = '42501', 'nor as a reel';
end $$;
select pg_temp.login('member');
do $$ begin assert pg_temp.say('https://x.test/post/00000000-0000-0000-0000-0000000e0002') = 'ok', 'the author may'; end $$;

-- Only me -------------------------------------------------------------------
select pg_temp.set_post('only_me = true');
do $$ begin
  assert pg_temp.sees('0002'), 'the author sees it';
  assert pg_temp.share_with('0002', 'support') = '42501', 'nobody can open it, so nobody can share it';
end $$;
select pg_temp.login('member2');
do $$ begin
  assert not pg_temp.sees('0002'), 'a follower does not';
  assert pg_temp.comment_on('0002') = '42501' and pg_temp.likes('0002') = 1, 'no comments; only the own like is left';
  assert not public.can_view_post(auth.uid(), '00000000-0000-0000-0000-0000000e0002') and not public.can_view_post_media('posts/' || pg_temp.id('member') || '/00000000-0000-0000-0000-0000000e0002/a.mp4'), 'nor its files';
  assert pg_temp.try('update public.posts set only_me = false where id = ''00000000-0000-0000-0000-0000000e0002''') = 'ok' and not pg_temp.sees('0002'), 'nobody else can change a setting';
  assert not public.can_view_post(pg_temp.id('member'), '00000000-0000-0000-0000-0000000e0002'), 'nor ask for somebody else';
end $$;

-- What a setting can hold ---------------------------------------------------
select pg_temp.login('member');
do $$
declare cover text := 'insert into public.posts (id, user_id, content, video_cover) values (''00000000-0000-0000-0000-0000000e0009'', auth.uid(), ''v'', %L)';
begin
  assert pg_temp.try('update public.posts set comments_from = ''friends'' where user_id = auth.uid()') = '23514', 'an unknown choice';
  assert pg_temp.try('update public.posts set location = repeat(''x'', 81) where user_id = auth.uid()') = '23514', 'a long place';
  assert pg_temp.try('update public.posts set media_alt = array[''a'',''b'',''c'',''d'',''e'',''f''] where user_id = auth.uid()') = '23514', 'more descriptions than pictures';
  assert pg_temp.try('update public.posts set media_hash = array[''1QcSHQRnh493V4dIh4eXh1h4kJUI'', '''', ''YTkGJwaRhWUIt4lbgnhZl3ath2BUBGYA''] where user_id = auth.uid()') = 'ok', 'previews of pictures, one missing';
  assert pg_temp.try('update public.posts set media_hash = array[''javascript:alert(1)''] where user_id = auth.uid()') = '23514', 'not a preview';
  assert pg_temp.try('update public.posts set media_hash = array[repeat(''A'', 100)] where user_id = auth.uid()') = '23514', 'a preview that is too long';
  assert pg_temp.try('update public.posts set media_hash = array['''','''','''','''','''',''''] where user_id = auth.uid()') = '23514', 'more previews than pictures';
  assert pg_temp.try(format(cover, 'https://tracker.test/x.png')) = '23514', 'a cover from elsewhere';
  assert pg_temp.try(format(cover, 'posts/' || pg_temp.id('member2') || '/00000000-0000-0000-0000-0000000e0009/c.jpg')) = '23514', 'a cover of someone else';
  assert pg_temp.try(format(cover, 'posts/' || pg_temp.id('member') || '/00000000-0000-0000-0000-0000000e0009/c.jpg')) = 'ok', 'an own cover';
end $$;

-- Mentions ------------------------------------------------------------------
reset role;
delete from public.notifications where recipient_id in (pg_temp.id('member'), pg_temp.id('member2'), pg_temp.id('support'));
create function pg_temp.at(who text) returns text language sql security definer as $$ select '@' || username from public.profiles where id = pg_temp.id(who) $$;
create function pg_temp.told(who text) returns text language sql security definer as $$
  select string_agg(type || coalesce(':' || (comment_id is not null), ''), ',' order by type) from public.notifications where recipient_id = pg_temp.id(who) $$;
set local role authenticated;
select pg_temp.login('member');
insert into public.posts (id, user_id, content) values ('00000000-0000-0000-0000-0000000e0003', auth.uid(), 'With ' || upper(pg_temp.at('support')) || ', mail me@' || substr(pg_temp.at('member2'), 2) || '.');
do $$ begin
  assert pg_temp.told('support') = 'mention:false', 'named in a post: ' || coalesce(pg_temp.told('support'), 'nothing');
  assert pg_temp.told('member2') is null, 'a mail address is not a mention';
end $$;
update public.posts set content = content || ' Again.' where id = '00000000-0000-0000-0000-0000000e0003';
insert into public.posts (user_id, content, only_me) values (auth.uid(), 'Dear diary, ' || pg_temp.at('member2'), true);
do $$ begin
  assert pg_temp.told('support') = 'mention:false', 'not told twice after an edit';
  assert pg_temp.told('member2') is null, 'nobody hears of a post they cannot see';
  assert not public.is_valid_notification_event(auth.uid(), pg_temp.id('member2'), 'mention', 'post', '00000000-0000-0000-0000-0000000e0003'), 'members cannot write a mention themselves';
end $$;
select pg_temp.login('support');
insert into public.post_comments (id, post_id, user_id, content) values ('00000000-0000-0000-0000-0000000e0c01', '00000000-0000-0000-0000-0000000e0003', auth.uid(),
  pg_temp.at('member') || ' and ' || pg_temp.at('member2') || ' look');
insert into public.notifications (recipient_id, actor_id, type, title, message, entity_type, entity_id, comment_id)
values (pg_temp.id('member'), auth.uid(), 'post_comment', 'x', 'x', 'post', '00000000-0000-0000-0000-0000000e0003', null);
do $$ begin
  assert pg_temp.told('member2') = 'mention:true', 'named in a comment, and led to it';
  assert pg_temp.told('member') = 'post_comment:true', 'the author hears of the comment once, and is led to it: ' || coalesce(pg_temp.told('member'), 'nothing');
end $$;
delete from public.post_comments where id = '00000000-0000-0000-0000-0000000e0c01';
do $$ begin assert pg_temp.told('member') is null and pg_temp.told('member2') is null, 'a deleted comment takes its notifications with it'; end $$;
rollback;
