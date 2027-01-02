import { batchLoader, extractPostMediaPath, POST_MEDIA_BUCKET } from '@sinc/shared';
import { supabase, isSupabaseConfigured } from './supabase';
import { uploadWithProgress } from './storageUpload';
import { getCategoryMatchValues } from '../data/mockData';
import { noteSearchChange } from './searchSync';
import { rememberVerified } from './cachedRead';
import { onReconnect } from './onReconnect';
import { hashPicture } from './thumbHash';
import { mayBeStored, saveOnce } from './saveOnce';

const listeners = new Set<() => void>();
/** Posts were added, changed or deleted here: lists on other pages read themselves again. */
export const notifyListeners = () => {
  noteSearchChange();
  listeners.forEach((fn) => fn());
};

export const subscribeToPostState = (fn: () => void): (() => boolean) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export interface PostMediaItem {
  id?: string;
  post_id?: string;
  media_type: string;
  media_url: string;
  display_order?: number;
  layout_type?: string;
  /** What the picture shows, in the author's words. */
  alt?: string;
  /** What it looks like, blurred, until it is loaded. */
  hash?: string;
}

export type PostAudience = 'everyone' | 'followers' | 'only_me';
export type CommentsFrom = 'everyone' | 'followers' | 'nobody';

/** What the author decides about a post besides its words. The database enforces the first five. */
export interface PostSettings {
  audience: PostAudience;
  commentsFrom: CommentsFrom;
  hideLikeCount: boolean;
  allowSharing: boolean;
  allowDownload: boolean;
  location: string;
  /** One description for each picture, in their order. */
  alts: string[];
}

export const DEFAULT_SETTINGS: PostSettings = { audience: 'everyone', commentsFrom: 'everyone', hideLikeCount: false, allowSharing: true, allowDownload: false, location: '', alts: [] };

export const settingsOf = (post: FormattedPost): PostSettings => ({
  audience: post.audience,
  commentsFrom: post.comments_from,
  hideLikeCount: post.hide_like_count,
  allowSharing: post.allow_sharing,
  allowDownload: post.allow_download,
  location: post.location ?? '',
  alts: post.media.map((m) => m.alt ?? '')
});

const settingColumns = (s: PostSettings) => ({
  // "Only me" sets both, so an older app shows such a post to its author as not public.
  is_private: s.audience !== 'everyone',
  only_me: s.audience === 'only_me',
  comments_from: s.commentsFrom,
  hide_like_count: s.hideLikeCount,
  allow_sharing: s.allowSharing,
  allow_download: s.allowDownload,
  location: s.location.trim() || null,
  media_alt: s.alts.some((a) => a.trim()) ? s.alts.map((a) => a.trim()) : []
});

export interface FormattedPost {
  id: string;
  user_id: string;
  author_id: string;
  author: string;
  username: string;
  role: string;
  avatar_url: string | null;
  avatarUrl: string | null;
  domain: string;
  domain_id: string;
  title: string;
  content: string;
  post_type: string;
  mediaType: string;
  media_type: string;
  media: PostMediaItem[];
  layout: string;
  link_url: string | null;
  mediaUrl: string | null;
  media_url: string | null;
  image_url: string | null;
  video_url: string | null;
  code_snippet: string | null;
  code_language: string | null;
  is_private?: boolean;
  audience: PostAudience;
  comments_from: CommentsFrom;
  hide_like_count: boolean;
  allow_sharing: boolean;
  allow_download: boolean;
  location: string | null;
  /** The picture shown before the video plays. */
  video_cover: string | null;
  created_at: string;
  edited_at?: string | null;
  [key: string]: any;
};

// ============================================================
// FORMAT POST ROW
// ============================================================
export const formatPostRow = (p: any): FormattedPost => {
  const userId = p.user_id || p.author_id;
  const userProf = p.profiles || p.profile || {};

  // Build normalized media items list
  let postMedia: PostMediaItem[] = [];
  if (p.video_url) {
    postMedia = [{ id: 'legacy-video', media_type: 'video', media_url: p.video_url, display_order: 0, layout_type: 'single' }];
  } else if (p.image_url) {
    let parsed: any = null;
    if (typeof p.image_url === 'string' && p.image_url.trim().startsWith('[')) {
      try {
        parsed = JSON.parse(p.image_url);
      } catch (e) {}
    }
    if (Array.isArray(parsed) && parsed.length > 0) {
      postMedia = [...parsed].sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0));
    } else {
      postMedia = [{ id: 'legacy-image', media_type: 'image', media_url: p.image_url, display_order: 0, layout_type: 'single' }];
    }
  }

  postMedia = postMedia.map((m, i) => ({ ...m, alt: p.media_alt?.[i] || m.alt, hash: p.media_hash?.[i] || undefined }));

  const effectiveLayout =
    postMedia.find((m) => m.layout_type)?.layout_type ||
    postMedia[0]?.layout_type ||
    (postMedia.length > 1 ? 'collage' : 'single');
  const hasVideo = postMedia.some((m) => m.media_type === 'video') || !!p.video_url;
  const hasImage = postMedia.some((m) => m.media_type === 'image') || !!p.image_url;
  const computedPostType = p.post_type || (hasVideo ? 'video' : hasImage ? 'image' : 'text');

  return {
    id: p.id,
    user_id: userId,
    author_id: userId,
    author: userProf.name || p.author || 'User',
    username: userProf.username || p.username || 'user',
    role: userProf.role || p.role || 'Member',
    avatar_url: userProf.avatar_url || p.avatar_url || p.avatarUrl || null,
    avatarUrl: userProf.avatar_url || p.avatar_url || p.avatarUrl || null,
    domain: p.domain || p.domain_id || '',
    domain_id: p.domain || p.domain_id || '',
    title: p.title || '',
    content: p.content || '',
    post_type: computedPostType,
    mediaType: computedPostType,
    media_type: computedPostType,
    media: postMedia,
    layout: effectiveLayout,
    mediaUrl: postMedia[0]?.media_url || p.image_url || p.video_url || null,
    media_url: postMedia[0]?.media_url || p.image_url || p.video_url || null,
    image_url: p.image_url || (postMedia.find((m) => m.media_type === 'image')?.media_url || null),
    video_url: p.video_url || (postMedia.find((m) => m.media_type === 'video')?.media_url || null),
    link_url: p.link_url || null,
    code_snippet: p.code_snippet || null,
    code_language: p.code_language || null,
    is_private: Boolean(p.is_private),
    audience: p.only_me ? 'only_me' : p.is_private ? 'followers' : 'everyone',
    comments_from: p.comments_from ?? 'everyone',
    hide_like_count: Boolean(p.hide_like_count),
    allow_sharing: p.allow_sharing !== false,
    allow_download: Boolean(p.allow_download),
    location: p.location ?? null,
    video_cover: p.video_cover ?? null,
    created_at: p.created_at,
    edited_at: p.edited_at ?? null
  };
};

// Helper to attach and format media items for posts (using normalized stored media payloads)
const attachPostMedia = async (postsList: any[]): Promise<FormattedPost[]> => {
  if (!postsList || postsList.length === 0) return [];
  return postsList.map((p) => formatPostRow(p));
};

/**
 * Uploads one picture or video and returns its path, which is what the post keeps. The bucket is private;
 * usePostMediaUrls turns the path into an address for those who may see the post. The size is part of the
 * name, so a card can reserve exactly the right space before the file arrives.
 */
async function uploadPostMediaFile(item: CreatePostMediaItem, name: string, userId: string, postId: string, onProgress: (fraction: number) => void, signal?: AbortSignal): Promise<string> {
  const { file, width, height } = item;
  const ext = file.name.match(/\.([a-z0-9]{1,5})$/i)?.[1].toLowerCase() ?? (file.type.startsWith('video') ? 'mp4' : 'jpg');
  const path = `posts/${userId}/${postId}/${name}${width && height ? `_${width}x${height}` : ''}.${ext}`;
  try {
    await uploadWithProgress(POST_MEDIA_BUCKET, path, file, onProgress, signal);
  } catch (error: any) {
    if (error.name === 'AbortError') throw error;
    console.error('[PostService] Storage upload error:', error);
    throw new Error(`"${file.name}" could not be uploaded, so nothing was posted. ${/mime|type/i.test(error.message) ? 'Use a JPEG, PNG, WebP or GIF picture, or an MP4, MOV or WebM video.' : 'Check your connection and try again.'}`);
  }
  return path;
}

export interface CreatePostMediaItem {
  file: File;
  type: 'image' | 'video';
  width?: number;
  height?: number;
}

export interface CreatePostParams {
  /** Made by the form and kept when the same draft is sent again, so a post is never stored twice (see saveOnce). */
  id?: string;
  authorId?: string;
  /** The topic the member chose. Never filled in for them. */
  domain: string;
  content?: string;
  title?: string;
  /** A picture that already has an address, such as a project's. */
  imageUrl?: string | null;
  linkUrl?: string | null;
  mediaItems?: CreatePostMediaItem[];
  layout?: string;
  codeSnippet?: string | null;
  codeLanguage?: string | null;
  settings?: PostSettings;
  /** The picture to show before the video plays. */
  cover?: CreatePostMediaItem | null;
  /** How much of all files together has been sent, from 0 to 1. */
  onProgress?: (fraction: number) => void;
  /** Stops the upload; nothing is posted. */
  signal?: AbortSignal;
}

// ==========================================
// 1. CREATE POST (1-5 IMAGES, A VIDEO, A LINK OR CODE)
// ==========================================
/** Uploads first and then writes the whole post at once, so a failed upload never leaves half a post behind. */
export const createPost = async ({
  id = crypto.randomUUID(),
  domain,
  content,
  title = '',
  imageUrl = null,
  linkUrl = null,
  mediaItems = [],
  layout = 'single',
  codeSnippet = null,
  codeLanguage = null,
  settings = DEFAULT_SETTINGS,
  cover = null,
  onProgress,
  signal
}: CreatePostParams): Promise<FormattedPost> => {
  // The title has no column of its own; it is the first line.
  const heading = title.trim();
  const body = (content || '').trim();
  const text = heading && !body.startsWith(heading) ? [heading, body].filter(Boolean).join('\n\n') : body;
  const link = linkUrl?.trim() || null;
  const code = codeSnippet?.trim() ? codeSnippet : null;

  if (!text && !mediaItems.length && !imageUrl && !link && !code) {
    throw new Error('Post content cannot be empty.');
  }
  if (!domain) throw new Error('Choose a topic for your post.');
  if (link && !/^https?:\/\/\S+$/i.test(link)) {
    throw new Error('The link must start with http:// or https://.');
  }

  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError) console.error('[PostService] Auth getUser error:', authError);
  if (!user) throw new Error('Please log in before creating a post.');

  const media: PostMediaItem[] = [];
  let coverPath: string | null = null;
  const removeUploads = async () => {
    const paths = [...media.map((m) => m.media_url), ...(coverPath ? [coverPath] : [])];
    if (!paths.length) return;
    const { error } = await supabase.storage.from(POST_MEDIA_BUCKET).remove(paths);
    if (error) console.warn('[PostService] Files of an unpublished post were left in storage:', error.message);
  };

  try {
    const hashes = Promise.all(mediaItems.map((m) => (m.type === 'image' ? hashPicture(m.file) : cover ? hashPicture(cover.file) : '')));
    const total = mediaItems.reduce((sum, m) => sum + m.file.size, 0);
    let sent = 0;
    for (const [i, item] of mediaItems.entries()) {
      media.push({
        media_type: item.type,
        media_url: await uploadPostMediaFile(item, `${i + 1}`, user.id, id, (f) => onProgress?.((sent + f * item.file.size) / total), signal),
        display_order: i,
        layout_type: layout
      });
      sent += item.file.size;
    }
    if (cover && media.some((m) => m.media_type === 'video')) coverPath = await uploadPostMediaFile(cover, 'cover', user.id, id, () => {}, signal);
    signal?.throwIfAborted();

    const video = media.find((m) => m.media_type === 'video');
    const image = media.length > 1 ? JSON.stringify(media) : media[0]?.media_type === 'image' ? media[0].media_url : imageUrl;
    const row = {
      id,
      user_id: user.id,
      content: text,
      image_url: image,
      video_url: video?.media_url ?? null,
      link_url: link,
      code_snippet: code,
      code_language: code ? codeLanguage : null,
      domain: domain.toLowerCase(),
      post_type: video ? 'video' : image ? 'image' : link ? 'link' : code ? 'code' : 'text',
      video_cover: coverPath,
      media_hash: await hashes,
      ...settingColumns({ ...settings, alts: settings.alts.slice(0, media.length) })
    };
    const columns = '*, profiles:user_id(id, name, username, role, avatar_url)';
    const { data: newPost, error } = await saveOnce<any>(
      id,
      () => supabase.from('posts').insert(row).select(columns).single(),
      () => supabase.from('posts').select(columns).eq('id', id).eq('user_id', user.id).maybeSingle().retry(false)
    );
    if (error) {
      console.error('[PostService] Supabase INSERT failed:', error);
      throw new Error(mayBeStored(id) ? 'The connection was lost. Your post is still here: try again.' : error.message);
    }
    notifyListeners();
    return formatPostRow(newPost);
  } catch (err) {
    // A post that did arrive needs its files; the next try finds them where they are.
    if (!mayBeStored(id)) await removeUploads();
    throw err;
  }
};

// ==========================================
// 2. GET ALL POSTS FROM PUBLIC.POSTS
// ==========================================
const POST_COLUMNS = '*, profiles:user_id(id, name, username, role, avatar_url, is_verified)';

/** One page of the feed, newest first. Throws when it cannot be read: an empty list means there are no posts. */
export const getPosts = async (page: number = 0, limit: number = 15, domains?: string[]): Promise<FormattedPost[]> => {
  if (!isSupabaseConfigured) return [];
  let query = supabase.from('posts').select(POST_COLUMNS).order('created_at', { ascending: false }).range(page * limit, (page + 1) * limit - 1);
  if (domains) query = query.in('domain', domains);
  const { data, error } = await query;
  if (error) throw error;
  rememberVerified(data.map((row: any) => row.profiles));
  return data.map(formatPostRow);
};

/** Saves the files of a post on the member's device. Each gets its own address for it, which works for a minute. */
export const downloadPostMedia = async (post: FormattedPost): Promise<void> => {
  for (const [i, { media_url }] of post.media.entries()) {
    const path = extractPostMediaPath(media_url);
    if (!path) throw new Error('This file is not stored here.');
    const name = `sinc-${post.username}-${post.id.slice(0, 8)}${post.media.length > 1 ? `-${i + 1}` : ''}.${path.split('.').pop()}`;
    const { data, error } = await supabase.storage.from(POST_MEDIA_BUCKET).createSignedUrl(path, 60, { download: name });
    if (error) throw error;
    const link = Object.assign(document.createElement('a'), { href: data.signedUrl, download: name });
    link.click();
    // Browsers drop a second download that starts in the same moment.
    if (i < post.media.length - 1) await new Promise((done) => setTimeout(done, 400));
  }
};

/** Videos for the Reels view, newest first. `after` starts below a post; `newerThan` stops above one. */
export const getVideoPosts = async ({ after, newerThan, limit }: { after?: { created_at: string; id: string } | null; newerThan?: string | null; limit: number }): Promise<FormattedPost[]> => {
  let query = supabase.from('posts').select(POST_COLUMNS).not('video_url', 'is', null).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(limit);
  if (after) query = query.or(`created_at.lt."${after.created_at}",and(created_at.eq."${after.created_at}",id.lt.${after.id})`);
  if (newerThan) query = query.gt('created_at', newerThan);
  const { data, error } = await query;
  if (error) throw error;
  rememberVerified(data.map((row: any) => row.profiles));
  return data.map(formatPostRow);
};

// ==========================================
// 3. GET POSTS BY AUTHOR FROM PUBLIC.POSTS
// ==========================================
/** Newest first. Throws when it cannot be read: an empty list means there are no posts. */
export const getPostsByAuthor = async (authorId: string): Promise<FormattedPost[]> => {
  if (!authorId || !isSupabaseConfigured) return [];
  const { data, error } = await supabase
    .from('posts')
    .select('*, profiles:user_id(id, name, username, role, avatar_url)')
    .eq('user_id', authorId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return attachPostMedia(data);
};

// ==========================================
// 4. GET POSTS BY DOMAIN FROM PUBLIC.POSTS
// ==========================================
export const getPostsByDomain = async (
  domain: string,
  page: number = 0,
  limit: number = 15
): Promise<FormattedPost[]> => {
  if (!domain || domain === 'explore' || domain === 'all') {
    return getPosts(page, limit);
  }

  const matchValues = getCategoryMatchValues(domain);
  return getPosts(page, limit, matchValues.length > 0 ? matchValues : [domain.toLowerCase()]);
};

let startedFeed: { userId: string; at: number; posts: Promise<FormattedPost[]> } | null = null;

/** Asks for the home feed while the login is still being checked, so the page does not wait for one after the other. */
export const startFeed = (userId: string): void => {
  startedFeed = { userId, at: Date.now(), posts: getPosts(0) };
  startedFeed.posts.catch(() => undefined); // the feed shows the error when it takes this
};

/** What startFeed asked for, once, if it is for this member and only just asked. */
export const takeStartedFeed = (userId?: string): Promise<FormattedPost[]> | null => {
  const started = startedFeed;
  startedFeed = null;
  return started && started.userId === userId && Date.now() - started.at < 10_000 ? started.posts : null;
};

// ==========================================
// 5. REALTIME SUBSCRIPTION FOR PUBLIC.POSTS
// ==========================================
export const subscribeToPosts = (
  onNewPost?: (post: FormattedPost) => void,
  onDeletePost?: (id: string) => void,
  onMissed: () => void = () => {}
): () => void => {
  if (!isSupabaseConfigured) return () => {};

  try {
    const channel = supabase
      .channel('public_posts_realtime')
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'posts'
        },
        async (payload) => {
          if (payload.new && onNewPost) {
            let authorInfo = { name: 'User', role: 'Member', avatar_url: null };
            try {
              const { data: prof } = await supabase
                .from('profiles')
                .select('id, name, username, role, avatar_url')
                .eq('id', (payload.new as any).user_id)
                .single();

              if (prof) authorInfo = prof;
            } catch (e) {}

            const [formatted] = await attachPostMedia([{ ...payload.new, profiles: authorInfo }]);
            onNewPost(formatted);
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'posts'
        },
        (payload) => {
          if ((payload.old as any)?.id && onDeletePost) {
            onDeletePost((payload.old as any).id);
          }
        }
      )
      .subscribe(onReconnect(onMissed));

    return () => {
      supabase.removeChannel(channel);
    };
  } catch (e) {
    console.warn('[PostService] subscribeToPosts error:', e);
  }

  return () => {};
};

// ==========================================
// 6. GET POST BY ID FROM PUBLIC.POSTS
// ==========================================
/** Null when the post is gone or not for this member; throws when it cannot be read. */
export const getPostById = async (postId: string): Promise<FormattedPost | null> => {
  if (!postId || !isSupabaseConfigured) return null;
  const { data, error } = await supabase.from('posts').select(POST_COLUMNS).eq('id', postId).maybeSingle();
  // 22P02: the address holds something that is not a post number.
  if (error && error.code !== '22P02') throw error;
  return data ? formatPostRow(data) : null;
};

/** The given posts as they are now. Those that were deleted, or that this member may no longer see, are missing. */
export const getPostsById = async (ids: string[]): Promise<FormattedPost[]> => {
  const { data, error } = await supabase.from('posts').select(POST_COLUMNS).in('id', ids);
  if (error) throw error;
  rememberVerified(data.map((row: any) => row.profiles));
  return data.map(formatPostRow);
};

/** For posts shared in a chat: all those on screen are read in one request. */
export const getSharedPost = batchLoader<FormattedPost>(async (ids) => {
  const { data, error } = await supabase
    .from('posts')
    .select('*, profiles:user_id(id, name, username, role, avatar_url)')
    .in('id', ids);
  if (error) throw error;
  return new Map((data || []).map((p: any) => [p.id, formatPostRow(p)]));
});

// ==========================================
// 7. DELETE POST FROM PUBLIC.POSTS (OWNER ONLY)
// ==========================================
export const deletePost = async (postId: string, userId: string): Promise<void> => {
  // The database lets only the author delete it: for anyone else nothing comes back.
  const { data, error } = await supabase.from('posts').delete().eq('id', postId).select('id');
  if (error) throw error;
  if (!data.length) throw new Error('This post could not be deleted.');

  // Its pictures and videos, which are all in one folder.
  const folder = `posts/${userId}/${postId}`;
  const { data: files, error: listError } = await supabase.storage.from(POST_MEDIA_BUCKET).list(folder);
  const { error: storageError } = files?.length ? await supabase.storage.from(POST_MEDIA_BUCKET).remove(files.map((f) => `${folder}/${f.name}`)) : { error: listError };
  if (storageError) console.warn('[PostService] The files of a deleted post are still there:', storageError.message);
};

/** The same in one go, for when the page is being left (see deleteLater). */
export const deletePostRequests = (post: FormattedPost): [string, unknown?][] => {
  const files = [...post.media.map((m) => m.media_url), post.video_cover].map((url) => url && extractPostMediaPath(url)).filter((path) => path?.startsWith(`posts/${post.user_id}/${post.id}/`));
  return [[`/rest/v1/posts?id=eq.${post.id}`], ...(files.length ? [[`/storage/v1/object/${POST_MEDIA_BUCKET}`, { prefixes: files }] as [string, unknown]] : [])];
};

// ==========================================
// 8. UPDATE POST (OWNER ONLY)
// ==========================================
export const updatePost = async (
  postId: string,
  userId: string,
  updates: {
    content?: string;
    domain?: string;
    settings?: PostSettings;
    /** A new picture for the video. */
    cover?: CreatePostMediaItem | null;
  }
): Promise<FormattedPost> => {
  if (!postId) throw new Error('Post ID is required for editing.');
  const { data: { user: authUser } } = await supabase.auth.getUser();
  const effectiveUserId = userId || authUser?.id;
  if (!effectiveUserId) throw new Error('You must be signed in to edit a post.');

  // Verify ownership
  const { data: post, error: fetchError } = await supabase
    .from('posts')
    .select('id, user_id, video_cover')
    .eq('id', postId)
    .single();

  if (fetchError || !post) throw new Error('Post could not be found.');
  if (post.user_id !== effectiveUserId && (!authUser || post.user_id !== authUser.id)) {
    throw new Error('You can only edit your own posts.');
  }

  const payload: any = {};
  if (updates.content !== undefined) payload.content = updates.content.trim();
  if (updates.domain !== undefined) payload.domain = updates.domain.toLowerCase();
  if (updates.settings) Object.assign(payload, settingColumns(updates.settings));
  if (updates.cover) {
    payload.video_cover = await uploadPostMediaFile(updates.cover, crypto.randomUUID(), post.user_id, postId, () => {});
    payload.media_hash = [await hashPicture(updates.cover.file)];
  }

  const { data: updatedPost, error: updateError } = await supabase
    .from('posts')
    .update(payload)
    .eq('id', postId)
    .select('*, profiles:user_id(id, name, username, role, avatar_url)')
    .single();

  // The cover that is no longer used: the new one when saving failed, the old one when it worked.
  const unused = updateError ? payload.video_cover : payload.video_cover && post.video_cover;
  if (unused) {
    const { error } = await supabase.storage.from(POST_MEDIA_BUCKET).remove([unused]);
    if (error) console.warn('[PostService] An unused cover was left in storage:', error.message);
  }
  if (updateError) {
    console.error('[PostService] updatePost error:', updateError);
    throw updateError;
  }

  const [formatted] = await attachPostMedia([updatedPost]);
  notifyListeners();
  return formatted;
};
