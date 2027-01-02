import { searchTerm } from '@sinc/shared';
import { supabase, isSupabaseConfigured } from './supabase';
import { createNotification } from '../notifications/services/notificationService';
import { checkBlockStatus, checkBlockStatuses, isBlockedSync } from './blockService';
import { classifyFollowRealtimeEvent, resolveFollowStatus, FollowStatus } from './followStatus';
import { forgetProfiles, rememberVerified } from './cachedRead';

// In-memory reactive state for mock mode & fallback state
let localFollowRequests: any[] = [
  { id: 'fr-1', follower_user_id: 'u1', following_user_id: 'u3', status: 'accepted', created_at: new Date().toISOString() },
  { id: 'fr-2', follower_user_id: 'u2', following_user_id: 'u1', status: 'pending', created_at: new Date().toISOString() },
  { id: 'fr-3', follower_user_id: 'u1', following_user_id: 'u6', status: 'accepted', created_at: new Date().toISOString() }
];

const listeners = new Set<() => void>();
const notifyListeners = () => {
  forgetProfiles();
  listeners.forEach((fn) => fn());
};

export const subscribeToLocalState = (fn: () => void): (() => boolean) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

// Removal is asynchronous. A restarted watcher must not reuse a leaving channel.
let followWatcherId = 0;

// Keep other open views and the suggestions cache current across devices.
export function watchFollowChanges(view: string, refresh: () => void, profileId?: string) {
  const unsubscribe = subscribeToLocalState(refresh);
  const channel = isSupabaseConfigured
    ? supabase.channel('follow-changes:' + view + ':' + ++followWatcherId)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'follow_requests' }, (payload) => {
          if (!profileId || classifyFollowRealtimeEvent(payload, profileId).touchesProfile) refresh();
        })
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') refresh();
        })
    : null;
  return () => {
    unsubscribe();
    if (channel) void supabase.removeChannel(channel);
  };
}

// ==========================================
// SEARCH PROFILES SERVICE
// ==========================================
export const searchProfiles = async (query: string = '', currentUserId: string = '', limit = 50): Promise<any[]> => {
  const qClean = searchTerm(query.replace(/^@/, '').toLowerCase());

  if (isSupabaseConfigured) {
    try {
      let req = supabase
        .from('profiles')
        .select('id, name, username, role, bio, avatar_url, skills, domains, is_verified, is_private')
        .order(qClean ? 'name' : 'created_at')
        .limit(limit);
      if (qClean) {
        req = req.or(`name.ilike.%${qClean}%,username.ilike.%${qClean}%,role.ilike.%${qClean}%`);
      }
      const { data, error } = await req;
      
      if (error) {
        console.error('PROFILE SEARCH SUPABASE ERROR:', error);
      }

      if (!error && data) {
        rememberVerified(data);
        const dbProfiles = data.map((p: any) => ({
          id: p.id,
          name: p.name || 'User',
          username: p.username || 'user',
          role: p.role || 'Member',
          bio: p.bio || '',
          avatarUrl: p.avatar_url || null,
          avatar_url: p.avatar_url || null,
          skills: p.skills || [],
          domains: p.domains || [],
          location: '',
          is_private: Boolean(p.is_private),
          is_verified: false
        }));

        const otherMatches = dbProfiles.filter((u: any) => u.id !== currentUserId && !isBlockedSync(currentUserId, u.id));
        return otherMatches;
      }
      return [];
    } catch (e) {
      console.error('Supabase profile search error:', e);
      return [];
    }
  }

  // No backend configured: return no results rather than inventing people.
  return [];
};

// ==========================================
// FOLLOW REQUEST SERVICE
// ==========================================
export interface FollowInfo {
  status: FollowStatus | 'self' | 'blocked_by_me';
  request: any | null;
  followsMe?: boolean;
  incomingRequest?: any | null;
  isBlocked?: boolean;
  blockedByMe?: boolean;
  blockedByTarget?: boolean;
}

/** What the Follow button should say for each of these people: two requests for the whole list. */
export const getBatchFollowStatuses = async (
  currentUserId: string | null | undefined,
  targetUserIds: string[] = []
): Promise<Record<string, FollowInfo>> => {
  const statuses: Record<string, FollowInfo> = {};
  if (!currentUserId) return statuses;

  targetUserIds.forEach((id) => {
    statuses[id] = { status: id === currentUserId ? 'self' : 'none', request: null };
  });
  const ids = Object.keys(statuses).filter((id) => id && id !== currentUserId);
  if (ids.length === 0) return statuses;

  const list = ids.join(',');
  const [blocks, follows] = await Promise.all([
    checkBlockStatuses(currentUserId, ids),
    isSupabaseConfigured
      ? supabase
          .from('follow_requests')
          .select('*')
          .or(
            `and(follower_user_id.eq.${currentUserId},following_user_id.in.(${list})),and(following_user_id.eq.${currentUserId},follower_user_id.in.(${list}))`
          )
      : { data: localFollowRequests, error: null }
  ]);
  if (follows.error) console.warn('[socialService] getBatchFollowStatuses error:', follows.error.message);

  ids.forEach((id) => {
    const { isBlocked, blockedByMe } = blocks[id];
    if (isBlocked) {
      statuses[id] = blockedByMe
        ? { status: 'blocked_by_me', isBlocked, blockedByMe, request: null }
        : { status: 'none', isBlocked, blockedByTarget: true, request: null };
      return;
    }
    const rows = (follows.data || []).filter(
      (r: any) =>
        (r.follower_user_id === currentUserId && r.following_user_id === id) ||
        (r.follower_user_id === id && r.following_user_id === currentUserId)
    );
    statuses[id] = resolveFollowStatus(rows, currentUserId);
  });
  return statuses;
};

/** The same for one person. */
export const getFollowStatus = async (
  currentUserId: string | null | undefined,
  targetUserId: string | null | undefined
): Promise<FollowInfo> => {
  if (!currentUserId || !targetUserId) return { status: 'self', request: null };
  return (await getBatchFollowStatuses(currentUserId, [targetUserId]))[targetUserId];
};

export const sendFollowRequest = async (currentUserId: string, targetUserId: string): Promise<any> => {
  if (!currentUserId || !targetUserId || currentUserId === targetUserId) {
    return { success: false, error: 'Cannot follow yourself or invalid user IDs' };
  }

  // Enforce blocking rules
  const blockInfo = await checkBlockStatus(currentUserId, targetUserId);
  if (blockInfo.isBlocked) {
    return { success: false, error: 'You cannot follow this user.' };
  }

  if (isSupabaseConfigured) {
    try {
      // 1. Check if a follow request already exists in Supabase
      const { data: existing, error: existingErr } = await supabase
        .from('follow_requests')
        .select('*')
        .eq('follower_user_id', currentUserId)
        .eq('following_user_id', targetUserId)
        .maybeSingle();

      if (existingErr) {
        console.error('[socialService] Error checking existing follow request:', existingErr);
        return { success: false, error: existingErr.message };
      }

      // Helper to fetch sender profile for notification attribution
      const getSenderProfile = async () => {
        try {
          const { data: pData } = await supabase
            .from('profiles')
            .select('id, name, username, avatar_url, role')
            .eq('id', currentUserId)
            .maybeSingle();
          if (pData) {
            const senderName = pData.username || pData.name || 'user';
            return {
              username: senderName,
              profile: {
                id: pData.id,
                name: pData.name || senderName,
                username: pData.username || senderName,
                role: pData.role || 'Member',
                avatarUrl: pData.avatar_url || null,
                avatar_url: pData.avatar_url || null
              }
            };
          }
        } catch (e) {}
        return { username: 'user', profile: null };
      };

      const notifyFollowOutcome = async (row: any): Promise<any> => {
        const { username: senderUsername, profile: senderProfile } = await getSenderProfile();
        if (row.status === 'accepted') {
          await createNotification({
            recipientId: targetUserId,
            actorId: currentUserId,
            type: 'new_follower',
            title: 'New Follower',
            message: `@${senderUsername} started following you.`,
            entityType: 'user',
            entityId: currentUserId,
            actorObj: senderProfile
          });
          return row;
        }

        const notifRes = await createNotification({
          recipientId: targetUserId,
          actorId: currentUserId,
          type: 'follow_request',
          title: 'Follow Request',
          message: `@${senderUsername} sent you a follow request.`,
          entityType: 'follow_request',
          entityId: row.id,
          actorObj: senderProfile
        });

        // If the target switched from private to public before the notification was written,
        // the DB promoted the row to 'accepted' and rejected the stale 'follow_request' notification.
        if (notifRes?.success === false) {
          const { data: latest, error: latestErr } = await supabase
            .from('follow_requests')
            .select('*')
            .eq('follower_user_id', currentUserId)
            .eq('following_user_id', targetUserId)
            .maybeSingle();
          if (!latestErr && latest?.status === 'accepted') {
            await createNotification({
              recipientId: targetUserId,
              actorId: currentUserId,
              type: 'new_follower',
              title: 'New Follower',
              message: `@${senderUsername} started following you.`,
              entityType: 'user',
              entityId: currentUserId,
              actorObj: senderProfile
            });
            return latest;
          }
        }
        return row;
      };

      const retryRejectedRequest = async (row: any): Promise<any> => {
        // Re-request a previously rejected row; the DB trigger auto-accepts if target is public.
        const { data: updatedReq, error: updateErr } = await supabase
          .from('follow_requests')
          .update({ status: 'pending', updated_at: new Date().toISOString() })
          .eq('id', row.id)
          .eq('status', 'rejected')
          .select()
          .maybeSingle();

        if (updateErr) {
          console.error('[socialService] Error resetting follow request:', updateErr);
          return { success: false, error: updateErr.message };
        }

        if (!updatedReq) {
          const { data: latest, error: latestErr } = await supabase
            .from('follow_requests')
            .select('*')
            .eq('follower_user_id', currentUserId)
            .eq('following_user_id', targetUserId)
            .maybeSingle();
          if (!latestErr && latest && (latest.status === 'pending' || latest.status === 'accepted')) {
            return { success: true, status: latest.status, request: latest };
          }
          return { success: false, error: 'Follow request could not be retried. Please try again.' };
        }

        const effectiveReq = await notifyFollowOutcome(updatedReq);
        notifyListeners();
        return { success: true, status: effectiveReq.status, request: effectiveReq };
      };

      if (existing) {
        if (existing.status === 'pending') {
          return { success: true, status: 'pending', request: existing };
        }
        if (existing.status === 'accepted') {
          return { success: true, status: 'accepted', request: existing };
        }

        return await retryRejectedRequest(existing);
      }

      // 2. Insert follow row; the DB trigger automatically sets 'accepted' for public profiles
      //    and keeps 'pending' for private profiles.
      const { data: newReq, error: insertErr } = await supabase
        .from('follow_requests')
        .insert([{ follower_user_id: currentUserId, following_user_id: targetUserId, status: 'pending' }])
        .select()
        .single();

      // Handle concurrent duplicate taps gracefully by returning the stored row,
      // or retrying if the duplicate was already rejected.
      if (insertErr?.code === '23505') {
        const dup = await supabase
          .from('follow_requests')
          .select('*')
          .eq('follower_user_id', currentUserId)
          .eq('following_user_id', targetUserId)
          .maybeSingle();
        if (!dup.error && dup.data) {
          if (dup.data.status === 'rejected') {
            return await retryRejectedRequest(dup.data);
          }
          return { success: true, status: dup.data.status, request: dup.data };
        }
      }

      if (insertErr) {
        console.error('[socialService] Error inserting follow request:', insertErr);
        return { success: false, error: insertErr.message };
      }

      // 3. Notify recipient with 'new_follower' (public) or 'follow_request' (private).
      const effectiveReq = await notifyFollowOutcome(newReq);

      notifyListeners();
      return { success: true, status: effectiveReq.status, request: effectiveReq };
    } catch (e: any) {
      console.error('[socialService] sendFollowRequest exception:', e);
      return { success: false, error: e?.message || 'Failed to send follow request' };
    }
  }

  // Local fallback state
  let existingReq = localFollowRequests.find(
    (r) => r.follower_user_id === currentUserId && r.following_user_id === targetUserId
  );
  if (!existingReq) {
    existingReq = {
      id: `fr-${Date.now()}`,
      follower_user_id: currentUserId,
      following_user_id: targetUserId,
      status: 'pending',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    localFollowRequests.push(existingReq);
    notifyListeners();
  } else if (existingReq.status === 'rejected') {
    existingReq.status = 'pending';
    existingReq.updated_at = new Date().toISOString();
    notifyListeners();
  } else if (existingReq.status === 'pending') {
    return { success: true, status: 'pending', request: existingReq };
  } else if (existingReq.status === 'accepted') {
    return { success: true, status: 'accepted', request: existingReq };
  }

  await createNotification({
    recipientId: targetUserId,
    actorId: currentUserId,
    type: 'follow_request',
    title: 'Follow Request',
    message: `@${currentUserId} sent you a follow request.`,
    entityType: 'follow_request',
    entityId: existingReq.id
  });

  return { success: true, status: 'pending', request: existingReq };
};

export const respondToFollowRequest = async (
  requestId: string | null | undefined,
  currentUserId: string | null | undefined,
  targetUserId: string | null | undefined,
  newStatus: string
): Promise<any> => {
  if (!currentUserId || !targetUserId) {
    return { success: false, error: 'Missing current user ID or target user ID' };
  }

  if (isSupabaseConfigured) {
    try {
      let cleanReqId = requestId;
      if (cleanReqId && typeof cleanReqId === 'string' && cleanReqId.startsWith('fr-notif-')) {
        cleanReqId = cleanReqId.replace('fr-notif-', '');
      }

      const nowIso = new Date().toISOString();
      const updatePayload = {
        status: newStatus,
        updated_at: nowIso
      };

      const performUpdate = async (matchColumn: string, matchVal: string) => {
        const { data, error } = await supabase
          .from('follow_requests')
          .update(updatePayload)
          .eq(matchColumn, matchVal)
          .eq('status', 'pending')
          .eq('following_user_id', currentUserId)
          .select()
          .maybeSingle();

        if (error) {
          console.error('[socialService] Failed to update follow request:', error.message);
          return null;
        }
        return data;
      };

      let updatedReq = null;
      if (cleanReqId && !cleanReqId.startsWith('fr-')) {
        updatedReq = await performUpdate('id', cleanReqId);
      }

      if ((!cleanReqId || cleanReqId.startsWith('fr-')) && targetUserId) {
        updatedReq = await performUpdate('follower_user_id', targetUserId);
      }

      if (!updatedReq) {
        console.warn('[socialService] No matching follow request found to update:', { requestId, currentUserId, targetUserId, newStatus });
        return { success: false, error: 'Follow request not found or not authorized to update' };
      }

      // Mark the recipient's follow request notification as read
      try {
        await supabase
          .from('notifications')
          .update({ is_read: true })
          .eq('recipient_id', currentUserId)
          .eq('actor_id', targetUserId)
          .eq('type', 'follow_request');

        if (cleanReqId) {
          await supabase
            .from('notifications')
            .update({ is_read: true })
            .eq('recipient_id', currentUserId)
            .eq('entity_id', cleanReqId);
        }
      } catch (err) {
        console.warn('[socialService] Error marking notification read:', err);
      }

      // If accepted, notify the original requester
      if (newStatus === 'accepted') {
        let responderUsername = 'user';
        let responderProfile: any = null;
        try {
          const { data: pData } = await supabase
            .from('profiles')
            .select('id, name, username, avatar_url, role')
            .eq('id', currentUserId)
            .maybeSingle();
          if (pData) {
            responderUsername = pData.username || pData.name || 'user';
            responderProfile = {
              id: pData.id,
              name: pData.name || responderUsername,
              username: pData.username || responderUsername,
              role: pData.role || 'Member',
              avatarUrl: pData.avatar_url || null,
              avatar_url: pData.avatar_url || null
            };
          }
        } catch (e) {}

        await createNotification({
          recipientId: targetUserId,
          actorId: currentUserId,
          type: 'follow_accepted',
          title: 'Follow Accepted',
          message: `@${responderUsername} accepted your follow request.`,
          entityType: 'user',
          entityId: currentUserId,
          actorObj: responderProfile
        });
      }

      notifyListeners();
      return { success: true, status: newStatus, request: updatedReq };
    } catch (e: any) {
      console.error('[socialService] respondToFollowRequest exception:', e);
      return { success: false, error: e?.message || 'Failed to respond to follow request' };
    }
  }

  // Local fallback state
  localFollowRequests = localFollowRequests.map((r) => {
    if (
      (r.id === requestId) ||
      (r.follower_user_id === targetUserId && r.following_user_id === currentUserId)
    ) {
      return { ...r, status: newStatus, updated_at: new Date().toISOString() };
    }
    return r;
  });
  notifyListeners();

  if (newStatus === 'accepted') {
    await createNotification({
      recipientId: targetUserId,
      actorId: currentUserId,
      type: 'follow_accepted',
      title: 'Follow Accepted',
      message: 'accepted your follow request',
      entityType: 'user',
      entityId: currentUserId
    });
  }

  return { success: true, status: newStatus };
};

export const removeFollow = async (
  currentUserId: string,
  targetUserId: string
): Promise<{ success: boolean; error?: string }> => {
  if (!currentUserId || !targetUserId) {
    return { success: false, error: 'Invalid user IDs' };
  }

  // Only remove the caller's outgoing follow/request; never remove the reverse direction.
  if (isSupabaseConfigured) {
    try {
      const { error } = await supabase
        .from('follow_requests')
        .delete()
        .eq('follower_user_id', currentUserId)
        .eq('following_user_id', targetUserId);

      if (error) {
        console.error('[socialService] removeFollow error:', error);
        return { success: false, error: error.message };
      }

      notifyListeners();
      return { success: true };
    } catch (e: any) {
      console.error('[socialService] removeFollow exception:', e);
      return { success: false, error: e?.message || 'Failed to remove follow relationship' };
    }
  }

  localFollowRequests = localFollowRequests.filter(
    (r) => !(r.follower_user_id === currentUserId && r.following_user_id === targetUserId)
  );
  notifyListeners();
  return { success: true };
};
