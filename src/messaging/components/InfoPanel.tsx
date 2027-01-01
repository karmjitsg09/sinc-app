'use client';

import React, { useMemo, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Archive, ArchiveRestore, Ban, Bell, BellOff, Flag, Link2, LogOut, MoreHorizontal, Pencil, Pin, PinOff, ShieldCheck, ShieldOff, Trash2, User, UserMinus, UserPlus, X } from 'lucide-react';
import {
  attachmentKind, CHAT_GROUP_NAME_MAX, chatErrorText, chatKeys, conversationTitle, dayLabel, formatExactActivityTime, isMuted, lastSeenLabel, otherMember, splitLinks,
  type ChatAttachment, type ChatConversation, type ChatMember, type SharedKind,
} from '@sinc/shared';
import ReportDialog from '../../components/moderation/ReportDialog';
import { useToast } from '../../context/ToastContext';
import { blockUser } from '../../lib/blockService';
import { useChatContext } from '../ChatContext';
import ActionMenu, { anchorBelow, type MenuAnchor } from './ActionMenu';
import { FileCard, Lightbox, MediaThumb } from './Attachments';
import ChatAvatar, { ConversationAvatar } from './ChatAvatar';
import { DeleteChatDialog, useConversationActions } from './ConversationList';
import { AddPeopleDialog, ConfirmDialog } from './Dialogs';
import VerifiedBadge from '@/components/common/VerifiedBadge';

const TABS: { id: SharedKind; label: string; empty: string }[] = [
  { id: 'media', label: 'Media', empty: 'Photos and videos you share appear here.' },
  { id: 'files', label: 'Files', empty: 'Files you share appear here.' },
  { id: 'links', label: 'Links', empty: 'Links you share appear here.' },
];

function SharedItems({ conversationId }: { conversationId: string }) {
  const { me, client } = useChatContext();
  const [kind, setKind] = useState<SharedKind>('media');
  const [open, setOpen] = useState<number | null>(null);
  const query = useInfiniteQuery({
    queryKey: chatKeys.shared(me, conversationId, kind),
    queryFn: ({ pageParam }) => client.sharedItems(conversationId, kind, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => (last.length < 60 ? undefined : last[last.length - 1].created_at),
    staleTime: 0,
  });
  const messages = useMemo(() => query.data?.pages.flat() ?? [], [query.data]);
  const attachments: ChatAttachment[] = messages.flatMap((m) => m.attachments).filter((a) => (attachmentKind(a.mime) === 'file') === (kind === 'files'));
  const links = messages.flatMap((m) => splitLinks(m.content).filter((p) => p.type === 'link').map((p) => ({ url: p.value, at: m.created_at, key: `${m.id}-${p.value}` })));
  const tab = TABS.find((t) => t.id === kind)!;
  const count = kind === 'links' ? links.length : attachments.length;
  return (
    <section className="chat-shared" aria-label="Shared in this conversation">
      <div className="chat-filters" role="group" aria-label="Kind of item">
        {TABS.map((t) => <button key={t.id} type="button" aria-pressed={t.id === kind} onClick={() => setKind(t.id)}>{t.label}</button>)}
      </div>
      {query.isPending ? <p className="chat-hint" role="status">Loading…</p> : query.isError ? <p className="chat-hint" role="alert">{chatErrorText(query.error)}</p> : !count && !query.hasNextPage ? <p className="chat-hint">{tab.empty}</p> : null}
      {kind === 'media' && <div className="chat-shared-grid">{attachments.map((a, i) => <MediaThumb key={a.path} attachment={a} onOpen={() => setOpen(i)} />)}</div>}
      {kind === 'files' && attachments.map((a) => <FileCard key={a.path} attachment={a} />)}
      {kind === 'links' && links.map((l) => (
        <a key={l.key} className="chat-shared-link" href={l.url} target="_blank" rel="noopener noreferrer nofollow">
          <Link2 size={18} aria-hidden="true" /><span><span>{l.url.replace(/^https?:\/\/(www\.)?/, '')}</span><small>{dayLabel(l.at)}</small></span>
        </a>
      ))}
      {query.hasNextPage && <button type="button" className="sinc-btn sinc-btn-secondary" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>Show more</button>}
      {open !== null && <Lightbox items={attachments} index={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

function GroupName({ conversation: c }: { conversation: ChatConversation }) {
  const { client } = useChatContext();
  const toast = useToast();
  const [draft, setDraft] = useState<string | null>(null);
  if (draft === null) {
    return (
      <h2>{c.name}{c.my_role === 'admin' && <button type="button" className="chat-icon-btn" onClick={() => setDraft(c.name ?? '')} aria-label="Rename group"><Pencil size={16} /></button>}</h2>
    );
  }
  const save = async () => {
    try {
      if (draft.trim() !== c.name) await client.renameGroup(c.id, draft);
      setDraft(null);
    } catch (e) {
      toast.error(chatErrorText(e));
    }
  };
  return (
    <form className="chat-rename" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <input className="chat-input" autoFocus value={draft} maxLength={CHAT_GROUP_NAME_MAX} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setDraft(null); } }} aria-label="Group name" />
      <button type="submit" className="sinc-btn sinc-btn-primary" disabled={!draft.trim()}>Save</button>
    </form>
  );
}

type Panel = 'add' | 'leave' | 'block' | 'report' | 'delete' | { remove: ChatMember };

export default function InfoPanel({ conversation: c, conversations, onClose }: { conversation: ChatConversation; conversations: ChatConversation[]; onClose: () => void }) {
  const { me, client, openProfile, openConversation } = useChatContext();
  const toast = useToast();
  const update = useConversationActions();
  const [panel, setPanel] = useState<Panel | null>(null);
  const [muteAt, setMuteAt] = useState<MenuAnchor | null>(null);
  const [memberMenu, setMemberMenu] = useState<{ member: ChatMember; at: MenuAnchor } | null>(null);
  const title = conversationTitle(c, me);
  const other = otherMember(c, me);
  const activityLabel = other && !c.is_blocked ? lastSeenLabel(other) : '';
  const admin = c.my_role === 'admin';
  const muted = isMuted(c);
  const muteFor = (hours: number) => void update(c, { muted_until: new Date(Date.now() + hours * 3600_000).toISOString() }, 'Notifications muted');
  const done = () => setPanel(null);
  const attempt = (work: Promise<unknown>) => void work.catch((e) => toast.error(chatErrorText(e)));

  return (
    <aside className="chat-info" aria-label="Conversation details" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <header className="chat-info-head">
        <strong>Details</strong>
        <button type="button" className="chat-icon-btn" onClick={onClose} aria-label="Close details"><X size={20} /></button>
      </header>
      <div className="chat-info-scroll">
        <div className="chat-info-who">
          <ConversationAvatar conversation={c} me={me} size={88} />
          {c.type === 'group' ? <GroupName conversation={c} /> : <h2>{title} <VerifiedBadge userId={other?.id} size={18} /></h2>}
          {other?.username && <p>@{other.username}</p>}
          {other?.headline && <p>{other.headline}</p>}
          {activityLabel && (
            <p
              className={other?.online ? 'is-online' : undefined}
              title={!other?.online && other?.last_seen_at ? formatExactActivityTime(other.last_seen_at) : undefined}
            >
              {activityLabel}
            </p>
          )}
          {c.type === 'group' && <p>{c.members.length} people</p>}
        </div>

        <div className="chat-info-actions">
          {other && <button type="button" onClick={() => openProfile({ id: other.id })}><User size={19} aria-hidden="true" />View profile</button>}
          <button type="button" aria-haspopup={muted ? undefined : 'menu'} onClick={(e) => (muted ? void update(c, { muted_until: null }) : setMuteAt(anchorBelow(e.currentTarget)))}>
            {muted ? <Bell size={19} aria-hidden="true" /> : <BellOff size={19} aria-hidden="true" />}{muted ? 'Unmute notifications' : 'Mute notifications'}
          </button>
          <button type="button" onClick={() => void update(c, { pinned_at: c.pinned_at ? null : new Date().toISOString() })}>{c.pinned_at ? <PinOff size={19} aria-hidden="true" /> : <Pin size={19} aria-hidden="true" />}{c.pinned_at ? 'Unpin' : 'Pin to top'}</button>
          <button type="button" onClick={() => void update(c, { archived_at: c.archived_at ? null : new Date().toISOString() }, c.archived_at ? undefined : 'Conversation archived')}>{c.archived_at ? <ArchiveRestore size={19} aria-hidden="true" /> : <Archive size={19} aria-hidden="true" />}{c.archived_at ? 'Unarchive' : 'Archive'}</button>
        </div>

        {c.type === 'group' && (
          <section className="chat-members" aria-label="Group members">
            <h3>Members</h3>
            {admin && <button type="button" className="chat-picker-row" onClick={() => setPanel('add')}><span className="chat-add"><UserPlus size={18} aria-hidden="true" /></span><strong>Add people</strong></button>}
            <ul>
              {c.members.map((m) => (
                <li key={m.id}>
                  <button type="button" className="chat-picker-row" onClick={() => openProfile({ id: m.id })}>
                    <ChatAvatar name={m.name ?? 'Member'} url={m.avatar_url} online={m.online && m.id !== me} size={36} />
                    <span className="chat-picker-text"><strong>{m.id === me ? 'You' : m.name} <VerifiedBadge userId={m.id} size={14} /></strong>{m.role === 'admin' && <span>Admin</span>}</span>
                  </button>
                  {admin && m.id !== me && <button type="button" className="chat-icon-btn" aria-haspopup="menu" aria-label={`Options for ${m.name}`} onClick={(e) => setMemberMenu({ member: m, at: anchorBelow(e.currentTarget) })}><MoreHorizontal size={18} /></button>}
                </li>
              ))}
            </ul>
          </section>
        )}

        <SharedItems conversationId={c.id} />

        <div className="chat-info-actions is-danger">
          {c.type === 'group' && <button type="button" onClick={() => setPanel('leave')}><LogOut size={19} aria-hidden="true" />Leave group</button>}
          {other && !c.is_blocked && <button type="button" onClick={() => setPanel('block')}><Ban size={19} aria-hidden="true" />Block {title}</button>}
          {other && <button type="button" onClick={() => setPanel('report')}><Flag size={19} aria-hidden="true" />Report {title}</button>}
          <button type="button" onClick={() => setPanel('delete')}><Trash2 size={19} aria-hidden="true" />Delete chat</button>
        </div>
      </div>

      {muteAt && (
        <ActionMenu anchor={muteAt} label="Mute notifications" onClose={() => setMuteAt(null)} actions={[
          { label: 'For 1 hour', icon: BellOff, onSelect: () => muteFor(1) },
          { label: 'For 8 hours', icon: BellOff, onSelect: () => muteFor(8) },
          { label: 'For 1 week', icon: BellOff, onSelect: () => muteFor(168) },
          { label: 'Until I turn it back on', icon: BellOff, onSelect: () => void update(c, { muted_until: 'infinity' }, 'Notifications muted') },
        ]} />
      )}
      {memberMenu && (
        <ActionMenu anchor={memberMenu.at} label={`Options for ${memberMenu.member.name}`} onClose={() => setMemberMenu(null)} actions={[
          memberMenu.member.role === 'admin'
            ? { label: 'Remove as admin', icon: ShieldOff, onSelect: () => attempt(client.setAdmin(c.id, memberMenu.member, false)) }
            : { label: 'Make admin', icon: ShieldCheck, onSelect: () => attempt(client.setAdmin(c.id, memberMenu.member, true)) },
          { label: 'Remove from group', icon: UserMinus, danger: true, onSelect: () => setPanel({ remove: memberMenu.member }) },
        ]} />
      )}
      {panel === 'add' && <AddPeopleDialog conversation={c} conversations={conversations} onClose={done} />}
      {panel === 'delete' && <DeleteChatDialog conversation={c} onClose={done} />}
      {panel === 'report' && other && <ReportDialog open onClose={done} targetType="profile" targetId={other.id} />}
      {panel === 'leave' && <ConfirmDialog title="Leave group?" body={`You will stop getting messages from ${title}. An admin can add you again.`} action="Leave group" onClose={done} onConfirm={async () => { await client.removeMember(c.id, me); openConversation(null); }} />}
      {typeof panel === 'object' && panel && <ConfirmDialog title={`Remove ${panel.remove.name}?`} body="They will no longer see this group." action="Remove" onClose={done} onConfirm={() => client.removeMember(c.id, panel.remove.id)} />}
      {panel === 'block' && other && (
        <ConfirmDialog title={`Block ${title}?`} body="They will not be able to message you or see your content, and this chat will be hidden. They are not notified. You can unblock them in Settings." action="Block" onClose={done} onConfirm={async () => {
          const result = await blockUser(me, other.id);
          if (!result.success) throw new Error(result.error);
          client.resync();
          openConversation(null);
        }} />
      )}
    </aside>
  );
}
