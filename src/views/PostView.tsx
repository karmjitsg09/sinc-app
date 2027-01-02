import React, { useEffect, useState } from 'react';
import { ArrowLeft, FileX2, WifiOff } from 'lucide-react';
import PostCard, { PostCardsLoading } from '../components/post/PostCard';
import { getPostById, FormattedPost } from '../lib/postService';

export interface PostViewProps {
  postId?: string | null;
  /** The post as the list showed it, so the page opens without waiting. */
  initialPost?: FormattedPost | null;
  /** A comment to show first, because a notification led to it. */
  focusCommentId?: string | null;
  onBack?: () => void;
  onNavigateToProfile?: (user: any) => void;
  onSelectTopic?: (topicId: string) => void;
}

/** One post with its comments. */
export default function PostView({ postId, initialPost = null, focusCommentId, onBack, onNavigateToProfile, onSelectTopic }: PostViewProps) {
  const [post, setPost] = useState<FormattedPost | null>(initialPost);
  const [status, setStatus] = useState<'loading' | 'ready' | 'gone' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let isMounted = true;
    setStatus('loading');
    (postId ? getPostById(postId) : Promise.resolve(null)).then(
      (found) => {
        if (!isMounted) return;
        setPost(found);
        setStatus(found ? 'ready' : 'gone');
      },
      (err) => {
        console.error('[PostView] Error loading post:', err);
        if (isMounted) setStatus('failed');
      }
    );
    return () => {
      isMounted = false;
    };
  }, [postId, attempt]);

  const shown = post?.id === postId ? post : null;
  return (
    <div className="post-page">
      <div className="post-page-bar">
        <button type="button" className="sinc-btn sinc-btn-ghost" onClick={onBack}><ArrowLeft size={18} aria-hidden="true" />Back</button>
        <h1 className="sinc-visually-hidden">Post</h1>
      </div>
      {shown ? (
        <PostCard key={shown.id} post={shown} detail focusCommentId={focusCommentId} onNavigateToProfile={onNavigateToProfile} onSelectTopic={onSelectTopic} onChanged={setPost} onDelete={onBack} onGone={onBack} />
      ) : status === 'loading' ? (
        <PostCardsLoading count={1} />
      ) : status === 'failed' ? (
        <div className="sinc-empty-state feed-state" role="alert">
          <WifiOff size={28} aria-hidden="true" />
          <h2 className="sinc-empty-state-title">This post could not be loaded</h2>
          <p className="sinc-empty-state-body">Check your connection and try again.</p>
          <button type="button" className="sinc-btn sinc-btn-primary" onClick={() => setAttempt(attempt + 1)}>Try again</button>
        </div>
      ) : (
        <div className="sinc-empty-state feed-state">
          <FileX2 size={28} aria-hidden="true" />
          <h2 className="sinc-empty-state-title">This post is not available</h2>
          <p className="sinc-empty-state-body">It may have been deleted, or only the author's followers can see it.</p>
          <button type="button" className="sinc-btn sinc-btn-primary" onClick={onBack}>Go back</button>
        </div>
      )}
    </div>
  );
}
