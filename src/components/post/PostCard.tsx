'use client';

import React, { useId, useState } from 'react';
import { BarChart3, Bookmark, Flag, Globe, Link as LinkIcon, MoreHorizontal, Pencil, Send, Trash2, Users } from 'lucide-react';
import { categoryForDomainValue, relativeTime } from '@sinc/shared';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { blockUser } from '../../lib/blockService';
import type { PostInteractionSummary } from '../../lib/postInteractionService';
import { copyPostLink } from '../../lib/postLink';
import { deletePost, type FormattedPost } from '../../lib/postService';
import { parseProfileItemRef } from '../../lib/profileItemPostService';
import { usePostInteractions } from '../../lib/usePostInteractions';
import ActionMenu, { anchorBelow, type MenuAction, type MenuAnchor } from '../../messaging/components/ActionMenu';
import ChatAvatar from '../../messaging/components/ChatAvatar';
import VerifiedBadge from '../common/VerifiedBadge';
import Dialog from '../moderation/Dialog';
import ReportDialog from '../moderation/ReportDialog';
import PostExtras from '../PostExtras';
import PostInsightsModal from '../PostInsightsModal';
import PostLikersModal from '../PostLikersModal';
import PostMedia from '../PostMedia';
import ShareSheet from '../share/ShareSheet';
import ProfileItemPostEmbed from '../profile/ProfileItemPostEmbed';
import Comments from './Comments';
import EditPostDialog from './EditPostDialog';
import PostActions from './PostActions';
import PostText from './PostText';

export interface PostCardProps {
  post: FormattedPost;
  /** Counts read for the whole list. Undefined until they arrive. */
  summary?: PostInteractionSummary | null;
  /** The page of this one post: full text and open comments. */
  detail?: boolean;
  highlighted?: boolean;
  onOpen?: (post: FormattedPost) => void;
  onNavigateToProfile?: (user: any) => void;
  onSelectTopic?: (topicId: string) => void;
  onChanged?: (post: FormattedPost) => void;
  /** Called with a test for the posts that are gone: this one after deleting it, all by its author after blocking them. */
  onGone?: (gone: (post: { id: string; user_id: string }) => boolean) => void;
  onSaveToggle?: (saved: boolean) => void;
}

/** A post, the same everywhere it appears: feed, post page, saved posts and profiles. */
export default function PostCard({ post, summary, detail = false, highlighted, onOpen, onNavigateToProfile, onSelectTopic, onChanged, onGone, onSaveToggle }: PostCardProps) {
  const { user } = useAuth();
  const toast = useToast();
  const { counts, toggleLike, toggleSave, changeComments, addShare } = usePostInteractions(post, { summary, inList: !detail, onSaveToggle });
  const [commentsOpen, setCommentsOpen] = useState(detail);
  const [menuAt, setMenuAt] = useState<MenuAnchor | null>(null);
  const [dialog, setDialog] = useState<'share' | 'likers' | 'insights' | 'edit' | 'delete' | 'report' | null>(null);
  const [deleting, setDeleting] = useState(false);
  const ids = useId();
  const close = () => setDialog(null);

  const mine = !!user?.id && post.user_id === user.id;
  const topic = categoryForDomainValue(post.domain);
  const { caption, itemRef } = parseProfileItemRef(post.content);
  const openProfile = onNavigateToProfile && (() => onNavigateToProfile({ id: post.user_id, name: post.author, username: post.username, avatar_url: post.avatar_url }));

  const share = () => (user?.id ? setDialog('share') : toast.warning('Please sign in to share posts.'));
  const actions: MenuAction[] = [
    { label: 'Share', icon: Send, onSelect: share },
    { label: 'Copy link', icon: LinkIcon, onSelect: () => void copyPostLink(post.id) },
    { label: counts.savedByMe ? 'Remove from saved' : 'Save', icon: Bookmark, onSelect: () => void toggleSave() },
    ...(mine
      ? [
          { label: 'View insights', icon: BarChart3, onSelect: () => setDialog('insights') },
          { label: 'Edit post', icon: Pencil, onSelect: () => setDialog('edit') },
          { label: 'Delete post', icon: Trash2, danger: true, onSelect: () => setDialog('delete') },
        ]
      : user?.id
        ? [{ label: 'Report post', icon: Flag, danger: true, onSelect: () => setDialog('report') }]
        : []),
  ];

  const remove = async () => {
    setDeleting(true);
    try {
      await deletePost(post.id, user?.id);
      toast.success('Post deleted');
      onGone?.((p) => p.id === post.id);
    } catch (err) {
      console.error('[PostCard] Delete error:', err);
      toast.error('Unable to delete post. Please try again.');
    } finally {
      setDeleting(false);
      close();
    }
  };

  const block = async () => {
    if (!user?.id) return;
    const result = await blockUser(user.id, post.user_id);
    if (!result.success) return void toast.error(result.error || 'Could not block this member');
    toast.success(`${post.author} is blocked`);
    onGone?.((p) => p.user_id === post.user_id);
  };

  const openFromBody = (e: React.MouseEvent) => {
    if (!onOpen || (e.target as HTMLElement).closest('a, button, pre, input, video, .post-media') || window.getSelection()?.toString()) return;
    onOpen(post);
  };

  const Audience = post.is_private ? Users : Globe;
  const time = <time dateTime={post.created_at} title={new Date(post.created_at).toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'short' })}>{relativeTime(post.created_at)}</time>;

  return (
    <article className={`feed-post-card${highlighted ? ' highlighted-post' : ''}${detail ? ' is-detail' : ''}`} data-post-id={post.id} aria-labelledby={`${ids}-name`}>
      <header className="post-head">
        <button type="button" className="post-avatar" onClick={openProfile} disabled={!openProfile} aria-label={`Open the profile of ${post.author}`}>
          <ChatAvatar name={post.author} url={post.avatar_url} size={44} />
        </button>
        <div className="post-who">
          <div className="post-who-line">
            <button type="button" id={`${ids}-name`} className="post-name" onClick={openProfile} disabled={!openProfile}>{post.author}</button>
            <VerifiedBadge userId={post.user_id} />
            <span className="post-handle">@{post.username}</span>
          </div>
          <div className="post-meta">
            {post.role && post.role !== 'Member' && <span className="post-role">{post.role}</span>}
            {/* The time is the address of the post, so it can also be opened in a new tab. */}
            {onOpen ? (
              <a href={`/post/${post.id}`} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); onOpen(post); }}>{time}</a>
            ) : time}
            <span title={post.is_private ? 'Followers only' : 'Everyone can see this'}><Audience size={13} role="img" aria-label={post.is_private ? 'Followers only' : 'Everyone'} /></span>
            {post.edited_at && <span title={new Date(post.edited_at).toLocaleString()}>Edited</span>}
          </div>
        </div>
        {topic && (onSelectTopic ? <button type="button" className="post-topic" onClick={() => onSelectTopic(topic.id)} title={`Show posts in ${topic.name}`}>{topic.name}</button> : <span className="post-topic">{topic.name}</span>)}
        <button type="button" className="post-menu-btn" onClick={(e) => setMenuAt(anchorBelow(e.currentTarget))} aria-label="Post options" aria-haspopup="menu" aria-expanded={!!menuAt}><MoreHorizontal size={20} /></button>
      </header>

      {/* The same as the link on the time, for a mouse or a finger. */}
      <div className={`post-body${onOpen ? ' is-clickable' : ''}`} onClick={openFromBody}>
        {caption && <PostText text={caption} full={detail} />}
        {itemRef && <ProfileItemPostEmbed itemRef={itemRef} />}
        <PostMedia media={post.media} layout={post.layout} author={post.author} />
        <PostExtras post={post} />
      </div>

      <PostActions
        counts={counts}
        commentsOpen={commentsOpen}
        commentsId={`${ids}-comments`}
        onLike={() => void toggleLike()}
        onShowLikers={() => setDialog('likers')}
        onComments={() => (detail ? document.getElementById(`${ids}-comments`)?.querySelector('textarea')?.focus() : setCommentsOpen(!commentsOpen))}
        onShare={share}
        onSave={() => void toggleSave()}
      />
      {commentsOpen && (
        <Comments id={`${ids}-comments`} postId={post.id} postAuthorId={post.user_id} autoFocus={!detail} onCount={changeComments} onNavigateToProfile={onNavigateToProfile} />
      )}

      {menuAt && <ActionMenu anchor={menuAt} label="Post options" actions={actions} onClose={() => setMenuAt(null)} />}
      {dialog === 'share' && <ShareSheet item={{ kind: 'post', id: post.id }} onClose={close} onShared={addShare} />}
      {dialog === 'likers' && <PostLikersModal postId={post.id} onClose={close} onNavigateToProfile={onNavigateToProfile} />}
      {dialog === 'insights' && user?.id && <PostInsightsModal postId={post.id} ownerId={user.id} onClose={close} onNavigateToProfile={onNavigateToProfile} />}
      {dialog === 'edit' && <EditPostDialog post={post} onClose={close} onSaved={(saved) => onChanged?.(saved)} />}
      {dialog === 'report' && <ReportDialog open targetType="post" targetId={post.id} authorName={post.author} onClose={close} onBlockAuthor={() => void block()} />}
      <Dialog
        open={dialog === 'delete'}
        onClose={deleting ? undefined : close}
        tone="danger"
        title="Delete this post?"
        description="Its likes, comments and pictures are deleted too. You cannot undo this."
        footer={
          <>
            <button type="button" className="sinc-btn sinc-btn-secondary" onClick={close} disabled={deleting}>Cancel</button>
            <button type="button" className="sinc-btn sinc-btn-danger" onClick={() => void remove()} disabled={deleting}>{deleting ? 'Deleting…' : 'Delete post'}</button>
          </>
        }
      >
        {null}
      </Dialog>
    </article>
  );
}

/** Stands in for posts that are loading, in the shape of a post. */
export function PostCardsLoading({ count = 2 }: { count?: number }) {
  return (
    <div className="feed-posts-stream" role="status" aria-label="Loading posts">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="feed-post-card is-loading">
          <div className="comment-skeleton"><span className="sinc-skeleton" /><span><span className="sinc-skeleton" style={{ width: '34%' }} /><span className="sinc-skeleton" style={{ width: '20%' }} /></span></div>
          <span className="sinc-skeleton" style={{ width: '88%' }} />
          <span className="sinc-skeleton" style={{ width: '62%' }} />
          {i === 0 && <span className="sinc-skeleton post-media-skeleton" />}
        </div>
      ))}
    </div>
  );
}
