'use client';

import React from 'react';
import { Bookmark, Heart, MessageCircle, Send } from 'lucide-react';
import { compactNumber } from '@sinc/shared';
import type { PostInteractionSummary } from '../../lib/postInteractionService';

interface Props {
  counts: PostInteractionSummary;
  /** Undefined when the comments are on the page itself. */
  commentsOpen?: boolean;
  canShare: boolean;
  /** The author hid the number of likes and still sees it here. */
  likesPrivate?: boolean;
  onLike: () => void;
  onShowLikers: () => void;
  onComments: () => void;
  onShare: () => void;
  onSave: () => void;
}

/** Like, comment, share and save. A number replaces the word once there is something to count. */
export default function PostActions({ counts, commentsOpen, canShare, likesPrivate, onLike, onShowLikers, onComments, onShare, onSave }: Props) {
  const { likeCount, commentCount, shareCount, likedByMe, savedByMe } = counts;
  const people = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
  return (
    <div className="post-actions">
      <span className="post-action-pair">
        <button type="button" className={`post-action-btn post-like${likedByMe ? ' is-on' : ''}`} onClick={onLike} title={likedByMe ? 'Unlike' : 'Like'} aria-label={likedByMe ? 'Unlike' : 'Like'}>
          <Heart size={20} aria-hidden="true" />
          {likeCount === 0 && <span className="post-action-word">Like</span>}
        </button>
        {likeCount > 0 && (
          <button type="button" className={`post-action-btn post-like-count${likedByMe ? ' is-on' : ''}`} onClick={onShowLikers} aria-label={`${people(likeCount, 'like')}, show who${likesPrivate ? '. Only you see this number' : ''}`} title={likesPrivate ? 'Only you see this number' : undefined}>
            {compactNumber(likeCount)}
          </button>
        )}
      </span>
      <button type="button" className={`post-action-btn${commentsOpen ? ' is-open' : ''}`} onClick={onComments} aria-haspopup={commentsOpen === undefined ? undefined : 'dialog'} aria-expanded={commentsOpen} aria-label={commentCount ? people(commentCount, 'comment') : 'Comment'}>
        <MessageCircle size={20} aria-hidden="true" />
        {commentCount > 0 ? <span>{compactNumber(commentCount)}</span> : <span className="post-action-word">Comment</span>}
      </button>
      {canShare && (
        <button type="button" className="post-action-btn" onClick={onShare} aria-label={shareCount ? `Share, shared ${shareCount === 1 ? 'once' : `${shareCount} times`}` : 'Share'}>
          <Send size={20} aria-hidden="true" />
          {shareCount > 0 ? <span>{compactNumber(shareCount)}</span> : <span className="post-action-word">Share</span>}
        </button>
      )}
      <button type="button" className="post-action-btn post-save" onClick={onSave} aria-pressed={savedByMe} aria-label="Save" title={savedByMe ? 'Remove from saved' : 'Save'}>
        <Bookmark size={20} aria-hidden="true" />
      </button>
    </div>
  );
}
