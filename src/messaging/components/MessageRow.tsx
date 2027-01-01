'use client';

import React, { memo, useRef, useState } from 'react';
import { AlertCircle, Ban, Check, CheckCheck, ChevronDown, Clock, Forward, Reply, SmilePlus } from 'lucide-react';
import {
  attachmentKind, clockTime, conversationTitle, firstName, groupReactions, isEmojiOnly, messageText, parseAppLink, parseShared, splitLinks, splitMatches,
  type ChatAttachment, type ChatConversation, type ChatMessage, type DeliveryStatus, type OutboxItem,
} from '@sinc/shared';
import { useChatContext, type ChatPlace } from '../ChatContext';
import { anchorBelow, type MenuAnchor } from './ActionMenu';
import ChatAvatar from './ChatAvatar';
import { FileCard, MediaThumb } from './Attachments';
import LinkPreview from './shared/LinkPreview';
import SharedContent from './shared/SharedContent';
import VerifiedBadge from '@/components/common/VerifiedBadge';

const STATUS_LABEL: Record<DeliveryStatus, string> = { sent: 'Sent', delivered: 'Delivered', read: 'Read' };

export function Ticks({ status }: { status: DeliveryStatus }) {
  const Icon = status === 'sent' ? Check : CheckCheck;
  return <Icon size={15} className={`chat-ticks is-${status}`} role="img" aria-label={STATUS_LABEL[status]} />;
}

function MessageBody({ text, query }: { text: string; query: string }) {
  return (
    <p className="chat-text">
      {splitLinks(text).map((p, i) =>
        p.type === 'link'
          ? <a key={i} href={p.value} target="_blank" rel="noopener noreferrer nofollow">{p.value}</a>
          : splitMatches(p.value, query).map((x, j) => (x.type === 'match' ? <mark key={`${i}-${j}`}>{x.value}</mark> : x.value)))}
    </p>
  );
}

export interface MessageRowProps {
  message: ChatMessage;
  conversation: ChatConversation;
  first: boolean;
  last: boolean;
  status?: DeliveryStatus;
  pending?: OutboxItem<File>;
  flash?: boolean;
  query: string;
  onMenu: (m: ChatMessage, at: MenuAnchor) => void;
  onReact: (m: ChatMessage, emoji: string) => void;
  onPickReaction: (m: ChatMessage, at: MenuAnchor) => void;
  onReply: (m: ChatMessage) => void;
  onJump: (id: string, createdAt: string) => void;
  onOpenMedia: (items: ChatAttachment[], index: number) => void;
}

/** What the first link of a message shows under its words. */
function LinkedContent({ text, place }: { text: string; place: ChatPlace }) {
  const link = splitLinks(text).find((p) => p.type === 'link')?.value;
  if (!link) return null;
  const item = parseAppLink(link, window.location.origin);
  if (item) return <SharedContent item={item} place={place} />;
  return link.startsWith(`${window.location.origin}/`) ? null : <LinkPreview url={link} />;
}

const SWIPE = 56;

function MessageRow({ message: m, conversation, first, last, status, pending, flash, query, onMenu, onReact, onPickReaction, onReply, onJump, onOpenMedia }: MessageRowProps) {
  const { me, client } = useChatContext();
  const [drag, setDrag] = useState(0);
  const press = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout>; swiping: boolean } | null>(null);
  const suppressClick = useRef(false);

  if (m.kind === 'system') return <p className="chat-system" data-message={m.id}>{m.content}</p>;

  const mine = m.sender_id === me;
  const group = conversation.type === 'group';
  const nameOf = (id: string) => (id === me ? 'You' : firstName(conversation.members.find((x) => x.id === id)?.name));
  const live = !m.deleted_at && !pending;
  const canReply = live && !conversation.is_blocked;
  const shared = m.deleted_at ? null : parseShared(m.content, window.location.origin);
  const place = { id: m.id, createdAt: m.created_at, conversationId: m.conversation_id };
  const files = m.attachments.filter((a) => attachmentKind(a.mime) === 'file');
  const media = m.attachments.filter((a) => attachmentKind(a.mime) !== 'file');
  const big = !m.deleted_at && !m.attachments.length && !m.reply_to && isEmojiOnly(m.content);

  // Files still on this device are shown from there; their paths do not exist yet.
  const waiting = pending ? pending.files.map((f) => ({ path: '', name: f.name, mime: f.mime, size: f.size, width: f.width, height: f.height, url: f.previewUrl })) : [];

  const endPress = () => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
    setDrag(0);
  };
  const touch = live
    ? {
        onPointerDown: (e: React.PointerEvent) => {
          suppressClick.current = false;
          if (e.pointerType !== 'touch') return;
          const { clientX: x, clientY: y } = e;
          press.current = { x, y, swiping: false, timer: setTimeout(() => { suppressClick.current = true; press.current = null; onMenu(m, { x, y }); }, 450) };
        },
        onPointerMove: (e: React.PointerEvent) => {
          const p = press.current;
          if (!p) return;
          const dx = e.clientX - p.x;
          const dy = Math.abs(e.clientY - p.y);
          if (!p.swiping && dy > 8) return endPress();
          if (!p.swiping && dx > 12 && canReply) {
            clearTimeout(p.timer);
            p.swiping = true;
            suppressClick.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
          }
          if (p.swiping) setDrag(Math.max(0, Math.min(dx - 12, SWIPE + 16)));
        },
        onPointerUp: () => {
          if (press.current?.swiping && drag >= SWIPE) onReply(m);
          endPress();
        },
        // The browser took the gesture over for scrolling.
        onPointerCancel: endPress,
      }
    : {};

  const tools = live && (
    <div className="chat-tools">
      {canReply && <button type="button" aria-label="React" title="React" aria-haspopup="menu" onClick={(e) => onPickReaction(m, anchorBelow(e.currentTarget))}><SmilePlus size={17} /></button>}
      {canReply && <button type="button" aria-label="Reply" title="Reply" onClick={() => onReply(m)}><Reply size={17} /></button>}
      <button type="button" aria-label="More options" title="More options" aria-haspopup="menu" onClick={(e) => onMenu(m, anchorBelow(e.currentTarget))}><ChevronDown size={17} /></button>
    </div>
  );
  // A card or picture carries the tools in its own corner. Words are too small for that and have them beside the bubble.
  const hasMedia = media.length + waiting.length > 0;
  const hasLink = live && !shared && !m.attachments.length && m.content.includes('://');
  const framed = hasMedia || !!shared || hasLink;

  return (
    <div className={`chat-msg${mine ? ' is-mine' : ''}${first ? ' is-first' : ''}${last ? ' is-last' : ''}${flash ? ' is-flash' : ''}`} data-message={m.id} onContextMenu={live ? (e) => { e.preventDefault(); onMenu(m, { x: e.clientX, y: e.clientY }); } : undefined}>
      {drag > 0 && <span className="chat-swipe" style={{ opacity: Math.min(1, drag / SWIPE) }}><Reply size={18} aria-hidden="true" /></span>}
      {group && !mine && <span className="chat-msg-avatar">{last && <ChatAvatar name={m.sender?.name ?? 'Member'} url={m.sender?.avatar_url} size={28} />}</span>}
      <div className="chat-msg-col" style={drag ? { transform: `translateX(${drag}px)` } : undefined} onClickCapture={(e) => { if (suppressClick.current) { e.preventDefault(); e.stopPropagation(); suppressClick.current = false; } }} {...touch}>
        {group && !mine && first && <span className="chat-msg-name">{m.sender?.name ?? 'Deleted account'} <VerifiedBadge userId={m.sender_id} size={13} /></span>}
        <div className={`chat-bubble${big ? ' is-big' : ''}${hasMedia ? ' has-media' : ''}${m.deleted_at ? ' is-deleted' : ''}${shared ? ' is-shared' : ''}`}>
          {m.forwarded && !m.deleted_at && <span className="chat-forwarded"><Forward size={13} aria-hidden="true" />Forwarded</span>}
          {m.reply_to && !m.deleted_at && (
            <button type="button" className="chat-quote" onClick={() => onJump(m.reply_to!.id, m.reply_to!.created_at)}>
              <strong>{nameOf(m.reply_to.sender_id)}</strong>
              <span>{messageText(m.reply_to)}</span>
            </button>
          )}
          {hasMedia && (
            <div className="chat-frame">
              <div className="chat-media-grid" data-count={Math.min(media.length + waiting.filter((w) => attachmentKind(w.mime) !== 'file').length, 4)}>
                {media.map((a, i) => <MediaThumb key={a.path} attachment={a} single={media.length === 1} onOpen={() => onOpenMedia(media, i)} />)}
                {!media.length && waiting.filter((w) => attachmentKind(w.mime) !== 'file').map((w, i) => <MediaThumb key={i} attachment={w} localUrl={w.url} single={waiting.length === 1} />)}
              </div>
              {tools}
            </div>
          )}
          {files.map((a) => <FileCard key={a.path} attachment={a} />)}
          {!files.length && waiting.filter((w) => attachmentKind(w.mime) === 'file').map((w, i) => <FileCard key={i} attachment={w} pending />)}
          {m.deleted_at ? <p className="chat-text"><Ban size={14} aria-hidden="true" /> {mine ? 'You deleted this message' : 'This message was deleted'}</p>
            : shared ? <div className="chat-frame"><SharedContent item={shared} place={place} />{!hasMedia && tools}</div>
            : m.content && <MessageBody text={m.content} query={query} />}
          {hasLink && <div className="chat-frame"><LinkedContent text={m.content} place={place} />{tools}</div>}
          <span className="chat-meta">
            {m.edited_at && !m.deleted_at && <span>Edited</span>}
            <time dateTime={m.created_at}>{clockTime(m.created_at)}</time>
            {pending?.state === 'sending' && <Clock size={13} role="img" aria-label="Sending" />}
            {status && !m.deleted_at && <Ticks status={status} />}
          </span>
        </div>
        {pending?.state === 'sending' && pending.files.length > 0 && (
          <span className="chat-upload" role="progressbar" aria-label="Uploading" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pending.progress * 100)}><span style={{ transform: `scaleX(${pending.progress})` }} /></span>
        )}
        {pending?.state === 'failed' && (
          <div className="chat-failed" role="alert">
            <AlertCircle size={14} aria-hidden="true" />
            <span>Not sent. {pending.error}</span>
            <button type="button" onClick={() => client.retry(m.id)}>Retry</button>
            <button type="button" onClick={() => client.discard(m.id)}>Delete</button>
          </div>
        )}
        {m.reactions.length > 0 && !m.deleted_at && (
          <div className="chat-reactions">
            {groupReactions(m.reactions, me).map((r) => (
              <button key={r.emoji} type="button" aria-pressed={r.mine} title={r.users.map(nameOf).join(', ')} aria-label={`${r.emoji} from ${r.users.map(nameOf).join(', ')}`} onClick={() => onReact(m, r.emoji)}>
                {r.emoji}{r.count > 1 && <span>{r.count}</span>}
              </button>
            ))}
          </div>
        )}
        {!framed && tools}
      </div>
    </div>
  );
}

export const describeChat = (c: ChatConversation, me: string) => (c.type === 'group' ? conversationTitle(c, me) : firstName(conversationTitle(c, me)));

export default memo(MessageRow);
