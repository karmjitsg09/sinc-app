/** What a member's Follow button should say about another member. */
export type FollowStatus = 'none' | 'pending_sent' | 'pending_received' | 'accepted';

export interface FollowRow {
  follower_user_id: string;
  following_user_id: string;
  status?: string | null;
  [key: string]: any;
}

export interface ResolvedFollowState<T extends FollowRow = FollowRow> {
  /** Outgoing relationship state (or 'pending_received' when they requested you and you do not follow them yet). */
  status: FollowStatus;
  /** The row backing `status` (your outgoing row when present, otherwise an incoming pending request). */
  request: T | null;
  /** True when the other member currently follows you (independent of your own follow state). */
  followsMe: boolean;
  /** Incoming pending follow request from the other member, when present (for private accounts). */
  incomingRequest: T | null;
}

/**
 * Reads follow rows between two members from one side.
 * Outgoing and incoming relationships are strictly independent: someone following you
 * never marks you as following them.
 */
export function resolveFollowStatus<T extends FollowRow>(
  rows: T[] | null | undefined,
  currentUserId: string
): ResolvedFollowState<T> {
  const all = rows ?? [];
  const outgoing = all.find((r) => r.follower_user_id === currentUserId) ?? null;
  const incoming = all.find((r) => r.follower_user_id !== currentUserId) ?? null;
  const followsMe = incoming?.status === 'accepted';
  const incomingRequest = incoming?.status === 'pending' ? incoming : null;

  if (outgoing?.status === 'accepted') {
    return { status: 'accepted', request: outgoing, followsMe, incomingRequest };
  }
  if (outgoing?.status === 'pending') {
    return { status: 'pending_sent', request: outgoing, followsMe, incomingRequest };
  }
  if (incomingRequest) {
    return { status: 'pending_received', request: incomingRequest, followsMe, incomingRequest };
  }
  return { status: 'none', request: outgoing, followsMe, incomingRequest };
}

export interface StatsRefreshToken {
  profileId: string;
  seq: number;
}

/**
 * Tracks per-profile stats requests so slower, older reads (or reads for a
 * previously viewed profile) cannot overwrite newer counts.
 */
export function createStatsRefreshTracker() {
  let activeProfileId = '';
  let latestSeq = 0;

  return {
    setProfile(profileId: string) {
      if (activeProfileId !== profileId) {
        activeProfileId = profileId;
        latestSeq += 1;
      }
    },
    begin(profileId: string): StatsRefreshToken {
      activeProfileId = profileId;
      latestSeq += 1;
      return { profileId, seq: latestSeq };
    },
    isCurrent(token: StatsRefreshToken): boolean {
      return token.profileId === activeProfileId && token.seq === latestSeq;
    },
    invalidate() {
      latestSeq += 1;
    }
  };
}

export interface FollowRealtimeClassification {
  touchesProfile: boolean;
  touchesPair: boolean;
}

/**
 * Matches a Supabase Realtime `follow_requests` payload against the viewed
 * profile and optional viewer/target pair. On DELETE, Supabase sends `new: {}`
 * and often a primary-key-only `old` object, so those fall back to refreshing.
 */
export function classifyFollowRealtimeEvent(
  payload: any,
  activeUserId: string,
  currentUserId?: string | null
): FollowRealtimeClassification {
  const isDelete = payload?.eventType === 'DELETE';
  const row = isDelete ? payload?.old : payload?.new && Object.keys(payload.new).length > 0 ? payload.new : payload?.old;
  if (!row || typeof row !== 'object') {
    return { touchesProfile: false, touchesPair: false };
  }

  const hasUserIds = Boolean(row.follower_user_id || row.following_user_id);
  if (isDelete && !hasUserIds) {
    return { touchesProfile: true, touchesPair: Boolean(currentUserId && currentUserId !== activeUserId) };
  }

  const touchesProfile = row.follower_user_id === activeUserId || row.following_user_id === activeUserId;
  const touchesPair = Boolean(
    currentUserId &&
      currentUserId !== activeUserId &&
      ((row.follower_user_id === currentUserId && row.following_user_id === activeUserId) ||
        (row.follower_user_id === activeUserId && row.following_user_id === currentUserId))
  );
  return { touchesProfile, touchesPair };
}

/** Only a confirmed, still-pending request can expose owner actions. */
export function canAnswerFollow(type: string, stored?: string | null, displayed?: string | null) {
  return type === 'follow_request' && stored === 'pending' && displayed === 'pending';
}
