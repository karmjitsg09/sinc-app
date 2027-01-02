-- Settings for posts: an "Only me" audience, who may comment, a hidden like count, no sharing, downloads, a place,
-- descriptions for pictures and a cover for a video. And @mentions, and notifications that know their comment.
--
-- Only adds: eight columns on posts and one on notifications, all with the value that keeps today's behaviour, so every
-- existing post stays as it is. Apply it BEFORE the website that uses it. Older app versions keep working: the rules below
-- hold for them too, because the database enforces them.

-- ── Columns ─────────────────────────────────────────────────────────────────
ALTER TABLE public.posts
  -- Next to is_private (followers only), which older apps read. Nobody but the author sees such a post.
  ADD COLUMN only_me boolean NOT NULL DEFAULT false,
  ADD COLUMN comments_from text NOT NULL DEFAULT 'everyone' CONSTRAINT posts_comments_from_check CHECK (comments_from IN ('everyone', 'followers', 'nobody')),
  ADD COLUMN hide_like_count boolean NOT NULL DEFAULT false,
  ADD COLUMN allow_sharing boolean NOT NULL DEFAULT true,
  ADD COLUMN allow_download boolean NOT NULL DEFAULT false,
  ADD COLUMN location text CONSTRAINT posts_location_check CHECK (char_length(btrim(location)) BETWEEN 1 AND 80),
  -- One description for each picture, in the order of the pictures. Empty for a picture without one.
  ADD COLUMN media_alt text[] NOT NULL DEFAULT '{}' CONSTRAINT posts_media_alt_check CHECK (cardinality(media_alt) <= 5 AND char_length(array_to_string(media_alt, '', '')) <= 2500),
  -- A picture in the post's own folder, never an address somewhere else.
  ADD COLUMN video_cover text CONSTRAINT posts_video_cover_check CHECK (starts_with(video_cover, 'posts/' || user_id || '/' || id || '/') AND char_length(video_cover) <= 300);

COMMENT ON COLUMN public.posts.only_me IS 'Only the author sees the post. Wins over is_private.';

CREATE TRIGGER posts_reject_blocked_terms_location BEFORE INSERT OR UPDATE OF location ON public.posts
  FOR EACH ROW WHEN (NEW.location IS NOT NULL) EXECUTE FUNCTION public.reject_blocked_terms('location');
CREATE TRIGGER posts_reject_blocked_terms_alt BEFORE INSERT OR UPDATE OF media_alt ON public.posts
  FOR EACH ROW WHEN (NEW.media_alt <> '{}') EXECUTE FUNCTION public.reject_blocked_terms('media_alt');

-- ── Who sees a post ─────────────────────────────────────────────────────────

/* The rule itself, for any member. Only for use inside the database: can_view_post() below is what members may ask. */
CREATE FUNCTION app_private.sees_post(_viewer uuid, _post_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.posts p
    JOIN public.profiles pr ON pr.id = p.user_id
    WHERE p.id = _post_id
      AND (p.user_id = _viewer
        OR (NOT p.only_me
          AND NOT app_private.blocked(_viewer, p.user_id)
          AND (NOT pr.is_private OR app_private.sees_private_profile(_viewer, p.user_id))
          AND (NOT p.is_private OR app_private.follows(_viewer, p.user_id))))
  );
$$;
REVOKE ALL ON FUNCTION app_private.sees_post(uuid, uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.can_view_post(_viewer_id uuid, _post_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT app_private.may_ask_about(_viewer_id) AND app_private.sees_post(_viewer_id, _post_id);
$$;

-- ── Comments ────────────────────────────────────────────────────────────────

/* Whether this member may write a comment or a reply on the post now. The author always may. */
CREATE FUNCTION public.can_comment_on_post(_viewer_id uuid, _post_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.can_view_post(_viewer_id, _post_id) AND EXISTS (
    SELECT 1 FROM public.posts p
    WHERE p.id = _post_id AND (p.user_id = _viewer_id OR p.comments_from = 'everyone'
      OR (p.comments_from = 'followers' AND app_private.follows(_viewer_id, p.user_id)))
  );
$$;
REVOKE ALL ON FUNCTION public.can_comment_on_post(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_comment_on_post(uuid, uuid) TO authenticated, service_role;

/* The same as a column of a post, so a list learns it for all its posts in one request: select=id,may_comment */
CREATE FUNCTION public.may_comment(public.posts)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.can_comment_on_post(auth.uid(), $1.id);
$$;
REVOKE ALL ON FUNCTION public.may_comment(public.posts) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.may_comment(public.posts) TO authenticated, service_role;

ALTER POLICY post_comments_insert_own ON public.post_comments
  WITH CHECK ((SELECT auth.uid()) = user_id AND public.can_comment_on_post((SELECT auth.uid()), post_id));

-- ── Likes ───────────────────────────────────────────────────────────────────

/* Whether this member may see who liked the post, and so how many did. With a hidden count that is only the author. */
CREATE FUNCTION public.can_see_post_likes(_viewer_id uuid, _post_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.can_view_post(_viewer_id, _post_id)
    AND EXISTS (SELECT 1 FROM public.posts p WHERE p.id = _post_id AND (p.user_id = _viewer_id OR NOT p.hide_like_count));
$$;
REVOKE ALL ON FUNCTION public.can_see_post_likes(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_see_post_likes(uuid, uuid) TO authenticated, service_role;

ALTER POLICY post_likes_select_visibility ON public.post_likes
  USING (user_id = (SELECT auth.uid())
    OR (public.can_see_post_likes((SELECT auth.uid()), post_id) AND NOT public.is_blocked((SELECT auth.uid()), user_id)));

-- ── Sharing ─────────────────────────────────────────────────────────────────

/* Whether this member may pass the post on. A post that only its author sees cannot be shared by anyone. */
CREATE FUNCTION public.can_share_post(_viewer_id uuid, _post_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.can_view_post(_viewer_id, _post_id)
    AND EXISTS (SELECT 1 FROM public.posts p WHERE p.id = _post_id AND NOT p.only_me AND (p.user_id = _viewer_id OR p.allow_sharing));
$$;
REVOKE ALL ON FUNCTION public.can_share_post(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_share_post(uuid, uuid) TO authenticated, service_role;

ALTER POLICY post_shares_insert_own ON public.post_shares
  WITH CHECK ((SELECT auth.uid()) = sender_id AND public.can_share_post((SELECT auth.uid()), post_id)
    AND NOT public.is_blocked((SELECT auth.uid()), recipient_id));

/* Chats and hub channels: no message with the link of a post whose author turned sharing off. The author may send it. */
CREATE FUNCTION app_private.respect_sharing_off()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM regexp_matches(NEW.content, '/(?:post|reels)/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})', 'gi') m
    JOIN public.posts p ON p.id = m[1]::uuid
    WHERE NOT p.allow_sharing AND p.user_id <> auth.uid()
  ) THEN
    RAISE EXCEPTION 'The author turned off sharing for this post' USING ERRCODE = '42501', HINT = 'sharing_off';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER messages_respect_sharing_off BEFORE INSERT OR UPDATE OF content ON public.messages
  FOR EACH ROW WHEN (NEW.content ~* '/(post|reels)/[0-9a-f]{8}-') EXECUTE FUNCTION app_private.respect_sharing_off();
CREATE TRIGGER domain_messages_respect_sharing_off BEFORE INSERT OR UPDATE OF content ON public.domain_messages
  FOR EACH ROW WHEN (NEW.content ~* '/(post|reels)/[0-9a-f]{8}-') EXECUTE FUNCTION app_private.respect_sharing_off();

-- ── Notifications that lead to their comment ────────────────────────────────
ALTER TABLE public.notifications ADD COLUMN comment_id uuid REFERENCES public.post_comments (id) ON DELETE CASCADE;
CREATE INDEX notifications_comment_id_idx ON public.notifications (comment_id) WHERE comment_id IS NOT NULL;

CREATE OR REPLACE FUNCTION app_private.notifications_before_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
begin
  if auth.uid() is null then return new; end if;
  -- One unread notification for each event is enough.
  if exists (
    select 1 from public.notifications n
    where n.recipient_id = new.recipient_id and n.actor_id = new.actor_id and n.type = new.type
      and n.entity_id is not distinct from new.entity_id and not n.is_read
  ) then
    return null;
  end if;
  new.created_at := now();
  new.is_read := false;
  -- Members cannot write a mention themselves (is_valid_notification_event refuses it); notify_mentions() below does.
  if new.type = 'mention' then return new; end if;
  select t.title, t.message into new.title, new.message from app_private.notification_text(new.actor_id, new.type, new.entity_id) t;
  new.comment_id := case when new.type in ('post_comment', 'comment_reply') then (
    select c.id from public.post_comments c
    where c.post_id::text = new.entity_id and c.user_id = new.actor_id and (new.type = 'post_comment' or c.parent_id is not null)
    order by c.created_at desc limit 1) end;
  return new;
end $$;

-- ── Mentions ────────────────────────────────────────────────────────────────

/* The members named with @username in a text, at most ten. */
CREATE FUNCTION app_private.mentioned(_text text)
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.id FROM (
    SELECT DISTINCT lower(rtrim(m[1], '.')) AS name
    FROM regexp_matches(_text, '(?:^|[^[:alnum:]_@./])@([a-z0-9_.]{2,40})', 'gi') m
    LIMIT 10
  ) n JOIN public.profiles p ON lower(p.username) = n.name;
$$;
REVOKE ALL ON FUNCTION app_private.mentioned(text) FROM PUBLIC;

/* Tells members who are newly named in a post or a comment, if they can see the post and there is no block. */
CREATE FUNCTION app_private.notify_mentions()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_comment boolean := TG_TABLE_NAME = 'post_comments';
  v_post uuid := CASE WHEN v_comment THEN (to_jsonb(NEW) ->> 'post_id')::uuid ELSE NEW.id END;
  v_parent uuid := (to_jsonb(NEW) ->> 'parent_id')::uuid;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NULL; END IF;
  INSERT INTO public.notifications (recipient_id, actor_id, type, title, message, entity_type, entity_id, comment_id)
  SELECT m, NEW.user_id, 'mention', 'New Mention',
    CASE WHEN v_comment THEN 'mentioned you in a comment: "' || left(NEW.content, 30) || CASE WHEN char_length(NEW.content) > 30 THEN '..."' ELSE '"' END
      ELSE 'mentioned you in a post' END,
    'post', v_post, CASE WHEN v_comment THEN NEW.id END
  FROM app_private.mentioned(NEW.content) m
  WHERE m <> NEW.user_id
    AND NOT (TG_OP = 'UPDATE' AND m IN (SELECT app_private.mentioned(OLD.content)))
    AND app_private.sees_post(m, v_post) AND NOT app_private.blocked(m, NEW.user_id)
    -- They already hear about it as the author of the post, or as the one who is answered.
    AND NOT (v_comment AND EXISTS (SELECT 1 FROM public.posts p WHERE p.id = v_post AND p.user_id = m))
    AND NOT (v_parent IS NOT NULL AND EXISTS (SELECT 1 FROM public.post_comments c WHERE (c.id = v_parent OR c.parent_id = v_parent) AND c.user_id = m)
      AND m IN (SELECT app_private.mentioned(substring(NEW.content FROM '^\s*@\S+'))));
  RETURN NULL;
END;
$$;
CREATE TRIGGER posts_notify_mentions AFTER INSERT OR UPDATE OF content ON public.posts
  FOR EACH ROW WHEN (NEW.content LIKE '%@%') EXECUTE FUNCTION app_private.notify_mentions();
CREATE TRIGGER post_comments_notify_mentions AFTER INSERT OR UPDATE OF content ON public.post_comments
  FOR EACH ROW WHEN (NEW.content LIKE '%@%') EXECUTE FUNCTION app_private.notify_mentions();

-- ── Videos ──────────────────────────────────────────────────────────────────
-- The Reels view reads only posts with a video, newest first. They are few among all posts.
CREATE INDEX posts_videos_idx ON public.posts (created_at DESC, id DESC) WHERE video_url IS NOT NULL;

-- ── Moderation ──────────────────────────────────────────────────────────────
-- A report shows the place and the picture descriptions too: they are words a member wrote.
CREATE OR REPLACE FUNCTION admin_private.content_of(p_type text, p_id uuid)
 RETURNS TABLE(user_id uuid, body text, created_at timestamp with time zone, place text)
 LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT p.user_id, concat_ws(E'\n\n', nullif(p.content, ''), p.link_url, p.code_snippet, 'Place: ' || p.location,
      'Picture descriptions: ' || nullif(array_to_string(array_remove(p.media_alt, ''), ' / '), '')), p.created_at, NULL::text
    FROM public.posts p WHERE p_type = 'post' AND p.id = p_id
  UNION ALL SELECT c.user_id, c.content, c.created_at, NULL FROM public.post_comments c WHERE p_type = 'comment' AND c.id = p_id
  UNION ALL SELECT m.sender_id, m.content, m.created_at, NULL FROM public.messages m WHERE p_type = 'message' AND m.id = p_id AND m.kind = 'text' AND m.deleted_at IS NULL
  UNION ALL SELECT d.user_id, d.content, d.created_at, d.domain_id || ' / ' || d.channel_id FROM public.domain_messages d WHERE p_type = 'domain_message' AND d.id = p_id
  UNION ALL SELECT u.user_id, u.content, u.created_at, NULL FROM public.updates u WHERE p_type = 'update' AND u.id = p_id
  UNION ALL SELECT r.id, concat_ws(E'\n', nullif(r.name, ''), nullif(r.role, ''), nullif(r.bio, ''), nullif(r.portfolio_url, ''), nullif(r.github_url, ''), nullif(r.linkedin_url, ''),
      CASE WHEN r.other_links IS NOT NULL AND to_jsonb(r.other_links) NOT IN ('[]'::jsonb, '{}'::jsonb, '""'::jsonb) THEN to_jsonb(r.other_links)::text END), r.created_at, NULL
    FROM public.profiles r WHERE p_type = 'profile' AND r.id = p_id;
$$;

NOTIFY pgrst, 'reload schema';
