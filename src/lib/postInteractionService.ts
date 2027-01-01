import { searchTerm } from '@sinc/shared';
import { supabase, isSupabaseConfigured } from './supabase';
import { createNotification } from '../notifications/services/notificationService';
import { getOrCreateDirectConversation } from '../messaging/services/conversationService';
import { getChatClient } from '../messaging/services/chatClient';

export interface PostInteractionSummary {
  likeCount: number;
  commentCount: number;
  shareCount: number;
  saveCount: number;
  likedByMe: boolean;
  savedByMe: boolean;
}

const EMPTY_SUMMARY: PostInteractionSummary = {
  likeCount: 0,
  commentCount: 0,
  shareCount: 0,
  saveCount: 0,
  likedByMe: false,
  savedByMe: false
};

// Keeps the list of ids inside the length a request address may have.
const SUMMARY_BATCH = 100;

// ============================================================
// 1. COUNTS AND THE VIEWER'S OWN LIKE / SAVE, FOR ANY NUMBER OF POSTS
// Three requests for a whole list. The database counts, so a post with thousands of likes is right too.
// ============================================================
export const getBatchPostInteractionSummaries = async (
  postIds: string[] = [],
  currentUserId: string | null = null
): Promise<Record<string, PostInteractionSummary>> => {
  const summaryMap: Record<string, PostInteractionSummary> = {};
  postIds.filter(Boolean).forEach((id) => (summaryMap[id] = { ...EMPTY_SUMMARY }));

  const ids = Object.keys(summaryMap).filter((id) => !id.startsWith('post-'));
  if (!isSupabaseConfigured || ids.length === 0) return summaryMap;

  const batches: string[][] = [];
  for (let i = 0; i < ids.length; i += SUMMARY_BATCH) batches.push(ids.slice(i, i + SUMMARY_BATCH));

  await Promise.all(
    batches.map(async (batch) => {
      const [counts, likes, saves] = await Promise.all([
        supabase
          .from('posts')
          .select('id, post_likes(count), post_comments(count), post_shares(count), post_saves(count)')
          .in('id', batch),
        currentUserId ? supabase.from('post_likes').select('post_id').eq('user_id', currentUserId).in('post_id', batch) : null,
        currentUserId ? supabase.from('post_saves').select('post_id').eq('user_id', currentUserId).in('post_id', batch) : null
      ]);
      const error = counts.error || likes?.error || saves?.error;
      if (error) throw error;

      (counts.data || []).forEach((row: any) => {
        const summary = summaryMap[row.id];
        summary.likeCount = row.post_likes[0]?.count ?? 0;
        summary.commentCount = row.post_comments[0]?.count ?? 0;
        summary.shareCount = row.post_shares[0]?.count ?? 0;
        summary.saveCount = row.post_saves[0]?.count ?? 0;
      });
      likes?.data?.forEach((row: any) => (summaryMap[row.post_id].likedByMe = true));
      saves?.data?.forEach((row: any) => (summaryMap[row.post_id].savedByMe = true));
    })
  );

  return summaryMap;
};

export const getPostInteractionSummary = async (
  postId: string | null | undefined,
  currentUserId: string | null = null
): Promise<PostInteractionSummary> =>
  postId ? (await getBatchPostInteractionSummaries([postId], currentUserId))[postId] : { ...EMPTY_SUMMARY };

// ============================================================
// 2. LIKE / UNLIKE POST
// ============================================================
/** Saves the like the member chose. The screen already shows it, so nothing is read back. */
export const setPostLiked = async (
  postId: string,
  userId: string,
  liked: boolean,
  authorId: string | null = null
): Promise<void> => {
  if (!postId || !userId) throw new Error('Authenticated user ID required to like posts.');
  if (!isSupabaseConfigured || postId.startsWith('post-')) return;

  if (!liked) {
    const { error } = await supabase.from('post_likes').delete().eq('post_id', postId).eq('user_id', userId);
    if (error) throw error;
    return;
  }

  const { error } = await supabase.from('post_likes').insert([{ post_id: postId, user_id: userId }]);
  if (error?.code === '23505') return; // already liked, e.g. in another tab
  if (error) throw error;

  if (authorId && authorId !== userId) {
    createNotification({
      recipientId: authorId,
      actorId: userId,
      type: 'post_like',
      title: 'Post Liked',
      message: 'liked your post',
      entityType: 'post',
      entityId: postId
    });
  }
};

export const getPostLikers = async (postId: string): Promise<any[]> => {
  if (!postId || !isSupabaseConfigured) return [];

  try {
    const { data, error } = await supabase
      .from('post_likes')
      .select('id, created_at, user_id, profile:user_id(id, name, username, role, avatar_url)')
      .eq('post_id', postId)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('[PostInteractionService] getPostLikers error:', error);
      throw error;
    }

    if (data) {
      return data
        .filter((item: any) => item && item.profile)
        .map((item: any) => ({
          id: item.profile.id,
          name: item.profile.name || 'User',
          username: item.profile.username || 'user',
          role: item.profile.role || 'Member',
          avatarUrl: item.profile.avatar_url || null,
          avatar_url: item.profile.avatar_url || null,
          liked_at: item.created_at
        }));
    }
  } catch (e) {
    console.error('[PostInteractionService] getPostLikers exception:', e);
    throw e;
  }

  return [];
};

// ============================================================
// 4. SAVE / UNSAVE POST
// ============================================================
/** Saves or unsaves a post. The screen already shows the choice, so nothing is read back. */
export const setPostSaved = async (postId: string, userId: string, saved: boolean): Promise<void> => {
  if (!postId || !userId) throw new Error('Authenticated user ID required to save posts.');
  if (!isSupabaseConfigured || postId.startsWith('post-')) return;

  const { error } = saved
    ? await supabase.from('post_saves').insert([{ post_id: postId, user_id: userId }])
    : await supabase.from('post_saves').delete().eq('post_id', postId).eq('user_id', userId);
  if (error && error.code !== '23505') throw error;
};

// ============================================================
// 5. IN-APP USER-TO-USER SHARING
// ============================================================
export const getAppProfiles = async (currentUserId: string, searchQuery: string = ''): Promise<any[]> => {
  let query = supabase
    .from('profiles')
    .select('id, name, username, role, avatar_url')
    .neq('id', currentUserId);

  if (searchTerm(searchQuery)) {
    const q = `%${searchTerm(searchQuery)}%`;
    query = query.or(`name.ilike.${q},username.ilike.${q}`);
  }

  const { data, error } = await query.order('name', { ascending: true }).limit(50);
  if (error) throw error;
  return data.map((p) => ({ ...p, name: p.name || 'User', username: p.username || 'user' }));
};

/**
 * Sends the post to someone as a chat message. Throws when it could not be sent, so the screen never says it was.
 * True when this person had not received it from the sender before; only that raises the count.
 */
export const sharePost = async (postId: string, senderId: string, recipientId: string): Promise<boolean> => {
  if (!postId || !senderId || !recipientId) throw new Error('Valid post, sender, and recipient IDs required.');
  if (senderId === recipientId) throw new Error('You cannot share a post with yourself.');

  const conversation = await getOrCreateDirectConversation(senderId, recipientId);
  if (!conversation?.id || conversation.error) throw conversation?.error ?? new Error('The chat could not be opened.');

  const { error } = await supabase.from('post_shares').insert([{ post_id: postId, sender_id: senderId, recipient_id: recipientId }]);
  if (error && error.code !== '23505') throw error; // 23505: shared with them before, which is fine to do again

  // Shown at once; if it cannot be sent it stays in the chat with a Retry button.
  getChatClient(senderId).send({
    conversationId: conversation.id,
    text: JSON.stringify({ type: 'shared_post', post_id: postId, text: 'Shared a post with you' })
  });
  void createNotification({
    recipientId,
    actorId: senderId,
    type: 'post_share',
    title: 'Post Shared',
    message: 'shared a post with you',
    entityType: 'post',
    entityId: postId
  });
  return !error;
};

// ============================================================
// 6. REALTIME SUBSCRIPTION FOR POST INTERACTIONS
// ============================================================
let channels = 0;
export const subscribeToPostInteractions = (postId: string, onUpdate: () => void): () => void => {
  if (!postId || !isSupabaseConfigured) return () => {};

  try {
    const channel = supabase
      .channel(`post_interactions_channel_${postId}_${++channels}`) // one of its own each time: a page and its insights both listen
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'post_likes', filter: `post_id=eq.${postId}` },
        () => onUpdate()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'post_comments', filter: `post_id=eq.${postId}` },
        () => onUpdate()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'post_shares', filter: `post_id=eq.${postId}` },
        () => onUpdate()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'post_saves', filter: `post_id=eq.${postId}` },
        () => onUpdate()
      )
      .subscribe();

    return () => {
      try {
        supabase.removeChannel(channel);
      } catch (e) {}
    };
  } catch (e) {
    console.warn('[PostInteractionService] subscribeToPostInteractions error:', e);
  }

  return () => {};
};

// ============================================================
// 6B. ONE LIVE CHANNEL FOR A WHOLE LIST OF POSTS
// Reports the id of any post that got a like, comment, share or save.
// ============================================================
export const subscribeToFeedInteractions = (onChange: (postId: string) => void): () => void => {
  if (!isSupabaseConfigured) return () => {};

  const channel = supabase.channel(`post_list_interactions_${++channels}`);
  for (const table of ['post_likes', 'post_comments', 'post_shares', 'post_saves']) {
    channel.on('postgres_changes', { event: '*', schema: 'public', table }, (payload: any) => {
      const postId = payload.new?.post_id || payload.old?.post_id;
      if (postId) onChange(postId);
    });
  }
  channel.subscribe();
  return () => void supabase.removeChannel(channel);
};

// ============================================================
// 7. OWNER-ONLY DETAILED POST INSIGHTS
// ============================================================
export const getPostInsights = async (postId: string, ownerId: string): Promise<any> => {
  if (!postId || !ownerId) {
    throw new Error('Valid post ID and authenticated owner ID are required.');
  }

  // 1. Verify post ownership
  const { data: post, error: postErr } = await supabase
    .from('posts')
    .select('id, user_id')
    .eq('id', postId)
    .maybeSingle();

  if (postErr) {
    console.error('[PostInteractionService] getPostInsights post lookup error:', postErr);
    throw new Error('Failed to verify post ownership.');
  }

  if (!post || post.user_id !== ownerId) {
    throw new Error('Unauthorized: Only the post owner can access detailed engagement insights.');
  }

  // 2. Query all engagement data in parallel
  const [likesRes, commentsRes, sharesRes, savesRes] = await Promise.all([
    supabase
      .from('post_likes')
      .select('id, created_at, user_id, profile:user_id(id, name, username, role, avatar_url)')
      .eq('post_id', postId)
      .order('created_at', { ascending: false }),
    supabase
      .from('post_comments')
      .select('id, created_at, user_id, content, profile:user_id(id, name, username, role, avatar_url)')
      .eq('post_id', postId)
      .order('created_at', { ascending: false }),
    supabase
      .from('post_shares')
      .select('id, created_at, sender_id, recipient_id, sender:sender_id(id, name, username, role, avatar_url)')
      .eq('post_id', postId)
      .order('created_at', { ascending: false }),
    supabase
      .from('post_saves')
      .select('id, created_at, user_id, profile:user_id(id, name, username, role, avatar_url)')
      .eq('post_id', postId)
      .order('created_at', { ascending: false })
  ]);

  const failed = likesRes.error || commentsRes.error || sharesRes.error || savesRes.error;
  if (failed) throw failed;

  const likes = (likesRes.data || [])
    .filter((item: any) => item && item.profile)
    .map((item: any) => ({
      id: item.profile.id,
      name: item.profile.name || 'User',
      username: item.profile.username || 'user',
      role: item.profile.role || 'Member',
      avatarUrl: item.profile.avatar_url || null,
      avatar_url: item.profile.avatar_url || null,
      created_at: item.created_at
    }));

  const comments = (commentsRes.data || []).map((item: any) => ({
    id: item.id,
    user_id: item.user_id,
    content: item.content,
    created_at: item.created_at,
    profile: {
      id: item.profile?.id || item.user_id,
      name: item.profile?.name || 'User',
      username: item.profile?.username || 'user',
      role: item.profile?.role || 'Member',
      avatarUrl: item.profile?.avatar_url || null,
      avatar_url: item.profile?.avatar_url || null
    }
  }));

  const shares = (sharesRes.data || []).map((item: any) => ({
    id: item.id,
    sender_id: item.sender_id,
    recipient_id: item.recipient_id,
    created_at: item.created_at,
    user: {
      id: item.sender?.id || item.sender_id,
      name: item.sender?.name || 'User',
      username: item.sender?.username || 'user',
      role: item.sender?.role || 'Member',
      avatarUrl: item.sender?.avatar_url || null,
      avatar_url: item.sender?.avatar_url || null
    }
  }));

  const saves = (savesRes.data || []).map((item: any) => ({
    id: item.id,
    user_id: item.user_id,
    created_at: item.created_at,
    user: {
      id: item.profile?.id || item.user_id,
      name: item.profile?.name || 'User',
      username: item.profile?.username || 'user',
      role: item.profile?.role || 'Member',
      avatarUrl: item.profile?.avatar_url || null,
      avatar_url: item.profile?.avatar_url || null
    }
  }));

  return {
    likes,
    comments,
    shares,
    saves,
    counts: {
      likes: likes.length,
      comments: comments.length,
      shares: shares.length,
      saves: saves.length
    }
  };
};
