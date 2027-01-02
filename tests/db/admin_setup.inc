-- People for the admin tests. login(name) acts as someone on the website; login(name, 'aal1') without a code.
\set ON_ERROR_STOP on
create temp table people (name text primary key, id uuid, session uuid default gen_random_uuid());
insert into people (name, id) values
 ('owner','00000000-0000-0000-0000-00000000ad01'), ('owner2','00000000-0000-0000-0000-00000000ad02'),
 ('moderator','00000000-0000-0000-0000-00000000ad03'), ('support','00000000-0000-0000-0000-00000000ad04'),
 ('member','00000000-0000-0000-0000-00000000ad05'), ('member2','00000000-0000-0000-0000-00000000ad06'),
 ('revoked','00000000-0000-0000-0000-00000000ad07'), ('expired','00000000-0000-0000-0000-00000000ad08'),
 ('moderator2','00000000-0000-0000-0000-00000000ad09');
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
 select id, '00000000-0000-0000-0000-000000000000','authenticated','authenticated', name||'@admin.test', '{}', now(), now() from people;
update public.profiles p set username = 't_'||x.name, name = 'Test '||x.name, community_terms_accepted_at = now() from people x where p.id = x.id;
insert into auth.sessions (id, user_id, created_at, updated_at, aal) select session, id, now(), now(), 'aal2' from people;
insert into admin_private.website_logins (session_id, secret_hash) select session, encode(sha256('by-the-website'), 'hex') from people;
insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at, secret)
 select gen_random_uuid(), id, 'totp', 'verified', now(), now(), 'x' from people;
-- These tests count team rows and log entries, so any local ones are set aside until the rollback.
set local session_replication_role = replica;
delete from public.team_members;
delete from public.admin_log;
delete from public.admin_operations;
delete from public.removed_content;
set local session_replication_role = origin;
insert into public.team_members (user_id, role, status, accepted_at, authenticator_verified_at, setup_expires_at, revoked_at)
 select id, case name when 'owner2' then 'owner' when 'moderator2' then 'moderator' when 'revoked' then 'moderator' when 'expired' then 'moderator' else name end,
   case name when 'revoked' then 'revoked' when 'expired' then 'invited' else 'active' end,
   case when name <> 'expired' then now() end, case when name not in ('expired') then now() - interval '1 day' end,
   case name when 'expired' then now() - interval '1 minute' end, case name when 'revoked' then now() end
 from people where name not in ('member','member2');
create function pg_temp.login(p_name text, p_aal text default 'aal2', p_code_age integer default 10) returns void language plpgsql as $$
begin
  perform set_config('request.headers', (coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb || '{"x-sinc-admin-login":"by-the-website"}')::text, true);
  if p_name is null then
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  else
    perform set_config('request.jwt.claims', (select jsonb_build_object('sub', id, 'role', 'authenticated', 'aal', p_aal, 'session_id', session,
      'amr', case p_aal when 'aal2' then jsonb_build_array(jsonb_build_object('method','totp','timestamp', extract(epoch from now())::bigint - p_code_age), jsonb_build_object('method','password','timestamp',1)) else '[{"method":"password","timestamp":1}]' end)
      from people where name = p_name)::text, true);
  end if;
end $$;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select id from people where name = p_name $$;
-- The code a call was refused with, or 'ok'. Reads raise with the code as the hint.
create function pg_temp.code(p_sql text) returns text language plpgsql as $$
declare v jsonb; h text;
begin
  execute p_sql into v;
  if jsonb_typeof(v) = 'object' and v ? 'ok' then return case when (v->>'ok')::boolean then 'ok' else v->>'code' end; end if;
  return 'ok';
exception when others then
  get stacked diagnostics h = pg_exception_hint;
  return coalesce(nullif(h, ''), sqlstate);
end $$;
grant select on people to authenticated, anon;
