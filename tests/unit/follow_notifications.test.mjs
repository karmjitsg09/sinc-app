import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';

// Run the notification reader with an in-memory Supabase query adapter.
const source = readFileSync(new URL('../../src/notifications/services/notificationService.ts', import.meta.url), 'utf8')
  .replace(/^import .*$/gm, '')
  .replace('export interface NotificationItem', 'export const supabase = {}; const isSupabaseConfigured = true; export interface NotificationItem');
const { supabase, getNotifications } = await import('data:text/javascript,' + encodeURIComponent(stripTypeScriptTypes(source)));

test('a stored request outside the latest 200 relationships stays actionable only while pending', async () => {
  const pending = '00000000-0000-0000-0000-000000000001';
  const cancelled = '00000000-0000-0000-0000-000000000002';
  const notifications = [pending, cancelled].map((id) => ({
    id, type: 'follow_request', entity_id: id, actor_id: 'sender', created_at: '2027-01-01',
  }));
  const recent = Array.from({ length: 200 }, (_, i) => ({
    id: String(i), follower_user_id: String(i), status: 'accepted',
  }));
  for (const status of ['pending', 'accepted', 'rejected']) {
    supabase.from = (table) => {
      const query = {
        select: () => query,
        order: () => query,
        eq(key, value) {
          assert.equal(key, table === 'notifications' ? 'recipient_id' : 'following_user_id');
          assert.equal(value, 'owner');
          return query;
        },
        limit: (n) => ({ data: (table === 'notifications' ? notifications : recent).slice(0, n) }),
        in(key, ids) {
          if (table === 'profiles') return { data: [] };
          assert.equal(key, 'id');
          assert.deepEqual(ids, [pending, cancelled]);
          return { data: [{ id: pending, follower_user_id: 'sender', status }] };
        },
      };
      return query;
    };
    const result = await getNotifications('owner');
    assert.deepEqual(result.map((n) => [n.entity_id, n.followRequestStatus]), [[pending, status]]);
  }
});
