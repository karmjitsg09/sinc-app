'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight, Play } from 'lucide-react';
import VerifiedBadge from '@/components/common/VerifiedBadge';
import { rememberRatio } from '@/lib/mediaRatio';
import ChatAvatar from '../ChatAvatar';


/** Who made what was shared. */
export function Creator({ id, name, username, avatar, detail, onOpen }: { id: string; name: string; username: string; avatar?: string | null; detail?: string; onOpen: () => void }) {
  return (
    <button type="button" className="share-card-creator" onClick={onOpen} aria-label={`Open the profile of ${name}`}>
      <ChatAvatar name={name} url={avatar} size={36} />
      <span>
        <strong><span>{name}</span><VerifiedBadge userId={id} size={14} /></strong>
        <small>@{username}{detail && ` · ${detail}`}</small>
      </span>
    </button>
  );
}

/** The words of a post and the way to it. */
export function Details({ text, action, type, onOpen }: { text?: string; action: string; type: string; onOpen: () => void }) {
  return (
    <button type="button" className="share-card-details" onClick={onOpen}>
      {text && <span className="share-card-caption">{text.slice(0, 300)}</span>}
      <span className="share-card-foot"><span>{action}<ChevronRight size={16} aria-hidden="true" /></span><small>{type}</small></span>
    </button>
  );
}

/** In place of something that cannot be shown. */
export function Notice({ icon, title, text, onRetry }: { icon: React.ReactNode; title: string; text: string; onRetry?: () => void }) {
  return (
    <div className="share-card is-notice">
      <span className="share-card-notice-icon" aria-hidden="true">{icon}</span>
      <span>
        <strong>{title}</strong>
        <span>{text}</span>
        {onRetry && <button type="button" onClick={onRetry}>Try again</button>}
      </span>
    </div>
  );
}

export function CardLoading({ portrait }: { portrait?: boolean }) {
  return (
    <div className={`share-card is-loading${portrait ? ' is-portrait' : ''}`} role="status" aria-label="Loading shared content">
      <span className="share-card-loading-head"><span className="chat-skeleton" /><span><span className="chat-skeleton" /><span className="chat-skeleton" /></span></span>
      <span className="chat-skeleton share-card-loading-media" />
    </div>
  );
}

const clock = (seconds: number) => {
  const s = Math.round(seconds);
  const parts = s >= 3600 ? [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60] : [Math.floor(s / 60), s % 60];
  return parts.map((n, i) => (i ? String(n).padStart(2, '0') : n)).join(':');
};

interface PosterProps {
  source: string;
  /** undefined while the address is on its way, '' when there is none. */
  url?: string;
  label: string;
  onExpired?: () => void;
  onMeasured?: (ratio: number, seconds: number) => void;
  onPlay: () => void;
}

/** The first picture of a video with a play button. Only the start of the file is read, and only once it is nearly on screen. */
export function VideoPoster({ source, url, label, onExpired, onMeasured, onPlay }: PosterProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const [near, setNear] = useState(false);
  const [ready, setReady] = useState(false);
  const [seconds, setSeconds] = useState<number | null>(null);
  useEffect(() => {
    if (!ref.current || near) return;
    const seen = new IntersectionObserver(([entry]) => entry.isIntersecting && setNear(true), { rootMargin: '300px' });
    seen.observe(ref.current);
    return () => seen.disconnect();
  }, [near]);
  return (
    <button ref={ref} type="button" className={`share-card-video${ready ? ' is-ready' : ''}`} onClick={onPlay} aria-label={label}>
      {near && url && (
        <video
          // Phones show no first frame unless a moment is asked for.
          src={`${url}#t=0.1`}
          preload="metadata"
          muted
          playsInline
          tabIndex={-1}
          aria-hidden="true"
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            rememberRatio(source, v.videoWidth, v.videoHeight);
            if (Number.isFinite(v.duration)) setSeconds(v.duration);
            if (v.videoWidth && v.videoHeight) onMeasured?.(v.videoWidth / v.videoHeight, v.duration);
          }}
          onLoadedData={() => setReady(true)}
          // The card still opens the player, which says more when the file itself is at fault.
          onError={onExpired}
        />
      )}
      <span className="share-card-play" aria-hidden="true"><Play size={26} fill="currentColor" /></span>
      {seconds !== null && <span className="share-card-badge is-time">{clock(seconds)}</span>}
    </button>
  );
}
