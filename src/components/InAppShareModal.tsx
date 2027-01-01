'use client';

import React, { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Check, Link as LinkIcon, Search, Share2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { getAppProfiles, sharePost } from '../lib/postInteractionService';
import { copyPostLink, postLink } from '../lib/postLink';
import Dialog from './moderation/Dialog';
import PersonRow, { PersonRowsLoading } from './post/PersonRow';

export interface InAppShareModalProps {
  postId: string;
  onClose: () => void;
  /** Called for each member who had not received the post before. */
  onShared: () => void;
}

/** Send a post to one or more members as a message, or take its link elsewhere. */
export default function InAppShareModal({ postId, onClose, onShared }: InAppShareModalProps) {
  const { user } = useAuth();
  const toast = useToast();
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [sent, setSent] = useState<Record<string, 'sending' | 'sent'>>({});
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), 250);
    return () => clearTimeout(timer);
  }, [typed]);

  const { data: people, isPending, isError, refetch } = useQuery({
    queryKey: ['share-people', user?.id, search],
    queryFn: () => getAppProfiles(user!.id, search),
    enabled: !!user?.id,
    placeholderData: keepPreviousData,
  });

  const send = async (person: { id: string; name: string }) => {
    if (!user?.id || sent[person.id]) return;
    setSent((now) => ({ ...now, [person.id]: 'sending' }));
    try {
      if (await sharePost(postId, user.id, person.id)) onShared();
      setSent((now) => ({ ...now, [person.id]: 'sent' }));
    } catch (err) {
      console.error('[InAppShareModal] Share error:', err);
      setSent(({ [person.id]: _, ...rest }) => rest);
      toast.error(`Could not send the post to ${person.name}. Please try again.`);
    }
  };

  const shareElsewhere = async () => {
    try {
      await navigator.share({ url: postLink(postId) });
    } catch (err) {
      if ((err as Error).name !== 'AbortError') toast.error('Could not open the share menu. Copy the link instead.');
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Share post"
      footer={
        <div className="share-links">
          <button type="button" className="sinc-btn sinc-btn-secondary" onClick={() => void copyPostLink(postId)}><LinkIcon size={17} aria-hidden="true" />Copy link</button>
          {typeof navigator !== 'undefined' && 'share' in navigator && (
            <button type="button" className="sinc-btn sinc-btn-secondary" onClick={() => void shareElsewhere()}><Share2 size={17} aria-hidden="true" />More options</button>
          )}
        </div>
      }
    >
      <label className="share-search">
        <Search size={18} aria-hidden="true" />
        <input data-autofocus type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Search people" aria-label="Search people" />
      </label>
      <div className="share-people">
        {isPending ? (
          <PersonRowsLoading />
        ) : isError ? (
          <p className="comments-note" role="alert">People could not be loaded. <button type="button" className="comment-act" onClick={() => void refetch()}>Try again</button></p>
        ) : people.length === 0 ? (
          <p className="comments-note">{search ? `Nobody found for “${search}”.` : 'There is nobody to send this to yet.'}</p>
        ) : (
          <ul className="person-list">
            {people.map((p) => (
              <PersonRow
                key={p.id}
                person={p}
                action={
                  <button type="button" className={`sinc-btn ${sent[p.id] === 'sent' ? 'sinc-btn-ghost' : 'sinc-btn-primary'} share-send`} onClick={() => void send(p)} disabled={!!sent[p.id]} aria-label={sent[p.id] === 'sent' ? `Sent to ${p.name}` : `Send to ${p.name}`}>
                    {sent[p.id] === 'sent' ? <><Check size={16} aria-hidden="true" />Sent</> : sent[p.id] ? 'Sending…' : 'Send'}
                  </button>
                }
              />
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
