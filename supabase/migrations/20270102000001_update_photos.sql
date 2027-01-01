-- Migration: 20270102000001_update_photos.sql
--
-- An update can hold up to ten photos. The first stays in media_url, where installed phone apps look for it; the
-- others are in more_media, in order. Additive: existing updates keep everything they have.

ALTER TABLE public.updates
  ADD COLUMN more_media text[] NOT NULL DEFAULT '{}',
  ADD CONSTRAINT updates_more_media_check CHECK (
    cardinality(more_media) = 0
    OR (media_type = 'image' AND media_url IS NOT NULL AND cardinality(more_media) <= 9
        AND array_ndims(more_media) = 1 AND array_position(more_media, NULL) IS NULL)
  );

CREATE OR REPLACE FUNCTION public.updates_enforce_lifetime()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  -- Moderation tooling: the service role, or a database owner in the SQL editor. current_user (not
  -- session_user) so a member's request is never treated as trusted.
  v_trusted boolean := coalesce(auth.role(), '') = 'service_role' OR current_user IN ('postgres', 'supabase_admin');
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT v_trusted AND NOT public.has_accepted_community_terms(NEW.user_id) THEN
      RAISE EXCEPTION 'Accept the Terms and Community Guidelines before posting an update' USING ERRCODE = '42501', HINT = 'community_terms';
    END IF;
    NEW.created_at := now();
    NEW.expires_at := now() + interval '24 hours';
    -- Media must live in the author's own folder: updates/<user_id>/<update_id>/<file>.
    IF NEW.media_url IS NOT NULL AND position(('updates/' || NEW.user_id::text || '/') IN NEW.media_url) = 0 THEN
      RAISE EXCEPTION 'Update media must be uploaded by its author' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM unnest(NEW.more_media) m(path) WHERE m.path NOT LIKE 'updates/' || NEW.user_id || '/' || NEW.id || '/%') THEN
      RAISE EXCEPTION 'Update media must be uploaded by its author' USING ERRCODE = '42501';
    END IF;
  ELSE
    NEW.id := OLD.id;
    NEW.user_id := OLD.user_id;
    NEW.created_at := OLD.created_at;
    NEW.media_url := OLD.media_url;
    NEW.more_media := OLD.more_media;
    NEW.media_type := OLD.media_type;
    -- Moderation tooling may end an update early; nobody can extend one.
    IF NOT (v_trusted AND NEW.expires_at <= OLD.expires_at) THEN
      NEW.expires_at := OLD.expires_at;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

/* As before, with every photo of an update: the team sees them all, and removing the update removes them all. */
CREATE OR REPLACE FUNCTION admin_private.content_files(p_type text, p_id uuid)
RETURNS TABLE (n bigint, bucket text, path text, name text, mime text) LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH named AS (
    SELECT pl.bucket, pl.path, a.user_id FROM (
      SELECT p.user_id, u.url FROM public.posts p, unnest(ARRAY[p.image_url, p.video_url] || ARRAY(SELECT media_url FROM public.post_media WHERE post_id = p.id)) u(url)
        WHERE p_type = 'post' AND p.id = p_id
      UNION ALL SELECT s.user_id, u.url FROM public.updates s, unnest(s.media_url || s.more_media) u(url) WHERE p_type = 'update' AND s.id = p_id
      UNION ALL SELECT r.id, u.url FROM public.profiles r, unnest(ARRAY[r.avatar_url, r.professional_photo_url]) u(url) WHERE p_type = 'profile' AND r.id = p_id
    ) a, admin_private.storage_place(a.url) pl
    WHERE pl.bucket = ANY (CASE p_type WHEN 'post' THEN ARRAY['post-media'] WHEN 'update' THEN ARRAY['updates-media', 'post-media'] ELSE ARRAY['avatars', 'post-media'] END)
    UNION
    SELECT 'post-media', o.name, p.user_id FROM public.posts p JOIN storage.objects o
      ON o.bucket_id = 'post-media' AND o.name LIKE 'posts/' || p.user_id || '/' || p.id || '/%' WHERE p_type = 'post' AND p.id = p_id
  ), files AS (
    SELECT o.bucket_id AS bucket, o.name AS path, NULL::text AS label, o.metadata ->> 'mimetype' AS mime
    FROM named x JOIN storage.objects o ON o.bucket_id = x.bucket AND o.name = x.path AND o.name LIKE '%/' || x.user_id || '/%'
    UNION ALL
    SELECT 'chat-attachments', i ->> 'path', i ->> 'name', i ->> 'mime'
    FROM public.messages m, jsonb_array_elements(m.attachments) i
    WHERE p_type = 'message' AND m.id = p_id AND i ->> 'path' LIKE m.conversation_id || '/' || m.sender_id || '/%'
  )
  SELECT row_number() OVER (ORDER BY f.bucket, f.path) - 1, f.bucket, f.path, coalesce(f.label, regexp_replace(f.path, '^.*/', '')), coalesce(f.mime, 'application/octet-stream')
  FROM files f;
$$;

/* One line of text for a message. Keep in step with messageText() in packages/shared/src/messaging/model.ts. */
CREATE OR REPLACE FUNCTION app_private.message_text(m public.messages)
RETURNS text LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT left(CASE
    WHEN m.content LIKE '{"type":"shared_post"%' THEN 'Shared a post'
    WHEN m.content ~ '^Shared a story\n\S+$' THEN 'Shared an update'
    WHEN m.content ~ '^Shared a profile\n\S+$' THEN 'Shared a profile'
    WHEN btrim(m.content) <> '' THEN btrim(regexp_replace(m.content, '\s+', ' ', 'g'))
    WHEN a.total = 1 THEN CASE WHEN a.photos = 1 THEN 'Photo' WHEN a.videos = 1 THEN 'Video' ELSE m.attachments -> 0 ->> 'name' END
    WHEN a.photos = a.total THEN a.total || ' photos'
    WHEN a.videos = a.total THEN a.total || ' videos'
    WHEN a.photos + a.videos = 0 THEN a.total || ' files'
    ELSE a.total || ' attachments'
  END, 140)
  FROM (
    SELECT count(*) AS total, count(*) FILTER (WHERE x ->> 'mime' LIKE 'image/%') AS photos, count(*) FILTER (WHERE x ->> 'mime' LIKE 'video/%') AS videos
    FROM jsonb_array_elements(m.attachments) x
  ) a;
$$;
