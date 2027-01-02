// Live updates between two members on the website, against the LOCAL stack: what arrives without a refresh, what
// happens to changes made while the connection was lost, that nothing arrives twice, that connections are closed
// again, and that a private post never reaches a stranger's browser.
// Chat has its own suite (messaging.mjs); likes and comments are also covered by feed.mjs.
// Usage: node scripts/web-local.mjs build && node scripts/web-local.mjs start, then: node tests/e2e/realtime.mjs
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { checker, member, openAs, signedIn, sql, WEB } from './admin-people.mjs';

const { check, done } = checker();
const [writer, reader] = await Promise.all([member('qa_live_writer', 'Lena Brook'), member('qa_live_reader', 'Mateo Cruz')]);
const both = `('${writer.id}', '${reader.id}')`;
const cleanUp = () => sql(`delete from public.posts where user_id in ${both}; delete from public.updates where user_id in ${both}; delete from public.domain_messages where user_id in ${both}; delete from public.follow_requests where follower_user_id in ${both} or following_user_id in ${both}; delete from public.notifications where recipient_id in ${both}; delete from public.blocked_users where blocker_user_id in ${both}; update public.profiles set is_private = false, domains = '{design}', community_terms_accepted_at = now() where id in ${both};`);
cleanUp();
const mark = randomUUID().slice(0, 8);
const api = await signedIn(writer);
const ok = ({ data, error }) => (assert.ifError(error), data);
const post = async (text, domain = 'design') => ok(await api.from('posts').insert({ user_id: writer.id, content: `${text} ${mark}`, domain, post_type: 'text' }).select('id').single()).id;

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const errors = [];
/** A page whose live connection the test can cut and give back, and that keeps what came in and which topics are open. */
async function open(person, path = '/') {
  const context = await openAs(browser, await signedIn(person), { viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => /error|warning/.test(m.type()) && !/Failed to load resource|WebSocket connection|socket closed: 1011/.test(m.text()) && errors.push(m.text().slice(0, 250)));
  const live = { received: '', topics: new Map(), sockets: new Set(), cut: false };
  await page.routeWebSocket(/\/realtime\//, (ws) => {
    if (live.cut) return void ws.close({ code: 1011 });
    const server = ws.connectToServer();
    live.topics.clear();
    live.sockets.add(ws);
    ws.onMessage((m) => {
      const [, , topic, event] = JSON.parse(String(m).startsWith('[') ? String(m) : '[]');
      if (event === 'phx_join') live.topics.set(topic, (live.topics.get(topic) ?? 0) + 1);
      if (event === 'phx_leave') live.topics.delete(topic);
      server.send(m);
    });
    server.onMessage((m) => { live.received += String(m); ws.send(m); });
  });
  await page.goto(WEB + path);
  return {
    page, live,
    joined: async (name) => { for (let i = 0; i < 40; i++) { if (new RegExp(`${name}[^]*"status":"ok"`).test(live.received) && [...live.topics.keys()].some((t) => t.includes(name))) return page.waitForTimeout(700); await page.waitForTimeout(250); } throw new Error(`${name} was never joined`); },
    cut: () => { live.cut = true; for (const ws of live.sockets) void ws.close({ code: 1011 }); live.sockets.clear(); },
    reconnect: () => { live.cut = false; },
  };
}
const LATE = { timeout: 25_000 }; // the library waits up to 10 s between two attempts to connect

try {
  const r = await open(reader);
  const { page } = r;
  const card = (text) => page.locator('.feed-post-card').filter({ hasText: `${text} ${mark}` });
  const news = page.getByRole('button', { name: /new posts?$/ });
  await r.joined('posts');

  await check('a new post is announced at once, and is there once after the click', async () => {
    await post('Live');
    await news.waitFor();
    assert.equal((await news.textContent()).trim(), '1 new post');
    await news.click();
    await card('Live').waitFor();
    assert.equal(await card('Live').count(), 1);
  });
  await check('a deleted post leaves the feed', async () => {
    sql(`delete from public.posts where content = 'Live ${mark}'`);
    await card('Live').waitFor({ state: 'detached' });
  });
  await check('it still works after switching topics', async () => {
    const pick = (name) => page.locator('.feed-primary-column').getByRole('button', { name, exact: true }).first().click();
    await pick('Design');
    await page.waitForTimeout(300);
    await pick('All');
    await page.waitForTimeout(1500);
    await post('Switched');
    await news.waitFor();
    await news.click();
    await card('Switched').waitFor();
    assert.equal(await card('Switched').count(), 1);
  });
  await check('a like is counted without a refresh', async () => {
    const id = sql(`select id from public.posts where content = 'Switched ${mark}'`);
    ok(await api.from('post_likes').insert({ post_id: id, user_id: writer.id }));
    await page.waitForFunction((m) => [...document.querySelectorAll('.feed-post-card')].find((c) => c.textContent.includes(m))?.querySelector('.post-like, [aria-label^="Like"], [aria-label^="Unlike"]')?.parentElement.textContent.includes('1'), `Switched ${mark}`);
  });
  await check('an update appears in the row of updates', async () => {
    ok(await api.from('updates').insert({ user_id: writer.id, category_id: 'design', content: `Update ${mark}`, media_url: null, expires_at: new Date(Date.now() + 3600_000).toISOString() }));
    await page.getByRole('button', { name: /Lena Brook/ }).first().waitFor();
  });
  await check('a follow request raises the number on the bell', async () => {
    ok(await api.from('follow_requests').insert({ follower_user_id: writer.id, following_user_id: reader.id, status: 'pending' }));
    await page.getByRole('button', { name: /^Notifications.*\d/ }).first().waitFor();
  });
  await check('what was posted, deleted and updated while the connection was lost is there after it is back', async () => {
    r.cut();
    await page.waitForTimeout(500);
    await post('Missed');
    sql(`delete from public.posts where content = 'Switched ${mark}'; delete from public.updates where user_id = '${writer.id}'`);
    await page.waitForTimeout(1500);
    assert.equal(await news.count(), 0, 'the connection was really lost');
    r.reconnect();
    await news.waitFor(LATE);
    assert.equal((await news.textContent()).trim(), '1 new post');
    await news.click();
    await card('Missed').waitFor();
    assert.equal(await card('Missed').count(), 1);
    assert.equal(await card('Switched').count(), 0, 'the deleted post is gone');
    await page.getByRole('button', { name: /Lena Brook.*(update|story)/i }).first().waitFor({ state: 'detached' });
  });
  await check('going back and forth leaves no connections behind', async () => {
    const count = () => [...r.live.topics.values()].reduce((a, b) => a + b, 0);
    await page.waitForTimeout(1000);
    const before = [...r.live.topics.keys()].length;
    for (let i = 0; i < 3; i++) {
      await page.goto(`${WEB}/`); // a fresh start, then only clicks
      await r.page.locator('.feed-post-card').first().waitFor();
    }
    await page.waitForTimeout(1500);
    const home = r.live.topics.size;
    for (let i = 0; i < 4; i++) {
      await page.getByRole('button', { name: 'Messages' }).first().click();
      await page.waitForURL(/messages/);
      await page.getByRole('button', { name: 'Home' }).first().click();
      await page.locator('.feed-post-card').first().waitFor();
    }
    await page.waitForTimeout(1500);
    assert.equal(r.live.topics.size, home, `${[...r.live.topics.keys()].join(', ')}`);
    assert.ok(before >= 1 && count() >= home);
  });

  await check('a follow answer shows on the open profile', async () => {
    sql(`delete from public.follow_requests where following_user_id = '${reader.id}'; update public.profiles set is_private = true where id = '${writer.id}'; insert into public.follow_requests (follower_user_id, following_user_id, status) values ('${reader.id}', '${writer.id}', 'pending')`);
    const p = await open(reader, `/profile/${writer.id}`);
    await p.page.getByRole('button', { name: /Requested/ }).first().waitFor();
    await p.joined('follow_status');
    ok(await api.from('follow_requests').update({ status: 'accepted' }).eq('follower_user_id', reader.id).eq('following_user_id', writer.id));
    await p.page.getByRole('button', { name: /Following/ }).first().waitFor();
    await p.page.context().close();
  });
  await check('a private post never reaches the browser of someone who does not follow', async () => {
    sql(`delete from public.follow_requests where following_user_id = '${writer.id}'`);
    await r.page.goto(`${WEB}/`);
    await r.joined('posts');
    r.live.received = '';
    await post('Secret');
    await r.page.waitForTimeout(3000);
    assert.ok(!r.live.received.includes('Secret'), 'nothing of it came in');
    assert.equal(await news.count(), 0);
    sql(`update public.profiles set is_private = false where id = '${writer.id}'`);
    await post('Open'); // the connection did work all along
    await news.waitFor();
    assert.ok(r.live.received.includes(`Open ${mark}`));
  });

  await check('a hub message arrives once, also one that was sent while the connection was lost', async () => {
    const h = await open(reader, '/domains/design/chat/general');
    await h.joined('domain_chat');
    const say = async (text) => ok(await api.from('domain_messages').insert({ domain_id: 'design', channel_id: 'general', user_id: writer.id, content: `${text} ${mark}` }));
    const line = (text) => h.page.getByText(`${text} ${mark}`, { exact: true });
    await say('Hello');
    await line('Hello').waitFor();
    h.cut();
    await h.page.waitForTimeout(500);
    await say('While away');
    await h.page.waitForTimeout(1500);
    assert.equal(await line('While away').count(), 0, 'the connection was really lost');
    h.reconnect();
    await line('While away').waitFor(LATE);
    await say('Back');
    await line('Back').waitFor();
    for (const text of ['Hello', 'While away', 'Back']) assert.equal(await line(text).count(), 1, text);
    await h.page.context().close();
  });
  await check('no errors on the pages', () => assert.deepEqual(errors, []));
} finally {
  await browser.close();
  cleanUp();
}
process.exit(done() ? 1 : 0);
