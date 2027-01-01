-- Activity Status & Last Seen privacy controls.
--
-- Adds per-user `show_online_status` and `show_last_seen` preferences to the owner-only
-- `public.user_private_details` table (defaulting to true so existing accounts keep their
-- current behavior). Enforces both preferences server-side in every presence RPC and
-- realtime broadcast so hidden activity data is never exposed to other members.
--
-- Additive only: no table, column, policy or row is dropped. Internal `user_presence`
-- continues to record genuine activity for the owner and admin statistics while RLS
-- restricts direct reads strictly to each user's own row.

-- ---------------------------------------------------------------------------
-- 1. Columns on owner-only user_private_details
-- ---------------------------------------------------------------------------
ALTER TABLE public.user_private_details
  ADD COLUMN IF NOT EXISTS show_online_status boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS show_last_seen boolean NOT NULL DEFAULT true;

-- ---------------------------------------------------------------------------
-- 2. Privacy-safe realtime presence helpers
-- ---------------------------------------------------------------------------
-- Broadcasts a member's presence to every non-blocked conversation partner's private inbox.
-- Values are masked by the member's own privacy preferences before being written to realtime.
CREATE OR REPLACE FUNCTION app_private.notify_presence(_user_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT realtime.send(
    jsonb_build_object(
      'user_id', _user_id,
      'online', coalesce(d.show_online_status, true)
        AND coalesce(up.online AND up.last_seen_at > now() - interval '2 minutes', false),
      'last_seen_at', CASE
        WHEN coalesce(d.show_last_seen, true) THEN up.last_seen_at
        ELSE NULL
      END
    ),
    'presence',
    'inbox:' || partner.user_id::text,
    true
  )
  FROM (
    SELECT DISTINCT b.user_id
    FROM public.conversation_members a
    JOIN public.conversation_members b ON b.conversation_id = a.conversation_id
    WHERE a.user_id = _user_id
      AND b.user_id <> _user_id
      AND NOT app_private.blocked(_user_id, b.user_id)
  ) partner
  LEFT JOIN public.user_presence up ON up.user_id = _user_id
  LEFT JOIN public.user_private_details d ON d.user_id = _user_id;
$$;

-- Pushes sanitized presence updates to conversation partners immediately when a member changes
-- their activity privacy toggles, and syncs the updated toggles to the member's own devices.
CREATE OR REPLACE FUNCTION app_private.sync_activity_privacy()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (TG_OP = 'INSERT' AND (NOT NEW.show_online_status OR NOT NEW.show_last_seen))
     OR (TG_OP = 'UPDATE'
         AND (NEW.show_online_status, NEW.show_last_seen)
             IS DISTINCT FROM (OLD.show_online_status, OLD.show_last_seen))
  THEN
    PERFORM app_private.notify_presence(NEW.user_id);
    PERFORM realtime.send(
      jsonb_build_object(
        'show_online_status', NEW.show_online_status,
        'show_last_seen', NEW.show_last_seen
      ),
      'activity_privacy',
      'inbox:' || NEW.user_id::text,
      true
    );
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS user_private_details_activity_privacy ON public.user_private_details;
CREATE TRIGGER user_private_details_activity_privacy
  AFTER INSERT OR UPDATE OF show_online_status, show_last_seen
  ON public.user_private_details
  FOR EACH ROW
  EXECUTE FUNCTION app_private.sync_activity_privacy();

-- ---------------------------------------------------------------------------
-- 3. Presence writing (respects privacy when broadcasting)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.touch_presence(p_online boolean default true)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me uuid := auth.uid();
  v_next_online boolean := coalesce(p_online, true);
  v_prev_online boolean;
  v_prev_last_seen timestamptz;
  v_show_online boolean := true;
  v_show_last_seen boolean := true;
BEGIN
  IF v_me IS NULL THEN
    RETURN;
  END IF;

  SELECT up.online, up.last_seen_at
    INTO v_prev_online, v_prev_last_seen
  FROM public.user_presence up
  WHERE up.user_id = v_me;

  INSERT INTO public.user_presence (user_id, online, last_seen_at)
  VALUES (v_me, v_next_online, now())
  ON CONFLICT (user_id) DO UPDATE
    SET online = excluded.online,
        last_seen_at = excluded.last_seen_at;

  SELECT coalesce(d.show_online_status, true), coalesce(d.show_last_seen, true)
    INTO v_show_online, v_show_last_seen
  FROM public.user_private_details d
  WHERE d.user_id = v_me;

  v_show_online := coalesce(v_show_online, true);
  v_show_last_seen := coalesce(v_show_last_seen, true);

  -- Never emit realtime presence events when online visibility is disabled (except when
  -- a member with Last Seen enabled transitions to inactive). When both are off, emit nothing.
  IF v_show_online THEN
    IF v_prev_online IS DISTINCT FROM v_next_online
       OR v_prev_last_seen IS NULL
       OR v_prev_last_seen <= now() - interval '2 minutes'
    THEN
      PERFORM app_private.notify_presence(v_me);
    END IF;
  ELSIF v_show_last_seen AND v_prev_online IS TRUE AND NOT v_next_online THEN
    PERFORM app_private.notify_presence(v_me);
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Presence reading (enforces privacy server-side)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_conversations(p_conversation_id uuid default null, p_limit integer default 200)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  with me as (select auth.uid() as id),
  mine as (
    select c.id, c.type, c.name, c.created_by, c.created_at, c.updated_at,
      cm.role, cm.last_read_at,
      s.pinned_at, s.muted_until, s.archived_at, coalesce(s.marked_unread, false) as marked_unread, s.cleared_at,
      case when c.type = 'direct' then exists (
        select 1 from public.conversation_members o
        where o.conversation_id = c.id and o.user_id <> me.id and app_private.blocked(me.id, o.user_id)
      ) else false end as is_blocked
    from me
    join public.conversation_members cm on cm.user_id = me.id
    join public.conversations c on c.id = cm.conversation_id
    left join public.conversation_settings s on s.conversation_id = c.id and s.user_id = me.id
    where p_conversation_id is null or c.id = p_conversation_id
  ),
  listed as (
    select mine.*, lm.message, lm.created_at as last_at
    from mine cross join me
    left join lateral (
      select public.chat_message_json(m) as message, m.created_at
      from public.messages m
      where m.conversation_id = mine.id
        and m.created_at > coalesce(mine.cleared_at, '-infinity')
        and (m.sender_id = me.id or not app_private.blocked(me.id, m.sender_id))
      order by m.created_at desc limit 1
    ) lm on true
    where p_conversation_id is not null
      -- Hide blocked chats and chats deleted or never started by this member.
      or (not mine.is_blocked and (lm.created_at is not null or mine.type = 'group' and mine.cleared_at is null))
    order by (mine.pinned_at is not null) desc, coalesce(lm.created_at, mine.updated_at) desc
    limit least(greatest(p_limit, 1), 500)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', l.id, 'type', l.type, 'name', l.name, 'created_by', l.created_by, 'my_role', l.role,
    'updated_at', coalesce(l.last_at, l.updated_at, l.created_at),
    'last_message', l.message,
    'unread_count', (
      select count(*) from (
        select 1 from public.messages m
        where m.conversation_id = l.id and m.sender_id <> me.id and m.kind = 'text' and m.deleted_at is null
          and m.created_at > greatest(coalesce(l.last_read_at, '-infinity'), coalesce(l.cleared_at, '-infinity'))
          and not app_private.blocked(me.id, m.sender_id)
        limit 100
      ) u),
    'marked_unread', l.marked_unread,
    'pinned_at', l.pinned_at, 'muted_until', l.muted_until, 'archived_at', l.archived_at,
    'is_blocked', l.is_blocked,
    'members', (
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'username', p.username, 'headline', p.role, 'avatar_url', p.avatar_url,
        'role', o.role, 'last_read_at', o.last_read_at, 'last_delivered_at', o.last_delivered_at,
        'online', not b.blocked
          and (o.user_id = me.id or coalesce(d.show_online_status, true))
          and coalesce(up.online and up.last_seen_at > now() - interval '2 minutes', false),
        'last_seen_at', case
          when b.blocked then null
          when o.user_id = me.id or coalesce(d.show_last_seen, true) then up.last_seen_at
          else null
        end
      ) order by o.created_at, p.name)
      from public.conversation_members o
      join public.profiles p on p.id = o.user_id
      left join public.user_presence up on up.user_id = o.user_id
      left join public.user_private_details d on d.user_id = o.user_id
      cross join lateral (select app_private.blocked(me.id, o.user_id) as blocked) b
      where o.conversation_id = l.id)
  ) order by (l.pinned_at is not null) desc, coalesce(l.last_at, l.updated_at) desc), '[]'::jsonb)
  from listed l cross join me;
$$;

-- Presence of people the caller shares a conversation with, masked by each member's privacy choices.
-- Returns (user_id, false, null) when hidden so client caches clear previously visible values.
CREATE OR REPLACE FUNCTION public.get_presence(p_user_ids uuid[])
RETURNS TABLE (user_id uuid, online boolean, last_seen_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    up.user_id,
    (up.user_id = auth.uid() OR coalesce(d.show_online_status, true))
      AND up.online
      AND up.last_seen_at > now() - interval '2 minutes',
    CASE
      WHEN up.user_id = auth.uid() OR coalesce(d.show_last_seen, true) THEN up.last_seen_at
      ELSE NULL
    END
  FROM public.user_presence up
  LEFT JOIN public.user_private_details d ON d.user_id = up.user_id
  WHERE up.user_id = ANY (p_user_ids[1:200])
    AND NOT app_private.blocked(auth.uid(), up.user_id)
    AND EXISTS (
      SELECT 1
      FROM public.conversation_members a
      JOIN public.conversation_members b ON b.conversation_id = a.conversation_id
      WHERE a.user_id = auth.uid()
        AND b.user_id = up.user_id
    );
$$;

-- Activity status for a member's profile page.
-- Enforces authentication, blocks, private profile visibility, and the target's privacy preferences.
-- Always returns (false, null) rather than exposing whether a hidden user has ever been active.
CREATE OR REPLACE FUNCTION public.get_profile_activity_status(p_user_id uuid)
RETURNS TABLE (online boolean, last_seen_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    (p.id = (SELECT auth.uid()) OR coalesce(d.show_online_status, true))
      AND coalesce(up.online AND up.last_seen_at > now() - interval '2 minutes', false),
    CASE
      WHEN p.id = (SELECT auth.uid()) OR coalesce(d.show_last_seen, true) THEN up.last_seen_at
      ELSE NULL
    END
  FROM public.profiles p
  LEFT JOIN public.user_presence up ON up.user_id = p.id
  LEFT JOIN public.user_private_details d ON d.user_id = p.id
  WHERE p.id = p_user_id
    AND (SELECT auth.uid()) IS NOT NULL
    AND public.can_view_user_content((SELECT auth.uid()), p.id);
$$;

-- ---------------------------------------------------------------------------
-- 5. Privileges
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.get_profile_activity_status(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_profile_activity_status(uuid) TO authenticated, service_role;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app_private FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
