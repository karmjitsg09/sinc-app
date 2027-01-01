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
