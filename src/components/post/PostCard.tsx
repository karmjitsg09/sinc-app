'use client';

import React, { useId, useState } from 'react';
import { MapPin, MoreHorizontal } from 'lucide-react';
import { categoryForDomainValue, relativeTime } from '@sinc/shared';
import { openAppLink } from '../../lib/appLinks';
import type { PostInteractionSummary } from '../../lib/postInteractionService';
import type { FormattedPost } from '../../lib/postService';
import { parseProfileItemRef } from '../../lib/profileItemPostService';
import { usePostInteractions } from '../../lib/usePostInteractions';
import ChatAvatar from '../../messaging/components/ChatAvatar';
import VerifiedBadge from '../common/VerifiedBadge';
import PostExtras from '../PostExtras';
import PostMedia from '../PostMedia';
import ProfileItemPostEmbed from '../profile/ProfileItemPostEmbed';
import Comments from './Comments';
import CommentsPanel from './CommentsPanel';
import PostActions from './PostActions';
import { AUDIENCES } from './PostSettings';
import PostText from './PostText';
import { usePostMenu } from './usePostMenu';
import { useDeleted } from '../../lib/deleteLater';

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
  /** Called at once when this post is being deleted, for a page that shows nothing else. */
  onDelete?: () => void;
  onSaveToggle?: (saved: boolean) => void;
  /** A comment to show first and mark, because a notification led to it. */
  focusCommentId?: string | null;
}

/** A post, the same everywhere it appears: feed, post page, saved posts and profiles. */
export default function PostCard({ post, summary, detail = false, highlighted, onOpen, onNavigateToProfile, onSelectTopic, onChanged, onGone, onDelete, onSaveToggle, focusCommentId }: PostCardProps) {
  const interactions = usePostInteractions(post, { summary, inList: !detail, onSaveToggle });
  const { counts, toggleLike, toggleSave, changeComments, readCounts } = interactions;
  const menu = usePostMenu(post, { interactions, onNavigateToProfile, onChanged, onGone, onDelete });
  const [commentsOpen, setCommentsOpen] = useState(false);
  const ids = useId();
  const deleted = useDeleted().has(post.id);

  const topic = categoryForDomainValue(post.domain);
  const { caption, itemRef } = parseProfileItemRef(post.content);
  const openProfile = onNavigateToProfile && (() => onNavigateToProfile({ id: post.user_id, name: post.author, username: post.username, avatar_url: post.avatar_url }));

  const openFromBody = (e: React.MouseEvent) => {
    if (!onOpen || (e.target as HTMLElement).closest('a, button, pre, input, .post-media') || window.getSelection()?.toString()) return;
    onOpen(post);
  };

  const { icon: Audience, label: audience, hint } = AUDIENCES[post.audience];
  const comments = { postId: post.id, postAuthorId: post.user_id, closed: menu.commentsClosed, onCount: changeComments, onDeleted: readCounts, onNavigateToProfile };
  // A video is the post: its words come below it, as a caption. Other posts start with their words.
  const reel = post.media.length === 1 && post.media[0].media_type === 'video';
  const words = caption && <PostText text={caption} full={detail} {...(reel && { lines: 2, lead: <button type="button" className="post-caption-name" onClick={openProfile} disabled={!openProfile}>{post.username}</button> })} />;
  const time = <time dateTime={post.created_at} title={new Date(post.created_at).toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'short' })}>{relativeTime(post.created_at)}</time>;

  if (deleted) return null;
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
            <span title={hint}><Audience size={13} role="img" aria-label={audience} /></span>
            {post.location && <span className="post-place" title={post.location}><MapPin size={12} aria-hidden="true" /><span>{post.location}</span></span>}
            {post.edited_at && <span title={new Date(post.edited_at).toLocaleString()}>Edited</span>}
          </div>
        </div>
        {topic && (onSelectTopic ? <button type="button" className="post-topic" onClick={() => onSelectTopic(topic.id)} title={`Show posts in ${topic.name}`}>{topic.name}</button> : <span className="post-topic">{topic.name}</span>)}
        <button type="button" className="post-menu-btn" onClick={menu.openMenu} aria-label="Post options" aria-haspopup="menu" aria-expanded={menu.menuOpen}><MoreHorizontal size={20} /></button>
      </header>

      {/* The same as the link on the time, for a mouse or a finger. */}
      <div className={`post-body${onOpen ? ' is-clickable' : ''}`} onClick={openFromBody}>
        {!reel && words}
        {itemRef && <ProfileItemPostEmbed itemRef={itemRef} />}
        <PostMedia media={post.media} layout={post.layout} author={post.author} cover={post.video_cover} onWatch={reel ? () => openAppLink({ reel: post }) : undefined} />
        <PostExtras post={post} />
      </div>

      <PostActions
        counts={counts}
        canShare={menu.canShare}
        commentsOpen={detail ? undefined : commentsOpen}
        likesPrivate={menu.mine && post.hide_like_count}
        onLike={() => void toggleLike()}
        onShowLikers={menu.showLikers}
        onComments={() => (detail ? document.getElementById(`${ids}-comments`)?.querySelector('textarea')?.focus() : setCommentsOpen(true))}
        onShare={menu.share}
        onSave={() => void toggleSave()}
      />
      {reel && words && <div className="post-caption">{words}</div>}
      {detail && <Comments {...comments} id={`${ids}-comments`} autoFocus={false} focusId={focusCommentId} />}
      {commentsOpen && <CommentsPanel {...comments} count={counts.commentCount} onClose={() => setCommentsOpen(false)} />}
      {menu.windows}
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
