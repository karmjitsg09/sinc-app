// Settings, the cookie choice and the policy pages, against the LOCAL stack.
// Usage: node scripts/web-local.mjs build && node scripts/web-local.mjs start, then: node tests/e2e/settings.mjs
// (CHROMIUM=<path> uses an installed browser, SHOTS=<folder> saves screenshots)
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { checker, member, openAs, signedIn, sql, tooWide, WEB } from './admin-people.mjs';

const { check, done } = checker();
const [me, other] = await Promise.all([member('qa_settings', 'Lena Park'), member('qa_settings_other', 'Ivo Brandt')]);
const cleanUp = () => sql(`update public.profiles set is_private = false, community_terms_accepted_at = now(), appearance = 'system' where id = '${me.id}'; update public.user_private_details set notification_preferences = '{}', privacy_settings = null where user_id = '${me.id}'; delete from public.blocked_users where blocker_user_id = '${me.id}';`);
cleanUp();
sql(`insert into public.blocked_users (blocker_user_id, blocked_user_id) values ('${me.id}', '${other.id}')`);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const client = await signedIn(me);
const errors = [];
const desktop = { width: 1280, height: 860 };
const phone = { width: 390, height: 844 };
const open = async (path, { viewport = desktop, storage, person = client } = {}) => {
  const page = await (await openAs(browser, person, { viewport, storage })).newPage();
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (e) => errors.push(`${path}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|broken/.test(m.text()) && errors.push(`${path}: ${m.text().slice(0, 300)}`));
  await page.goto(WEB + path);
  return page;
};
const until = async (read, expected) => {
  for (let i = 0; ; i++) {
    const now = await read();
    if (String(now) === String(expected)) return;
    assert.ok(i < 40, `still ${now}, not ${expected}`);
    await new Promise((r) => setTimeout(r, 250));
  }
};
const shot = async (page, name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/settings-${name}.png`, fullPage: true });
const heading = (page, name) => page.getByRole('heading', { name, exact: true });
const SECTIONS = { account: ['Account', 'Signing in'], privacy: ['Privacy', 'Blocked accounts'], notifications: ['Notifications', 'What to notify you about'], appearance: ['Appearance', 'Menus'], help: ['Help & support', 'Common questions'], legal: ['Legal & policies', 'Core Policies'] };

try {
  await check('every section opens from the menu, from its own address, and nothing is too wide', async () => {
    const page = await open('/settings');
    await heading(page, 'Account').waitFor();
    for (const [id, [name, inside]] of Object.entries(SECTIONS)) {
      await page.getByRole('navigation', { name: 'Settings' }).getByRole('button', { name: new RegExp(`^${name}`) }).click();
      await heading(page, inside).waitFor();
      assert.equal(new URL(page.url()).search, `?section=${id}`);
      await shot(page, id);
    }
    await page.reload();
    await heading(page, 'Core Policies').waitFor();
    await page.context().close();
    for (const [id, [, inside]] of Object.entries(SECTIONS)) {
      const small = await open(`/settings?section=${id}`, { viewport: { width: 320, height: 700 } });
      await heading(small, inside).waitFor();
      assert.deepEqual(await tooWide(small), [], id);
      await small.context().close();
    }
  });
  await check('choosing Settings in the menu leaves an open section', async () => {
    const page = await open('/settings?section=privacy');
    await heading(page, 'Blocked accounts').waitFor();
    await page.getByRole('button', { name: 'Settings', exact: true }).first().click();
    await heading(page, 'Signing in').waitFor();
    assert.equal(new URL(page.url()).search, '');
    await page.context().close();
  });
  await check('on a phone the list comes first, and both Back buttons return to it', async () => {
    const page = await open('/settings', { viewport: phone });
    const list = page.getByRole('navigation', { name: 'Settings' });
    await list.waitFor();
    assert.equal(await heading(page, 'Signing in').isVisible(), false);
    await shot(page, 'phone-list');
    await list.getByRole('button', { name: /^Privacy/ }).click();
    await heading(page, 'Blocked accounts').waitFor();
    assert.equal(await list.isVisible(), false);
    await shot(page, 'phone-privacy');
    await page.getByRole('button', { name: 'Back to all settings' }).click();
    await list.waitFor();
    await list.getByRole('button', { name: /^Help/ }).click();
    await heading(page, 'Common questions').waitFor();
    await page.goBack();
    await list.waitFor();
    assert.equal(new URL(page.url()).pathname, '/settings');
    await page.context().close();
  });
  await check('account: edit profile opens the form, a password link is sent, and the ID can be copied', async () => {
    const page = await open('/settings?section=account');
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.getByRole('button', { name: 'Copy user ID' }).click();
    await until(() => page.evaluate(() => navigator.clipboard.readText()), me.id);
    await page.getByRole('button', { name: 'Change password' }).click();
    await page.getByText(`We sent a link to ${me.email}`).waitFor();
    await page.getByRole('button', { name: 'Edit profile' }).click();
    await page.getByRole('heading', { name: /start with the basics/ }).waitFor();
    await page.context().close();
  });
  await check('privacy: a private account and the location choice are saved, and a member can be unblocked', async () => {
    const page = await open('/settings?section=privacy');
    await page.getByRole('radio', { name: /^Private/ }).check();
    await until(() => sql(`select is_private from public.profiles where id = '${me.id}'`), 't');
    await until(() => page.getByLabel('Who can see your location').isEnabled(), true);
    await page.getByLabel('Who can see your location').selectOption('only_me');
    await until(() => sql(`select privacy_settings->>'location_visibility' from public.user_private_details where user_id = '${me.id}'`), 'only_me');
    await page.reload();
    await until(() => page.getByRole('radio', { name: /^Private/ }).isChecked(), true);
    await until(() => page.getByLabel('Who can see your location').inputValue(), 'only_me');
    await page.getByRole('button', { name: 'Unblock Ivo Brandt' }).click();
    await until(() => sql(`select count(*) from public.blocked_users where blocker_user_id = '${me.id}'`), 0);
    await page.getByText('You have not blocked anyone.').waitFor();
    await page.context().close();
  });
  await check('privacy: an account that became public is shown as public, even when the details could not be saved', async () => {
    const page = await open('/settings?section=privacy');
    const radio = (name) => page.getByRole('radio', { name });
    await until(() => radio(/^Private/).isChecked(), true);
    await until(() => radio(/^Public/).isEnabled(), true);
    await page.route('**/rest/v1/user_private_details*', (r) => (r.request().method() === 'GET' ? r.continue() : r.fulfill({ status: 500, json: { message: 'broken' } })));
    await radio(/^Public/).click();
    await until(() => sql(`select is_private from public.profiles where id = '${me.id}'`), 'f');
    await until(() => radio(/^Public/).isEnabled(), true);
    assert.equal(await radio(/^Public/).isChecked(), true);
    await page.context().close();
  });
  await check('notifications: leaving and returning during a save does not bring back an old choice', async () => {
    const page = await open('/settings?section=notifications');
    const menu = page.getByRole('navigation', { name: 'Settings' });
    const choice = (name) => page.getByRole('switch', { name });
    await until(() => choice('Direct messages').isEnabled(), true);
    let save;
    const held = new Promise((go) => { save = go; });
    await page.route('**/rest/v1/user_private_details*', async (r) => { if (r.request().method() !== 'GET') await held; await r.continue(); });
    await choice('Direct messages').click();
    await menu.getByRole('button', { name: /^Account/ }).click();
    await heading(page, 'Signing in').waitFor();
    await menu.getByRole('button', { name: /^Notifications/ }).click();
    await heading(page, 'What to notify you about').waitFor();
    await page.waitForTimeout(700);
    const early = await choice('Followers').isEnabled();
    save();
    await until(() => choice('Followers').isEnabled(), true);
    assert.equal(early, false, 'the switches worked before the save was done');
    assert.equal(await choice('Direct messages').getAttribute('aria-checked'), 'false');
    await choice('Followers').click();
    await until(() => sql(`select (notification_preferences->>'direct_messages') || ' ' || (notification_preferences->>'follow_requests') from public.user_private_details where user_id = '${me.id}'`), 'false false');
    await page.context().close();
  });
  await check('notifications: a choice is saved to the account, and comes back when it could not be saved', async () => {
    const page = await open('/settings?section=notifications');
    const likes = page.getByRole('switch', { name: 'Likes and comments' });
    await until(() => likes.isEnabled(), true);
    await likes.click();
    await until(() => sql(`select notification_preferences->>'interactions' from public.user_private_details where user_id = '${me.id}'`), 'false');
    await page.route('**/rest/v1/user_private_details*', (r) => (r.request().method() === 'GET' ? r.continue() : r.fulfill({ status: 500, json: { message: 'broken' } })));
    await until(() => likes.isEnabled(), true);
    await likes.click();
    await page.getByText('Could not save your notification choice').waitFor();
    assert.equal(await likes.getAttribute('aria-checked'), 'false');
    await page.context().close();
  });
  await check('appearance: the menus can be hidden and shown', async () => {
    const page = await open('/settings?section=appearance');
    const side = page.getByRole('switch', { name: 'Side menu with names' });
    const was = await side.getAttribute('aria-checked');
    await side.click();
    await until(() => side.getAttribute('aria-checked'), was === 'true' ? 'false' : 'true');
    await page.reload();
    await until(() => side.getAttribute('aria-checked'), was === 'true' ? 'false' : 'true');
    await page.context().close();
  });
  await check('help: answers open, and the email buttons are addressed to the team', async () => {
    const page = await open('/settings?section=help');
    await page.getByText('Why do I have to choose a topic?').click();
    await page.getByText('Topics bring your post to people').waitFor();
    for (const [name, subject] of [['Write to us', 'Question about SINC'], ['Report a problem', 'Problem with SINC']]) {
      const url = new URL(await page.getByRole('link', { name }).getAttribute('href'));
      assert.equal(url.protocol + url.pathname, 'mailto:contact@sincommunity.in');
      assert.equal(url.searchParams.get('subject'), subject);
    }
    await page.context().close();
  });
  await check('every policy in Settings opens, and no policy links to a page that is missing', async () => {
    const page = await open('/settings?section=legal');
    await heading(page, 'Core Policies').waitFor();
    const seen = new Set(await page.locator('.settings-content a').evaluateAll((list) => list.map((a) => new URL(a.href).pathname)));
    assert.ok(seen.size >= 12, `${seen.size} policies`);
    for (const path of ['/terms', '/privacy', '/cookies', '/legal']) seen.add(path);
    const todo = [...seen];
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let path; (path = todo.shift()); ) {
        const answer = await fetch(WEB + path);
        assert.equal(answer.status, 200, path);
        for (const [, link] of (await answer.text()).matchAll(/<a [^>]*href="(\/[^"#?]*)/g)) if (!seen.has(link) && !link.startsWith('/_next')) { seen.add(link); todo.push(link); }
      }
    }));
    await page.context().close();
  });
  await check('the Terms and Guidelines say what applies to updates and other content', async () => {
    const terms = await (await fetch(`${WEB}/terms-of-service`)).text();
    for (const words of ['Updates and user-generated content', 'Users are responsible for the content they publish', 'Acceptable use', 'Governing law']) assert.ok(terms.includes(words), words);
    const rules = await (await fetch(`${WEB}/community-guidelines`)).text();
    const copyright = await (await fetch(`${WEB}/copyright-policy`)).text();
    assert.ok(copyright.includes('<strong>Copyright or trademark</strong>'), 'the reason has another name in the report form');
    for (const words of ['Respectful conduct', 'Harassment and bullying', 'Hate and discriminatory', 'Spam and misleading', 'illegal content', 'Copyright and intellectual property', 'Privacy and personal information', 'Reporting and moderation', 'Enforcement and account restrictions']) assert.ok(rules.includes(words), words);
  });

  const kept = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k === 'sinc_media_ratios' || (k.startsWith('sync_') && !k.startsWith('sync_profile_wizard_'))));
  const notice = (page) => page.getByRole('region', { name: 'Cookies and storage' });
  await check('nothing optional is stored before the member answers, and the answer is remembered', async () => {
    const page = await open('/profile', { storage: null });
    await notice(page).waitFor();
    await page.waitForLoadState('networkidle').catch(() => {});
    assert.deepEqual(await kept(page), []);
    await shot(page, 'notice');
    const [ask, out] = await Promise.all([notice(page).boundingBox(), page.locator('.sidebar-logout-btn').boundingBox()]);
    assert.ok(out.x + out.width <= ask.x, 'the question covers Sign out');
    await notice(page).getByRole('button', { name: 'Allow' }).click();
    await notice(page).waitFor({ state: 'detached' });
    await page.reload();
    await until(async () => (await kept(page)).length > 0, true);
    assert.equal(await notice(page).count(), 0);
    await page.goto(`${WEB}/cookie-preferences`);
    const faster = page.getByRole('switch', { name: 'Faster pages' });
    await until(() => faster.getAttribute('aria-checked'), 'true');
    await faster.click();
    await until(() => faster.getAttribute('aria-checked'), 'false');
    assert.deepEqual(await kept(page), []);
    await page.goto(`${WEB}/profile`);
    await page.waitForLoadState('networkidle').catch(() => {});
    assert.deepEqual(await kept(page), []);
    assert.ok(await page.evaluate(() => localStorage.getItem('sb-127-auth-token')), 'still logged in');
    await page.context().close();
  });
  await check('the first answer can be given on the preferences page, and a browser that cannot save it says so', async () => {
    const page = await open('/cookie-preferences', { storage: null });
    const answer = () => page.evaluate(() => localStorage.getItem('sinc_storage_consent'));
    await page.evaluate(() => {
      window.setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) { if (key === 'sinc_storage_consent') throw new DOMException('full', 'QuotaExceededError'); return window.setItem.call(this, key, value); };
    });
    await page.getByRole('button', { name: 'Allow', exact: true }).click();
    await page.getByText('Your choice could not be saved').waitFor();
    assert.equal(await answer(), null);
    await page.evaluate(() => { Storage.prototype.setItem = window.setItem; });
    await page.getByRole('button', { name: 'Only necessary', exact: true }).click();
    await until(answer, 'necessary');
    await until(() => page.getByRole('button', { name: 'Only necessary', exact: true }).count(), 0);
    await page.goto(WEB);
    await page.locator('.story-tray').waitFor();
    assert.equal(await notice(page).count(), 0);
    await page.context().close();
  });
  await check('optional copies make room for the answer in a browser that is full', async () => {
    const page = await open('/cookie-preferences');
    await page.evaluate(() => {
      localStorage.setItem('sinc_media_ratios', '{}');
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) { if (localStorage.getItem('sinc_media_ratios')) throw new DOMException('full', 'QuotaExceededError'); return setItem.call(this, key, value); };
    });
    await page.getByRole('switch', { name: 'Faster pages' }).click();
    await until(() => page.evaluate(() => localStorage.getItem('sinc_storage_consent')), 'necessary');
    assert.deepEqual(await kept(page), []);
    await page.context().close();
  });
  await check('on a phone the question does not cover the bottom menu, and visitors are not asked', async () => {
    const page = await open('/', { viewport: phone, storage: null });
    await notice(page).waitFor();
    await shot(page, 'phone-notice');
    const [ask, bar] = await Promise.all([notice(page).boundingBox(), page.locator('.bottom-nav').boundingBox()]);
    assert.ok(ask.y + ask.height <= bar.y, `${ask.y + ask.height} is under ${bar.y}`);
    await notice(page).getByRole('button', { name: 'Only necessary' }).click();
    await notice(page).waitFor({ state: 'detached' });
    const visitor = await open('/login', { storage: null, person: null });
    await visitor.getByLabel('Email').waitFor();
    assert.equal(await notice(visitor).count(), 0);
    await Promise.all([page.context().close(), visitor.context().close()]);
  });
  await check('signing out from Settings works', async () => {
    const page = await open('/settings?section=account');
    await page.locator('.settings-content').getByRole('button', { name: 'Sign out' }).click();
    await page.getByLabel('Email').waitFor();
    await page.context().close();
  });
  await check('no page reported an error', () => assert.deepEqual([...new Set(errors)], []));
} finally {
  await browser.close();
  cleanUp();
}
process.exit(done() ? 1 : 0);
