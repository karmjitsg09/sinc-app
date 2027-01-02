'use client';

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { type InfiniteData, useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Bookmark, ChevronDown, ChevronUp, Clapperboard, Heart, MapPin, MessageCircle, MoreHorizontal, Send, Volume2, VolumeX, WifiOff } from 'lucide-react';
import { compactNumber, relativeTime } from '@sinc/shared';
import VerifiedBadge from '../components/common/VerifiedBadge';
import CommentsPanel, { CommentsAside } from '../components/post/CommentsPanel';
import { AUDIENCES } from '../components/post/PostSettings';
import PostText from '../components/post/PostText';
import ReelVideo from '../components/post/ReelVideo';
import { usePostMenu } from '../components/post/usePostMenu';
import { useAuth } from '../context/AuthContext';
import { holdPlayersBelow, setMuted, useMuted } from '../lib/playback';
import { withKey } from '../lib/shortcuts';
import type { PostInteractionSummary } from '../lib/postInteractionService';
import { type FormattedPost, getPostById, getVideoPosts } from '../lib/postService';
import { parseProfileItemRef } from '../lib/profileItemPostService';
import { DESKTOP_QUERY, useMediaQuery } from '../lib/useMediaQuery';
import { useModal } from '../lib/useModal';
import { usePostInteractions } from '../lib/usePostInteractions';
import { usePostMediaUrls } from '../lib/usePostMediaUrls';
import { usePostSummaries } from '../lib/usePostSummaries';
import ChatAvatar from '../messaging/components/ChatAvatar';
import { useDeleted } from '../lib/deleteLater';

const PAGE = 6;

interface Props {
  /** The video to start with. Without one the newest comes first. */
  startId?: string | null;
  /** The same as the list showed it, so it starts without waiting. */
  startPost?: FormattedPost | null;
  onClose: () => void;
  /** Another video is on screen now. */
  onShow: (postId: string) => void;
  onNavigateToProfile: (user: any) => void;
}

/** Where to read on: below a video, or from the newest down to the one the view started with. */
interface Step {
  after: { created_at: string; id: string } | null;
  newerThan: string | null;
}
interface ReelPage {
  posts: FormattedPost[];
  next: Step | null;
}

const isReel = (post: FormattedPost | null | undefined): post is FormattedPost => post?.media[0]?.media_type === 'video';

/** The videos of all posts, one at a time, over the page they were opened from. */
export default function ReelsView({ startId, startPost, onClose, onShow, onNavigateToProfile }: Props) {
  const { user } = useAuth();
  const client = useQueryClient();
  const view = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const wide = useMediaQuery(DESKTOP_QUERY);
  const muted = useMuted();
  // The address follows the video on screen; the list stays the one it started as.
  const [start] = useState({ id: startId ?? null, post: isReel(startPost) ? startPost : null });
  useModal(true, view, onClose);
  useLayoutEffect(() => holdPlayersBelow(1), []);

  const key = ['reels', user?.id, start.id];
  const { data, isPending, isError, refetch, hasNextPage, fetchNextPage, isFetchingNextPage, isFetchNextPageError } = useInfiniteQuery({
    queryKey: key,
    queryFn: async ({ pageParam }): Promise<ReelPage> => {
      if (!pageParam) {
        const first = start.post ?? (start.id ? await getPostById(start.id) : null);
        if (isReel(first)) return { posts: [first], next: { after: first, newerThan: null } };
      }
      const step = pageParam ?? { after: null, newerThan: null };
      const posts = await getVideoPosts({ ...step, limit: PAGE });
      if (posts.length === PAGE) return { posts, next: { ...step, after: posts[PAGE - 1] } };
      // At the oldest one: go on with those that are newer than the first.
      const first = client.getQueryData<InfiniteData<ReelPage>>(key)?.pages[0].posts[0];
      return { posts, next: start.id && first && !step.newerThan ? { after: null, newerThan: first.created_at } : null };
    },
    initialPageParam: null as Step | null,
    getNextPageParam: (last) => last.next,
    // Opened again, it starts with what is there then.
    gcTime: 0,
    staleTime: Infinity,
  });
  const deleted = useDeleted();
  const posts = useMemo(() => [...new Map(data?.pages.flatMap((p) => p.posts).map((p) => [p.id, p])).values()].filter((p) => !deleted.has(p.id)), [data, deleted]);
  const change = (by: (list: FormattedPost[]) => FormattedPost[]) =>
    client.setQueryData<InfiniteData<ReelPage>>(key, (now) => now && { ...now, pages: now.pages.map((p) => ({ ...p, posts: by(p.posts) })) });
  const summaries = usePostSummaries(posts, user?.id);
  const shown = posts[Math.min(at, posts.length - 1)];

  const more = hasNextPage && !isFetchingNextPage && !isFetchNextPageError && at >= posts.length - 3;
  useEffect(() => {
    if (more) void fetchNextPage();
  }, [more, fetchNextPage]);

  const show = useRef(onShow);
  useEffect(() => {
    show.current = onShow;
  });
  useEffect(() => {
    if (shown?.id) show.current(shown.id);
  }, [shown?.id]);

  const go = useCallback((by: number) => {
    const el = track.current;
    if (!el) return;
    const to = Math.round(el.scrollTop / el.clientHeight) + by;
    el.scrollTo({ top: to * el.clientHeight, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }, []);

  // The window changes its height, for example when a phone is turned: stay with the same video.
  const place = useRef(at);
  useEffect(() => {
    place.current = at;
  }, [at]);
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const resized = new ResizeObserver(() => el.scrollTo({ top: place.current * el.clientHeight, behavior: 'instant' }));
    resized.observe(el);
    return () => resized.disconnect();
  }, []);

  const keys = (e: React.KeyboardEvent) => {
    const target = e.target as HTMLElement;
    if (!view.current?.contains(target) || target.closest('input, textarea, select, .comments-panel') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'ArrowDown' || e.key === 'PageDown') go(1);
    else if (e.key === 'ArrowUp' || e.key === 'PageUp') go(-1);
    else if (e.key.toLowerCase() === 'm') setMuted(!muted);
    else if (e.key === ' ' && !target.closest('button, a')) track.current?.children[at]?.querySelector<HTMLButtonElement>('.reel-tap')?.click();
    else return;
    e.preventDefault();
  };

  return createPortal(
    <div ref={view} className={`reels${commentsOpen && wide ? ' has-comments' : ''}`} role="dialog" aria-modal="true" aria-label="Reels" onKeyDown={keys}>
      <header className="reels-bar">
        <button type="button" className="reels-btn" onClick={onClose} aria-label="Close Reels" title={withKey('Close', 'Esc')}><ArrowLeft size={22} /></button>
        <h1>Reels</h1>
        <button type="button" className="reels-btn" onClick={() => setMuted(!muted)} aria-label={muted ? 'Turn sound on' : 'Turn sound off'} aria-keyshortcuts="M" title={withKey(muted ? 'Turn sound on' : 'Turn sound off', 'M')}>{muted ? <VolumeX size={21} /> : <Volume2 size={21} />}</button>
      </header>

      <div
        ref={track}
        className="reels-track"
        tabIndex={-1}
        data-autofocus
        onScroll={(e) => {
          const next = Math.round(e.currentTarget.scrollTop / e.currentTarget.clientHeight);
          if (next !== at) setAt(next);
        }}
      >
        {isPending ? (
          <div className="reels-slide" role="status" aria-label="Loading videos"><div className="reels-stage"><span className="reels-skeleton" /></div></div>
        ) : isError && !posts.length ? (
          <Message icon={WifiOff} title="The videos could not be loaded" text="Check your connection and try again." action="Try again" onAction={() => void refetch()} alert />
        ) : posts.length === 0 ? (
          <Message icon={Clapperboard} title="No videos yet" text="Videos that members post appear here." action="Back" onAction={onClose} />
        ) : (
          posts.map((post, i) => (
            <Slide
              key={post.id}
              post={post}
              summary={summaries[post.id]}
              // The ones around it are ready, all others keep only their place.
              load={Math.abs(i - at) <= 1}
              next={i === at + 1}
              current={i === at}
              wide={wide}
              commentsOpen={commentsOpen}
              onComments={setCommentsOpen}
              onNavigateToProfile={onNavigateToProfile}
              onChanged={(saved) => change((list) => list.map((p) => (p.id === saved.id ? saved : p)))}
              onGone={(gone) => change((list) => list.filter((p) => !gone(p)))}
            />
          ))
        )}
        {posts.length > 0 && (isFetchNextPageError ? (
          <Message icon={WifiOff} title="More videos could not be loaded" text="Check your connection and try again." action="Try again" onAction={() => void fetchNextPage()} alert />
        ) : !hasNextPage && at >= posts.length - 1 && (
          <p className="reels-end" role="status">You have seen every video.</p>
        ))}
      </div>

      {/* Not `disabled` at the ends: that would take the focus away, and with it the keys. */}
      <div className="reels-steps">
        <button type="button" className="reels-btn" onClick={() => go(-1)} aria-disabled={at === 0} aria-label="Previous video" title={withKey('Previous video', '↑')}><ChevronUp size={24} /></button>
        <button type="button" className="reels-btn" onClick={() => go(1)} aria-disabled={at >= posts.length - 1} aria-label="Next video" title={withKey('Next video', '↓')}><ChevronDown size={24} /></button>
      </div>
    </div>,
    document.body,
  );
}

function Message({ icon: Icon, title, text, action, onAction, alert }: { icon: typeof WifiOff; title: string; text: string; action: string; onAction: () => void; alert?: boolean }) {
  return (
    <div className="reels-slide">
      <div className="reels-message" role={alert ? 'alert' : undefined}>
        <Icon size={30} aria-hidden="true" />
        <h2>{title}</h2>
        <p>{text}</p>
        <button type="button" className="sinc-btn sinc-btn-primary" onClick={onAction}>{action}</button>
      </div>
    </div>
  );
}

interface SlideProps {
  post: FormattedPost;
  summary?: PostInteractionSummary;
  load: boolean;
  next: boolean;
  current: boolean;
  wide: boolean;
  commentsOpen: boolean;
  onComments: (open: boolean) => void;
  onNavigateToProfile: (user: any) => void;
  onChanged: (post: FormattedPost) => void;
  onGone: (gone: (post: { id: string; user_id: string }) => boolean) => void;
}

function Slide({ post, summary, load, next, current, wide, commentsOpen, onComments, onNavigateToProfile, onChanged, onGone }: SlideProps) {
  const interactions = usePostInteractions(post, { summary, inList: true });
  const { counts, toggleLike, toggleSave, changeComments, readCounts } = interactions;
  const menu = usePostMenu(post, { interactions, onNavigateToProfile, onChanged, onGone });
  const source = post.media[0].media_url;
  const { resolve, renew } = usePostMediaUrls(load ? [source, post.video_cover] : []);
  const { caption } = parseProfileItemRef(post.content);
  const { icon: Audience, label: audience } = AUDIENCES[post.audience];
  const openProfile = () => onNavigateToProfile({ id: post.user_id, name: post.author, username: post.username, avatar_url: post.avatar_url });
  const people = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

  const comments = { postId: post.id, postAuthorId: post.user_id, closed: menu.commentsClosed, count: counts.commentCount, onCount: changeComments, onDeleted: readCounts, onNavigateToProfile, onClose: () => onComments(false) };
  return (
    // The buttons of videos out of sight cannot be reached with Tab.
    <article className="reels-slide" inert={!current} aria-label={`Video by ${post.author}`}>
      <div className="reels-stage">
        {load ? (
          <ReelVideo
            source={source}
            url={resolve(source)}
            cover={(post.video_cover && resolve(post.video_cover)) || undefined}
            hash={post.media[0].hash}
            label={`the video by ${post.author}`}
            layer={1}
            preload={next}
            bare
            onExpired={() => renew(source)}
          />
        ) : <span className="reel" />}
        <div className="reels-words">
          <div className="reels-who">
            <button type="button" className="reels-avatar" onClick={openProfile} aria-label={`Open the profile of ${post.author}`}><ChatAvatar name={post.author} url={post.avatar_url} size={40} /></button>
            <div>
              <div className="reels-name"><button type="button" onClick={openProfile}>{post.author}</button><VerifiedBadge userId={post.user_id} size={14} /></div>
              <div className="reels-meta">
                <time dateTime={post.created_at}>{relativeTime(post.created_at)}</time>
                <span><Audience size={12} role="img" aria-label={audience} /></span>
                {post.location && <span className="post-place"><MapPin size={12} aria-hidden="true" /><span>{post.location}</span></span>}
              </div>
            </div>
          </div>
          {caption && <PostText text={caption} lines={2} lead={<button type="button" className="post-caption-name" onClick={openProfile}>{post.username}</button>} />}
        </div>
      </div>

      <div className="reels-actions">
        <button type="button" className={`reels-act post-like${counts.likedByMe ? ' is-on' : ''}`} onClick={() => void toggleLike()} aria-label={counts.likedByMe ? 'Unlike' : 'Like'}><Heart size={27} aria-hidden="true" /></button>
        {counts.likeCount > 0 && <button type="button" className="reels-count" onClick={menu.showLikers} aria-label={`${people(counts.likeCount, 'like')}, show who`}>{compactNumber(counts.likeCount)}</button>}
        <button type="button" className="reels-act" onClick={() => onComments(!commentsOpen)} aria-haspopup={wide ? undefined : 'dialog'} aria-expanded={commentsOpen} aria-label={counts.commentCount ? people(counts.commentCount, 'comment') : 'Comment'}>
          <MessageCircle size={27} aria-hidden="true" />{counts.commentCount > 0 && <span>{compactNumber(counts.commentCount)}</span>}
        </button>
        {menu.canShare && (
          <button type="button" className="reels-act" onClick={menu.share} aria-label={counts.shareCount ? `Share, shared ${people(counts.shareCount, 'time')}` : 'Share'}>
            <Send size={26} aria-hidden="true" />{counts.shareCount > 0 && <span>{compactNumber(counts.shareCount)}</span>}
          </button>
        )}
        <button type="button" className="reels-act post-save" onClick={() => void toggleSave()} aria-pressed={counts.savedByMe} aria-label="Save"><Bookmark size={26} aria-hidden="true" /></button>
        <button type="button" className="reels-act" onClick={menu.openMenu} aria-label="Post options" aria-haspopup="menu" aria-expanded={menu.menuOpen}><MoreHorizontal size={26} /></button>
      </div>

      {current && commentsOpen && (wide ? createPortal(<CommentsAside {...comments} />, document.querySelector('.reels')!) : <CommentsPanel {...comments} />)}
      {menu.windows}
    </article>
  );
}
