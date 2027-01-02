import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { categoryLabel, relativeTime, signStoryMedia, storyMedia, storyTimeLeft } from '@sinc/shared';
import { supabase } from '../lib/supabase';
import { ChevronDown, ChevronUp, Eye, Flag, MoreHorizontal, Pause, Play, RefreshCw, Send, Trash2, UserX, Volume2, VolumeX, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { deleteUpdate, getUpdateViewers, recordUpdateView, type UpdateViewer } from '../lib/updatesService';
import { blockUser } from '../lib/blockService';
import { useModal } from '../lib/useModal';
import ReportDialog from '../components/moderation/ReportDialog';
import Dialog from '../components/moderation/Dialog';
import ShareSheet from '../components/share/ShareSheet';
import type { UpdateGroup, UpdateItem } from '../components/UpdatesStories';
import VerifiedBadge from '@/components/common/VerifiedBadge';
import { withKey } from '../lib/shortcuts';

export interface UpdateStoryViewerProps {
  initialGroup?: UpdateGroup | null;
  groups?: UpdateGroup[];
  onClose: () => void;
}

/** One screen: an update, or one of its photos. */
interface Page {
  update: UpdateItem;
  user: UpdateGroup['user'];
  media: string | null;
  part: number;
  parts: number;
}

function initials(name?: string | null) {
  return (name || 'User')
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

const nameOf = (user: UpdateGroup['user']) => user?.name || user?.username || 'Member';
const IMAGE = 'image';

interface MediaProps {
  page: Page;
  /** undefined while the link is being made, empty when there is none. */
  src: string | undefined;
  active: boolean;
  paused: boolean;
  muted: boolean;
  onPaused: (paused: boolean) => void;
  onRetry: () => void;
}

/** The photo, video or text of one screen. Only screens close to the one being watched have it. */
function PageMedia({ page, src, active, paused, muted, onPaused, onRetry }: MediaProps) {
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [wide, setWide] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const { update, media, part, parts } = page;
  const isImage = update.media_type === IMAGE;

  useEffect(() => setState('loading'), [src]);

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    v.muted = muted;
    if (active && !paused) v.play().catch((e) => e.name !== 'AbortError' && onPaused(true)); // AbortError: scrolled on before it started
    else v.pause();
    if (!active) v.currentTime = 0;
  }, [active, paused, muted, src, onPaused]);

  if (!media) return <div className="story-viewer-frame"><div className="story-viewer-text"><p>{update.content}</p></div></div>;
  const failed = state === 'error' || src === '';
  const loaded = (width: number, height: number) => {
    setWide(width > height * 1.1);
    setState('ready');
  };
  const retry = () => {
    setState('loading'); // a link made in the same second is the same one, so `src` may not change
    onRetry();
  };
  const label = `${update.content ? `Update: ${update.content}` : `Update by ${nameOf(page.user)}`}${parts > 1 ? ` (photo ${part + 1} of ${parts})` : ''}`;
  return (
    <div className={`story-viewer-frame${wide ? ' is-wide' : ''}`} aria-busy={state === 'loading' && !failed}>
      {failed ? (
        <div className="story-viewer-unavailable">
          <p>{isImage ? 'This photo' : 'This video'} could not be loaded.</p>
          <button type="button" className="sinc-btn sinc-btn-secondary" onClick={retry}><RefreshCw size={16} aria-hidden="true" /> Try again</button>
        </div>
      ) : (
        <>
          {src && isImage && <img src={src} alt={label} onLoad={(e) => loaded(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)} onError={() => setState('error')} decoding="async" draggable={false} />}
          {src && !isImage && (
            <video
              ref={video}
              src={src}
              aria-label={label}
              playsInline
              loop
              muted={muted}
              preload={active ? 'auto' : 'metadata'}
              onClick={() => onPaused(!paused)}
              onLoadedData={(e) => loaded(e.currentTarget.videoWidth, e.currentTarget.videoHeight)}
              onError={() => setState('error')}
            />
          )}
          {state === 'loading' && <span className="story-viewer-skeleton" role="status" aria-label="Loading" />}
          {active && paused && state === 'ready' && !isImage && <span className="story-viewer-paused" aria-hidden="true"><Play size={30} fill="currentColor" /></span>}
        </>
      )}
      {update.content ? <p className="story-viewer-caption">{update.content}</p> : null}
    </div>
  );
}

/**
 * Full-screen viewer for updates. One screen per update, and one per photo in an update: scroll or swipe up and down
 * to move. Keys: ↑ ↓ (or ← →) move, Space plays and pauses a video, M mutes, Esc closes.
 * Views are recorded once per update (update_views); authors see who viewed.
 */
export default function UpdateStoryViewer({ initialGroup, groups, onClose }: UpdateStoryViewerProps) {
  const { user: currentUser } = useAuth();
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const all = useMemo(() => (Array.isArray(groups) && groups.length ? groups : initialGroup ? [initialGroup] : []), [groups, initialGroup]);
  const pages = useMemo(
    () =>
      all.flatMap(({ user, updates }) =>
        updates.filter((u) => !removed.has(u.id)).flatMap((update): Page[] => {
          const media = storyMedia(update);
          return media.length ? media.map((m, part) => ({ update, user, media: m, part, parts: media.length })) : [{ update, user, media: null, part: 0, parts: 1 }];
        }),
      ),
    [all, removed],
  );
  const start = Math.max(0, pages.findIndex((p) => p.update.id === initialGroup?.updates[0]?.id));
  const [index, setIndex] = useState(start);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [viewersOpen, setViewersOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [viewers, setViewers] = useState<UpdateViewer[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const viewer = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const jumpTo = useRef<number | null>(start);
  useModal(true, viewer, onClose);

  const at = Math.min(index, pages.length - 1);
  const page = pages[at] as Page | undefined;
  const story = page?.update;
  const isOwn = !!story && story.user_id === currentUser?.id;
  const name = nameOf(page?.user);
  const overlayOpen = menuOpen || reportOpen || shareOpen || viewersOpen || confirmDelete;
  const isVideo = story?.media_type === 'video';

  // The bucket is private. Kept for a while, so opening the viewer again shows the same links and the browser has the files already.
  const files = useMemo(() => all.flatMap((g) => g.updates).filter((u) => u.media_url), [all]);
  const links = useQuery({
    queryKey: ['update-media', files.map((u) => u.id)],
    queryFn: () => signStoryMedia(supabase, files),
    enabled: files.length > 0,
    staleTime: 30 * 60_000,
    gcTime: 30 * 60_000,
  });

  // Opening at the chosen member, and staying in place when an update is deleted.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || jumpTo.current === null) return;
    el.scrollTop = jumpTo.current * el.clientHeight;
    setIndex(jumpTo.current);
    jumpTo.current = null;
  }, [pages]);

  const go = useCallback((to: number) => {
    const el = scroller.current;
    if (!el) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ top: Math.min(Math.max(to, 0), pages.length - 1) * el.clientHeight, behavior: calm ? 'auto' : 'smooth' });
  }, [pages.length]);

  useEffect(() => setPaused(false), [at]);

  // Record the view once per update.
  useEffect(() => {
    setViewers(null);
    setMenuOpen(false);
    if (story && !isOwn && new Date(story.expires_at).getTime() > Date.now()) void recordUpdateView(story.id, currentUser?.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [story?.id]);

  // Keyboard.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (overlayOpen || e.ctrlKey || e.metaKey || e.altKey) return;
      const to = { ArrowDown: at + 1, ArrowRight: at + 1, PageDown: at + 1, ArrowUp: at - 1, ArrowLeft: at - 1, PageUp: at - 1, Home: 0, End: pages.length - 1 }[e.key];
      if (to !== undefined) go(to);
      else if (e.key === ' ' && !(e.target as HTMLElement).closest('button')) setPaused((p) => !p);
      else if (e.key.toLowerCase() === 'm') setMuted((m) => !m);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [at, go, overlayOpen, pages.length]);

  useEffect(() => {
    if (viewersOpen && story && isOwn) void getUpdateViewers(story.id).then((r) => setViewers(r.data));
  }, [viewersOpen, story, isOwn]);

  if (!page || !story) {
    return createPortal(
      <div ref={viewer} className="story-viewer" role="dialog" aria-modal="true" aria-label="Update">
        <div className="story-viewer-empty">
          <p>This update is no longer available.</p>
          <button type="button" className="sinc-btn sinc-btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>,
      document.body
    );
  }

  async function remove() {
    if (!story) return;
    const res = await deleteUpdate(story.id, currentUser?.id);
    setConfirmDelete(false);
    if (res.error) return setNotice('Could not delete this update. Try again.');
    const left = pages.filter((p) => p.update.id !== story.id).length;
    if (!left) return onClose();
    jumpTo.current = Math.min(pages.findIndex((p) => p.update.id === story.id), left - 1);
    setRemoved((r) => new Set(r).add(story.id));
  }

  async function block() {
    if (!story) return;
    setMenuOpen(false);
    if (!currentUser?.id) return;
    const res = await blockUser(currentUser.id, story.user_id);
    setNotice(res.success ? `${name} is blocked. You won't see their updates or posts.` : 'Could not block this member.');
    if (res.success) setTimeout(onClose, 1200);
  }

  const next = pages[at + 1] as Page | undefined;
  const updatesLeft = new Set(pages.slice(at + 1).map((p) => p.update.id)).size;
  const more = next && (next.update.id === story.id ? `Photo ${next.part + 1} of ${next.parts}` : `${updatesLeft} more ${updatesLeft === 1 ? 'update' : 'updates'}`);

  return createPortal(
    <div ref={viewer} className="story-viewer" role="dialog" aria-modal="true" aria-label={`Update by ${name}`}>
      <div
        ref={scroller}
        className="story-viewer-pages"
        role="region"
        aria-label="Updates, scroll up and down"
        tabIndex={0}
        data-autofocus
        onScroll={(e) => {
          const el = e.currentTarget;
          setIndex(Math.min(pages.length - 1, Math.max(0, Math.round(el.scrollTop / el.clientHeight))));
        }}
      >
        {pages.map((p, i) => (
          <section key={`${p.update.id}-${p.part}`} className="story-viewer-page" inert={i !== at}>
            {Math.abs(i - at) <= (p.update.media_type === IMAGE ? 2 : 1) && (
              <PageMedia
                page={p}
                src={p.media ? (links.data ? links.data[p.media] ?? '' : links.isError ? '' : undefined) : undefined}
                active={i === at}
                paused={paused || overlayOpen}
                muted={muted}
                onPaused={setPaused}
                onRetry={() => void links.refetch()}
              />
            )}
          </section>
        ))}
      </div>

      {/* Over the screens, so the buttons stay in place while they move. */}
      <div className="story-viewer-stage">
        <header className="story-viewer-header">
          <span className="story-viewer-avatar">{page.user?.avatar_url ? <img src={page.user.avatar_url} alt="" /> : initials(name)}</span>
          <span className="story-viewer-meta">
            <strong>{name} <VerifiedBadge userId={page.user?.id} /></strong>
            <span>
              {relativeTime(story.created_at)} · {categoryLabel(story.category_id)}
              {isOwn ? ` · ${storyTimeLeft(story.expires_at)}` : ''}
            </span>
          </span>
          <span className="story-viewer-actions">
            {isVideo ? (
              <>
                <button type="button" className="story-viewer-icon" onClick={() => setPaused((p) => !p)} aria-label={paused ? 'Play' : 'Pause'} title={withKey(paused ? 'Play' : 'Pause', 'Space')}>
                  {paused ? <Play size={18} /> : <Pause size={18} />}
                </button>
                <button type="button" className="story-viewer-icon" onClick={() => setMuted((m) => !m)} aria-label={muted ? 'Unmute' : 'Mute'} aria-keyshortcuts="M" title={withKey(muted ? 'Unmute' : 'Mute', 'M')}>
                  {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
                </button>
              </>
            ) : null}
            <button type="button" className="story-viewer-icon" onClick={() => setMenuOpen((o) => !o)} aria-label="Update options" aria-haspopup="menu" aria-expanded={menuOpen}>
              <MoreHorizontal size={18} />
            </button>
            <button type="button" className="story-viewer-icon" onClick={onClose} aria-label="Close updates" title={withKey('Close', 'Esc')}>
              <X size={20} />
            </button>
          </span>
          {menuOpen ? (
            <div className="story-viewer-menu" role="menu" data-own-escape onKeyDown={(e) => e.key === 'Escape' && setMenuOpen(false)}>
              <button type="button" role="menuitem" autoFocus onClick={() => { setMenuOpen(false); setShareOpen(true); }}>
                <Send size={16} /> Share update
              </button>
              {isOwn ? (
                <button type="button" role="menuitem" className="is-danger" onClick={() => { setMenuOpen(false); setConfirmDelete(true); }}>
                  <Trash2 size={16} /> Delete update
                </button>
              ) : (
                <>
                  <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); setReportOpen(true); }}>
                    <Flag size={16} /> Report update
                  </button>
                  <button type="button" role="menuitem" className="is-danger" onClick={block}>
                    <UserX size={16} /> Block {name.split(' ')[0]}
                  </button>
                </>
              )}
            </div>
          ) : null}
        </header>

        {page.parts > 1 ? (
          <span className="story-viewer-dots" aria-hidden="true">
            {Array.from({ length: page.parts }, (_, i) => <i key={i} className={i === page.part ? 'is-current' : undefined} />)}
          </span>
        ) : null}

        <footer className="story-viewer-footer">
          {isOwn ? (
            <button type="button" className="story-viewer-seen" onClick={() => setViewersOpen(true)}>
              <Eye size={16} /> Viewers
            </button>
          ) : null}
          {more ? (
            <button type="button" className="story-viewer-more" onClick={() => go(at + 1)}>
              <ChevronDown size={18} aria-hidden="true" /> {more}
            </button>
          ) : null}
        </footer>
        {notice ? (
          <p className="story-viewer-notice" role="status">
            {notice}
          </p>
        ) : null}
      </div>

      {pages.length > 1 ? (
        <div className="story-viewer-nav">
          <button type="button" onClick={() => go(at - 1)} aria-label="Previous" title={withKey('Previous', '↑')} disabled={at === 0}><ChevronUp size={22} /></button>
          <button type="button" onClick={() => go(at + 1)} aria-label="Next" title={withKey('Next', '↓')} disabled={!next}><ChevronDown size={22} /></button>
        </div>
      ) : null}
      <p className="sr-only" role="status">{`Update by ${name}${page.parts > 1 ? `, photo ${page.part + 1} of ${page.parts}` : ''}`}</p>

      {shareOpen && <ShareSheet item={{ kind: 'story', id: story.id, until: story.expires_at }} onClose={() => setShareOpen(false)} />}
      <ReportDialog open={reportOpen} onClose={() => setReportOpen(false)} targetType="update" targetId={story.id} authorName={name} onBlockAuthor={block} />

      <Dialog open={viewersOpen} onClose={() => setViewersOpen(false)} title="Viewers" description="People who opened this update. Only you can see this list.">
        {viewers == null ? (
          <p className="story-viewers-empty">Loading…</p>
        ) : viewers.length === 0 ? (
          <p className="story-viewers-empty">No views yet.</p>
        ) : (
          <ul className="story-viewers">
            {viewers.map((v) => (
              <li key={v.viewer_id}>
                <span className="story-viewer-avatar is-small">{v.profile?.avatar_url ? <img src={v.profile.avatar_url} loading="lazy" decoding="async" alt="" /> : initials(v.profile?.name)}</span>
                <span>
                  <strong>{v.profile?.name || 'Member'} <VerifiedBadge userId={v.viewer_id} size={14} /></strong>
                  <small>{relativeTime(v.viewed_at)} ago</small>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Dialog>

      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        tone="danger"
        title="Delete this update?"
        description="It disappears for everyone straight away. This cannot be undone."
        footer={
          <>
            <button type="button" className="sinc-btn sinc-btn-secondary" onClick={() => setConfirmDelete(false)}>
              Cancel
            </button>
            <button type="button" className="sinc-btn sinc-btn-danger" onClick={remove}>
              Delete
            </button>
          </>
        }
      >
        <span />
      </Dialog>
    </div>,
    document.body
  );
}
