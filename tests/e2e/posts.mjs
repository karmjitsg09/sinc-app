// Posts with a picture, a link and code, and who can open the picture, against the LOCAL stack.
// Usage: node scripts/web-local.mjs build && node scripts/web-local.mjs start, then: node tests/e2e/posts.mjs
// (CHROMIUM=<path> uses an installed browser, SHOTS=<folder> saves screenshots)
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { CODE_LANGUAGES } from '../../packages/shared/src/catalog/codeLanguages.ts';
import { checker, chooseTopic, member, openAs, signedIn, sql, stack, WEB } from './admin-people.mjs';

const { check, done } = checker();
const [writer, reader] = await Promise.all([member('qa_writer', 'Wanda Reis'), member('qa_reader', 'Remy Stone')]);
const agree = `update public.profiles set community_terms_accepted_at = now(), is_private = false where id in ('${writer.id}', '${reader.id}');`;
const cleanUp = () => sql(`${agree} delete from public.posts where user_id = '${writer.id}';`);
cleanUp();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const mark = randomUUID().slice(0, 8);
const picturePath = () => sql(`select image_url from public.posts where user_id = '${writer.id}' and image_url is not null`);
const posts = () => Number(sql(`select count(*) from public.posts where user_id = '${writer.id}'`));

try {
  const context = await openAs(browser, await signedIn(writer), { viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const picture = await browser.newPage({ viewport: { width: 640, height: 400 } }).then(async (p) => { await p.setContent('<body style="background:teal">'); const b = await p.screenshot(); await p.close(); return b; });
  const start = async (text) => {
    await page.goto(`${WEB}/profile/create-post`);
    await page.getByPlaceholder("What's on your mind?").fill(text);
    await chooseTopic(page, 'Tech');
  };
  const publish = () => page.getByRole('button', { name: 'Post', exact: true }).last().click();
  const saved = async (n) => { for (let i = 0; posts() !== n; i++) { assert.ok(i < 40, `${posts()} posts, not ${n}`); await page.waitForTimeout(250); } };

  await check('a link is saved as a link and can be opened', async () => {
    await start(`Reading ${mark}`);
    await page.getByRole('button', { name: /Link/ }).click();
    await page.getByLabel('Link address').fill('https://example.org/article?a=1');
    await publish();
    await saved(1);
    assert.equal(sql(`select link_url, image_url is null from public.posts where user_id = '${writer.id}'`), 'https://example.org/article?a=1|t');
  });
  await check('code is saved and shown', async () => {
    await start(`Code ${mark}`);
    await page.getByRole('button', { name: /Code/ }).click();
    const button = page.getByRole('button', { name: /^Code language/ });
    const search = page.getByRole('combobox', { name: 'Search languages' });
    const options = page.getByRole('listbox', { name: 'Languages' }).getByRole('option');
    const field = page.getByLabel('Code', { exact: true });
    const colored = (id) => page.locator(`.code-editor code[data-language="${id}"] span`).first().waitFor({ state: 'attached' });
    await field.fill('print("<b>hi</b>")');
    await colored('javascript');

    await button.click();
    assert.equal(await options.count(), CODE_LANGUAGES.length);
    assert.equal(await page.locator('[role=option][aria-selected=true]').innerText(), 'JavaScript');
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/language-list.png` });
    for (const [typed, first] of [['py', 'Python'], ['k8s', 'Kubernetes YAML'], ['c++', 'C++'], ['postgres', 'PostgreSQL']]) {
      await search.fill(typed);
      assert.equal(await options.first().innerText(), first);
    }
    await search.fill('klingon');
    await page.getByText('No language matches').waitFor();
    assert.equal(await options.count(), 0);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/language-none.png` });
    await page.keyboard.press('Escape');
    assert.equal(await search.count(), 0);
    assert.equal(await field.inputValue(), 'print("<b>hi</b>")', 'Escape closed more than the list');
    assert.match(await page.evaluate(() => document.activeElement.textContent), /JavaScript/);

    // By keyboard, then by hand. The code stays and its colours follow the language.
    await page.keyboard.press('ArrowDown');
    await search.fill('sql');
    const second = await options.nth(1).innerText();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    assert.equal(await button.innerText(), second);
    await button.click();
    await search.fill('python');
    await options.first().click();
    assert.equal(await button.innerText(), 'Python');
    await colored('python');
    assert.equal(await field.inputValue(), 'print("<b>hi</b>")');

    // The letters typed and the coloured ones under them have to be in the same place.
    await field.fill(`print("<b>hi</b>")\n${'long_name = 1 + '.repeat(12)}2\n\tend()\n`);
    const [typed, shown] = await page.locator('.code-editor-layers').evaluate((el) => [...el.children].map((c) => `${c.clientWidth}x${c.clientHeight}`));
    assert.equal(typed, shown);
    assert.equal(await page.locator('.code-editor').evaluate((el) => el.scrollWidth - el.clientWidth), 0);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/code-editor.png` });
    await field.fill('print("<b>hi</b>")');
    await publish();
    await saved(2);
    assert.equal(sql(`select code_language, code_snippet from public.posts where user_id = '${writer.id}' and code_snippet is not null`), 'python|print("<b>hi</b>")');
  });
  await check('a failed upload publishes nothing and says so', async () => {
    await page.route('**/storage/v1/object/post-media/**', (r) => (r.request().method() === 'POST' ? r.fulfill({ status: 500, json: { message: 'broken' } }) : r.continue()));
    await start(`Broken ${mark}`);
    await page.locator('input[type=file][accept^="image"]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: picture });
    await publish();
    await page.locator('#post-submit-error, #post-media-error').first().waitFor();
    assert.equal(posts(), 2);
    await page.unroute('**/storage/v1/object/post-media/**');
  });
  await check('a picture is uploaded, stored as a path, and has no public address', async () => {
    await start(`Picture ${mark}`);
    await page.locator('input[type=file][accept^="image"]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: picture });
    await publish();
    await saved(3);
    const path = picturePath();
    assert.match(path, new RegExp(`^posts/${writer.id}/`));
    const open = await fetch(`${stack.url}/storage/v1/object/public/post-media/${path}`);
    assert.ok(open.status >= 400, `public address answers ${open.status}`);
  });
  const look = async () => {
    const other = await (await openAs(browser, await signedIn(reader), { viewport: { width: 390, height: 844 } })).newPage();
    const pictures = [];
    other.on('response', (r) => r.url().includes('/object/sign/post-media/') && r.request().method() === 'GET' && pictures.push(r.status()));
    await other.goto(`${WEB}/profile/${writer.id}`);
    return { other, pictures };
  };
  await check('someone else sees the picture, the link and the code as text', async () => {
    const { other, pictures } = await look();
    await other.getByText(`Picture ${mark}`).first().waitFor({ timeout: 15_000 });
    await other.waitForFunction(() => [...document.images].some((i) => i.src.includes('/object/sign/post-media/') && i.naturalWidth > 0), null, { timeout: 15_000 });
    assert.ok(pictures.every((s) => s === 200), String(pictures));
    await other.locator('a[href="https://example.org/article?a=1"]').first().waitFor({ state: 'attached' });
    const code = other.locator('.post-code').first();
    await code.locator('code[data-language=python] span').first().waitFor({ state: 'attached' });
    assert.equal(await code.locator('code').textContent(), 'print("<b>hi</b>")');
    assert.equal(await code.locator('.post-code-bar > span').textContent(), 'Python');
    if (process.env.SHOTS) await other.screenshot({ path: `${process.env.SHOTS}/posts.png`, fullPage: true });
    await other.context().close();
  });
  await check('a link that ran out while the page was open is replaced', async () => {
    const other = await (await openAs(browser, await signedIn(reader), { viewport: { width: 390, height: 844 } })).newPage();
    await other.clock.install();
    await other.goto(`${WEB}/profile/${writer.id}`);
    const source = () => other.evaluate(() => [...document.images].find((i) => i.src.includes('/object/sign/post-media/') && i.naturalWidth > 0)?.src);
    const until = async (ok) => { for (let i = 0; i < 60; i++) { const s = await source(); if (s && ok(s)) return s; await new Promise((r) => setTimeout(r, 250)); } return assert.fail('no picture'); };
    const old = await until(() => true);
    await new Promise((r) => setTimeout(r, 1200)); // a link made in the same second would be the same
    await other.clock.fastForward('56:00');
    await other.evaluate(() => [...document.images].find((i) => i.src.includes('/object/sign/post-media/')).dispatchEvent(new Event('error')));
    await until((s) => s !== old);
    await other.context().close();
  });
  await check('after the account becomes private, a stranger gets neither the post nor a link to the picture', async () => {
    const path = picturePath();
    sql(`update public.profiles set is_private = true where id = '${writer.id}'`);
    const client = await signedIn(reader);
    const { data, error } = await client.storage.from('post-media').createSignedUrl(path, 60);
    assert.ok(error && !data, 'no signed address');
    assert.equal((await client.from('posts').select('id').eq('user_id', writer.id)).data.length, 0);
    assert.ok((await (await signedIn(writer)).storage.from('post-media').createSignedUrl(path, 60)).data, 'the writer still can');
  });
  await check('no page errors', () => assert.deepEqual(errors, []));
} finally {
  await browser.close();
  cleanUp();
}
process.exit(done() ? 1 : 0);
