-- Migration: 20270102000002_search_queue.sql
--
-- What the search index (Elasticsearch, see docs/SEARCH.md) still has to be told. Triggers write one row per changed
-- post, update or profile; the website's server collects them. Nothing is lost while the index is away, and without an
-- index the rows just wait. Members cannot reach any of this.

CREATE TABLE app_private.search_queue (
  item_type text NOT NULL CHECK (item_type IN ('post', 'update', 'profile')),
  item_id uuid NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  due_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  PRIMARY KEY (item_type, item_id)
);
CREATE INDEX search_queue_due_idx ON app_private.search_queue (due_at);
ALTER TABLE app_private.search_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.search_queue FROM PUBLIC, anon, authenticated;

CREATE FUNCTION app_private.queue_for_search()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_id uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END;
BEGIN
  INSERT INTO app_private.search_queue AS q (item_type, item_id) VALUES (TG_ARGV[0], v_id)
  ON CONFLICT (item_type, item_id) DO UPDATE SET changed_at = clock_timestamp(), due_at = clock_timestamp(), attempts = 0, last_error = NULL;
  RETURN NULL;
END;
$$;

/* Posts and updates are found by their author's name too. */
CREATE FUNCTION app_private.queue_author_for_search()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO app_private.search_queue AS q (item_type, item_id)
  SELECT 'post', p.id FROM public.posts p WHERE p.user_id = NEW.id
  UNION ALL SELECT 'update', u.id FROM public.updates u WHERE u.user_id = NEW.id
  ON CONFLICT (item_type, item_id) DO UPDATE SET changed_at = clock_timestamp(), due_at = clock_timestamp(), attempts = 0, last_error = NULL;
  RETURN NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION app_private.queue_for_search(), app_private.queue_author_for_search() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER posts_queue_for_search AFTER INSERT OR DELETE OR UPDATE OF content, code_snippet, code_language, link_url, domain ON public.posts
  FOR EACH ROW EXECUTE FUNCTION app_private.queue_for_search('post');
CREATE TRIGGER updates_queue_for_search AFTER INSERT OR DELETE OR UPDATE OF content, category_id, expires_at ON public.updates
  FOR EACH ROW EXECUTE FUNCTION app_private.queue_for_search('update');
CREATE TRIGGER profiles_queue_for_search AFTER INSERT OR DELETE OR UPDATE OF name, username, role, bio, skills, domains ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION app_private.queue_for_search('profile');
CREATE TRIGGER profiles_queue_author_for_search AFTER UPDATE OF name, username ON public.profiles
  FOR EACH ROW WHEN ((OLD.name, OLD.username) IS DISTINCT FROM (NEW.name, NEW.username)) EXECUTE FUNCTION app_private.queue_author_for_search();

/* Takes the next changes, each with the text to index; no document means it is gone. A change that is not reported
   as done comes back later, after a longer wait each time. The texts are read after the changes were taken, in a
   statement of their own: a text may then be newer than its change, which comes again, but never older. */
CREATE FUNCTION public.search_queue_take(p_limit integer DEFAULT 200)
RETURNS TABLE (item_type text, item_id uuid, changed_at timestamptz, document jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
#variable_conflict use_column
DECLARE
  v_taken jsonb;
BEGIN
  WITH taken AS (
    UPDATE app_private.search_queue q
    SET attempts = q.attempts + 1, due_at = clock_timestamp() + least(interval '1 minute' * power(2, least(q.attempts, 10)), interval '6 hours')
    FROM (
      SELECT d.item_type, d.item_id FROM app_private.search_queue d WHERE d.due_at <= clock_timestamp()
      ORDER BY d.due_at LIMIT least(greatest(p_limit, 1), 500) FOR UPDATE SKIP LOCKED
    ) due
    WHERE q.item_type = due.item_type AND q.item_id = due.item_id
    RETURNING q.item_type, q.item_id, q.changed_at
  )
  SELECT coalesce(jsonb_agg(to_jsonb(k)), '[]'::jsonb) INTO v_taken FROM taken k;

  RETURN QUERY SELECT t.item_type, t.item_id, t.changed_at, CASE t.item_type
    WHEN 'post' THEN (
      SELECT jsonb_build_object('text', p.content, 'code', p.code_snippet, 'code_language', p.code_language, 'link', p.link_url, 'topic', p.domain,
        'author_name', a.name, 'author_username', a.username, 'created_at', p.created_at)
      FROM public.posts p JOIN public.profiles a ON a.id = p.user_id WHERE p.id = t.item_id)
    WHEN 'update' THEN (
      SELECT jsonb_build_object('text', u.content, 'topic', u.category_id, 'author_name', a.name, 'author_username', a.username,
        'created_at', u.created_at, 'expires_at', u.expires_at)
      FROM public.updates u JOIN public.profiles a ON a.id = u.user_id WHERE u.id = t.item_id AND u.expires_at > now())
    ELSE (
      SELECT jsonb_build_object('name', r.name, 'username', r.username, 'role', r.role, 'text', r.bio, 'skills', coalesce(to_jsonb(r.skills), '[]'::jsonb),
        'created_at', r.created_at)
      FROM public.profiles r WHERE r.id = t.item_id)
  END FROM jsonb_to_recordset(v_taken) t(item_type text, item_id uuid, changed_at timestamptz);
END;
$$;

/* p_items: [{"item_type", "item_id", "changed_at", "error"}]. Without an error the change is done, unless the item
   changed again in the meantime. */
CREATE FUNCTION public.search_queue_finish(p_items jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM app_private.search_queue q USING jsonb_to_recordset(p_items) i(item_type text, item_id uuid, changed_at timestamptz, error text)
  WHERE q.item_type = i.item_type AND q.item_id = i.item_id AND q.changed_at = i.changed_at AND i.error IS NULL;
  UPDATE app_private.search_queue q SET last_error = left(i.error, 500)
  FROM jsonb_to_recordset(p_items) i(item_type text, item_id uuid, changed_at timestamptz, error text)
  WHERE q.item_type = i.item_type AND q.item_id = i.item_id AND q.changed_at = i.changed_at AND i.error IS NOT NULL;
END;
$$;

/* Puts everything in the queue: for a new index, or after its settings changed. */
CREATE FUNCTION public.search_queue_everything()
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_count bigint;
BEGIN
  INSERT INTO app_private.search_queue AS q (item_type, item_id)
  SELECT 'post', id FROM public.posts UNION ALL SELECT 'update', id FROM public.updates WHERE expires_at > now() UNION ALL SELECT 'profile', id FROM public.profiles
  ON CONFLICT (item_type, item_id) DO UPDATE SET changed_at = clock_timestamp(), due_at = clock_timestamp(), attempts = 0, last_error = NULL;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

CREATE FUNCTION public.search_queue_state()
RETURNS TABLE (waiting bigint, failing bigint, oldest timestamptz, last_error text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT count(*), count(*) FILTER (WHERE q.last_error IS NOT NULL), min(q.changed_at), (array_agg(q.last_error ORDER BY q.changed_at DESC) FILTER (WHERE q.last_error IS NOT NULL))[1]
  FROM app_private.search_queue q;
$$;

REVOKE EXECUTE ON FUNCTION public.search_queue_take(integer), public.search_queue_finish(jsonb), public.search_queue_everything(), public.search_queue_state() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.search_queue_take(integer), public.search_queue_finish(jsonb), public.search_queue_everything(), public.search_queue_state() TO service_role;
