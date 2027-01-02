// Videos in the feed and the Reels view: playing, sound, moving on, comments, and coming back, against the LOCAL stack.
// Usage: node scripts/web-local.mjs build && node scripts/web-local.mjs start, then: node tests/e2e/reels.mjs
// (CHROMIUM=<path> uses an installed browser, SHOTS=<folder> saves screenshots)
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { checker, member, sql, tooWide, WEB } from './admin-people.mjs';
import { cleanUp, makePost, opener, until } from './reel-people.mjs';

const { check, done } = checker();
const [author, viewer] = await Promise.all([member('qa_reels_author', 'Ines Moreau'), member('qa_reels_viewer', 'Tomas Berg')]);
cleanUp([author, viewer]);
const mark = randomUUID().slice(0, 8);
const words = 'A longer caption that says what can be seen here, and a little more than that, so that it needs to be folded until someone wants to read all of it. ';
const ids = [];
for (const [i, [text, video]] of [[`Newest ${mark} #sinctest by @qa_reels_author ${words}${words}`, 'reel'], [`Words between ${mark}`], [`Second ${mark}`, 'long'], [`Third ${mark}`, 'reel'], [`More words ${mark}`], [`Fourth ${mark}`, 'reel']].entries())
  ids.push(await makePost(author, text, { video, minutesAgo: i / 100 })); // close together, so nobody else's video comes between
const [newest, , second, third, , fourth] = ids;

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const errors = [];
const open = opener(browser, errors);
const shot = (page, name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
const desktop = { viewport: { width: 1280, height: 900 } };
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const card = (page, id) => page.locator(`.feed-post-card[data-post-id="${id}"]`);
const into = (page, id) => card(page, id).locator('.reel').evaluate((el) => el.scrollIntoView({ block: 'center' }));
/** The posts whose video is running. */
const playing = (page) => page.evaluate(() => [...document.querySelectorAll('video')].filter((v) => !v.paused).map((v) => v.closest('[data-post-id]')?.dataset.postId ?? v.closest('article')?.getAttribute('aria-label') ?? '?'));
const reel = (page) => page.getByRole('dialog', { name: 'Reels' });
const slide = (page) => reel(page).locator('.reels-slide:not([inert])');
const caption = (page, text) => slide(page).locator('.reels-words').filter({ hasText: text }).waitFor();
const scrolled = (page) => page.evaluate(() => Math.round(document.querySelector('.sinc-viewport-scroll-area').scrollTop));

try {
  const page = await open(viewer, desktop);
  await check('a video stands upright in its card, without the browser controls', async () => {
    await into(page, newest);
    const frame = card(page, newest).locator('.reel');
    const box = await frame.boundingBox();
    assert.ok(Math.abs(box.width / box.height - 9 / 16) < 0.01, `${box.width} by ${box.height}`);
    assert.ok(box.height <= 900, 'taller than the window');
    assert.equal(await page.locator('video[controls]').count(), 0);
    assert.equal(await frame.locator('input, progress, [role=slider], time').count(), 0);
  });
  await check('it starts by itself, without sound, and pauses when it leaves the screen', async () => {
    await until(() => playing(page), [newest], 'playing');
    assert.equal(await card(page, newest).locator('video').evaluate((v) => v.muted), true);
    await into(page, second);
    await until(() => playing(page), [second], 'playing');
    await page.locator('.sinc-viewport-scroll-area').evaluate((el) => el.scrollTo(0, 0));
    await until(() => playing(page), [], 'playing');
  });
  await check('never two at once while scrolling through', async () => {
    let most = 0;
    for (const id of [newest, second, third, fourth, third, newest]) {
      await into(page, id);
      for (let i = 0; i < 6; i++) {
        most = Math.max(most, (await playing(page)).length);
        await page.waitForTimeout(50);
      }
    }
    assert.equal(most, 1);
  });
  await check('a click pauses and shows it, another goes on', async () => {
    await until(() => playing(page), [newest], 'playing');
    const c = card(page, newest);
    await c.getByRole('button', { name: /^Pause the video/ }).click();
    await c.locator('.reel-play').waitFor();
    assert.deepEqual(await playing(page), []);
    await page.waitForTimeout(600);
    assert.deepEqual(await playing(page), [], 'it started again by itself');
    await shot(page, 'reel-card-paused');
    await c.getByRole('button', { name: /^Play the video/ }).click();
    await until(() => playing(page), [newest], 'playing');
    await c.locator('.reel-play').waitFor({ state: 'detached' });
  });
  await check('the buttons fade away and come back', async () => {
    const c = card(page, newest).locator('.reel-controls');
    await page.mouse.move(5, 5);
    await page.evaluate(() => document.activeElement.blur());
    await until(() => c.evaluate((el) => getComputedStyle(el).opacity), '0', 'opacity');
    await card(page, newest).locator('.reel').hover();
    await until(() => c.evaluate((el) => getComputedStyle(el).opacity), '1', 'opacity');
  });
  await check('sound is one choice for all videos', async () => {
    await card(page, newest).getByRole('button', { name: 'Turn sound on' }).click();
    assert.equal(await card(page, newest).locator('video').evaluate((v) => v.muted), false);
    await into(page, second);
    await until(() => playing(page), [second], 'playing');
    assert.equal(await card(page, second).locator('video').evaluate((v) => v.muted), false);
    await card(page, second).locator('.reel').hover();
    await card(page, second).getByRole('button', { name: 'Turn sound off' }).click();
  });
  await check('it pauses while the tab is hidden', async () => {
    const hide = (hidden) => page.evaluate((value) => { Object.defineProperty(document, 'hidden', { value, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, hidden);
    await hide(true);
    await until(() => playing(page), [], 'playing');
    await hide(false);
    await until(() => playing(page), [second], 'playing');
  });
  await check('a wide video is shown whole, on its own blurred picture', async () => {
    assert.equal(await card(page, second).locator('.reel > video').evaluate((v) => getComputedStyle(v).objectFit), 'contain');
    assert.equal(await card(page, newest).locator('.reel > video').evaluate((v) => getComputedStyle(v).objectFit), 'cover');
    assert.ok(await card(page, second).locator('.reel-backdrop').evaluate((c) => c.getContext('2d') && getComputedStyle(c).opacity === '1'));
    await shot(page, 'reel-card-wide');
  });
  await check('the caption folds, and its name and tag lead somewhere', async () => {
    await into(page, newest);
    const c = card(page, newest);
    await c.getByRole('button', { name: 'Show more' }).click();
    await c.getByRole('button', { name: 'Show less' }).click();
    await c.getByRole('button', { name: '#sinctest', exact: true }).click();
    await page.waitForURL(`${WEB}/search`);
    await until(() => page.getByRole('searchbox').or(page.locator('input[type=search], input[type=text]')).first().inputValue(), '#sinctest', 'the search');
    await page.goBack();
  });

  const view = async (p, size) => {
    await into(p, third);
    await until(() => playing(p), [third], 'playing');
    await card(p, third).locator('.reel').hover();
    await card(p, third).getByRole('button', { name: 'Watch full screen' }).click();
    await reel(p).waitFor();
    await caption(p, 'Third');
    await until(() => playing(p), ['Video by Ines Moreau'], 'playing');
    assert.equal(new URL(p.url()).pathname, `/reels/${third}`);
    await p.waitForTimeout(350);
    await shot(p, `reels-${size}`);
    return scrolled(p); // now, because a click may scroll the page first
  };
  await check('the whole screen view shows one video at a time and moves on with keys and buttons', async () => {
    const before = await view(page, 'desktop');
    assert.equal(await card(page, third).locator('video').evaluate((v) => v.paused), true, 'the one in the feed still plays');
    await page.keyboard.press('ArrowDown');
    await caption(page, 'Fourth');
    await until(() => new URL(page.url()).pathname, `/reels/${fourth}`, 'the address');
    await until(() => playing(page), ['Video by Ines Moreau'], 'playing');
    await reel(page).getByRole('button', { name: 'Previous video' }).click();
    await caption(page, 'Third');
    await page.waitForTimeout(500);
    await reel(page).locator('.reels-track').focus();
    await page.keyboard.press(' ');
    await until(() => playing(page), [], 'playing');
    await page.keyboard.press('Escape');
    await reel(page).waitFor({ state: 'detached' });
    assert.equal(new URL(page.url()).pathname, '/');
    assert.equal(await scrolled(page), before, 'the feed moved');
    await until(() => playing(page), [third], 'playing');
  });
  await check('comments open beside the video while it plays on', async () => {
    await view(page, 'desktop-again');
    await slide(page).getByRole('button', { name: 'Comment', exact: true }).click();
    const panel = page.getByRole('complementary', { name: 'Comments' });
    await panel.getByLabel('Write a comment').fill('Nice light');
    await page.keyboard.press('Enter');
    await until(() => sql(`select count(*) from public.post_comments where post_id = '${third}'`), '1', 'comments');
    await slide(page).getByRole('button', { name: '1 comment', exact: true }).waitFor();
    assert.equal((await playing(page)).length, 1);
    const [side, stage] = [await panel.boundingBox(), await slide(page).locator('.reels-stage').boundingBox()];
    assert.ok(side.x >= stage.x + stage.width, 'the panel covers the video');
    await shot(page, 'reels-comments-desktop');
    await panel.getByRole('button', { name: 'Close comments' }).click();
  });
  await check('likes and saves there show in the feed as well', async () => {
    await slide(page).getByRole('button', { name: 'Like', exact: true }).click();
    await slide(page).getByRole('button', { name: /^1 like/ }).waitFor();
    await until(() => sql(`select count(*) from public.post_likes where post_id = '${third}'`), '1', 'likes');
    await reel(page).getByRole('button', { name: 'Close Reels' }).click();
    await card(page, third).getByRole('button', { name: /^1 like/ }).waitFor();
    await card(page, third).getByRole('button', { name: 'Unlike', exact: true }).waitFor();
  });
  await check('back from a profile, the feed is where it was', async () => {
    await into(page, fourth);
    const before = await card(page, fourth).boundingBox();
    await card(page, fourth).getByRole('button', { name: 'Open the profile of Ines Moreau' }).click();
    await page.waitForURL(`**/profile/${author.id}`);
    await page.locator('.profile-posts-list').first().waitFor();
    await page.goBack();
    await card(page, fourth).waitFor();
    await page.waitForTimeout(1200); // the screen slides in
    const after = await card(page, fourth).boundingBox();
    assert.ok(Math.abs(after.y - before.y) < 5, `${before.y} became ${after.y}`);
  });
  await check('a post published meanwhile is offered without moving the feed', async () => {
    await into(page, fourth);
    const before = await card(page, fourth).boundingBox();
    await card(page, fourth).getByRole('button', { name: 'Open the profile of Ines Moreau' }).click();
    await page.waitForURL(`**/profile/${author.id}`);
    const late = [await makePost(author, `Meanwhile ${mark}`)];
    await page.goBack();
    await page.getByRole('button', { name: /new posts?$/ }).waitFor();
    await page.waitForTimeout(300);
    const back = await card(page, fourth).boundingBox();
    late.push(await makePost(author, `And another ${mark}`));
    await page.getByRole('button', { name: /^\d+ new posts$/ }).waitFor();
    sql(`delete from public.posts where id in (${late.map((id) => `'${id}'`).join()})`);
    assert.ok(Math.abs(back.y - before.y) < 5, `${before.y} became ${back.y}`);
  });
  await check('a video that does not load says so and can be tried again', async () => {
    const p = await open(viewer, desktop, `/post/${newest}`);
    await p.route('**/object/sign/post-media/**', (r) => (r.request().method() === 'GET' ? r.abort() : r.continue()));
    await p.goto(`${WEB}/post/${newest}`);
    await p.getByText('This video did not load.').waitFor();
    await p.unroute('**/object/sign/post-media/**');
    await p.getByRole('button', { name: 'Try again' }).click();
    await p.locator('.reel.is-ready').waitFor();
    await p.context().close();
  });
  await check('a slow one shows that it is loading', async () => {
    const p = await open(viewer, desktop, '/search');
    await p.route('**/object/sign/post-media/**', async (r) => { if (r.request().method() === 'GET') await new Promise((w) => setTimeout(w, 1500)); await r.continue().catch(() => {}); });
    await p.goto(`${WEB}/reels/${newest}`);
    await slide(p).locator('.reel[aria-busy=true] .reel-spinner').waitFor();
    await slide(p).locator('.reel.is-ready').waitFor();
    await p.context().close();
  });
  await check('with reduced motion nothing starts by itself', async () => {
    const p = await open(viewer, { ...desktop, reducedMotion: 'reduce' }, `/post/${newest}`);
    await p.locator('.reel.is-ready').waitFor();
    await p.waitForTimeout(600);
    assert.deepEqual(await playing(p), []);
    await p.getByRole('button', { name: /^Play the video/ }).click();
    await until(async () => (await playing(p)).length, 1, 'playing');
    await p.context().close();
  });
  await check('the menu opens Reels, and a link to a video that is gone starts with the newest', async () => {
    // Of everybody, not only of this test: other members may publish at the same time.
    const showsNewest = () => until(async () => {
      const shown = new URL(p.url()).pathname.split('/')[2];
      return shown !== gone && shown === sql('select id from public.posts where video_url is not null and not is_private and not only_me order by created_at desc, id desc limit 1');
    }, true, 'the newest video');
    const gone = randomUUID();
    const p = await open(viewer, desktop, `/reels/${gone}`);
    await reel(p).waitFor();
    await showsNewest();
    await reel(p).getByRole('button', { name: 'Close Reels' }).click();
    await reel(p).waitFor({ state: 'detached' });
    await p.getByRole('button', { name: 'Reels', exact: true }).first().click();
    await showsNewest();
    await p.goBack();
    await reel(p).waitFor({ state: 'detached' });
    await p.context().close();
  });

  for (const [name, options] of [['phone', phone], ['small phone', { ...phone, viewport: { width: 320, height: 568 } }], ['tablet', { ...phone, viewport: { width: 768, height: 1024 } }]])
    await check(`on a ${name}: full screen, swiping, a sheet for the comments, nothing sticks out`, async () => {
      const p = await open(viewer, options);
      const size = options.viewport;
      await into(p, third);
      await until(() => playing(p), [third], 'playing');
      assert.deepEqual(await tooWide(p), []);
      await shot(p, `reel-card-${size.width}`);
      await card(p, third).getByRole('button', { name: /^Pause the video/ }).tap();
      await until(() => playing(p), [], 'playing');
      await card(p, third).getByRole('button', { name: 'Watch full screen' }).tap();
      await caption(p, 'Third');
      const stage = await slide(p).boundingBox();
      assert.deepEqual([Math.round(stage.width), Math.round(stage.height)], [size.width, size.height]);
      await p.waitForTimeout(350);
      await shot(p, `reels-${size.width}`);
      assert.deepEqual(await tooWide(p), []);
      for (const b of await slide(p).locator('.reels-act').all()) assert.ok((await b.boundingBox()).width >= 44);
      await reel(p).locator('.reels-track').evaluate((el) => el.scrollBy({ top: el.clientHeight * 0.7, behavior: 'smooth' }));
      await caption(p, 'Fourth');
      await until(() => reel(p).locator('.reels-track').evaluate((el) => (el.scrollTop / el.clientHeight) % 1 < 0.01), true, 'at rest');
      await until(async () => (await playing(p)).length, 1, 'playing');
      await slide(p).getByRole('button', { name: /comment/i }).tap();
      const sheet = p.getByRole('dialog', { name: 'Comments' });
      await sheet.waitFor();
      await p.waitForTimeout(300);
      const s = await sheet.boundingBox();
      assert.ok(Math.round(s.y + s.height) === size.height, 'the sheet does not reach the bottom');
      if (size.width < 640) assert.equal(Math.round(s.width), size.width);
      await shot(p, `reels-comments-${size.width}`);
      assert.deepEqual(await tooWide(p), []);
      await sheet.getByRole('button', { name: 'Close comments' }).tap();
      await reel(p).getByRole('button', { name: 'Close Reels' }).tap();
      await card(p, third).waitFor();
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await p.context().close();
    });
  await check('no errors on any page', () => assert.deepEqual(errors, []));
} finally {
  await browser.close();
  cleanUp([author, viewer]);
}
process.exit(done() ? 1 : 0);
