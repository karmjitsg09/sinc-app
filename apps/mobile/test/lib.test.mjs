// Runs with plain Node (>= 22.18) via built-in TypeScript type stripping.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createChunkedStorage, safeKey } from '../src/lib/chunkedStorage.ts';
import { friendlyError, isEmailJustSent } from '../src/lib/errors.ts';

function memoryStore() {
  const map = new Map();
  return {
    map,
    async getItemAsync(k) { return map.has(k) ? map.get(k) : null; },
    async setItemAsync(k, v) {
      assert.match(k, /^[A-Za-z0-9._-]+$/, `invalid SecureStore key: ${k}`);
      assert.ok(v.length <= 1800, 'chunk exceeds limit');
      map.set(k, v);
    },
    async deleteItemAsync(k) { map.delete(k); },
  };
}

test('round-trips a session larger than one chunk', async () => {
  const store = memoryStore();
  const s = createChunkedStorage(store);
  const session = JSON.stringify({ access_token: 'a'.repeat(3000), refresh_token: 'r'.repeat(500), user: { id: 'u' } });
  await s.setItem('sb-abc-auth-token', session);
  assert.equal(await s.getItem('sb-abc-auth-token'), session);
  assert.equal(store.map.get('sb-abc-auth-token.chunks'), String(Math.ceil(session.length / 1800)));
});

test('overwriting with a shorter value removes stale chunks', async () => {
  const store = memoryStore();
  const s = createChunkedStorage(store);
  await s.setItem('k', 'x'.repeat(5000));
  await s.setItem('k', 'short');
  assert.equal(await s.getItem('k'), 'short');
  assert.deepEqual([...store.map.keys()].sort(), ['k.b0', 'k.chunks']);
});

test('a missing chunk is treated as signed out and cleaned up', async () => {
  const store = memoryStore();
  const s = createChunkedStorage(store);
  await s.setItem('k', 'y'.repeat(4000));
  store.map.delete('k.1');
  assert.equal(await s.getItem('k'), null);
  assert.equal(store.map.size, 0);
});

test('removeItem deletes every chunk; unknown keys return null', async () => {
  const store = memoryStore();
  const s = createChunkedStorage(store);
  await s.setItem('k', 'z'.repeat(2000));
  await s.removeItem('k');
  assert.equal(store.map.size, 0);
  assert.equal(await s.getItem('nope'), null);
});

test('the app being killed while saving keeps the old login or the new one', async () => {
  const before = 'o'.repeat(4000);
  const after = 'n'.repeat(6000);
  for (let steps = 0; ; steps++) {
    const store = memoryStore();
    const first = createChunkedStorage(store);
    await first.setItem('k', 'x'.repeat(9000));
    await first.setItem('k', before);
    let left = steps;
    const step = (fn) => (...args) => (left-- > 0 ? fn(...args) : Promise.reject(new Error('killed')));
    const dying = createChunkedStorage({
      getItemAsync: store.getItemAsync,
      setItemAsync: step(store.setItemAsync),
      deleteItemAsync: step(store.deleteItemAsync),
    });
    const finished = await dying.setItem('k', after).then(() => true, () => false);
    const next = createChunkedStorage(store);
    const read = await next.getItem('k');
    assert.ok(read === before || read === after, `login lost after ${steps} steps`);
    // Signing out leaves nothing behind, also not from the save that was cut off.
    await next.removeItem('k');
    assert.equal(store.map.size, 0);
    if (finished) break;
  }
});

test('a login saved by version 1.0.0 is still read', async () => {
  const store = memoryStore();
  store.map.set('k.0', 'a'.repeat(1800)).set('k.1', 'b').set('k.chunks', '2');
  const s = createChunkedStorage(store);
  assert.equal(await s.getItem('k'), 'a'.repeat(1800) + 'b');
  await s.setItem('k', 'new');
  assert.equal(await s.getItem('k'), 'new');
  assert.equal(store.map.size, 2);
});

test('reading while saving never sees half a login', async () => {
  const s = createChunkedStorage(memoryStore());
  await s.setItem('k', 'o'.repeat(4000));
  const [read] = await Promise.all([s.getItem('k'), s.setItem('k', 'n'.repeat(4000)), s.setItem('k', 'm'.repeat(2000))]);
  assert.equal(read, 'o'.repeat(4000));
  assert.equal(await s.getItem('k'), 'm'.repeat(2000));
});

test('keys are sanitised for SecureStore', () => {
  assert.equal(safeKey('sb-x:auth/token'), 'sb-x_auth_token');
});

test('an email sent a moment ago is told apart from a service that sends no more emails', () => {
  const justSent = { code: 'over_email_send_rate_limit', message: 'For security purposes, you can only request this after 42 seconds.' };
  const limit = { code: 'over_email_send_rate_limit', message: 'email rate limit exceeded' };
  assert.equal(isEmailJustSent(justSent), true);
  assert.match(friendlyError(justSent), /just sent you/);
  assert.equal(isEmailJustSent(limit), false);
  assert.match(friendlyError(limit), /could not send/);
  assert.equal(isEmailJustSent({ code: 'over_request_rate_limit', message: 'Request rate limit reached' }), false);
  assert.match(friendlyError({ code: 'unexpected_failure', message: 'Error sending recovery email' }), /could not send/);
});

test('friendlyError maps common Supabase errors to plain language', () => {
  assert.match(friendlyError({ message: 'Invalid login credentials' }), /do not match/);
  assert.match(friendlyError({ message: 'TypeError: Network request failed' }), /offline/);
  assert.match(friendlyError({ message: 'new row violates row-level security policy' }), /permission/);
  assert.equal(friendlyError(null), 'Something went wrong. Please try again.');
  assert.equal(friendlyError({ message: 'x'.repeat(200) }, 'fallback'), 'fallback');
});
