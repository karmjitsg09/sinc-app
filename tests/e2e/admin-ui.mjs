// The admin screens when things are not ideal, against the LOCAL stack: keyboard only, long content, nothing to
// show, slow and failing requests, reduced motion. Usage: as for admin-team.mjs. Brings its own team.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { checker, leaveTeam, member, openAs, sql, teamLogin, tooWide, WEB } from './admin-people.mjs';

const { check, done } = checker();
// Different every time: the log of earlier runs stays.
const reason = `Warned with the keyboard only, ${Date.now()}.`;
const long = 'Wolfeschlegelsteinhausenbergerdorff'.repeat(2).slice(0, 60);
const [owner, wordy] = await Promise.all([member('qa_owner', 'Asha Rao'), member('qa_wordy_with_a_long_username', long)]);
const cleanUp = () => sql(`set session_replication_role = replica; delete from public.member_suspensions where user_id = '${wordy.id}'; delete from public.member_notices where user_id = '${wordy.id}';`);
cleanUp();
sql(`update public.profiles set bio = repeat('unbroken', 60) where id = '${wordy.id}'`);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const shot = async (page, name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
const focused = (page) => page.evaluate(() => {
  const el = document.activeElement;
  const s = getComputedStyle(el);
  return { text: (el.getAttribute('aria-label') || el.innerText || el.closest('label')?.innerText || '').trim().split('\n')[0], ring: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0 || s.boxShadow !== 'none', inDialog: Boolean(el.closest('[role=dialog]')) };
});
/** Presses Tab until the wanted control has the focus. */
const tabTo = async (page, text, most = 40) => {
  for (let i = 0; i < most; i++) {
    await page.keyboard.press('Tab');
    const f = await focused(page);
    if (text.test(f.text)) {
      assert.ok(f.ring, `"${f.text}" shows where the focus is`);
      return;
    }
  }
  throw new Error(`Tab never reached ${text}`);
};

try {
  const { client } = await teamLogin(owner, 'owner');
  const page = await (await openAs(browser, client, { viewport: { width: 1280, height: 860 } })).newPage();
  page.setDefaultTimeout(8_000);

  await check('keyboard only: find a member, warn them, with the focus always visible and kept in the dialog', async () => {
    await page.goto(`${WEB}/admin`);
    await page.locator('.adm-week').first().waitFor();
    await tabTo(page, /^Members/);
    await page.keyboard.press('Enter');
    await page.getByRole('searchbox').waitFor();
    await tabTo(page, /Username, name/);
    await page.keyboard.type('qa_wordy');
    await page.getByRole('heading', { name: 'Matches' }).waitFor();
    await page.locator('.adm-member-row').nth(1).waitFor({ state: 'detached' });
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await page.locator('.adm-facts').waitFor();
    await tabTo(page, /^Warn$/);
    await page.keyboard.press('Enter');
    await page.getByRole('dialog').waitFor();
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab');
      assert.ok((await focused(page)).inDialog, 'the focus stays in the dialog');
    }
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    assert.match((await focused(page)).text, /^Warn$/, 'and returns to the button');
    await page.keyboard.press('Enter');
    await page.getByRole('dialog').waitFor();
    if (!/Reason/.test((await focused(page)).text)) await tabTo(page, /Reason/, 6);
    await page.keyboard.type(reason);
    await tabTo(page, /^(Send w|W)arn/, 6);
    await page.keyboard.press('Enter');
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    await page.getByText(reason).waitFor();
  });
  await check('long names, words and reasons stay inside a 360 px screen', async () => {
    await page.setViewportSize({ width: 360, height: 740 });
    for (const [path, wait] of [['/members', '.adm-member-row'], [`/members/${wordy.id}`, '.adm-facts'], ['/activity', '.adm-log-row']]) {
      await page.goto(`${WEB}/admin${path}`);
      await page.locator(wait).first().waitFor();
      assert.deepEqual(await tooWide(page), [], path);
    }
    await page.goto(`${WEB}/admin/members/${wordy.id}`);
    await page.locator('.adm-facts').waitFor();
    await shot(page, 'long-360');
    await page.setViewportSize({ width: 1280, height: 860 });
  });
  await check('nothing found, and a member who does not exist, are explained', async () => {
    await page.goto(`${WEB}/admin/members`);
    await page.getByRole('searchbox').fill('zzqqxx');
    await page.getByText('No member matches').waitFor();
    await page.goto(`${WEB}/admin/members/00000000-0000-4000-8000-000000000000`);
    await page.getByRole('alert').filter({ hasText: 'could not be loaded' }).waitFor();
  });
  await check('slow: a loading state; failing: a message and a way to try again; then it works', async () => {
    let mode = 'slow';
    let release;
    const held = new Promise((r) => { release = r; });
    await page.route('**/api/admin/dashboard', async (route) => {
      if (mode === 'slow') await held;
      if (mode === 'fail') return route.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false,"code":"failed","message":"This did not work. Try again."}' });
      if (mode === 'offline') return route.abort();
      return route.continue();
    });
    await page.goto(`${WEB}/admin`);
    await page.getByRole('status', { name: 'Loading the overview' }).waitFor();
    mode = 'fail';
    release();
    await page.getByText('This could not be loaded').waitFor({ timeout: 15_000 });
    await shot(page, 'overview-error');
    mode = 'offline';
    await page.getByRole('button', { name: 'Try again' }).click();
    await page.getByRole('status', { name: 'Loading the overview' }).waitFor();
    await page.getByText('This could not be loaded').waitFor({ timeout: 15_000 });
    mode = 'work';
    await page.getByRole('button', { name: 'Try again' }).click({ timeout: 15_000 });
    await page.locator('.adm-week').first().waitFor({ timeout: 15_000 });
  });
  await check('a change that fails keeps the dialog, what was typed, and says so', async () => {
    await page.goto(`${WEB}/admin/members/${wordy.id}`);
    await page.route('**/api/admin/act-on-member', (route) => route.abort());
    await page.getByRole('button', { name: 'Warn', exact: true }).click();
    await page.getByRole('dialog').getByLabel('Reason').fill('Typed before the line broke.');
    await page.getByRole('dialog').getByRole('button', { name: /warn/i }).last().click();
    await page.getByRole('dialog').getByRole('alert').waitFor();
    assert.equal(await page.getByRole('dialog').getByLabel('Reason').inputValue(), 'Typed before the line broke.');
    await page.unroute('**/api/admin/act-on-member');
  });
  await check('reduced motion: nothing on the page moves', async () => {
    const calm = await (await openAs(browser, client, { reducedMotion: 'reduce' })).newPage();
    await calm.goto(`${WEB}/admin`);
    await calm.locator('.adm-week').first().waitFor();
    const moving = await calm.evaluate(() => [...document.querySelectorAll('.adm, .adm *')].filter((el) => { const s = getComputedStyle(el); return Math.max(...s.animationDuration.split(',').map(parseFloat)) > 0.05 && s.animationName !== 'none'; }).map((el) => el.className));
    assert.deepEqual(moving, []);
  });
} finally {
  await browser.close();
  cleanUp();
  leaveTeam(owner);
}
process.exit(done() ? 1 : 0);
