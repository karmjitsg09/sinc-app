// The mobile app (run in a browser at phone size) asks for a topic for every post and update, against the LOCAL stack.
// Usage: node scripts/mobile-web-local.mjs, then: node tests/e2e/topics-mobile.mjs
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { checker, member, service, sql } from './admin-people.mjs';

const APP = process.env.APP_URL ?? 'http://localhost:8090';
const { check, done } = checker();
const me = await member('qa_mtopics', 'Mara Quinn');
const cleanUp = () => sql(`update public.profiles set community_terms_accepted_at = now() where id = '${me.id}'; delete from public.posts where user_id = '${me.id}'; delete from public.updates where user_id = '${me.id}';`);
cleanUp();
const mark = randomUUID().slice(0, 8);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const until = async (read, expected) => {
  for (let i = 0; ; i++) {
    const now = read();
    if (now === expected) return;
    assert.ok(i < 40, `still "${now}", not "${expected}"`);
    await new Promise((r) => setTimeout(r, 250));
  }
};
try {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
  await page.addInitScript(() => localStorage.setItem('sinc.welcomeFilmSeen', '1'));
  page.setDefaultTimeout(15_000);
  await page.goto(APP, { timeout: 120_000 });
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await page.getByLabel('Email').fill(me.email);
  await page.getByLabel('Password', { exact: true }).fill(me.password);
  await page.getByRole('button', { name: 'Log in', exact: true }).last().click();
  await page.getByRole('tab', { name: /^Messages/ }).waitFor({ timeout: 30_000 });
  const visible = (found) => found.filter({ visible: true }).first();
  for (const [kind, path, field, send, table, column] of [
    ['post', '/compose', 'Post content', 'Post', 'posts', 'domain'],
    ['update', '/story-compose', 'Caption', 'Share update', 'updates', 'category_id'],
  ]) {
    await check(`a ${kind} without a topic is refused, and is saved with the one chosen`, async () => {
      const saved = () => sql(`select ${column} from public.${table} where user_id = '${me.id}' and content = '${kind} ${mark}'`);
      await page.goto(APP + path);
      await visible(page.getByLabel(field)).fill(`${kind} ${mark}`);
      const button = visible(page.getByRole('button', { name: send, exact: true }));
      await button.click();
      await visible(page.getByText(`Choose a topic for your ${kind}.`)).waitFor();
      assert.equal(saved(), '');
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/app-topic-${kind}.png` });
      await visible(page.getByText('Design', { exact: true })).click();
      await button.click();
      await until(saved, 'design');
    });
  }
  await check('every photo of an update is shown, and swiping up and down moves between them', async () => {
    sql(`delete from public.updates where user_id = '${me.id}'`);
    const id = randomUUID();
    const paths = ['a', 'b', 'c'].map((n) => `updates/${me.id}/${id}/${n}.png`);
    const paint = await browser.newPage({ viewport: { width: 90, height: 160 } });
    for (const [i, path] of paths.entries()) {
      await paint.setContent(`<body style="background:${['teal', 'indigo', 'tomato'][i]}">`);
      const { error } = await service.storage.from('updates-media').upload(path, await paint.screenshot(), { contentType: 'image/png' });
      assert.equal(error, null);
    }
    const { error } = await service.from('updates').insert({ id, user_id: me.id, category_id: 'tech', media_url: paths[0], more_media: paths.slice(1), media_type: 'image' });
    assert.equal(error, null);
    await page.goto(`${APP}/stories/${me.id}`);
    await page.getByRole('button', { name: 'Pause' }).click();
    const finger = await page.context().newCDPSession(page);
    const shown = (name) => page.locator(`img[src*="${id}/${name}.png"]`).first().waitFor();
    const swipe = async (dy) => {
      const touch = (type, y) => finger.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: 195, y }] });
      await touch('touchStart', 420);
      for (let i = 1; i <= 8; i++) {
        await touch('touchMove', 420 + (dy * i) / 8);
        await page.waitForTimeout(16);
      }
      await touch('touchEnd');
    };
    await shown('a');
    await swipe(-200);
    await shown('b');
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/app-update-photos.png` });
    await swipe(-200);
    await shown('c');
    await swipe(200);
    await shown('b');
    await swipe(200);
    await shown('a');
    await swipe(200);
    await page.waitForURL((url) => !url.pathname.startsWith('/stories'));
    await service.storage.from('updates-media').remove(paths);
  });
} finally {
  await browser.close();
  cleanUp();
}
process.exit(done() ? 1 : 0);
