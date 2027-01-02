// The theme: Default, Light and Dark, where the choice is kept, and the colours of every page, against the LOCAL stack.
// Usage: node scripts/web-local.mjs build && node scripts/web-local.mjs start, then: node tests/e2e/theme.mjs
// (CHROMIUM=<path> uses an installed browser, SHOTS=<folder> saves screenshots)
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { colors } from '../../packages/shared/src/tokens/tokens.ts';
import { checker, member, ok, openAs, service, sessionOf, signedIn, sql, tooWide, WEB } from './admin-people.mjs';

const { check, done } = checker();
const [me, friend] = await Promise.all([member('qa_theme_me', 'Iris Halden'), member('qa_theme_friend', 'Tomas Reyl')]);
const both = `('${me.id}', '${friend.id}')`;
const cleanUp = () => sql(`update public.profiles set community_terms_accepted_at = now(), is_private = false, appearance = 'system' where id in ${both}; delete from public.posts where user_id in ${both}; delete from public.updates where user_id in ${both};`);
const saved = () => sql(`select appearance from public.profiles where id = '${me.id}'`);
cleanUp();
const [mine, theirs] = await Promise.all([signedIn(me), signedIn(friend)]);
const errors = [];
const open = async (path, { person = mine, viewport = { width: 1280, height: 900 }, device = 'light', stored, context } = {}) => {
  const ctx = context ?? (await openAs(browser, person, { viewport }));
  const page = await ctx.newPage();
  if (stored) await page.addInitScript((t) => sessionStorage.getItem('once') ?? (sessionStorage.setItem('once', '1'), localStorage.setItem('sinc_theme', t)), stored);
  // Every theme the page had since it started, to catch a flash of the wrong one.
  await page.addInitScript(() => {
    window.seen = [];
    new MutationObserver(() => { const t = document.documentElement?.getAttribute('data-theme'); if (document.body && t !== window.seen.at(-1)) window.seen.push(t); }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-theme'] });
  });
  await page.emulateMedia({ colorScheme: device });
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (e) => errors.push(`${path}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(`${path}: ${m.text().slice(0, 300)}`));
  await page.goto(WEB + path);
  return page;
};
const until = async (read, expected) => {
  for (let i = 0; ; i++) {
    const now = await read();
    if (String(now) === String(expected)) return;
    assert.ok(i < 40, `still ${now}, not ${expected}`);
    await new Promise((r) => setTimeout(r, 100));
  }
};
const shown = (page) => page.evaluate(() => document.documentElement.getAttribute('data-theme'));
const rgb = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
/** The theme is on the page, its native controls and the browser's own bar. */
const looks = async (page, theme) => {
  await until(() => shown(page), theme);
  await until(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor), rgb(colors[theme].bgApp));
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), theme);
  await until(() => page.evaluate(() => [...new Set([...document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.content.toUpperCase()))].join()), colors[theme].bgApp);
};
const shot = async (page, name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/theme-${name}.png` });

/** What is painted in the wrong colour: navy or light areas on black, dark areas on light, and text that is hard to read. */
const wrongColours = (page) => page.evaluate(() => {
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const known = new Map();
  const read = (css) => {
    if (!known.has(css)) { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = css; ctx.fillRect(0, 0, 1, 1); const d = ctx.getImageData(0, 0, 1, 1).data; known.set(css, [d[0], d[1], d[2], d[3] / 255]); }
    return known.get(css);
  };
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3]));
  const lum = (c) => c.reduce((s, v, i) => s + [0.2126, 0.7152, 0.0722][i] * (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4), 0);
  // Pictures, film, code and brand art keep their own colours in both themes; the previews show the other theme on purpose.
  const own = 'img, video, svg, .theme-preview, .post-code, .composer-code, .post-media, .share-card-media, .login-story, .auth-google-btn, [aria-hidden="true"]';
  // The owner keeps this blue as it is; white on its lightest end is 3.72 : 1.
  const brandArt = (e) => getComputedStyle(e).backgroundImage.startsWith('linear-gradient(135deg, rgb(47, 128, 255) 0%');
  /** What can be behind a text: one colour, or every colour of a gradient. Null where that cannot be told. */
  const behind = (el) => {
    const layers = [];
    const flat = (base) => layers.reduceRight((under, c) => over(c, under), base);
    for (let e = el; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (+s.opacity < 1) return null;
      if (s.backgroundImage !== 'none') {
        const stops = (s.backgroundImage.match(/(rgba?|color)\([^)]*\)/g) ?? []).map(read);
        return !s.backgroundImage.includes('url(') && stops.length && stops.every((c) => c[3] === 1) ? stops.map((c) => flat(c.slice(0, 3))) : null;
      }
      const c = read(s.backgroundColor);
      if (c[3]) layers.push(c);
      if (c[3] === 1) return [flat([0, 0, 0])];
    }
    return null;
  };
  const found = new Set();
  for (const el of document.body.querySelectorAll('*')) {
    const box = el.getBoundingClientRect();
    if (box.width < 2 || box.height < 2 || box.bottom < 0 || el.closest(own) || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const s = getComputedStyle(el);
    const name = `${el.tagName.toLowerCase()}.${String(el.className).trim().split(/\s+/).slice(0, 2).join('.')}`;
    const fill = read(s.backgroundColor);
    const area = box.width * box.height;
    if (fill[3] > 0.5 && s.backgroundImage === 'none' && !el.closest('.story-viewer')) { // a story is black in both themes
      const [r, , b] = fill; const max = Math.max(...fill.slice(0, 3)); const min = Math.min(...fill.slice(0, 3));
      if (dark && max < 120 && b > r + 8 && b > fill[1]) found.add(`navy ${s.backgroundColor} on ${name}`);
      if (dark && min > 200 && area > 12_000) found.add(`light ${s.backgroundColor} on ${name}`);
      if (!dark && max < 60 && area > 12_000 && box.width < innerWidth) found.add(`dark ${s.backgroundColor} on ${name}`);
    }
    const text = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    const under = text && !el.closest(':disabled, [aria-disabled="true"]') && behind(el);
    if (under) {
      const ratio = Math.min(...under.map((ground) => { const [a, b] = [lum(over(read(s.color), ground)), lum(ground)]; return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); }));
      const size = parseFloat(s.fontSize);
      if (ratio < (brandArt(el) || brandArt(el.parentElement) ? 3.7 : size >= 24 || (size >= 18.6 && +s.fontWeight >= 700) ? 3 : 4.5)) found.add(`contrast ${ratio.toFixed(2)} for ${name} "${el.textContent.trim().slice(0, 24)}"`);
    }
  }
  return [...found];
});

let browser;
// Made for this run only, and its appearance is never set here: shows what a new account gets.
const fresh = await member(`qa_th_${randomUUID().slice(0, 8)}`, 'Noor Adel');
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });

  // ── Something on every page ─────────────────────────────────────────────────
  const post = randomUUID();
  const story = randomUUID();
  ok(await mine.from('posts').insert([
    { id: post, user_id: me.id, content: 'The workshop opens on Monday. See https://example.com/workshop', code_snippet: null, code_language: null, domain: 'Tech', post_type: 'text' },
    { id: randomUUID(), user_id: me.id, domain: 'Tech', content: 'One line that fixed it', code_snippet: 'const ready = await load();', code_language: 'ts', post_type: 'code' },
  ]));
  ok(await theirs.from('updates').insert({ id: story, user_id: friend.id, category_id: 'tech', content: 'We ship on Friday', media_type: 'none' }));
  ok(await theirs.from('post_comments').insert({ post_id: post, user_id: friend.id, content: 'I will be there' }));
  const chat = ok(await mine.rpc('get_or_create_direct_conversation', { p_other_user_id: friend.id }));
  for (const [client, id, content] of [[mine, me.id, 'Are you coming?'], [theirs, friend.id, `Yes: ${WEB}/post/${post}`]]) ok(await client.from('messages').insert({ conversation_id: chat, sender_id: id, content, client_id: randomUUID() }));

  const settings = '/settings?section=appearance';
  const choice = (page, name) => page.getByRole('radio', { name });

  await check('a first visit follows the device, without a flash of the other theme', async () => {
    for (const device of ['dark', 'light']) {
      const page = await open('/login', { person: null, device });
      await looks(page, device);
      assert.deepEqual(await page.evaluate(() => window.seen), [device]);
      await page.emulateMedia({ colorScheme: device === 'dark' ? 'light' : 'dark' });
      await looks(page, device === 'dark' ? 'light' : 'dark');
      await page.context().close();
    }
  });
  await check('Settings offers Default, Light and Dark, and nothing else', async () => {
    const page = await open(settings);
    await choice(page, 'Default').waitFor();
    assert.deepEqual((await page.locator('.theme-choice').allInnerTexts()).map((t) => t.trim().split(/\n+/).map((l) => l.trim())), [
      ['Default', 'Automatically follows your device settings. Your device is using light mode now.'], ['Light', 'A clean white appearance.'], ['Dark', 'A premium black appearance.'],
    ]);
    assert.equal(await page.getByRole('radio').count(), 3);
    assert.doesNotMatch(await page.locator('body').innerText(), /Dark Black|System Default|Midnight|Navy/i);
    await page.context().close();
  });
  await check('Default is chosen for a new member and changes with the device, without a reload', async () => {
    const appearance = () => sql(`select appearance from public.profiles where id = '${fresh.id}'`);
    assert.equal(appearance(), 'system');
    const page = await open(settings, { person: await signedIn(fresh) });
    await looks(page, 'light');
    await shot(page, 'settings-default-light');
    await page.evaluate(() => { window.sameLoad = true; });
    for (const device of ['dark', 'light', 'dark', 'light']) {
      await page.emulateMedia({ colorScheme: device });
      await looks(page, device);
      await page.getByText(`Your device is using ${device} mode now.`).waitFor();
      assert.ok(await choice(page, 'Default').isChecked());
    }
    assert.ok(await page.evaluate(() => window.sameLoad));
    assert.equal(appearance(), 'system');
    await page.context().close();
  });
  for (const [name, text, theme, device] of [['Light', 'A clean white appearance.', 'light', 'dark'], ['Dark', 'A premium black appearance.', 'dark', 'light']]) {
    await check(`${name} applies at once, ignores the device, and survives reload, navigation and a new session`, async () => {
      sql(`update public.profiles set appearance = 'system' where id = '${me.id}'`);
      const page = await open(settings, { device });
      await looks(page, device);
      await page.getByText(text).click();
      await looks(page, theme);
      await until(saved, theme);
      await shot(page, `settings-${theme}`);
      await page.emulateMedia({ colorScheme: theme });
      await page.emulateMedia({ colorScheme: device });
      await looks(page, theme);
      await page.reload();
      await choice(page, name).waitFor();
      assert.ok(await choice(page, name).isChecked());
      await looks(page, theme);
      assert.deepEqual(await page.evaluate(() => window.seen), [theme]);
      await page.goto(`${WEB}/domains`);
      await looks(page, theme);
      const other = await open('/', { device }); // another browser: the account knows
      await looks(other, theme);
      await Promise.all([page.context().close(), other.context().close()]);
    });
    await check(`${name} stays after Sign out, after a reload, and after logging in again`, async () => {
      const page = await open('/login', { person: null, device });
      // Put in once, not on every load, so that signing out really ends it.
      const logIn = async () => { await page.evaluate((session) => localStorage.setItem('sb-127-auth-token', session), JSON.stringify(await sessionOf(await signedIn(fresh)))); await page.goto(WEB + settings); };
      await logIn();
      await page.getByText(text).click();
      await looks(page, theme);
      await until(() => sql(`select appearance from public.profiles where id = '${fresh.id}'`), theme);
      await page.getByRole('button', { name: 'Sign out' }).click();
      for (const reload of [false, true]) {
        if (reload) await page.reload();
        await page.getByLabel('Email').waitFor();
        assert.equal(await page.evaluate(() => localStorage.getItem('sb-127-auth-token')), null);
        await looks(page, theme);
      }
      await logIn();
      await choice(page, name).waitFor();
      assert.ok(await choice(page, name).isChecked());
      await looks(page, theme);
      await page.context().close();
    });
  }
  await check('the arrow keys go through the three choices, and going back to Default is saved', async () => {
    sql(`update public.profiles set appearance = 'light' where id = '${me.id}'`);
    const page = await open(settings);
    await until(() => choice(page, 'Light').isChecked(), true);
    await choice(page, 'Light').focus();
    for (const [name, theme, kept] of [['Dark', 'dark', 'dark'], ['Default', 'light', 'system'], ['Light', 'light', 'light'], ['Dark', 'dark', 'dark'], ['Default', 'light', 'system']]) {
      await page.keyboard.press('ArrowDown');
      await until(() => choice(page, name).isChecked(), true);
      await looks(page, theme);
      await until(saved, kept);
    }
    await page.reload();
    await until(() => choice(page, 'Default').isChecked(), true);
    await looks(page, 'light');
    await page.context().close();
  });
  await check('a browser that kept "system" from before reads it as Default', async () => {
    for (const device of ['dark', 'light']) {
      const page = await open('/login', { person: null, stored: 'system', device });
      await looks(page, device);
      assert.deepEqual(await page.evaluate(() => window.seen), [device]);
      await page.context().close();
    }
  });
  await check('a change is faded in, but not for people who asked for less motion', async () => {
    for (const [reducedMotion, expected] of [['no-preference', true], ['reduce', false]]) {
      const page = await open('/login', { person: null });
      await page.emulateMedia({ colorScheme: 'light', reducedMotion });
      await page.evaluate(() => { window.runs = 0; document.addEventListener('transitionrun', (e) => { window.runs += e.target === document.body && parseFloat(getComputedStyle(document.body).transitionDuration) > 0.05; }); });
      await page.emulateMedia({ colorScheme: 'dark', reducedMotion });
      await looks(page, 'dark');
      assert.equal((await page.evaluate(() => window.runs)) > 0, expected);
      await until(() => page.evaluate(() => document.documentElement.classList.contains('theme-changing')), false);
      await page.context().close();
    }
  });

  await check('a device that changes while the page is starting is still followed', async () => {
    const page = await (await openAs(browser, null, { viewport: { width: 1280, height: 900 } })).newPage();
    // Turns dark after the page read the setting and before it listens, so no event arrives.
    await page.addInitScript(() => {
      const real = window.matchMedia.bind(window);
      let dark = false;
      window.matchMedia = (q) => (!q.includes('color-scheme: dark') ? real(q) : { media: q, get matches() { return dark; }, addEventListener() { dark = true; }, removeEventListener() {} });
    });
    await page.goto(`${WEB}/login`);
    await until(() => page.evaluate(() => document.documentElement.dataset.theme), 'dark');
    await page.context().close();
  });

  // ── Every page ──────────────────────────────────────────────────────────────
  const pages = {
    feed: '/', search: '/search?q=qa_theme', domains: '/domains', domain: '/domains/tech', messages: '/messages', chat: `/messages/${chat}`, notifications: '/notifications', saved: '/saved',
    post: `/post/${post}`, profile: '/profile', friend: `/profile/${friend.id}`, menu: '/profile/menu', details: '/profile/details', experience: '/profile/experience', education: '/profile/education', projects: '/profile/projects',
    certifications: '/profile/certifications', achievements: '/profile/achievements', updates: '/profile/item-updates', settings, story: `/update/${story}`, legal: '/legal', privacy: '/privacy', cookies: '/cookie-preferences', licences: '/open-source-licenses',
  };
  const out = { login: '/login', signup: '/signup', forgot: '/forgot-password', terms: '/terms' };
  // Where it is, how it is opened, and what has to be on screen before the colours are read.
  const dialog = (p) => p.getByRole('dialog');
  const title = (name) => (p) => p.getByRole('heading', { name });
  const steps = {
    composer: ['/', (p) => p.getByRole('button', { name: "What's on your mind?" }).click(), (p) => p.getByRole('group', { name: 'Add to your post' })],
    menu: ['/', (p) => p.locator('.feed-post-card').first().getByRole('button', { name: /more|options/i }).first().click(), (p) => p.getByText('Copy link')],
    share: [`/post/${post}`, (p) => p.locator('.feed-post-card').getByRole('button', { name: /^Share(,|$)/ }).click(), dialog],
    palette: ['/', (p) => p.keyboard.press('Control+k'), dialog],
    toast: [`/post/${post}`, async (p) => { await p.context().grantPermissions(['clipboard-read', 'clipboard-write']); await p.locator('.feed-post-card').getByRole('button', { name: /more|options/i }).first().click(); await p.getByText('Copy link').click(); }, (p) => p.getByRole('status').filter({ hasText: 'copied' })],
    newchat: ['/messages', (p) => p.getByRole('button', { name: 'New message' }).click(), dialog],
    edit: ['/profile', (p) => p.getByRole('button', { name: 'Edit Profile' }).first().click(), title(/start with the basics/)],
    ...Object.fromEntries(Object.entries({ Profession: 'What are you?', 'City and country': 'Where are you located?', Skills: 'What are you good at?', 'Domains you follow': 'Which domains are you part of?' }).map(([n, heading]) => [`setup-${n.split(' ')[0].toLowerCase()}`, ['/profile', (p) => p.getByRole('button', { name: n }).first().click(), title(heading)]])),
    ...Object.fromEntries(['projects', 'experience', 'education', 'certifications', 'achievements'].map((n) => [`add-${n}`, [`/profile/${n}`, (p) => p.getByRole('button', { name: /^(\+ ?)?Add/ }).first().click(), (p) => p.getByRole('button', { name: 'Cancel' })]])),
    account: ['/settings?section=account', () => {}, title('Delete account')],
    privacy: ['/settings?section=privacy', () => {}, title('Blocked accounts')],
    push: ['/settings?section=notifications', () => {}, title('What to notify you about')],
    help: ['/settings?section=help', (p) => p.getByText('How do I share an update?').click(), title('Common questions')],
    policies: ['/settings?section=legal', () => {}, title('Core Policies')],
    story: ['/', (p) => p.getByRole('button', { name: 'Create update' }).click(), dialog],
    topics: ['/', async (p) => { await p.getByRole('button', { name: "What's on your mind?" }).click(); await p.getByRole('form', { name: 'New post' }).getByRole('button', { name: /^Topic/ }).click(); }, (p) => p.getByLabel('Search topics')],
  };
  const sizes = { phone: { width: 390, height: 844 }, tablet: { width: 768, height: 1024 }, desktop: { width: 1440, height: 900 } };
  for (const theme of ['dark', 'light']) {
    const device = theme === 'dark' ? 'light' : 'dark'; // the choice has to win on every page
    await check(`${theme}: the pages and main dialogs have the right colours and readable text on phone, tablet and desktop`, async () => {
      sql(`update public.profiles set appearance = '${theme}' where id = '${me.id}'`);
      const jobs = [];
      for (const [size, viewport] of Object.entries(sizes)) {
        for (const [name, path] of Object.entries(pages)) if (size !== 'tablet' || ['feed', 'chat', 'profile', 'settings', 'domains'].includes(name)) jobs.push({ size, viewport, name, path });
        for (const [name, path] of Object.entries(out)) if (size !== 'tablet') jobs.push({ size, viewport, name, path, person: null });
        for (const [name, [path, act, target]] of Object.entries(steps)) if (size === (name === 'palette' ? 'desktop' : theme === 'dark' ? 'phone' : 'desktop') || name === 'composer') jobs.push({ size, viewport, name: `open-${name}`, path, act, target });
      }
      const wrong = [];
      const contexts = new Map();
      await Promise.all(Array.from({ length: 5 }, async () => {
        for (let job; (job = jobs.shift()); ) try {
          const key = `${job.size}${job.person === null}`;
          if (!contexts.has(key)) contexts.set(key, openAs(browser, job.person === null ? null : mine, { viewport: job.viewport }));
          const page = await open(job.path, { ...job, device, stored: theme, context: await contexts.get(key) });
          await page.waitForLoadState('networkidle').catch(() => {}); // a page that keeps loading is still looked at
          if (job.act) { await job.act(page); await job.target(page).first().waitFor(); await page.waitForTimeout(400); } // open, then done fading in
          assert.equal(await shown(page), theme, job.name);
          wrong.push(...(await wrongColours(page)).map((w) => `${job.size} ${job.name}: ${w}`));
          if (job.name === 'settings') wrong.push(...(await tooWide(page)).map((w) => `${job.size} settings: too wide ${w}`));
          await shot(page, `${theme}-${job.size}-${job.name}`);
          await page.close();
        } catch (e) { wrong.push(`${job.size} ${job.name}: ${e.message.split('\n')[0]}`); }
      }));
      await Promise.all([...contexts.values()].map(async (c) => (await c).close()));
      if (wrong.length) console.log(wrong.sort().join('\n'));
      assert.equal(wrong.length, 0);
    });
  }
  await check('no page reported an error, hydration included', async () => assert.deepEqual([...new Set(errors)], []));
} finally {
  await browser?.close();
  cleanUp();
  ok(await service.auth.admin.deleteUser(fresh.id));
}
process.exit(done() ? 1 : 0);
