import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveFollowStatus } from '../../src/lib/followStatus.ts';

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
