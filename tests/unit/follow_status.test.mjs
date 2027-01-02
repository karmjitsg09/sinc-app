import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canAnswerFollow, classifyFollowRealtimeEvent, createStatsRefreshTracker, resolveFollowStatus } from '../../src/lib/followStatus.ts';

const row = (from, to, status) => ({ id: `${from}-${to}`, follower_user_id: from, following_user_id: to, status });

test('a request reads as sent for the sender and received for the other member', () => {
  assert.equal(resolveFollowStatus([row('me', 'them', 'pending')], 'me').status, 'pending_sent');
  assert.equal(resolveFollowStatus([row('me', 'them', 'pending')], 'them').status, 'pending_received');
});

test('no row, or a declined one, can be requested again', () => {
  assert.equal(resolveFollowStatus([], 'me').status, 'none');
  assert.equal(resolveFollowStatus(null, 'me').status, 'none');
  assert.equal(resolveFollowStatus([row('me', 'them', 'rejected')], 'me').status, 'none');
});

test('relationships are independent in each direction (no automatic mutual follow)', () => {
  const bothPending = [row('them', 'me', 'pending'), row('me', 'them', 'pending')];
  for (const rows of [bothPending, [...bothPending].reverse()]) {
    const res = resolveFollowStatus(rows, 'me');
    assert.equal(res.status, 'pending_sent');
    assert.equal(res.request.id, 'me-them');
    assert.equal(res.incomingRequest.id, 'them-me');
    assert.equal(res.followsMe, false);
  }

  // Them following me does NOT mark me as following them.
  const onlyIncomingAccepted = [row('them', 'me', 'accepted')];
  const incomingRes = resolveFollowStatus(onlyIncomingAccepted, 'me');
  assert.equal(incomingRes.status, 'none');
  assert.equal(incomingRes.followsMe, true);
  assert.equal(incomingRes.incomingRequest, null);

  // My pending request stays pending_sent even when they already follow me.
  const pendingOutAcceptedIn = [row('me', 'them', 'pending'), row('them', 'me', 'accepted')];
  for (const rows of [pendingOutAcceptedIn, [...pendingOutAcceptedIn].reverse()]) {
    const res = resolveFollowStatus(rows, 'me');
    assert.equal(res.status, 'pending_sent');
    assert.equal(res.request.id, 'me-them');
    assert.equal(res.followsMe, true);
  }

  // When I follow them and they have a pending request to me, both stay represented separately.
  const acceptedOutPendingIn = [row('me', 'them', 'accepted'), row('them', 'me', 'pending')];
  for (const rows of [acceptedOutPendingIn, [...acceptedOutPendingIn].reverse()]) {
    const res = resolveFollowStatus(rows, 'me');
    assert.equal(res.status, 'accepted');
    assert.equal(res.request.id, 'me-them');
    assert.equal(res.incomingRequest.id, 'them-me');
    assert.equal(res.followsMe, false);
  }
});

test('the profile button reads the statuses the follow service returns', () => {
  const header = readFileSync(new URL('../../src/components/profile/ProfileHeader.tsx', import.meta.url), 'utf8');
  assert.match(header, /isPending = followStatus === 'pending_sent'/);
  assert.match(header, /hasIncomingRequest = followStatus === 'pending_received'/);
});

test('stats refresh discards an older follow read that resolves after an unfollow read', async () => {
  const tracker = createStatsRefreshTracker();
  let followersCount = 0;

  let resolveFollow;
  let resolveUnfollow;
  const followRead = new Promise((resolve) => {
    resolveFollow = resolve;
  });
  const unfollowRead = new Promise((resolve) => {
    resolveUnfollow = resolve;
  });

  const apply = (token, promise) =>
    promise.then((count) => {
      if (tracker.isCurrent(token)) followersCount = count;
    });

  const followTask = apply(tracker.begin('profile-b'), followRead);
  const unfollowTask = apply(tracker.begin('profile-b'), unfollowRead);

  // Unfollow finishes first, then the slower older follow read finishes afterwards.
  resolveUnfollow(0);
  await unfollowTask;
  assert.equal(followersCount, 0);

  resolveFollow(1);
  await followTask;
  assert.equal(followersCount, 0, 'older follow count must not overwrite newer unfollow count');

  // Switching profiles also invalidates any still-pending read for the previous profile.
  const staleProfileToken = tracker.begin('profile-b');
  tracker.setProfile('profile-c');
  assert.equal(tracker.isCurrent(staleProfileToken), false);
});

test('follow realtime classification handles DELETE payloads with empty new or primary-key-only old', () => {
  assert.deepEqual(
    classifyFollowRealtimeEvent(
      { eventType: 'DELETE', new: {}, old: { follower_user_id: 'alice', following_user_id: 'bob' } },
      'bob',
      'alice'
    ),
    { touchesProfile: true, touchesPair: true }
  );

  assert.deepEqual(
    classifyFollowRealtimeEvent(
      { eventType: 'DELETE', new: {}, old: { follower_user_id: 'alice', following_user_id: 'carol' } },
      'bob',
      'alice'
    ),
    { touchesProfile: false, touchesPair: false }
  );

  // Default REPLICA IDENTITY only sends the primary key in `old`.
  assert.deepEqual(
    classifyFollowRealtimeEvent({ eventType: 'DELETE', new: {}, old: { id: 'req-1' } }, 'bob', 'alice'),
    { touchesProfile: true, touchesPair: true }
  );

  assert.deepEqual(
    classifyFollowRealtimeEvent({ eventType: 'DELETE', new: {}, old: { id: 'req-1' } }, 'bob', 'bob'),
    { touchesProfile: true, touchesPair: false }
  );

  assert.deepEqual(
    classifyFollowRealtimeEvent(
      { eventType: 'INSERT', new: { follower_user_id: 'alice', following_user_id: 'bob' }, old: {} },
      'bob',
      'carol'
    ),
    { touchesProfile: true, touchesPair: false }
  );
});

test('only a live pending request offers Accept and Decline', () => {
  assert.equal(canAnswerFollow('follow_request', 'pending', 'pending'), true);
  assert.equal(canAnswerFollow('new_follower', 'pending', 'pending'), false);
  for (const value of [null, undefined, 'accepted', 'rejected']) {
    assert.equal(canAnswerFollow('follow_request', value, 'pending'), false);
    assert.equal(canAnswerFollow('follow_request', 'pending', value), false);
  }
});
