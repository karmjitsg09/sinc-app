-- Instagram-style public/private follow workflow.
-- Verifies all 10 scenarios inside a transaction that is always rolled back.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
select ('20000000-0000-0000-0000-0000000000' || k)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  'follow_' || k || '@example.test', jsonb_build_object('full_name', n), now(), now()
from (values ('a1', 'Alice'), ('b2', 'Bob'), ('c3', 'Carol')) v(k, n);

-- A and B are PUBLIC; C is PRIVATE.
update public.profiles set is_private = false where id in ('20000000-0000-0000-0000-0000000000a1', '20000000-0000-0000-0000-0000000000b2');
update public.profiles set is_private = true where id = '20000000-0000-0000-0000-0000000000c3';

create function pg_temp.u(k text) returns uuid language sql immutable as $$
  select ('20000000-0000-0000-0000-0000000000' || k)::uuid
$$;
create function pg_temp.be(k text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(k), 'role', 'authenticated')::text, true),
         set_config('request.jwt.claim.sub', pg_temp.u(k)::text, true);
$$;
create function pg_temp.try(q text) returns text language plpgsql as $$
begin execute q; return 'ok'; exception when others then return sqlstate; end $$;

set local role authenticated;

-- 1 & 2: User A follows User B (public) -> auto-accepted immediately, follower count increases, no pending request.
select pg_temp.be('a1');
insert into public.follow_requests (follower_user_id, following_user_id, status)
values (pg_temp.u('a1'), pg_temp.u('b2'), 'pending');

do $$
declare
  st text;
  acc timestamptz;
  b_counts record;
  a_counts record;
begin
  select status, accepted_at into st, acc
  from public.follow_requests
  where follower_user_id = pg_temp.u('a1') and following_user_id = pg_temp.u('b2');
  assert st = 'accepted', 'public follow must auto-accept, got ' || coalesce(st, 'null');
  assert acc is not null, 'auto-accepted follow must set accepted_at';

  select * into b_counts from public.get_follow_counts(pg_temp.u('b2'));
  assert b_counts.followers = 1 and b_counts.following = 0, 'B has 1 follower and 0 following';

  select * into a_counts from public.get_follow_counts(pg_temp.u('a1'));
  assert a_counts.followers = 0 and a_counts.following = 1, 'A has 0 followers and 1 following (not mutual)';

  assert exists (select 1 from public.get_follow_list(pg_temp.u('b2'), 'followers') where id = pg_temp.u('a1')),
    'A immediately appears in B followers list';

  -- 3: new_follower notification works; fake follow_request notification is rejected.
  assert pg_temp.try(format($q$
    insert into public.notifications (recipient_id, actor_id, type, title, message, entity_type, entity_id)
    values (%L, %L, 'new_follower', 'New Follower', 'msg', 'user', %L)
  $q$, pg_temp.u('b2'), pg_temp.u('a1'), pg_temp.u('a1')::text)) = 'ok', 'new_follower notification accepted for auto-accepted follow';

  assert not public.is_valid_notification_event(pg_temp.u('a1'), pg_temp.u('b2'), 'follow_request', 'follow_request',
    (select id::text from public.follow_requests where follower_user_id = pg_temp.u('a1') and following_user_id = pg_temp.u('b2'))),
    'a public follow is not a request event';

  -- 8: duplicate follow and self-follow are prevented.
  assert pg_temp.try(format($q$
    insert into public.follow_requests (follower_user_id, following_user_id, status)
    values (%L, %L, 'pending')
  $q$, pg_temp.u('a1'), pg_temp.u('b2'))) = '23505', 'duplicate follow must fail';

  assert pg_temp.try(format($q$
    insert into public.follow_requests (follower_user_id, following_user_id, status)
    values (%L, %L, 'pending')
  $q$, pg_temp.u('a1'), pg_temp.u('a1'))) = '23514', 'self-follow must fail';
end $$;

-- 4: User B independently follows User A back.
select pg_temp.be('b2');
insert into public.follow_requests (follower_user_id, following_user_id, status)
values (pg_temp.u('b2'), pg_temp.u('a1'), 'pending');
do $$
declare b_counts record; a_counts record;
begin
  select * into b_counts from public.get_follow_counts(pg_temp.u('b2'));
  select * into a_counts from public.get_follow_counts(pg_temp.u('a1'));
  assert b_counts.followers = 1 and b_counts.following = 1, 'B now has 1/1 after following back';
  assert a_counts.followers = 1 and a_counts.following = 1, 'A now has 1/1 after B follows back';
end $$;

-- 9: Unfollow removes ONLY the caller's outgoing row, preserving the reverse follow.
delete from public.follow_requests where follower_user_id = pg_temp.u('b2') and following_user_id = pg_temp.u('a1');
do $$
declare b_counts record; a_counts record;
begin
  select * into b_counts from public.get_follow_counts(pg_temp.u('b2'));
  select * into a_counts from public.get_follow_counts(pg_temp.u('a1'));
  assert b_counts.followers = 1 and b_counts.following = 0, 'unfollowing A leaves A following B';
  assert a_counts.followers = 0 and a_counts.following = 1, 'A keeps following B';
end $$;

-- 5: User A follows User C (private) -> stays pending; follower cannot self-accept.
select pg_temp.be('a1');
insert into public.follow_requests (follower_user_id, following_user_id, status)
values (pg_temp.u('a1'), pg_temp.u('c3'), 'pending');
do $$
declare st text; c_counts record;
begin
  select status into st from public.follow_requests where follower_user_id = pg_temp.u('a1') and following_user_id = pg_temp.u('c3');
  assert st = 'pending', 'private account follow must remain pending';
  select * into c_counts from public.get_follow_counts(pg_temp.u('c3'));
  assert c_counts.followers = 0, 'pending request does not increment follower count';
  assert pg_temp.try(format($q$
    update public.follow_requests set status = 'accepted' where follower_user_id = %L and following_user_id = %L
  $q$, pg_temp.u('a1'), pg_temp.u('c3'))) = '42501', 'follower cannot self-accept private request';
end $$;

-- 6: User C accepts -> User A becomes a follower, count increases to 1.
select pg_temp.be('c3');
update public.follow_requests set status = 'accepted' where follower_user_id = pg_temp.u('a1') and following_user_id = pg_temp.u('c3');
do $$
declare c_counts record;
begin
  select * into c_counts from public.get_follow_counts(pg_temp.u('c3'));
  assert c_counts.followers = 1 and c_counts.following = 0, 'C has 1 follower and 0 following after accepting A';
end $$;

-- 7: User B requests User C (private), User C rejects -> B is not added as follower.
select pg_temp.be('b2');
insert into public.follow_requests (follower_user_id, following_user_id, status)
values (pg_temp.u('b2'), pg_temp.u('c3'), 'pending');
select pg_temp.be('c3');
update public.follow_requests set status = 'rejected' where follower_user_id = pg_temp.u('b2') and following_user_id = pg_temp.u('c3');
do $$
declare c_counts record; acc timestamptz;
begin
  select * into c_counts from public.get_follow_counts(pg_temp.u('c3'));
  assert c_counts.followers = 1, 'rejecting B must not add B to C followers';
  select accepted_at into acc from public.follow_requests where follower_user_id = pg_temp.u('b2') and following_user_id = pg_temp.u('c3');
  assert acc is null, 'rejected request has null accepted_at';
end $$;

-- 10: Switching public -> private preserves existing followers; switching private -> public promotes pending (not rejected).
select pg_temp.be('b2');
update public.profiles set is_private = true where id = pg_temp.u('b2');
do $$
declare b_counts record;
begin
  assert (select count(*) from public.notifications where actor_id = pg_temp.u('a1') and type = 'new_follower') = 1,
    'exactly one public notification after client replay';
  assert not exists (select from public.notifications where actor_id = pg_temp.u('a1') and type = 'follow_request'),
    'no public request notification';
  select * into b_counts from public.get_follow_counts(pg_temp.u('b2'));
  assert b_counts.followers = 1, 'switching public->private preserves existing accepted follower A';
end $$;

-- A delayed client insert must not recreate a notification B already read.
update public.notifications set is_read = true where actor_id = pg_temp.u('a1') and type = 'new_follower';
select pg_temp.be('a1');
insert into public.notifications (recipient_id, actor_id, type, title, message, entity_type, entity_id)
values (pg_temp.u('b2'), pg_temp.u('a1'), 'new_follower', 'New Follower', 'retry', 'user', pg_temp.u('a1')::text);
select pg_temp.be('b2');
do $$ begin
  assert (select count(*) from public.notifications where actor_id = pg_temp.u('a1') and type = 'new_follower') = 1,
    'late client replay must not duplicate a read event';
end $$;

-- C requests B while B is private (stays pending), creates unread notification, then B switches private->public (C auto-promoted!).
select pg_temp.be('c3');
insert into public.follow_requests (follower_user_id, following_user_id, status)
values (pg_temp.u('c3'), pg_temp.u('b2'), 'pending');
do $$
declare req_id uuid;
begin
  select id into req_id from public.follow_requests where follower_user_id = pg_temp.u('c3') and following_user_id = pg_temp.u('b2');
  insert into public.notifications (recipient_id, actor_id, type, title, message, entity_type, entity_id)
  values (pg_temp.u('b2'), pg_temp.u('c3'), 'follow_request', 'Follow Request', 'msg', 'follow_request', req_id::text);
end $$;
select pg_temp.be('b2');
do $$ begin
  assert (select count(*) from public.notifications where actor_id = pg_temp.u('c3') and type = 'follow_request') = 1,
    'private request notification deduplicated';
end $$;
update public.profiles set is_private = false where id = pg_temp.u('b2');
do $$
declare c_st text; b_counts record;
begin
  select status into c_st from public.follow_requests where follower_user_id = pg_temp.u('c3') and following_user_id = pg_temp.u('b2');
  assert c_st = 'accepted', 'switching private->public promotes pending requests to accepted';
  select * into b_counts from public.get_follow_counts(pg_temp.u('b2'));
  assert b_counts.followers = 2, 'B now has both A and C as followers';
  assert not exists (
    select 1 from public.notifications
    where recipient_id = pg_temp.u('b2') and type = 'follow_request' and is_read = false
  ), 'unread follow_request notifications on B are marked read when switching private->public';
end $$;
select pg_temp.be('c3');
do $$ begin
  assert pg_temp.try(format($q$
    insert into public.notifications (recipient_id, actor_id, type, title, message, entity_type, entity_id)
    select following_user_id, follower_user_id, 'follow_request', 'Request', 'stale', 'follow_request', id::text
      from public.follow_requests where follower_user_id = %L and following_user_id = %L
  $q$, pg_temp.u('c3'), pg_temp.u('b2'))) = '42501', 'stale request after promotion must still fail RLS';
  assert exists (
    select 1 from public.notifications
    where recipient_id = pg_temp.u('c3') and actor_id = pg_temp.u('b2') and type = 'follow_accepted'
  ), 'C receives a follow_accepted notification when B switches private->public';
end $$;

-- Rejected row on C stays rejected when C switches private->public.
select pg_temp.be('c3');
update public.profiles set is_private = false where id = pg_temp.u('c3');
do $$
declare b_st text;
begin
  select status into b_st from public.follow_requests where follower_user_id = pg_temp.u('b2') and following_user_id = pg_temp.u('c3');
  assert b_st = 'rejected', 'switching private->public must not resurrect rejected requests';
end $$;

-- Re-following C after C becomes public auto-accepts immediately.
select pg_temp.be('b2');
update public.follow_requests set status = 'pending' where follower_user_id = pg_temp.u('b2') and following_user_id = pg_temp.u('c3');
do $$
declare b_st text;
begin
  select status into b_st from public.follow_requests where follower_user_id = pg_temp.u('b2') and following_user_id = pg_temp.u('c3');
  assert b_st = 'accepted', 're-following a now-public account must auto-accept';
end $$;

-- Suspended profiles can change visibility but cannot gain followers.
reset role;
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
values ('20000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  'follow_d4@example.test', jsonb_build_object('full_name', 'Dan'), now(), now());
update public.profiles set is_private = true where id = pg_temp.u('b2');
insert into public.follow_requests (follower_user_id, following_user_id, status)
values (pg_temp.u('d4'), pg_temp.u('b2'), 'pending');
insert into public.member_suspensions (user_id, reason, created_by_role)
values (pg_temp.u('b2'), 'Test suspension', 'owner');

set local role authenticated;
select pg_temp.be('b2');
do $$
declare d_st text;
begin
  assert pg_temp.try(format($q$
    update public.follow_requests set status = 'accepted' where follower_user_id = %L and following_user_id = %L
  $q$, pg_temp.u('d4'), pg_temp.u('b2'))) = 'P0001', 'suspended member cannot directly accept follow request';

  update public.profiles set is_private = false where id = pg_temp.u('b2');
  select status into d_st from public.follow_requests where follower_user_id = pg_temp.u('d4') and following_user_id = pg_temp.u('b2');
  assert d_st = 'rejected', 'suspended owner cannot gain followers by switching to public';
end $$;

reset role;
select pg_temp.be('a1');
update public.profiles set is_private = true where id = pg_temp.u('a1');
insert into public.follow_requests(follower_user_id, following_user_id, status)
values (pg_temp.u('d4'), pg_temp.u('a1'), 'pending');
insert into public.blocked_users (blocker_user_id, blocked_user_id) values (pg_temp.u('a1'), pg_temp.u('d4'));
update public.profiles set is_private = false where id = pg_temp.u('a1');
do $$ begin
  assert not exists (select from public.follow_requests where follower_user_id = pg_temp.u('d4')
    and following_user_id = pg_temp.u('a1') and status <> 'rejected'), 'blocked request never promoted';
end $$;
set local role authenticated;
select pg_temp.be('d4');
do $$
begin
  assert pg_temp.try(format('insert into public.follow_requests(follower_user_id,following_user_id,status) values (%L,%L,''pending'')',
    pg_temp.u('d4'), pg_temp.u('b2'))) = '42501', 'another member suspension stays private';
  assert pg_temp.try(format('insert into public.follow_requests(follower_user_id,following_user_id,status) values (%L,%L,''pending'')',
    pg_temp.u('d4'), pg_temp.u('a1'))) = '42501', 'blocked follow refused';
end $$;

select 'instagram_follow_system: all assertions passed';
rollback;
