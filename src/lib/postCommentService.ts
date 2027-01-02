import { supabase } from './supabase';
import { createNotification } from '../notifications/services/notificationService';
import { saveOnce } from './saveOnce';

export interface PostComment {
  id: string;
  post_id: string;
  user_id: string;
  /** The first-level comment a reply belongs to. Replies are one level deep. */
  parent_id: string | null;
  content: string;
  created_at: string;
  edited_at: string | null;
  likeCount: number;
  likedByMe: boolean;
  profile: { id: string; name: string; username: string; avatar_url: string | null };
  /** Oldest first. Empty for a reply. */
  replies: PostComment[];
  sending?: boolean;
}

export interface CommentPage {
  comments: PostComment[];
  next: { created_at: string; id: string } | null;
}

const COLUMNS = 'id, post_id, user_id, parent_id, content, created_at, edited_at, profile:user_id(id, name, username, avatar_url), comment_likes(count)';
const PAGE = 10;

const toComment = (row: any, liked?: Set<string>): PostComment => ({
  id: row.id,
  post_id: row.post_id,
  user_id: row.user_id,
  parent_id: row.parent_id,
  content: row.content,
  created_at: row.created_at,
  edited_at: row.edited_at,
  likeCount: row.comment_likes?.[0]?.count ?? 0,
  likedByMe: liked?.has(row.id) ?? false,
  profile: {
    id: row.profile?.id ?? row.user_id,
    name: row.profile?.name || 'User',
    username: row.profile?.username || 'user',
    avatar_url: row.profile?.avatar_url ?? null
  },
  replies: []
});

/** One page of comments, newest first, each with its replies. The first page starts with the thread of `focusId`, when that is given. */
export async function getCommentPage(postId: string, userId: string | null | undefined, after: CommentPage['next'] = null, focusId?: string | null): Promise<CommentPage> {
  let query = supabase
    .from('post_comments')
    .select(COLUMNS)
    .eq('post_id', postId)
    .is('parent_id', null)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(PAGE + 1);
  if (after) query = query.or(`created_at.lt."${after.created_at}",and(created_at.eq."${after.created_at}",id.lt.${after.id})`);
  const top = await query;
  if (top.error) throw top.error;

  const rows = top.data.slice(0, PAGE);
  const last = rows[rows.length - 1];
  if (focusId && !after) {
    const focus = await supabase.from('post_comments').select('id, parent_id').eq('post_id', postId).eq('id', focusId).maybeSingle();
    if (focus.error) throw focus.error;
    const threadId = focus.data && (focus.data.parent_id ?? focus.data.id);
    const at = rows.findIndex((r) => r.id === threadId);
    if (at >= 0) rows.unshift(...rows.splice(at, 1));
    else if (threadId) {
      const thread = await supabase.from('post_comments').select(COLUMNS).eq('id', threadId).single();
      if (thread.error) throw thread.error;
      rows.unshift(thread.data);
    }
  }
  if (!rows.length) return { comments: [], next: null };

  const replies = await supabase.from('post_comments').select(COLUMNS).in('parent_id', rows.map((r) => r.id)).order('created_at');
  if (replies.error) throw replies.error;

  const ids = [...rows, ...replies.data].map((r) => r.id);
  const likes = userId ? await supabase.from('comment_likes').select('comment_id').eq('user_id', userId).in('comment_id', ids) : null;
  if (likes?.error) throw likes.error;
  const liked = new Set(likes?.data.map((l) => l.comment_id));

  const comments = rows.map((r) => toComment(r, liked));
  for (const r of replies.data) comments.find((c) => c.id === r.parent_id)?.replies.push(toComment(r, liked));
  return { comments, next: top.data.length > PAGE ? { created_at: last.created_at, id: last.id } : null };
}

export async function addComment(input: {
  /** Kept when the same comment is sent again, so it is never stored twice (see saveOnce). */
  id: string;
  postId: string;
  userId: string;
  content: string;
  postAuthorId: string;
  parentId?: string | null;
  /** Who wrote the comment being answered. */
  replyToUserId?: string | null;
}): Promise<PostComment> {
  const { id, postId, userId, content, postAuthorId, parentId = null, replyToUserId = null } = input;
  const { data, error } = await saveOnce<any>(
    id,
    () => supabase.from('post_comments').insert({ id, post_id: postId, user_id: userId, content: content.trim(), parent_id: parentId }).select(COLUMNS).single(),
    () => supabase.from('post_comments').select(COLUMNS).eq('id', id).eq('user_id', userId).maybeSingle().retry(false)
  );
  if (error) throw error;

  const tell = (recipientId: string, type: string) =>
    void createNotification({ recipientId, actorId: userId, type, title: type === 'comment_reply' ? 'New Reply' : 'New Comment', message: 'commented', entityType: 'post', entityId: postId });
  if (parentId && replyToUserId && replyToUserId !== userId) tell(replyToUserId, 'comment_reply');
  // One event, one notification: the author of the post is not told twice about a reply to them.
  if (postAuthorId !== userId && !(parentId && postAuthorId === replyToUserId)) tell(postAuthorId, 'post_comment');
  return toComment(data);
}

export async function updateComment(commentId: string, content: string): Promise<{ content: string; edited_at: string | null }> {
  const { data, error } = await supabase.from('post_comments').update({ content: content.trim() }).eq('id', commentId).select('content, edited_at').single();
  if (error) throw error;
  return data;
}

/** The database lets the writer and the owner of the post do this. Replies go with their comment. */
export async function deleteComment(commentId: string): Promise<void> {
  const { data, error } = await supabase.from('post_comments').delete().eq('id', commentId).select('id');
  if (error) throw error;
  if (!data.length) throw new Error('This comment could not be deleted.');
}

export async function setCommentLiked(commentId: string, userId: string, liked: boolean): Promise<void> {
  const { error } = liked
    ? await supabase.from('comment_likes').insert({ comment_id: commentId, user_id: userId })
    : await supabase.from('comment_likes').delete().eq('comment_id', commentId).eq('user_id', userId);
  if (error && error.code !== '23505') throw error; // 23505: already liked, e.g. in another tab
}
