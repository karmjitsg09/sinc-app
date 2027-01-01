// Counts the database requests each screen makes, so a query inside a loop shows up as a failing number.
// The limits do not depend on how many posts or people are on the screen.
// Usage: node scripts/web-local.mjs build && node scripts/web-local.mjs start   (in one terminal)
//        node tests/performance/request_counts.mjs [--report]   (--report prints the counts without failing)
import { chromium } from 'playwright';
import { adminClient, ensureUser, getLocalStack, signedInClient } from '../../scripts/local-supabase.mjs';

const BASE = process.env.BASE_URL ?? 'http://localhost:3100';
const REPORT = process.argv.includes('--report');
const ITEMS = 12;
const IDLE_MS = 13_000;
// chat: one of these asks for the verified badges of all authors of shared posts together.
const LIMITS = { home: 20, idle: 2, search: 4, profile: 18, saved: 16, chat: 17 };

const stack = getLocalStack();
const admin = adminClient(stack);
const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};

const email = 'qa-perf-viewer@sinc.test';
const me = await ensureUser(admin, email, 'Quinn Viewer');
const others = [];
for (let i = 1; i <= ITEMS; i++) others.push(await ensureUser(admin, `qa-perf-${i}@sinc.test`, `Perfcount Person ${i}`));
const ids = [me.id, ...others.map((o) => o.id)];
must(await admin.from('profiles').update({ onboarding_completed: true, is_private: false }).in('id', ids));
must(await (await signedInClient(stack, email, me.password)).rpc('confirm_signup_terms'));

// Start from the same content on every run.
must(await admin.from('posts').delete().in('user_id', ids));
must(await admin.from('follow_requests').delete().eq('following_user_id', me.id));
must(await admin.from('notifications').delete().eq('recipient_id', me.id));
const mine = must(await admin.from('posts').insert(others.map((_, i) => ({ user_id: me.id, content: `My post ${i}`, domain: 'tech', post_type: 'text' }))).select('id'));
const theirs = must(await admin.from('posts').insert(others.map((o, i) => ({ user_id: o.id, content: `Their post ${i}`, domain: 'tech', post_type: 'text' }))).select('id'));
must(await admin.from('post_saves').insert(theirs.map((p) => ({ post_id: p.id, user_id: me.id }))));
must(await admin.from('post_likes').insert([...mine, ...theirs].map((p) => ({ post_id: p.id, user_id: others[0].id }))));
must(await admin.from('follow_requests').insert(others.slice(0, 6).map((o) => ({ follower_user_id: o.id, following_user_id: me.id, status: 'pending' }))));
const old = must(await admin.from('conversation_members').select('conversation_id').eq('user_id', me.id));
if (old.length) must(await admin.from('conversations').delete().in('id', old.map((r) => r.conversation_id)));
const friend = await signedInClient(stack, 'qa-perf-1@sinc.test', others[0].password);
must(await friend.rpc('confirm_signup_terms'));
const chatId = must(await friend.rpc('get_or_create_direct_conversation', { p_other_user_id: me.id }));
for (const p of theirs.slice(0, 8)) {
  must(await friend.from('messages').insert({ conversation_id: chatId, sender_id: others[0].id, content: JSON.stringify({ type: 'shared_post', post_id: p.id, text: 'Shared a post with you' }) }));
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.route(/supabase\.co/, (r) => r.abort()); // never a hosted project
const page = await context.newPage();
page.setDefaultTimeout(20_000);
let seen = [];
let last = Date.now();
page.on('request', (r) => {
  const u = new URL(r.url());
  if (r.method() === 'OPTIONS' || !/^\/(rest|functions)\/v1\//.test(u.pathname)) return;
  last = Date.now();
  seen.push(`${r.method()} ${u.pathname.replace(/^\/(rest|functions)\/v1\//, '')}`);
});
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

/** Waits until no request has started for 1.5 s. */
async function settled() {
  last = Date.now();
  for (const end = Date.now() + 12_000; Date.now() - last < 1500 && Date.now() < end;) await page.waitForTimeout(100);
}

/** Counts the requests an action leads to, until it is quiet (or, for `idle`, for a fixed time). */
async function measure(name, action, wait) {
  seen = [];
  await action();
  if (wait) await page.waitForTimeout(wait);
  else await settled();
  const byPath = {};
  for (const s of seen) byPath[s] = (byPath[s] ?? 0) + 1;
  const ok = seen.length <= LIMITS[name];
  if (!ok) failed++;
  console.log(`${REPORT ? '    ' : ok ? 'PASS' : 'FAIL'} ${name}: ${seen.length} requests (limit ${LIMITS[name]})`);
  if (REPORT || !ok) for (const [k, n] of Object.entries(byPath).sort((a, b) => b[1] - a[1])) console.log(`        ${String(n).padStart(4)}  ${k}`);
}

let failed = 0;
await page.goto(`${BASE}/login`);
await page.locator('#email').fill(email);
await page.locator('#password').fill(me.password);
await page.getByRole('button', { name: 'Sign In', exact: true }).click();
await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30_000 });

await settled(); // the page that opens after signing in
await measure('home', async () => { await page.goto(`${BASE}/`); await page.getByText('Their post 1', { exact: true }).first().waitFor(); });
await measure('idle', async () => {}, IDLE_MS);
await page.goto(`${BASE}/search`);
await page.getByRole('tab', { name: 'People' }).click();
await settled();
await measure('search', async () => { await page.getByPlaceholder(/Search people by name/).fill('Perfcount'); await page.locator('.profile-result-item').nth(ITEMS - 1).waitFor(); });
await measure('profile', async () => { await page.goto(`${BASE}/profile`); await page.getByText('My post 1', { exact: true }).first().waitFor(); });
await measure('saved', async () => { await page.goto(`${BASE}/saved`); await page.getByText('Their post 1', { exact: true }).first().waitFor(); });
await measure('chat', async () => { await page.goto(`${BASE}/messages/${chatId}`); await page.locator('.share-card-details').nth(7).waitFor(); });
for (const e of errors) console.log('page error:', e);
await browser.close();
process.exit(!REPORT && (failed || errors.length) ? 1 : 0);
