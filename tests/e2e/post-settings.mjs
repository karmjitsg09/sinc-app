// What an author decides about a post: who sees it, who comments, likes, sharing, downloads, place, descriptions and cover; and members
// named in posts and comments. Every rule is also tried directly against the server. LOCAL stack only.
// Usage: node scripts/web-local.mjs build && node scripts/web-local.mjs start, then: node tests/e2e/post-settings.mjs
// (CHROMIUM=<path> uses an installed browser, SHOTS=<folder> saves screenshots)
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { checker, chooseTopic, member, ok, signedIn, sql, tooWide, WEB } from './admin-people.mjs';
import { cleanUp, clip, makePost, opener, until } from './reel-people.mjs';

const { check, done } = checker();
const [author, follower, stranger] = await Promise.all([member('qa_set_author', 'Mila Novak'), member('qa_set_follower', 'Jonas Weber'), member('qa_set_stranger', 'Priya Nair')]);
const people = [author, follower, stranger];
cleanUp(people);
const meet = `('${follower.id}', '${author.id}')`;
sql(`delete from public.conversations where id in (select conversation_id from public.conversation_members where user_id in ${meet});`);
sql(`insert into public.follow_requests (follower_user_id, following_user_id, status) values ('${follower.id}', '${author.id}', 'accepted')`);
const mark = randomUUID().slice(0, 8);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const errors = [];
const open = opener(browser, errors);
const shot = (page, name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
const desktop = { viewport: { width: 1280, height: 900 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] };
const phone = { viewport: { width: 375, height: 760 }, hasTouch: true, isMobile: true };
const card = (page, id) => page.locator(`.feed-post-card[data-post-id="${id}"]`);
const row = (id, columns) => sql(`select ${columns} from public.posts where id = '${id}'`);
const set = (id, change) => sql(`update public.posts set ${change} where id = '${id}'`);
const settings = async (form) => {
  const toggle = form.getByRole('button', { name: /^Post settings/ });
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
};

try {
  const [page, reader, other] = await Promise.all([open(author, desktop), open(follower, desktop), open(stranger, desktop)]);
  const composer = page.getByRole('form', { name: 'New post' });
  let video;
  await check('a video is published with everything the author decided', async () => {
    await page.getByRole('button', { name: "What's on your mind?" }).click();
    await page.locator('input[type=file][accept^="video"]').setInputFiles({ name: 'clip.webm', mimeType: 'video/webm', buffer: clip('reel') });
    await composer.getByLabel('Post text').fill(`Settings ${mark}`);
    await chooseTopic(composer, 'Tech');
    await composer.getByLabel('Who can see this post').selectOption({ label: 'Followers only' });
    await settings(composer);
    await composer.getByLabel('Who can comment').selectOption({ label: 'Followers' });
    await composer.getByRole('switch', { name: 'Hide like count' }).click();
    await composer.getByRole('switch', { name: 'Allow sharing' }).click();
    await composer.getByRole('switch', { name: 'Allow downloads' }).click();
    await composer.getByLabel('Place').fill('  Ghent ');
    await composer.getByLabel(/^Moment of the video/).fill('6');
    await composer.getByAltText('The chosen cover').waitFor();
    await shot(page, 'post-settings');
    await composer.getByRole('button', { name: 'Post', exact: true }).click();
    await composer.waitFor({ state: 'detached' });
    video = sql(`select id from public.posts where content = 'Settings ${mark}'`);
    assert.equal(row(video, 'is_private, only_me, comments_from, hide_like_count, allow_sharing, allow_download, location'), 't|f|followers|t|f|t|Ghent');
    const cover = row(video, 'video_cover');
    assert.match(cover, new RegExp(`^posts/${author.id}/${video}/.*_360x640\\.jpg$`));
    assert.equal(sql(`select count(*) from storage.objects where bucket_id = 'post-media' and name = '${cover}'`), '1');
    await card(page, video).getByText('Ghent').waitFor();
  });
  await check('without choosing anything a post is as it always was, and a video still gets its first picture as cover', async () => {
    await page.getByRole('button', { name: "What's on your mind?" }).click();
    await page.locator('input[type=file][accept^="video"]').setInputFiles({ name: 'clip.webm', mimeType: 'video/webm', buffer: clip('reel') });
    await composer.getByLabel('Post text').fill(`Plain ${mark}`);
    await chooseTopic(composer, 'Tech');
    await composer.getByRole('button', { name: 'Post', exact: true }).click();
    await composer.waitFor({ state: 'detached' });
    const id = sql(`select id from public.posts where content = 'Plain ${mark}'`);
    assert.equal(row(id, `is_private, only_me, comments_from, hide_like_count, allow_sharing, allow_download, location is null, media_alt = '{}', video_cover is not null`), 'f|f|everyone|f|t|f|t|t|t');
  });

  const post = await makePost(author, `Rules ${mark}`);
  const db = Object.fromEntries(await Promise.all(Object.entries({ author, follower, stranger }).map(async ([k, p]) => [k, await signedIn(p)])));
  const say = (who, by) => db[who].from('post_comments').insert({ post_id: post, user_id: by.id, content: `From ${who}` }).then((r) => r.error?.code ?? 'ok');
  const box = (p) => card(p, post).getByLabel('Write a comment');
  const visit = (p) => p.goto(`${WEB}/post/${post}`).then(() => card(p, post).or(p.getByText('This post is not available')).waitFor());

  await check('"Only me" hides a post from followers, by link and by asking the server, and it cannot be shared', async () => {
    set(post, 'is_private = true, only_me = true');
    await visit(reader);
    await reader.getByText('This post is not available').waitFor();
    assert.deepEqual(ok(await db.follower.from('posts').select('id').eq('id', post)), []);
    await visit(page);
    await card(page, post).getByRole('img', { name: 'Only me' }).waitFor();
    assert.equal(await card(page, post).getByRole('button', { name: /^Share/ }).count(), 0);
    set(post, 'is_private = false, only_me = false');
  });
  await check('comments for followers only: others get a reason instead of a box, and the server refuses them', async () => {
    set(post, `comments_from = 'followers'`);
    await Promise.all([visit(reader), visit(other)]);
    await other.getByText('Only followers of Mila Novak can comment.').waitFor();
    assert.equal(await box(other).count(), 0);
    assert.equal(await say('stranger', stranger), '42501');
    await box(reader).fill('I follow you');
    await reader.keyboard.press('Enter');
    await until(() => sql(`select count(*) from public.post_comments where post_id = '${post}'`), '1', 'comments');
  });
  await check('comments off: nobody else can write or reply, what was said stays, the author still can', async () => {
    await visit(reader);
    await box(reader).fill('Too late');
    set(post, `comments_from = 'nobody'`);
    await reader.keyboard.press('Enter');
    await reader.getByText('You cannot comment on this post any more.').waitFor();
    errors.length = 0; // refused on purpose
    await visit(reader);
    await reader.getByText('Mila Novak turned off comments.').waitFor();
    await reader.getByText('I follow you').waitFor();
    assert.deepEqual([await box(reader).count(), await card(reader, post).getByRole('button', { name: 'Reply', exact: true }).count()], [0, 0]);
    await shot(reader, 'comments-off');
    assert.equal(await say('follower', follower), '42501');
    assert.equal(await say('author', author), 'ok');
    set(post, `comments_from = 'everyone'`);
  });
  await check('a hidden like count stays between the post and its author', async () => {
    ok(await db.stranger.from('post_likes').insert({ post_id: post, user_id: stranger.id }));
    ok(await db.follower.from('post_likes').insert({ post_id: post, user_id: follower.id }));
    set(post, 'hide_like_count = true');
    await Promise.all([visit(reader), visit(page)]);
    await card(reader, post).getByRole('button', { name: 'Unlike', exact: true }).waitFor();
    assert.equal(await card(reader, post).getByRole('button', { name: /show who/ }).count(), 0);
    assert.equal(ok(await db.follower.from('post_likes').select('user_id').eq('post_id', post)).length, 1, 'the server says more than the own like');
    await card(page, post).getByRole('button', { name: /^2 likes, show who/ }).click();
    await page.getByRole('dialog', { name: 'Likes' }).getByText('Priya Nair').waitFor();
    await page.keyboard.press('Escape');
    await card(reader, post).getByRole('button', { name: 'Unlike', exact: true }).click();
    await until(() => sql(`select count(*) from public.post_likes where post_id = '${post}'`), '1', 'likes');
    assert.equal(await card(reader, post).getByRole('button', { name: /show who/ }).count(), 0);
    set(post, 'hide_like_count = false');
  });
  await check('sharing off: no button, no link, and the server refuses a share and a link in a chat', async () => {
    set(post, 'allow_sharing = false');
    await visit(reader);
    assert.equal(await card(reader, post).getByRole('button', { name: /^Share/ }).count(), 0);
    await card(reader, post).getByRole('button', { name: 'Post options' }).click();
    assert.deepEqual(await reader.getByRole('menuitem').allInnerTexts(), ['Save', 'Report post']);
    await reader.keyboard.press('Escape');
    assert.equal((await db.follower.from('post_shares').insert({ post_id: post, sender_id: follower.id, recipient_id: stranger.id })).error?.code, '42501');
    await visit(page);
    await card(page, post).getByRole('button', { name: 'Share', exact: true }).waitFor();
    set(post, 'allow_sharing = true');
  });
  await check('download is offered only when it is allowed, and saves the file', async () => {
    await reader.goto(`${WEB}/post/${video}`);
    await card(reader, video).getByRole('button', { name: 'Post options' }).click();
    const [file] = await Promise.all([reader.waitForEvent('download'), reader.getByRole('menuitem', { name: 'Download' }).click()]);
    assert.match(file.suggestedFilename(), /^sinc-qa_set_author-.*\.webm$/);
    set(video, 'allow_download = false');
    await reader.reload();
    await card(reader, video).getByRole('button', { name: 'Post options' }).click();
    assert.ok(!(await reader.getByRole('menuitem').allInnerTexts()).includes('Download'));
    await reader.keyboard.press('Escape');
  });
  await check('everything can be changed afterwards and shows at once', async () => {
    await page.goto(`${WEB}/post/${video}`);
    await card(page, video).getByRole('button', { name: 'Post options' }).click();
    await page.getByRole('menuitem', { name: 'Edit post' }).click();
    const dialog = page.getByRole('dialog', { name: 'Edit post' });
    assert.ok(await dialog.getByRole('button', { name: 'Save changes' }).isDisabled());
    const before = row(video, 'video_cover');
    await settings(dialog);
    await dialog.getByLabel('Who can see this post').selectOption({ label: 'Everyone' });
    await dialog.getByLabel('Who can comment').selectOption({ label: 'No one' });
    await dialog.getByRole('switch', { name: 'Hide like count' }).click();
    await dialog.getByRole('switch', { name: 'Allow sharing' }).click();
    await dialog.getByLabel('Place').fill('Bruges');
    await dialog.getByLabel(/^Moment of the video/).fill('9');
    await dialog.getByAltText('The chosen cover').waitFor();
    await shot(page, 'post-settings-edit');
    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await dialog.waitFor({ state: 'detached' });
    await card(page, video).getByText('Bruges').waitFor();
    assert.equal(row(video, 'is_private, comments_from, hide_like_count, allow_sharing, location'), 'f|nobody|f|t|Bruges');
    assert.notEqual(row(video, 'video_cover'), before);
    assert.equal(sql(`select count(*) from storage.objects where name = '${before}'`), '0', 'the old cover was left behind');
  });
  await check('nobody else can change these settings', async () => {
    await db.follower.from('posts').update({ comments_from: 'everyone', only_me: true }).eq('id', video);
    assert.equal(row(video, 'comments_from, only_me'), 'nobody|f');
  });
  await check('photos keep their descriptions, also when they change places', async () => {
    const photo = async (color) => {
      const p = await browser.newPage({ viewport: { width: 300, height: 300 } });
      await p.setContent(`<body style="background:${color}">`);
      const buffer = await p.screenshot();
      await p.close();
      return { name: `${color}.png`, mimeType: 'image/png', buffer };
    };
    await page.goto(WEB);
    await page.getByRole('button', { name: "What's on your mind?" }).click();
    await page.locator('input[type=file][accept^="image"]').setInputFiles([await photo('teal'), await photo('gold')]);
    await composer.getByLabel('Post text').fill(`Photos ${mark}`);
    await chooseTopic(composer, 'Tech');
    await settings(composer);
    await composer.getByLabel('Description of photo 1').fill('A teal square');
    await composer.getByLabel('Description of photo 2').fill('A golden square');
    await composer.getByRole('button', { name: 'Move photo 2 earlier' }).click();
    await composer.getByRole('button', { name: 'Post', exact: true }).click();
    await composer.waitFor({ state: 'detached' });
    const id = sql(`select id from public.posts where content = 'Photos ${mark}'`);
    assert.equal(row(id, 'media_alt'), '{"A golden square","A teal square"}');
    await card(page, id).getByRole('img', { name: 'A golden square' }).waitFor();
  });

  await check('typing @ suggests members, and the one who is named is told once', async () => {
    await page.getByRole('button', { name: "What's on your mind?" }).click();
    const text = composer.getByLabel('Post text');
    await text.fill('');
    await text.pressSequentially('Thanks @qa_set_foll');
    await composer.getByRole('option', { name: /Jonas Weber/ }).waitFor();
    await shot(page, 'mention-list');
    await text.press('Enter');
    assert.equal(await text.inputValue(), 'Thanks @qa_set_follower ');
    await text.pressSequentially(mark);
    await chooseTopic(composer, 'Tech');
    await composer.getByRole('button', { name: 'Post', exact: true }).click();
    await composer.waitFor({ state: 'detached' });
    assert.equal(sql(`select message, count(*) from public.notifications where recipient_id = '${follower.id}' and type = 'mention' group by 1`), 'mentioned you in a post|1');
    await page.getByRole('button', { name: '@qa_set_follower', exact: true }).first().click();
    await page.waitForURL(`**/profile/${follower.id}`);
  });
  await check('a notification about a comment leads to that comment, also in a long thread', async () => {
    const first = sql(`insert into public.post_comments (post_id, user_id, content, created_at) values ('${post}', '${follower.id}', 'The old one', now() - interval '1 day') returning id`).split('\n')[0];
    sql(`insert into public.post_comments (post_id, user_id, content) select '${post}', '${author.id}', 'Filler ' || n from generate_series(1, 14) n`);
    const answer = ok(await db.stranger.from('post_comments').insert({ post_id: post, user_id: stranger.id, parent_id: first, content: 'Look at this @qa_set_author' }).select('id').single()).id;
    ok(await db.stranger.from('notifications').insert({ recipient_id: follower.id, actor_id: stranger.id, type: 'comment_reply', title: 'New Reply', message: 'x', entity_type: 'post', entity_id: post }));
    await reader.goto(`${WEB}/notifications`);
    await reader.locator('.notification-item-row').filter({ hasText: 'Priya Nair' }).first().click();
    await reader.waitForURL(`**/post/${post}?comment=${answer}`);
    await reader.locator('.comment.is-focused').filter({ hasText: 'Look at this' }).waitFor();
    await reader.getByText('The old one').waitFor();
    await shot(reader, 'comment-from-notification');
    await reader.reload();
    await reader.locator('.comment.is-focused').filter({ hasText: 'Look at this' }).waitFor();
    assert.equal(await reader.locator('.comment-text').filter({ hasText: 'The old one' }).count(), 1);
  });
  await check('on a phone the settings fit and can be used', async () => {
    const p = await open(author, phone, '/');
    await p.getByRole('button', { name: "What's on your mind?" }).tap();
    const form = p.getByRole('form', { name: 'New post' });
    await p.locator('input[type=file][accept^="video"]').setInputFiles({ name: 'clip.webm', mimeType: 'video/webm', buffer: clip('long') });
    await settings(form);
    await form.getByLabel(/^Moment of the video/).fill('60');
    await form.getByAltText('The chosen cover').waitFor();
    await form.getByRole('button', { name: /^Post settings/ }).evaluate((el) => el.scrollIntoView());
    await shot(p, 'post-settings-phone');
    assert.deepEqual(await tooWide(p), []);
    await p.context().close();
  });
  await check('no errors on any page', () => assert.deepEqual(errors, []));
} finally {
  await browser.close();
  cleanUp(people);
}
process.exit(done() ? 1 : 0);
