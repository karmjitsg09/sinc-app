'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Check, Link as LinkIcon, Search, Send, Share2 } from 'lucide-react';
import { chatErrorText, conversationTitle, otherMember, sharedMessage, type SharedRef } from '@sinc/shared';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import ChatAvatar from '../../messaging/components/ChatAvatar';
import { useDebounced } from '../../messaging/hooks/useChat';
import { useConversations } from '../../messaging/hooks/useConversations';
import { getChatClient } from '../../messaging/services/chatClient';
import { getAppProfiles, recordPostShare } from '../../lib/postInteractionService';
import { copyShareLink, shareLink } from '../../lib/postLink';
import VerifiedBadge from '../common/VerifiedBadge';
import Dialog from '../moderation/Dialog';

interface Props {
  item: SharedRef;
  onClose: () => void;
  /** Said above the list, for example who will be able to open it. */
  note?: string;
  /** Called for each member who had not received the post before. */
  onShared?: () => void;
}

/** A member, or a group this member is in. */
interface Target {
  key: string;
  name: string;
  detail: string;
  avatar?: string | null;
  personId?: string;
  groupId?: string;
}

const NOTE_MAX = 1000;
const names = (list: Target[]) => (list.length > 2 ? `${list[0].name} and ${list.length - 1} others` : list.map((t) => t.name).join(' and '));

/** Sends a post, story or profile to one or more chats with an optional message, or takes its link elsewhere. */
export default function ShareSheet({ item, onClose, note: info, onShared }: Props) {
  const { user } = useAuth();
  const me = user?.id ?? '';
  const toast = useToast();
  const [typed, setTyped] = useState('');
  const search = useDebounced(typed.trim(), 250);
  const [chosen, setChosen] = useState<Target[]>([]);
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [started, setStarted] = useState(false);
  const busy = useRef(false);
  const open = useRef(false);
  useEffect(() => {
    open.current = true;
    return () => void (open.current = false);
  }, []);
  // The messages made for each chat, so trying again sends those and never a second copy.
  const made = useRef(new Map<string, string[]>());

  const { conversations, loading } = useConversations(me);
  const people = useQuery({
    queryKey: ['share-people', me, search],
    queryFn: () => getAppProfiles(me, search),
    enabled: !!me,
    placeholderData: keepPreviousData,
  });

  const recent = useMemo(() => conversations.filter((c) => !c.is_blocked).flatMap((c): Target[] => {
    const other = otherMember(c, me);
    if (c.type === 'group') return [{ key: c.id, groupId: c.id, name: conversationTitle(c, me), detail: `${c.members.length} people` }];
    return other ? [{ key: other.id, personId: other.id, name: conversationTitle(c, me), detail: `@${other.username}`, avatar: other.avatar_url }] : [];
  }), [conversations, me]);

  const wanted = typed.trim().toLowerCase();
  const matching = recent.filter((t) => `${t.name} ${t.detail}`.toLowerCase().includes(wanted));
  // Someone picked from a search stays in sight once the search is cleared.
  const shownRecent = wanted ? matching : [...chosen.filter((t) => !recent.some((r) => r.key === t.key)), ...recent];
  const others = (people.data ?? [])
    .map((p): Target => ({ key: p.id, personId: p.id, name: p.name, detail: `@${p.username}`, avatar: p.avatar_url }))
    .filter((t) => !shownRecent.some((r) => r.key === t.key));
  const searching = wanted !== search.toLowerCase() || people.isPlaceholderData;

  const toggle = (t: Target) => {
    setFailed(({ [t.key]: _, ...rest }) => rest);
    setChosen((now) => (now.some((x) => x.key === t.key) ? now.filter((x) => x.key !== t.key) : [...now, t]));
  };

  /** Done only when the messages are stored, not when they were handed over. */
  const deliver = async (t: Target) => {
    const client = getChatClient(me);
    const earlier = made.current.get(t.key);
    if (earlier) earlier.forEach((id) => client.retry(id));
    else {
      const conversationId = t.groupId ?? (await client.openDirect(t.personId!));
      const texts = [sharedMessage(item, window.location.origin), note.trim()];
      made.current.set(t.key, texts.map((text) => client.send({ conversationId, text })).filter((id) => id !== undefined));
    }
    await Promise.all(made.current.get(t.key)!.map((id) => client.settled(id)));
    if (item.kind !== 'post' || !t.personId) return;
    // The post did arrive; only its count is behind.
    await recordPostShare(item.id, me, t.personId).then((first) => first && onShared?.(), (e) => console.error('[ShareSheet] The share was not counted:', e));
  };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy.current || !chosen.length) return;
    busy.current = true;
    setSending(true);
    setStarted(true);
    setFailed({});
    const results = await Promise.allSettled(chosen.map(deliver));
    const problems = chosen.flatMap((t, i) => {
      const r = results[i];
      return r.status === 'rejected' ? [[t, chatErrorText(r.reason)] as const] : [];
    });
    const sent = chosen.filter((t) => !problems.some(([p]) => p.key === t.key));
    if (sent.length) toast.success(`Sent to ${names(sent)}`);
    busy.current = false;
    if (!problems.length) return onClose();
    // Closed in the meantime. What was not sent waits in the chat with a Retry button.
    if (!open.current) return toast.error(`Not sent to ${names(problems.map(([t]) => t))}. Open the chat to try again.`);
    setChosen(problems.map(([t]) => t));
    setFailed(Object.fromEntries(problems.map(([t, why]) => [t.key, why])));
    setSending(false);
  };

  const shareElsewhere = async () => {
    try {
      await navigator.share({ url: shareLink(item) });
    } catch (err) {
      if ((err as Error).name !== 'AbortError') toast.error('Could not open the share menu. Copy the link instead.');
    }
  };

  const tiles = (list: Target[], label: string) => (
    <ul className="share-grid" aria-label={label}>
      {list.map((t) => {
        const on = chosen.some((c) => c.key === t.key);
        return (
          <li key={t.key}>
            <button type="button" className={`share-tile${failed[t.key] ? ' is-failed' : ''}`} aria-pressed={on} disabled={sending} onClick={() => toggle(t)} aria-label={`${t.name}, ${t.detail}`}>
              <span className="share-tile-face">
                <ChatAvatar name={t.name} url={t.avatar} group={!!t.groupId} size={60} />
                {on && <span className="share-tile-check"><Check size={14} strokeWidth={3} aria-hidden="true" /></span>}
              </span>
              <span className="share-tile-name">{t.name}{t.personId && <> <VerifiedBadge userId={t.personId} size={12} /></>}</span>
              <span className="share-tile-detail">{t.detail}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
  const firstProblem = Object.values(failed)[0];

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Share ${item.kind === 'story' ? 'update' : item.kind}`}
      description={info}
      footer={chosen.length ? (
        <form className="share-compose" onSubmit={(e) => void send(e)}>
          {firstProblem && <p className="share-problem" role="alert">Not sent to {names(chosen)}. {firstProblem}</p>}
          <input type="text" value={note} maxLength={NOTE_MAX} onChange={(e) => setNote(e.target.value)} placeholder="Add a message" aria-label="Add a message" disabled={started} autoComplete="off" enterKeyHint="send" />
          <button type="submit" className="sinc-btn sinc-btn-primary" disabled={sending}>
            {sending ? <span className="share-spinner" aria-hidden="true" /> : <Send size={17} aria-hidden="true" />}
            {sending ? 'Sending…' : firstProblem ? 'Try again' : chosen.length > 1 ? `Send to ${chosen.length}` : 'Send'}
          </button>
        </form>
      ) : (
        <div className="share-links">
          <button type="button" className="sinc-btn sinc-btn-secondary" onClick={() => void copyShareLink(item)}><LinkIcon size={17} aria-hidden="true" />Copy link</button>
          {typeof navigator !== 'undefined' && 'share' in navigator && (
            <button type="button" className="sinc-btn sinc-btn-secondary" onClick={() => void shareElsewhere()}><Share2 size={17} aria-hidden="true" />More options</button>
          )}
        </div>
      )}
    >
      <label className="share-search">
        <Search size={18} aria-hidden="true" />
        <input data-autofocus type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Search people and groups" aria-label="Search people and groups" disabled={sending} />
      </label>
      <div className="share-people">
        {shownRecent.length > 0 && <><h3>{wanted ? 'Your chats' : 'Recent'}</h3>{tiles(shownRecent, 'Recent')}</>}
        {(loading || people.isPending) && !shownRecent.length ? (
          <div className="share-grid" role="status" aria-label="Loading people">{Array.from({ length: 8 }, (_, i) => <span key={i} className="share-tile is-loading"><span className="sinc-skeleton" /><span className="sinc-skeleton" /></span>)}</div>
        ) : people.isError ? (
          <p className="comments-note" role="alert">People could not be loaded. <button type="button" className="comment-act" onClick={() => void people.refetch()}>Try again</button></p>
        ) : others.length > 0 ? (
          <><h3>{shownRecent.length ? 'More people' : 'People'}</h3>{tiles(others, 'More people')}</>
        ) : !shownRecent.length && (
          <p className="comments-note" role="status">{searching ? 'Searching…' : wanted ? `Nobody found for “${typed.trim()}”.` : 'There is nobody to send this to yet.'}</p>
        )}
      </div>
    </Dialog>
  );
}
