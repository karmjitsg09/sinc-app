// Unit tests for the shared messaging model and cache updates.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../../packages/shared/src/messaging/model.ts';
import * as c from '../../packages/shared/src/messaging/cache.ts';

const at = (s) => `2026-12-27T10:00:${String(s).padStart(2, '0')}.000000+00:00`;
const msg = (id, sec, over = {}) => ({
  id, client_id: null, conversation_id: 'c1', sender_id: 'me', sender: null, kind: 'text', content: id, attachments: [], forwarded: false,
  created_at: at(sec), edited_at: null, deleted_at: null, reply_to: null, reactions: [], ...over,
});
const member = (id, over = {}) => ({ id, name: `${id} Person`, username: id, avatar_url: null, headline: null, role: 'member', last_read_at: null, last_delivered_at: null, online: false, last_seen_at: null, ...over });
const conv = (id, over = {}) => ({
  id, type: 'direct', name: null, created_by: null, my_role: 'member', updated_at: at(0), last_message: null, unread_count: 0, marked_unread: false,
  pinned_at: null, muted_until: null, archived_at: null, is_blocked: false, members: [member('me'), member('ada')], ...over,
});

test('delivery status reflects what every other member has reached', () => {
  const s = (a, b) => m.deliveryStatus(msg('x', 5), [member('me'), member('a', a), member('b', b)], 'me');
  assert.equal(s({}, {}), 'sent');
  assert.equal(s({ last_delivered_at: at(6) }, {}), 'sent');
  assert.equal(s({ last_delivered_at: at(6) }, { last_read_at: at(6) }), 'delivered');
  assert.equal(s({ last_read_at: at(5) }, { last_read_at: at(6) }), 'read');
  assert.equal(s({ last_read_at: at(4) }, { last_read_at: at(4) }), 'sent', 'a read before the message does not count');
  assert.equal(m.deliveryStatus(msg('x', 5, { sender_id: 'a' }), [member('a')], 'me'), undefined);
});

test('previews never show stored JSON', () => {
  const shared = JSON.stringify({ type: 'shared_post', post_id: 'p1', text: 'Shared a post with you' });
  assert.equal(m.conversationPreview(conv('c1', { last_message: msg('x', 1, { content: shared }) }), 'me'), 'You: Shared a post');
  assert.equal(m.parseSharedPost('{"type":"note"}'), null);
  assert.equal(m.parseSharedPost('{not json'), null);
  const photo = { path: 'p', name: 'a.png', mime: 'image/png', size: 1 };
  assert.equal(m.messageText(msg('x', 1, { content: '', attachments: [photo] })), 'Photo');
  assert.equal(m.messageText(msg('x', 1, { content: '', attachments: [photo, photo] })), '2 photos');
  assert.equal(m.messageText(msg('x', 1, { content: 'secret', deleted_at: at(2) })), 'Message deleted');
});

test('mute, unread totals and titles', () => {
  assert.equal(m.isMuted({ muted_until: 'infinity' }), true);
  assert.equal(m.isMuted({ muted_until: '2020-01-01T00:00:00Z' }), false);
  assert.equal(m.unreadConversationCount([conv('1', { unread_count: 3 }), conv('2', { marked_unread: true }), conv('3', { unread_count: 1, muted_until: 'infinity' }), conv('4', { unread_count: 1, archived_at: at(1) })]), 2);
  assert.equal(m.conversationTitle(conv('1'), 'me'), 'ada Person');
  assert.equal(m.conversationTitle(conv('1', { members: [member('me')] }), 'me'), 'Deleted account');
});

test('links, highlights and emoji', () => {
  assert.deepEqual(m.splitLinks('see https://a.co/x?y=1, ok'), [{ type: 'text', value: 'see ' }, { type: 'link', value: 'https://a.co/x?y=1' }, { type: 'text', value: ', ok' }]);
  assert.equal(m.splitLinks('javascript:alert(1)')[0].type, 'text');
  assert.deepEqual(m.splitMatches('Hello hello', 'HELLO').map((p) => p.type), ['match', 'text', 'match']);
  assert.deepEqual(m.splitMatches('a+b (c)', '(c)').map((p) => p.value), ['a+b ', '(c)']);
  assert.equal(m.isEmojiOnly('👍🏽'), true);
  assert.equal(m.isEmojiOnly('👩‍💻 🎉'), true);
  assert.equal(m.isEmojiOnly('ok 👍'), false);
  assert.equal(m.isEmojiOnly('123'), false);
});

test('attachments are checked before upload', () => {
  assert.deepEqual(m.checkAttachment({ name: 'a.PNG', size: 10, type: '' }), { mime: 'image/png' });
  assert.match(m.checkAttachment({ name: 'a.exe', size: 10, type: 'application/x-msdownload' }).error, /not a supported/);
  assert.match(m.checkAttachment({ name: 'a.svg', size: 10, type: 'image/svg+xml' }).error, /not a supported/);
  assert.match(m.checkAttachment({ name: 'a.mp4', size: 30 * 1024 * 1024, type: 'video/mp4' }).error, /30\.0 MB.*25\.0 MB/);
  assert.match(m.checkAttachment({ name: 'a.txt', size: 0 }).error, /empty/);
});

test('history: duplicates collapse, order holds, replies follow edits', () => {
  let h = { pages: [[msg('b', 2), msg('a', 1)]], pageParams: [null] };
  h = c.upsertMessage(h, msg('d', 4));
  h = c.upsertMessage(h, msg('c', 3));
  h = c.upsertMessage(h, msg('d', 4));
  assert.deepEqual(c.flattenHistory(h).map((x) => x.id), ['a', 'b', 'c', 'd']);
  h = c.upsertMessage(h, msg('srv', 5, { client_id: 'k1' }));
  h = c.upsertMessage(h, msg('srv', 5, { client_id: 'k1', content: 'again' }));
  assert.equal(c.flattenHistory(h).length, 5);
  h = c.upsertMessage(h, msg('r', 6, { reply_to: { id: 'a', sender_id: 'me', content: 'a', attachments: [], deleted_at: null, created_at: at(1) } }));
  h = c.patchMessage(h, msg('a', 1, { content: '', deleted_at: at(7) }));
  assert.equal(c.flattenHistory(h).at(-1).reply_to.deleted_at, at(7));
  h = c.setReaction(h, 'b', 'ada', '👍');
  h = c.setReaction(h, 'b', 'ada', '🎉');
  assert.deepEqual(c.flattenHistory(h)[1].reactions, [{ user_id: 'ada', emoji: '🎉' }]);
  assert.deepEqual(c.flattenHistory(c.setReaction(h, 'b', 'ada', null))[1].reactions, []);
  assert.equal(c.flattenHistory(c.upsertMessage({ pages: [[]], pageParams: [null] }, msg('x', 1))).length, 1);
});

test('conversation list: order, unread, open chat, mute and archive', () => {
  const list = [conv('c2', { updated_at: at(5) }), conv('c1', { updated_at: at(1), archived_at: at(1) }), conv('p', { pinned_at: at(1) })];
  const from = msg('n', 9, { sender_id: 'ada' });
  const next = c.applyIncoming(list, from, 'me', false);
  assert.deepEqual(next.map((x) => x.id), ['p', 'c1', 'c2']);
  assert.equal(next[1].unread_count, 1);
  assert.equal(next[1].archived_at, null);
  assert.equal(c.applyIncoming(next, from, 'me', false)[1].unread_count, 1, 'the same message twice counts once');
  assert.equal(c.applyIncoming(list, from, 'me', true)[1].unread_count, 0, 'an open chat stays read');
  assert.equal(c.applyIncoming(list, msg('s', 9), 'me', false)[1].unread_count, 0, 'own messages from another device');
  assert.equal(c.applyIncoming([conv('c1', { archived_at: at(1), muted_until: 'infinity' })], from, 'me', false)[0].archived_at, at(1));
  assert.equal(c.applyIncoming(list, msg('z', 9, { conversation_id: 'new' }), 'me', false), null);
});

test('dates', () => {
  const now = new Date(2026, 11, 27, 12, 0);
  const iso = (d, h = 9) => new Date(2026, 11, d, h).toISOString();
  assert.equal(m.listTime(iso(27), now), '09:00');
  assert.equal(m.listTime(iso(26), now), 'Yesterday');
  assert.equal(m.listTime(iso(23), now), 'Wed');
  assert.equal(m.listTime(iso(1), now), '1 Dec');
  assert.equal(m.lastSeenLabel({ online: false, last_seen_at: iso(27, 11) }, now.getTime()), 'Active 1 hour ago');
  assert.equal(m.lastSeenLabel({ online: true, last_seen_at: null }, now.getTime()), 'Active now');
  assert.equal(m.lastSeenLabel({ online: false, last_seen_at: null }, now.getTime()), '');
  assert.equal(m.lastSeenLabel({ online: false, last_seen_at: new Date(now.getTime() - 20_000).toISOString() }, now.getTime()), 'Active 1 minute ago');
  assert.equal(m.lastSeenLabel({ online: false, last_seen_at: new Date(now.getTime() - 5 * 60_000).toISOString() }, now.getTime()), 'Active 5 minutes ago');
  assert.equal(m.lastSeenLabel({ online: false, last_seen_at: new Date(now.getTime() - 3 * 3600_000).toISOString() }, now.getTime()), 'Active 3 hours ago');
  assert.equal(m.lastSeenLabel({ online: false, last_seen_at: new Date(now.getTime() - 26 * 3600_000).toISOString() }, now.getTime()), 'Active yesterday');
  assert.equal(m.lastSeenLabel({ online: false, last_seen_at: new Date(now.getTime() - 4 * 86_400_000).toISOString() }, now.getTime()), 'Active a few days ago');
  assert.equal(m.lastSeenLabel({ online: false, last_seen_at: new Date(now.getTime() - 9 * 86_400_000).toISOString() }, now.getTime()), '');
  assert.equal(m.formatExactActivityTime(null), undefined);
  assert.equal(m.formatExactActivityTime('not-a-date'), undefined);
  assert.match(m.formatExactActivityTime(iso(27, 11)), /^Last active /);
});

test('shared content is recognised, and nothing else is', () => {
  const site = 'https://sinc.example';
  const id = '0f0e0d0c-1111-4222-8333-444455556666';
  const until = '2027-01-02T03:04:05.000Z';
  for (const ref of [{ kind: 'post', id }, { kind: 'profile', id }, { kind: 'story', id, until }]) assert.deepEqual(m.parseShared(m.sharedMessage(ref, site), site), ref);
  // Sent from another address of the same website, for example a preview.
  assert.deepEqual(m.parseShared(m.sharedMessage({ kind: 'profile', id }, 'http://localhost:3100'), site), { kind: 'profile', id });
  assert.deepEqual(m.parseShared(` ${site}/post/${id} `, site), { kind: 'post', id });
  assert.equal(m.parseShared(`https://other.example/post/${id}`, site), null);
  assert.equal(m.parseShared(`look ${site}/post/${id}`, site), null);
  assert.equal(m.parseShared(`${site}/post/not-an-id`, site), null);
  assert.equal(m.parseShared(`Shared a story\n${site}/profile/${id}`, site), null);
  assert.deepEqual(m.parseAppLink(`${site}/story/${id}?until=9999-99-99T99`, site), { kind: 'story', id });
  assert.deepEqual(m.parseAppLink(`${site}/update/${id}`, site), { kind: 'story', id });
  assert.equal(m.sharedUrl({ kind: 'story', id }, site), `${site}/update/${id}`);
  const story = msg('x', 1, { content: m.sharedMessage({ kind: 'story', id, until }, site) });
  assert.equal(m.messageText(story), 'Shared an update');
  assert.equal(m.isEditable(story, 'me'), false);
  assert.equal(m.isEditable(msg('x', 1, { content: 'Shared a story with my sister' }), 'me'), true);
});
