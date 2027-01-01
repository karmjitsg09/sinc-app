/** Messaging model and pure helpers shared by the web and mobile apps. Shapes match chat_message_json() / get_conversations(). */

export const CHAT_BUCKET = 'chat-attachments';
export const CHAT_PAGE_SIZE = 40;
export const CHAT_MAX_ATTACHMENTS = 10;
export const CHAT_MAX_FILE_BYTES = 25 * 1024 * 1024;
export const CHAT_GROUP_MAX_MEMBERS = 50;
export const CHAT_GROUP_NAME_MAX = 80;
export const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'] as const;

/** Must match the bucket's allowed_mime_types. */
export const CHAT_MIME_TYPES: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
  pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', zip: 'application/zip',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

export interface ChatPerson {
  id: string;
  name: string | null;
  username: string | null;
  avatar_url: string | null;
}

export interface ChatAttachment {
  path: string;
  name: string;
  mime: string;
  size: number;
  width?: number;
  height?: number;
}

export interface ChatReplyPreview {
  id: string;
  sender_id: string;
  content: string;
  attachments: ChatAttachment[];
  deleted_at: string | null;
  created_at: string;
}

export interface ChatReaction {
  user_id: string;
  emoji: string;
}

export interface ChatMessage {
  id: string;
  client_id: string | null;
  conversation_id: string;
  sender_id: string;
  sender: ChatPerson | null;
  kind: 'text' | 'system';
  content: string;
  attachments: ChatAttachment[];
  forwarded: boolean;
  created_at: string;
  edited_at: string | null;
  deleted_at: string | null;
  reply_to: ChatReplyPreview | null;
  reactions: ChatReaction[];
}

export interface ChatMember extends ChatPerson {
  headline: string | null;
  role: 'member' | 'admin';
  last_read_at: string | null;
  last_delivered_at: string | null;
  online: boolean;
  last_seen_at: string | null;
}

export interface ChatConversation {
  id: string;
  type: 'direct' | 'group';
  name: string | null;
  created_by: string | null;
  my_role: 'member' | 'admin';
  updated_at: string;
  last_message: ChatMessage | null;
  unread_count: number;
  marked_unread: boolean;
  pinned_at: string | null;
  muted_until: string | null;
  archived_at: string | null;
  is_blocked: boolean;
  members: ChatMember[];
}

export type DeliveryStatus = 'sent' | 'delivered' | 'read';
export type AttachmentKind = 'image' | 'video' | 'file';

// ── People and titles ───────────────────────────────────────────────────────

/** The person on the other side of a direct chat. Undefined when their account was deleted. */
export function otherMember(c: Pick<ChatConversation, 'type' | 'members'>, me: string): ChatMember | undefined {
  return c.type === 'direct' ? c.members.find((m) => m.id !== me) : undefined;
}

export function conversationTitle(c: Pick<ChatConversation, 'type' | 'name' | 'members'>, me: string): string {
  if (c.type === 'group') return c.name || 'Group';
  const other = otherMember(c, me);
  return other ? other.name || other.username || 'Member' : 'Deleted account';
}

export const firstName = (name: string | null | undefined) => (name || 'Member').trim().split(/\s+/)[0];

/** Postgres sends 'infinity' for "until I turn it back on", which Date cannot parse. */
export function isMuted(c: Pick<ChatConversation, 'muted_until'>, now = Date.now()): boolean {
  return c.muted_until === 'infinity' || (!!c.muted_until && Date.parse(c.muted_until) > now);
}

export const isUnread = (c: Pick<ChatConversation, 'unread_count' | 'marked_unread'>) => c.unread_count > 0 || c.marked_unread;

/** How many chats need attention: muted and archived ones stay quiet. */
export function unreadConversationCount(list: ChatConversation[], now = Date.now()): number {
  return list.filter((c) => isUnread(c) && !c.archived_at && !isMuted(c, now)).length;
}

/** Human-readable activity text respecting server-enforced online and last-seen privacy. */
export function lastSeenLabel(m: Pick<ChatMember, 'online' | 'last_seen_at'> | undefined, now = Date.now()): string {
  if (!m) return '';
  if (m.online) return 'Active now';
  if (!m.last_seen_at) return '';
  const parsed = Date.parse(m.last_seen_at);
  if (!Number.isFinite(parsed)) return '';
  const mins = Math.floor(Math.max(0, now - parsed) / 60_000);
  if (mins < 2) return 'Active 1 minute ago';
  if (mins < 60) return `Active ${mins} minutes ago`;
  const hours = Math.floor(mins / 60);
  if (hours === 1) return 'Active 1 hour ago';
  if (hours < 24) return `Active ${hours} hours ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Active yesterday';
  if (days < 7) return 'Active a few days ago';
  return '';
}

/** Exact formatted timestamp for tooltips when a visible last-seen time exists. */
export function formatExactActivityTime(lastSeenAt: string | null | undefined): string | undefined {
  if (!lastSeenAt) return undefined;
  const parsed = Date.parse(lastSeenAt);
  if (!Number.isFinite(parsed)) return undefined;
  try {
    return `Last active ${new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(parsed))}`;
  } catch {
    return new Date(parsed).toLocaleString();
  }
}

/** Read only when every other member has read it. Undefined for messages you did not send. */
export function deliveryStatus(m: Pick<ChatMessage, 'sender_id' | 'created_at' | 'kind'>, members: ChatMember[], me: string): DeliveryStatus | undefined {
  if (m.sender_id !== me || m.kind !== 'text') return undefined;
  const others = members.filter((x) => x.id !== me);
  if (!others.length) return 'sent';
  const at = Date.parse(m.created_at);
  const reached = (t: string | null) => !!t && Date.parse(t) >= at;
  if (others.every((x) => reached(x.last_read_at))) return 'read';
  if (others.every((x) => reached(x.last_delivered_at) || reached(x.last_read_at))) return 'delivered';
  return 'sent';
}

// ── Message content ─────────────────────────────────────────────────────────

/** Shared posts are stored as a small JSON message. Returns null for ordinary text. */
export function parseSharedPost(content: string): { postId: string; text: string } | null {
  if (!content.startsWith('{')) return null;
  try {
    const v: unknown = JSON.parse(content);
    if (typeof v === 'object' && v !== null && 'type' in v && v.type === 'shared_post' && 'post_id' in v && typeof v.post_id === 'string') {
      return { postId: v.post_id, text: 'text' in v && typeof v.text === 'string' ? v.text : '' };
    }
  } catch {
    // Ordinary text that happens to start with a brace.
  }
  return null;
}

/** Something from SINC shown inside a chat. Only its id is sent: what it holds is read by, and only for, whoever opens the chat. */
export interface SharedRef {
  /** 'story' is an Update: chats and installed phone apps know it by its first name. */
  kind: 'post' | 'story' | 'profile';
  id: string;
  /** When a story ends, so a chat can still say that it did after the story is gone. */
  until?: string;
}

const APP_LINK = /^https?:\/\/([^/\s?#]+)\/(post|story|update|profile)\/([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\/?(?:\?until=([\dT:.Z+-]+))?$/i;
const SHARED_LINK = /^Shared a (story|profile)\n(\S+)$/;

/** What a link to this website points to. `origin` keeps links to other websites out. */
export function parseAppLink(url: string, origin?: string): SharedRef | null {
  const m = APP_LINK.exec(url);
  if (!m || (origin !== undefined && m[1].toLowerCase() !== origin.replace(/^https?:\/\//, '').toLowerCase())) return null;
  const until = Date.parse(m[4] ?? '');
  const kind = m[2].toLowerCase();
  return { kind: (kind === 'update' ? 'story' : kind) as SharedRef['kind'], id: m[3].toLowerCase(), ...(until > 0 && { until: new Date(until).toISOString() }) };
}

export const sharedUrl = (ref: SharedRef, origin: string): string => linkTo(ref, origin, ref.kind === 'story' ? 'update' : ref.kind);
const linkTo = (ref: SharedRef, origin: string, page: string): string =>
  `${origin}/${page}/${ref.id}${ref.until ? `?until=${new Date(ref.until).toISOString()}` : ''}`;

/** The stored message. Stories and profiles are a sentence with a link, so apps that do not know them still show something that works. */
export const sharedMessage = (ref: SharedRef, origin: string): string =>
  ref.kind === 'post' ? JSON.stringify({ type: 'shared_post', post_id: ref.id, text: 'Shared a post with you' }) : `Shared a ${ref.kind}\n${linkTo(ref, origin, ref.kind)}`;

/** What a message shares when that is all it says: sent with Share, or a pasted link to this website. */
export function parseShared(content: string, origin: string): SharedRef | null {
  const post = parseSharedPost(content);
  if (post) return { kind: 'post', id: post.postId };
  const sent = SHARED_LINK.exec(content);
  const ref = sent && parseAppLink(sent[2]);
  return ref && ref.kind === sent[1] ? ref : parseAppLink(content.trim(), origin);
}

/** Anything that is not a picture or video type, a damaged value from an old message included, is a file. */
export function attachmentKind(mime: unknown): AttachmentKind {
  if (typeof mime !== 'string') return 'file';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  return 'file';
}

function attachmentSummary(list: ChatAttachment[]): string {
  const kinds = new Set(list.map((a) => attachmentKind(a.mime)));
  if (kinds.size > 1) return `${list.length} attachments`;
  const kind = attachmentKind(list[0].mime);
  if (kind === 'file') return list.length === 1 ? String(list[0].name) : `${list.length} files`;
  const noun = kind === 'image' ? 'photo' : 'video';
  return list.length === 1 ? noun[0].toUpperCase() + noun.slice(1) : `${list.length} ${noun}s`;
}

/** One line of text standing in for the message, for lists, reply previews and push notifications. */
export function messageText(m: Pick<ChatMessage, 'content' | 'attachments' | 'deleted_at'>): string {
  if (m.deleted_at) return 'Message deleted';
  if (parseSharedPost(m.content)) return 'Shared a post';
  const sent = SHARED_LINK.exec(m.content);
  if (sent) return sent[1] === 'story' ? 'Shared an update' : `Shared a ${sent[1]}`;
  return m.content.replace(/\s+/g, ' ').trim() || (m.attachments.length ? attachmentSummary(m.attachments) : '');
}

export function conversationPreview(c: ChatConversation, me: string): string {
  const m = c.last_message;
  if (!m) return 'No messages yet';
  if (m.kind === 'system') return m.content;
  const text = messageText(m);
  if (m.sender_id === me) return `You: ${text}`;
  return c.type === 'group' ? `${firstName(m.sender?.name)}: ${text}` : text;
}

/** What the push server is told about a sent message. It checks the message, picks who may be told and writes the text. */
export function messagePush(me: string, message: ChatMessage, conversation: ChatConversation) {
  const recipientIds = conversation.members.map((m) => m.id).filter((id) => id !== me);
  return { type: 'message', recipientIds, entityType: 'conversation', entityId: conversation.id, eventId: message.id };
}

export type TextPart = { type: 'text' | 'link' | 'match'; value: string };

/** Splits text into plain parts and http(s) links. Trailing punctuation stays outside the link. */
export function splitLinks(text: string): TextPart[] {
  const out: TextPart[] = [];
  let last = 0;
  for (const m of text.matchAll(/https?:\/\/[^\s<>"']+/gi)) {
    const url = m[0].replace(/[.,!?;:)\]}]+$/, '');
    if (m.index > last) out.push({ type: 'text', value: text.slice(last, m.index) });
    out.push({ type: 'link', value: url });
    last = m.index + url.length;
  }
  if (last < text.length) out.push({ type: 'text', value: text.slice(last) });
  return out;
}

/** Splits text around case-insensitive matches of the query, for highlighting search results. */
export function splitMatches(text: string, query: string): TextPart[] {
  const q = query.trim().toLowerCase();
  if (!q) return [{ type: 'text', value: text }];
  const lower = text.toLowerCase();
  // Some characters change length when lowercased, which would shift the highlight.
  if (lower.length !== text.length) return [{ type: 'text', value: text }];
  const out: TextPart[] = [];
  let from = 0;
  for (let at = lower.indexOf(q); at !== -1; at = lower.indexOf(q, from)) {
    if (at > from) out.push({ type: 'text', value: text.slice(from, at) });
    out.push({ type: 'match', value: text.slice(at, at + q.length) });
    from = at + q.length;
  }
  if (from < text.length) out.push({ type: 'text', value: text.slice(from) });
  return out;
}

/** A search result line that starts near the match, so the highlighted word is visible. */
export function searchSnippet(text: string, query: string, lead = 24): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const at = flat.toLowerCase().indexOf(query.trim().toLowerCase());
  return at > lead ? `…${flat.slice(at - lead)}` : flat;
}

/** One to three emoji and nothing else: shown large, without a bubble. */
export function isEmojiOnly(text: string): boolean {
  const t = text.trim();
  return t.length > 0 && t.length <= 40 && /^(?:\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier})*\s*){1,3}$/u.test(t);
}

export const isEditable = (m: ChatMessage, me: string) => m.sender_id === me && m.kind === 'text' && !m.deleted_at && !!m.content && !parseSharedPost(m.content) && !SHARED_LINK.test(m.content);

export function groupReactions(list: ChatReaction[], me: string): { emoji: string; count: number; mine: boolean; users: string[] }[] {
  const map = new Map<string, string[]>();
  for (const r of list) map.set(r.emoji, [...(map.get(r.emoji) ?? []), r.user_id]);
  return [...map].map(([emoji, users]) => ({ emoji, count: users.length, mine: users.includes(me), users }));
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** The type to upload a file as, or an explanation of why it cannot be sent. */
export function checkAttachment(file: { name: string; size: number; type?: string | null }): { mime: string } | { error: string } {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const allowed = Object.values(CHAT_MIME_TYPES);
  const mime = file.type && allowed.includes(file.type) ? file.type : CHAT_MIME_TYPES[ext];
  if (!mime) return { error: `${file.name} is not a supported file type.` };
  if (file.size === 0) return { error: `${file.name} is empty.` };
  if (file.size > CHAT_MAX_FILE_BYTES) return { error: `${file.name} is ${formatBytes(file.size)}. The limit is ${formatBytes(CHAT_MAX_FILE_BYTES)}.` };
  return { mime };
}

// ── Dates ───────────────────────────────────────────────────────────────────

export function clockTime(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function dayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Today" / "Yesterday" / "Mon 9 Dec" for day separators. */
export function dayLabel(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(now) - start(d)) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  const base = `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

/** Conversation list time: the clock today, "Yesterday", a weekday this week, then a date. */
export function listTime(iso: string, now: Date = new Date()): string {
  const label = dayLabel(iso, now);
  if (label === 'Today') return clockTime(iso);
  if (label === 'Yesterday') return label;
  const [day, date, month, year] = label.split(' ');
  return now.getTime() - Date.parse(iso) < 6 * 86_400_000 ? day : `${date} ${month}${year ? ` ${year}` : ''}`;
}

/** Messages from one person within five minutes read as a single group. */
export function continuesGroup(prev: ChatMessage | undefined, m: ChatMessage): boolean {
  return !!prev && prev.kind === 'text' && m.kind === 'text' && prev.sender_id === m.sender_id
    && dayKey(prev.created_at) === dayKey(m.created_at)
    && Date.parse(m.created_at) - Date.parse(prev.created_at) < 5 * 60_000;
}
