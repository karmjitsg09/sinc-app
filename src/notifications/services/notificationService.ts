import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { sendPush } from '../../lib/pushNotificationService';
import { onReconnect } from '../../lib/onReconnect';

export interface NotificationItem {
  id: string;
  recipient_id: string;
  actor_id: string;
  type: string;
  title: string;
  message: string;
  entity_type: string;
  entity_id: string;
  /** The comment it is about, which its page then shows first. */
  comment_id?: string | null;
  is_read: boolean;
  created_at: string;
  actor?: {
    id: string;
    name: string;
    username: string;
    role?: string;
    avatarUrl?: string | null;
    avatar_url?: string | null;
  };
  followRequestStatus?: 'accepted' | 'rejected' | 'pending' | null;
}

export interface CreateNotificationParams {
  recipientId: string;
  actorId: string;
  type: string;
  title?: string;
  message?: string;
  entityType?: string;
  entityId: string | number;
  actorObj?: any;
}

// Reactive local notifications storage (seeded only in offline mock mode)
export const localNotifications: NotificationItem[] = !isSupabaseConfigured ? [
  {
    id: 'n-1',
    recipient_id: 'u1',
    actor_id: 'u2',
    type: 'follow_request',
    title: 'Follow Request',
    message: 'sent you a follow request',
    entity_type: 'user',
    entity_id: 'u2',
    is_read: false,
    created_at: new Date(Date.now() - 120000).toISOString(),
    actor: {
      id: 'u2',
      name: 'Rahul Sharma',
      username: 'rahul_dev',
      role: 'Software Developer',
      avatarUrl: null
    }
  },
  {
    id: 'n-2',
    recipient_id: 'u1',
    actor_id: 'u3',
    type: 'post_like',
    title: 'Post Liked',
    message: 'liked your post in Tech domain',
    entity_type: 'post',
    entity_id: 'post-1',
    is_read: false,
    created_at: new Date(Date.now() - 600000).toISOString(),
    actor: {
      id: 'u3',
      name: 'Maya Patel',
      username: 'mayap',
      role: 'Digital Marketer',
      avatarUrl: null
    }
  },
  {
    id: 'n-3',
    recipient_id: 'u1',
    actor_id: 'u4',
    type: 'post_comment',
    title: 'New Comment',
    message: 'commented: "Great architectural pattern!"',
    entity_type: 'post',
    entity_id: 'post-1',
    is_read: true,
    created_at: new Date(Date.now() - 3600000).toISOString(),
    actor: {
      id: 'u4',
      name: 'Arun Kumar',
      username: 'arunkumar',
      role: 'Frontend Developer',
      avatarUrl: null
    }
  },
  {
    id: 'n-4',
    recipient_id: 'u1',
    actor_id: 'u6',
    type: 'message',
    title: 'New Message',
    message: 'sent you a message: "Hey, are you joining..."',
    entity_type: 'conversation',
    entity_id: 'c-u1-u6',
    is_read: true,
    created_at: new Date(Date.now() - 7200000).toISOString(),
    actor: {
      id: 'u6',
      name: 'Jordan Vance',
      username: 'jordanv',
      role: 'Product Designer',
      avatarUrl: null
    }
  }
] : [];


const notificationListeners = new Set<() => void>();
export const notifyNotificationStateChange = (): void => {
  notificationListeners.forEach((fn) => fn());
};

export const subscribeToNotificationState = (fn: () => void): (() => void) => {
  notificationListeners.add(fn);
  return () => {
    notificationListeners.delete(fn);
  };
};

// More than anyone scrolls through; the newest ones are what the badge and the page are about.
const NEWEST = 100;

const UNKNOWN_ACTOR = { name: 'User', username: 'user', role: 'Member', avatarUrl: null, avatar_url: null };

export const getNotifications = async (recipientId: string | null): Promise<NotificationItem[]> => {
  if (!recipientId) return [];

  if (!isSupabaseConfigured) {
    return localNotifications
      .filter((n) => n.recipient_id === recipientId)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }

  // 1. Notifications, and the follow requests that say what each request notification is worth now
  const [notifs, requests] = await Promise.all([
    supabase
      .from('notifications')
      .select('*')
      .eq('recipient_id', recipientId)
      .order('created_at', { ascending: false })
      .limit(NEWEST),
    supabase
      .from('follow_requests')
      .select('id, follower_user_id, status, created_at')
      .eq('following_user_id', recipientId)
      .order('updated_at', { ascending: false })
      .limit(NEWEST * 2)
  ]);
  if (notifs.error) throw notifs.error;
  if (requests.error) throw requests.error;
  const notifications: any[] = notifs.data || [];
  const followRequests: any[] = requests.data || [];

  // Recent notifications and recently updated relationships have different windows.
  // Fetch referenced rows outside the window before treating them as cancelled.
  const loaded = new Set(followRequests.map((row) => row.id));
  const missing = [...new Set(notifications
    .filter((n) => n.type === 'follow_request' && !loaded.has(n.entity_id))
    .map((n) => n.entity_id)
    .filter((id) => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)))];
  if (missing.length) {
    const { data, error } = await supabase
      .from('follow_requests')
      .select('id, follower_user_id, status, created_at')
      .eq('following_user_id', recipientId)
      .in('id', missing);
    if (error) throw error;
    followRequests.push(...(data ?? []));
  }

  // 2. Everyone who did something, in one read
  const actorIds = [
    ...new Set([...notifications.map((n) => n.actor_id), ...followRequests.map((fr) => fr.follower_user_id)].filter(Boolean))
  ];
  const actors = new Map<string, any>();
  for (let i = 0; i < actorIds.length; i += NEWEST) {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, name, username, role, avatar_url')
      .in('id', actorIds.slice(i, i + NEWEST));
    if (error) throw error;
    data.forEach((p: any) => {
      actors.set(p.id, {
        id: p.id,
        name: p.name || 'User',
        username: p.username || 'user',
        role: p.role || 'Member',
        avatarUrl: p.avatar_url || null,
        avatar_url: p.avatar_url || null
      });
    });
  }
  const actorOf = (id: string) => actors.get(id) || { id, ...UNKNOWN_ACTOR };

  // 3. One entry for each comment, post or request, newest first
  const merged = new Map<string, NotificationItem>();
  const add = (n: NotificationItem) => {
    const key = n.type + ':' + (n.comment_id || n.entity_id || n.id);
    if (!merged.has(key)) merged.set(key, n);
  };

  const byRequest = new Map(followRequests.map((fr) => [fr.id, fr]));
  notifications.forEach((n) => {
    const request = byRequest.get(n.entity_id);
    // A cancelled request or an older request by the same actor cannot be answered.
    if (n.type === 'follow_request' && (!request || request.follower_user_id !== n.actor_id)) return;
    add({
      ...n,
      actor: actorOf(n.actor_id),
      followRequestStatus: n.type === 'follow_request' ? request.status : null
    });
  });

  // 4. Only genuinely pending requests synthesize a fallback request notification.
  followRequests.forEach((fr) => {
    if (fr.status !== 'pending') return;
    const actor = actorOf(fr.follower_user_id);
    add({
      id: `fr-notif-${fr.id}`,
      recipient_id: recipientId,
      actor_id: fr.follower_user_id,
      type: 'follow_request',
      title: 'Follow Request',
      message: `@${actor.username} sent you a follow request.`,
      entity_type: 'follow_request',
      entity_id: fr.id,
      is_read: false,
      created_at: fr.created_at || new Date().toISOString(),
      actor,
      followRequestStatus: fr.status
    });
  });

  return [...merged.values()].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
};

export const markNotificationAsRead = async (notificationId: string, recipientId: string): Promise<void> => {
  if (!notificationId) return;

  if (isSupabaseConfigured) {
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .match({ id: notificationId, recipient_id: recipientId });
    if (error) throw error;
    return;
  }

  const target = localNotifications.find((n) => n.id === notificationId);
  if (target) target.is_read = true;
  notifyNotificationStateChange();
};

export const markAllNotificationsAsRead = async (recipientId: string | null): Promise<void> => {
  if (!recipientId) return;

  if (isSupabaseConfigured) {
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('recipient_id', recipientId)
      .eq('is_read', false);
    if (error) throw error;
    return;
  }

  localNotifications.forEach((n) => {
    if (n.recipient_id === recipientId) n.is_read = true;
  });
  notifyNotificationStateChange();
};

export const createNotification = async ({
  recipientId,
  actorId,
  type,
  title,
  message,
  entityType = 'follow_request',
  entityId,
  actorObj = null
}: CreateNotificationParams): Promise<any> => {
  if (!recipientId || !actorId || recipientId === actorId) {
    return null;
  }

  // Resolve actor profile details
  let actor = actorObj;
  if (!actor && !message && isSupabaseConfigured) {
    try {
      const { data: dbActor } = await supabase
        .from('profiles')
        .select('id, name, username, role, avatar_url')
        .eq('id', actorId)
        .maybeSingle();
      if (dbActor) {
        actor = {
          id: dbActor.id,
          name: dbActor.name || 'User',
          username: dbActor.username || 'user',
          role: dbActor.role || 'Member',
          avatarUrl: dbActor.avatar_url || null,
          avatar_url: dbActor.avatar_url || null
        };
      }
    } catch (e) {
      // Ignore
    }
  }

  if (!actor) {
    actor =  {
      id: actorId,
      name: 'User',
      username: 'user',
      avatarUrl: null
    };
  }

  // Construct standard notification message
  const actorName = actor.username ? `@${actor.username}` : (actor.name || 'User');
  let finalMessage = message;
  if (!finalMessage) {
    if (type === 'follow_request') {
      finalMessage = `${actorName} sent you a follow request.`;
    } else if (type === 'follow_accepted') {
      finalMessage = `${actorName} accepted your follow request.`;
    } else if (type === 'new_follower') {
      finalMessage = `${actorName} started following you.`;
    } else {
      finalMessage = `${actorName} sent you a notification.`;
    }
  }

  if (isSupabaseConfigured) {
    // The database checks the event, writes the text and keeps one unread notification for each event.
    const { error } = await supabase.from('notifications').insert({
      recipient_id: recipientId,
      actor_id: actorId,
      type,
      title: title || 'Notification',
      message: finalMessage,
      entity_type: entityType,
      entity_id: String(entityId)
    });
    if (error) {
      console.warn('[NotificationService] Notification not created:', error.message);
      return { success: false };
    }
    // Replies have no push message of their own yet; the server would refuse the request.
    if (type !== 'comment_reply') void sendPush({ recipientId, type, entityType, entityId: String(entityId) });
    return { success: true };
  }

  const newNotif: NotificationItem = {
    id: `n-${Date.now()}`,
    recipient_id: recipientId,
    actor_id: actorId,
    type,
    title: title || 'Notification',
    message: finalMessage,
    entity_type: entityType,
    entity_id: String(entityId),
    is_read: false,
    created_at: new Date().toISOString(),
    actor,
    followRequestStatus: type === 'follow_request' ? 'pending' : null
  };
  localNotifications.unshift(newNotif);
  notifyNotificationStateChange();
  return { success: true, notification: newNotif };
};

/**
 * Tells the app when something changed for this member. Changes that arrive together count as one,
 * and after a lost connection it reports once, because changes made meanwhile were not received.
 */
export const subscribeToRealtimeNotifications = (recipientId: string, onChange: () => void): (() => void) => {
  if (!isSupabaseConfigured) return subscribeToNotificationState(onChange);

  let timer: ReturnType<typeof setTimeout> | null = null;
  const changed = () => {
    timer ??= setTimeout(() => {
      timer = null;
      onChange();
    }, 300);
  };
  const channel = supabase
    .channel(`notifs_hub_${recipientId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'notifications', filter: `recipient_id=eq.${recipientId}` },
      changed
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'follow_requests' },
      changed
    )
    .subscribe(onReconnect(changed));

  return () => {
    if (timer) clearTimeout(timer);
    supabase.removeChannel(channel);
  };
};
