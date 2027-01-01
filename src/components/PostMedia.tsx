'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ImageOff } from 'lucide-react';
import { usePostMediaUrls } from '../lib/usePostMediaUrls';
import { mediaRatio, rememberRatio } from '../lib/mediaRatio';
import MediaViewer from './post/MediaViewer';

export interface MediaItem {
  id?: string;
  media_type?: 'image' | 'video' | string;
  media_url?: string;
  display_order?: number;
  layout_type?: 'single' | 'carousel' | 'collage' | string;
  /** Known for a file that was just chosen. */
  ratio?: number | null;
}

export interface PostMediaProps {
  media?: MediaItem[];
  layout?: 'single' | 'carousel' | 'collage' | string;
  /** Who posted it, for the description of a picture. */
  author?: string;
}

const UNKNOWN = 4 / 3;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const box = (ratio: number) => ({ '--media-ratio': ratio }) as React.CSSProperties;

/** Pictures and video of a post. The space is reserved before they load, so nothing below them moves. */
export default function PostMedia({ media = [], layout, author }: PostMediaProps) {
  const items = media.filter((m) => m?.media_url).sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0));
  const { resolve, renew } = usePostMediaUrls(items.map((m) => m.media_url));
  const [viewing, setViewing] = useState<number | null>(null);
  const single = useRef<HTMLDivElement>(null);
  // Kept as it was when the card appeared: a shape learned while it is on screen must not resize it.
  const [known, setKnown] = useState(() => mediaRatio(items[0]?.media_url));
  if (!items.length) return null;
  const ratio = (otherwise: number, min: number, max: number) => box(clamp(items[0].ratio ?? known ?? otherwise, min, max));

  const many = items.length > 1;
  const asCarousel = many && (layout === 'carousel' || items.some((m) => m.media_type === 'video'));
  const describe = (i: number) => `${many ? `Photo ${i + 1} of ${items.length}` : 'Photo'}${author ? ` posted by ${author}` : ''}`;
  const picture = (i: number, fit: 'contain' | 'cover') => (
    <Picture
      key={items[i].media_url}
      source={items[i].media_url!}
      url={resolve(items[i].media_url)}
      fit={fit}
      alt={describe(i)}
      onExpired={() => renew(items[i].media_url)}
      onOpen={() => setViewing(i)}
    />
  );
  const video = (item: MediaItem) => <Video key={item.media_url} source={item.media_url!} url={resolve(item.media_url)} onExpired={() => renew(item.media_url)} />;

  return (
    <div className="post-media">
      {asCarousel ? (
        <Carousel
          style={ratio(UNKNOWN, 4 / 5, 16 / 9)}
          slides={items.map((m, i) => (m.media_type === 'video' ? video(m) : picture(i, 'contain')))}
        />
      ) : many ? (
        <div className="post-collage" data-count={Math.min(items.length, 5)}>
          {items.slice(0, 5).map((m, i) => (
            <div key={m.media_url} className="post-collage-tile">
              {picture(i, 'cover')}
              {i === 4 && items.length > 5 && <span className="post-collage-more" aria-hidden="true">+{items.length - 5}</span>}
            </div>
          ))}
        </div>
      ) : items[0].media_type === 'video' ? (
        <div className="post-media-box is-video" style={ratio(16 / 9, 4 / 5, 3)}>{video(items[0])}</div>
      ) : (
        <div
          ref={single}
          className="post-media-box"
          style={ratio(UNKNOWN, 4 / 5, 3)}
          onLoadCapture={(e) => {
            const img = e.target as HTMLImageElement;
            // Still below the screen: it can take its own shape without moving anything the member sees.
            if (!known && single.current && single.current.getBoundingClientRect().top >= window.innerHeight) setKnown(img.naturalWidth / img.naturalHeight);
          }}
        >
          {picture(0, 'contain')}
        </div>
      )}
      {viewing !== null && (
        <MediaViewer
          items={items.map((m, i) => ({ url: resolve(m.media_url), video: m.media_type === 'video', alt: describe(i) }))}
          index={viewing}
          onClose={() => setViewing(null)}
        />
      )}
    </div>
  );
}

/** In place of a file that is gone, or that did not load, for example because the connection dropped. */
function Missing({ kind, onRetry }: { kind: 'Picture' | 'Video'; onRetry?: () => void }) {
  return (
    <div className="post-media-missing">
      <ImageOff size={22} aria-hidden="true" />
      <span>{kind} {onRetry ? 'did not load' : 'unavailable'}</span>
      {onRetry && <button type="button" className="comment-act" onClick={onRetry}>Try again</button>}
    </div>
  );
}

interface PictureProps {
  source: string;
  /** undefined while the address is on its way, '' when there is none. */
  url?: string;
  alt: string;
  fit: 'contain' | 'cover';
  onExpired: () => boolean;
  onOpen: () => void;
}

export function Picture({ source, url, alt, fit, onExpired, onOpen }: PictureProps) {
  const [state, setState] = useState<'loading' | 'ready' | 'broken'>('loading');
  if (url === '') return <Missing kind="Picture" />;
  if (state === 'broken') return <Missing kind="Picture" onRetry={() => setState('loading')} />;
  return (
    <button type="button" className={`post-picture is-${fit} is-${state}`} onClick={onOpen} aria-label={`Open ${alt.charAt(0).toLowerCase()}${alt.slice(1)}`}>
      {/* The same picture, blurred, fills what its own shape leaves free. It is added after loading, so it costs no extra request. */}
      {fit === 'contain' && state === 'ready' && <span className="post-picture-backdrop" style={{ backgroundImage: `url("${url}")` }} />}
      <img
        src={url}
        alt={alt}
        loading="lazy"
        decoding="async"
        onLoad={(e) => {
          rememberRatio(source, e.currentTarget.naturalWidth, e.currentTarget.naturalHeight);
          setState('ready');
        }}
        onError={() => !onExpired() && setState('broken')}
      />
    </button>
  );
}

function Video({ source, url, onExpired }: { source: string; url?: string; onExpired: () => boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [broken, setBroken] = useState(false);

  // A video that scrolled away stops talking.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const seen = new IntersectionObserver(([entry]) => !entry.isIntersecting && !document.fullscreenElement && el.pause(), { threshold: 0.2 });
    seen.observe(el);
    return () => seen.disconnect();
  }, [url, broken]);

  if (url === '') return <Missing kind="Video" />;
  if (broken) return <Missing kind="Video" onRetry={() => setBroken(false)} />;
  return (
    <video
      ref={ref}
      // Phones show no first frame unless a moment is asked for.
      src={url ? `${url}#t=0.1` : undefined}
      controls
      playsInline
      preload="metadata"
      aria-label="Video"
      onLoadedMetadata={(e) => rememberRatio(source, e.currentTarget.videoWidth, e.currentTarget.videoHeight)}
      onError={() => !onExpired() && setBroken(true)}
    />
  );
}

/** Slides that are swiped with a finger, moved with the buttons, or with the arrow keys. */
export function Carousel({ slides, style, start = 0 }: { slides: React.ReactNode[]; style?: React.CSSProperties; start?: number }) {
  const track = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(start);

  useEffect(() => {
    if (start && track.current) track.current.scrollTo({ left: start * track.current.clientWidth, behavior: 'instant' });
  }, [start]);

  const go = (to: number) => {
    const el = track.current;
    if (!el || to < 0 || to >= slides.length) return;
    el.scrollTo({ left: to * el.clientWidth, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  };

  return (
    <div
      className="post-carousel"
      role="group"
      aria-roledescription="carousel"
      aria-label={`${slides.length} photos`}
      style={style}
      onKeyDown={(e) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (!step || (e.target as HTMLElement).tagName === 'VIDEO') return;
        e.preventDefault();
        go(at + step);
      }}
    >
      <div
        ref={track}
        className="post-carousel-track"
        onScroll={(e) => {
          const next = Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth);
          if (next !== at) setAt(next);
        }}
      >
        {slides.map((slide, i) => (
          // Slides out of sight cannot be reached with Tab.
          <div key={i} className="post-carousel-slide" inert={i !== at}>{slide}</div>
        ))}
      </div>
      <button type="button" className="post-carousel-nav is-prev" onClick={() => go(at - 1)} aria-disabled={at === 0} aria-label="Previous photo"><ChevronLeft size={20} /></button>
      <button type="button" className="post-carousel-nav is-next" onClick={() => go(at + 1)} aria-disabled={at === slides.length - 1} aria-label="Next photo"><ChevronRight size={20} /></button>
      <span className="post-carousel-count" aria-live="polite"><span className="sinc-visually-hidden">Photo </span>{at + 1}/{slides.length}</span>
      <span className="post-carousel-dots" aria-hidden="true">{slides.map((_, i) => <i key={i} className={i === at ? 'is-on' : undefined} />)}</span>
    </div>
  );
}
