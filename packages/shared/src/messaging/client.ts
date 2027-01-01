/**
 * Messaging client shared by the web and mobile apps: database calls, one private realtime inbox per
 * signed-in member, an outbox for unsent messages, read and delivery receipts, typing and presence.
 * The app supplies the cache (React Query) and the file upload, which differ per platform.
 */
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import {
  CHAT_BUCKET, CHAT_PAGE_SIZE,
  type ChatAttachment, type ChatConversation, type ChatMember, type ChatMessage, type ChatPerson,
} from './model';
import { applyIncoming, patchConversation, patchMember, patchMessage, setReaction, upsertMessage, type ChatHistory } from './cache';
import { searchTerm } from '../format';

export type ChatKey = readonly ['messaging', string, ...string[]];
export const chatKeys = {
  all: (me: string): ChatKey => ['messaging', me],
  list: (me: string): ChatKey => ['messaging', me, 'conversations'],
  one: (me: string, id: string): ChatKey => ['messaging', me, 'conversation', id],
  history: (me: string, id: string): ChatKey => ['messaging', me, 'history', id],
  shared: (me: string, id: string, kind: string): ChatKey => ['messaging', me, 'shared', id, kind],
  search: (me: string, scope: string, query: string): ChatKey => ['messaging', me, 'search', scope, query],
  people: (me: string, query: string): ChatKey => ['messaging', me, 'people', query],
};

export interface ChatCache {
  read<T>(key: ChatKey): T | undefined;
  write<T>(key: ChatKey, update: (old: T) => T): void;
  refresh(key: ChatKey): void;
}

/** A file waiting to be sent. `source` is a File on the web and a file URI on mobile. */
export interface OutgoingFile<S> {
  source: S;
  name: string;
  mime: string;
  size: number;
  width?: number;
  height?: number;
  previewUrl?: string;
}

export interface OutboxItem<S = unknown> {
  message: ChatMessage;
  files: OutgoingFile<S>[];
  uploaded: ChatAttachment[];
  progress: number;
  state: 'sending' | 'failed';
  error?: string;
  offline?: boolean;
}

export interface SendInput<S> {
  conversationId: string;
  text?: string;
  files?: OutgoingFile<S>[];
  replyTo?: ChatMessage | null;
  forwarded?: boolean;
  /** Already uploaded for this conversation (forwarding). */
  attachments?: ChatAttachment[];
}

export interface ChatClientOptions<S> {
  supabase: SupabaseClient;
  userId: string;
  cache: ChatCache;
  upload: (path: string, file: OutgoingFile<S>, onProgress: (fraction: number) => void) => Promise<void>;
  /** Called once a message is stored, e.g. to send push notifications. */
  onSent?: (message: ChatMessage, conversation: ChatConversation | undefined) => void;
}

export type ChatConnection = 'connecting' | 'online' | 'offline';
export type SharedKind = 'media' | 'files' | 'links';

const errorText = (e: unknown) => (typeof e === 'object' && e !== null && 'message' in e ? String(e.message) : String(e));
export const isNetworkError = (e: unknown) => /failed to fetch|network ?(request failed|error)|fetch failed|load failed|timed? ?out/i.test(errorText(e));

/** Short, user-facing copy for a messaging failure. */
export function chatErrorText(e: unknown): string {
  if (isNetworkError(e)) return 'You appear to be offline. Check your connection and try again.';
  const text = errorText(e);
  if (/row-level security|permission denied/i.test(text)) return 'You can no longer send messages in this conversation.';
  if (/jwt|not authenticated/i.test(text)) return 'Your session expired. Sign in again.';
  if (/mime type|exceeded the maximum/i.test(text)) return 'That file type or size is not accepted.';
  return text && text.length < 140 ? text : 'Something went wrong. Try again.';
}

/** v4 UUID. It is a de-duplication key, not a secret, and React Native has no crypto.randomUUID. */
const uuid = () =>
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === 'x' ? r : (r & 3) | 8).toString(16);
  });

const SIGNED_URL_SECONDS = 3600;
const PRESENCE_MS = 60_000;
const TYPING_SEND_MS = 2_500;
const TYPING_SHOW_MS = 5_000;

interface TypingEvent {
  conversation_id: string;
  user_id: string;
  typing: boolean;
}

export interface PresenceEvent {
  user_id: string;
  online: boolean;
  last_seen_at: string | null;
}

export interface ActivityPrivacyEvent {
  show_online_status: boolean;
  show_last_seen: boolean;
}

export class ChatClient<S = unknown> {
  readonly userId: string;
  private readonly supabase: SupabaseClient;
  private readonly cache: ChatCache;
  private readonly options: ChatClientOptions<S>;

  private inbox: RealtimeChannel | null = null;
  private wanted = false;
  private closing: Promise<unknown> = Promise.resolve();
  private connection: ChatConnection = 'connecting';
  private hasConnected = false;
  private active = true;
  private openId: string | null = null;
  private deliveredTimer: ReturnType<typeof setTimeout> | null = null;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;
  private presenceTimer: ReturnType<typeof setInterval> | null = null;

  /** Unsent text for each chat, kept while moving between chats. It goes when another member signs in. */
  readonly drafts = new Map<string, string>();
  private outbox: readonly OutboxItem<S>[] = [];
  private queues = new Map<string, Promise<void>>();
  private urls = new Map<string, { url: string; expires: number }>();
  private urlBatch: { paths: Set<string>; result: Promise<void> } | null = null;
  private listeners = new Set<() => void>();
  private typingListeners = new Set<(p: TypingEvent) => void>();
  private presenceListeners = new Set<(p: PresenceEvent) => void>();
  private activityPrivacyListeners = new Set<(p: ActivityPrivacyEvent) => void>();

  constructor(options: ChatClientOptions<S>) {
    this.options = options;
    this.supabase = options.supabase;
    this.userId = options.userId;
    this.cache = options.cache;
  }

  // ── Store for useSyncExternalStore ────────────────────────────────────────
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  subscribePresence = (fn: (p: PresenceEvent) => void) => {
    this.presenceListeners.add(fn);
    return () => {
      this.presenceListeners.delete(fn);
    };
  };
  subscribeActivityPrivacy = (fn: (p: ActivityPrivacyEvent) => void) => {
    this.activityPrivacyListeners.add(fn);
    return () => {
      this.activityPrivacyListeners.delete(fn);
    };
  };
  getOutbox = () => this.outbox;
  getConnection = () => this.connection;
  private emit() {
    this.listeners.forEach((fn) => fn());
  }

  // ── Connection ────────────────────────────────────────────────────────────
  /** Opens the member's private inbox. Every live change for every conversation arrives here once. */
  start() {
    if (this.wanted) return;
    this.wanted = true;
    void this.closing.then(() => this.connect());
    this.presenceTimer = setInterval(() => {
      if (!this.active) return;
      this.beat();
      // The network can come back without the live connection having noticed it was gone.
      this.retryOffline();
    }, PRESENCE_MS);
    this.beat();
  }

  stop() {
    this.wanted = false;
    if (this.presenceTimer) clearInterval(this.presenceTimer);
    if (this.deliveredTimer) clearTimeout(this.deliveredTimer);
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    this.presenceTimer = this.deliveredTimer = this.refreshTimer = null;
    if (this.inbox) this.closing = this.supabase.removeChannel(this.inbox);
    this.inbox = null;
    this.hasConnected = false;
  }

  private async connect() {
    if (!this.wanted || this.inbox) return;
    const channel = this.supabase.channel(`inbox:${this.userId}`, { config: { private: true } });
    this.inbox = channel;
    channel
      .on('broadcast', { event: 'message' }, ({ payload }) => this.onMessage(payload.message))
      .on('broadcast', { event: 'message_updated' }, ({ payload }) => this.onMessageUpdated(payload.message))
      .on('broadcast', { event: 'reaction' }, ({ payload }) => this.onReaction(payload))
      .on('broadcast', { event: 'receipt' }, ({ payload }) => this.onReceipt(payload))
      .on('broadcast', { event: 'typing' }, ({ payload }) => this.typingListeners.forEach((fn) => fn(payload as TypingEvent)))
      .on('broadcast', { event: 'presence' }, ({ payload }) => this.onPresence(payload as PresenceEvent))
      .on('broadcast', { event: 'activity_privacy' }, ({ payload }) => this.onActivityPrivacy(payload as ActivityPrivacyEvent))
      .on('broadcast', { event: 'conversation' }, ({ payload }) => this.onConversationChanged(payload.conversation_id));
    // Private channels are authorised with the member's token, so it must be set before joining.
    await this.supabase.realtime.setAuth();
    if (!this.wanted || this.inbox !== channel) return;
    channel.subscribe((status) => {
      if (this.inbox !== channel) return;
      if (status === 'SUBSCRIBED') {
        // Anything sent while disconnected was missed, so read it again after a reconnect.
        if (this.hasConnected) this.resync();
        this.hasConnected = true;
        this.setConnection('online');
        this.retryOffline();
        this.acknowledgeDelivery();
      } else {
        this.setConnection('offline');
      }
    });
  }

  private setConnection(next: ChatConnection) {
    if (this.connection === next) return;
    this.connection = next;
    this.emit();
  }

  /** Reads the list and the open conversation again. */
  resync() {
    this.cache.refresh(chatKeys.list(this.userId));
    if (this.openId) {
      this.cache.refresh(chatKeys.history(this.userId, this.openId));
      this.cache.refresh(chatKeys.one(this.userId, this.openId));
    }
  }

  /** Call when the app or tab becomes visible or hidden. */
  setActive(active: boolean) {
    if (this.active === active) return;
    this.active = active;
    this.beat();
    if (active) {
      if (this.connection !== 'online') this.resync();
      if (this.openId) void this.markRead(this.openId);
    }
  }

  /** The conversation on screen. Messages arriving in it are read straight away. */
  setOpen(id: string | null) {
    this.openId = id;
    if (id && this.active) void this.markRead(id);
  }

  private isOnScreen = (id: string) => this.active && this.openId === id;

  // ── Live events ───────────────────────────────────────────────────────────
  private updateConversation(id: string, fn: (list: ChatConversation[]) => ChatConversation[]) {
    this.cache.write<ChatConversation[]>(chatKeys.list(this.userId), fn);
    this.cache.write<ChatConversation | null>(chatKeys.one(this.userId, id), (c) => (c ? fn([c])[0] ?? c : c));
  }

  private onMessage(m: ChatMessage) {
    const mine = m.sender_id === this.userId;
    this.cache.write<ChatHistory>(chatKeys.history(this.userId, m.conversation_id), (h) => upsertMessage(h, m));
    if (mine && m.client_id) this.removeFromOutbox(m.client_id);
    let missing = false;
    const onScreen = this.isOnScreen(m.conversation_id);
    this.updateConversation(m.conversation_id, (list) => {
      const next = applyIncoming(list, m, this.userId, onScreen);
      if (!next) missing = true;
      return next ?? list;
    });
    if (missing) this.refreshListSoon();
    if (mine) return;
    if (onScreen) void this.markRead(m.conversation_id, true);
    else this.acknowledgeDelivery();
  }

  private onMessageUpdated(m: ChatMessage) {
    this.cache.write<ChatHistory>(chatKeys.history(this.userId, m.conversation_id), (h) => patchMessage(h, m));
    this.updateConversation(m.conversation_id, (list) => list.map((c) => (c.last_message?.id === m.id ? { ...c, last_message: m } : c)));
  }

  private onReaction(p: { conversation_id: string; message_id: string; user_id: string; emoji: string | null }) {
    this.cache.write<ChatHistory>(chatKeys.history(this.userId, p.conversation_id), (h) => setReaction(h, p.message_id, p.user_id, p.emoji));
  }

  private onReceipt(p: { conversation_id: string; user_id: string; last_read_at: string | null; last_delivered_at: string | null }) {
    this.updateConversation(p.conversation_id, (list) =>
      patchMember(list, p.conversation_id, p.user_id, { last_read_at: p.last_read_at, last_delivered_at: p.last_delivered_at }));
    // Read on another of this member's devices.
    if (p.user_id === this.userId && !this.isOnScreen(p.conversation_id)) this.refreshListSoon();
  }

  private onConversationChanged(id: string) {
    this.refreshListSoon();
    this.cache.refresh(chatKeys.one(this.userId, id));
  }

  /** Several changes often arrive together; one read covers them all. */
  private refreshListSoon() {
    if (this.refreshTimer) return;
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = null;
      this.cache.refresh(chatKeys.list(this.userId));
    }, 200);
  }

  private acknowledgeDelivery() {
    if (this.deliveredTimer) return;
    this.deliveredTimer = setTimeout(() => {
      this.deliveredTimer = null;
      this.background(this.call('mark_messages_delivered'), 'delivery receipt');
    }, 400);
  }

  /** For work whose failure the member need not act on; the next attempt covers it. */
  private background(work: Promise<unknown>, what: string) {
    work.catch((e) => console.warn(`[messaging] ${what} failed:`, errorText(e)));
  }

  // ── Presence ──────────────────────────────────────────────────────────────
  private beat() {
    this.background(this.call('touch_presence', { p_online: this.active }), 'presence update');
    if (this.active) this.background(this.refreshPresence(), 'presence read');
  }

  private onPresence(p: PresenceEvent) {
    if (!p || typeof p.user_id !== 'string') return;
    const online = Boolean(p.online);
    const last_seen_at = typeof p.last_seen_at === 'string' ? p.last_seen_at : null;
    const apply = (l: ChatConversation[]) => patchMember(l, null, p.user_id, { online, last_seen_at });
    this.cache.write<ChatConversation[]>(chatKeys.list(this.userId), apply);
    if (this.openId) this.cache.write<ChatConversation | null>(chatKeys.one(this.userId, this.openId), (c) => (c ? apply([c])[0] : c));
    this.presenceListeners.forEach((fn) => fn({ user_id: p.user_id, online, last_seen_at }));
  }

  private onActivityPrivacy(p: ActivityPrivacyEvent) {
    if (!p || typeof p.show_online_status !== 'boolean' || typeof p.show_last_seen !== 'boolean') return;
    this.activityPrivacyListeners.forEach((fn) => fn({ show_online_status: p.show_online_status, show_last_seen: p.show_last_seen }));
  }

  private async refreshPresence() {
    const list = this.cache.read<ChatConversation[]>(chatKeys.list(this.userId)) ?? [];
    const open = this.openId ? this.cache.read<ChatConversation | null>(chatKeys.one(this.userId, this.openId)) : null;
    const ids = [...new Set([
      ...list.flatMap((c) => (c.type === 'direct' ? c.members.map((m) => m.id) : [])),
      ...(open ? open.members.map((m) => m.id) : []),
    ])].filter((id) => id !== this.userId).slice(0, 200);
    if (!ids.length) return;
    const rows = await this.call<PresenceEvent[]>('get_presence', { p_user_ids: ids });
    const apply = (l: ChatConversation[]) => rows.reduce((acc, r) => patchMember(acc, null, r.user_id, { online: Boolean(r.online), last_seen_at: r.last_seen_at ?? null }), l);
    this.cache.write<ChatConversation[]>(chatKeys.list(this.userId), apply);
    if (this.openId) this.cache.write<ChatConversation | null>(chatKeys.one(this.userId, this.openId), (c) => (c ? apply([c])[0] : c));
    rows.forEach((r) => this.presenceListeners.forEach((fn) => fn({ user_id: r.user_id, online: Boolean(r.online), last_seen_at: r.last_seen_at ?? null })));
  }

  // ── Typing ────────────────────────────────────────────────────────────────
  /** Follows who is typing in a conversation. `onChange` gets the ids of people typing now. */
  joinTyping(conversationId: string, onChange: (userIds: string[]) => void) {
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    let lastSent = 0;
    const clear = (id: string) => {
      const t = timers.get(id);
      if (!t) return;
      clearTimeout(t);
      timers.delete(id);
      onChange([...timers.keys()]);
    };
    const listener = (p: TypingEvent) => {
      if (p.conversation_id !== conversationId || p.user_id === this.userId) return;
      if (!p.typing) return clear(p.user_id);
      clearTimeout(timers.get(p.user_id));
      timers.set(p.user_id, setTimeout(() => clear(p.user_id), TYPING_SHOW_MS));
      onChange([...timers.keys()]);
    };
    this.typingListeners.add(listener);
    const send = (typing: boolean) =>
      this.background(this.call('send_typing', { p_conversation_id: conversationId, p_typing: typing }), 'typing signal');
    return {
      /** Call on every keystroke; sends at most once every few seconds. */
      typing: () => {
        if (Date.now() - lastSent < TYPING_SEND_MS) return;
        lastSent = Date.now();
        send(true);
      },
      stopped: () => {
        if (!lastSent) return;
        lastSent = 0;
        send(false);
      },
      /** A message from this person means they are no longer typing. */
      clear,
      leave: () => {
        this.typingListeners.delete(listener);
        timers.forEach((t) => clearTimeout(t));
        timers.clear();
      },
    };
  }

  // ── Reading ───────────────────────────────────────────────────────────────
  private async call<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.supabase.rpc(fn, args);
    if (error) throw error;
    return data as T;
  }

  conversations = () => this.call<ChatConversation[]>('get_conversations');
  conversation = async (id: string) => (await this.call<ChatConversation[]>('get_conversations', { p_conversation_id: id }))[0] ?? null;
  history = (id: string, before: string | null, limit = CHAT_PAGE_SIZE) =>
    this.call<ChatMessage[]>('get_messages', { p_conversation_id: id, p_before: before, p_limit: limit });
  search = (query: string, conversationId: string | null = null) =>
    this.call<ChatMessage[]>('search_messages', { p_query: query, p_conversation_id: conversationId });

  /** Members to message, by name or username. An empty query returns no one rather than everyone. */
  async searchPeople(query: string): Promise<(ChatPerson & { role: string | null })[]> {
    const q = searchTerm(query);
    if (!q) return [];
    const { data, error } = await this.supabase.from('profiles').select('id, name, username, role, avatar_url')
      .neq('id', this.userId).or(`name.ilike.%${q}%,username.ilike.%${q}%`).order('name').limit(20);
    if (error) throw error;
    return data;
  }

  /** Shared photos and videos, files, or links in a conversation, newest first. */
  async sharedItems(conversationId: string, kind: SharedKind, before: string | null): Promise<ChatMessage[]> {
    let q = this.supabase.from('messages').select('*').eq('conversation_id', conversationId).is('deleted_at', null).eq('kind', 'text');
    q = kind === 'links' ? q.ilike('content', '%http%') : q.neq('attachments', '[]');
    if (before) q = q.lt('created_at', before);
    const { data, error } = await q.order('created_at', { ascending: false }).limit(60);
    if (error) throw error;
    return data;
  }

  /** Short-lived URL for a private attachment. Requests made together are signed in one call. */
  async attachmentUrl(path: string): Promise<string> {
    const cached = this.urls.get(path);
    if (cached && cached.expires > Date.now()) return cached.url;
    if (!this.urlBatch) {
      const paths = new Set<string>();
      const result = Promise.resolve().then(async () => {
        this.urlBatch = null;
        const { data, error } = await this.supabase.storage.from(CHAT_BUCKET).createSignedUrls([...paths], SIGNED_URL_SECONDS);
        if (error) throw error;
        const expires = Date.now() + (SIGNED_URL_SECONDS - 300) * 1000;
        data.forEach((d) => d.path && d.signedUrl && this.urls.set(d.path, { url: d.signedUrl, expires }));
      });
      this.urlBatch = { paths, result };
    }
    this.urlBatch.paths.add(path);
    await this.urlBatch.result;
    const signed = this.urls.get(path);
    if (!signed) throw new Error('This file is no longer available.');
    return signed.url;
  }

  async downloadUrl(a: ChatAttachment): Promise<string> {
    const { data, error } = await this.supabase.storage.from(CHAT_BUCKET).createSignedUrl(a.path, 120, { download: a.name });
    if (error) throw error;
    return data.signedUrl;
  }

  // ── Sending ───────────────────────────────────────────────────────────────
  /** Shows the message at once and sends it in the background, in order within each conversation. Returns its client id. */
  send(input: SendInput<S>): string | undefined {
    const text = (input.text ?? '').trim();
    const files = input.files ?? [];
    if (!text && !files.length && !input.attachments?.length) return;
    const id = uuid();
    const reply = input.replyTo ?? null;
    const item: OutboxItem<S> = {
      files,
      uploaded: input.attachments ?? [],
      progress: 0,
      state: 'sending',
      message: {
        id, client_id: id, conversation_id: input.conversationId, sender_id: this.userId, sender: null, kind: 'text',
        content: text, attachments: input.attachments ?? [], forwarded: !!input.forwarded, created_at: new Date().toISOString(),
        edited_at: null, deleted_at: null, reactions: [],
        reply_to: reply && { id: reply.id, sender_id: reply.sender_id, content: reply.content, attachments: reply.attachments, deleted_at: reply.deleted_at, created_at: reply.created_at },
      },
    };
    this.outbox = [...this.outbox, item];
    this.emit();
    this.enqueue(item);
    return id;
  }

  /** Resolves once the message is stored, and fails with the reason when it could not be sent. */
  settled(clientId: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const look = () => {
        const item = this.outbox.find((o) => o.message.id === clientId);
        if (item?.state === 'sending') return;
        stop();
        if (item) reject(new Error(item.error));
        else resolve();
      };
      const stop = this.subscribe(look);
      look();
    });
  }

  retry(clientId: string) {
    const item = this.outbox.find((o) => o.message.id === clientId);
    if (!item || item.state !== 'failed') return;
    this.patchOutbox(clientId, { state: 'sending', error: undefined, offline: false });
    this.enqueue(item);
  }

  /** Drops an unsent message and any file already uploaded for it. */
  discard(clientId: string) {
    const item = this.outbox.find((o) => o.message.id === clientId);
    this.removeFromOutbox(clientId);
    if (item?.uploaded.length) this.background(this.removeFiles(item.uploaded.map((a) => a.path)), 'attachment cleanup');
  }

  /** Sends again whatever failed because the connection was down. */
  retryOffline() {
    this.outbox.filter((o) => o.offline).forEach((o) => this.retry(o.message.id));
  }

  private enqueue(item: OutboxItem<S>) {
    const key = item.message.conversation_id;
    const next = (this.queues.get(key) ?? Promise.resolve()).then(() => this.deliver(item.message.id));
    this.queues.set(key, next);
  }

  private patchOutbox(id: string, patch: Partial<OutboxItem<S>>) {
    this.outbox = this.outbox.map((o) => (o.message.id === id ? { ...o, ...patch } : o));
    this.emit();
  }

  private removeFromOutbox(id: string) {
    if (!this.outbox.some((o) => o.message.id === id)) return;
    this.outbox = this.outbox.filter((o) => o.message.id !== id);
    this.emit();
  }

  private async deliver(id: string) {
    const find = () => this.outbox.find((o) => o.message.id === id);
    const item = find();
    if (!item) return; // discarded while it waited
    const { message, files } = item;
    try {
      const uploaded = [...item.uploaded];
      // A retry continues after the files that already made it.
      for (let i = uploaded.length; i < files.length; i++) {
        const f = files[i];
        const ext = f.name.includes('.') ? f.name.split('.').pop()!.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) : 'bin';
        const path = `${message.conversation_id}/${this.userId}/${uuid()}.${ext}`;
        await this.options.upload(path, f, (p) => this.patchOutbox(id, { progress: (i + p) / files.length }));
        uploaded.push({ path, name: f.name.slice(-255), mime: f.mime, size: f.size, ...(f.width && f.height ? { width: f.width, height: f.height } : {}) });
        // The sender keeps seeing their own copy instead of downloading it again.
        if (f.previewUrl) this.urls.set(path, { url: f.previewUrl, expires: Date.now() + SIGNED_URL_SECONDS * 1000 });
        if (!find()) return void this.background(this.removeFiles([path]), 'attachment cleanup');
        this.patchOutbox(id, { uploaded: [...uploaded] });
      }
      const row = {
        conversation_id: message.conversation_id, sender_id: this.userId, content: message.content, client_id: id,
        reply_to_id: message.reply_to?.id ?? null, forwarded: message.forwarded, attachments: uploaded,
      };
      let { data, error } = await this.supabase.from('messages').insert(row).select('id, created_at').single();
      // Stored by an earlier attempt whose reply was lost.
      if (error?.code === '23505') {
        ({ data, error } = await this.supabase.from('messages').select('id, created_at').eq('sender_id', this.userId).eq('client_id', id).single());
      }
      if (error) throw error;
      if (!data) throw new Error('The message was not saved. Try again.');
      const saved: ChatMessage = { ...message, id: data.id, created_at: data.created_at, attachments: uploaded };
      this.onMessage(saved);
      const list = this.cache.read<ChatConversation[]>(chatKeys.list(this.userId)) ?? [];
      this.options.onSent?.(saved, list.find((c) => c.id === saved.conversation_id) ?? this.cache.read<ChatConversation>(chatKeys.one(this.userId, saved.conversation_id)));
    } catch (e) {
      this.patchOutbox(id, { state: 'failed', error: chatErrorText(e), offline: isNetworkError(e) });
    }
  }

  private async removeFiles(paths: string[]) {
    const { error } = await this.supabase.storage.from(CHAT_BUCKET).remove(paths);
    if (error) throw error;
  }

  /** Files are private to their conversation, so forwarding copies them into the new one. */
  async forward(m: ChatMessage, conversationIds: string[]) {
    for (const conversationId of conversationIds) {
      const attachments: ChatAttachment[] = [];
      for (const a of m.attachments) {
        const path = `${conversationId}/${this.userId}/${uuid()}.${a.path.split('.').pop()}`;
        const { error } = await this.supabase.storage.from(CHAT_BUCKET).copy(a.path, path);
        if (error) throw error;
        attachments.push({ ...a, path });
      }
      this.send({ conversationId, text: m.content, attachments, forwarded: true });
    }
  }

  async edit(m: ChatMessage, content: string) {
    this.onMessageUpdated(await this.call<ChatMessage>('edit_message', { p_message_id: m.id, p_content: content }));
  }

  /** Deletes the message for everyone, then its files. */
  async remove(m: ChatMessage) {
    const paths = await this.call<string[]>('delete_message', { p_message_id: m.id });
    this.onMessageUpdated({ ...m, content: '', attachments: [], reactions: [], deleted_at: new Date().toISOString() });
    if (paths.length) this.background(this.removeFiles(paths), 'attachment cleanup');
  }

  async react(m: ChatMessage, emoji: string | null) {
    const before = m.reactions.find((r) => r.user_id === this.userId)?.emoji ?? null;
    const apply = (e: string | null) => this.onReaction({ conversation_id: m.conversation_id, message_id: m.id, user_id: this.userId, emoji: e });
    apply(emoji);
    try {
      await this.call('set_message_reaction', { p_message_id: m.id, p_emoji: emoji });
    } catch (e) {
      apply(before);
      throw e;
    }
  }

  // ── Conversations ─────────────────────────────────────────────────────────
  async markRead(id: string, force = false) {
    const c = this.cache.read<ChatConversation[]>(chatKeys.list(this.userId))?.find((x) => x.id === id);
    if (c && !force && !c.unread_count && !c.marked_unread) return;
    this.updateConversation(id, (list) => list.map((x) => (x.id === id ? { ...x, unread_count: 0, marked_unread: false } : x)));
    try {
      await this.call('mark_conversation_read', { p_conversation_id: id });
    } catch (e) {
      console.warn('[messaging] read receipt failed:', errorText(e));
      this.refreshListSoon();
    }
  }

  /** Pin, mute, archive or mark unread. Only this member can see these. */
  async updateSettings(id: string, patch: Partial<Pick<ChatConversation, 'pinned_at' | 'muted_until' | 'archived_at' | 'marked_unread'>>) {
    this.updateConversation(id, (list) => patchConversation(list, id, patch));
    const { error } = await this.supabase.from('conversation_settings').upsert({ conversation_id: id, user_id: this.userId, ...patch, updated_at: new Date().toISOString() });
    if (error) {
      this.onConversationChanged(id);
      throw error;
    }
  }

  /** Clears the history and hides the conversation for this member only. */
  async clearConversation(id: string) {
    await this.call('clear_conversation', { p_conversation_id: id });
    this.cache.write<ChatConversation[]>(chatKeys.list(this.userId), (list) => list.filter((c) => c.id !== id));
    this.cache.write<ChatHistory>(chatKeys.history(this.userId, id), () => ({ pages: [[]], pageParams: [null] }));
  }

  openDirect = (userId: string) => this.call<string>('get_or_create_direct_conversation', { p_other_user_id: userId });
  createGroup = (name: string, memberIds: string[]) => this.call<string>('create_group_conversation', { p_name: name, p_member_ids: memberIds });
  renameGroup = (id: string, name: string) => this.call<void>('rename_group', { p_conversation_id: id, p_name: name });
  addMembers = (id: string, memberIds: string[]) => this.call<number>('add_group_members', { p_conversation_id: id, p_member_ids: memberIds });
  removeMember = (id: string, userId: string) => this.call<void>('remove_group_member', { p_conversation_id: id, p_user_id: userId });
  setAdmin = (id: string, member: ChatMember, admin: boolean) => this.call<void>('set_group_admin', { p_conversation_id: id, p_user_id: member.id, p_admin: admin });
}
