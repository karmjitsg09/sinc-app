// A real push message: Chrome registers with its push service, the function sends, the service worker shows it.
// Needs the internet, an installed Chrome, and one pair of push keys in two places:
//   NEXT_PUBLIC_VAPID_PUBLIC_KEY=<public> node scripts/web-local.mjs build, then start
//   npx supabase functions serve --env-file <file with VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT>
// Usage: CHROMIUM=<path to chrome> node tests/e2e/push-delivery.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { adminClient, getLocalStack, signedInClient } from '../../scripts/local-supabase.mjs';
import { must, preparePeople } from './chat-people.mjs';

const WEB = process.env.BASE_URL ?? 'http://localhost:3100';
const stack = getLocalStack();
const admin = adminClient(stack);
const { asha, ben, cleo } = await preparePeople(stack, admin);
must(await admin.from('push_subscriptions').delete().in('user_id', [asha.id, ben.id, cleo.id]));
const rows = async (who) => must(await admin.from('push_subscriptions').select('id, endpoint, is_active').eq('user_id', who.id));

let failed = 0;
async function check(name, work) {
  try {
    await work();
    console.log(`PASS ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}\n     ${String(e.message ?? e).split('\n').slice(0, 5).join('\n     ')}`);
  }
}
const until = async (read, ok, seconds = 20) => {
  for (let i = 0; i < seconds * 2; i++) {
    const v = await read();
    if (ok(v)) return v;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('nothing arrived in time');
};

// Push needs a stored profile; a private window cannot register.
const profile = mkdtempSync(join(tmpdir(), 'sinc-push-'));
const context = await chromium.launchPersistentContext(profile, { executablePath: process.env.CHROMIUM, headless: !process.env.SHOW, permissions: ['notifications'], viewport: { width: 1280, height: 800 } });
await context.grantPermissions(['notifications'], { origin: WEB });
const page = await context.newPage();
page.setDefaultTimeout(20_000);
const shown = () => page.evaluate(async () => (await (await navigator.serviceWorker.getRegistration('/')).getNotifications()).map((n) => ({ title: n.title, body: n.body, url: n.data?.url })));
const signIn = async (who) => {
  await page.goto(`${WEB}/login`);
  await page.locator('#email').fill(who.email);
  await page.locator('#password').fill(who.password);
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30_000 });
};
const turnOn = async () => {
  await page.goto(`${WEB}/settings?section=notifications`);
  await page.locator('#web-push-master-toggle').click();
};

const benClient = await signedInClient(stack, ben.email, ben.password);
const chat = must(await benClient.rpc('get_or_create_direct_conversation', { p_other_user_id: asha.id }));
const send = async (text) => must(await benClient.from('messages').insert({ conversation_id: chat, sender_id: ben.id, content: text }).select('id').single()).id;
const push = async (client, id, recipientId = asha.id) => client.functions.invoke('send-web-push', { body: { type: 'message', recipientId, entityId: chat, eventId: id } });

await check('the browser registers with the push service', async () => {
  await signIn(asha);
  await turnOn();
  const [row] = await until(() => rows(asha), (r) => r.length === 1);
  assert.match(row.endpoint, /^https:\/\/(fcm\.googleapis\.com|[\w.-]*\.push\.apple\.com|updates\.push\.services\.mozilla\.com)\//);
});
let first;
await check('a message arrives, with the sender and the text from the database', async () => {
  first = await send('Real delivery works');
  const { data, error } = await push(benClient, first);
  assert.equal(error, null);
  assert.equal(data.delivered, 1);
  const from = Date.now();
  const [n] = await until(shown, (x) => x.length > 0, 60); // a new profile first has to connect to the push service
  console.log(`     arrived after ${((Date.now() - from) / 1000).toFixed(1)} s`);
  assert.match(n.title, /Ben Osei/);
  assert.equal(n.body, 'Real delivery works');
  assert.match(n.url, new RegExp(chat));
});
await check('the same message is not sent twice', async () => {
  assert.equal((await push(benClient, first)).data?.delivered, 0);
});
await check('an outsider cannot send one, and a blocked member reaches nobody', async () => {
  const outsider = await push(await signedInClient(stack, cleo.email, cleo.password), first);
  assert.ok(outsider.error || outsider.data.delivered === 0);
  const id = await send('Sent just before the block');
  must(await admin.from('blocked_users').insert({ blocker_user_id: asha.id, blocked_user_id: ben.id }));
  const blocked = await push(benClient, id);
  assert.ok(blocked.error || blocked.data.delivered === 0);
  must(await admin.from('blocked_users').delete().eq('blocker_user_id', asha.id));
});
await check('a browser registered with another key is registered again', async () => {
  await page.locator('#web-push-master-toggle').click(); // off
  await page.waitForFunction(() => document.querySelector('#web-push-master-toggle')?.getAttribute('aria-checked') === 'false');
  await page.evaluate(async () => { // what an older version of the website left behind
    const r = await navigator.serviceWorker.getRegistration('/');
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
    await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: await crypto.subtle.exportKey('raw', pair.publicKey) });
  });
  await page.locator('#web-push-master-toggle').click(); // on
  await until(() => rows(asha), (r) => r.length === 1);
  assert.equal((await push(benClient, await send('After the new key'))).data?.delivered, 1);
  await until(shown, (x) => x.some((n) => n.body === 'After the new key'));
});
await check('an address the push service no longer knows is switched off', async () => {
  const [row] = await rows(asha);
  await page.evaluate(async () => (await (await navigator.serviceWorker.getRegistration('/')).pushManager.getSubscription()).unsubscribe());
  await until(async () => ((await push(benClient, await send('Nobody there'))).data?.delivered, (await rows(asha)).find((r) => r.id === row.id)), (r) => r && !r.is_active, 15);
});

await context.close();
rmSync(profile, { recursive: true, force: true });
must(await admin.from('push_subscriptions').delete().in('user_id', [asha.id, ben.id, cleo.id]));
process.exit(failed ? 1 : 0);
