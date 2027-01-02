// The feed: writing, editing and deleting posts, pictures, likes, comments, replies, sharing and the post menu, against the LOCAL stack.
// Usage: node scripts/web-local.mjs build && node scripts/web-local.mjs start, then: node tests/e2e/feed.mjs
// (CHROMIUM=<path> uses an installed browser, SHOTS=<folder> saves screenshots)
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { checker, chooseTopic, member, openAs, signedIn, sql, tooWide, WEB } from './admin-people.mjs';

const { check, done } = checker();
const [writer, reader] = await Promise.all([member('qa_feed_writer', 'Nadia Voss'), member('qa_feed_reader', 'Oskar Lind')]);
const both = `('${writer.id}', '${reader.id}')`;
const cleanUp = () => sql(`update public.profiles set community_terms_accepted_at = now(), is_private = false where id in ${both}; delete from public.blocked_users where blocker_user_id in ${both}; delete from public.content_reports where reporter_id in ${both}; delete from public.posts where user_id in ${both};`);
cleanUp();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const mark = randomUUID().slice(0, 8);
const errors = [];
const open = async (person, viewport, path = '/') => {
  const context = await openAs(browser, await signedIn(person), { viewport, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text().slice(0, 300)));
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
const shot = async (page, name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
const picture = async (color, width, height) => {
  const p = await browser.newPage({ viewport: { width, height } });
  await p.setContent(`<body style="background:${color}">`);
  const buffer = await p.screenshot();
  await p.close();
  return { name: `${color}.png`, mimeType: 'image/png', buffer };
};

try {
  const desktop = { width: 1280, height: 900 };
  const [page, other] = await Promise.all([open(writer, desktop), open(reader, desktop)]);
  await other.locator('.feed-posts-stream:not([role=status]) .feed-post-card, .feed-state').first().waitFor();
  const composer = page.getByRole('form', { name: 'New post' });
  const card = (p, text) => p.locator('.feed-post-card').filter({ hasText: text });
  const id = (text) => sql(`select id from public.posts where content like '${text} ${mark}%'`);
  const start = () => page.getByRole('button', { name: "What's on your mind?" }).click();
  const first = `First ${mark}`;

  await check('the composer opens in the feed, refuses an empty post, and asks before throwing words away', async () => {
    await start();
    await composer.getByRole('button', { name: 'Post', exact: true }).click();
    await page.locator('#post-content-error').waitFor();
    await composer.getByLabel('Post text').fill('Half a thought');
    await composer.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: 'Keep editing' }).click();
    assert.equal(await composer.getByLabel('Post text').inputValue(), 'Half a thought');
    await composer.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: 'Discard' }).click();
    await composer.waitFor({ state: 'detached' });
  });
  await check('a post with topic and audience appears at the top of the feed', async () => {
    await start();
    await composer.getByLabel('Post text').fill(first);
    await composer.getByRole('button', { name: 'Post', exact: true }).click();
    await composer.getByRole('alert').filter({ hasText: 'Choose a topic' }).waitFor(); // never chosen for the writer
    assert.equal(id('First'), '');
    await chooseTopic(composer, 'Design');
    await composer.getByRole('button', { name: 'Post', exact: true }).click();
    await card(page, first).waitFor();
    assert.ok((await page.locator('.feed-post-card').first().textContent()).includes(first));
    assert.equal(await card(page, first).count(), 1);
    assert.match(sql(`select domain, is_private from public.posts where id = '${id('First')}'`), /design\|f/i);
  });
  await check('a reader is told about the new post and sees it after a click', async () => {
    assert.equal(await card(other, first).count(), 0);
    await other.getByRole('button', { name: /new post/ }).click();
    await card(other, first).waitFor();
  });
  await check('dropped pictures are previewed, can be moved and removed, and upload with progress', async () => {
    await start();
    const files = await Promise.all([picture('teal', 640, 400), picture('tomato', 400, 640), picture('gold', 500, 500)]);
    const transfer = await page.evaluateHandle((list) => {
      const t = new DataTransfer();
      for (const f of list) t.items.add(new File([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))], f.name, { type: f.mimeType }));
      return t;
    }, files.map((f) => ({ ...f, buffer: undefined, data: f.buffer.toString('base64') })));
    for (const type of ['dragover', 'drop']) await composer.dispatchEvent(type, { dataTransfer: transfer });
    const list = composer.getByRole('list', { name: 'Attached files' });
    await until(() => list.locator('li').count(), 3);
    await composer.getByRole('button', { name: 'Move photo 3 earlier' }).click();
    assert.match(await list.locator('img').nth(1).getAttribute('alt'), /gold/);
    await composer.getByRole('button', { name: 'Remove photo 3' }).click();
    await until(() => list.locator('li').count(), 2);
    await composer.getByRole('button', { name: 'Swipe' }).click();
    await composer.getByLabel('Post text').fill(`Pictures ${mark}`);
    await chooseTopic(composer, 'Tech');
    await shot(page, 'feed-composer');
    await composer.getByRole('button', { name: 'Post', exact: true }).click();
    await card(page, `Pictures ${mark}`).locator('.post-carousel').waitFor();
    const names = JSON.parse(sql(`select image_url from public.posts where id = '${id('Pictures')}'`)).map((m) => m.media_url).join();
    assert.match(names, /_640x400\.png,.*_500x500\.png$/);
  });
  await check('a wrong file is refused with a reason', async () => {
    await start();
    await page.locator('input[type=file][accept^="image"]').setInputFiles({ name: 'a.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') });
    await page.locator('#post-media-error').waitFor();
    await composer.getByRole('button', { name: 'Cancel' }).click();
    await composer.waitFor({ state: 'detached' });
  });
  await check('a video uploads with progress, can be cancelled, and plays afterwards', async () => {
    const clip = await page.evaluate(async () => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 320, height: 180 });
      const draw = canvas.getContext('2d');
      const recorder = new MediaRecorder(canvas.captureStream(15), { mimeType: 'video/webm' });
      const parts = [];
      recorder.ondataavailable = (e) => parts.push(e.data);
      recorder.start();
      for (let i = 0; i < 12; i++) { draw.fillStyle = i % 2 ? 'navy' : 'teal'; draw.fillRect(0, 0, 320, 180); await new Promise((r) => setTimeout(r, 60)); }
      await new Promise((r) => { recorder.onstop = r; recorder.stop(); });
      return [...new Uint8Array(await new Blob(parts).arrayBuffer())];
    });
    await start();
    await page.locator('input[type=file][accept^="video"]').setInputFiles({ name: 'clip.webm', mimeType: 'video/webm', buffer: Buffer.from(clip) });
    await composer.locator('video').waitFor();
    await composer.getByLabel('Post text').fill(`Video ${mark}`);
    await chooseTopic(composer, 'Tech');
    await page.route('**/storage/v1/object/post-media/**', async (r) => { await new Promise((w) => setTimeout(w, 1500)); await r.continue().catch(() => {}); });
    await composer.getByRole('button', { name: 'Post', exact: true }).click();
    await composer.getByRole('progressbar').waitFor();
    await composer.getByRole('button', { name: 'Cancel' }).click();
    await composer.getByRole('progressbar').waitFor({ state: 'detached' });
    assert.equal(await composer.getByLabel('Post text').inputValue(), `Video ${mark}`);
    assert.equal(id('Video'), '');
    await page.unroute('**/storage/v1/object/post-media/**');
    await composer.getByRole('button', { name: 'Post', exact: true }).click();
    const video = card(page, `Video ${mark}`).locator('video');
    await video.waitFor();
    await until(() => video.evaluate((v) => v.videoWidth), 320);
    assert.equal(await page.locator('video[controls]').count(), 0);
  });
  await check('a topic leads to its posts: from the post, in the feed and in search', async () => {
    const p = await open(reader, desktop, `/post/${id('First')}`);
    await card(p, first).getByRole('button', { name: /Design/ }).first().click();
    await p.waitForURL(`${WEB}/`);
    const filter = p.getByRole('region', { name: 'Filter by topic' }).first();
    assert.equal(await filter.getByRole('button', { name: 'Design', exact: true }).getAttribute('aria-pressed'), 'true');
    await card(p, first).waitFor();
    assert.equal(await card(p, `Pictures ${mark}`).count(), 0);
    await p.goto(`${WEB}/search`);
    await p.getByRole('button', { name: 'Posts', exact: true }).or(p.getByRole('tab', { name: 'Posts', exact: true })).first().click();
    const inSearch = p.getByRole('region', { name: 'Filter by topic' }).first();
    await inSearch.getByRole('button', { name: 'Tech', exact: true }).click();
    await p.getByText(`Pictures ${mark}`).first().waitFor();
    assert.equal(await p.getByText(first).count(), 0);
    await shot(p, 'search-topic');
    await p.context().close();
  });
  await check('opening a topic from an old post address leaves that address', async () => {
    const p = await open(reader, desktop, `/#post-${id('First')}`);
    await card(p, first).getByRole('button', { name: /Design/ }).first().click();
    await until(() => p.evaluate(() => location.pathname + location.hash), '/');
    await p.context().close();
  });
  await check('the list of all topics scrolls up and down, on a computer and a phone', async () => {
    for (const [name, viewport] of [['desktop', desktop], ['phone', { width: 360, height: 740 }]]) {
      const p = await open(reader, viewport);
      const filter = p.getByRole('region', { name: 'Filter by topic' }).first();
      const more = filter.getByRole('button', { name: 'All topics', exact: true });
      await more.click();
      const list = filter.getByRole('group', { name: 'All topics' });
      const size = await list.evaluate((el) => ({ down: el.scrollHeight - el.clientHeight, across: el.scrollWidth - el.clientWidth, columns: new Set([...el.children].map((c) => c.getBoundingClientRect().left)).size }));
      assert.ok(size.down > 40, `only ${size.down}px to scroll`);
      assert.deepEqual([size.across, size.columns], [0, 1]);
      const page0 = await p.evaluate(() => scrollY);
      await list.hover();
      await p.mouse.wheel(0, 200);
      await until(() => list.evaluate((el) => el.scrollTop > 0), true);
      assert.equal(await p.evaluate(() => scrollY), page0, 'the page moved too');
      await shot(p, `topics-${name}`);
      assert.deepEqual(await tooWide(p), []);
      await list.getByRole('button', { name: 'Design', exact: true }).click();
      await list.waitFor({ state: 'detached' });
      await card(p, first).waitFor();
      assert.equal(await p.evaluate(() => document.activeElement.textContent.trim()), 'All topics');
      await p.context().close();
    }
  });
  await check('choosing a topic in search keeps the keyboard on it', async () => {
    const p = await open(reader, desktop, '/search');
    await p.getByRole('button', { name: 'Posts', exact: true }).or(p.getByRole('tab', { name: 'Posts', exact: true })).first().click();
    const filter = p.getByRole('region', { name: 'Filter by topic' }).first();
    for (const [topic, text] of [['Tech', `Pictures ${mark}`], ['Design', first]]) {
      await filter.getByRole('button', { name: topic, exact: true }).focus();
      await p.keyboard.press('Enter');
      await p.getByText(text).first().waitFor();
      assert.equal(await p.evaluate(() => document.activeElement.textContent.trim().slice(0, 40)), topic);
    }
    await p.context().close();
  });
  await check('a post written under another topic stays out of the topic on screen', async () => {
    const filter = page.getByRole('region', { name: 'Filter by topic' }).first();
    const show = (name) => filter.getByRole('button', { name, exact: true }).click();
    await start();
    await composer.getByLabel('Post text').fill(`Elsewhere ${mark}`);
    await composer.getByRole('group', { name: 'Topic' }).getByRole('button', { name: /^Topic/ }).click();
    const search = composer.getByLabel('Search topics');
    await search.fill('tech');
    await search.evaluate((el) => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true })));
    const stillOpen = await search.count();
    await chooseTopic(composer, 'Tech');
    await show('Finance');
    await page.locator('.feed-posts-stream:not([role=status]) .feed-post-card, .feed-state').first().waitFor();
    await composer.getByRole('button', { name: 'Post', exact: true }).click();
    await composer.waitFor({ state: 'detached' });
    assert.notEqual(id('Elsewhere'), '');
    const wrong = await card(page, `Elsewhere ${mark}`).count();
    await show('Tech');
    await card(page, `Elsewhere ${mark}`).waitFor();
    await show('All');
    await card(page, first).waitFor();
    assert.equal(wrong, 0, 'a Tech post is shown under Finance');
    assert.equal(stillOpen, 1, 'finishing a word in Japanese or Chinese chose a topic');
  });
  await check('a picture that did not load can be tried again', async () => {
    const p = await open(writer, desktop, `/post/${id('First')}`);
    await p.route('**/object/sign/post-media/**', (r) => (r.request().method() === 'GET' ? r.abort() : r.continue()));
    await p.goto(`${WEB}/post/${id('Pictures')}`);
    await p.getByText('Picture did not load').first().waitFor();
    await p.unroute('**/object/sign/post-media/**');
    await p.getByRole('button', { name: 'Try again' }).first().click();
    await p.locator('.post-picture.is-ready').first().waitFor();
    await p.context().close();
  });
  await check('the pictures open large, and the arrow keys and Escape work', async () => {
    await card(page, `Pictures ${mark}`).locator('.post-picture').first().click();
    const viewer = page.locator('dialog.media-viewer');
    await viewer.waitFor();
    await viewer.getByText('1/2').waitFor();
    await page.keyboard.press('ArrowRight');
    await viewer.getByText('2/2').waitFor();
    await shot(page, 'feed-viewer');
    await page.keyboard.press('Escape');
    await viewer.waitFor({ state: 'detached' });
  });

  const post = () => id('First');
  const likes = () => sql(`select count(*) from public.post_likes where post_id = '${post()}'`);
  await check('like and unlike count once, show at once, and reach the writer live', async () => {
    const mine = card(other, first);
    await mine.getByRole('button', { name: 'Like', exact: true }).click();
    await mine.getByRole('button', { name: /^1 like/ }).waitFor();
    await until(likes, 1);
    await card(page, first).getByRole('button', { name: /^1 like/ }).waitFor();
    await mine.getByRole('button', { name: 'Unlike', exact: true }).click();
    await until(likes, 0);
    await until(() => mine.getByRole('button', { name: /like.*show who/ }).count(), 0);
    await mine.getByRole('button', { name: 'Like', exact: true }).click();
    await until(likes, 1);
    await card(page, first).getByRole('button', { name: /^1 like/ }).click();
    await page.getByRole('dialog', { name: 'Likes' }).getByText('Oskar Lind').waitFor();
    await page.keyboard.press('Escape');
  });
  await check('a failed like is taken back and says so', async () => {
    await other.route('**/rest/v1/post_likes**', (r) => (r.request().method() === 'DELETE' ? r.fulfill({ status: 500, json: { message: 'broken' } }) : r.continue()));
    await card(other, first).getByRole('button', { name: 'Unlike', exact: true }).click();
    await other.getByText(/Unable to update like/).waitFor();
    await card(other, first).getByRole('button', { name: 'Unlike', exact: true }).waitFor();
    await other.unroute('**/rest/v1/post_likes**');
    assert.equal(likes(), '1');
    errors.length = 0; // the failure above is reported on purpose
  });

  const comments = () => sql(`select count(*) from public.post_comments where post_id = '${post()}'`);
  const panel = (p) => p.getByRole('dialog', { name: 'Comments' });
  const row = (p, text) => panel(p).locator('.comment').filter({ has: p.locator('> .comment-main > .comment-text', { hasText: text }) });
  await check('comment, reply, and a live count for the writer', async () => {
    const mine = card(other, first);
    await mine.getByRole('button', { name: 'Comment', exact: true }).click();
    await panel(other).getByLabel('Write a comment').fill('Lovely colours');
    await other.keyboard.press('Enter');
    await until(comments, 1);
    await panel(other).getByRole('heading', { name: 'Comments 1' }).waitFor();
    await card(page, first).getByRole('button', { name: '1 comment', exact: true }).click();
    await row(page, 'Lovely colours').getByRole('button', { name: 'Reply', exact: true }).click();
    await panel(page).getByLabel('Reply to Oskar Lind').fill('Thank you');
    await panel(page).getByLabel('Reply to Oskar Lind').press('Enter');
    await row(page, 'Thank you').waitFor();
    await until(comments, 2);
    await panel(other).getByRole('heading', { name: 'Comments 2' }).waitFor();
    await panel(other).getByRole('button', { name: 'View 1 reply' }).click();
    await row(other, 'Thank you').waitFor();
    await until(() => sql(`select count(*) from public.notifications where recipient_id = '${reader.id}' and type = 'comment_reply' and entity_id = '${post()}'`), 1);
    await shot(other, 'feed-comments');
  });
  await check('a reply to a reply stays in the thread and names the person', async () => {
    await row(other, 'Thank you').getByRole('button', { name: 'Reply', exact: true }).click();
    const box = panel(other).getByLabel('Reply to Nadia Voss');
    assert.match(await box.inputValue(), /^@qa_feed_writer /);
    await box.press('End');
    await box.pressSequentially('any time');
    await box.press('Enter');
    await until(comments, 3);
    assert.equal(sql(`select count(distinct parent_id), count(*) filter (where parent_id is null) from public.post_comments where post_id = '${post()}'`), '1|1');
  });
  await check('like, edit and delete a comment', async () => {
    const top = row(other, 'Lovely colours');
    await row(page, 'Lovely colours').getByRole('button', { name: /^Like the comment by Oskar/ }).first().click();
    await until(() => sql(`select count(*) from public.comment_likes`), 1);
    await top.getByRole('button', { name: 'More for the comment by Oskar Lind' }).first().click();
    await other.getByRole('menuitem', { name: 'Edit' }).click();
    await panel(other).getByLabel('Edit your comment').fill('Lovely, calm colours');
    await panel(other).getByLabel('Edit your comment').press('Enter');
    await row(other, 'Lovely, calm colours').getByText('Edited').waitFor();
    await row(other, 'Lovely, calm colours').getByRole('button', { name: 'More for the comment by Oskar Lind' }).first().click();
    await other.getByRole('menuitem', { name: 'Delete' }).click();
    await other.getByText(/together with its 2 replies/).waitFor();
    await other.getByRole('button', { name: 'Delete comment' }).click();
    await other.getByRole('button', { name: 'Close notification' }).last().click(); // no longer wanted back
    await until(comments, 0);
    await panel(other).getByRole('button', { name: 'Close comments' }).click();
    await card(other, first).getByRole('button', { name: 'Comment', exact: true }).waitFor();
    // A live event for a deleted row does not say which post it was on, so others see it at their next visit.
    await page.reload();
    await card(page, first).getByRole('button', { name: 'Comment', exact: true }).waitFor();
  });
  await check("nobody can edit someone else's comment, not even by calling the server", async () => {
    const client = await signedIn(reader);
    const made = sql(`insert into public.post_comments (post_id, user_id, content) values ('${post()}', '${writer.id}', 'Mine') returning id`).split('\n')[0];
    await client.from('post_comments').update({ content: 'Changed' }).eq('id', made);
    await client.from('post_comments').delete().eq('id', made);
    assert.equal(sql(`select content from public.post_comments where id = '${made}'`), 'Mine');
    await client.from('posts').update({ content: 'Changed' }).eq('id', post());
    await client.from('posts').delete().eq('id', post());
    assert.match(sql(`select content from public.posts where id = '${post()}'`), /^First/);
  });
  await check('long threads load ten at a time', async () => {
    sql(`insert into public.post_comments (post_id, user_id, content, created_at) select '${post()}', '${writer.id}', 'Number ' || n || '.', now() - n * interval '1 minute' from generate_series(1, 23) n`);
    const p = await open(reader, desktop, `/post/${post()}`);
    await until(() => p.locator('.comment').count(), 10);
    await p.getByRole('button', { name: 'Load more comments' }).click();
    await until(() => p.locator('.comment').count(), 20);
    await p.getByRole('button', { name: 'Load more comments' }).click();
    await until(() => p.locator('.comment').count(), 24);
    assert.equal(await p.getByRole('button', { name: 'Load more comments' }).count(), 0);
    assert.equal(await p.getByText('Number 1.', { exact: true }).count(), 1);
    await p.context().close();
  });

  const menu = async (p, text, item) => {
    await card(p, text).getByRole('button', { name: 'Post options' }).click();
    await p.getByRole('menuitem', { name: item }).click();
  };
  await check('share sends a message once and the link can be copied', async () => {
    await card(other, first).getByRole('button', { name: 'Share', exact: true }).click();
    const dialog = other.getByRole('dialog', { name: 'Share post' });
    await dialog.getByRole('button', { name: 'Copy link' }).click();
    await other.getByText('Link copied').waitFor();
    assert.equal(await other.evaluate(() => navigator.clipboard.readText()), `${WEB}/post/${post()}`);
    await dialog.getByLabel('Search people and groups').fill('Nadia Voss');
    await dialog.getByRole('button', { name: /Nadia Voss/ }).click();
    await shot(other, 'feed-share');
    await dialog.getByRole('button', { name: 'Send', exact: true }).click();
    await other.getByText('Sent to Nadia Voss').waitFor();
    await card(other, first).getByRole('button', { name: 'Share, shared once' }).waitFor();
    assert.equal(sql(`select count(*) from public.post_shares where post_id = '${post()}'`), '1');
  });
  await check('save, and only the right actions for each person', async () => {
    await card(other, first).getByRole('button', { name: 'Save', exact: true }).click();
    await until(() => sql(`select count(*) from public.post_saves where post_id = '${post()}' and user_id = '${reader.id}'`), 1);
    await card(other, first).getByRole('button', { name: 'Post options' }).click();
    assert.deepEqual(await other.getByRole('menuitem').allInnerTexts(), ['Share', 'Copy link', 'Remove from saved', 'Report post']);
    await other.keyboard.press('Escape');
    await card(page, first).getByRole('button', { name: 'Post options' }).click();
    assert.deepEqual(await page.getByRole('menuitem').allInnerTexts(), ['Share', 'Copy link', 'Save', 'View insights', 'Edit post', 'Delete post']);
    await shot(page, 'feed-menu');
    await page.keyboard.press('Escape');
  });
  await check('insights list who did what', async () => {
    await menu(page, first, 'View insights');
    const dialog = page.getByRole('dialog', { name: 'Post insights' });
    await dialog.getByText('Oskar Lind').waitFor();
    await dialog.getByRole('tab', { name: /Shares/ }).click();
    await dialog.getByText('Oskar Lind').waitFor();
    await shot(page, 'feed-insights');
    await page.keyboard.press('Escape');
  });
  await check('edit changes the post and marks it', async () => {
    await menu(page, first, 'Edit post');
    const dialog = page.getByRole('dialog', { name: 'Edit post' });
    assert.ok(await dialog.getByRole('button', { name: 'Save changes' }).isDisabled());
    await dialog.getByLabel('Post text').fill(`${first} and improved`);
    await dialog.getByLabel('Who can see this post').selectOption('followers');
    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await card(page, 'and improved').getByText('Edited').waitFor();
    assert.equal(sql(`select is_private, edited_at is not null from public.posts where id = '${post()}'`), 't|t');
    sql(`update public.posts set is_private = false where id = '${post()}'`);
  });
  await check('delete asks first, then the post leaves both feeds', async () => {
    const gone = post();
    await menu(page, 'and improved', 'Delete post');
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(post(), gone);
    await menu(page, 'and improved', 'Delete post');
    await page.getByRole('dialog', { name: 'Delete this post?' }).getByRole('button', { name: 'Delete post' }).click();
    await until(() => card(page, first).count(), 0);
    await page.getByRole('button', { name: 'Close notification' }).last().click(); // no longer wanted back
    await until(() => card(other, first).count(), 0);
    assert.equal(sql(`select count(*) from public.posts where id = '${gone}'`), '0');
  });
  await check('report a post, and block its author', async () => {
    await other.reload();
    await menu(other, `Pictures ${mark}`, 'Report post');
    await other.getByRole('dialog').getByRole('radio').first().check({ force: true });
    await other.getByRole('dialog').getByRole('button', { name: /report/i }).last().click();
    await other.getByRole('dialog').getByRole('button', { name: /block/i }).click();
    await until(() => card(other, `Pictures ${mark}`).count(), 0);
    assert.equal(sql(`select count(*) from public.blocked_users where blocker_user_id = '${reader.id}' and blocked_user_id = '${writer.id}'`), '1');
  });
  await check('a feed that cannot load says so and recovers', async () => {
    await page.route('**/rest/v1/posts**', (r) => r.fulfill({ status: 500, json: { message: 'broken' } }));
    await page.reload();
    await page.getByText('The feed could not be loaded').waitFor({ timeout: 20_000 });
    await page.unroute('**/rest/v1/posts**');
    await page.getByRole('button', { name: 'Try again' }).click();
    await card(page, `Pictures ${mark}`).waitFor();
    errors.length = 0; // the failure above is reported on purpose
  });
  await check('on a phone nothing is too wide and the prompt opens the full page', async () => {
    const phone = await open(writer, { width: 360, height: 740 });
    await card(phone, `Pictures ${mark}`).waitFor();
    assert.deepEqual(await tooWide(phone), []);
    await card(phone, `Pictures ${mark}`).getByRole('button', { name: 'Comment', exact: true }).click();
    await shot(phone, 'feed-phone');
    await panel(phone).getByRole('button', { name: 'Close comments' }).click();
    await phone.getByRole('button', { name: "What's on your mind?" }).click();
    await phone.getByRole('heading', { name: 'Create post' }).waitFor();
    await phone.getByLabel('Post text').fill('From a phone');
    assert.deepEqual(await tooWide(phone), []);
    await shot(phone, 'feed-phone-composer');
  });
  await check('no errors on the pages', () => assert.deepEqual(errors, []));
} finally {
  await browser.close();
  cleanUp();
}
process.exit(done() ? 1 : 0);
