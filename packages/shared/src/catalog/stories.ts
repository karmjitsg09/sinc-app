import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Stories ("Updates" in the product): 24-hour posts in public.updates, with views in
 * public.update_views and media in the private updates-media bucket. Shared by web and mobile.
 * The database enforces the lifetime, caption length, media ownership and media visibility
 * (migration 20261211000008); these constants only mirror it for client-side validation.
 */
export const STORY_BUCKET = 'updates-media';
export const STORY_LIFETIME_HOURS = 24;
export const STORY_CAPTION_MAX_LENGTH = 500;
export const STORY_MAX_BYTES = 50 * 1024 * 1024;
export const STORY_MAX_VIDEO_SECONDS = 60;
export const STORY_MAX_PHOTOS = 10;
/** How long an image (or text-only) story stays on screen before advancing. */
export const STORY_IMAGE_DURATION_MS = 6000;
/** A link to a story's media works for an hour at most, and never longer than the story itself. */
const STORY_SIGNED_URL_TTL_SECONDS = 60 * 60;

export const STORY_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'] as const;
export const STORY_VIDEO_TYPES = ['video/mp4', 'video/quicktime', 'video/webm'] as const;

export type StoryMediaType = 'none' | 'image' | 'video';

/** Object path for a new story's media: updates/<author>/<story id>/<safe file name>. */
export function storyMediaPath(authorId: string, storyId: string, fileName: string): string {
  const safe = fileName.replace(/[^a-zA-Z0-9._-]/g, '-').slice(-80) || 'media';
  return `updates/${authorId}/${storyId}/${safe}`;
}

/**
 * Storage path for a story's media_url. New rows store the path itself; rows written before the
 * bucket became private store a public URL (…/storage/v1/object/public/updates-media/<path>).
 * Returns null for anything that does not point into the story bucket.
 */
export function storyMediaPathFromUrl(mediaUrl: string | null | undefined): string | null {
  if (!mediaUrl) return null;
  const v = mediaUrl.trim();
  if (v.startsWith('updates/')) return v;
  const marker = `/${STORY_BUCKET}/`;
  const i = v.indexOf(marker);
  if (i === -1) return null;
  const path = decodeURIComponent(v.slice(i + marker.length).split('?')[0]);
  return path.startsWith('updates/') ? path : null;
}

/** Every photo or video of a story, in order. More than one means photos: the first is in media_url, the others in more_media. */
export const storyMedia = (story: { media_url: string | null; more_media?: string[] | null }): string[] => (story.media_url ? [story.media_url, ...(story.more_media ?? [])] : []);

/** Links to the media of the given stories, by media_url. The database only gives them for live stories the viewer may see. */
export async function signStoryMedia(supabase: SupabaseClient<any, any, any>, stories: { media_url: string | null; more_media?: string[] | null; expires_at: string }[]): Promise<Record<string, string>> {
  const now = Date.now();
  const bySeconds = new Map<number, Map<string, string>>();
  for (const story of stories) {
    const seconds = Math.min(STORY_SIGNED_URL_TTL_SECONDS, Math.floor((new Date(story.expires_at).getTime() - now) / 1000));
    for (const url of storyMedia(story)) {
      const path = storyMediaPathFromUrl(url);
      if (!path || seconds < 1) continue;
      if (!bySeconds.has(seconds)) bySeconds.set(seconds, new Map());
      bySeconds.get(seconds)!.set(path, url);
    }
  }
  const out: Record<string, string> = {};
  await Promise.all([...bySeconds].map(async ([seconds, paths]) => {
    const { data, error } = await supabase.storage.from(STORY_BUCKET).createSignedUrls([...paths.keys()], seconds);
    if (error) return console.warn('Story media could not be signed:', error.message);
    data.forEach((d) => d.path && d.signedUrl && (out[paths.get(d.path)!] = d.signedUrl));
  }));
  return out;
}

/** Validates a picked file before upload. Returns an error message, or null when it is fine. */
export function validateStoryMedia(file: { type?: string | null; size?: number | null; durationMs?: number | null }): string | null {
  const type = (file.type ?? '').toLowerCase();
  const isImage = (STORY_IMAGE_TYPES as readonly string[]).includes(type);
  const isVideo = (STORY_VIDEO_TYPES as readonly string[]).includes(type);
  if (!isImage && !isVideo) return 'Choose a JPEG, PNG, WebP or HEIC photo, or an MP4, MOV or WebM video.';
  if (file.size != null && file.size > STORY_MAX_BYTES) return 'That file is larger than 50 MB.';
  if (isVideo && file.durationMs != null && file.durationMs > STORY_MAX_VIDEO_SECONDS * 1000) return `Videos can be up to ${STORY_MAX_VIDEO_SECONDS} seconds.`;
  return null;
}

/** Remaining lifetime as "23h left" / "45m left". */
export function storyTimeLeft(expiresAt: string, now: Date = new Date()): string {
  const ms = new Date(expiresAt).getTime() - now.getTime();
  if (ms <= 0) return 'Expired';
  const h = Math.floor(ms / 3_600_000);
  return h >= 1 ? `${h}h left` : `${Math.max(1, Math.floor(ms / 60_000))}m left`;
}
