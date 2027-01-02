import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { AlertCircle, ArrowUp, MessageSquarePlus, WifiOff, X } from 'lucide-react';
import { FEED_CATEGORIES, getCategoryMatchValues } from '../data/mockData';
import { getPostsByDomain, getPostById, getPostsById, subscribeToPosts, takeStartedFeed, FormattedPost } from '../lib/postService';
import { recallFeed, rememberFeed } from '../lib/feedMemory';
import { usePostSummaries } from '../lib/usePostSummaries';
import { useAuth } from '../context/AuthContext';
import PostCard, { PostCardsLoading } from '../components/post/PostCard';
import UpdatesStories, { UpdateGroup } from '../components/UpdatesStories';
import TrendingTopicsWidget from '../components/TrendingTopicsWidget';
import WhoToFollowWidget from '../components/WhoToFollowWidget';
import QuickPostComposer from '../components/QuickPostComposer';
import TopicFilter from '../components/topics/TopicFilter';
import { useMediaQuery } from '../lib/useMediaQuery';

const PAGE = 15;

const belongsIn = (post: FormattedPost, category: string) => {
  const values = getCategoryMatchValues(category);
  const domain = (post.domain || '').toLowerCase();
  return category === 'all' || (values.length > 0 ? values.includes(domain) : domain === category.toLowerCase());
};

export interface FeedProps {
  selectedFeedCategory?: string;
  onSelectFeedCategory?: (categoryId: string) => void;
  selectedUpdateCategory?: string;
  onSelectUpdateCategory?: (categoryId: string) => void;
  onOpenStoryViewer?: (group: UpdateGroup, allGroups: UpdateGroup[]) => void;
  targetPostId?: string | null;
  onClearTargetPostId?: () => void;
  onNavigateToProfile?: (user: { id?: string; name?: string; [key: string]: any }) => void;
  onOpenCreatePost?: (type: string) => void;
  onNavigateToPostView?: (postId: string, options?: { activeTab?: string; initialPost?: any }) => void;
}

/** Posts that are not in the list yet, added at its end. */
const append = (list: FormattedPost[], more: FormattedPost[]) => {
  const have = new Set(list.map((p) => p.id));
  return [...list, ...more.filter((p) => !have.has(p.id))];
};

/** Where an element is on the page. Unlike getBoundingClientRect() it leaves out scrolling and the slide with which a screen opens. */
const layoutTop = (el: Element | null): number => (el instanceof HTMLElement ? el.offsetTop + layoutTop(el.offsetParent) : 0);

export default function Feed({
  selectedFeedCategory = 'all',
  onSelectFeedCategory,
  selectedUpdateCategory = 'all',
  onSelectUpdateCategory,
  onOpenStoryViewer,
  targetPostId = null,
  onClearTargetPostId,
  onNavigateToProfile,
  onOpenCreatePost,
  onNavigateToPostView
}: FeedProps) {
  const { user: currentUser } = useAuth();
  // The feed as it was left a moment ago. Taken up once, when the screen opens.
  const [left] = useState(() => (targetPostId ? null : recallFeed(currentUser?.id, selectedFeedCategory)));
  const resumed = useRef(!!left);
  const [posts, setPosts] = useState<FormattedPost[]>(left?.posts ?? []);
  // Posts that arrived while reading. They wait for a click, so the page never jumps.
  const [waiting, setWaiting] = useState<FormattedPost[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>(left ? 'ready' : 'loading');
  const [attempt, setAttempt] = useState(0);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [moreFailed, setMoreFailed] = useState<boolean>(false);
  const [page, setPage] = useState<number>(left?.page ?? 0);
  const [hasMore, setHasMore] = useState<boolean>(left?.hasMore ?? true);
  const [highlightedPostId, setHighlightedPostId] = useState<string | null>(null);
  const [postNotFound, setPostNotFound] = useState<boolean>(false);
  const streamRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const [internalCategory, setInternalCategory] = useState<string>(selectedFeedCategory);

  useEffect(() => {
    setInternalCategory(selectedFeedCategory);
  }, [selectedFeedCategory]);

  // The right column is only on wide screens; elsewhere its lists are not asked for.
  const showWidgets = useMediaQuery('(min-width: 1025px)');

  const activeCategory = onSelectFeedCategory ? selectedFeedCategory : internalCategory;
  const categoryName = FEED_CATEGORIES.find((c) => c.id === activeCategory)?.name ?? activeCategory;

  // Counts for every post in the list, read together
  const summaries = usePostSummaries(posts, currentUser?.id);

  const shownPosts = useRef(posts);
  useEffect(() => {
    shownPosts.current = posts;
  }, [posts]);

  // Initial load when activeCategory or targetPostId changes
  useEffect(() => {
    let isMounted = true;

    // Posted or deleted while the connection was lost, or while another screen was open.
    const catchUp = () => void getPostsByDomain(activeCategory, 0, PAGE).then((latest) => {
      if (!isMounted) return;
      const have = new Set(latest.map((p) => p.id));
      const oldest = latest.length === PAGE ? Date.parse(latest[PAGE - 1].created_at) : 0;
      const exists = (p: FormattedPost) => have.has(p.id) || Date.parse(p.created_at) < oldest;
      const shown = new Set(shownPosts.current.map((p) => p.id));
      // An older post that moved up into this page is not news.
      const last = Date.parse(shownPosts.current.at(-1)?.created_at ?? '') || 0;
      setPosts((prev) => prev.filter(exists));
      setWaiting(latest.filter((p) => !shown.has(p.id) && Date.parse(p.created_at) > last));
    }).catch((err) => console.warn('[Feed] Could not catch up with new posts:', err));

    async function load() {
      setStatus('loading');
      setPostNotFound(false);
      setMoreFailed(false);
      setWaiting([]);
      setPage(0);

      try {
        const started = activeCategory === 'all' ? takeStartedFeed(currentUser?.id) : null;
        const [list, target] = await Promise.all([started ?? getPostsByDomain(activeCategory, 0, PAGE), targetPostId ? getPostById(targetPostId) : null]);
        if (!isMounted) return;
        setHasMore(list.length === PAGE);
        if (targetPostId) {
          if (target) setHighlightedPostId(targetPostId);
          else setPostNotFound(true);
        }
        setPosts(target && !list.some((p) => p.id === target.id) ? [target, ...list] : list);
        setStatus('ready');
      } catch (err) {
        console.error('[Feed] Could not load posts:', err);
        if (isMounted) setStatus('failed');
      }
    }

    if (resumed.current) {
      resumed.current = false;
      // Shown at once as it was; meanwhile read what was changed, deleted or hidden, and what is new.
      void getPostsById(shownPosts.current.map((p) => p.id)).then((fresh) => {
        if (!isMounted) return;
        const now = new Map(fresh.map((p) => [p.id, p]));
        const asked = new Set(shownPosts.current.map((p) => p.id));
        setPosts((prev) => prev.flatMap((p) => now.get(p.id) ?? (asked.has(p.id) ? [] : [p])));
      }).catch((err) => console.warn('[Feed] Could not check the kept posts:', err));
      catchUp();
    } else void load();

    const unsub = subscribeToPosts(
      (newPost: FormattedPost) => {
        // Your own post is put in the list when it is published.
        if (!isMounted || newPost.user_id === currentUser?.id) return;
        if (!belongsIn(newPost, activeCategory)) return;
        setWaiting((prev) => (prev.some((p) => p.id === newPost.id) ? prev : [newPost, ...prev]));
      },
      (deletedPostId: string) => {
        if (!isMounted) return;
        setPosts((prev) => prev.filter((p) => p.id !== deletedPostId));
        setWaiting((prev) => prev.filter((p) => p.id !== deletedPostId));
      },
      catchUp
    );

    return () => {
      isMounted = false;
      unsub();
    };
  }, [activeCategory, targetPostId, currentUser?.id, attempt]);

  // Leaving for a profile or a post and coming back: the same posts, at the same place.
  const leave = useRef(() => {});
  useLayoutEffect(() => {
    leave.current = () => {
      const top = streamRef.current?.closest('.sinc-viewport-scroll-area')?.getBoundingClientRect().top ?? 0;
      const first = [...(streamRef.current?.querySelectorAll<HTMLElement>('[data-post-id]') ?? [])].find((el) => el.getBoundingClientRect().bottom > top);
      const scrolled = (streamRef.current?.closest('.sinc-viewport-scroll-area')?.scrollTop ?? 0) > 0;
      if (status === 'ready') rememberFeed({ userId: currentUser?.id, category: activeCategory, posts, page, hasMore, anchor: first && scrolled ? { postId: first.dataset.postId!, top: first.getBoundingClientRect().top - top } : null });
    };
  });
  useLayoutEffect(() => {
    const area = streamRef.current?.closest('.sinc-viewport-scroll-area');
    const post = left?.anchor && streamRef.current?.querySelector(`[data-post-id="${CSS.escape(left.anchor.postId)}"]`);
    if (area && post) area.scrollTop = layoutTop(post) - layoutTop(area) - left!.anchor!.top;
    return () => leave.current();
  }, [left]);

  // Load next page of posts
  const loadMorePosts = useCallback(async () => {
    if (status !== 'ready' || loadingMore || !hasMore) return;
    setLoadingMore(true);
    setMoreFailed(false);
    try {
      const nextList = await getPostsByDomain(activeCategory, page + 1, PAGE);
      setHasMore(nextList.length === PAGE);
      setPosts((prev) => append(prev, nextList));
      setPage(page + 1);
    } catch (err) {
      console.error('[Feed] loadMorePosts error:', err);
      setMoreFailed(true);
    } finally {
      setLoadingMore(false);
    }
  }, [status, loadingMore, hasMore, page, activeCategory]);

  // IntersectionObserver for infinite scrolling. After a failure the member decides when to try again.
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (status !== 'ready' || !hasMore || moreFailed || !sentinel) return;

    const observer = new IntersectionObserver((entries) => entries[0].isIntersecting && loadMorePosts(), { rootMargin: '600px' });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [status, hasMore, moreFailed, loadMorePosts]);

  // Scroll to targeted post
  useEffect(() => {
    if (status !== 'ready' || !highlightedPostId) return;
    const timer = setTimeout(() => {
      streamRef.current?.querySelector(`[data-post-id="${CSS.escape(highlightedPostId)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 150);
    const clearHighlightTimer = setTimeout(() => {
      setHighlightedPostId(null);
      onClearTargetPostId?.();
    }, 4000);
    return () => {
      clearTimeout(timer);
      clearTimeout(clearHighlightTimer);
    };
  }, [status, highlightedPostId, onClearTargetPostId]);

  const handleSelectCategory = (catId: string) => {
    onSelectFeedCategory?.(catId);
    setInternalCategory(catId);
  };

  const showWaiting = () => {
    setPosts((prev) => append(waiting, prev));
    setWaiting([]);
    streamRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // The topic on screen when publishing finishes, which can be another one than when it started.
  const shownCategory = useRef(activeCategory);
  useEffect(() => {
    shownCategory.current = activeCategory;
  }, [activeCategory]);
  const addOwnPost = (post: FormattedPost) => {
    if (!belongsIn(post, shownCategory.current)) return;
    setPosts((prev) => append([post], prev));
    setStatus('ready');
  };

  return (
    <div className="home-feed-layout">
      {/* Center Feed Column */}
      <section className="feed-primary-column" aria-label="Home feed">
        <h1 className="sinc-visually-hidden">Home feed</h1>
        {/* 1. Stories Strip */}
        <UpdatesStories
          selectedUpdateCategory={selectedUpdateCategory}
          onSelectUpdateCategory={onSelectUpdateCategory || (() => {})}
          onOpenStoryViewer={onOpenStoryViewer || (() => {})}
        />

        {/* 2. Write a post */}
        <QuickPostComposer
          onPublished={addOwnPost}
          onOpenCreatePost={onOpenCreatePost}
        />

        {/* 3. Category Filter Pills Bar */}
        <TopicFilter value={activeCategory} onChange={handleSelectCategory} />

        {/* 4. Post Not Found Notice */}
        {postNotFound && (
          <div className="feed-notice" role="alert">
            <AlertCircle size={18} aria-hidden="true" />
            <span>This post is no longer available or was removed.</span>
            <button type="button" className="sinc-icon-btn" onClick={() => setPostNotFound(false)} aria-label="Dismiss notice"><X size={17} /></button>
          </div>
        )}

        {/* 5. Posts Feed Stream */}
        <div className="feed-posts-stream" ref={streamRef}>
          {waiting.length > 0 && status === 'ready' && (
            <button type="button" className="feed-new-posts" onClick={showWaiting}>
              <ArrowUp size={16} aria-hidden="true" />
              {waiting.length === 1 ? '1 new post' : `${waiting.length} new posts`}
            </button>
          )}
          {status === 'loading' ? (
            <PostCardsLoading />
          ) : status === 'failed' ? (
            <div className="sinc-empty-state feed-state" role="alert">
              <WifiOff size={28} aria-hidden="true" />
              <h2 className="sinc-empty-state-title">The feed could not be loaded</h2>
              <p className="sinc-empty-state-body">Check your connection and try again.</p>
              <button type="button" className="sinc-btn sinc-btn-primary" onClick={() => setAttempt(attempt + 1)}>Try again</button>
            </div>
          ) : posts.length === 0 ? (
            <div className="sinc-empty-state feed-state" role="region" aria-label="No posts found">
              <MessageSquarePlus size={28} aria-hidden="true" />
              <h2 className="sinc-empty-state-title">{activeCategory === 'all' ? 'No posts yet' : `No posts in ${categoryName} yet`}</h2>
              <p className="sinc-empty-state-body">Share what you are working on, ask a question, or show a project.</p>
              <button type="button" className="sinc-btn sinc-btn-primary" onClick={() => onOpenCreatePost?.('none')}>Create the first post</button>
            </div>
          ) : (
            posts.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                summary={summaries[post.id]}
                highlighted={highlightedPostId === post.id}
                onOpen={onNavigateToPostView && ((p) => onNavigateToPostView(p.id, { activeTab: 'home', initialPost: p }))}
                onNavigateToProfile={onNavigateToProfile}
                onSelectTopic={handleSelectCategory}
                onChanged={(saved) => setPosts((prev) => prev.map((p) => (p.id === saved.id ? saved : p)))}
                onGone={(gone) => setPosts((prev) => prev.filter((p) => !gone(p)))}
              />
            ))
          )}

          {/* Sentinel for infinite scroll pagination */}
          {status === 'ready' && posts.length > 0 && (
            <div ref={sentinelRef} className="feed-end">
              {moreFailed ? (
                <button type="button" className="sinc-btn sinc-btn-secondary" onClick={() => void loadMorePosts()}>Could not load more. Try again</button>
              ) : hasMore ? (
                <PostCardsLoading count={1} />
              ) : (
                <p>You've seen every post{activeCategory === 'all' ? '' : ` in ${categoryName}`}.</p>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Right Column: Trending Topics & Who To Follow */}
      <aside className="feed-contextual-column" aria-label="Contextual Widgets">
        {showWidgets && <div className="contextual-sticky-wrapper">
          <TrendingTopicsWidget
            selectedCategory={selectedFeedCategory}
            onSelectCategory={handleSelectCategory}
          />

          <WhoToFollowWidget
            onNavigateToProfile={onNavigateToProfile}
          />
        </div>}
      </aside>
    </div>
  );
}
