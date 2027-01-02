-- The admin area works on the website only.
--
-- The website and the phone app share accounts, so a login token says who someone is but not where they are.
-- From now on a team login also has to be opened by the website's server: right after an authenticator code,
-- the server makes a secret, keeps its hash here and puts the secret in a cookie that no script can read.
-- Every admin function asks admin_private.caller_role(), which now also asks for that secret. A token from the
-- app, or one sent straight to the database, is refused even when its owner has entered a code.
--
-- Additive: one table and three functions. Undo by putting back caller_role() and admin_confirm_authenticator()
-- from 20261228000002_admin_team.sql.

CREATE TABLE admin_private.website_logins (
  -- No foreign key to auth.sessions, which belongs to the login service; caller_role() checks that it still exists.
  session_id uuid PRIMARY KEY,
  secret_hash text NOT NULL,
  opened_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE admin_private.website_logins IS 'Team logins opened by the website after an authenticator code. Holds only hashes.';
REVOKE ALL ON admin_private.website_logins FROM PUBLIC, anon, authenticated, service_role;

/* Did this request come through the website, in a login it opened in the last 7 days? */
CREATE FUNCTION admin_private.through_website()
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM admin_private.website_logins w
    WHERE w.session_id::text = auth.jwt() ->> 'session_id'
      AND w.opened_at > now() - interval '7 days'
      AND w.secret_hash = encode(sha256(convert_to(nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-sinc-admin-login', 'UTF8')), 'hex')
  );
$$;

/* The caller's role, or NULL unless every sign-in condition holds. */
CREATE OR REPLACE FUNCTION admin_private.caller_role()
RETURNS text LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT t.role
  FROM public.team_members t
  WHERE t.user_id = auth.uid()
    AND t.status = 'active'
    AND auth.jwt() ->> 'aal' = 'aal2'
    -- A login from before the current authenticator was set up (a stolen phone, say) does not count.
    AND admin_private.last_code_at() >= t.authenticator_verified_at
    -- The token may outlive a login that was ended, or an authenticator that was reset.
    AND EXISTS (SELECT 1 FROM auth.sessions s WHERE s.id::text = auth.jwt() ->> 'session_id' AND s.user_id = t.user_id)
    AND EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = t.user_id AND f.status = 'verified')
    AND admin_private.through_website();
$$;

/* Called after a code was accepted: takes the invitation, or finishes a new authenticator. "ok" always means
   that this login entered a code in the last 5 minutes, because the website opens the admin area on it. */
CREATE OR REPLACE FUNCTION public.admin_confirm_authenticator()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  t public.team_members;
BEGIN
  SELECT * INTO t FROM public.team_members WHERE user_id = auth.uid() AND status <> 'revoked' FOR UPDATE;
  IF NOT FOUND THEN
    RETURN admin_private.fail('not_found');
  END IF;
  IF t.setup_expires_at < now() THEN
    RETURN admin_private.fail('expired', 'This invitation has ended. Ask an owner for a new one.');
  END IF;
  IF auth.jwt() ->> 'aal' IS DISTINCT FROM 'aal2'
     OR coalesce(admin_private.last_code_at() < now() - interval '5 minutes', true)
     OR NOT EXISTS (SELECT 1 FROM auth.sessions s WHERE s.id::text = auth.jwt() ->> 'session_id' AND s.user_id = t.user_id)
     OR NOT EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = t.user_id AND f.status = 'verified') THEN
    RETURN admin_private.fail('code_needed');
  END IF;
  IF t.status = 'active' AND t.authenticator_verified_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true);
  END IF;
  UPDATE public.team_members
  SET status = 'active', accepted_at = coalesce(accepted_at, now()), authenticator_verified_at = admin_private.last_code_at(), setup_expires_at = NULL
  WHERE user_id = t.user_id;
  PERFORM admin_private.write_log(CASE WHEN t.status = 'invited' THEN 'accept_invitation' ELSE 'set_up_authenticator' END, t.user_id);
  RETURN jsonb_build_object('ok', true);
END;
$$;

/* Server only, after admin_confirm_authenticator() said "ok" to the same login. False if it may not be opened:
   the person is not on the team, the login has ended, or it was not made in a browser (the app's own login). */
CREATE FUNCTION public.admin_open_website_login(p_user_id uuid, p_session_id uuid, p_secret_hash text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_new boolean;
BEGIN
  IF p_secret_hash !~ '^[0-9a-f]{64}$'
     OR NOT EXISTS (SELECT 1 FROM public.team_members WHERE user_id = p_user_id AND status = 'active' AND authenticator_verified_at IS NOT NULL)
     OR NOT EXISTS (SELECT 1 FROM auth.sessions WHERE id = p_session_id AND user_id = p_user_id AND user_agent LIKE 'Mozilla/%') THEN
    RETURN false;
  END IF;
  DELETE FROM admin_private.website_logins WHERE opened_at < now() - interval '7 days';
  v_new := NOT EXISTS (SELECT 1 FROM admin_private.website_logins WHERE session_id = p_session_id);
  INSERT INTO admin_private.website_logins (session_id, secret_hash) VALUES (p_session_id, p_secret_hash)
  ON CONFLICT (session_id) DO UPDATE SET secret_hash = excluded.secret_hash, opened_at = now();
  IF v_new THEN
    PERFORM admin_private.write_log('open_admin_area', p_user_id, p_actor => p_user_id);
  END IF;
  RETURN true;
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_private.through_website() FROM PUBLIC, anon, authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.admin_open_website_login(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_open_website_login(uuid, uuid, text) TO service_role;

NOTIFY pgrst, 'reload schema';
