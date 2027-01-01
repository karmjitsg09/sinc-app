// The mobile app (run in a browser at phone size) asks for a topic for every post and story, against the LOCAL stack.
// Usage: node scripts/mobile-web-local.mjs, then: node tests/e2e/topics-mobile.mjs
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { checker, member, sql } from './admin-people.mjs';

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
    ['story', '/story-compose', 'Caption', 'Share to your story', 'updates', 'category_id'],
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
} finally {
  await browser.close();
  cleanUp();
}
process.exit(done() ? 1 : 0);
