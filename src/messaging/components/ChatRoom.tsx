'use client';

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowLeft, ChevronDown, ChevronUp, Copy, Flag, Forward, Info, Link as LinkIcon, Paperclip, Pencil, Reply, Search, SmilePlus, Trash2, X } from 'lucide-react';
import {
  chatErrorText, chatKeys, continuesGroup, conversationTitle, dayKey, dayLabel, deliveryStatus, firstName, formatExactActivityTime, isEditable, lastSeenLabel, messageText, otherMember, parseShared, QUICK_REACTIONS,
  type ChatAttachment, type ChatConversation, type ChatMessage,
} from '@sinc/shared';
import ReportDialog from '../../components/moderation/ReportDialog';
import { useToast } from '../../context/ToastContext';
import { copyShareLink } from '../../lib/postLink';
import { useChatContext } from '../ChatContext';
import { useDebounced, useHistory, useOutbox, useTyping } from '../hooks/useChat';
import ActionMenu, { type MenuAnchor } from './ActionMenu';
import { ConversationAvatar } from './ChatAvatar';
import Composer, { type ComposerHandle, type ComposerMode } from './Composer';
import { ConfirmDialog, ForwardDialog } from './Dialogs';
import EmojiPicker from './EmojiPicker';
import { Lightbox } from './Attachments';
import MessageRow, { describeChat } from './MessageRow';
import VerifiedBadge from '@/components/common/VerifiedBadge';

export interface JumpTarget {
  id: string;
  createdAt: string;
}

interface Props {
  conversation: ChatConversation;
  conversations: ChatConversation[];
  jump: JumpTarget | null;
  onJumped: () => void;
  onBack: () => void;
  infoOpen: boolean;
  onToggleInfo: () => void;
}

type Overlay =
  | { type: 'menu' | 'react'; message: ChatMessage; at: MenuAnchor }
  | { type: 'forward' | 'delete' | 'report'; message: ChatMessage }
  | { type: 'media'; items: ChatAttachment[]; index: number };

const NEAR_BOTTOM = 80;

export default function ChatRoom({ conversation: c, conversations, jump, onJumped, onBack, infoOpen, onToggleInfo }: Props) {
  const { me, client, openProfile } = useChatContext();
  const toast = useToast();
  const { messages: saved, query: history } = useHistory(me, c.id);
  const outbox = useOutbox(me, c.id);
  const { typing, onTyping, onStopped, clear: clearTyping } = useTyping(me, c.id, !c.is_blocked);

  const [mode, setMode] = useState<ComposerMode>(null);
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [dropping, setDropping] = useState(false);
  const [away, setAway] = useState(false);
  const [unseen, setUnseen] = useState(0);
  const [target, setTarget] = useState<JumpTarget | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [searchText, setSearchText] = useState<string | null>(null);
  const [hit, setHit] = useState(0);
  // Where this member had read up to on opening, for the "New messages" line. Fixed while the chat is open.
  const [readUpTo] = useState(() => (c.unread_count > 0 ? Date.parse(c.members.find((m) => m.id === me)?.last_read_at ?? '') || 0 : null));

  const composer = useRef<ComposerHandle>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const view = useRef({ stick: true, height: 0, first: '', last: '', ready: false, top: 0, anchor: null as { el: Element; at: number } | null });
  const drags = useRef(0);

  const title = conversationTitle(c, me);
  const other = otherMember(c, me);
  const nameOf = useCallback((id: string) => (id === me ? 'yourself' : firstName(c.members.find((m) => m.id === id)?.name)), [c.members, me]);

  const messages = useMemo(() => {
    const sent = new Set(saved.map((m) => m.client_id));
    return [...saved, ...outbox.filter((o) => !sent.has(o.message.client_id)).map((o) => o.message)];
  }, [saved, outbox]);
  const firstUnread = useMemo(() => (readUpTo === null ? null : saved.find((m) => m.sender_id !== me && m.kind === 'text' && Date.parse(m.created_at) > readUpTo)?.id ?? null), [saved, readUpTo, me]);

  // On screen means read. Leaving the chat stops that.
  useEffect(() => {
    client.setOpen(c.id);
    return () => client.setOpen(null);
  }, [client, c.id]);

  const last = messages[messages.length - 1];
  useEffect(() => {
    if (last && last.sender_id !== me) clearTyping(last.sender_id);
  }, [last, me, clearTyping]);

  // ── Scrolling ─────────────────────────────────────────────────────────────
  const toBottom = useCallback((smooth = false) => {
    const el = scroller.current;
    if (!el) return;
    view.current.stick = true;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
  }, []);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !messages.length) return;
    const v = view.current;
    const firstId = messages[0].id;
    const lastMessage = messages[messages.length - 1];
    // A sent message keeps its client id when the stored copy replaces it.
    const lastId = lastMessage.client_id ?? lastMessage.id;
    if (!v.ready) {
      v.ready = true;
      const line = firstUnread && el.querySelector<HTMLElement>('.chat-unread-line');
      if (line) {
        el.scrollTop = Math.max(0, line.offsetTop - 64);
        v.stick = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM;
      } else toBottom();
    } else if (firstId !== v.first && lastId === v.last) {
      // Older messages went in above: keep the same message under the reader's eyes.
      el.scrollTop += el.scrollHeight - v.height;
    } else if (lastId !== v.last) {
      if (lastMessage.sender_id === me || v.stick) toBottom(true);
      else setUnseen((n) => n + 1);
    }
    v.first = firstId;
    v.last = lastId;
    v.height = el.scrollHeight;
  }, [messages, firstUnread, me, toBottom]);

  // Shared posts and images loading, the keyboard opening or a growing composer must not move what is being read:
  // the newest message when that is in view, otherwise the first message on screen.
  useEffect(() => {
    const el = scroller.current;
    if (!el || !content.current) return;
    const observer = new ResizeObserver(() => {
      const v = view.current;
      if (v.stick) el.scrollTop = el.scrollHeight;
      else if (v.anchor?.el.isConnected) {
        const moved = v.anchor.el.getBoundingClientRect().top - el.getBoundingClientRect().top - v.anchor.at;
        if (Math.abs(moved) > 1) el.scrollTop += moved;
      }
      v.height = el.scrollHeight;
    });
    observer.observe(el);
    observer.observe(content.current);
    return () => observer.disconnect();
  }, []);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
    const v = view.current;
    // Only moving up leaves the newest message. On the way down to it, it can still grow.
    if (gap < NEAR_BOTTOM) v.stick = true;
    else if (el.scrollTop < v.top) v.stick = false;
    v.top = el.scrollTop;
    if (!v.stick) {
      const box = el.getBoundingClientRect().top;
      for (const row of el.querySelectorAll('[data-message]')) {
        const at = row.getBoundingClientRect().top - box;
        if (at < 0) continue;
        v.anchor = { el: row, at };
        break;
      }
    }
    setAway(gap > 320);
    if (gap < NEAR_BOTTOM) setUnseen(0);
  };

  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = history;
  useEffect(() => {
    if (!top.current || !hasNextPage || isFetchingNextPage || isFetchNextPageError) return;
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && void fetchNextPage(), { root: scroller.current, rootMargin: '500px 0px 0px' });
    observer.observe(top.current);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage, messages.length]);

  // ── Jumping to a message, loading back to it when needed ──────────────────
  const onJump = useCallback((id: string, createdAt: string) => setTarget({ id, createdAt }), []);
  const wanted = target ?? jump;
  useEffect(() => {
    if (!wanted || !messages.length) return;
    const box = scroller.current;
    const el = box?.querySelector<HTMLElement>(`[data-message="${CSS.escape(wanted.id)}"]`);
    if (box && el) {
      view.current.stick = false;
      // Not scrollIntoView: that would also scroll the page around the chat.
      box.scrollTop += el.getBoundingClientRect().top - box.getBoundingClientRect().top - (box.clientHeight - el.offsetHeight) / 2;
      setFlash(wanted.id);
    } else if (hasNextPage && Date.parse(messages[0].created_at) > Date.parse(wanted.createdAt)) {
      if (!isFetchingNextPage && !isFetchNextPageError) void fetchNextPage();
      return;
    } else {
      toast.info('That message is no longer available.');
    }
    setTarget(null);
    if (jump) onJumped();
  }, [wanted, jump, onJumped, messages, hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage, toast]);
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 1600);
    return () => clearTimeout(t);
  }, [flash]);

  // ── Search inside the conversation ────────────────────────────────────────
  const searching = searchText !== null;
  const term = useDebounced((searchText ?? '').trim());
  const results = useQuery({ queryKey: chatKeys.search(me, c.id, term), queryFn: () => client.search(term, c.id), enabled: searching && term.length >= 2, staleTime: 30_000 });
  const hits = searching && term.length >= 2 ? results.data ?? [] : [];
  const goToHit = (i: number) => {
    const next = (i + hits.length) % hits.length;
    setHit(next);
    onJump(hits[next].id, hits[next].created_at);
  };
  const [shownFor, setShownFor] = useState('');
  if (hits.length > 0 && shownFor !== term) {
    setShownFor(term);
    setHit(0);
    setTarget({ id: hits[0].id, createdAt: hits[0].created_at });
  }

  // ── Message actions ───────────────────────────────────────────────────────
  const attempt = useCallback((work: Promise<unknown>) => void work.catch((e) => toast.error(chatErrorText(e))), [toast]);
  const onReact = useCallback((m: ChatMessage, emoji: string) => {
    attempt(client.react(m, m.reactions.some((r) => r.user_id === me && r.emoji === emoji) ? null : emoji));
  }, [attempt, client, me]);
  const onMenu = useCallback((message: ChatMessage, at: MenuAnchor) => setOverlay({ type: 'menu', message, at }), []);
  const onPickReaction = useCallback((message: ChatMessage, at: MenuAnchor) => setOverlay({ type: 'react', message, at }), []);
  const onReply = useCallback((message: ChatMessage) => setMode({ type: 'reply', message }), []);
  const onOpenMedia = useCallback((items: ChatAttachment[], index: number) => setOverlay({ type: 'media', items, index }), []);
  const close = () => setOverlay(null);

  const menuActions = (m: ChatMessage) => {
    const mine = m.sender_id === me;
    const shared = parseShared(m.content, window.location.origin);
    const copyable = m.content && !shared;
    return [
      ...(c.is_blocked ? [] : [{ label: 'Reply', icon: Reply, onSelect: () => onReply(m) }]),
      ...(copyable ? [{ label: 'Copy text', icon: Copy, onSelect: () => void navigator.clipboard.writeText(m.content).then(() => toast.success('Copied'), () => toast.error('Could not copy. Your browser blocked it.')) }] : []),
      ...(shared ? [{ label: 'Copy link', icon: LinkIcon, onSelect: () => void copyShareLink(shared) }] : []),
      { label: 'Forward', icon: Forward, onSelect: () => setOverlay({ type: 'forward' as const, message: m }) },
      ...(isEditable(m, me) && !c.is_blocked ? [{ label: 'Edit', icon: Pencil, onSelect: () => setMode({ type: 'edit' as const, message: m }) }] : []),
      ...(mine
        ? [{ label: 'Delete for everyone', icon: Trash2, danger: true, onSelect: () => setOverlay({ type: 'delete' as const, message: m }) }]
        : [{ label: 'Report message', icon: Flag, danger: true, onSelect: () => setOverlay({ type: 'report' as const, message: m }) }]),
    ];
  };

  const canWrite = !c.is_blocked && (c.type === 'group' || !!other);
  const typingLabel = typing.length ? (c.type === 'direct' ? 'Typing…' : `${typing.map((id) => firstName(c.members.find((m) => m.id === id)?.name)).slice(0, 2).join(', ')} ${typing.length === 1 ? 'is' : 'are'} typing…`) : '';
  const subtitle = typingLabel || (c.type === 'group' ? c.members.map((m) => (m.id === me ? 'You' : firstName(m.name))).join(', ') : c.is_blocked ? '' : lastSeenLabel(other));

  const hasFiles = (e: React.DragEvent) => canWrite && e.dataTransfer.types.includes('Files');
  return (
    <section
      className="chat-room"
      aria-label={`Conversation with ${title}`}
      onDragEnter={(e) => { if (hasFiles(e)) { e.preventDefault(); drags.current++; setDropping(true); } }}
      onDragOver={(e) => { if (hasFiles(e)) e.preventDefault(); }}
      onDragLeave={(e) => { if (hasFiles(e) && --drags.current <= 0) { drags.current = 0; setDropping(false); } }}
      onDrop={(e) => { if (hasFiles(e)) { e.preventDefault(); drags.current = 0; setDropping(false); composer.current?.addFiles(Array.from(e.dataTransfer.files)); } }}
    >
      <header className="chat-room-head">
        <button type="button" className="chat-icon-btn chat-back" onClick={onBack} aria-label="Back to conversations"><ArrowLeft size={22} /></button>
        <button type="button" className="chat-room-who" onClick={() => (other ? openProfile({ id: other.id }) : onToggleInfo())} aria-label={other ? `View ${title}'s profile` : `${title}, details`}>
          <ConversationAvatar conversation={c} me={me} size={40} />
          <span>
            <strong>{title} <VerifiedBadge userId={other?.id} /></strong>
            {subtitle && (
              <span
                className={typingLabel ? 'is-typing' : other?.online ? 'is-online' : undefined}
                title={!typingLabel && !other?.online && other?.last_seen_at ? formatExactActivityTime(other.last_seen_at) : undefined}
              >
                {subtitle}
              </span>
            )}
          </span>
        </button>
        <button type="button" className="chat-icon-btn" aria-pressed={searching} onClick={() => setSearchText(searching ? null : '')} aria-label="Search in conversation" title="Search in conversation"><Search size={20} /></button>
        <button type="button" className="chat-icon-btn" aria-pressed={infoOpen} onClick={onToggleInfo} aria-label="Conversation details" title="Conversation details"><Info size={20} /></button>
      </header>

      {searching && (
        <form className="chat-find" role="search" onSubmit={(e) => { e.preventDefault(); if (hits.length) goToHit(hit + 1); }}>
          <input type="search" autoFocus value={searchText} onChange={(e) => setSearchText(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setSearchText(null)} placeholder="Search in conversation" aria-label="Search in conversation" />
          <span role="status">{term.length < 2 ? '' : results.isFetching ? 'Searching…' : results.isError ? 'Search failed' : hits.length ? `${hit + 1} of ${hits.length}` : 'No matches'}</span>
          <button type="button" className="chat-icon-btn" disabled={!hits.length} onClick={() => goToHit(hit + 1)} aria-label="Older match"><ChevronUp size={20} /></button>
          <button type="button" className="chat-icon-btn" disabled={!hits.length} onClick={() => goToHit(hit - 1)} aria-label="Newer match"><ChevronDown size={20} /></button>
          <button type="button" className="chat-icon-btn" onClick={() => setSearchText(null)} aria-label="Close search"><X size={20} /></button>
        </form>
      )}

      <div className="chat-stream-wrap">
        <div ref={scroller} className="chat-stream" onScroll={onScroll} role="region" aria-label="Messages">
          <div ref={content} className="chat-stream-inner">
            <div ref={top} />
            {history.isPending ? (
              <div className="chat-stream-skeleton" role="status" aria-label="Loading messages">{[56, 38, 64, 30, 48].map((w, i) => <span key={i} className="chat-skeleton" style={{ width: `${w}%` }} />)}</div>
            ) : history.isError && !saved.length ? (
              <div className="chat-empty"><p>{chatErrorText(history.error)}</p><button type="button" className="sinc-btn sinc-btn-secondary" onClick={() => void history.refetch()}>Try again</button></div>
            ) : (
              <>
                {isFetchingNextPage && <span className="chat-spinner" role="status" aria-label="Loading older messages" />}
                {isFetchNextPageError && <button type="button" className="sinc-btn sinc-btn-secondary chat-older-retry" onClick={() => void fetchNextPage()}>Older messages did not load. Try again</button>}
                {!messages.length && (
                  <div className="chat-empty">
                    <ConversationAvatar conversation={c} me={me} size={72} />
                    <h2>{title} <VerifiedBadge userId={other?.id} /></h2>
                    <p>{canWrite ? `Say hello to ${describeChat(c, me)}.` : 'No messages.'}</p>
                  </div>
                )}
                {messages.map((m, i) => {
                  const prev = messages[i - 1];
                  const next = messages[i + 1];
                  const newDay = !prev || dayKey(prev.created_at) !== dayKey(m.created_at);
                  const unreadLine = m.id === firstUnread;
                  const pending = outbox.find((o) => o.message === m);
                  return (
                    <React.Fragment key={m.client_id ?? m.id}>
                      {newDay && <div className="chat-day"><span>{dayLabel(m.created_at)}</span></div>}
                      {unreadLine && <div className="chat-unread-line"><span>New messages</span></div>}
                      <MessageRow
                        message={m}
                        conversation={c}
                        first={newDay || unreadLine || !continuesGroup(prev, m)}
                        last={!next || next.id === firstUnread || !continuesGroup(m, next)}
                        status={pending ? undefined : deliveryStatus(m, c.members, me)}
                        pending={pending}
                        flash={flash === m.id}
                        query={searching ? term : ''}
                        onMenu={onMenu}
                        onReact={onReact}
                        onPickReaction={onPickReaction}
                        onReply={onReply}
                        onJump={onJump}
                        onOpenMedia={onOpenMedia}
                      />
                    </React.Fragment>
                  );
                })}
              </>
            )}
            {typing.length > 0 && <div className="chat-typing" aria-hidden="true"><span /><span /><span /></div>}
          </div>
        </div>
        {(away || unseen > 0) && (
          <button type="button" className="chat-latest" onClick={() => toBottom(true)} aria-label={unseen ? `${unseen} new messages. Go to latest` : 'Go to latest message'}>
            <ArrowDown size={20} />{unseen > 0 && <span className="chat-badge">{unseen}</span>}
          </button>
        )}
      </div>
      <p className="sinc-visually-hidden" aria-live="polite">{last && last.sender_id !== me && last.kind === 'text' ? `${last.sender?.name ?? 'Message'}: ${messageText(last)}` : ''}</p>

      {canWrite ? (
        <Composer conversationId={c.id} recipient={describeChat(c, me)} mode={mode} onModeChange={setMode} onTyping={onTyping} onStopped={onStopped} authorName={nameOf} handle={composer} />
      ) : (
        <p className="chat-closed">{c.is_blocked ? 'You cannot message this person because one of you has blocked the other.' : 'This person deleted their account, so you can no longer send messages here.'}</p>
      )}
      {dropping && <div className="chat-drop" aria-hidden="true"><Paperclip size={28} />Drop files to attach them</div>}

      {overlay?.type === 'menu' && (
        <ActionMenu
          anchor={overlay.at}
          label="Message options"
          onClose={close}
          actions={menuActions(overlay.message)}
          header={!c.is_blocked && (
            <div className="chat-quick">
              {QUICK_REACTIONS.map((e) => (
                <button key={e} type="button" role="menuitem" className={overlay.message.reactions.some((r) => r.user_id === me && r.emoji === e) ? 'is-on' : undefined} aria-label={`React with ${e}`} onClick={() => { close(); onReact(overlay.message, e); }}>{e}</button>
              ))}
              <button type="button" role="menuitem" aria-label="More reactions" onClick={() => setOverlay({ ...overlay, type: 'react' })}><SmilePlus size={20} /></button>
            </div>
          )}
        />
      )}
      {overlay?.type === 'react' && <EmojiPicker anchor={overlay.at} label="Choose a reaction" onPick={(e) => onReact(overlay.message, e)} onClose={close} />}
      {overlay?.type === 'media' && <Lightbox items={overlay.items} index={overlay.index} onClose={close} />}
      {overlay?.type === 'forward' && <ForwardDialog message={overlay.message} conversations={conversations} onClose={close} />}
      {overlay?.type === 'delete' && <ConfirmDialog title="Delete message?" body="It will be removed for everyone in this conversation. This cannot be undone." action="Delete" onConfirm={() => client.remove(overlay.message)} onClose={close} />}
      {overlay?.type === 'report' && <ReportDialog open onClose={close} targetType="message" targetId={overlay.message.id} />}
    </section>
  );
}
