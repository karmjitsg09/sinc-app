// Stories: the tray, the creator (photo, video, text), editing, choosing a topic, publishing and watching, against the LOCAL stack.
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
  const creator = page.getByRole('dialog', { name: /New story|Edit photo|Review and publish/ });
  const start = () => page.getByRole('button', { name: 'Add story' }).click();
  const file = page.getByTestId('story-file');
  const publish = creator.getByRole('button', { name: 'Publish Story' });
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
    for (const gone of [/live for 24 hours/i, /sharing/i, /anyone can report a story/i]) assert.doesNotMatch(words, gone);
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
    await creator.getByRole('heading', { name: 'Edit photo' }).waitFor();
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
  await check('two quick presses publish one story, drawn at full size as a JPEG', async () => {
    await publish.evaluate((b) => { b.click(); b.click(); });
    await page.getByText('Your story is published').waitFor();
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
    await other.getByRole('button', { name: /Ines Moreau, 1 story/ }).click();
    const watch = other.getByRole('dialog', { name: 'Story by Ines Moreau' });
    await watch.getByText('Startups').waitFor();
    await until(() => watch.locator('.story-viewer-media img').evaluate((i) => i.naturalWidth), 1080);
    await shot(other, 'story-viewer');
    await watch.getByRole('button', { name: 'Story options' }).click();
    await watch.getByRole('menuitem', { name: 'Report story' }).click();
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
  await check('a lost connection is explained and leaves the story and no stray file', async () => {
    await start();
    await creator.getByRole('button', { name: /Write a text story/ }).click();
    await publish.click();
    await creator.getByText('Write something for your story first.').waitFor();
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
      await creator.getByRole('heading', { name: 'Edit photo' }).waitFor();
      await creator.getByRole('button', { name: 'Remove' }).click();
      await creator.getByRole('heading', { name: 'New story' }).waitFor();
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
    assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), 'Add story');
  });
  await check('a photo that is being replaced cannot be published, and a story that is being published cannot be changed', async () => {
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
    await creator.getByRole('heading', { name: 'Edit photo' }).waitFor();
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
  await check('the tray filters by the topics that have a story', async () => {
    const filter = page.getByRole('group', { name: 'Filter stories by topic' });
    for (const topic of ['Design', 'General Discussion']) await filter.getByRole('button', { name: topic, exact: true }).waitFor();
    assert.equal(await filter.getByRole('button', { name: 'Food', exact: true }).count(), 0);
    await shot(page, 'story-tray');
  });
  await check('a private profile shows that only followers see the story, and the database agrees', async () => {
    sql(`update public.profiles set is_private = true where id = '${maker.id}'`);
    const own = await open(maker);
    await own.getByRole('button', { name: 'Add story' }).click();
    await own.getByRole('button', { name: /Write a text story/ }).click();
    await own.getByText('Your followers').waitFor();
    await own.context().close();
    const seen = await (await signedIn(viewer)).from('updates').select('id').eq('user_id', maker.id);
    assert.deepEqual(seen.data, []);
    sql(`update public.profiles set is_private = false where id = '${maker.id}'`);
  });
  await check('someone who has not agreed to the rules is asked once, before the first story', async () => {
    sql(`update public.profiles set community_terms_accepted_at = null where id = '${maker.id}'`);
    const own = await open(maker);
    await own.getByRole('button', { name: 'Add story' }).click();
    await own.getByRole('button', { name: /Write a text story/ }).click();
    const box = own.getByRole('dialog', { name: 'Review and publish' });
    await box.getByLabel('Your text').fill(`Rules ${mark}`);
    await chooseTopic(box, 'Education');
    await box.getByRole('button', { name: 'Publish Story' }).click();
    await own.getByRole('dialog', { name: 'Before you post' }).getByRole('button', { name: 'Cancel' }).click();
    assert.equal(story('Rules'), '');
    await box.getByRole('button', { name: 'Publish Story' }).click(); // saying no leaves the story as it was
    await own.getByRole('dialog', { name: 'Before you post' }).getByRole('checkbox').check();
    await own.getByRole('button', { name: 'Agree and continue' }).click();
    await box.waitFor({ state: 'detached' });
    assert.match(story('Rules'), /\|education\|/);
    await own.context().close();
  });
  await check('a phone gets the camera buttons and every step fits', async () => {
    const phone = await open(maker, { viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true });
    await phone.getByRole('button', { name: 'Add story' }).click();
    for (const name of ['Choose from gallery', 'Take photo', 'Record video']) await phone.getByRole('button', { name }).waitFor();
    await shot(phone, 'story-phone-pick');
    await phone.getByTestId('story-file').setInputFiles(photo);
    await phone.getByRole('heading', { name: 'Edit photo' }).waitFor();
    assert.deepEqual(await tooWide(phone), []);
    await shot(phone, 'story-phone-edit');
    await phone.getByRole('button', { name: 'Next', exact: true }).click();
    await phone.getByRole('button', { name: /^Topic/ }).click();
    assert.deepEqual(await tooWide(phone), []);
    await shot(phone, 'story-phone-review');
    await phone.context().close();
  });
  await check('no errors in the browser console', async () => assert.deepEqual(errors, []));
} finally {
  await browser.close();
  await cleanUp();
}
process.exit(done() ? 1 : 0);
