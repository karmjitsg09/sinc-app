-- The verified badge: completion, asking by hand and by itself, every step of a request, the verification team, and
-- what nobody may do.
begin;
--include admin_setup.inc
create function pg_temp.request() returns void language sql as $$ select set_config('request.headers', jsonb_build_object('x-sinc-admin-login', 'by-the-website', 'x-request-id', gen_random_uuid())::text, true) $$;
-- One call as someone, with a request number of its own; the code it answered with.
create function pg_temp.try(p_who text, p_sql text) returns text language plpgsql as $$
begin
  perform pg_temp.login(p_who); perform pg_temp.request();
  return pg_temp.code('select to_jsonb(' || p_sql || ')');
end $$;
create temp table made (name text primary key, id uuid);
grant select, insert, update, delete on made to authenticated;
create function pg_temp.r(p_name text) returns uuid language sql as $$ select id from made where name = p_name $$;

-- Two reviewers who are nothing else.
insert into people (name, id) values ('reviewer','00000000-0000-0000-0000-00000000ad11'), ('reviewer2','00000000-0000-0000-0000-00000000ad12'), ('hidden','00000000-0000-0000-0000-00000000ad13'), ('half','00000000-0000-0000-0000-00000000ad14');
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
 select id, '00000000-0000-0000-0000-000000000000','authenticated','authenticated', name||'@admin.test', '{}', now(), now() from people where name in ('reviewer','reviewer2','hidden','half');
update public.profiles p set username = 't_'||x.name, name = 'Test '||x.name from people x where p.id = x.id and x.name in ('reviewer','reviewer2','hidden','half');
insert into auth.sessions (id, user_id, created_at, updated_at, aal) select session, id, now(), now(), 'aal2' from people where name like 'reviewer%';
insert into admin_private.website_logins (session_id, secret_hash) select session, encode(sha256('by-the-website'), 'hex') from people where name like 'reviewer%';
insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at, secret) select gen_random_uuid(), id, 'totp', 'verified', now(), now(), 'x' from people where name like 'reviewer%';
insert into public.team_members (user_id, role, status, accepted_at, authenticator_verified_at) select id, 'verification_team', 'active', now() - interval '1 day', now() - interval '1 day' from people where name like 'reviewer%';
set local session_replication_role = replica;
delete from public.verification_events; delete from public.verification_requests; delete from public.member_notices;
set local session_replication_role = origin;
create function pg_temp.complete(p_name text) returns void language sql as $$
  update public.profiles set role = 'Product designer', profession_type = 'professional', skills = '{Figma,Research,Writing}', domains = '{design}', location_city = 'Pune', location_country = 'India' where id = pg_temp.id(p_name);
$$;
set local role authenticated;

-- 1. Completion: five required steps, 20% each, and a hidden location counts.
do $$
declare v jsonb;
begin
  perform pg_temp.login('member');
  v := public.my_verification();
  assert v ->> 'status' = 'not_eligible' and v ->> 'completion' = '0' and v ->> 'can_ask' = 'false' and v ->> 'mode' = 'both' and v ->> 'automatic' = 'false' and v -> 'request' = 'null', v::text;
  assert pg_temp.code('select public.request_verification(true)') = 'incomplete', 'an incomplete profile';
  update public.profiles set role = 'Member', profession_type = 'student', skills = '{a,b}' where id = auth.uid();
  assert public.my_verification() ->> 'completion' = '20', 'the default headline and two skills are not enough';
  perform pg_temp.complete('member');
  v := public.my_verification();
  assert v ->> 'status' = 'eligible' and v ->> 'completion' = '100' and v ->> 'can_ask' = 'true', v::text;
  insert into public.user_private_details (user_id, privacy_settings) values (auth.uid(), '{"location_visibility":"only_me"}')
    on conflict (user_id) do update set privacy_settings = excluded.privacy_settings;
  assert (select location_city is null from public.profiles where id = auth.uid()) and public.my_verification() ->> 'completion' = '100', 'a hidden location';
end $$;

-- 2. Asking by hand: agreement, one request, nothing sent on its own, no way around the function.
do $$
declare n int;
begin
  perform pg_temp.login('member');
  assert (select count(*) from public.verification_requests) = 0, 'a complete profile alone sends nothing';
  assert pg_temp.code('select public.request_verification(false)') = 'consent' and pg_temp.code('select public.request_verification(null)') = 'consent';
  assert public.request_verification(true) ->> 'status' = 'pending';
  assert public.request_verification(true) ->> 'status' = 'pending', 'pressed twice';
  assert (select count(*) from public.verification_requests) = 1, 'one request';
  begin insert into public.verification_requests (user_id) values (auth.uid()); assert false, 'written directly'; exception when insufficient_privilege then null; end;
  begin update public.verification_requests set status = 'approved'; assert false, 'approved by themselves'; exception when insufficient_privilege then null; end;
  begin delete from public.verification_requests; assert false, 'deleted'; exception when insufficient_privilege then null; end;
  begin perform assigned_to from public.verification_requests; assert false, 'who looks at it'; exception when insufficient_privilege then null; end;
  begin perform * from public.verification_events; assert false, 'the history'; exception when insufficient_privilege then null; end;
  begin insert into public.verification_preferences values (auth.uid(), true); assert false, 'the choice, directly'; exception when insufficient_privilege then null; end;
  begin update public.profiles set is_verified = true where id = auth.uid(); assert false, 'the badge'; exception when insufficient_privilege then null; end;
  begin update public.profiles set verification_status = 'verified' where id = auth.uid(); assert false, 'the status'; exception when insufficient_privilege then null; end;
  begin update public.team_members set role = 'owner'; get diagnostics n = row_count; assert n = 0; exception when insufficient_privilege then null; end;
  begin perform admin_private.verification_event(gen_random_uuid(), 'approved', 'team', null, null, null); assert false, 'inner function'; exception when insufficient_privilege then null; end;
  begin perform app_private.submit_if_complete(pg_temp.id('member2')); assert false, 'for someone else'; exception when insufficient_privilege then null; end;
  perform pg_temp.login('member2');
  assert (select count(*) from public.verification_requests) = 0, 'someone else''s request';
end $$;
reset role; insert into made select 'one', id from public.verification_requests where user_id = pg_temp.id('member'); set local role authenticated;

-- 3. Who may use what. Every function, every kind of person.
do $$
declare who text; call text; got text; want text;
  calls text[] := array['public.admin_verification_figures()', 'public.admin_verification_requests()', 'public.admin_verification_request(pg_temp.r(''one''))', 'public.admin_verification_news()',
    'public.admin_verification_decide(pg_temp.r(''one''), ''nothing'')', 'public.admin_verification_note(pg_temp.r(''one''), ''x'')', 'public.admin_verification_assign(pg_temp.r(''one''), null)',
    'public.admin_verification_decide(pg_temp.r(''one''), ''revoke'')', 'public.admin_set_verified(pg_temp.id(''member''), null, ''a good reason'')',
    'public.admin_verification_assign(pg_temp.r(''one''), pg_temp.id(''member2''))', 'public.admin_verification_team()', 'public.admin_verification_mode(''x'')'];
  i int;
begin
  foreach who in array array['member','member2','revoked','expired','support','reviewer','moderator','owner'] loop
    for i in 1 .. array_length(calls, 1) loop
      got := pg_temp.try(who, calls[i]);
      want := case when who in ('member','member2','revoked','expired') then 'not_found' when who = 'support' then 'not_allowed'
        when who = 'reviewer' and i > 7 then 'not_allowed' when who = 'moderator' and i > 9 then 'not_allowed' end;
      assert case when want is null then got not in ('not_found', 'not_allowed') else got = want end, format('%s: %s answered %s', who, calls[i], got);
    end loop;
  end loop;
  -- A reviewer reaches nothing else of the admin area.
  foreach call in array array['public.admin_team()', 'public.admin_dashboard()', 'public.admin_members()', 'public.admin_member(pg_temp.id(''member''))', 'public.admin_reports(''waiting'', null, null)',
    'public.admin_invite(''t_member'', ''owner'')', 'public.admin_change_role(pg_temp.id(''reviewer''), ''owner'', ''a good reason'')', 'public.admin_remove_team_member(pg_temp.id(''owner''), ''a good reason'')',
    'public.admin_act_on_member(pg_temp.id(''member''), ''ban_member'', ''a good reason'', null)'] loop
    got := pg_temp.try('reviewer', call);
    assert got = 'not_allowed', call || ' answered ' || got;
  end loop;
  perform pg_temp.login('reviewer', 'aal1');
  assert pg_temp.code('select public.admin_verification_requests()') = 'not_found', 'without a code';
  perform pg_temp.login('reviewer');
  assert not exists (select 1 from jsonb_array_elements(public.admin_activity()) l where l ->> 'actor_username' <> 't_reviewer'), 'only their own entries in the log';
end $$;

-- 4. More information: taken, asked, answered, approved. A note is never shown to the member.
do $$
declare v jsonb; it uuid := pg_temp.r('one');
begin
  assert pg_temp.try('reviewer', 'public.admin_verification_decide(pg_temp.r(''one''), ''start'')') = 'ok';
  assert pg_temp.try('reviewer', 'public.admin_verification_decide(pg_temp.r(''one''), ''start'')') = 'invalid', 'started already';
  assert pg_temp.try('reviewer2', 'public.admin_verification_decide(pg_temp.r(''one''), ''approve'', null, ''looks fine'')') = 'not_allowed', 'someone else is on it';
  assert pg_temp.try('moderator', 'public.admin_verification_assign(pg_temp.r(''one''), auth.uid())') = 'not_allowed', 'taken from someone else';
  assert pg_temp.try('reviewer', 'public.admin_verification_assign(pg_temp.r(''one''), pg_temp.id(''reviewer2''))') = 'not_allowed', 'given away';
  assert pg_temp.try('reviewer', 'public.admin_verification_note(pg_temp.r(''one''), ''A secret thought'')') = 'ok';
  assert pg_temp.try('reviewer', 'public.admin_verification_decide(pg_temp.r(''one''), ''ask_info'')') = 'reason_needed';
  perform pg_temp.login('member');
  assert pg_temp.code('select public.answer_verification(''Here it is'')') = 'invalid', 'nobody asked';
  assert public.my_verification() ->> 'status' = 'in_review';
  assert pg_temp.try('reviewer', 'public.admin_verification_decide(pg_temp.r(''one''), ''ask_info'', ''Which studio do you work for?'', ''Portfolio is empty'')') = 'ok';
  assert pg_temp.try('reviewer', 'public.admin_verification_decide(pg_temp.r(''one''), ''ask_info'', ''Which studio do you work for?'')') = 'invalid', 'asked twice';
  perform pg_temp.login('member');
  v := public.my_verification();
  assert v ->> 'status' = 'needs_info' and v ->> 'message' = 'Which studio do you work for?' and v ->> 'can_ask' = 'false', v::text;
  assert v::text !~ 'secret|Portfolio is empty|reviewer', 'nothing internal';
  assert exists (select 1 from public.my_notices() where message like '%Which studio%' and message !~ 'secret|Portfolio is empty|reviewer');
  assert pg_temp.code('select public.answer_verification(''abc'')') = 'invalid' and pg_temp.code('select public.answer_verification(repeat(''x'', 2001))') = 'invalid';
  assert pg_temp.code('select public.answer_verification(''   '')') = 'invalid';
  perform pg_temp.login('member2');
  assert pg_temp.code('select public.answer_verification(''I answer for them'')') = 'invalid', 'someone else';
  perform pg_temp.login('member');
  assert public.answer_verification('Studio North, https://example.com/me') ->> 'status' = 'in_review';
  perform pg_temp.login('reviewer');
  v := public.admin_verification_news();
  assert v ->> 'unread' = '1' and v #>> '{items,0,event}' = 'info_sent', v::text;
  assert public.admin_verification_news(true) ->> 'unread' = '1';
  v := public.admin_verification_request(it);
  assert v ->> 'info_text' like 'Studio North%' and v ->> 'status' = 'in_review' and v #>> '{assigned_to,username}' = 't_reviewer', v::text;
  assert v::text !~ 'Pune|India|admin\.test', 'no location, no email';
  assert v #>> '{steps,location}' = 'true' and v #>> '{profile,headline}' = 'Product designer';
  assert pg_temp.try('reviewer', 'public.admin_verification_decide(pg_temp.r(''one''), ''approve'')') = 'reason_needed', 'how it was checked';
  perform pg_temp.login('reviewer'); perform pg_temp.request();
  assert public.admin_verification_decide(it, 'approve', null, 'Called the studio') ->> 'ok' = 'true';
  assert public.admin_verification_decide(it, 'approve', null, 'Called the studio') ->> 'ok' = 'true', 'the same request again';
  assert pg_temp.try('owner', 'public.admin_verification_decide(pg_temp.r(''one''), ''approve'', null, ''Called the studio'')') = 'invalid', 'decided already';
  assert pg_temp.try('owner', 'public.admin_verification_decide(pg_temp.r(''one''), ''decline'', ''Too late'')') = 'invalid', 'no way back but removing';
  perform pg_temp.login('member');
  v := public.my_verification();
  assert v ->> 'status' = 'approved' and v ->> 'verified' = 'true' and v -> 'message' = 'null', v::text;
  assert (select is_verified and verification_status = 'verified' from public.profiles where id = auth.uid());
  assert public.request_verification(true) ->> 'status' = 'approved' and (select count(*) from public.verification_requests) = 1, 'asking with a badge changes nothing';
  assert (select count(*) from public.my_notices()) = 2 and not exists (select 1 from public.my_notices() where message ~ 'studio$|secret'), 'told twice, without the note';
end $$;

-- 5. Removed: not by a reviewer; the badge goes at once, the member may ask again after a week.
do $$
declare v jsonb;
begin
  assert pg_temp.try('reviewer', 'public.admin_verification_decide(pg_temp.r(''one''), ''revoke'', ''The account changed hands'')') = 'not_allowed';
  assert pg_temp.try('reviewer', 'public.admin_set_verified(pg_temp.id(''member''), false, ''The account changed hands'')') = 'not_allowed';
  assert pg_temp.try('moderator', 'public.admin_verification_decide(pg_temp.r(''one''), ''revoke'')') = 'reason_needed';
  assert pg_temp.try('moderator', 'public.admin_verification_decide(pg_temp.r(''one''), ''revoke'', ''The account changed hands'')') = 'ok';
  assert pg_temp.try('owner', 'public.admin_verification_decide(pg_temp.r(''one''), ''approve'', null, ''Give it back'')') = 'invalid', 'a removed badge needs a new request';
  perform pg_temp.login('member');
  v := public.my_verification();
  assert v ->> 'status' = 'revoked' and v ->> 'verified' = 'false' and v ->> 'message' = 'The account changed hands' and v ->> 'can_ask' = 'false', v::text;
  assert not (select is_verified from public.profiles where id = auth.uid()), 'the badge is gone';
  assert pg_temp.code('select public.request_verification(true)') = 'wait';
end $$;
-- All of this is one transaction with one now(), so the first request is made older past the trigger that guards its date.
reset role; set local session_replication_role = replica;
update public.verification_requests set created_at = now() - interval '1 millisecond', decided_at = now() - interval '8 days' where id = pg_temp.r('one'); set local session_replication_role = origin; set local role authenticated;

-- 6. Asked again, declined, approved after all by an owner only.
do $$
declare v jsonb;
begin
  perform pg_temp.login('member');
  assert public.my_verification() ->> 'can_ask' = 'true' and public.request_verification(true) ->> 'status' = 'pending';
  assert (select count(*) from public.verification_requests) = 2, 'the earlier one stays';
end $$;
reset role; insert into made select 'two', id from public.verification_requests where user_id = pg_temp.id('member') and status = 'pending'; set local role authenticated;
do $$
declare v jsonb;
begin
  assert pg_temp.try('reviewer2', 'public.admin_verification_decide(pg_temp.r(''two''), ''decline'')') = 'reason_needed';
  assert pg_temp.try('reviewer2', 'public.admin_verification_decide(pg_temp.r(''two''), ''decline'', ''We could not confirm the studio'')') = 'ok';
  assert pg_temp.try('reviewer2', 'public.admin_verification_decide(pg_temp.r(''two''), ''approve'', null, ''changed my mind'')') = 'not_allowed';
  assert pg_temp.try('moderator', 'public.admin_verification_decide(pg_temp.r(''two''), ''approve'', null, ''changed my mind'')') = 'not_allowed';
  perform pg_temp.login('member');
  assert public.my_verification() ->> 'status' = 'declined' and public.my_verification() ->> 'message' = 'We could not confirm the studio';
  assert pg_temp.code('select public.request_verification(true)') = 'wait', 'no flood of requests';
  assert pg_temp.try('owner', 'public.admin_verification_decide(pg_temp.r(''two''), ''approve'', null, ''Confirmed by phone'')') = 'ok', 'an owner overrides';
  perform pg_temp.login('owner');
  v := public.admin_verification_request(pg_temp.r('two'));
  assert (select array_agg(e ->> 'event' order by e ->> 'at') from jsonb_array_elements(v -> 'events') e) = '{submitted,declined,approved}', (v -> 'events')::text;
  assert v #>> '{earlier,0,status}' = 'revoked' and v ->> 'is_verified' = 'true';
  v := public.admin_verification_request(pg_temp.r('one'));
  assert (select array_agg(e ->> 'event' order by e ->> 'at') from jsonb_array_elements(v -> 'events') e) = '{submitted,started,note,info_requested,info_sent,approved,revoked}', (v -> 'events')::text;
  assert pg_temp.try('owner', 'public.admin_verification_decide(pg_temp.r(''one''), ''approve'', null, ''The older one'')') = 'invalid';
end $$;

-- 7. By itself: only when chosen, once, and never again after a decision.
do $$
declare v jsonb;
begin
  perform pg_temp.login('member2');
  assert public.set_verification_preference(true) ->> 'status' = 'not_eligible', 'chosen before the profile is complete';
  update public.profiles set role = 'Engineer', profession_type = 'student', skills = '{a,b,c}' where id = auth.uid();
  assert (select count(*) from public.verification_requests) = 0;
  perform pg_temp.complete('member2');
  v := public.my_verification();
  assert v ->> 'status' = 'pending' and v #>> '{request,source}' = 'automatic', v::text;
  perform pg_temp.complete('member2'); perform pg_temp.complete('member2');
  update public.user_private_details set location_city = 'Mumbai' where user_id = auth.uid();
  assert (select count(*) from public.verification_requests) = 1 and (select count(*) from public.my_notices()) = 1, 'once, and told once';
end $$;
reset role; insert into made select 'auto', id from public.verification_requests where user_id = pg_temp.id('member2'); set local role authenticated;
do $$
begin
  assert pg_temp.try('reviewer', 'public.admin_verification_decide(pg_temp.r(''auto''), ''decline'', ''Not this time'')') = 'ok';
  perform pg_temp.login('member2'); perform pg_temp.complete('member2'); perform public.set_verification_preference(true);
  assert (select count(*) from public.verification_requests) = 1, 'after a decline it is up to the member';
  -- Switched on with a complete profile: sent at once.
  perform pg_temp.login('support'); perform pg_temp.complete('support');
  assert public.my_verification() ->> 'status' = 'eligible';
  assert public.set_verification_preference(true) ->> 'status' = 'pending';
end $$;

-- 8. The setting: owner only, with a new code, and in the log.
do $$
begin
  perform pg_temp.login('owner', 'aal2', 3600); perform pg_temp.request();
  assert pg_temp.code('select public.admin_verification_mode(''manual'')') = 'code_needed';
  assert pg_temp.try('owner', 'public.admin_verification_mode(''sometimes'')') = 'invalid';
  assert pg_temp.try('owner', 'public.admin_verification_mode(''manual'')') = 'ok';
  perform pg_temp.login('hidden'); perform public.set_verification_preference(true); perform pg_temp.complete('hidden');
  assert public.my_verification() ->> 'status' = 'eligible', 'by hand only';
  perform pg_temp.login('hidden'); update public.profiles set is_private = true where id = auth.uid();
end $$;
reset role; delete from public.verification_preferences where user_id = pg_temp.id('hidden'); set local role authenticated;
do $$
begin
  assert pg_temp.try('owner', 'public.admin_verification_mode(''automatic'')') = 'ok';
  perform pg_temp.login('hidden'); perform pg_temp.complete('hidden');
  assert public.my_verification() ->> 'status' = 'eligible', 'a private profile is not sent without its owner''s word';
  perform public.set_verification_preference(false);
  update public.profiles set is_private = false where id = auth.uid(); perform pg_temp.complete('hidden');
  assert public.my_verification() ->> 'status' = 'eligible', 'switched off by the member';
  perform pg_temp.login('half'); perform pg_temp.complete('half');
  assert public.my_verification() ->> 'status' = 'pending', 'everyone else';
end $$;
reset role; insert into made select 'half', id from public.verification_requests where user_id = pg_temp.id('half'); set local role authenticated;

-- 9. Assigning, taking back, and a reviewer who leaves.
do $$
declare v jsonb;
begin
  assert pg_temp.try('owner', 'public.admin_verification_assign(pg_temp.r(''half''), pg_temp.id(''support''))') = 'invalid', 'support does not review';
  assert pg_temp.try('owner', 'public.admin_verification_assign(pg_temp.r(''half''), pg_temp.id(''revoked''))') = 'invalid';
  assert pg_temp.try('owner', 'public.admin_verification_assign(pg_temp.r(''half''), pg_temp.id(''reviewer2''))') = 'ok';
  perform pg_temp.login('reviewer2');
  v := public.admin_verification_news();
  assert exists (select 1 from jsonb_array_elements(v -> 'items') i where i ->> 'event' = 'assigned' and i ->> 'username' = 't_half'), v::text;
  assert public.admin_verification_requests('mine') ->> 'total' = '1' and public.admin_verification_requests('mine') #>> '{items,0,mine}' = 'true';
  perform pg_temp.login('reviewer');
  assert public.admin_verification_requests('mine') ->> 'total' = '0' and not exists (select 1 from jsonb_array_elements(public.admin_verification_news() -> 'items') i where i ->> 'username' = 't_half'), 'not their business any more';
  assert pg_temp.try('owner', 'public.admin_verification_assign(pg_temp.r(''half''), pg_temp.id(''reviewer''))') = 'ok', 'given to someone else';
  assert pg_temp.try('reviewer', 'public.admin_verification_decide(pg_temp.r(''half''), ''start'')') = 'ok';
  perform pg_temp.login('owner');
  v := public.admin_verification_team();
  assert v::text !~ 't_support' and (select x -> 'waiting' from jsonb_array_elements(v) x where x #>> '{person,username}' = 't_reviewer') = '1', v::text;
  assert public.admin_verification_requests('to:t_reviewer') ->> 'total' = '1' and public.admin_verification_requests('to:t_reviewer2') ->> 'total' = '0', 'one reviewer''s list';
  assert (select x -> 'declined' from jsonb_array_elements(v) x where x #>> '{person,username}' = 't_reviewer2') = '1', v::text;
  assert pg_temp.try('owner', 'public.admin_change_role(pg_temp.id(''reviewer''), ''support'', ''Moves to support'')') = 'ok';
  perform pg_temp.login('owner');
  v := public.admin_verification_request(pg_temp.r('half'));
  assert v ->> 'status' = 'pending' and v -> 'assigned_to' = 'null' and v #>> '{events,0,event}' = 'released', v::text;
  assert pg_temp.try('reviewer', 'public.admin_verification_requests()') = 'not_allowed', 'the role is gone at once';
  assert pg_temp.try('owner', 'public.admin_invite(''t_member2'', ''verification_team'')') = 'ok' and pg_temp.try('owner', 'public.admin_invite(''t_member'', ''verifier'')') = 'invalid';
end $$;

-- 10. Their own request, a suspended account, and a profile that is no longer complete.
do $$
begin
  perform pg_temp.login('moderator'); perform pg_temp.complete('moderator');
  assert public.my_verification() ->> 'status' = 'pending';
end $$;
reset role; insert into made select 'own', id from public.verification_requests where user_id = pg_temp.id('moderator'); set local role authenticated;
do $$
begin
  assert pg_temp.try('moderator', 'public.admin_verification_decide(pg_temp.r(''own''), ''approve'', null, ''I know myself'')') = 'not_allowed';
  assert pg_temp.try('moderator', 'public.admin_verification_request(pg_temp.r(''own''))') = 'not_allowed', 'what is written about them';
  assert pg_temp.try('moderator', 'public.admin_verification_note(pg_temp.r(''own''), ''I know myself'')') = 'not_allowed';
  assert pg_temp.try('owner', 'public.admin_verification_assign(pg_temp.r(''own''), pg_temp.id(''moderator''))') = 'invalid';
  perform pg_temp.login('half'); update public.profiles set skills = '{}' where id = auth.uid();
  assert pg_temp.try('reviewer2', 'public.admin_verification_decide(pg_temp.r(''half''), ''approve'', null, ''Looked fine'')') = 'invalid', 'no longer complete';
  perform pg_temp.login('half'); perform pg_temp.complete('half');
  assert pg_temp.try('moderator', 'public.admin_act_on_member(pg_temp.id(''half''), ''suspend_member'', ''Spam everywhere'', 3)') = 'ok';
  assert pg_temp.try('owner', 'public.admin_verification_decide(pg_temp.r(''half''), ''approve'', null, ''Looked fine'')') = 'invalid', 'suspended, even for an owner';
  assert pg_temp.try('moderator', 'public.admin_act_on_member(pg_temp.id(''hidden''), ''suspend_member'', ''Spam everywhere'', 3)') = 'ok';
  perform pg_temp.login('hidden');
  assert pg_temp.code('select public.request_verification(true)') = 'suspended', 'a suspended member cannot ask';
  assert public.my_verification() ? 'status', 'but can look';
end $$;

-- 11. The list: filters, search with wild characters, order, pages, and the figures agree with it.
do $$
declare v jsonb; f jsonb; s text;
begin
  perform pg_temp.login('owner');
  f := public.admin_verification_figures('Asia/Kolkata');
  foreach s in array array['pending','in_review','needs_info','approved','declined','revoked'] loop
    assert public.admin_verification_requests(s) ->> 'total' = f #>> array['status', s], s;
  end loop;
  assert public.admin_verification_requests('all') ->> 'total' = (f ->> 'total'), 'all of them';
  assert public.admin_verification_requests('to:t_reviewer2') ->> 'total' = '0' and public.admin_verification_requests('to:') ->> 'total' = '0';
  assert public.admin_verification_requests('unassigned') ->> 'total' = f ->> 'unassigned' and public.admin_verification_requests('mine') ->> 'total' = f ->> 'mine';
  assert f ->> 'verified' = f #>> '{status,approved}', 'every badge has its request';
  assert f #>> '{submitted,today}' = f ->> 'total' and f #>> '{decided,approved,today}' = '2' and f #>> '{decided,declined,today}' = '2', f::text;
  assert (select sum((d ->> 'submitted')::int) from jsonb_array_elements(f #> '{over_time,day}') d)::text = f ->> 'total' and jsonb_array_length(f #> '{over_time,week}') = 12;
  assert public.admin_verification_requests('all', '%') ->> 'total' = '0' and public.admin_verification_requests('all', '_') ->> 'total' = f ->> 'total', 'wild characters are letters';
  assert public.admin_verification_requests('all', '@T_MEMBER2') ->> 'total' = '1' and public.admin_verification_requests('all', ''' or 1=1 --') ->> 'total' = '0';
  assert public.admin_verification_requests('nonsense') ->> 'total' = '0' and jsonb_array_length(public.admin_verification_requests('all', null, 'oldest', 2) -> 'items') = 0 and public.admin_verification_requests('all', null, 'oldest', -5) ->> 'page' = '1';
  foreach s in array array['oldest','newest','status','assigned','decided'] loop
    assert jsonb_array_length(public.admin_verification_requests('all', null, s) -> 'items')::text = f ->> 'total', s;
  end loop;
  assert public.admin_verification_figures('Nowhere/Land') ? 'total' and public.admin_verification_figures(null) ? 'total';
end $$;
reset role;

-- 12. The rules of the table itself, also for the server key, and the history that stays.
do $$
declare n int; bad text[];
begin
  begin update public.verification_requests set status = 'approved' where id = pg_temp.r('one'); assert false, 'from revoked'; exception when check_violation then null; end;
  begin update public.verification_requests set status = 'pending' where id = pg_temp.r('two'); assert false, 'approved to pending'; exception when check_violation then null; end;
  begin update public.verification_requests set user_id = pg_temp.id('hidden') where id = pg_temp.r('two'); assert false, 'given to someone else'; exception when check_violation then null; end;
  begin insert into public.verification_requests (user_id, status) values (pg_temp.id('hidden'), 'approved'); assert false, 'starts approved'; exception when check_violation then null; end;
  insert into public.verification_requests (user_id) values (pg_temp.id('hidden'));
  begin insert into public.verification_requests (user_id) values (pg_temp.id('hidden')); assert false, 'two open'; exception when unique_violation then null; end;
  begin update public.verification_events set message = 'x'; assert false, 'history changed'; exception when insufficient_privilege then null; end;
  begin delete from public.verification_events; assert false, 'history deleted'; exception when insufficient_privilege then null; end;
  begin truncate public.verification_events; assert false, 'history emptied'; exception when others then assert sqlstate <> 'P0004', sqlerrm; end;
  assert (select array_agg(distinct action) from public.admin_log where result = 'done') @>
    '{start_verification,ask_verification_info,verify_member,decline_verification,remove_verification,assign_verification,note_verification,change_verification_mode}', 'everything is in the log';
  assert exists (select 1 from public.admin_log where result = 'refused' and actor_id = pg_temp.id('reviewer2') and details ->> 'why' = 'override'), 'refused attempts too';
  assert not exists (select 1 from public.admin_log where action = 'note_verification' and reason is not null), 'the note itself is only in the request';
  -- The badge and the requests never disagree.
  select array_agg(p.username) into bad from public.profiles p where p.id in (select id from people) and p.is_verified <> exists (select 1 from public.verification_requests r where r.user_id = p.id and r.status = 'approved');
  assert bad is null, 'badge without request: ' || bad::text;
  -- An account that is deleted takes its requests and their history with it; the log keeps the decisions.
  delete from auth.users where id = pg_temp.id('member');
  select count(*) into n from public.verification_events where request_id in (pg_temp.r('one'), pg_temp.r('two'));
  assert n = 0 and exists (select 1 from public.admin_log where target_id = pg_temp.id('member') and action = 'verify_member');
  -- A reviewer whose account is deleted leaves no request behind that nobody can take.
  update public.verification_requests set assigned_to = pg_temp.id('reviewer2'), status = 'in_review' where id = pg_temp.r('half');
  delete from auth.users where id = pg_temp.id('reviewer2');
  assert (select assigned_to is null from public.verification_requests where id = pg_temp.r('half'));
end $$;
rollback;
