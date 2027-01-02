-- Activity Status & Last Seen privacy controls.
-- Verifies server-side enforcement across RPCs, RLS, private profiles, blocks, and realtime broadcasts.
-- Runs inside a transaction that is always rolled back.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
select ('10000000-0000-0000-0000-0000000000' || k)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  'activity_' || k || '@example.test', jsonb_build_object('full_name', n), now(), now()
from (values ('a1', 'Alice'), ('b2', 'Bob'), ('c3', 'Carol'), ('d4', 'Dave')) v(k, n);

create function pg_temp.u(k text) returns uuid language sql immutable as $$
  select ('10000000-0000-0000-0000-0000000000' || k)::uuid
$$;
create function pg_temp.be(k text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(k), 'role', 'authenticated')::text, true),
         set_config('request.jwt.claim.sub', pg_temp.u(k)::text, true);
$$;
create function pg_temp.conv_member(cid uuid, target uuid) returns jsonb language sql as $$
  select m
  from jsonb_array_elements(public.get_conversations(cid) #> '{0,members}') m
  where m ->> 'id' = target::text
$$;
create function pg_temp.refused(q text) returns boolean language plpgsql as $$
begin execute q; return false; exception when insufficient_privilege then return true; end $$;

-- A & B share a direct chat; C and D do not share a chat with A.
set local role authenticated;
select pg_temp.be('a1');
create temp table state (k text primary key, id uuid);
grant all on state to authenticated;
insert into state select 'dm_ab', public.get_or_create_direct_conversation(pg_temp.u('b2'));
insert into public.messages (conversation_id, sender_id, content)
select id, pg_temp.u('a1'), 'hi bob' from state where k = 'dm_ab';

-- Record genuine online activity for A, B, C (no privacy rows yet -> defaults to ON for both).
select public.touch_presence(true);
select pg_temp.be('b2');
select public.touch_presence(true);
select pg_temp.be('c3');
select public.touch_presence(true);

-- Scenario 1: Default (both ON) — B sees A online with timestamp in chat and profile.
select pg_temp.be('b2');
do $$
declare
  dm uuid := (select id from state where k = 'dm_ab');
  m jsonb := pg_temp.conv_member(dm, pg_temp.u('a1'));
  p record;
  pr record;
begin
  assert (m ->> 'online')::boolean is true, 'default: chat shows A online';
  assert m ->> 'last_seen_at' is not null, 'default: chat shows A last_seen_at';
  select * into p from public.get_presence(array[pg_temp.u('a1')]);
  assert p.online is true and p.last_seen_at is not null, 'default: get_presence shows A online + last_seen_at';
  select * into pr from public.get_profile_activity_status(pg_temp.u('a1'));
  assert pr.online is true and pr.last_seen_at is not null, 'default: profile shows A online + last_seen_at';
  assert not exists (select 1 from public.user_presence where user_id = pg_temp.u('a1')), 'RLS blocks direct read of another user_presence row';
  assert not exists (select 1 from public.user_private_details where user_id = pg_temp.u('a1')), 'RLS blocks direct read of another user_private_details row';
end $$;

-- Scenario 2: A disables BOTH settings -> zero leakage in RPCs or realtime events.
select pg_temp.be('a1');
insert into public.user_private_details (user_id, show_online_status, show_last_seen)
values (pg_temp.u('a1'), false, false)
on conflict (user_id) do update
  set show_online_status = false, show_last_seen = false, updated_at = now();

reset role;
do $$
declare
  ev jsonb;
  before_count bigint;
  after_count bigint;
begin
  select payload into ev
  from realtime.messages
  where topic = 'inbox:' || pg_temp.u('b2')::text and event = 'presence'
  order by inserted_at desc limit 1; -- ids are random
  assert ev is not null and (ev ->> 'online')::boolean is false and ev -> 'last_seen_at' = 'null'::jsonb,
    'toggling both off broadcasts sanitized presence: ' || coalesce(ev::text, 'null');

  select count(*) into before_count from realtime.messages where topic = 'inbox:' || pg_temp.u('b2')::text and event = 'presence';
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('a1'), 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.touch_presence(false);
  perform public.touch_presence(true);
  reset role;
  select count(*) into after_count from realtime.messages where topic = 'inbox:' || pg_temp.u('b2')::text and event = 'presence';
  assert after_count = before_count, 'touch_presence must not emit realtime events when both settings are off';
  assert (select online from public.user_presence where user_id = pg_temp.u('a1')) is true, 'internal presence still updates accurately';
end $$;

set local role authenticated;
select pg_temp.be('b2');
do $$
declare
  dm uuid := (select id from state where k = 'dm_ab');
  m jsonb := pg_temp.conv_member(dm, pg_temp.u('a1'));
  p record;
  pr record;
begin
  assert (m ->> 'online')::boolean is false and m -> 'last_seen_at' = 'null'::jsonb, 'both off: chat hides online and last_seen_at';
  select * into p from public.get_presence(array[pg_temp.u('a1')]);
  assert p.user_id = pg_temp.u('a1') and p.online is false and p.last_seen_at is null, 'both off: get_presence returns masked row to clear client cache';
  select * into pr from public.get_profile_activity_status(pg_temp.u('a1'));
  assert pr.online is false and pr.last_seen_at is null, 'both off: profile returns false/null';
end $$;

-- Scenario 3: A enables online status, disables last seen.
select pg_temp.be('a1');
update public.user_private_details set show_online_status = true, show_last_seen = false where user_id = pg_temp.u('a1');
select pg_temp.be('b2');
do $$
declare
  dm uuid := (select id from state where k = 'dm_ab');
  m jsonb := pg_temp.conv_member(dm, pg_temp.u('a1'));
  p record;
  pr record;
begin
  assert (m ->> 'online')::boolean is true and m -> 'last_seen_at' = 'null'::jsonb, 'online only (active): chat shows online, hides last_seen_at';
  select * into p from public.get_presence(array[pg_temp.u('a1')]);
  assert p.online is true and p.last_seen_at is null, 'online only (active): get_presence hides last_seen_at';
  select * into pr from public.get_profile_activity_status(pg_temp.u('a1'));
  assert pr.online is true and pr.last_seen_at is null, 'online only (active): profile hides last_seen_at';
end $$;

-- When A goes offline with online-only, B sees neither online nor last_seen_at.
select pg_temp.be('a1');
select public.touch_presence(false);
select pg_temp.be('b2');
do $$
declare
  pr record;
begin
  select * into pr from public.get_profile_activity_status(pg_temp.u('a1'));
  assert pr.online is false and pr.last_seen_at is null, 'online only (offline): profile hides both';
end $$;

-- Scenario 4: A disables online status, enables last seen (even while genuinely online).
select pg_temp.be('a1');
select public.touch_presence(true);
update public.user_private_details set show_online_status = false, show_last_seen = true where user_id = pg_temp.u('a1');
reset role;
do $$
declare
  ev jsonb;
  before_count bigint;
  after_count bigint;
begin
  select payload into ev
  from realtime.messages
  where topic = 'inbox:' || pg_temp.u('b2')::text and event = 'presence'
  order by inserted_at desc limit 1; -- ids are random
  assert ev is not null and (ev ->> 'online')::boolean is false and ev ->> 'last_seen_at' is not null,
    'last seen only broadcasts online=false with timestamp: ' || coalesce(ev::text, 'null');

  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('a1'), 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.touch_presence(false); -- going away is sent, because last seen may be shown
  reset role;
  select count(*) into before_count from realtime.messages where topic = 'inbox:' || pg_temp.u('b2')::text and event = 'presence';
  set local role authenticated;
  perform public.touch_presence(true);
  reset role;
  select count(*) into after_count from realtime.messages where topic = 'inbox:' || pg_temp.u('b2')::text and event = 'presence';
  assert after_count = before_count, 'touch_presence(true) must not emit realtime event when show_online_status is off';
end $$;
set local role authenticated;
select pg_temp.be('b2');
do $$
declare
  dm uuid := (select id from state where k = 'dm_ab');
  m jsonb := pg_temp.conv_member(dm, pg_temp.u('a1'));
  p record;
  pr record;
begin
  assert (m ->> 'online')::boolean is false and m ->> 'last_seen_at' is not null, 'last seen only: chat hides online, shows last_seen_at';
  select * into p from public.get_presence(array[pg_temp.u('a1')]);
  assert p.online is false and p.last_seen_at is not null, 'last seen only: get_presence hides online, shows last_seen_at';
  select * into pr from public.get_profile_activity_status(pg_temp.u('a1'));
  assert pr.online is false and pr.last_seen_at is not null, 'last seen only: profile hides online, shows last_seen_at';
end $$;

-- Scenario 5 & 6: Independent settings per account + persistence across fresh sessions.
select pg_temp.be('c3');
insert into public.user_private_details (user_id, show_online_status, show_last_seen)
values (pg_temp.u('c3'), true, false)
on conflict (user_id) do update set show_online_status = true, show_last_seen = false;

select pg_temp.be('a1');
do $$
declare
  own_a record;
  b_status record;
  c_status record;
begin
  select show_online_status, show_last_seen into own_a from public.user_private_details where user_id = pg_temp.u('a1');
  assert own_a.show_online_status is false and own_a.show_last_seen is true, 'A preferences persist';
  select * into b_status from public.get_profile_activity_status(pg_temp.u('b2'));
  assert b_status.online is true and b_status.last_seen_at is not null, 'B remains default ON independent of A';
  select * into c_status from public.get_profile_activity_status(pg_temp.u('c3'));
  assert c_status.online is true and c_status.last_seen_at is null, 'C remains online-only independent of A and B';
end $$;

-- Scenario 7: Private profile, block enforcement, and anon rejection.
reset role;
update public.profiles set is_private = true where id = pg_temp.u('c3');
set local role authenticated;
select pg_temp.be('d4');
do $$ begin
  assert not exists (select 1 from public.get_profile_activity_status(pg_temp.u('c3'))), 'stranger cannot read activity status of private profile';
end $$;

reset role;
insert into public.blocked_users (blocker_user_id, blocked_user_id) values (pg_temp.u('a1'), pg_temp.u('b2'));
set local role authenticated;
select pg_temp.be('b2');
do $$ begin
  assert not exists (select 1 from public.get_presence(array[pg_temp.u('a1')])), 'blocked member gets no presence row';
  assert not exists (select 1 from public.get_profile_activity_status(pg_temp.u('a1'))), 'blocked member gets no profile activity row';
end $$;

-- Anonymous users cannot query profile activity status.
reset role;
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
set local role anon;
do $$ begin
  assert pg_temp.refused(format('select public.get_profile_activity_status(%L)', pg_temp.u('b2'))), 'anon cannot call get_profile_activity_status';
end $$;
reset role;
do $$ begin
  assert exists (
    select 1 from realtime.messages
    where topic = 'inbox:' || pg_temp.u('a1')::text and event = 'activity_privacy'
  ), 'owner receives activity_privacy sync event on own inbox';
end $$;

select 'activity_status_privacy: all assertions passed';
rollback;
