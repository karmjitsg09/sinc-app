import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { resolveFollowStatus } from '../../../src/lib/followStatus.ts';

// Exercise the mobile service without booting Expo or opening a network connection.
const source = readFileSync(new URL('../src/features/follow.ts', import.meta.url), 'utf8')
  .replace("import { supabase } from '@/lib/supabase';", 'export let supabase = {};');
const mobile = await import('data:text/javascript,' + encodeURIComponent(stripTypeScriptTypes(source)));

for (const status of ['accepted', 'pending']) {
  test('mobile and web agree on a ' + status + ' follow and its notification', async () => {
    const notifications = [];
    const rows = [
      { follower_user_id: 'them', following_user_id: 'me', status: 'accepted' },
      { follower_user_id: 'me', following_user_id: 'them', status },
    ];
    const query = {
      update: () => query, eq: () => query, select: () => query, insert: () => query,
      maybeSingle: () => ({ data: null }),
      single: () => ({ data: { id: 'request', status } }),
      or: () => ({ data: rows }),
    };
    mobile.supabase.from = (table) => table === 'notifications'
      ? { insert: (n) => { notifications.push(n.type); return {}; } }
      : query;
    const result = await mobile.requestFollow({ id: 'me', username: 'name' }, 'them');
    assert.equal(result, status);
    assert.deepEqual(notifications, [status === 'accepted' ? 'new_follower' : 'follow_request']);
    const web = resolveFollowStatus(rows, 'me');
    const state = await mobile.fetchFollowState('me', 'them');
    assert.equal(state.mine, web.status === 'pending_sent' ? 'pending' : web.status);
    assert.equal(state.theirs === 'accepted', web.followsMe);
    query.single = () => ({ error: { code: '23505' } });
    assert.equal(await mobile.requestFollow({ id: 'me', username: 'name' }, 'them'), status);
    assert.equal(notifications.length, 1);
  });
}
