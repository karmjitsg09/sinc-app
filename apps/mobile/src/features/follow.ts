import { supabase } from '@/lib/supabase';

/** The database decides whether a follow needs approval. */
export type FollowStatus = 'none' | 'pending' | 'accepted';

export interface FollowState {
  /** Me following them. */
  mine: FollowStatus;
  /** Them following me. */
  theirs: FollowStatus;
}

export async function fetchFollowState(me: string, other: string): Promise<FollowState> {
  const { data, error } = await supabase
    .from('follow_requests')
    .select('follower_user_id, status')
    .or(`and(follower_user_id.eq.${me},following_user_id.eq.${other}),and(follower_user_id.eq.${other},following_user_id.eq.${me})`);
  if (error) throw error;
  const status = (follower: string): FollowStatus => {
    const s = data.find((r) => r.follower_user_id === follower)?.status;
    return s === 'pending' || s === 'accepted' ? s : 'none';
  };
  return { mine: status(me), theirs: status(other) };
}

export async function requestFollow(me: { id: string; username: string }, other: string): Promise<'pending' | 'accepted'> {
  // Retry only declined rows. A stale tap must never delete a live relationship.
  const retry = await supabase
    .from('follow_requests')
    .update({ status: 'pending' })
    .eq('follower_user_id', me.id)
    .eq('following_user_id', other)
    .eq('status', 'rejected')
    .select('id, status')
    .maybeSingle();
  if (retry.error) throw retry.error;
  const { data, error } = retry.data ? retry : await supabase
    .from('follow_requests')
    .insert({ follower_user_id: me.id, following_user_id: other, status: 'pending' })
    .select('id, status')
    .single();
  if (error?.code === '23505') {
    const { mine } = await fetchFollowState(me.id, other);
    if (mine !== 'none') return mine;
  }
  if (error) throw error;
  if (!data) throw new Error('Follow could not be saved.');
  if (data.status === 'accepted') {
    await notify(me.id, other, { type: 'new_follower', title: 'New Follower', message: `@${me.username} started following you.`, entity_type: 'user', entity_id: me.id });
    return 'accepted';
  }
  const sent = await notify(me.id, other, { type: 'follow_request', title: 'Follow Request', message: `@${me.username} sent you a follow request.`, entity_type: 'follow_request', entity_id: data.id });
  if (!sent) {
    // If the target switched from private to public before the notification was written,
    // the DB promoted the row to 'accepted' and rejected the stale 'follow_request' notification.
    const { data: latest, error: latestError } = await supabase
      .from('follow_requests')
      .select('status')
      .eq('follower_user_id', me.id)
      .eq('following_user_id', other)
      .maybeSingle();
    if (!latestError && latest?.status === 'accepted') {
      await notify(me.id, other, { type: 'new_follower', title: 'New Follower', message: `@${me.username} started following you.`, entity_type: 'user', entity_id: me.id });
      return 'accepted';
    }
  }
  return 'pending';
}

/** Unfollows, or takes back a request. Their following of me is left alone. */
export async function stopFollowing(me: string, other: string): Promise<void> {
  const { error } = await supabase.from('follow_requests').delete().eq('follower_user_id', me).eq('following_user_id', other);
  if (error) throw error;
}

export async function answerFollow(me: { id: string; username: string }, other: string, accept: boolean): Promise<void> {
  const { data, error } = await supabase
    .from('follow_requests')
    .update({ status: accept ? 'accepted' : 'rejected', updated_at: new Date().toISOString() })
    .eq('follower_user_id', other)
    .eq('following_user_id', me.id)
    .eq('status', 'pending')
    .select('id');
  if (error) throw error;
  // Nothing changed: they took the request back in the meantime.
  if (!accept || !data.length) return;
  await notify(me.id, other, { type: 'follow_accepted', title: 'Follow Accepted', message: `@${me.username} accepted your follow request.`, entity_type: 'user', entity_id: me.id });
}

/** The follow itself is already saved, so a notification that fails is only logged. */
async function notify(actor: string, recipient: string, row: { type: string; title: string; message: string; entity_type: string; entity_id: string }): Promise<boolean> {
  const { error } = await supabase.from('notifications').insert({ ...row, actor_id: actor, recipient_id: recipient });
  if (error) {
    console.warn('Follow notification not sent:', error.message);
    return false;
  }
  return true;
}
