import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { onReconnect } from '../../lib/onReconnect';

export interface FormattedDomainMessage {
  id: string;
  text: string;
  userId: string;
  type: 'sent' | 'received';
  senderName: string;
  senderUsername: string | null;
  senderAvatar: string | null;
  createdAt: string;
  isPersisted: boolean;
}

export interface DomainMessageResult {
  messages: FormattedDomainMessage[];
  error: any;
}

export interface SendDomainMessageParams {
  domainId: string;
  channelId: string;
  userId: string;
  content: string;
  senderProfile?: {
    name?: string;
    username?: string | null;
    avatar_url?: string | null;
    avatarUrl?: string | null;
  };
}

export interface SendDomainMessageResult {
  success: boolean;
  message?: FormattedDomainMessage;
  error?: any;
}

export interface SubscribeDomainParams {
  domainId: string;
  channelId: string;
  currentUserId?: string;
  onMessage: (message: FormattedDomainMessage) => void;
  /** The connection is back after it was lost: messages sent meanwhile were not received. */
  onMissed: () => void;
}

const PAGE = 500;

/** The newest messages of a channel, oldest first. Nothing is kept on the device: membership is checked each time. */
export async function getDomainMessages(domainId: string, channelId: string, currentUserId?: string): Promise<DomainMessageResult> {
  if (!domainId || !channelId || !isSupabaseConfigured) return { messages: [], error: null };

  const { data, error } = await supabase
    .from('domain_messages')
    .select('id, domain_id, channel_id, user_id, content, created_at, profiles:user_id(id, name, avatar_url, username)')
    .eq('domain_id', domainId)
    .eq('channel_id', channelId)
    .order('created_at', { ascending: false })
    .limit(PAGE);
  if (error) {
    console.error('[domainMessageService] Messages could not be loaded:', error.message);
    return { messages: [], error };
  }

  const messages = (data as any[]).reverse().map((m): FormattedDomainMessage => ({
    id: m.id,
    text: m.content,
    userId: m.user_id,
    type: m.user_id === currentUserId ? 'sent' : 'received',
    senderName: m.profiles?.name || (m.user_id === currentUserId ? 'You' : 'Member'),
    senderUsername: m.profiles?.username || null,
    senderAvatar: m.profiles?.avatar_url || null,
    createdAt: m.created_at,
    isPersisted: true
  }));
  return { messages, error: null };
}

// Active Realtime channel cache
const activeChannelsMap = new Map<string, RealtimeChannel>();

function getOrCreateChannel(domainId: string, channelId: string): RealtimeChannel {
  const channelName = `domain_chat_sync_${domainId}_${channelId}`;
  if (activeChannelsMap.has(channelName)) {
    return activeChannelsMap.get(channelName)!;
  }
  const channel = supabase.channel(channelName);
  activeChannelsMap.set(channelName, channel);
  return channel;
}

/**
 * Sends a new message in a domain channel.
 * Saves to the `domain_messages` table. Others receive the saved row, never what a browser claims to have sent:
 * the row has passed the content filter, the suspension check and the sender check.
 */
export async function sendDomainMessage({
  domainId,
  channelId,
  userId,
  content,
  senderProfile = {}
}: SendDomainMessageParams): Promise<SendDomainMessageResult> {
  if (!content || !content.trim()) {
    return { success: false, error: new Error('Message content cannot be empty') };
  }
  if (!domainId || !channelId || !userId) {
    return { success: false, error: new Error('Missing domainId, channelId, or userId') };
  }

  const trimmed = content.trim();
  const tempId = `dm_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
  const timestamp = new Date().toISOString();

  const optimisticMessage: FormattedDomainMessage = {
    id: tempId,
    text: trimmed,
    userId: userId,
    type: 'sent',
    senderName: senderProfile?.name || 'You',
    senderUsername: senderProfile?.username || null,
    senderAvatar: senderProfile?.avatar_url || senderProfile?.avatarUrl || null,
    createdAt: timestamp,
    isPersisted: false
  };

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from('domain_messages')
        .insert([
          {
            domain_id: domainId,
            channel_id: channelId,
            user_id: userId,
            content: trimmed
          }
        ])
        .select('id, created_at')
        .single();

      if (error) {
        console.warn('[domainMessageService] Insert error:', error.message || error);
        return {
          success: false,
          error,
          message: optimisticMessage
        };
      }

      const persistedMessage: FormattedDomainMessage = {
        ...optimisticMessage,
        id: data?.id || tempId,
        createdAt: data?.created_at || timestamp,
        isPersisted: true
      };

      return {
        success: true,
        message: persistedMessage,
        error: null
      };
    } catch (dbErr) {
      console.warn('[domainMessageService] Persistence exception:', dbErr);
      return {
        success: false,
        error: dbErr,
        message: optimisticMessage
      };
    }
  }

  return { success: false, message: optimisticMessage, error: new Error('Messages are not available right now.') };
}

type Sender = { name: string | null; username: string | null; avatar_url: string | null } | null;
const senders = new Map<string, Promise<Sender>>();
/** The saved row has no name in it, so it is looked up once per sender. */
function getSender(userId: string): Promise<Sender> {
  let sender = senders.get(userId);
  if (!sender) {
    sender = Promise.resolve(supabase.from('profiles').select('name, username, avatar_url').eq('id', userId).maybeSingle()).then(({ data, error }) => {
      if (error) {
        console.warn('[domainMessageService] Sender lookup failed:', error.message);
        senders.delete(userId);
      }
      return data;
    });
    senders.set(userId, sender);
  }
  return sender;
}

/**
 * Subscribes to realtime updates for a domain channel.
 */
export function subscribeToDomainChannel({
  domainId,
  channelId,
  currentUserId,
  onMessage,
  onMissed
}: SubscribeDomainParams): () => void {
  if (!isSupabaseConfigured || !domainId || !channelId) {
    return () => {};
  }

  const channelName = `domain_chat_sync_${domainId}_${channelId}`;
  const seenMessageIds = new Set<string>();

  const handleIncoming = (newMsg: any) => {
    if (!newMsg || !newMsg.id) return;
    if (seenMessageIds.has(newMsg.id)) return;
    seenMessageIds.add(newMsg.id);

    const isMine = newMsg.userId === currentUserId || newMsg.user_id === currentUserId;
    const formatted: FormattedDomainMessage = {
      id: newMsg.id,
      text: newMsg.content || newMsg.text,
      userId: newMsg.userId || newMsg.user_id,
      type: isMine ? 'sent' : 'received',
      senderName: isMine ? 'You' : (newMsg.senderName || newMsg.sender_name || 'Member'),
      senderUsername: newMsg.senderUsername || newMsg.sender_username || null,
      senderAvatar: newMsg.senderAvatar || newMsg.sender_avatar || null,
      createdAt: newMsg.createdAt || newMsg.created_at || new Date().toISOString(),
      isPersisted: true
    };

    onMessage(formatted);
  };

  const channel = getOrCreateChannel(domainId, channelId);
  const reconnected = onReconnect(onMissed);

  channel
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'domain_messages',
        filter: `domain_id=eq.${domainId}`
      },
      (payload: any) => {
        if (payload?.new && payload.new.channel_id === channelId) {
          void getSender(payload.new.user_id).then((sender) =>
            handleIncoming({
              id: payload.new.id,
              user_id: payload.new.user_id,
              content: payload.new.content,
              created_at: payload.new.created_at,
              sender_name: sender?.name,
              sender_username: sender?.username,
              sender_avatar: sender?.avatar_url
            })
          );
        }
      }
    )
    .subscribe((status, err) => {
      reconnected(status);
      if (err) {
        console.warn(`[domainMessageService] Subscription error on ${channelName}:`, err);
      }
    });

  return () => {
    try {
      activeChannelsMap.delete(channelName);
      supabase.removeChannel(channel);
    } catch (e) {}
  };
}
