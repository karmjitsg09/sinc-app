// How the site feels: placeholders, undo, shortcuts, sheets, touch areas, notches, photos, and retries that do not post twice. LOCAL stack only.
// Usage: node scripts/web-local.mjs build && node scripts/web-local.mjs start, then: node tests/e2e/interactions.mjs
// (CHROMIUM=<path> uses an installed browser, SHOTS=<folder> saves screenshots, ONLY=<word> runs the checks with that word)
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { checker, chooseTopic, member, sql, WEB } from './admin-people.mjs';
import { cleanUp, makePost, opener, until } from './reel-people.mjs';

const all = checker();
const check = (name, run) => (process.env.ONLY && !new RegExp(process.env.ONLY).test(name) ? undefined : all.check(name, run));
const [author, friend] = await Promise.all([member('qa_ux_author', 'Uma Fischer'), member('qa_ux_friend', 'Theo Lindqvist')]);
const people = [author, friend];
cleanUp(people);
sql(`delete from public.profile_projects where user_id = '${author.id}'`);
sql(`insert into public.follow_requests (follower_user_id, following_user_id, status) values ('${friend.id}', '${author.id}', 'accepted')`);
const mark = randomUUID().slice(0, 8);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const errors = [];
const open = opener(browser, errors);
const shot = (page, name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
const desktop = { viewport: { width: 1280, height: 900 } };
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const card = (page, id) => page.locator(`.feed-post-card[data-post-id="${id}"]`);

try {
  await check('loading: a placeholder keeps the place of a profile, shows after 300 ms, and nothing jumps', async () => {
    for (const reducedMotion of ['no-preference', 'reduce']) {
      const page = await open(author, { ...desktop, reducedMotion }, '/settings');
      await page.getByRole('heading', { name: 'Settings' }).first().waitFor();
      let release;
      const held = new Promise((r) => (release = r));
      await page.route(/rest\/v1\/profiles/, async (route) => { await held; await route.continue(); });
      // Measured inside the page, from the moment the placeholder is there.
      await page.evaluate(() => {
        window.seen = [];
        new MutationObserver((_, watch) => {
          const line = document.querySelector('.profile-identity-block .sinc-skeleton');
          if (!line) return;
          watch.disconnect();
          const began = performance.now();
          const look = () => { window.seen.push([performance.now() - began, +getComputedStyle(line).opacity]); if (performance.now() - began < 900 && line.isConnected) requestAnimationFrame(look); };
          look();
        }).observe(document.body, { childList: true, subtree: true });
      });
      await page.evaluate((to) => { history.pushState({}, '', to); dispatchEvent(new PopStateEvent('popstate')); }, `/profile/${friend.id}`);
      await page.getByRole('status', { name: 'Loading profile' }).waitFor();
      await page.waitForTimeout(1000);
      const seen = await page.evaluate(() => window.seen);
      assert.ok(seen.length > 5, 'the placeholder was measured');
      assert.deepEqual(seen.filter(([at, o]) => at < 250 && o > 0), [], 'nothing shows at first');
      assert.equal(seen.at(-1)[1], 1, 'it shows when loading takes long');
      await shot(page, `loading-profile-${reducedMotion}`);
      const box = (at) => page.locator(at).first().evaluate((el) => { const b = el.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map(Math.round); });
      const before = await Promise.all(['.profile-cover-banner', '.profile-main-avatar'].map(box));
      release();
      await page.getByRole('heading', { name: friend.name, exact: true }).waitFor();
      assert.deepEqual(await Promise.all(['.profile-cover-banner', '.profile-main-avatar'].map(box)), before, 'cover and picture stay where they were');
      await page.context().close();
    }
  });

  await check('freshness: profile and saved posts show at once the second time and are read again behind it', async () => {
    const [first, second] = [await makePost(author, `Kept one ${mark}`), await makePost(author, `Kept two ${mark}`)];
    sql(`insert into public.post_saves (post_id, user_id) values ('${first}', '${friend.id}'), ('${second}', '${friend.id}')`);
    const page = await open(friend, desktop);
    const go = (to) => page.evaluate((path) => { history.pushState({}, '', path); dispatchEvent(new PopStateEvent('popstate')); }, to);
    await page.getByRole('button', { name: "What's on your mind?" }).waitFor();
    for (const [path, reads, change] of [
      [`/profile/${author.id}`, /rest\/v1\/posts\?select=(?!id&)/, () => sql(`update public.posts set content = 'Changed ${mark}' where id = '${first}'`)],
      ['/profile/saved-posts', /rest\/v1\/post_saves/, () => sql(`delete from public.post_saves where post_id = '${second}'`)],
    ]) {
      await go(path);
      await card(page, first).waitFor();
      await go('/settings');
      await page.getByRole('heading', { name: 'Settings' }).first().waitFor();
      change();
      let release;
      const held = new Promise((r) => (release = r));
      const hold = async (route) => { await held; await route.continue(); };
      await page.route(reads, hold);
      await go(path);
      await card(page, second).waitFor({ timeout: 2000 }); // still the old list: the new one is held back
      release();
      if (path.includes('saved')) await card(page, second).waitFor({ state: 'detached' });
      else await card(page, first).getByText(`Changed ${mark}`).waitFor();
      await page.unroute(reads, hold);
    }
    // A failed read must not claim there are no posts.
    await page.route(/rest\/v1\/posts\?select=(?!id&)/, (route) => route.fulfill({ status: 500, json: { message: 'no' } }));
    await go(`/profile/${friend.id}`);
    await page.getByText('The posts could not be loaded.').waitFor();
    await page.context().close();
    cleanUp([author]);
  });

  await check('shortcuts: hints name the keys of this computer, and the keys work', async () => {
    for (const [platform, mod] of [['Win32', 'Ctrl'], ['MacIntel', '⌘']]) {
      const page = await open(author, desktop);
      await page.context().addInitScript((value) => Object.defineProperty(navigator, 'platform', { get: () => value }), platform);
      await page.reload();
      const start = page.getByRole('button', { name: "What's on your mind?" });
      await start.waitFor();
      assert.equal(await page.locator('.global-search-shortcut').innerText(), `${mod} K`);
      const menu = page.getByRole('dialog', { name: 'Command palette' });
      await page.keyboard.press(mod === '⌘' ? 'Meta+k' : 'Control+k');
      await menu.waitFor();
      assert.match(await menu.locator('.cmdk-footer').innerText(), new RegExp(`${mod}\\s*K\\s*or\\s*/`));
      await menu.getByRole('combobox').fill('zzqqxx');
      await menu.getByText('No members match.').waitFor();
      await menu.getByRole('combobox').fill('reels');
      await page.keyboard.press('Enter');
      const reels = page.getByRole('dialog', { name: 'Reels' });
      await reels.waitFor();
      const sound = reels.locator('.reels-bar button').last();
      assert.match(await sound.getAttribute('title'), /\(M\)$/);
      const was = await sound.getAttribute('aria-label');
      await page.keyboard.press('m');
      await until(async () => (await sound.getAttribute('aria-label')) === was, false);
      await page.keyboard.press('Escape');
      await reels.waitFor({ state: 'detached' });
      await start.click();
      const form = page.getByRole('form', { name: 'New post' });
      await form.getByLabel('Post text').fill('');
      await form.getByLabel('Post text').pressSequentially('either / or'); // "/" is text here, not the shortcut
      assert.equal(await menu.count(), 0);
      assert.equal(await form.locator('.composer-key').innerText(), `${mod} ↵`);
      if (platform === 'Win32') await shot(page, 'composer-key');
      await page.keyboard.press(mod === '⌘' ? 'Meta+Enter' : 'Control+Enter');
      await form.getByText(/Choose a topic/).first().waitFor(); // it tried to publish
      await page.context().close();
    }
  });

  const toast = (page, text) => page.locator('[role="status"]').filter({ hasText: text });
  const exists = (table, id) => sql(`select count(*) from public.${table} where id = '${id}'`);
  const deletePost = async (page, id) => {
    await card(page, id).getByRole('button', { name: 'Post options' }).click();
    await page.getByRole('menuitem', { name: 'Delete post' }).click();
    await page.getByRole('dialog', { name: 'Delete this post?' }).getByRole('button', { name: 'Delete post' }).click();
    await card(page, id).waitFor({ state: 'detached' });
  };
  await check('undo: a deleted post is only hidden at first, and comes back to its place', async () => {
    const [older, post, newer] = [await makePost(author, `Older ${mark}`, { minutesAgo: 3 }), await makePost(author, `Middle ${mark}`, { minutesAgo: 2 }), await makePost(author, `Newer ${mark}`, { minutesAgo: 1 })];
    const page = await open(author, desktop);
    const order = () => page.locator('.feed-post-card').evaluateAll((cards, mine) => cards.map((c) => c.dataset.postId).filter((id) => mine.includes(id)), [older, post, newer]);
    await card(page, post).waitFor();
    assert.deepEqual(await order(), [newer, post, older]);

    await deletePost(page, post);
    assert.equal(exists('posts', post), '1', 'nothing is deleted yet');
    await shot(page, 'undo-post');
    await toast(page, 'Post deleted').getByRole('button', { name: 'Undo' }).click();
    await card(page, post).waitFor();
    assert.deepEqual(await order(), [newer, post, older], 'back in its place');

    await deletePost(page, post);
    await page.keyboard.press('Control+z');
    await card(page, post).waitFor();

    // The server refuses: it is back, and says so.
    await page.route(/rest\/v1\/posts\?id=eq/, (route) => (route.request().method() === 'DELETE' ? route.fulfill({ status: 500, json: { message: 'no' } }) : route.continue()));
    await deletePost(page, post);
    await toast(page, 'Post deleted').getByRole('button', { name: 'Close notification' }).click();
    await page.getByRole('alert').filter({ hasText: 'could not be deleted' }).waitFor();
    await card(page, post).waitFor();
    await page.unroute(/rest\/v1\/posts\?id=eq/);
    errors.length = 0; // reported on purpose

    // Pointing at the message keeps it there; afterwards its time runs out and the post is gone for good.
    await deletePost(page, post);
    await toast(page, 'Post deleted').getByText('Post deleted').hover();
    await page.waitForTimeout(8000);
    assert.equal(exists('posts', post), '1', 'it waits while it is pointed at');
    await page.mouse.move(5, 500);
    await page.waitForTimeout(7500);
    await until(() => exists('posts', post), '0');
    assert.equal(await page.getByRole('button', { name: 'Undo' }).count(), 0);

    // On its own page: back to the feed at once, and not a second time later.
    await card(page, newer).locator('time').first().click();
    await page.waitForURL(/\/post\//);
    await deletePost(page, newer);
    await page.waitForURL((u) => !u.pathname.startsWith('/post/'));
    // Leaving the site before the time is up still deletes it.
    await page.goto(`${WEB}/privacy-policy`);
    await until(() => exists('posts', newer), '0');
    await page.context().close();
  });

  await check('undo: a comment, a saved post, a profile entry, and signing out', async () => {
    const post = await makePost(friend, `Talk ${mark}`);
    const page = await open(author, desktop, `/post/${post}`);
    const comments = () => sql(`select count(*) from public.post_comments where post_id = '${post}'`);
    const count = page.getByRole('button', { name: '1 comment', exact: true });
    await page.getByLabel('Write a comment').fill('Never mind');
    await page.keyboard.press('Enter');
    await until(comments, '1');
    const more = page.getByRole('button', { name: `More for the comment by ${author.name}` });
    const remove = async () => {
      await more.click();
      await page.getByRole('menuitem', { name: 'Delete' }).click(); // your own, without answers: not asked about
      await more.waitFor({ state: 'detached' });
    };
    await remove();
    await count.waitFor({ state: 'detached' });
    await toast(page, 'Comment deleted').getByRole('button', { name: 'Undo' }).click();
    await more.waitFor();
    await count.waitFor();
    assert.equal(comments(), '1');
    await remove();
    await toast(page, 'Comment deleted').getByRole('button', { name: 'Close notification' }).click();
    await until(comments, '0');

    const saves = () => sql(`select count(*) from public.post_saves where post_id = '${post}' and user_id = '${author.id}'`);
    sql(`insert into public.post_saves (post_id, user_id) values ('${post}', '${author.id}')`);
    await page.goto(`${WEB}/profile/saved-posts`);
    await card(page, post).getByRole('button', { name: /Saved|Save|Remove/ }).first().click();
    await card(page, post).waitFor({ state: 'detached' });
    await until(saves, '0');
    await toast(page, 'Removed from saved').getByRole('button', { name: 'Undo' }).click();
    await card(page, post).waitFor();
    await until(saves, '1');

    const entry = randomUUID();
    sql(`delete from public.profile_projects where user_id = '${author.id}'; insert into public.profile_projects (id, user_id, title, description) values ('${entry}', '${author.id}', 'Bridge ${mark}', 'A model')`);
    await page.goto(`${WEB}/profile/projects`);
    const project = page.getByRole('heading', { name: `Bridge ${mark}` });
    const removeEntry = async () => {
      await page.getByRole('button', { name: `Delete Bridge ${mark}` }).click();
      await page.locator('#confirm-delete-project-btn').click();
      await project.waitFor({ state: 'detached' });
    };
    await removeEntry();
    await toast(page, 'Project deleted').getByRole('button', { name: 'Undo' }).click();
    await project.waitFor();
    await removeEntry();
    assert.equal(exists('profile_projects', entry), '1');
    await page.getByRole('button', { name: /^(Log ?out|Sign ?out)/i }).first().click();
    const sure = page.getByRole('dialog').getByRole('button', { name: /log ?out|sign ?out/i });
    if (await sure.count()) await sure.first().click();
    await page.waitForURL(/\/login/);
    assert.equal(exists('profile_projects', entry), '0');
    await page.context().close();
  });

  /** Two colours side by side, so a blurred version is easy to recognise. */
  const photo = async (page, name, width, height) => {
    const data = await page.evaluate(([w, h]) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
      const c = canvas.getContext('2d');
      c.fillStyle = 'rgb(220, 40, 40)'; c.fillRect(0, 0, w / 2, h);
      c.fillStyle = 'rgb(30, 60, 220)'; c.fillRect(w / 2, 0, w / 2, h);
      return canvas.toDataURL('image/png').split(',')[1];
    }, [width, height]);
    return { name, mimeType: 'image/png', buffer: Buffer.from(data, 'base64') };
  };
  const compose = async (page, text) => {
    await page.getByRole('button', { name: "What's on your mind?" }).click();
    const form = page.getByRole('form', { name: 'New post' });
    await form.getByLabel('Post text').fill(text);
    return form;
  };
  const withPhoto = async (page, text) => {
    const form = await compose(page, text);
    await page.locator('input[type=file][accept^="image"]').setInputFiles(await photo(page, 'two.png', 800, 500));
    await form.getByLabel('Search topics').waitFor(); // opens by itself once the photo is in
    await chooseTopic(form, 'Tech');
    return form;
  };
  const postId = (text) => sql(`select id from public.posts where content = '${text}'`);
  await check('photos: a stored blurred version holds the place until the picture is there', async () => {
    const writer = await open(author, desktop);
    const text = `Photo ${mark}`;
    const form = await withPhoto(writer, text);
    await form.getByRole('button', { name: 'Post', exact: true }).click();
    await until(() => postId(text) !== '', true);
    const id = postId(text);
    const [hash] = JSON.parse(sql(`select to_json(media_hash) from public.posts where id = '${id}'`));
    assert.match(hash, /^[A-Za-z0-9+/=]{20,36}$/);
    for (const reducedMotion of ['no-preference', 'reduce']) {
      const page = await open(friend, { ...phone, reducedMotion }, '/settings');
      await page.getByRole('heading', { name: 'Settings' }).first().waitFor();
      let release;
      const held = new Promise((r) => (release = r));
      await page.route(/storage\/v1\/object\/sign\/post-media\/.*token=/, async (route) => { await held; await route.continue(); });
      await page.evaluate(() => { history.pushState({}, '', '/'); dispatchEvent(new PopStateEvent('popstate')); });
      const picture = card(page, id).locator('.post-picture');
      const blurred = picture.locator('.post-picture-hash');
      await blurred.waitFor();
      // Left red, right blue, like the photo.
      const colours = await blurred.evaluate(async (el) => {
        const img = new Image();
        img.src = getComputedStyle(el).backgroundImage.slice(5, -2);
        await img.decode();
        const canvas = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
        const c = canvas.getContext('2d');
        c.drawImage(img, 0, 0);
        return [0.1, 0.9].map((x) => [...c.getImageData(Math.floor(img.width * x), img.height >> 1, 1, 1).data]);
      });
      assert.ok(colours[0][0] > 150 && colours[0][2] < 110 && colours[1][2] > 150 && colours[1][0] < 110, JSON.stringify(colours));
      const size = () => card(page, id).evaluate((el) => [el.offsetHeight, el.querySelector('.post-picture').offsetHeight]);
      const before = await size();
      await shot(page, `hash-${reducedMotion}`);
      release();
      await page.waitForFunction((el) => getComputedStyle(el.querySelector('img')).opacity === '1' && getComputedStyle(el.querySelector('.post-picture-hash')).opacity === '0', await picture.elementHandle());
      assert.deepEqual(await size(), before, 'nothing moved');
      await page.context().close();
    }
    await writer.context().close();
  });

  await check('transition: a photo grows out of its card and back, without blocking, and not with reduced motion', async () => {
    const id = postId(`Photo ${mark}`);
    for (const reducedMotion of ['no-preference', 'reduce']) {
      const page = await open(friend, { ...desktop, reducedMotion });
      await page.evaluate(() => {
        window.runs = [];
        const start = document.startViewTransition.bind(document);
        document.startViewTransition = (change) => {
          const began = performance.now();
          const run = { ms: 0, groups: [] };
          window.runs.push(run);
          const t = start(change);
          t.ready.then(() => { run.groups = document.getAnimations().map((a) => a.effect.pseudoElement).filter(Boolean); run.length = Math.max(...document.getAnimations().filter((a) => a.effect.pseudoElement).map((a) => a.effect.getComputedTiming().endTime)); }, () => {});
          t.finished.then(() => { run.ms = performance.now() - began; });
          return t;
        };
      });
      const picture = card(page, id).locator('.post-picture.is-ready');
      const viewer = page.locator('.media-viewer');
      await picture.click();
      await viewer.waitFor();
      await page.waitForTimeout(500);
      await viewer.locator('img').evaluate((img) => img.complete && img.naturalWidth === 800);
      await page.keyboard.press('Escape');
      await viewer.waitFor({ state: 'detached' });
      await page.waitForTimeout(500);
      assert.equal(await page.evaluate(() => document.activeElement?.className.includes('post-picture')), true, 'the focus is back on the photo');
      const runs = await page.evaluate(() => window.runs);
      if (reducedMotion === 'reduce') assert.equal(runs.length, 0);
      else {
        assert.equal(runs.length, 2);
        for (const run of runs) {
          assert.ok(run.groups.includes('::view-transition-group(opened-photo)'), run.groups.join());
          assert.ok(run.length < 300, `it takes ${run.length} ms`);
        }
        // Opened and closed straight away: the page answers during the movement.
        await picture.click();
        await page.keyboard.press('Escape');
        await viewer.waitFor({ state: 'detached', timeout: 1000 });
        await card(page, id).getByRole('button', { name: 'Like', exact: true }).click({ timeout: 1000 });
        await card(page, id).getByRole('button', { name: 'Unlike', exact: true }).waitFor();
        await page.waitForTimeout(400);
        assert.equal(await page.evaluate(() => [...document.querySelectorAll('[style*="view-transition-name"]')].length), 0);
      }
      await page.context().close();
    }
  });

  /** A finger on the screen: goes through the points in order, `pace` ms apart, and lifts after resting for `rest` ms. */
  const finger = async (page, points, { pace = 16, rest = 0, lift = true } = {}) => {
    const cdp = await page.context().newCDPSession(page);
    const send = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p[0], y: p[1] }] : [] });
    await send('touchStart', points[0]);
    for (const p of points.slice(1)) { await page.waitForTimeout(pace); await send('touchMove', p); }
    if (rest) await page.waitForTimeout(rest);
    if (lift) await send('touchEnd');
    return { move: (p) => send('touchMove', p), lift: () => send('touchEnd') };
  };
  const line = (x, from, to, steps = 8) => Array.from({ length: steps + 1 }, (_, i) => [x, from + ((to - from) * i) / steps]);
  const gone = (at) => at.waitFor({ state: 'detached', timeout: 1500 });
  await check('sheets: pulled down with a finger they close, otherwise they go back; scrolling inside still works', async () => {
    const post = await makePost(author, `Sheet ${mark}`);
    sql(`insert into public.post_comments (post_id, user_id, content, created_at) select '${post}', '${friend.id}', 'Comment ' || n, now() - (31 - n) * interval '1 minute' from generate_series(1, 30) n`);
    for (const reducedMotion of ['no-preference', 'reduce']) {
      const page = await open(author, { ...phone, reducedMotion });
      const top = (at) => at.evaluate((el) => Math.round(el.getBoundingClientRect().top));
      const settle = () => page.waitForTimeout(450);

      // Comments: a slow short pull goes back, a long one closes, and the finger has the sheet all the time.
      const comments = page.getByRole('dialog', { name: 'Comments' });
      const openComments = async () => { await card(page, post).getByRole('button', { name: /comments?$/i }).last().click(); await comments.getByText('Comment 30', { exact: true }).waitFor(); await settle(); };
      await openComments();
      const at = await top(comments);
      const held = await finger(page, line(195, at + 12, at + 132), { lift: false, rest: 200 });
      assert.ok(Math.abs((await top(comments)) - at - 120) <= 6, 'it stays under the finger');
      if (reducedMotion === 'no-preference') await shot(page, 'sheet-pulled');
      await held.lift();
      await settle();
      assert.equal(await top(comments), at, 'not far enough: back');
      await finger(page, line(195, at + 12, at + 480, 12), { rest: 200 });
      await gone(comments);
      // A flick.
      await openComments();
      await finger(page, line(195, at + 12, at + 190, 3), { pace: 5 });
      await gone(comments);
      // The list scrolls, and only from its very top the sheet follows.
      await openComments();
      const list = comments.locator('.comments-scroll');
      await finger(page, line(195, at + 400, at + 150), { rest: 160 });
      await page.waitForTimeout(200);
      assert.ok((await list.evaluate((el) => el.scrollTop)) > 100, 'scrolled');
      await finger(page, line(195, at + 200, at + 260), { rest: 200 });
      assert.equal(await top(comments), at, 'scrolling back up does not move the sheet');
      await list.evaluate((el) => { el.scrollTop = 0; });
      await finger(page, line(195, at + 150, at + 600, 12), { rest: 200 });
      await gone(comments);

      // The menu of a post and the dialog that it opens, both with their own way to close too.
      await card(page, post).getByRole('button', { name: 'Post options' }).click();
      const menu = page.getByRole('menu', { name: 'Post options' });
      await menu.waitFor();
      await settle();
      const menuAt = await top(menu);
      await finger(page, line(195, menuAt + 8, menuAt + 300, 12), { rest: 200 });
      await gone(menu);
      await card(page, post).getByRole('button', { name: 'Post options' }).click();
      await page.getByRole('menuitem', { name: 'Delete post' }).click();
      const dialog = page.getByRole('dialog', { name: 'Delete this post?' });
      await dialog.waitFor();
      await settle();
      await dialog.getByRole('button', { name: 'Close' }).waitFor();
      if (reducedMotion === 'no-preference') await shot(page, 'sheet-dialog');
      const dialogAt = await top(dialog);
      await finger(page, line(195, dialogAt + 20, dialogAt + 200, 10), { rest: 200 });
      await gone(dialog);
      assert.equal(exists('posts', post), '1');
      await page.context().close();
    }
  });
  await check('interrupted: a sheet can be caught while it opens, goes back or leaves', async () => {
    const post = postId(`Sheet ${mark}`);
    const page = await open(author, phone);
    const comments = page.getByRole('dialog', { name: 'Comments' });
    const top = () => comments.evaluate((el) => Math.round(el.getBoundingClientRect().top));
    const button = card(page, post).getByRole('button', { name: /comments?$/i }).last();
    await button.click();
    await comments.waitFor();
    await page.waitForTimeout(500);
    const rest = await top();
    // While it leaves after a flick, a finger stops it and puts it back.
    await page.evaluate(() => { const real = window.setTimeout; window.setTimeout = (fn, ms, ...a) => real(fn, ms > 100 && ms < 300 ? ms * 8 : ms, ...a); });
    await page.addStyleTag({ content: '.comments-panel { transition-duration: 1600ms !important; animation-duration: 1600ms !important; }' });
    await finger(page, line(195, rest + 12, rest + 190, 3), { pace: 5 });
    await page.waitForTimeout(150);
    const caught = await finger(page, [[330, 700], [330, 690]], { lift: false });
    const a = await top();
    await page.waitForTimeout(200);
    assert.ok(a > rest && Math.abs((await top()) - a) <= 1, 'it stands still under the finger');
    for (let y = 690; y >= 690 - (a - rest); y -= 30) await caught.move([330, y]);
    await page.waitForTimeout(120);
    await caught.lift();
    await page.waitForTimeout(1900);
    assert.equal(await top(), rest, 'still open and back in place');
    // And while it opens.
    await page.keyboard.press('Escape');
    await comments.waitFor({ state: 'detached' });
    await button.click();
    await comments.waitFor();
    const early = await finger(page, [[330, 800], [330, 803]], { lift: false });
    const b = await top();
    await page.waitForTimeout(200);
    assert.ok(Math.abs((await top()) - b) <= 4, 'stopped on its way in');
    await early.lift();
    await page.waitForTimeout(1900);
    assert.equal(await top(), rest, 'only touched, so it goes on opening');
    await comments.getByRole('button', { name: 'Close comments' }).click();
    await comments.waitFor({ state: 'detached' });
    await page.context().close();
  });

  await check('fingers: small controls can be touched on 44px, and none covers another', async () => {
    const page = await open(author, phone);
    await makePost(author, `Touch ${mark}`);
    const small = ['.sidebar-toggle-btn', '.header-action-btn', '.chat-self', '.chat-filters button', '.updates-add', '.topic-filter-more', '.post-topic', '.cover-nav-btn', '.profile-btn', '.stat-pill-btn', '.profile-tab-button', '.search-mode-tab', '.see-all-link', '.search-input-field', '.domains-search-input', '.bottom-nav .nav-item'];
    const met = new Set();
    for (const path of ['/', '/messages', '/profile', '/search', '/domains']) {
      await page.goto(WEB + path);
      await page.waitForTimeout(2500);
      // The tabs of a profile begin below the first screen.
      if (path === '/profile') await page.locator('.profile-tabs-header-bar').evaluate((el) => el.scrollIntoView({ block: 'center' }));
      const result = await page.evaluate((selectors) => {
        const seen = [], wrong = [];
        for (const selector of selectors) for (const el of document.querySelectorAll(selector)) {
          const r = el.getBoundingClientRect();
          const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
          if (!r.width || x < 24 || x > innerWidth - 24 || y < 24 || (!selector.includes('nav-item') && y > innerHeight - 110)) continue; // the bar at the bottom lies over the page
          const owner = (dx, dy) => el.contains(document.elementFromPoint(x + dx, y + dy));
          if (!owner(0, 0)) { if (!document.elementFromPoint(x, y)?.closest('.storage-notice, .bottom-nav')) wrong.push(`${selector} "${el.textContent.trim().slice(0, 20)}" is covered by ${document.elementFromPoint(x, y)?.className}`); continue; }
          // How far from the middle the finger still meets it, up and down.
          let size = 1;
          for (const way of [-1, 1]) for (let d = 1; d <= 22 && owner(0, way * d); d++) size++;
          seen.push([selector, size, el.textContent.trim().slice(0, 20)]);
        }
        return { seen, wrong };
      }, small);
      assert.deepEqual(result.wrong, [], path);
      for (const [selector, size, text] of result.seen) { met.add(selector); assert.ok(size >= (selector === '.see-all-link' ? 32 : 41), `${path} ${selector} "${text}" can be touched on ${size}px`); }
    }
    for (const selector of ['.header-action-btn', '.chat-filters button', '.post-topic', '.profile-btn', '.profile-tab-button', '.search-mode-tab']) assert.ok(met.has(selector), `${selector} was measured`);
    await page.context().close();
  });
  await check('notch: nothing to press lies under it, upright and on its side', async () => {
    const page = await open(author, phone);
    const cdp = await page.context().newCDPSession(page);
    const under = (top, side) => page.evaluate(([t, s]) => [...document.querySelectorAll('button, a[href], input')].filter((el) => {
      const r = el.getBoundingClientRect();
      if (!r.width || getComputedStyle(el).visibility === 'hidden' || el.closest('.sinc-skip-link, [inert]') || r.bottom <= 0 || r.top >= innerHeight) return false;
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return el.contains(hit) && (r.top < t - 1 || (s > 0 && ((r.left < s - 1 && r.right > 0) || (r.right > innerWidth - s + 1 && r.left < innerWidth - s))));
    }).map((el) => `${el.getAttribute('aria-label') || el.textContent.trim().slice(0, 30)} at ${Math.round(el.getBoundingClientRect().left)},${Math.round(el.getBoundingClientRect().top)}`), [top, side]);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, bottom: 34, left: 0, right: 0 } });
    for (const path of ['/', '/messages', '/profile', '/search', '/privacy-policy']) {
      await page.goto(WEB + path);
      await page.waitForTimeout(1500);
      assert.deepEqual(await under(59, 0), [], path);
    }
    await page.goto(WEB);
    await page.getByRole('button', { name: 'Search SINC' }).click();
    await page.getByRole('dialog', { name: 'Command palette' }).waitFor();
    await page.waitForTimeout(300);
    assert.deepEqual(await under(59, 0), [], 'search');
    await shot(page, 'notch-search');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Create update' }).first().click();
    await page.waitForTimeout(700);
    assert.deepEqual(await under(59, 0), [], 'new update');
    await shot(page, 'notch-update');
    await page.setViewportSize({ width: 844, height: 390 });
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, bottom: 21, left: 59, right: 59 } });
    for (const path of ['/', '/messages', '/profile']) {
      await page.goto(WEB + path);
      await page.waitForTimeout(1500);
      assert.deepEqual(await under(0, 59), [], `${path} on its side`);
    }
    await shot(page, 'notch-side');
    const guest = await browser.newPage(phone);
    const cdp2 = await guest.context().newCDPSession(guest);
    await cdp2.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, bottom: 34, left: 0, right: 0 } });
    await guest.goto(`${WEB}/login`);
    await guest.locator('#email').waitFor();
    await shot(guest, 'notch-login');
    assert.ok((await guest.locator('a, button, img').evaluateAll((all) => Math.min(...all.map((el) => el.getBoundingClientRect()).filter((r) => r.width && r.bottom > 0).map((r) => r.top)))) >= 58);
    await guest.close();
    await page.context().close();
  });

  await check('text: figures are equally wide, headlines are balanced, and corners are continuous without touching pills', async () => {
    const page = await open(author, desktop);
    let corners = 0;
    for (const [path, numbers] of [['/', ['time', '.trending-post-count']], ['/profile', ['.stat-number', '.profile-tab-counter']], ['/domains', ['.filter-pill']]]) {
      await page.goto(WEB + path);
      await page.waitForTimeout(2000);
      const r = await page.evaluate((selectors) => ({
        // The same element, once with narrow and once with wide figures.
        widths: selectors.map((s) => {
          const copy = document.querySelector(s).cloneNode();
          copy.style.cssText = 'position:absolute;min-width:0;width:auto;padding:0';
          document.querySelector(s).after(copy);
          const all = ['1111', '0000', '8888'].map((text) => { copy.textContent = text; return copy.getBoundingClientRect().width; });
          copy.remove();
          return [s, ...all];
        }),
        plain: [...document.querySelectorAll('h1, h2, h3, h4')].filter((h) => h.offsetWidth && getComputedStyle(h).textWrapStyle !== 'balance').map((h) => h.textContent),
        squircles: [...document.querySelectorAll('*')].filter((el) => getComputedStyle(el).cornerTopLeftShape === 'superellipse(2)' && el.offsetWidth).map((el) => [el.className, parseFloat(getComputedStyle(el).borderTopLeftRadius), el.offsetHeight]),
        text: [document.documentElement.scrollWidth, innerWidth],
      }), numbers);
      for (const [s, a, b, c] of r.widths) assert.ok(a > 0 && Math.abs(a - b) < 0.1 && Math.abs(a - c) < 0.1, `${s}: ${a} ${b} ${c}`);
      assert.deepEqual(r.plain, []);
      for (const [name, radius, height] of r.squircles) assert.ok(radius < height / 2 - 1, `${name} is a pill: ${radius} of ${height}`);
      corners += r.squircles.length;
    }
    assert.ok(corners > 3, `${corners} continuous corners`);
    await shot(page, 'corners');
    await page.goto(WEB);
    await page.waitForTimeout(1500);
    await shot(page, 'corners-feed');
    await page.context().close();
  });

  // The server stores the row, but its answer never arrives. With `blind`, nothing can be looked up afterwards either.
  const loseAnswer = async (page, table, { blind }) => {
    let lost = 0;
    const at = new RegExp(`/rest/v1/${table}\\?`);
    await page.route(at, async (route) => {
      const method = route.request().method();
      if (method === 'POST') { await route.fetch(); lost++; return route.abort(); }
      return blind && method === 'GET' && / id=eq\./.test(route.request().url().replace(/[?&]/g, ' ')) ? route.abort() : route.continue();
    });
    return { times: () => lost, over: () => page.unroute(at) };
  };
  const files = (bucket, id) => Number(sql(`select count(*) from storage.objects where bucket_id = '${bucket}' and name like '%/${id}/%'`));
  const expected = () => errors.splice(0, errors.length, ...errors.filter((e) => !/Failed to fetch|ERR_FAILED|INSERT failed|Storage upload error|Publish error|Send error|create update|Supabase insert error|save failed|23505|409/.test(e)));

  await check('retries: a post whose answer was lost is stored once, with its photo', async () => {
    const page = await open(author, desktop);
    const text = `Once ${mark}`;
    const form = await withPhoto(page, text);
    const line = await loseAnswer(page, 'posts', { blind: true });
    await form.getByRole('button', { name: 'Post', exact: true }).click();
    await form.getByText('The connection was lost. Your post is still here: try again.').waitFor();
    assert.equal(line.times(), 1);
    const id = postId(text);
    assert.match(id, /^[0-9a-f-]{36}$/, 'stored by the first try');
    assert.equal(files('post-media', id), 1, 'its photo is not thrown away');
    // Still no connection: a second failing try must not take the photo away either.
    await page.route(/\/storage\/v1\/object\/post-media/, (route) => route.abort());
    await form.getByRole('button', { name: 'Post', exact: true }).click();
    await form.getByText(/could not be uploaded/).waitFor();
    assert.equal(files('post-media', id), 1);
    await page.unroute(/\/storage\/v1\/object\/post-media/);
    await line.over();
    await form.getByRole('button', { name: 'Post', exact: true }).click();
    await toast(page, 'Post published').waitFor();
    assert.equal(postId(text), id, 'one post, the first one');
    assert.equal(files('post-media', id), 1);
    await until(() => card(page, id).locator('.post-media-box img, img.post-media-img, .post-media img').first().evaluate((img) => img.naturalWidth > 0).catch(() => false), true);
    // The same words again are a new post.
    const again = await compose(page, text);
    await chooseTopic(again, 'Tech');
    await again.getByRole('button', { name: 'Post', exact: true }).click();
    await until(() => sql(`select count(*) from public.posts where content = '${text}'`), '2');
    expected();
    await page.context().close();
  });
  await check('retries: when the stored post can be found, nobody notices; a refused one leaves no files', async () => {
    const page = await open(author, desktop);
    const text = `Found ${mark}`;
    const form = await withPhoto(page, text);
    const line = await loseAnswer(page, 'posts', { blind: false });
    await form.getByRole('button', { name: 'Post', exact: true }).click();
    await toast(page, 'Post published').waitFor();
    assert.equal(line.times(), 1);
    await line.over();
    assert.equal(sql(`select count(*) from public.posts where content = '${text}'`), '1');
    const kept = files('post-media', author.id);
    const refused = await withPhoto(page, `Refused ${mark}`);
    await page.route(/\/rest\/v1\/posts\?/, (route) => (route.request().method() === 'POST' ? route.fulfill({ status: 400, contentType: 'application/json', body: '{"code":"23514","message":"Refused for this test"}' }) : route.continue()));
    await refused.getByRole('button', { name: 'Post', exact: true }).click();
    await refused.getByText('Refused for this test').waitFor();
    await until(() => files('post-media', author.id), kept);
    expected();
    await page.context().close();
  });
  await check('retries: a comment and a 24-hour update are stored once', async () => {
    const post = await makePost(author, `Comment on ${mark}`);
    const page = await open(author, desktop, `/post/${post}`);
    const words = `Only once ${mark}`;
    const field = page.getByPlaceholder(/comment/i).first();
    await field.fill(words);
    let line = await loseAnswer(page, 'post_comments', { blind: true });
    await field.press('Enter');
    await page.getByText('Unable to post comment. Please try again.').waitFor();
    await line.over();
    const count = () => sql(`select count(*) from public.post_comments where post_id = '${post}'`);
    assert.equal(count(), '1');
    await until(() => field.inputValue(), words);
    await field.press('Enter');
    await until(() => field.inputValue(), '');
    await page.waitForTimeout(500);
    assert.equal(count(), '1');
    assert.equal(await page.getByText(words, { exact: true }).count(), 1);

    await page.goto(WEB);
    await page.getByRole('button', { name: 'Create update' }).first().click();
    const creator = page.getByRole('dialog');
    await creator.locator('input[type=file]').first().setInputFiles(await photo(page, 'story.png', 600, 900));
    await creator.getByRole('button', { name: 'Next', exact: true }).click();
    await creator.getByRole('textbox').last().fill(`Story ${mark}`);
    await chooseTopic(creator, 'Tech');
    line = await loseAnswer(page, 'updates', { blind: true });
    await creator.getByRole('button', { name: 'Publish Update' }).click();
    await creator.getByText('The connection was lost. Your update is still here: try again.').waitFor();
    const id = sql(`select id from public.updates where content = 'Story ${mark}'`);
    assert.match(id, /^[0-9a-f-]{36}$/);
    assert.equal(files('updates-media', id), 1, 'its photo is not thrown away');
    await line.over();
    await creator.getByRole('button', { name: 'Publish Update' }).click();
    await toast(page, 'Your update is published').waitFor();
    assert.equal(sql(`select id from public.updates where content = 'Story ${mark}'`), id);
    assert.equal(files('updates-media', id), 1);
    expected();
    await page.context().close();
  });
  await check('retries: a profile entry sent again after a lost answer is one entry, with the last words', async () => {
    const page = await open(author, desktop, '/profile/projects');
    await page.getByRole('button', { name: /Add.*Project/i }).first().click();
    const title = () => page.getByPlaceholder('e.g. Distributed Task Engine');
    await title().fill(`Entry ${mark}`);
    await page.getByPlaceholder(/Briefly describe what this project does/).fill('What it is about.');
    const line = await loseAnswer(page, 'profile_projects', { blind: true });
    const save = () => page.locator('form button[type=submit]').click();
    await save();
    await until(() => title().inputValue().catch(() => ''), `Entry ${mark}`);
    await until(() => sql(`select count(*) from public.profile_projects where user_id = '${author.id}'`), '1');
    await line.over();
    await title().fill(`Entry changed ${mark}`);
    await save();
    await until(() => sql(`select string_agg(title, ',') from public.profile_projects where user_id = '${author.id}'`), `Entry changed ${mark}`);
    await page.getByText(`Entry changed ${mark}`).first().waitFor();
    expected();
    await page.context().close();
  });

  await check('undo: a post that cannot be deleted while the page is left keeps its photo', async () => {
    const page = await open(author, desktop);
    const leave = (state) => page.evaluate((to) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => to }); document.dispatchEvent(new Event('visibilitychange')); }, state);
    const text = `Keeps its photo ${mark}`;
    const form = await withPhoto(page, text);
    await form.getByRole('button', { name: 'Post', exact: true }).click();
    await toast(page, 'Post published').waitFor();
    const id = postId(text);
    const refuse = (route) => (route.request().method() === 'DELETE' ? route.fulfill({ status: 500, body: '{}' }) : route.continue());
    await page.route(/\/rest\/v1\/posts\?/, refuse);
    await deletePost(page, id);
    await leave('hidden');
    await card(page, id).waitFor();
    await page.waitForTimeout(1000);
    assert.equal(exists('posts', id), '1');
    assert.equal(files('post-media', id), 1, 'the photo is still there');
    await page.unroute(/\/rest\/v1\/posts\?/, refuse);
    await leave('visible');
    await deletePost(page, id);
    await leave('hidden');
    await until(() => [exists('posts', id), files('post-media', id)], ['0', 0]);
    errors.splice(0, errors.length, ...errors.filter((e) => !/deleteLater|500/.test(e)));
    await page.context().close();
  });
  await check('sheets: a second finger lets go of the sheet, which goes back and can be pulled again', async () => {
    const post = await makePost(author, `Two fingers ${mark}`);
    for (const reducedMotion of ['no-preference', 'reduce']) {
      const page = await open(author, { ...phone, reducedMotion });
      const comments = page.getByRole('dialog', { name: 'Comments' });
      await card(page, post).getByRole('button', { name: /comments?$/i }).last().click();
      await comments.waitFor();
      await page.waitForTimeout(450);
      const top = () => comments.evaluate((el) => Math.round(el.getBoundingClientRect().top));
      const at = await top();
      const cdp = await page.context().newCDPSession(page);
      const send = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y, id]) => ({ x, y, id })) });
      await send('touchStart', [195, at + 12, 0]);
      for (const y of [40, 80, 120]) { await page.waitForTimeout(16); await send('touchMove', [195, at + 12 + y, 0]); }
      assert.ok((await top()) > at + 80, 'pulled');
      await send('touchStart', [195, at + 132, 0], [300, at + 300, 1]);
      await send('touchMove', [195, at + 140, 0], [300, at + 310, 1]);
      await send('touchEnd');
      await page.waitForTimeout(450);
      assert.equal(await top(), at, 'back in its place');
      await finger(page, line(195, at + 12, at + 480, 12), { rest: 200 });
      await gone(comments);
      await page.context().close();
    }
  });

  await check('undo: a profile entry takes its progress updates along, also when the page is left right away', async () => {
    const page = await open(author, desktop);
    const [gone, kept] = [randomUUID(), randomUUID()];
    sql(`insert into public.profile_projects (id, user_id, title) values ('${gone}', '${author.id}', 'Goes ${mark}'), ('${kept}', '${author.id}', 'Stays ${mark}');
      insert into public.profile_item_updates (user_id, item_type, item_id, content) values ('${author.id}', 'project', '${gone}', 'One'), ('${author.id}', 'project', '${kept}', 'Two')`);
    const updates = (id) => sql(`select count(*) from public.profile_item_updates where item_id = '${id}'`);
    await page.goto(`${WEB}/profile/projects`);
    await page.getByText(`Goes ${mark}`).first().waitFor();
    await page.getByRole('button', { name: new RegExp(`Delete.*Goes ${mark}`) }).first().click();
    await page.getByRole('button', { name: 'Delete Project', exact: true }).last().click();
    await toast(page, 'Project deleted').waitFor();
    assert.equal(updates(gone), '1', 'it can still be undone');
    await page.goto(`${WEB}/privacy-policy`);
    await until(() => [exists('profile_projects', gone), updates(gone), updates(kept)], ['0', '0', '1']);
    await page.context().close();
  });

  await check('progress updates: written, shown, edited and seen by another member', async () => {
    const page = await open(author, desktop);
    const entry = randomUUID();
    sql(`insert into public.profile_projects (id, user_id, title) values ('${entry}', '${author.id}', 'Progress ${mark}')`);
    const stored = () => sql(`select coalesce(string_agg(title || '/' || content || '/' || status || '/' || (updated_at > created_at), ';'), '') from public.profile_item_updates where item_id = '${entry}'`);
    await page.goto(`${WEB}/profile/projects`);
    const card = page.locator('div').filter({ hasText: `Progress ${mark}` }).filter({ hasText: 'No updates yet.' }).last();
    await card.getByRole('button', { name: /Add.*Update/ }).first().click();
    const form = page.locator('.modal-content');
    await form.locator('input[type=text]').fill('First step');
    await form.locator('textarea').fill('Plans are ready');
    await form.locator('select').selectOption('Planned');
    await form.getByRole('button', { name: 'Add Update' }).click();
    await form.waitFor({ state: 'detached' });
    assert.equal(stored(), 'First step/Plans are ready/Planned/false');
    await page.getByText('First step').first().waitFor();

    await page.getByRole('button', { name: 'View All Updates (1)' }).first().click();
    const list = page.locator('.item-updates-page');
    await list.getByText('Planned', { exact: true }).waitFor();
    await list.getByRole('button', { name: /Edit/ }).click();
    await form.locator('textarea').fill('It is finished');
    await form.locator('select').selectOption('Completed');
    await form.getByRole('button', { name: 'Save Changes' }).click();
    await form.waitFor({ state: 'detached' });
    await list.getByText('Completed', { exact: true }).waitFor();
    await list.getByText('It is finished').waitFor();
    assert.equal(stored(), 'First step/It is finished/Completed/true');
    await page.context().close();

    const visit = await open(friend, phone);
    await visit.goto(`${WEB}/profile/${author.id}`);
    await visit.getByRole('tab', { name: /Projects/ }).click();
    await visit.getByRole('button', { name: 'View All Updates (1)' }).first().click();
    const seen = visit.locator('.item-updates-page');
    await seen.getByText('It is finished').waitFor();
    await shot(visit, 'progress-friend');
    assert.equal(await seen.getByRole('button', { name: /Edit|Delete|Add/ }).count(), 0, 'only its owner can change it');
    assert.equal(await visit.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, 'fits the screen');
    await visit.context().close();
    sql(`delete from public.profile_projects where id = '${entry}'`);
  });
} finally {
  await browser.close();
  cleanUp(people);
}
// Other suites count what is there.
sql(`delete from public.updates where user_id = '${author.id}'; delete from public.profile_projects where user_id = '${author.id}'`);
if (errors.length) console.log(`Errors on the pages:\n${[...new Set(errors)].join('\n')}`);
process.exit(all.done() || errors.length ? 1 : 0);
