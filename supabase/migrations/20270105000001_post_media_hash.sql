-- A tiny blurred version of each picture of a post, shown until the picture itself is there (github.com/evanw/thumbhash).
--
-- Only adds one column with a default, so every existing post stays as it is. Apply it BEFORE the website that writes it.
-- It is part of the post, so exactly those who may see the post can read it.
ALTER TABLE public.posts
  -- One for each picture or video, in their order; empty for one without. 25 bytes at most, as base64.
  ADD COLUMN media_hash text[] NOT NULL DEFAULT '{}' CONSTRAINT posts_media_hash_check
    CHECK (cardinality(media_hash) <= 5 AND array_to_string(media_hash, ',', '') ~ '^([A-Za-z0-9+/]{0,34}={0,2}(,|$))*$');

COMMENT ON COLUMN public.posts.media_hash IS 'ThumbHash of each picture or video cover, base64, in the order of the media.';
