'use client';

import React, { useEffect, useRef } from 'react';
import { ArrowUpRight, WifiOff } from 'lucide-react';
import VerifiedBadge from '../common/VerifiedBadge';

interface CardProps {
  tag?: string;
  time: string;
  title?: string;
  text: string;
  author: string;
  authorId: string;
  action: string;
  onOpen: () => void;
}

/** A post or an update that was found. */
export function ResultCard({ tag, time, title, text, author, authorId, action, onOpen }: CardProps) {
  return (
    <div
      className="search-post-result-card"
      role="link"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && e.target === e.currentTarget) onOpen();
      }}
    >
      <div className="card-top-row">
        {tag && <span className="search-domain-tag">{tag}</span>}
        <span className="post-time">{time}</span>
      </div>
      {title && <h4>{title}</h4>}
      <p className="post-snippet">{text.length > 160 ? `${text.slice(0, 160).trimEnd()}…` : text}</p>
      <div className="card-footer-row">
        <span className="post-author-name">By {author} <VerifiedBadge userId={authorId} size={14} /></span>
        <span className="card-explore-btn">{action}<ArrowUpRight size={14} aria-hidden="true" /></span>
      </div>
    </div>
  );
}

export function ResultsLoading({ label, rows = 4 }: { label: string; rows?: number }) {
  return (
    <div className="search-loading" role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="search-post-result-card is-loading">
          <span className="sinc-skeleton" style={{ width: '28%' }} />
          <span className="sinc-skeleton" style={{ width: `${88 - i * 9}%` }} />
          <span className="sinc-skeleton" style={{ width: '46%' }} />
        </div>
      ))}
    </div>
  );
}

export function ResultsFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="search-empty-state" role="alert">
      <WifiOff size={22} aria-hidden="true" />
      <p className="empty-title">Search did not load</p>
      <p className="empty-subtitle">Check your connection and try again.</p>
      <button type="button" className="sinc-btn sinc-btn-secondary sinc-empty-action" onClick={onRetry}>Try again</button>
    </div>
  );
}

interface MoreProps {
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  fetchNextPage: () => unknown;
}

/** Loads the next page when it comes near. The button is there for the keyboard, and for when loading failed. */
export function MoreResults({ hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage }: MoreProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const load = useRef(fetchNextPage);
  useEffect(() => {
    load.current = fetchNextPage;
  });
  useEffect(() => {
    if (!ref.current || isFetchingNextPage || isFetchNextPageError) return;
    const near = new IntersectionObserver(([entry]) => entry.isIntersecting && load.current(), { rootMargin: '500px' });
    near.observe(ref.current);
    return () => near.disconnect();
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError]);
  if (!hasNextPage) return null;
  return (
    <button ref={ref} type="button" className="sinc-btn sinc-btn-secondary search-more" disabled={isFetchingNextPage} onClick={() => fetchNextPage()}>
      {isFetchingNextPage ? 'Loading…' : isFetchNextPageError ? 'Could not load more. Try again' : 'Show more'}
    </button>
  );
}
