-- Member search, the member page, support emails and the overview, for every role.
begin;
--include admin_setup.inc
delete from public.content_reports;
update public.profiles set name = 'Zelda 100% Quux', role = 'Baker', bio = 'My bio', location = 'Secret street 5', location_city = 'Hiddentown', portfolio_url = 'https://zelda.test' where id = pg_temp.id('member');
insert into public.user_private_details (user_id) select id from people on conflict do nothing;
update public.user_private_details set date_of_birth = '1990-02-03', phone = '+910000012345', location_address = 'Secret street 5' where user_id = pg_temp.id('member');
update auth.users set email_confirmed_at = now() where id = pg_temp.id('member');
insert into public.content_reports (reporter_id, target_type, target_id, target_user_id, reason) values (pg_temp.id('member2'), 'profile', pg_temp.id('member'), pg_temp.id('member'), 'spam');
insert into public.content_reports (reporter_id, target_type, target_id, target_user_id, reason) values (pg_temp.id('member2'), 'profile', pg_temp.id('moderator'), pg_temp.id('moderator'), 'hate');
update public.content_reports set created_at = now() - interval '25 hours' where target_user_id = pg_temp.id('member');
create function pg_temp.request() returns text language sql as $$ select set_config('request.headers', jsonb_build_object('x-sinc-admin-login', 'by-the-website', 'x-request-id', gen_random_uuid())::text, true) $$;
create function pg_temp.names(p jsonb) returns text language sql as $$ select coalesce(string_agg(x ->> 'username', ',' order by x ->> 'username'), '') from jsonb_array_elements(p) x $$;
set local role authenticated;

-- 1. Who may call what.
do $$
declare c record; who text; got text;
begin
  for c in select * from (values
    ('select public.admin_members(''quux'')', 'owner,moderator,support'), ('select public.admin_member(pg_temp.id(''member''))', 'owner,moderator,support'),
    ('select public.admin_dashboard()', 'owner,moderator,support'),
    ('select public.admin_send_email(pg_temp.id(''member2''), ''send_confirmation'', ''a good reason'')', 'owner,support'),
    ('select public.admin_send_email(pg_temp.id(''member''), ''send_password_reset'', ''a good reason'')', 'owner,support')) v(call, roles)
  loop
    foreach who in array array['owner','moderator','support','member','revoked','expired'] loop
      perform pg_temp.login(who); perform pg_temp.request();
      got := pg_temp.code(c.call);
      assert got = case when who = any (string_to_array(c.roles, ',')) then 'ok' when who in ('member','revoked','expired') then 'not_found' else 'not_allowed' end, format('%s as %s: %s', c.call, who, got);
    end loop;
    perform pg_temp.login('owner', 'aal1');
    assert pg_temp.code(c.call) = 'not_found', c.call || ' without a code';
    perform pg_temp.login(null);
    assert pg_temp.code(c.call) = 'not_found', c.call || ' logged out';
  end loop;
end $$;

-- 2. Search: name, username, wildcards as plain text, and email only where the role may see it.
do $$
begin
  perform pg_temp.login('moderator');
  assert pg_temp.names(public.admin_members('zeLDa')) = 't_member', 'by name';
  assert pg_temp.names(public.admin_members('@t_member2')) = 't_member2', 'by username';
  assert pg_temp.names(public.admin_members('100%')) = 't_member', 'percent';
  assert pg_temp.names(public.admin_members('t%member')) = '', 'no wildcard';
  assert pg_temp.names(public.admin_members('member@admin.test')) = '', 'a moderator cannot find by email';
  assert public.admin_members('nobody-here') = '[]', 'same answer as for nobody';
  perform pg_temp.login('support');
  assert pg_temp.names(public.admin_members(' Member@admin.test ')) = 't_member', 'support finds by email';
  assert pg_temp.names(public.admin_members('member@admin')) = '', 'only by the complete address';
end $$;

-- 3. The member page: email by role, reports by role, never private details.
do $$
declare v jsonb; who text;
begin
  foreach who in array array['owner','moderator','support'] loop
    perform pg_temp.login(who);
    v := public.admin_member(pg_temp.id('member'));
    assert v::text !~ '1990|0000012345|Secret|Hiddentown|location|birth|phone', who || ' sees private details';
    assert (v ->> 'email' is not null) = (who <> 'moderator'), who || ' email';
    assert v ->> 'email_confirmed' = 'true' and v #>> '{profile,bio}' = 'My bio', who || ' profile';
    assert (jsonb_typeof(v -> 'reports') = 'array') = (who <> 'support') and (jsonb_typeof(v -> 'history') = 'array') = (who <> 'support'), who || ' reports';
    assert v::text !~ 't_member2|ad06', who || ' sees who reported';
    assert public.admin_members('quux')::text !~ 'admin.test', who || ' email in search';
  end loop;
end $$;
reset role;
update public.profiles set is_private = true where id = pg_temp.id('member');
set local role authenticated;
do $$ begin
  perform pg_temp.login('owner');
  assert jsonb_typeof(public.admin_member(pg_temp.id('member')) -> 'profile') = 'null', 'private profile';
  assert public.admin_member(gen_random_uuid()) ->> 'code' = 'invalid';
end $$;

-- 4. Emails: right state, not to the team, not too many, one per request, and only as work for the server.
do $$
declare v jsonb; r uuid;
begin
  perform pg_temp.login('support');
  perform pg_temp.request();
  assert public.admin_send_email(pg_temp.id('member'), 'send_confirmation', 'a good reason') ->> 'code' = 'invalid', 'already confirmed';
  assert public.admin_send_email(pg_temp.id('member2'), 'send_password_reset', 'a good reason') ->> 'code' = 'invalid', 'not confirmed yet';
  assert public.admin_send_email(pg_temp.id('moderator'), 'send_password_reset', 'a good reason') ->> 'code' = 'team_protected', 'team';
  assert public.admin_send_email(pg_temp.id('member'), 'send_password_reset', ' ') ->> 'code' = 'reason_needed';
  assert public.admin_send_email(pg_temp.id('member'), 'delete_account', 'a good reason') ->> 'code' = 'invalid', 'another kind of work';
  -- Owner and support sent one each above, so this is the third.
  perform pg_temp.request();
  v := public.admin_send_email(pg_temp.id('member'), 'send_password_reset', 'Lost their password');
  assert jsonb_array_length(v -> 'operations') = 1 and v::text !~ '@', 'the answer has no address';
  assert public.admin_send_email(pg_temp.id('member'), 'send_password_reset', 'Lost their password') = '{"ok": true}', 'the same request twice';
  perform pg_temp.request();
  assert public.admin_send_email(pg_temp.id('member'), 'send_password_reset', 'a good reason') ->> 'code' = 'slow_down', 'the fourth in an hour';
end $$;
reset role;
do $$ begin
  assert (select count(*) from public.admin_operations where kind = 'send_password_reset') = 3;
  assert not exists (select 1 from public.admin_log where reason ~ '@' or details::text ~ '@admin'), 'an address in the log';
end $$;
set local role authenticated;

-- 5. The overview: figures and the 24-hour line; no report figures for support.
do $$
declare v jsonb;
begin
  perform pg_temp.login('moderator');
  v := public.admin_dashboard();
  assert v #>> '{reports,waiting}' = '2' and v #>> '{reports,late}' = '1' and v #>> '{reports,owner}' = '0', v::text;
  assert v #>> '{reports,line,0,target_id}' = pg_temp.id('member')::text, 'oldest first';
  assert (v ->> 'new_members')::int >= 9 and v ? 'active_members' and v ? 'posts' and v ? 'suspended';
  perform pg_temp.login('support');
  assert jsonb_typeof(public.admin_dashboard() -> 'reports') = 'null', 'support';
end $$;

-- 6. Pages do not repeat or skip anyone.
do $$
declare a jsonb; b jsonb;
begin
  perform pg_temp.login('owner');
  a := public.admin_members();
  assert jsonb_array_length(a) <= 30;
  if jsonb_array_length(a) = 30 then
    b := public.admin_members(null, (a -> 29 ->> 'created_at')::timestamptz, (a -> 29 ->> 'id')::uuid);
    assert not exists (select 1 from jsonb_array_elements(a) x join jsonb_array_elements(b) y on x ->> 'id' = y ->> 'id'), 'someone twice';
  end if;
end $$;
rollback;
