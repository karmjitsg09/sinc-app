-- Instagram-style public/private follow workflow.
--
-- Public accounts (`profiles.is_private = false`):
--   * Follow actions are automatically accepted server-side (status = 'accepted', accepted_at = now()).
--   * No pending follow request is created and no acceptance permission is required.
--   * Re-following after a previous rejection also auto-accepts on public accounts.
--   * Switching an account from private to public promotes existing pending requests to accepted
--     (rejected rows stay rejected). Switching public to private preserves existing accepted followers.
--
-- Private accounts (`profiles.is_private = true`):
--   * Follow actions remain 'pending' until the profile owner accepts or rejects them.
--   * Followers can never insert or update their own request to 'accepted' (enforced by both
--     trigger and RLS WITH CHECK).
--
-- Notifications:
--   * Adds the `new_follower` notification type (`entity_type = 'user'`, `entity_id = actor_id`)
--     for instant public-account follows, including push verification in `push_to_send()`.
--
-- Additive and safe for existing relationships and older clients.

-- ---------------------------------------------------------------------------
-- 1. Enforce public auto-accept / private approval and prevent self-follows
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_private.enforce_follow_privacy()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_is_private boolean;
BEGIN
  IF NEW.follower_user_id = NEW.following_user_id THEN
    RAISE EXCEPTION 'You cannot follow yourself' USING ERRCODE = '23514';
  END IF;

  -- Lock the target profile row briefly so a concurrent public/private toggle cannot race.
  SELECT coalesce(p.is_private, false)
    INTO v_is_private
  FROM public.profiles p
  WHERE p.id = NEW.following_user_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'That member does not exist' USING ERRCODE = 'P0002';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NOT v_is_private THEN
      NEW.status := 'accepted';
      NEW.accepted_at := now();
      NEW.updated_at := now();
    ELSIF NEW.status = 'pending' THEN
      NEW.accepted_at := NULL;
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    -- Only intercept a follower re-requesting (never override the profile owner's accept/reject).
    IF auth.uid() = NEW.follower_user_id
       AND NEW.status = 'pending' THEN
      IF NOT v_is_private THEN
        NEW.status := 'accepted';
        NEW.accepted_at := now();
        NEW.updated_at := now();
      ELSE
        NEW.accepted_at := NULL;
      END IF;
    END IF;
  END IF;

  IF NEW.status <> 'rejected' THEN
    -- Only the caller may receive the detailed suspension message and expiry.
    PERFORM admin_private.suspension_error(auth.uid());
    IF public.is_suspended(NEW.follower_user_id)
       OR public.is_suspended(NEW.following_user_id)
       OR app_private.blocked(NEW.follower_user_id, NEW.following_user_id) THEN
      RAISE EXCEPTION 'Follow unavailable' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND auth.uid() = NEW.following_user_id
     AND (OLD.status <> 'pending' OR NEW.status NOT IN ('accepted', 'rejected')) THEN
    RAISE EXCEPTION 'Only pending requests can be answered' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_follow_request_accepted_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.status = 'accepted' THEN
    IF OLD.status IS DISTINCT FROM 'accepted' THEN
      NEW.accepted_at := now();
    ELSE
      NEW.accepted_at := OLD.accepted_at;
    END IF;
  ELSE
    NEW.accepted_at := NULL;
  END IF;

  IF auth.uid() IS NOT NULL THEN
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS follow_requests_auto_accept ON public.follow_requests;
CREATE TRIGGER follow_requests_auto_accept
  BEFORE INSERT OR UPDATE ON public.follow_requests
  FOR EACH ROW
  EXECUTE FUNCTION app_private.enforce_follow_privacy();

-- ---------------------------------------------------------------------------
-- 2. Handle private -> public transitions safely
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_private.accept_pending_on_public()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Close ineligible requests without granting access or leaving public requests actionable.
  UPDATE public.follow_requests
     SET status = 'rejected'
   WHERE following_user_id = NEW.id AND status = 'pending'
     AND (public.is_suspended(NEW.id) OR public.is_suspended(follower_user_id)
          OR app_private.blocked(NEW.id, follower_user_id));

  UPDATE public.follow_requests
     SET status = 'accepted', accepted_at = now(), updated_at = now()
   WHERE following_user_id = NEW.id AND status = 'pending'
     AND NOT app_private.blocked(NEW.id, follower_user_id);

  UPDATE public.notifications
     SET is_read = true
   WHERE recipient_id = NEW.id
     AND type = 'follow_request'
     AND is_read = false;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS profiles_accept_pending_on_public ON public.profiles;
CREATE TRIGGER profiles_accept_pending_on_public
  AFTER UPDATE OF is_private ON public.profiles
  FOR EACH ROW
  WHEN (OLD.is_private IS TRUE AND NEW.is_private IS FALSE)
  EXECUTE FUNCTION app_private.accept_pending_on_public();

-- Store the event atomically. Existing clients also send a push and may replay
-- the notification insert, which notifications_before_insert deduplicates.
CREATE OR REPLACE FUNCTION app_private.notify_follow_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := NEW.follower_user_id;
  recipient uuid := NEW.following_user_id;
  kind text;
  entity text;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status = NEW.status THEN RETURN NULL; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'pending' THEN
    UPDATE public.notifications SET is_read = true
     WHERE recipient_id = NEW.following_user_id AND type = 'follow_request'
       AND entity_id = NEW.id::text AND NOT is_read;
  END IF;
  IF NEW.status = 'rejected' THEN RETURN NULL; END IF;
  IF NEW.status = 'pending' THEN
    kind := 'follow_request';
    entity := NEW.id::text;
  ELSIF TG_OP = 'UPDATE' AND OLD.status = 'pending' THEN
    kind := 'follow_accepted';
    actor := NEW.following_user_id;
    recipient := NEW.follower_user_id;
    entity := actor::text;
  ELSE
    kind := 'new_follower';
    entity := actor::text;
  END IF;

  INSERT INTO public.notifications (recipient_id, actor_id, type, title, message, entity_type, entity_id)
  SELECT recipient, actor, kind, t.title, t.message,
         CASE WHEN kind = 'follow_request' THEN kind ELSE 'user' END, entity
    FROM app_private.notification_text(actor, kind, entity) t
   WHERE NOT EXISTS (
     SELECT 1 FROM public.notifications n WHERE n.recipient_id = recipient
       AND n.actor_id = actor AND n.type = kind AND n.entity_id = entity AND NOT n.is_read
   );
  RETURN NULL;
END;
$$;

CREATE TRIGGER follow_requests_notify_change
  AFTER INSERT OR UPDATE OF status ON public.follow_requests
  FOR EACH ROW EXECUTE FUNCTION app_private.notify_follow_change();

-- Older clients replay the event in a separate transaction to send push.
-- Ignore an exact replay even if the recipient already opened it. Nested
-- inserts from notify_follow_change still record a genuine new follow.
CREATE FUNCTION app_private.skip_follow_notification_replay()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.actor_id = auth.uid()
     AND public.is_valid_notification_event(NEW.actor_id, NEW.recipient_id, NEW.type, NEW.entity_type, NEW.entity_id)
     AND EXISTS (
    SELECT 1 FROM public.notifications n
     WHERE n.recipient_id = NEW.recipient_id AND n.actor_id = NEW.actor_id
       AND n.type = NEW.type AND n.entity_type = NEW.entity_type
       AND n.entity_id = NEW.entity_id
  ) THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER notifications_skip_follow_replay
  BEFORE INSERT ON public.notifications
  FOR EACH ROW WHEN (pg_trigger_depth() = 0 AND NEW.type IN ('follow_request', 'follow_accepted', 'new_follower'))
  EXECUTE FUNCTION app_private.skip_follow_notification_replay();

-- Promote any existing pending rows targeting currently public accounts (skipping blocked pairs)
-- and mark their corresponding unread follow_request notifications as read.
UPDATE public.follow_requests f
   SET status = 'rejected'
  FROM public.profiles p
 WHERE p.id = f.following_user_id AND NOT coalesce(p.is_private, false)
   AND f.status = 'pending'
   AND (public.is_suspended(p.id) OR public.is_suspended(f.follower_user_id)
        OR app_private.blocked(p.id, f.follower_user_id));

UPDATE public.follow_requests f
   SET status = 'accepted', accepted_at = now(), updated_at = now()
  FROM public.profiles p
 WHERE p.id = f.following_user_id AND NOT coalesce(p.is_private, false)
   AND f.status = 'pending' AND NOT app_private.blocked(p.id, f.follower_user_id);

-- ---------------------------------------------------------------------------
-- 3. RLS policies matching public auto-accept and strict private approval
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "follow_requests_insert_sender" ON public.follow_requests;
CREATE POLICY "follow_requests_insert_sender" ON public.follow_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) = follower_user_id
    AND follower_user_id <> following_user_id
    AND NOT public.is_blocked((SELECT auth.uid()), following_user_id)
    AND (
      status = 'pending'
      OR (
        status = 'accepted'
        AND EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.id = following_user_id
            AND coalesce(p.is_private, false) = false
        )
      )
    )
  );

DROP POLICY IF EXISTS "follow_requests_update_by_follower" ON public.follow_requests;
CREATE POLICY "follow_requests_update_by_follower" ON public.follow_requests
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = follower_user_id)
  WITH CHECK (
    (SELECT auth.uid()) = follower_user_id
    AND NOT public.is_blocked((SELECT auth.uid()), following_user_id)
    AND (
      status = 'pending'
      OR (
        status = 'accepted'
        AND EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.id = following_user_id
            AND coalesce(p.is_private, false) = false
        )
      )
    )
  );

-- ---------------------------------------------------------------------------
-- 4. Notifications and push support for instant public-account follows
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_valid_notification_event(
  p_actor_id uuid,
  p_recipient_id uuid,
  p_type text,
  p_entity_type text,
  p_entity_id text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select app_private.may_ask_about(p_actor_id)
    and p_actor_id <> p_recipient_id and p_entity_id is not null
    and not app_private.blocked(p_actor_id, p_recipient_id)
    and case p_type || ' ' || p_entity_type
      when 'follow_request follow_request' then exists (
        select 1 from public.follow_requests f
        where f.id::text = p_entity_id and f.follower_user_id = p_actor_id and f.following_user_id = p_recipient_id and f.status = 'pending')
      when 'follow_accepted user' then p_entity_id = p_actor_id::text and app_private.follows(p_recipient_id, p_actor_id)
      when 'new_follower user' then p_entity_id = p_actor_id::text and app_private.follows(p_actor_id, p_recipient_id)
      when 'post_like post' then exists (
        select 1 from public.post_likes l join public.posts p on p.id = l.post_id
        where l.post_id::text = p_entity_id and l.user_id = p_actor_id and p.user_id = p_recipient_id)
      when 'post_comment post' then exists (
        select 1 from public.post_comments c join public.posts p on p.id = c.post_id
        where c.post_id::text = p_entity_id and c.user_id = p_actor_id and p.user_id = p_recipient_id)
      when 'comment_reply post' then exists (
        select 1 from public.post_comments c join public.post_comments t on t.id = c.parent_id or t.parent_id = c.parent_id
        where c.post_id::text = p_entity_id and c.user_id = p_actor_id and t.user_id = p_recipient_id)
      when 'post_share post' then exists (
        select 1 from public.post_shares s
        where s.post_id::text = p_entity_id and s.sender_id = p_actor_id and s.recipient_id = p_recipient_id)
      else false
    end;
$$;

CREATE OR REPLACE FUNCTION app_private.notification_text(p_actor uuid, p_type text, p_entity_id text)
RETURNS TABLE (title text, message text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select t.title, t.message
  from (select '@' || p.username as actor from public.profiles p where p.id = p_actor) a
  cross join lateral (values
    ('follow_request', 'Follow Request', a.actor || ' sent you a follow request.'),
    ('follow_accepted', 'Follow Accepted', a.actor || ' accepted your follow request.'),
    ('new_follower', 'New Follower', a.actor || ' started following you.'),
    ('post_like', 'Post Liked', 'liked your post'),
    ('post_share', 'Post Shared', 'shared a post with you'),
    ('post_comment', 'New Comment', (
      select 'commented: "' || left(c.content, 30) || case when char_length(c.content) > 30 then '...' else '' end || '"'
      from public.post_comments c where p_type = 'post_comment' and c.post_id::text = p_entity_id and c.user_id = p_actor
      order by c.created_at desc limit 1)),
    ('comment_reply', 'New Reply', (
      select 'replied: "' || left(c.content, 30) || case when char_length(c.content) > 30 then '...' else '' end || '"'
      from public.post_comments c where p_type = 'comment_reply' and c.post_id::text = p_entity_id and c.user_id = p_actor and c.parent_id is not null
      order by c.created_at desc limit 1))
  ) t(type, title, message)
  where t.type = p_type;
$$;

CREATE OR REPLACE FUNCTION public.push_to_send(p_actor uuid, p_type text, p_entity_id text, p_event_id text, p_recipients uuid[])
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
declare
  c_recent constant timestamptz := now() - interval '10 minutes';
  v_message public.messages;
  v_event text;
  v_title text;
  v_body text;
  v_url text := '/notifications';
  v_name text;
  v_group text;
  v_preference text := case p_type
    when 'message' then 'direct_messages'
    when 'follow_request' then 'follow_requests'
    when 'follow_accepted' then 'follow_requests'
    when 'new_follower' then 'follow_requests'
    else 'interactions' end;
  v_to uuid[];
begin
  if p_actor is null or coalesce(cardinality(p_recipients), 0) not between 1 and 50 then
    return jsonb_build_object('refused', 'Choose between 1 and 50 people');
  end if;
  delete from public.push_idempotency_keys where expires_at < now();

  -- The "Send a test" button in Settings: only to yourself.
  if p_type in ('system', 'test') then
    if p_recipients <> array[p_actor] then return jsonb_build_object('refused', 'A test goes only to your own devices'); end if;
    v_event := 'test:' || floor(extract(epoch from now()) / 10);
    v_title := 'SINC notifications are on';
    v_body := 'This browser will show your SINC notifications.';
    v_to := p_recipients;
  else
    if public.is_suspended(p_actor) then return jsonb_build_object('refused', 'This account is suspended'); end if;
    select coalesce(nullif(p.name, ''), p.username) into v_name from public.profiles p where p.id = p_actor;

    if p_type = 'message' then
      select m.* into v_message from public.messages m
      where m.conversation_id::text = p_entity_id and m.sender_id = p_actor and m.kind = 'text' and m.deleted_at is null
        and m.created_at > c_recent and (p_event_id is null or m.id::text = p_event_id)
      order by m.created_at desc limit 1;
      select c.name into v_group from public.conversations c where c.id = v_message.conversation_id and c.type = 'group';
      v_event := v_message.id::text;
      v_title := coalesce(v_group, v_name);
      v_body := case when v_group is null then '' else v_name || ': ' end || app_private.message_text(v_message);
      v_url := '/messages/' || v_message.conversation_id;
      select array_agg(cm.user_id) into v_to from public.conversation_members cm
      where cm.conversation_id = v_message.conversation_id and cm.user_id = any (p_recipients)
        and not exists (select 1 from public.conversation_settings s
          where s.conversation_id = cm.conversation_id and s.user_id = cm.user_id and s.muted_until > now());
    elsif p_type = 'follow_request' then
      select array_agg(f.following_user_id), max(f.id::text || extract(epoch from f.updated_at)) into v_to, v_event from public.follow_requests f
      where f.id::text = p_entity_id and f.follower_user_id = p_actor and f.following_user_id = any (p_recipients)
        and f.status = 'pending' and f.updated_at > c_recent;
    elsif p_type = 'follow_accepted' then
      select array_agg(f.follower_user_id), max(f.id::text || extract(epoch from f.accepted_at)) into v_to, v_event from public.follow_requests f
      where f.following_user_id = p_actor and f.follower_user_id = p_recipients[1] and cardinality(p_recipients) = 1
        and f.status = 'accepted' and f.accepted_at > c_recent;
    elsif p_type = 'new_follower' then
      select array_agg(f.following_user_id), max(f.id::text || extract(epoch from coalesce(f.accepted_at, f.created_at))) into v_to, v_event from public.follow_requests f
      where f.follower_user_id = p_actor and f.following_user_id = p_recipients[1] and cardinality(p_recipients) = 1
        and f.status = 'accepted' and coalesce(f.accepted_at, f.created_at) > c_recent;
    elsif p_type = 'post_like' then
      select array_agg(p.user_id), max(p.id::text) into v_to, v_event from public.post_likes l join public.posts p on p.id = l.post_id
      where l.post_id::text = p_entity_id and l.user_id = p_actor and p.user_id = any (p_recipients) and l.created_at > c_recent;
    elsif p_type = 'post_comment' then
      select array[t.user_id], t.id::text into v_to, v_event from (
        select p.user_id, c.id from public.post_comments c join public.posts p on p.id = c.post_id
        where c.post_id::text = p_entity_id and c.user_id = p_actor and p.user_id = any (p_recipients) and c.created_at > c_recent
        order by c.created_at desc limit 1) t;
    elsif p_type = 'post_share' then
      select array_agg(s.recipient_id), max(s.post_id::text) into v_to, v_event from public.post_shares s
      where s.post_id::text = p_entity_id and s.sender_id = p_actor and s.recipient_id = any (p_recipients) and s.created_at > c_recent;
    end if;
    if v_event is null then
      return jsonb_build_object('refused', 'There is nothing new to tell this member');
    end if;

    if p_type <> 'message' then
      select t.title, case when p_type in ('follow_request', 'follow_accepted', 'new_follower') then t.message else v_name || ' ' || t.message end into v_title, v_body
      from app_private.notification_text(p_actor, p_type, p_entity_id) t;
    end if;
    select array_agg(r) into v_to from unnest(v_to) r
    where r <> p_actor and not app_private.blocked(p_actor, r)
      and not exists (select 1 from public.user_private_details d where d.user_id = r
        and (d.notification_preferences ->> 'web_push_enabled' = 'false' or d.notification_preferences ->> v_preference = 'false'));
  end if;

  with claimed as (
    insert into public.push_idempotency_keys (idempotency_key, state, expires_at)
    select concat_ws(':', p_type, p_actor, v_event, r), 'sent', now() + interval '1 day' from unnest(v_to) r
    on conflict (idempotency_key) do nothing
    returning idempotency_key
  )
  select array_agg(r) into v_to from unnest(v_to) r join claimed on claimed.idempotency_key = concat_ws(':', p_type, p_actor, v_event, r);

  return jsonb_build_object('title', v_title, 'body', v_body, 'url', v_url,
    'subscriptions', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)), '[]'::jsonb)
      from public.push_subscriptions s where s.user_id = any (v_to) and s.is_active));
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Privileges
-- ---------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.is_valid_notification_event(uuid, uuid, text, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.push_to_send(uuid, text, text, text, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.push_to_send(uuid, text, text, text, uuid[]) TO service_role;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app_private FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
