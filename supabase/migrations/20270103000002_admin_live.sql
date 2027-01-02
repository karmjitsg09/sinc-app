-- The team's pages hear at once that reports, badge requests or open work changed, instead of within a minute.
--
-- The message says only that something changed, never what: the page then asks the admin functions again, which
-- check everything as before. Only a login that the website opened for an active team member may listen.
--
-- Additive: one policy, two functions, three triggers. Undo by dropping them.

/* May this login listen to the team's topic? Realtime checks the token when someone joins. */
CREATE FUNCTION public.can_hear_admin_news()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.jwt() ->> 'aal' = 'aal2' AND EXISTS (
    SELECT 1
    FROM public.team_members t
    JOIN auth.sessions s ON s.user_id = t.user_id AND s.id::text = auth.jwt() ->> 'session_id'
    JOIN admin_private.website_logins w ON w.session_id = s.id AND w.opened_at > now() - interval '7 days'
    WHERE t.user_id = auth.uid() AND t.status = 'active'
  );
$$;
REVOKE EXECUTE ON FUNCTION public.can_hear_admin_news() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_hear_admin_news() TO authenticated;

CREATE POLICY admin_news_receive ON realtime.messages FOR SELECT TO authenticated
  USING (extension = 'broadcast' AND (SELECT realtime.topic()) = 'admin-news' AND (SELECT public.can_hear_admin_news()));

/* realtime.send() never raises, so a report or a request is saved even if nobody can be told. */
CREATE FUNCTION admin_private.tell_team()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM realtime.send('{}'::jsonb, 'changed', 'admin-news', true);
  RETURN NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION admin_private.tell_team() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER content_reports_tell_team AFTER INSERT OR UPDATE OR DELETE ON public.content_reports
  FOR EACH STATEMENT EXECUTE FUNCTION admin_private.tell_team();
CREATE TRIGGER verification_requests_tell_team AFTER INSERT OR UPDATE OR DELETE ON public.verification_requests
  FOR EACH STATEMENT EXECUTE FUNCTION admin_private.tell_team();
CREATE TRIGGER admin_operations_tell_team AFTER INSERT OR UPDATE OR DELETE ON public.admin_operations
  FOR EACH STATEMENT EXECUTE FUNCTION admin_private.tell_team();
