'use client';

import React, { useEffect, useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { compactNumber, relativeTime } from '@sinc/shared';
import { getPostInsights, subscribeToPostInteractions } from '../lib/postInteractionService';
import Dialog from './moderation/Dialog';
import PersonRow, { PersonRowsLoading } from './post/PersonRow';

export interface PostInsightsModalProps {
  postId: string;
  ownerId: string;
  onClose: () => void;
  onNavigateToProfile?: (user: any) => void;
}

const TABS = [
  { id: 'likes', label: 'Likes', empty: 'No likes yet.' },
  { id: 'comments', label: 'Comments', empty: 'No comments yet.' },
  { id: 'shares', label: 'Shares', empty: 'Nobody has shared this post yet.' },
  { id: 'saves', label: 'Saves', empty: 'Nobody has saved this post yet.' },
] as const;

/** Who liked, commented on, shared and saved your post. Live while it is open. */
export default function PostInsightsModal({ postId, ownerId, onClose, onNavigateToProfile }: PostInsightsModalProps) {
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('likes');
  const ids = useId();
  const { data, isPending, isError, refetch } = useQuery({ queryKey: ['post-insights', postId], queryFn: () => getPostInsights(postId, ownerId), staleTime: 0 });
  useEffect(() => subscribeToPostInteractions(postId, () => void refetch()), [postId, refetch]);

  const current = TABS.find((t) => t.id === tab)!;
  const rows: any[] = data?.[tab] ?? [];
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const next = TABS[(TABS.findIndex((t) => t.id === tab) + step + TABS.length) % TABS.length].id;
    setTab(next);
    document.getElementById(`${ids}-${next}`)?.focus();
  };

  return (
    <Dialog open onClose={onClose} title="Post insights" description="Only you can see this.">
      <div className="insight-tabs" role="tablist" aria-label="Kinds of activity" onKeyDown={onKeyDown}>
        {TABS.map((t) => (
          <button key={t.id} id={`${ids}-${t.id}`} type="button" role="tab" aria-selected={t.id === tab} aria-controls={`${ids}-panel`} tabIndex={t.id === tab ? 0 : -1} onClick={() => setTab(t.id)}>
            <strong>{data ? compactNumber(data.counts[t.id]) : '–'}</strong>
            <span>{t.label}</span>
          </button>
        ))}
      </div>
      <div id={`${ids}-panel`} className="insight-panel" role="tabpanel" aria-labelledby={`${ids}-${tab}`}>
        {isPending ? (
          <PersonRowsLoading />
        ) : isError ? (
          <p className="comments-note" role="alert">The insights could not be loaded. <button type="button" className="comment-act" onClick={() => void refetch()}>Try again</button></p>
        ) : rows.length === 0 ? (
          <p className="comments-note">{current.empty}</p>
        ) : (
          <ul className="person-list">
            {rows.map((row) => {
              const person = tab === 'likes' ? row : tab === 'comments' ? row.profile : row.user;
              return (
                <PersonRow
                  key={`${row.id}-${row.created_at}`}
                  person={person}
                  detail={tab === 'comments' ? row.content : `@${person.username}`}
                  action={<time className="person-time" dateTime={row.created_at} title={new Date(row.created_at).toLocaleString()}>{relativeTime(row.created_at)}</time>}
                  onOpen={onNavigateToProfile && (() => { onClose(); onNavigateToProfile(person); })}
                />
              );
            })}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
