'use client';

import React, { useEffect, useRef, useState } from 'react';
import { type InfiniteData, useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { CornerDownRight, Flag, Heart, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { compactNumber, relativeTime } from '@sinc/shared';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { addComment, type CommentPage, deleteComment, getCommentPage, type PostComment, setCommentLiked, updateComment } from '../../lib/postCommentService';
import ActionMenu, { anchorBelow, type MenuAction, type MenuAnchor } from '../../messaging/components/ActionMenu';
import ChatAvatar from '../../messaging/components/ChatAvatar';
import VerifiedBadge from '../common/VerifiedBadge';
import Dialog from '../moderation/Dialog';
import ReportDialog from '../moderation/ReportDialog';
import CommentInput from './CommentInput';
import { withLinks } from './PostText';
import { deleteLater, useDeleted } from '../../lib/deleteLater';

export interface CommentsProps {
  id: string;
  postId: string;
  postAuthorId: string;
  /** Put the cursor in the box when the comments were opened by a click. */
  autoFocus: boolean;
  onCount: (by: number) => void;
  /** After a comment is gone: counts that were read while it was being deleted may still include it. */
  onDeleted: () => void;
  onNavigateToProfile?: (user: { id: string; name: string }) => void;
  /** Why this member cannot write here, or null when they can. */
  closed: string | null;
  /** Fills a window: the list scrolls and the box stays below it. */
  panel?: boolean;
  /** A comment to show first and mark. */
  focusId?: string | null;
}

type Data = InfiniteData<CommentPage, CommentPage['next']>;

/** Everything the rows of one post need, so it is passed down once. */
interface Thread {
  me?: string;
  postAuthorId: string;
  closed: boolean;
  focusId?: string | null;
  replyingTo: string | null;
  startReply: (commentId: string | null) => void;
  send: (content: string, answering: PostComment | null) => Promise<boolean>;
  edit: (comment: PostComment, content: string) => Promise<boolean>;
  like: (comment: PostComment) => void;
  askDelete: (comment: PostComment) => void;
  report: (comment: PostComment) => void;
  openProfile?: (user: { id: string; name: string }) => void;
}

const everywhere = (data: Data | undefined, change: (list: PostComment[]) => PostComment[]): Data | undefined =>
  data && { ...data, pages: data.pages.map((p) => ({ ...p, comments: change(p.comments) })) };

const patch = (id: string, by: (c: PostComment) => PostComment) => (list: PostComment[]): PostComment[] =>
  list.map((c) => (c.id === id ? by(c) : c.replies.some((r) => r.id === id) ? { ...c, replies: c.replies.map((r) => (r.id === id ? by(r) : r)) } : c));

const without = (...ids: string[]) => (list: PostComment[]): PostComment[] =>
  list.filter((c) => !ids.includes(c.id)).map((c) => (c.replies.some((r) => ids.includes(r.id)) ? { ...c, replies: c.replies.filter((r) => !ids.includes(r.id)) } : c));

const insert = (data: Data | undefined, comment: PostComment): Data | undefined => {
  if (!data) return data;
  if (comment.parent_id) return everywhere(data, patch(comment.parent_id, (c) => ({ ...c, replies: [...c.replies, comment] })));
  const [first, ...rest] = data.pages;
  return { ...data, pages: [{ ...first, comments: [comment, ...first.comments] }, ...rest] };
};

/** The comments of a post: newest first, replies under the comment they answer. */
export default function Comments({ id, postId, postAuthorId, autoFocus, onCount, onDeleted, onNavigateToProfile, closed, panel, focusId }: CommentsProps) {
  const { user } = useAuth();
  const toast = useToast();
  const client = useQueryClient();
  const key = ['post-comments', postId, user?.id ?? null, focusId ?? null];
  const scroller = useRef<HTMLDivElement>(null);
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<PostComment | null>(null);
  const [toReport, setToReport] = useState<PostComment | null>(null);
  const { data, isPending, isError, refetch, hasNextPage, fetchNextPage, isFetchingNextPage, isFetchNextPageError } = useInfiniteQuery({
    queryKey: key,
    queryFn: ({ pageParam }) => getCommentPage(postId, user?.id, pageParam, focusId),
    initialPageParam: null as CommentPage['next'],
    getNextPageParam: (last) => last.next,
    staleTime: 15_000,
  });
  const change = (by: (now: Data | undefined) => Data | undefined) => client.setQueryData<Data>(key, by);

  /** Ids of comments that could not be sent, for when the same words are sent again. */
  const unsent = React.useRef(new Map<string, string>());
  const send: Thread['send'] = async (content, answering) => {
    if (!user?.id) {
      toast.warning('Please sign in to comment.');
      return false;
    }
    const parentId = answering ? answering.parent_id ?? answering.id : null;
    const draft = `${answering?.id ?? ''} ${content.trim()}`;
    const id = unsent.current.get(draft) ?? crypto.randomUUID();
    const shown: PostComment = {
      id: `sending-${crypto.randomUUID()}`,
      post_id: postId,
      user_id: user.id,
      parent_id: parentId,
      content,
      created_at: new Date().toISOString(),
      edited_at: null,
      likeCount: 0,
      likedByMe: false,
      profile: { id: user.id, name: user.name || 'You', username: user.username || '', avatar_url: user.avatar_url || user.avatarUrl || null },
      replies: [],
      sending: true,
    };
    change((now) => insert(now, shown));
    onCount(1);
    if (!parentId) scroller.current?.scrollTo({ top: 0 });
    try {
      const saved = await addComment({ id, postId, userId: user.id, content, postAuthorId, parentId, replyToUserId: answering?.user_id });
      unsent.current.delete(draft);
      // The list may have been read again meanwhile, with or without the new comment.
      change((now) => insert(everywhere(now, without(shown.id, saved.id)), saved));
      setReplyingTo((now) => (answering && now === answering.id ? null : now));
      return true;
    } catch (err: any) {
      console.error('[Comments] Send error:', err);
      unsent.current.set(draft, id);
      change((now) => everywhere(now, without(shown.id)));
      onCount(-1);
      // 42501: the author closed the comments since they were opened here.
      toast.error(err?.code === '42501' ? 'You cannot comment on this post any more.' : 'Unable to post comment. Please try again.');
      return false;
    }
  };

  const edit: Thread['edit'] = async (comment, content) => {
    change((now) => everywhere(now, patch(comment.id, (c) => ({ ...c, content }))));
    try {
      const saved = await updateComment(comment.id, content);
      change((now) => everywhere(now, patch(comment.id, (c) => ({ ...c, ...saved }))));
      return true;
    } catch (err) {
      console.error('[Comments] Edit error:', err);
      change((now) => everywhere(now, patch(comment.id, (c) => ({ ...c, content: comment.content }))));
      toast.error('Unable to save your changes. Please try again.');
      return false;
    }
  };

  const liking = React.useRef(new Set<string>());
  const like: Thread['like'] = async (comment) => {
    if (!user?.id) return void toast.warning('Please sign in to like comments.');
    if (liking.current.has(comment.id)) return;
    liking.current.add(comment.id);
    const liked = !comment.likedByMe;
    const show = (value: boolean) =>
      change((now) => everywhere(now, patch(comment.id, (c) => ({ ...c, likedByMe: value, likeCount: Math.max(0, c.likeCount + (value ? 1 : -1)) }))));
    show(liked);
    try {
      await setCommentLiked(comment.id, user.id, liked);
    } catch (err) {
      console.error('[Comments] Like error:', err);
      show(!liked);
      toast.error('Unable to update like. Please try again.');
    } finally {
      liking.current.delete(comment.id);
    }
  };

  const remove = (comment: PostComment) => {
    setToDelete(null);
    const count = 1 + comment.replies.length;
    onCount(-count);
    deleteLater({
      id: comment.id,
      message: 'Comment deleted',
      run: () => deleteComment(comment.id),
      requests: [[`/rest/v1/post_comments?id=eq.${comment.id}`]],
      onUndo: () => onCount(count),
      onDone: onDeleted,
      failed: 'The comment could not be deleted, so it is back. Please try again.',
    });
  };

  const thread: Thread = {
    me: user?.id,
    postAuthorId,
    closed: !!closed,
    focusId,
    replyingTo,
    startReply: setReplyingTo,
    send,
    edit,
    like,
    // Your own comment that nobody answered goes at once. Words of others are asked about first.
    askDelete: (comment) => (comment.user_id === user?.id && !comment.replies.length ? remove(comment) : setToDelete(comment)),
    report: setToReport,
    openProfile: onNavigateToProfile,
  };
  // The comment a link led to comes first, and again at its own place once that page is loaded.
  const comments = without(...useDeleted())([...new Map(data?.pages.flatMap((p) => p.comments).map((c) => [c.id, c])).values()]);
  const box = closed ? (
    <p className="comments-note comments-closed">{closed}</p>
  ) : user?.id && (
    <div className="comment-new">
      <ChatAvatar name={user.name || ''} url={user.avatar_url || user.avatarUrl} size={36} />
      <CommentInput label="Write a comment" autoFocus={autoFocus} onSubmit={(text) => send(text, null)} />
    </div>
  );

  return (
    <section id={id} className={`comments${panel ? ' is-panel' : ''}`} aria-label="Comments">
      {!panel && box}
      <div ref={scroller} className="comments-scroll">
        {isPending ? (
          <div className="comments-loading" role="status" aria-label="Loading comments">
            {[72, 48].map((w) => (
              <div key={w} className="comment-skeleton"><span className="sinc-skeleton" /><span><span className="sinc-skeleton" style={{ width: '30%' }} /><span className="sinc-skeleton" style={{ width: `${w}%` }} /></span></div>
            ))}
          </div>
        ) : isError && !comments.length ? (
          <p className="comments-note" role="alert">The comments could not be loaded. <button type="button" className="comment-act" onClick={() => void refetch()}>Try again</button></p>
        ) : comments.length === 0 ? (
          <p className="comments-note">No comments yet.{closed ? '' : ' Start the conversation.'}</p>
        ) : (
          <ul className="comment-list">
            {comments.map((c) => <CommentRow key={c.id} comment={c} thread={thread} />)}
          </ul>
        )}
        {hasNextPage && (
          <button type="button" className="comments-more" onClick={() => void fetchNextPage()} disabled={isFetchingNextPage}>
            {isFetchingNextPage ? 'Loading…' : isFetchNextPageError ? 'Could not load more. Try again' : 'Load more comments'}
          </button>
        )}
      </div>
      {panel && box}

      <Dialog
        open={!!toDelete}
        onClose={() => setToDelete(null)}
        tone="danger"
        title="Delete this comment?"
        description={toDelete?.replies.length ? `It is removed for everyone, together with its ${toDelete.replies.length === 1 ? 'reply' : `${toDelete.replies.length} replies`}. You can undo this for a few seconds.` : 'It is removed for everyone. You can undo this for a few seconds.'}
        footer={
          <>
            <button type="button" className="sinc-btn sinc-btn-secondary" onClick={() => setToDelete(null)}>Cancel</button>
            <button type="button" className="sinc-btn sinc-btn-danger" onClick={() => toDelete && remove(toDelete)}>Delete comment</button>
          </>
        }
      >
        {null}
      </Dialog>
      {toReport && <ReportDialog open targetType="comment" targetId={toReport.id} authorName={toReport.profile.name} onClose={() => setToReport(null)} />}
    </section>
  );
}

function CommentRow({ comment, thread }: { comment: PostComment; thread: Thread }) {
  const { me, postAuthorId } = thread;
  const [menuAt, setMenuAt] = useState<MenuAnchor | null>(null);
  // The words in the edit box, or null when it is closed.
  const [editing, setEditing] = useState<string | null>(null);
  const [repliesOpen, setRepliesOpen] = useState(comment.replies.some((r) => r.id === thread.focusId));
  const row = useRef<HTMLLIElement>(null);
  const focused = comment.id === thread.focusId;
  useEffect(() => {
    if (focused) row.current?.scrollIntoView({ block: 'center' });
  }, [focused]);
  const { profile, replies } = comment;
  const mine = me === comment.user_id;
  const replying = thread.replyingTo === comment.id;
  const openProfile = () => thread.openProfile?.({ id: comment.user_id, name: profile.name });

  const actions: MenuAction[] = [
    ...(mine ? [{ label: 'Edit', icon: Pencil, onSelect: () => setEditing(comment.content) }] : []),
    ...(mine || me === postAuthorId ? [{ label: 'Delete', icon: Trash2, danger: true, onSelect: () => thread.askDelete(comment) }] : []),
    ...(!mine ? [{ label: 'Report', icon: Flag, onSelect: () => thread.report(comment) }] : []),
  ];
  // Your own reply shows at once, also while the other replies are still folded away.
  const shownReplies = repliesOpen ? replies : replies.filter((r) => r.sending);

  return (
    <li ref={row} className={`comment${comment.sending ? ' is-sending' : ''}${focused ? ' is-focused' : ''}`}>
      <button type="button" className="comment-avatar" onClick={openProfile} aria-label={`Open the profile of ${profile.name}`}>
        <ChatAvatar name={profile.name} url={profile.avatar_url} size={comment.parent_id ? 28 : 36} />
      </button>
      <div className="comment-main">
        {editing !== null ? (
          <CommentInput
            label="Edit your comment"
            initial={editing}
            unchanged={comment.content}
            autoFocus
            submitLabel="Save"
            onCancel={() => setEditing(null)}
            onSubmit={async (text) => {
              setEditing(null);
              const ok = await thread.edit(comment, text);
              if (!ok) setEditing(text);
              return ok;
            }}
          />
        ) : (
          <>
            <div className="comment-head">
              <button type="button" className="comment-name" onClick={openProfile}>{profile.name}</button>
              <VerifiedBadge userId={comment.user_id} size={14} />
              {comment.user_id === postAuthorId && <span className="comment-author-mark">Author</span>}
              <time dateTime={comment.created_at} title={new Date(comment.created_at).toLocaleString()}>{comment.sending ? 'Sending…' : relativeTime(comment.created_at)}</time>
              {comment.edited_at && <span className="comment-edited">Edited</span>}
            </div>
            <p className="comment-text">{withLinks(comment.content)}</p>
          </>
        )}
        {!comment.sending && editing === null && me && (
          <div className="comment-acts">
            <button type="button" className={`comment-act comment-like${comment.likedByMe ? ' is-on' : ''}`} onClick={() => thread.like(comment)} aria-pressed={comment.likedByMe} aria-label={`Like the comment by ${profile.name}${comment.likeCount ? `, ${comment.likeCount} so far` : ''}`}>
              <Heart size={15} aria-hidden="true" />{comment.likeCount > 0 && compactNumber(comment.likeCount)}
            </button>
            {!thread.closed && <button type="button" className="comment-act" onClick={() => thread.startReply(replying ? null : comment.id)} aria-expanded={replying}>Reply</button>}
            <button type="button" className="comment-act" onClick={(e) => setMenuAt(anchorBelow(e.currentTarget))} aria-label={`More for the comment by ${profile.name}`} aria-haspopup="menu"><MoreHorizontal size={16} /></button>
          </div>
        )}
        {menuAt && <ActionMenu anchor={menuAt} label="Comment options" actions={actions} onClose={() => setMenuAt(null)} />}
        {replying && (
          <CommentInput
            label={`Reply to ${profile.name}`}
            // Threads are one level deep, so an answer to a reply says whom it is for.
            initial={comment.parent_id && !mine ? `@${profile.username} ` : ''}
            autoFocus
            onCancel={() => thread.startReply(null)}
            onSubmit={(text) => { setRepliesOpen(true); return thread.send(text, comment); }}
          />
        )}
        {replies.some((r) => !r.sending) && (
          <button type="button" className="comment-act comment-replies-toggle" onClick={() => setRepliesOpen(!repliesOpen)} aria-expanded={repliesOpen}>
            <CornerDownRight size={15} aria-hidden="true" />
            {repliesOpen ? 'Hide replies' : `View ${replies.length === 1 ? '1 reply' : `${replies.length} replies`}`}
          </button>
        )}
        {shownReplies.length > 0 && (
          <ul className="comment-list is-replies">
            {shownReplies.map((r) => <CommentRow key={r.id} comment={r} thread={thread} />)}
          </ul>
        )}
      </div>
    </li>
  );
}
