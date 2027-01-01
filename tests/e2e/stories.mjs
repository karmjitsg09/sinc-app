// Updates: the tray, the creator (photo, video, text), editing, choosing a topic, publishing and watching, against the LOCAL stack.
// Usage: node scripts/web-local.mjs build && node scripts/web-local.mjs start, then: node tests/e2e/stories.mjs
// (CHROMIUM=<path> uses an installed browser, SHOTS=<folder> saves screenshots)
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { checker, chooseTopic, member, openAs, service, signedIn, sql, tooWide, WEB } from './admin-people.mjs';

const { check, done } = checker();
const [maker, viewer] = await Promise.all([member('qa_story_maker', 'Ines Moreau'), member('qa_story_viewer', 'Tomas Reyes')]);
const both = `('${maker.id}', '${viewer.id}')`;
const cleanUp = async () => {
  const files = sql(`select name from storage.objects where bucket_id = 'updates-media' and name like 'updates/${maker.id}/%'`).split('\n').filter(Boolean);
  if (files.length) await service.storage.from('updates-media').remove(files);
  sql(`update public.profiles set community_terms_accepted_at = now(), is_private = false where id in ${both}; delete from public.updates where user_id in ${both};`);
};
await cleanUp();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const mark = randomUUID().slice(0, 8);
const errors = [];
const open = async (person, options = {}) => {
  const context = await openAs(browser, await signedIn(person), { viewport: { width: 1280, height: 860 }, ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text().slice(0, 300)));
  await page.goto(WEB);
  await page.locator('.story-tray[aria-busy=false]').waitFor();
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
const shot = async (page, name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
const story = (text) => sql(`select id || '|' || category_id || '|' || media_type || '|' || coalesce(media_url, '') from public.updates where user_id = '${maker.id}' and content like '${text} ${mark}%'`);
const count = () => sql(`select count(*) from public.updates where user_id = '${maker.id}'`);

try {
  const page = await open(maker);
  const creator = page.getByRole('dialog', { name: /New update|Edit photos?|Review and publish/ });
  const start = () => page.getByRole('button', { name: 'Create update' }).click();
  const file = page.getByTestId('story-file');
  const publish = creator.getByRole('button', { name: 'Publish Update' });
  const discard = async () => {
    await creator.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: 'Discard' }).click();
    await creator.waitFor({ state: 'detached' });
  };
  // Left half red, right half blue, so turning and moving can be seen in the finished picture.
  const painter = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  await painter.setContent('<body style="margin:0;height:100vh;background:linear-gradient(90deg, rgb(220,40,40) 50%, rgb(40,80,220) 50%)">');
  const photo = { name: 'photo.png', mimeType: 'image/png', buffer: await painter.screenshot() };
  await painter.close();
  const clip = async (ms) => ({
    name: 'clip.webm',
    mimeType: 'video/webm',
    buffer: Buffer.from(await page.evaluate(async (time) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 180, height: 320 });
      const draw = canvas.getContext('2d');
      const recorder = new MediaRecorder(canvas.captureStream(15), { mimeType: 'video/webm' });
      const parts = [];
      recorder.ondataavailable = (e) => parts.push(e.data);
      recorder.start();
      for (let i = 0; i < time / 60; i++) { draw.fillStyle = i % 2 ? 'navy' : 'teal'; draw.fillRect(0, 0, 180, 320); await new Promise((r) => setTimeout(r, 60)); }
      await new Promise((r) => { recorder.onstop = r; recorder.stop(); });
      return [...new Uint8Array(await new Blob(parts).arrayBuffer())];
    }, ms)),
  });
  /** Colours of the preview at the given places, from 0 to 1. */
  const colors = (places) => creator.locator('canvas').evaluate((c, at) => at.map(([x, y]) => [...c.getContext('2d').getImageData(x * (c.width - 1), y * (c.height - 1), 1, 1).data].slice(0, 3)).map(([r, , b]) => (r > b ? 'red' : 'blue')).join(), places);

  await check('the tray and the creator are free of the old counters and notices', async () => {
    await start();
    await creator.waitFor();
    const words = await page.locator('body').innerText();
    for (const gone of [/live for 24 hours/i, /sharing/i, /anyone can report/i]) assert.doesNotMatch(words, gone);
    await shot(page, 'story-pick');
  });
  await check('a wrong file is refused with a reason', async () => {
    await file.setInputFiles({ name: 'a.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') });
    await creator.getByRole('alert').getByText(/Choose a JPEG/).waitFor();
    await file.setInputFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') });
    await creator.getByRole('alert').getByText(/could not be opened/).waitFor();
  });
  await check('a photo can be reshaped, turned, zoomed and moved', async () => {
    await file.setInputFiles(photo);
    await creator.getByRole('heading', { name: /Edit photos?/ }).waitFor();
    await until(() => colors([[0.1, 0.5], [0.9, 0.5]]), 'red,blue');
    await creator.getByRole('button', { name: 'Square' }).click();
    await creator.getByRole('button', { name: 'Rotate' }).click();
    await until(() => colors([[0.5, 0.1], [0.5, 0.9]]), 'red,blue');
    await creator.getByRole('slider', { name: /Zoom/ }).fill('2');
    const box = await creator.locator('canvas').boundingBox();
    assert.ok(Math.abs(box.width - box.height) < 2, 'the preview is square');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 2000, { steps: 4 });
    await page.mouse.up();
    await until(() => colors([[0.5, 0.05], [0.5, 0.95]]), 'blue,blue');
    await creator.getByRole('button', { name: 'Reset' }).click();
    await until(() => colors([[0.1, 0.5], [0.9, 0.5]]), 'red,blue');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, -400);
    await until(async () => Number(await creator.getByRole('slider', { name: /Zoom/ }).inputValue()) > 1.5, true);
    await creator.getByRole('button', { name: 'Reset' }).click();
  });
  await check('text and stickers can be added, styled, placed by mouse and keyboard, and removed', async () => {
    await creator.getByRole('button', { name: 'Text', exact: true }).click();
    await creator.getByRole('button', { name: 'Add text' }).click();
    await creator.getByLabel('Your text').fill('Shipping day');
    await creator.getByRole('button', { name: 'Yellow' }).click();
    await creator.getByLabel('Solid background').check();
    const layer = creator.getByRole('button', { name: /^Text: Shipping day/ });
    const before = await layer.boundingBox();
    await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
    await page.mouse.down();
    await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2 + 90, { steps: 4 });
    await page.mouse.up();
    const after = await layer.boundingBox();
    assert.ok(Math.abs(after.y - before.y - 90) < 3, `moved ${after.y - before.y}`);
    await layer.press('ArrowUp');
    assert.ok((await layer.boundingBox()).y < after.y - 3, 'the arrow key moves it');
    await creator.getByRole('button', { name: 'Stickers' }).click();
    await creator.getByRole('button', { name: 'Add 🚀' }).click();
    await creator.getByRole('button', { name: 'Add 🔥' }).click();
    await creator.getByRole('button', { name: /^Sticker: 🔥/ }).press('Delete');
    await until(() => creator.getByRole('button', { name: /^Sticker:/ }).count(), 1);
    await shot(page, 'story-edit');
  });
  await check('a topic has to be chosen: nothing is published without one', async () => {
    await creator.getByRole('button', { name: 'Next', exact: true }).click();
    await creator.getByLabel(/Caption/).fill(`Photo ${mark}`);
    await creator.getByText('Everyone on SINC').waitFor();
    await publish.click();
    await creator.getByText('Choose a topic, so the right people find this.').waitFor();
    assert.equal(count(), '0');
    await shot(page, 'story-topic');
    await creator.getByLabel('Search topics').fill('startup');
    await creator.getByRole('button', { name: /Startups/ }).click();
    assert.equal(await creator.getByText('Choose a topic, so the right people find this.').count(), 0);
    await shot(page, 'story-review');
  });
  await check('two quick presses publish one update, drawn at full size as a JPEG', async () => {
    await publish.evaluate((b) => { b.click(); b.click(); });
    await page.getByText('Your update is published').waitFor();
    await creator.waitFor({ state: 'detached' });
    assert.equal(count(), '1');
    const [, topic, type, path] = story('Photo').split('|');
    assert.equal(`${topic} ${type}`, 'startups image');
    const { data } = await service.storage.from('updates-media').download(path);
    const size = await page.evaluate(async (bytes) => {
      const image = await createImageBitmap(new Blob([Uint8Array.from(bytes)]));
      return `${image.width}x${image.height}`;
    }, [...new Uint8Array(await data.arrayBuffer())]);
    assert.equal(`${data.type} ${size}`, 'image/jpeg 1080x1920');
  });
  await check('another member sees it with its topic, and can report it', async () => {
    const other = await open(viewer);
    await other.getByRole('button', { name: /Ines Moreau, 1 update/ }).click();
    const watch = other.getByRole('dialog', { name: 'Update by Ines Moreau' });
    await watch.getByText('Startups').waitFor();
    await until(() => watch.locator('.story-viewer-frame img').evaluate((i) => i.naturalWidth), 1080);
    await shot(other, 'story-viewer');
    await watch.getByRole('button', { name: 'Update options' }).click();
    await watch.getByRole('menuitem', { name: 'Report update' }).click();
    await other.getByRole('dialog', { name: /Report/ }).waitFor();
    await other.context().close();
  });
  await check('a video plays in the preview, and its upload can be cancelled and tried again', async () => {
    await start();
    await file.setInputFiles(await clip(700));
    await until(() => creator.locator('video').evaluate((v) => v.videoWidth), 180);
    await creator.getByLabel(/Caption/).fill(`Video ${mark}`);
    await chooseTopic(creator, 'Design');
    await page.route('**/storage/v1/object/updates-media/**', async (r) => { await new Promise((w) => setTimeout(w, 1500)); await r.continue().catch(() => {}); });
    await publish.click();
    await creator.getByRole('button', { name: 'Cancel upload' }).click();
    await publish.waitFor();
    assert.equal(story('Video'), '');
    assert.equal(await creator.getByLabel(/Caption/).inputValue(), `Video ${mark}`);
    await shot(page, 'story-video');
    await page.unroute('**/storage/v1/object/updates-media/**');
    await publish.click();
    await creator.waitFor({ state: 'detached' });
    assert.match(story('Video'), /\|design\|video\|updates\//);
  });
  await check('a lost connection is explained and leaves the update and no stray file', async () => {
    await start();
    await creator.getByRole('button', { name: /Write a text update/ }).click();
    await publish.click();
    await creator.getByText('Write something for your update first.').waitFor();
    await creator.getByLabel('Your text').fill(`Words ${mark}`);
    await chooseTopic(creator, 'General Discussion');
    await page.route('**/rest/v1/updates?*', (r) => (r.request().method() === 'POST' ? r.abort() : r.continue()));
    await publish.click();
    await creator.getByText(/connection was lost/).waitFor();
    errors.splice(0, errors.length, ...errors.filter((e) => !/Updates\] Supabase|StoryCreator\] Publish/.test(e)));
    await page.unroute('**/rest/v1/updates?*');
    await publish.click();
    await creator.waitFor({ state: 'detached' });
    assert.match(story('Words'), /\|general\|none\|$/);
  });
  await check('several photos make one update, each edited by itself, and a video stays on its own', async () => {
    await start();
    await file.setInputFiles([photo, await clip(300)]);
    await creator.getByRole('alert').getByText(/A video is published on its own/).waitFor();
    await file.setInputFiles(Array.from({ length: 11 }, () => photo));
    await creator.getByRole('alert').getByText(/up to 10 photos/).waitFor();
    await file.setInputFiles([photo, photo]);
    await creator.getByRole('heading', { name: 'Edit photos' }).waitFor();
    const strip = creator.getByRole('list', { name: 'Photos in this update' });
    await creator.getByRole('button', { name: 'Rotate' }).click();
    await until(() => colors([[0.5, 0.1], [0.5, 0.9]]), 'red,blue');
    await strip.getByRole('button', { name: 'Photo 2 of 2' }).click();
    await until(() => colors([[0.1, 0.5], [0.9, 0.5]]), 'red,blue');
    await creator.getByRole('button', { name: 'Original' }).click();
    const more = page.waitForEvent('filechooser');
    await strip.getByRole('button', { name: 'Add photos' }).click();
    await (await more).setFiles([photo, photo]);
    await strip.getByRole('button', { name: 'Photo 4 of 4' }).click();
    await creator.getByRole('button', { name: 'Remove' }).click();
    await strip.getByRole('button', { name: 'Photo 3 of 3' }).waitFor();
    await creator.getByRole('button', { name: 'Square' }).click();
    await shot(page, 'update-photos');
    await creator.getByRole('button', { name: 'Next', exact: true }).click();
    await creator.getByLabel(/Caption/).fill(`Album ${mark}`);
    await chooseTopic(creator, 'Design');
    await publish.click();
    await creator.waitFor({ state: 'detached' });
    const id = story('Album').split('|')[0];
    const paths = sql(`select unnest(media_url || more_media) from public.updates where id = '${id}'`).split('\n');
    assert.deepEqual(paths, [1, 2, 3].map((n) => `updates/${maker.id}/${id}/${n}-photo.jpg`));
    const sizes = await Promise.all(paths.map(async (path) => {
      const { data } = await service.storage.from('updates-media').download(path);
      return page.evaluate(async (bytes) => { const i = await createImageBitmap(new Blob([Uint8Array.from(bytes)])); return `${i.width}x${i.height}`; }, [...new Uint8Array(await data.arrayBuffer())]);
    }));
    assert.deepEqual(sizes, ['1080x1920', '1080x720', '1080x1080']);
  });
  await check('updates and their photos are watched by scrolling up and down, with a sign that more follow', async () => {
    const other = await open(viewer);
    await other.getByRole('button', { name: /Ines Moreau, \d updates/ }).click();
    const watch = other.getByRole('dialog', { name: 'Update by Ines Moreau' });
    const pages = watch.getByRole('region', { name: /scroll up and down/ });
    const shown = () => pages.evaluate((el) => `${el.scrollTop / el.clientHeight}`);
    const status = watch.locator('p[role=status]');
    const size = await pages.evaluate((el) => [el.scrollHeight / el.clientHeight, el.scrollWidth - el.clientWidth]);
    const total = Number(sql(`select sum(1 + cardinality(more_media)) from public.updates where user_id = '${maker.id}'`));
    assert.deepEqual(size, [total, 0], 'one screen each, and nothing to the side');
    await watch.getByRole('button', { name: /\d more updates?$/ }).click();
    await until(shown, 1);
    await other.mouse.move(640, 500);
    await other.mouse.wheel(0, 500);
    await until(shown, 2);
    await other.keyboard.press('End');
    await until(shown, total - 1);
    await until(() => status.innerText(), 'Update by Ines Moreau, photo 3 of 3');
    assert.equal(await watch.locator('.story-viewer-more').count(), 0, 'nothing follows the last one');
    await other.keyboard.press('ArrowUp');
    await until(shown, total - 2);
    await watch.getByRole('button', { name: 'Photo 3 of 3' }).waitFor();
    const picture = watch.locator('.story-viewer-page:not([inert]) img');
    await until(() => picture.evaluate((i) => `${i.naturalWidth}x${i.naturalHeight} ${getComputedStyle(i).objectFit}`), '1080x720 contain');
    await shot(other, 'update-viewer-wide');
    assert.ok(await watch.locator('.story-viewer-page img, .story-viewer-page video').count() <= 5, 'only what is near is loaded');
    const seen = () => sql(`select count(*) from public.update_views v join public.updates u on u.id = v.update_id where v.viewer_id = '${viewer.id}' and u.user_id = '${maker.id}'`);
    assert.ok(Number(seen()) >= 3, `${seen()} views`);
    await other.keyboard.press('Escape');
    await watch.waitFor({ state: 'detached' });
    await other.context().close();
  });
  await check('a video plays only while it is on the screen, and can be paused', async () => {
    const other = await open(viewer);
    await other.goto(`${WEB}/story/${story('Video').split('|')[0]}`); // an old link
    assert.match(other.url(), /\/update\//);
    const video = other.locator('.story-viewer-page:not([inert]) video');
    await until(() => video.evaluate((v) => !v.paused && v.muted && v.loop), true);
    await other.getByRole('button', { name: 'Unmute' }).click();
    await until(() => video.evaluate((v) => v.muted), false);
    await other.getByRole('button', { name: 'Pause' }).click();
    await until(() => video.evaluate((v) => v.paused), true);
    await other.context().close();
  });
  await check('a photo that does not load says so and can be tried again', async () => {
    const other = await open(viewer);
    await other.route('**/storage/v1/object/sign/updates-media/**photo.jpg*', (r) => (r.request().method() === 'GET' ? r.abort() : r.continue()));
    await other.goto(`${WEB}/update/${story('Album').split('|')[0]}`);
    await other.getByText('This photo could not be loaded.').first().waitFor();
    await other.unroute('**/storage/v1/object/sign/updates-media/**photo.jpg*');
    await other.getByRole('button', { name: 'Try again' }).first().click();
    await until(() => other.locator('.story-viewer-page:not([inert]) img').evaluate((i) => i.naturalWidth), 1080);
    await other.context().close();
  });
  await check('files can be dropped and pasted, and leaving asks first', async () => {
    await start();
    for (const how of ['drop', 'paste']) {
      const transfer = await page.evaluateHandle((data) => {
        const t = new DataTransfer();
        t.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], 'photo.png', { type: 'image/png' }));
        return t;
      }, photo.buffer.toString('base64'));
      if (how === 'drop') for (const type of ['dragover', 'drop']) await creator.dispatchEvent(type, { dataTransfer: transfer });
      else await creator.evaluate((el, data) => el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })), transfer);
      await creator.getByRole('heading', { name: /Edit photos?/ }).waitFor();
      await creator.getByRole('button', { name: 'Remove' }).click();
      await creator.getByRole('heading', { name: 'New update' }).waitFor();
    }
    await file.setInputFiles(photo);
    await creator.getByRole('button', { name: 'Next', exact: true }).click();
    await creator.getByRole('button', { name: /^Topic/ }).click();
    await page.keyboard.press('Escape'); // closes only the list
    await until(() => creator.getByLabel('Search topics').count(), 0);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Keep editing' }).click();
    await creator.waitFor();
    await discard();
    assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), 'Create update');
  });
  await check('a photo that is being replaced cannot be published, and an update that is being published cannot be changed', async () => {
    await start();
    await file.setInputFiles(photo);
    await creator.getByRole('button', { name: 'Next', exact: true }).click();
    await creator.getByLabel(/Caption/).fill(`Replaced ${mark}`);
    await chooseTopic(creator, 'Design');
    await page.evaluate(() => {
      const decode = HTMLImageElement.prototype.decode;
      HTMLImageElement.prototype.decode = function () {
        return new Promise((go) => { window.finishOpening = () => { HTMLImageElement.prototype.decode = decode; go(decode.call(this)); }; });
      };
    });
    await file.setInputFiles(photo);
    await page.waitForFunction(() => window.finishOpening);
    const blocked = await creator.locator('.story-side-foot button').isDisabled();
    await page.evaluate(() => window.finishOpening());
    await creator.getByRole('heading', { name: /Edit photos?/ }).waitFor();
    assert.ok(blocked, 'the old photo could be published');

    await creator.getByRole('button', { name: 'Next', exact: true }).click();
    let answer;
    const held = new Promise((go) => { answer = go; });
    await page.route('**/rest/v1/profiles?select=community_terms_accepted_at*', async (r) => { await held; await r.continue(); });
    const asked = page.waitForRequest(/select=community_terms_accepted_at/);
    await publish.click();
    await asked;
    const open = await Promise.all(['Remove', 'Replace', 'Back', 'Close'].map((name) => creator.getByRole('button', { name, exact: true }).isEnabled()));
    answer();
    await creator.waitFor({ state: 'detached' });
    await page.unroute('**/rest/v1/profiles?select=community_terms_accepted_at*');
    assert.deepEqual(open, [false, false, false, false]);
    assert.match(story('Replaced'), /\|design\|image\|updates\//);
  });
  await check('the tray filters by the topics that have an update', async () => {
    const filter = page.getByRole('group', { name: 'Filter updates by topic' });
    for (const topic of ['Design', 'General Discussion']) await filter.getByRole('button', { name: topic, exact: true }).waitFor();
    assert.equal(await filter.getByRole('button', { name: 'Food', exact: true }).count(), 0);
    await shot(page, 'story-tray');
  });
  await check('a private profile shows that only followers see the update, and the database agrees', async () => {
    sql(`update public.profiles set is_private = true where id = '${maker.id}'`);
    const own = await open(maker);
    await own.getByRole('button', { name: 'Create update' }).click();
    await own.getByRole('button', { name: /Write a text update/ }).click();
    await own.getByText('Your followers').waitFor();
    await own.context().close();
    const seen = await (await signedIn(viewer)).from('updates').select('id').eq('user_id', maker.id);
    assert.deepEqual(seen.data, []);
    sql(`update public.profiles set is_private = false where id = '${maker.id}'`);
  });
  await check('someone who has not agreed to the rules is asked once, before the first update', async () => {
    sql(`update public.profiles set community_terms_accepted_at = null where id = '${maker.id}'`);
    const own = await open(maker);
    await own.getByRole('button', { name: 'Create update' }).click();
    await own.getByRole('button', { name: /Write a text update/ }).click();
    const box = own.getByRole('dialog', { name: 'Review and publish' });
    await box.getByLabel('Your text').fill(`Rules ${mark}`);
    await chooseTopic(box, 'Education');
    await box.getByRole('button', { name: 'Publish Update' }).click();
    await own.getByRole('dialog', { name: 'Before you post' }).getByRole('button', { name: 'Cancel' }).click();
    assert.equal(story('Rules'), '');
    await box.getByRole('button', { name: 'Publish Update' }).click(); // saying no leaves the story as it was
    await own.getByRole('dialog', { name: 'Before you post' }).getByRole('checkbox').check();
    await own.getByRole('button', { name: 'Agree and continue' }).click();
    await box.waitFor({ state: 'detached' });
    assert.match(story('Rules'), /\|education\|/);
    await own.context().close();
  });
  await check('a phone gets the camera buttons and every step fits', async () => {
    const phone = await open(maker, { viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true });
    await phone.getByRole('button', { name: 'Create update' }).click();
    for (const name of ['Choose from gallery', 'Take photo', 'Record video']) await phone.getByRole('button', { name }).waitFor();
    await shot(phone, 'story-phone-pick');
    await phone.getByTestId('story-file').setInputFiles(photo);
    await phone.getByRole('heading', { name: /Edit photos?/ }).waitFor();
    assert.deepEqual(await tooWide(phone), []);
    await shot(phone, 'story-phone-edit');
    await phone.getByRole('button', { name: 'Next', exact: true }).click();
    await phone.getByRole('button', { name: /^Topic/ }).click();
    assert.deepEqual(await tooWide(phone), []);
    await shot(phone, 'story-phone-review');
    await phone.context().close();
  });
  await check('on a phone a swipe moves to the next one, and deleting stays in place', async () => {
    const phone = await open(maker, { viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true });
    await phone.getByRole('button', { name: 'View your updates' }).click();
    const pages = phone.locator('.story-viewer-pages');
    const shown = () => pages.evaluate((el) => Math.round((el.scrollTop / el.clientHeight) * 100) / 100);
    await until(shown, 0);
    const touch = await phone.context().newCDPSession(phone);
    const swipe = async (dx, dy) => {
      const from = { x: 190, y: 500 };
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
      for (let i = 1; i <= 8; i++) await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + (dx * i) / 8, y: from.y + (dy * i) / 8 }] });
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    await swipe(0, -420);
    await until(shown, 1);
    await swipe(-150, 0);
    await until(shown, 1);
    assert.deepEqual(await tooWide(phone), []);
    await shot(phone, 'update-phone-viewer');
    const before = Number(count());
    await phone.getByRole('button', { name: 'Update options' }).click();
    await phone.getByRole('menuitem', { name: 'Delete update' }).click();
    await phone.getByRole('button', { name: 'Delete', exact: true }).click();
    await until(count, before - 1);
    await until(shown, 1);
    await phone.context().close();
  });
  await check('no errors in the browser console', async () => assert.deepEqual(errors, []));
} finally {
  await browser.close();
  await cleanUp();
}
process.exit(done() ? 1 : 0);
