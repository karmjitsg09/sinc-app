// Hub channels: who may write, on the website and in the app (in a browser at phone size), against the LOCAL Supabase stack.
// Usage: node scripts/web-local.mjs dev, node scripts/mobile-web-local.mjs, then: node tests/e2e/hub-channels.mjs
// SHOTS=<folder> saves screenshots, CHROMIUM=<path> uses an installed browser.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { adminClient, getLocalStack, signedInClient } from '../../scripts/local-supabase.mjs';
import { must, preparePeople } from './chat-people.mjs';

const WEB = process.env.BASE_URL ?? 'http://localhost:3100';
const APP = process.env.APP_URL ?? 'http://localhost:8090';
const stack = getLocalStack();
const admin = adminClient(stack);
const { asha, ben, cleo } = await preparePeople(stack, admin);
const ids = [asha.id, ben.id, cleo.id];
const clean = async () => must(await admin.from('domain_messages').delete().in('user_id', ids));
await clean();
must(await admin.from('profiles').update({ domains: [] }).in('id', [asha.id, cleo.id]));
must(await admin.from('profiles').update({ domains: ['design'] }).eq('id', ben.id));

let failed = 0;
const problems = [];
async function check(name, work) {
  try {
    await work();
    console.log(`PASS ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}\n     ${String(e.message ?? e).split('\n').slice(0, 5).join('\n     ')}`);
  }
}
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
async function open(who, options) {
  const context = await browser.newContext(options);
  await context.addInitScript(() => localStorage.setItem('sinc.welcomeFilmSeen', '1')); // the opening film would cover the first screen
  await context.route(/supabase\.co/, (r) => (problems.push(`${who}: not using the local stack`), r.abort()));
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  page.on('pageerror', (e) => problems.push(`${who}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && problems.push(`${who}: ${m.text().slice(0, 200)}`));
  return page;
}
const shot = (page, name) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/hub-${name}.png` }) : undefined);
const say = async (who, domain_id, user_id = who.id) =>
  (await (await signedInClient(stack, who.email, who.password)).from('domain_messages').insert({ domain_id, channel_id: 'general', user_id, content: `from ${who.name}` })).error?.code ?? 'ok';

await check('straight to the API: only members of the hub, only as themselves', async () => {
  assert.equal(await say(cleo, 'tech'), '42501');
  assert.equal(await say(ben, 'tech'), '42501');
  assert.equal(await say(ben, 'design', asha.id), '42501');
  assert.equal(await say(ben, 'design'), 'ok');
});

const app = await open('app', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
await check('app: a channel can be read, and written in after joining', async () => {
  await app.goto(APP, { timeout: 180_000 });
  await app.getByRole('button', { name: 'Log in', exact: true }).click();
  await app.getByLabel('Email').fill(asha.email);
  await app.getByLabel('Password', { exact: true }).fill(asha.password);
  await app.getByRole('button', { name: 'Log in', exact: true }).last().click();
  await app.getByRole('tab', { name: /^Domains/ }).click({ timeout: 30_000 });
  await app.getByRole('button', { name: /^Design\./ }).click();
  await app.getByText('General', { exact: true }).last().click();
  await app.getByText(`from ${ben.name}`).waitFor();
  await app.getByText('Join Design to write in it.').waitFor();
  assert.equal(await app.getByRole('textbox', { name: /^Message / }).count(), 0);
  await shot(app, 'app-outside');
  await app.getByRole('button', { name: 'Join Design' }).click();
  const box = app.getByRole('textbox', { name: /^Message / });
  await box.fill('Hello from the app');
  await app.getByRole('button', { name: 'Send', exact: true }).click();
  await app.getByText('Hello from the app').waitFor();
  await shot(app, 'app-member');
  assert.deepEqual(must(await admin.from('profiles').select('domains').eq('id', asha.id).single()).domains, ['design']);
});

const web = await open('website', { viewport: { width: 1280, height: 800 } });
await check('website: members read and write, others are asked to join', async () => {
  await web.goto(`${WEB}/login`);
  await web.locator('#email').fill(ben.email);
  await web.locator('#password').fill(ben.password);
  await web.getByRole('button', { name: 'Sign In', exact: true }).click();
  await web.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30_000 });
  await web.goto(`${WEB}/domains/tech/chat/general`);
  await web.getByText('Domain Membership Required').waitFor();
  await web.goto(`${WEB}/domains/design/chat/general`);
  await web.getByText('Hello from the app').waitFor();
  const box = web.locator('textarea, input[placeholder*="essage"]').last();
  await box.fill('Hello from the website');
  await box.press('Enter');
  await web.getByText('Hello from the website').waitFor();
  await app.getByText('Hello from the website').waitFor();
});
await check('website: a member who left elsewhere is told to join, and nothing is saved', async () => {
  assert.deepEqual(problems, []); // the refusal below is reported by the browser itself
  must(await admin.from('profiles').update({ domains: [] }).eq('id', ben.id));
  const box = web.locator('textarea, input[placeholder*="essage"]').last();
  await box.fill('Too late');
  await box.press('Enter');
  await web.getByText('Join Design to write here.').waitFor();
  assert.equal(must(await admin.from('domain_messages').select('id').eq('content', 'Too late')).length, 0);
  await shot(web, 'web-left');
});

await browser.close();
await clean();
process.exit(failed ? 1 : 0);
