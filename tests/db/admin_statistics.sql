-- The overview figures and the verified badge.
begin;
--include admin_setup.inc
create function pg_temp.request() returns text language sql as $$ select set_config('request.headers', jsonb_build_object('x-sinc-admin-login', 'by-the-website', 'x-request-id', gen_random_uuid())::text, true) $$;
-- Only what this test makes counts, until the rollback.
set local session_replication_role = replica;
update public.profiles set created_at = now() - interval '3 years';
delete from public.posts; delete from public.post_comments; delete from public.post_likes; delete from public.verification_requests;
update public.profiles set created_at = now() where id = pg_temp.id('member');
update public.profiles set created_at = now() - interval '8 days' where id in (pg_temp.id('member2'), pg_temp.id('support'));
update public.profiles set created_at = now() - interval '45 days' where id = pg_temp.id('revoked');
insert into public.posts (user_id, content, domain, created_at) values (pg_temp.id('member'), 'a', 'tech', now()), (pg_temp.id('member'), 'b', 'tech', now() - interval '9 days'),
  (pg_temp.id('member'), 'c', 'food', now() - interval '20 days'), (pg_temp.id('member2'), 'd', 'ai', now() - interval '400 days');
set local session_replication_role = origin;
set local role authenticated;

-- 1. Figures, periods and empty days.
do $$
declare v jsonb;
begin
  perform pg_temp.login('support');
  v := public.admin_dashboard('Asia/Kolkata');
  assert v #>> '{totals,members}' = (select count(*)::text from public.profiles), 'total members';
  assert v #>> '{totals,posts}' = '4', 'total posts';
  assert v -> 'joined' = '{"today":1,"yesterday":0,"week":1,"week_before":2,"month":3,"month_before":1}', (v -> 'joined')::text;
  assert v #>> '{posted,month}' = '3' and v #>> '{posted,week_before}' = '1', (v -> 'posted')::text;
  assert jsonb_array_length(v #> '{over_time,day}') = 30 and jsonb_array_length(v #> '{over_time,week}') = 12 and jsonb_array_length(v #> '{over_time,month}') = 12, 'every step is there';
  assert (select sum((d ->> 'members')::int) from jsonb_array_elements(v #> '{over_time,day}') d) = 3, 'days add up';
  assert (select sum((d ->> 'members')::int) from jsonb_array_elements(v #> '{over_time,month}') d) = 4, 'months add up';
  assert v #>> '{over_time,day,29,from}' = to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD'), 'the last day is today where the reader is';
  assert v -> 'hubs' = '[{"id":"tech","posts":2},{"id":"food","posts":1}]', (v -> 'hubs')::text;
  assert v::text !~ 't_member|Test |@', 'no names for a role that decides nothing';
  assert jsonb_typeof(v -> 'verification') = 'null' and jsonb_typeof(v -> 'reports') = 'null', 'support decides neither';
  assert public.admin_dashboard('Nowhere/Land') #>> '{over_time,day,29,from}' = to_char(now() at time zone 'UTC', 'YYYY-MM-DD'), 'an unknown time zone';
  assert public.admin_dashboard() ? 'totals' and public.admin_dashboard(null) ? 'totals', 'without a time zone';
end $$;

-- 2. A member asks once, only as themselves, and cannot answer it.
do $$
declare n int;
begin
  perform pg_temp.login('member');
  update public.profiles set role = 'Designer', profession_type = 'student', skills = '{a,b,c}', domains = '{tech}', location_city = 'Pune', location_country = 'India' where id = auth.uid();
  perform public.request_verification(true);
  perform public.request_verification(true);
  assert (select count(*) from public.verification_requests) = 1, 'asked twice is one request';
  begin insert into public.verification_requests (user_id) values (pg_temp.id('member2')); assert false, 'for someone else'; exception when insufficient_privilege then null; end;
  begin insert into public.verification_requests (user_id, status) values (auth.uid(), 'approved'); assert false, 'approved by themselves'; exception when insufficient_privilege then null; end;
  begin
    update public.verification_requests set status = 'approved';
    get diagnostics n = row_count;
    assert n = 0, 'answered by themselves';
  exception when insufficient_privilege then null; end;
  perform pg_temp.login('member2');
  assert (select count(*) from public.verification_requests) = 0, 'someone else''s request';
end $$;

-- 3. Who decides.
do $$
declare who text; got text;
begin
  foreach who in array array['support','member','revoked','expired'] loop
    perform pg_temp.login(who); perform pg_temp.request();
    got := pg_temp.code('select public.admin_set_verified(pg_temp.id(''member''), true, ''a good reason'')');
    assert got = case who when 'support' then 'not_allowed' else 'not_found' end, who || ': ' || got;
  end loop;
  perform pg_temp.login('owner', 'aal1');
  assert pg_temp.code('select public.admin_set_verified(pg_temp.id(''member''), true, ''a good reason'')') = 'not_found', 'without a code';
  perform pg_temp.login('moderator'); perform pg_temp.request();
  assert public.admin_dashboard() #>> '{verification,waiting}' = '1' and public.admin_dashboard() #>> '{verification,oldest,0,person,username}' = 't_member', 'the list';
  assert public.admin_member(pg_temp.id('member')) ->> 'verification_requested_at' is not null, 'the member page';
  assert public.admin_set_verified(pg_temp.id('moderator'), true, 'a good reason') ->> 'code' = 'not_allowed', 'their own badge';
  assert public.admin_set_verified(pg_temp.id('member'), true, ' ') ->> 'code' = 'reason_needed';
  assert public.admin_set_verified(pg_temp.id('member2'), false, 'a good reason') ->> 'code' = 'invalid', 'nothing to take away';
  assert public.admin_set_verified(gen_random_uuid(), true, 'a good reason') ->> 'code' = 'invalid', 'nobody';
end $$;

-- 4. Decline, ask again, approve (twice with one request), take away. The member is told each time.
do $$
declare v jsonb;
begin
  perform pg_temp.login('moderator'); perform pg_temp.request();
  assert public.admin_set_verified(pg_temp.id('member'), false, 'Add a photo first') ->> 'ok' = 'true';
  assert public.admin_dashboard() #>> '{verification,waiting}' = '0';
  perform pg_temp.login('member');
  assert (select status from public.verification_requests) = 'declined' and not (select is_verified from public.profiles where id = auth.uid());
end $$;
reset role;
update public.verification_requests set decided_at = now() - interval '8 days'; -- asking again is possible after a week
set local role authenticated;
do $$
begin
  perform pg_temp.login('member');
  perform public.request_verification(true);
  perform pg_temp.login('owner'); perform pg_temp.request();
  assert public.admin_set_verified(pg_temp.id('member'), true, 'Checked the documents') ->> 'ok' = 'true';
  assert public.admin_set_verified(pg_temp.id('member'), true, 'Checked the documents') ->> 'ok' = 'true', 'the same request again';
  perform pg_temp.request();
  assert public.admin_set_verified(pg_temp.id('member'), true, 'Checked the documents') ->> 'code' = 'invalid', 'has it already';
  assert (select is_verified and verification_status = 'verified' from public.profiles where id = pg_temp.id('member'));
  assert public.admin_dashboard() #>> '{totals,verified}' = (select count(*)::text from public.profiles where is_verified);
  perform pg_temp.request();
  assert public.admin_set_verified(pg_temp.id('member'), false, 'The account changed hands') ->> 'ok' = 'true';
  perform pg_temp.login('member');
  assert (select count(*) from public.my_notices()) = 3, 'told three times';
  assert exists (select 1 from public.my_notices() where message like '%declined. Add a photo first') and not exists (select 1 from public.my_notices() where message like '%documents%'), 'the note of an approval stays inside';
  begin update public.profiles set is_verified = true where id = auth.uid(); assert false, 'gave themselves the badge'; exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin assert (select array_agg(action order by created_at, action) from public.admin_log where result = 'done') @> array['decline_verification','verify_member','remove_verification'], 'in the log'; end $$;
rollback;
