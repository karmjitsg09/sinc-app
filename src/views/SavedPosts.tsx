import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Bookmark, WifiOff } from 'lucide-react';
import PostCard, { PostCardsLoading } from '../components/post/PostCard';
import { useAuth } from '../context/AuthContext';
import { getSavedPosts } from '../lib/savedPostsService';
import { usePostSummaries } from '../lib/usePostSummaries';

export interface SavedPostsProps {
  onBack?: () => void;
  onExplorePosts?: () => void;
  onNavigateToPostView?: (postId: string, options?: any) => void;
  onNavigateToProfile?: (profile: any) => void;
  onSelectTopic?: (topicId: string) => void;
}

export default function SavedPosts({ onBack, onExplorePosts, onNavigateToPostView, onNavigateToProfile, onSelectTopic }: SavedPostsProps) {
  const { user: currentUser } = useAuth();
  const [posts, setPosts] = useState<any[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');

  const fetchPosts = useCallback(async () => {
    setStatus('loading');
    try {
      setPosts(await getSavedPosts(currentUser?.id));
      setStatus('ready');
    } catch (err) {
      console.error('[SavedPosts] Failed to load saved posts:', err);
      setStatus('failed');
    }
  }, [currentUser?.id]);

  useEffect(() => {
    void fetchPosts();
  }, [fetchPosts]);

  const summaries = usePostSummaries(posts, currentUser?.id);

  // An unsaved post leaves the list at once, and comes back to its place if that could not be saved.
  const handleSaveToggle = (isSaved: boolean, post: any) => {
    setPosts((prev) =>
      isSaved
        ? [...prev.filter((p) => p.id !== post.id), post].sort((a, b) => String(b.saved_at).localeCompare(String(a.saved_at)))
        : prev.filter((p) => p.id !== post.id)
    );
  };

  return (
    <div className="post-page">
      <div className="post-page-bar">
        <button type="button" className="sinc-btn sinc-btn-ghost" onClick={onBack}><ArrowLeft size={18} aria-hidden="true" />Back</button>
        <h1 className="post-page-title">Saved posts</h1>
      </div>
      {status === 'loading' ? (
        <PostCardsLoading />
      ) : status === 'failed' ? (
        <div className="sinc-empty-state feed-state" role="alert">
          <WifiOff size={28} aria-hidden="true" />
          <h2 className="sinc-empty-state-title">Your saved posts could not be loaded</h2>
          <p className="sinc-empty-state-body">Check your connection and try again.</p>
          <button type="button" className="sinc-btn sinc-btn-primary" onClick={() => void fetchPosts()}>Try again</button>
        </div>
      ) : posts.length === 0 ? (
        <div className="sinc-empty-state feed-state">
          <Bookmark size={28} aria-hidden="true" />
          <h2 className="sinc-empty-state-title">Nothing saved yet</h2>
          <p className="sinc-empty-state-body">Press the bookmark under a post to keep it here. Only you can see this list.</p>
          <button type="button" className="sinc-btn sinc-btn-primary" onClick={onExplorePosts}>Explore posts</button>
        </div>
      ) : (
        <div className="feed-posts-stream">
          {posts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              summary={summaries[post.id]}
              onOpen={onNavigateToPostView && ((p) => onNavigateToPostView(p.id, { activeTab: 'profile', profileSubView: 'saved-posts', initialPost: p }))}
              onNavigateToProfile={onNavigateToProfile}
              onSelectTopic={onSelectTopic}
              onSaveToggle={(saved) => handleSaveToggle(saved, post)}
              onChanged={(saved) => setPosts((prev) => prev.map((p) => (p.id === saved.id ? { ...saved, saved_at: p.saved_at } : p)))}
              onGone={(gone) => setPosts((prev) => prev.filter((p) => !gone(p)))}
            />
          ))}
        </div>
      )}
    </div>
  );
}
