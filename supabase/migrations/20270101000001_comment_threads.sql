-- Replies, likes and edits for comments, and an "edited" mark for posts and comments.
--
-- Only adds: two columns on post_comments, one on posts, and the table comment_likes. Apply it BEFORE the website
-- that uses it. Older app versions keep working; they show a reply as an ordinary comment.

-- ── Columns ─────────────────────────────────────────────────────────────────
ALTER TABLE public.posts ADD COLUMN edited_at timestamptz;
ALTER TABLE public.post_comments
  ADD COLUMN edited_at timestamptz,
  ADD COLUMN parent_id uuid REFERENCES public.post_comments (id) ON DELETE CASCADE,
  -- NOT VALID: holds for everything written from now on and leaves older, longer comments alone.
  ADD CONSTRAINT post_comments_content_length CHECK (char_length(content) BETWEEN 1 AND 1000) NOT VALID;

CREATE INDEX post_comments_threads_idx ON public.post_comments (post_id, created_at DESC, id DESC) WHERE parent_id IS NULL;
CREATE INDEX post_comments_replies_idx ON public.post_comments (parent_id, created_at) WHERE parent_id IS NOT NULL;

-- ── Replies ─────────────────────────────────────────────────────────────────

/* A reply belongs to a first-level comment of the same post, by someone who has no block with the writer. */
CREATE FUNCTION app_private.check_reply()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.post_comments c
    WHERE c.id = NEW.parent_id AND c.post_id = NEW.post_id AND c.parent_id IS NULL
      AND (auth.uid() IS NULL OR NOT app_private.blocked(auth.uid(), c.user_id))
  ) THEN
    RAISE EXCEPTION 'The comment you are replying to is not available' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER post_comments_check_reply BEFORE INSERT ON public.post_comments
  FOR EACH ROW WHEN (NEW.parent_id IS NOT NULL) EXECUTE FUNCTION app_private.check_reply();

-- A comment cannot be moved to another thread either.
DROP TRIGGER post_comments_keep_columns ON public.post_comments;
CREATE TRIGGER post_comments_keep_columns BEFORE UPDATE ON public.post_comments
  FOR EACH ROW EXECUTE FUNCTION app_private.keep_columns('id', 'post_id', 'user_id', 'parent_id', 'created_at');

-- ── Edited ──────────────────────────────────────────────────────────────────

/* Says when the words last changed. Members cannot set or clear it. */
CREATE FUNCTION app_private.mark_edited()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF auth.uid() IS NOT NULL THEN NEW.edited_at := NULL; END IF;
  ELSIF NEW.content IS DISTINCT FROM OLD.content THEN
    NEW.edited_at := now();
  ELSE
    NEW.edited_at := OLD.edited_at;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER posts_mark_edited BEFORE INSERT OR UPDATE ON public.posts FOR EACH ROW EXECUTE FUNCTION app_private.mark_edited();
CREATE TRIGGER post_comments_mark_edited BEFORE INSERT OR UPDATE ON public.post_comments FOR EACH ROW EXECUTE FUNCTION app_private.mark_edited();

-- ── Comment likes ───────────────────────────────────────────────────────────
CREATE TABLE public.comment_likes (
  comment_id uuid NOT NULL REFERENCES public.post_comments (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (comment_id, user_id)
);
CREATE INDEX comment_likes_user_idx ON public.comment_likes (user_id);

ALTER TABLE public.comment_likes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.comment_likes FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.comment_likes TO authenticated;
GRANT ALL ON public.comment_likes TO service_role;

-- The comment is looked up under its own access rule, so a hidden comment hides its likes.
CREATE POLICY comment_likes_select_visibility ON public.comment_likes FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid())
    OR (EXISTS (SELECT 1 FROM public.post_comments c WHERE c.id = comment_id) AND NOT public.is_blocked((SELECT auth.uid()), user_id)));
CREATE POLICY comment_likes_insert_own ON public.comment_likes FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND EXISTS (SELECT 1 FROM public.post_comments c WHERE c.id = comment_id));
CREATE POLICY comment_likes_delete_own ON public.comment_likes FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));
CREATE POLICY comment_likes_insert_not_suspended ON public.comment_likes AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.not_suspended()));

CREATE TRIGGER comment_likes_block_suspended BEFORE INSERT OR UPDATE ON public.comment_likes
  FOR EACH ROW EXECUTE FUNCTION admin_private.reject_suspended();
CREATE TRIGGER comment_likes_server_time BEFORE INSERT ON public.comment_likes
  FOR EACH ROW EXECUTE FUNCTION app_private.server_time();

-- ── "Replied to you" ────────────────────────────────────────────────────────
-- The two functions below are those of 20261229000003 with one case more: comment_reply.

CREATE OR REPLACE FUNCTION public.is_valid_notification_event(p_actor_id uuid, p_recipient_id uuid, p_type text, p_entity_type text, p_entity_id text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  select app_private.may_ask_about(p_actor_id)
    and p_actor_id <> p_recipient_id and p_entity_id is not null
    and not app_private.blocked(p_actor_id, p_recipient_id)
    and case p_type || ' ' || p_entity_type
      when 'follow_request follow_request' then exists (
        select 1 from public.follow_requests f
        where f.id::text = p_entity_id and f.follower_user_id = p_actor_id and f.following_user_id = p_recipient_id and f.status = 'pending')
      when 'follow_accepted user' then p_entity_id = p_actor_id::text and app_private.follows(p_recipient_id, p_actor_id)
      when 'post_like post' then exists (
        select 1 from public.post_likes l join public.posts p on p.id = l.post_id
        where l.post_id::text = p_entity_id and l.user_id = p_actor_id and p.user_id = p_recipient_id)
      when 'post_comment post' then exists (
        select 1 from public.post_comments c join public.posts p on p.id = c.post_id
        where c.post_id::text = p_entity_id and c.user_id = p_actor_id and p.user_id = p_recipient_id)
      when 'comment_reply post' then exists (
        -- The recipient wrote the comment that was answered, or another reply below it.
        select 1 from public.post_comments c join public.post_comments t on t.id = c.parent_id or t.parent_id = c.parent_id
        where c.post_id::text = p_entity_id and c.user_id = p_actor_id and t.user_id = p_recipient_id)
      when 'post_share post' then exists (
        select 1 from public.post_shares s
        where s.post_id::text = p_entity_id and s.sender_id = p_actor_id and s.recipient_id = p_recipient_id)
      else false
    end;
$$;

CREATE OR REPLACE FUNCTION app_private.notification_text(p_actor uuid, p_type text, p_entity_id text)
RETURNS TABLE (title text, message text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  select t.title, t.message
  from (select '@' || p.username as actor from public.profiles p where p.id = p_actor) a
  cross join lateral (values
    ('follow_request', 'Follow Request', a.actor || ' sent you a follow request.'),
    ('follow_accepted', 'Follow Accepted', a.actor || ' accepted your follow request.'),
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

REVOKE EXECUTE ON FUNCTION public.is_valid_notification_event(uuid, uuid, text, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app_private FROM PUBLIC, anon, authenticated;
