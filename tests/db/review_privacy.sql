-- Findings of the December 2026 security review: who may see and change what.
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
/* The error code a statement ends with, or 'ok'. */
create function pg_temp.try(q text) returns text language plpgsql as $$
begin execute q; return 'ok'; exception when others then return sqlstate; end $$;

-- B blocked C. A follows private D. Nobody else is told about either.
insert into public.blocked_users (blocker_user_id, blocked_user_id) values (pg_temp.id('b2'), pg_temp.id('c3'));
update public.profiles set is_private = true where id = pg_temp.id('d4');
insert into public.follow_requests (follower_user_id, following_user_id, status) values (pg_temp.id('a1'), pg_temp.id('d4'), 'accepted');
insert into public.posts (id, user_id, content) values
  ('11111111-1111-1111-1111-1111111111a1', pg_temp.id('a1'), 'post of A'),
  ('11111111-1111-1111-1111-1111111111d4', pg_temp.id('d4'), 'private post of D');
insert into public.conversations (id) values ('22222222-2222-2222-2222-222222222222');
insert into public.conversation_members (conversation_id, user_id) values
  ('22222222-2222-2222-2222-222222222222', pg_temp.id('a1')), ('22222222-2222-2222-2222-222222222222', pg_temp.id('b2'));

set local role authenticated;
select pg_temp.as_member('a1');
do $$ begin
  assert public.is_blocked(pg_temp.id('b2'), pg_temp.id('c3')) is null, 'a stranger cannot ask whether two others blocked each other';
  assert not public.is_member_of('22222222-2222-2222-2222-222222222222', pg_temp.id('b2')), 'nor who else is in a conversation';
  assert public.is_member_of('22222222-2222-2222-2222-222222222222', pg_temp.id('a1')), 'your own membership is still known';
  assert public.can_view_user_content(pg_temp.id('a1'), pg_temp.id('d4')), 'an accepted follower sees a private profile';
end $$;
select pg_temp.as_member('c3');
do $$ begin
  assert not public.can_view_user_content(pg_temp.id('a1'), pg_temp.id('d4')), 'nor who may see a private profile';
  assert not public.can_view_post(pg_temp.id('a1'), '11111111-1111-1111-1111-1111111111d4'), 'nor who may see a private post';
  assert public.is_blocked(pg_temp.id('b2'), pg_temp.id('c3')), 'a block that concerns you still applies';
end $$;

-- "Verified members only" means that, also for people who already follow.
reset role;
select set_config('request.jwt.claims', '', true);
insert into public.user_private_details (user_id, privacy_settings) values (pg_temp.id('d4'), '{"profile_visibility":"verified_profile"}')
on conflict (user_id) do update set privacy_settings = excluded.privacy_settings;
update public.profiles set is_verified = true, verification_status = 'verified' where id = pg_temp.id('c3');
set local role authenticated;
select pg_temp.as_member('a1');
do $$ begin assert (select count(*) from public.posts where user_id = pg_temp.id('d4')) = 0, 'an unverified follower does not see a verified-only profile'; end $$;
select pg_temp.as_member('c3');
do $$ begin assert (select count(*) from public.posts where user_id = pg_temp.id('d4')) = 1, 'a verified member does'; end $$;

-- Follower totals do not move when the viewer blocks a follower.
reset role;
select set_config('request.jwt.claims', '', true);
insert into public.blocked_users (blocker_user_id, blocked_user_id) values (pg_temp.id('c3'), pg_temp.id('a1'));
set local role authenticated;
select pg_temp.as_member('c3');
do $$ begin assert (select followers from public.get_follow_counts(pg_temp.id('d4'))) = 1, 'the total stays the same'; end $$;
reset role;
delete from public.blocked_users where blocker_user_id = pg_temp.id('c3');

-- Comments and follow requests stay with the post and the people they were made for. Times come from the server.
set local role authenticated;
select pg_temp.as_member('c3');
insert into public.post_comments (id, post_id, user_id, content, created_at)
values ('33333333-3333-3333-3333-333333333333', '11111111-1111-1111-1111-1111111111a1', pg_temp.id('c3'), 'hello', '2099-01-01');
insert into public.post_likes (post_id, user_id, created_at) values ('11111111-1111-1111-1111-1111111111a1', pg_temp.id('c3'), '2099-01-01');
do $$ begin
  assert (select created_at from public.post_comments where id = '33333333-3333-3333-3333-333333333333') = now(), 'a comment cannot be dated in the future';
  assert (select created_at from public.post_likes where user_id = pg_temp.id('c3')) = now(), 'nor can a like';
  assert pg_temp.try($q$update public.post_comments set post_id = '11111111-1111-1111-1111-1111111111d4' where user_id = pg_temp.id('c3')$q$) = '42501', 'a comment cannot move to another post';
  assert pg_temp.try($q$update public.post_comments set content = 'edited' where user_id = pg_temp.id('c3')$q$) = 'ok', 'its text can still change';
end $$;
select pg_temp.as_member('a1');
update public.profiles set is_private = true where id = auth.uid();
select pg_temp.as_member('c3');
insert into public.follow_requests (follower_user_id, following_user_id, status) values (pg_temp.id('c3'), pg_temp.id('a1'), 'pending');
do $$ begin
  assert pg_temp.try($q$update public.follow_requests set following_user_id = pg_temp.id('d4') where follower_user_id = pg_temp.id('c3')$q$) = '42501', 'a request cannot be pointed at someone else';
end $$;
select pg_temp.as_member('a1');
do $$ begin
  assert pg_temp.try($q$update public.follow_requests set follower_user_id = pg_temp.id('b2'), status = 'accepted' where following_user_id = pg_temp.id('a1')$q$) = '42501', 'nor accepted for someone else';
  assert pg_temp.try($q$update public.follow_requests set status = 'accepted' where following_user_id = pg_temp.id('a1')$q$) = 'ok', 'accepting still works';
end $$;

update public.profiles set is_private = false where id = auth.uid();

-- B does not see the like of C, whom B blocked, on a post both can see.
select pg_temp.as_member('b2');
do $$ begin
  assert (select count(*) from public.post_likes where post_id = '11111111-1111-1111-1111-1111111111a1') = 0, 'a like by someone blocked is hidden';
  assert pg_temp.try($q$insert into public.content_reports (target_type, target_id, reason) values ('comment', '33333333-3333-3333-3333-333333333333', 'spam')$q$) = 'P0002', 'a comment hidden by a block cannot be looked up through a report';
  assert pg_temp.try($q$insert into public.content_reports (target_type, target_id, reason) values ('profile', pg_temp.id('c3'), 'harassment')$q$) = 'ok', 'a member can still be reported after a block';
end $$;

-- A progress update needs an item of your own.
select pg_temp.as_member('a1');
insert into public.profile_projects (id, user_id, title) values ('44444444-4444-4444-4444-4444444444a1', pg_temp.id('a1'), 'Project of A');
do $$ begin
  assert pg_temp.try($q$insert into public.profile_item_updates (user_id, item_type, item_id, content) values (pg_temp.id('a1'), 'project', '44444444-4444-4444-4444-4444444444a1', 'done')$q$) = 'ok', 'your own project';
end $$;
select pg_temp.as_member('b2');
do $$ begin
  assert pg_temp.try($q$insert into public.profile_item_updates (user_id, item_type, item_id, content) values (pg_temp.id('b2'), 'project', '44444444-4444-4444-4444-4444444444a1', 'fake')$q$) = '42501', 'not the project of someone else';
  assert (select count(*) from public.profile_item_updates where item_id = '44444444-4444-4444-4444-4444444444a1') = 1, 'the real one is visible';
end $$;

-- The public location is a town, never a street.
select pg_temp.as_member('b2');
insert into public.user_private_details (user_id, location, location_city, location_state, location_country, privacy_settings)
values (pg_temp.id('b2'), '12 Hidden Street, Mangaluru', 'Mangaluru', 'Karnataka', 'India', '{"location_visibility":"everyone"}')
on conflict (user_id) do update set location = excluded.location, location_city = excluded.location_city, location_state = excluded.location_state,
  location_country = excluded.location_country, privacy_settings = excluded.privacy_settings;
select pg_temp.as_member('a1');
do $$ begin
  assert (select location from public.profiles where id = pg_temp.id('b2')) = 'Mangaluru, Karnataka', 'the profile shows the town';
  assert (select location from public.get_profile_location(pg_temp.id('b2'))) = 'Mangaluru, Karnataka', 'and so does the location lookup';
end $$;
select pg_temp.as_member('b2');
do $$ begin assert (select location from public.get_profile_location(pg_temp.id('b2'))) like '12 Hidden Street%', 'the member keeps their full text'; end $$;

-- Pictures of a post follow the post.
reset role;
do $$ begin assert (select not public from storage.buckets where id = 'post-media'), 'post pictures have no public address'; end $$;
insert into storage.objects (bucket_id, name) values ('post-media', 'posts/' || pg_temp.id('d4') || '/11111111-1111-1111-1111-1111111111d4/x.jpg'),
  ('post-media', 'posts/' || pg_temp.id('a1') || '/11111111-1111-1111-1111-1111111111a1/x.jpg');
set local role authenticated;
select pg_temp.as_member('b2');
do $$ begin
  assert (select count(*) from storage.objects where bucket_id = 'post-media' and name like '%' || pg_temp.id('d4') || '%') = 0, 'the picture of a private post is private';
  assert (select count(*) from storage.objects where bucket_id = 'post-media' and name like '%' || pg_temp.id('a1') || '%') = 1, 'the picture of a public post is not';
end $$;

-- Agreeing to the Community Guidelines comes before the first post, in the database too.
reset role;
update public.profiles set community_terms_accepted_at = null where id = pg_temp.id('b2');
set local role authenticated;
do $$ begin
  assert pg_temp.try($q$insert into public.posts (user_id, content) values (pg_temp.id('b2'), 'first')$q$) = '42501', 'no post before agreeing';
  assert not public.has_accepted_community_terms(pg_temp.id('a1')), 'whether someone else agreed is their business';
  update public.profiles set community_terms_accepted_at = now() where id = pg_temp.id('b2');
  assert pg_temp.try($q$insert into public.posts (user_id, content) values (pg_temp.id('b2'), 'first')$q$) = 'ok', 'posting works after agreeing';
end $$;
select 'review_privacy: all assertions passed';
rollback;
