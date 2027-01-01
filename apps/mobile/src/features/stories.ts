/**
 * Stories (called Updates in the product). Same tables, bucket and rules as the website
 * (src/lib/updatesService.ts): public.updates (24 h, enforced by the database),
 * public.update_views (seen state, shared across devices) and the private updates-media bucket.
 */
import { STORY_BUCKET, storyMedia, storyMediaPath, storyMediaPathFromUrl, type StoryMediaType } from '@sinc/shared';
import { supabase } from '@/lib/supabase';
import { uploadFile } from '@/lib/upload';
import type { Author } from './api';

export interface Story {
  id: string;
  user_id: string;
  category_id: string;
  content: string | null;
  media_url: string | null;
  /** The photos after the first. */
  more_media: string[];
  media_type: StoryMediaType;
  created_at: string;
  expires_at: string;
}

export interface StoryGroup {
  author: Author | null;
  userId: string;
  stories: Story[];
  unseen: boolean;
}

const COLUMNS = 'id, user_id, category_id, content, media_url, more_media, media_type, created_at, expires_at';

/**
 * Live stories visible to the member (RLS: not expired, author visible to you, not blocked),
 * grouped by author: yours first, then authors with unseen stories, then the rest.
 */
export async function fetchStoryGroups(userId: string): Promise<StoryGroup[]> {
  const { data, error } = await supabase.from('updates').select(COLUMNS).gt('expires_at', new Date().toISOString()).order('created_at', { ascending: true }).limit(300);
  if (error) throw error;
  const stories = (data ?? []) as Story[];
  if (!stories.length) return [];
  const ids = stories.map((s) => s.id);
  const authorIds = [...new Set(stories.map((s) => s.user_id))];
  const [{ data: views }, { data: authors }] = await Promise.all([
    supabase.from('update_views').select('update_id').eq('viewer_id', userId).in('update_id', ids),
    supabase.from('profiles').select('id, name, username, role, avatar_url').in('id', authorIds),
  ]);
  const seen = new Set((views ?? []).map((v: { update_id: string }) => v.update_id));
  const byAuthor = new Map(((authors ?? []) as Author[]).map((a) => [a.id, a]));
  const groups = new Map<string, StoryGroup>();
  for (const s of stories) {
    if (!groups.has(s.user_id)) groups.set(s.user_id, { author: byAuthor.get(s.user_id) ?? null, userId: s.user_id, stories: [], unseen: false });
    const g = groups.get(s.user_id)!;
    g.stories.push(s);
    if (s.user_id !== userId && !seen.has(s.id)) g.unseen = true;
  }
  return [...groups.values()].sort((a, b) => {
    if (a.userId === userId) return -1;
    if (b.userId === userId) return 1;
    return Number(b.unseen) - Number(a.unseen);
  });
}

/** Marks a story as seen. One row per viewer per story; repeats are ignored. */
export async function markStorySeen(storyId: string, viewerId: string): Promise<void> {
  const { error } = await supabase.from('update_views').insert({ update_id: storyId, viewer_id: viewerId });
  if (error && error.code !== '23505') throw error;
}

export interface StoryViewer {
  viewer_id: string;
  viewed_at: string;
  profile: Author | null;
}

/** Who viewed one of your stories (RLS: only the author gets other people's rows). */
export async function fetchStoryViewers(storyId: string): Promise<StoryViewer[]> {
  const { data, error } = await supabase
    .from('update_views')
    .select('viewer_id, viewed_at, profile:profiles!update_views_viewer_id_fkey(id, name, username, role, avatar_url)')
    .eq('update_id', storyId)
    .order('viewed_at', { ascending: false })
    .limit(200);
  if (error) throw error;
  return (data ?? []) as unknown as StoryViewer[];
}

export async function deleteStory(storyId: string, userId: string): Promise<void> {
  const { data } = await supabase.from('updates').select('media_url, more_media').eq('id', storyId).eq('user_id', userId).maybeSingle();
  const { error } = await supabase.from('updates').delete().eq('id', storyId).eq('user_id', userId);
  if (error) throw error;
  const paths = data ? storyMedia(data).map(storyMediaPathFromUrl).filter((p) => p !== null) : [];
  if (paths.length) await supabase.storage.from(STORY_BUCKET).remove(paths);
}

export interface PickedMedia {
  uri: string;
  mimeType: string;
  fileName: string;
  kind: 'image' | 'video';
}

/** Creates a story. Media goes up first; if the row cannot be written, the media is removed again. */
export async function createStory(input: { userId: string; categoryId: string; caption: string; media: PickedMedia | null; onProgress?: (f: number) => void }): Promise<void> {
  const id = globalThis.crypto?.randomUUID?.() ?? 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16); });
  let path: string | null = null;
  if (input.media) {
    path = storyMediaPath(input.userId, id, input.media.fileName);
    await uploadFile(STORY_BUCKET, path, { uri: input.media.uri, name: input.media.fileName, mime: input.media.mimeType }, (f) => input.onProgress?.(f));
  }
  const { error } = await supabase.from('updates').insert({
    id,
    user_id: input.userId,
    category_id: input.categoryId,
    content: input.caption.trim() || null,
    media_url: path,
    media_type: input.media ? input.media.kind : 'none',
  });
  if (error) {
    if (path) await supabase.storage.from(STORY_BUCKET).remove([path]);
    throw error;
  }
}
