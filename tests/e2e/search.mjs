// Search: what is found, by whom, and what happens when the index is away, against the LOCAL stack.
// Usage: node scripts/web-local.mjs build && node scripts/web-local.mjs start, then: node tests/e2e/search.mjs
// Start the site with ELASTICSEARCH_URL, ELASTICSEARCH_API_KEY and CRON_SECRET (docs/SEARCH.md), and give this test the same
// CRON_SECRET. ENGINE=database expects the database's results: without those settings, or with an address that does not answer.
// (CHROMIUM=<path> uses an installed browser, SHOTS=<folder> saves screenshots)
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { checker, chooseTopic, member, openAs, service, sessionOf, signedIn, sql, tooWide, WEB } from './admin-people.mjs';

const engine = process.env.ENGINE ?? 'elasticsearch';
const indexed = engine === 'elasticsearch';
const { check, done } = checker();
const [writer, reader, hermit] = await Promise.all([member('qa_search_writer', 'Zsófia Marchetti'), member('qa_search_reader', 'Tobias Quill'), member('qa_search_hermit', 'Perpetua Hollow')]);
const all = `('${writer.id}', '${reader.id}', '${hermit.id}')`;
const cleanUp = () => sql(`update public.profiles set community_terms_accepted_at = now(), is_private = false where id in ${all}; delete from public.blocked_users where blocker_user_id in ${all}; delete from public.follow_requests where follower_user_id in ${all}; delete from public.posts where user_id in ${all}; delete from public.updates where user_id in ${all};`);
cleanUp();
const [writing, reading, hiding] = await Promise.all([writer, reader, hermit].map(signedIn));
const tokens = new Map([[writer, writing], [reader, reading], [hermit, hiding]].map(([p, c]) => [p, c]));
const tokenOf = async (person) => (await sessionOf(tokens.get(person))).access_token;
const mark = `q${randomUUID().slice(0, 7).replace(/[0-9]/g, (d) => 'ghijklmnop'[d])}`; // one word, letters only

const post = async (path, token, body) => {
  const res = await fetch(`${WEB}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const ask = async (person, type, q, more = {}) => {
  const res = await post('/api/search', await tokenOf(person), { type, q, ...more });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  if (q) assert.equal(res.body.engine, engine);
  return res.body;
};
const ids = async (...args) => (await ask(...args)).items.map((i) => i.id);
const cron = (secret = process.env.CRON_SECRET) => fetch(`${WEB}/api/search/sync`, { headers: { Authorization: `Bearer ${secret}` } }).then(async (r) => ({ status: r.status, body: await r.json() }));
const until = async (read, want, ms = 12_000) => {
  const end = Date.now() + ms;
  for (;;) {
    const now = await read();
    if (want(now)) return now;
    assert.ok(Date.now() < end, `still ${JSON.stringify(now)?.slice(0, 200)}`);
    await new Promise((r) => setTimeout(r, 400));
  }
};
const write = (person, rows) => service.from('posts').insert(rows.map((row) => ({ id: randomUUID(), user_id: person.id, domain: 'tech', post_type: 'text', is_private: false, created_at: new Date().toISOString(), ...row }))).select('id').then(({ data, error }) => { if (error) throw error; return data.map((r) => r.id); });
/** Everything the database changed is in the index. */
const caughtUp = async () => {
  if (!indexed) return;
  await until(async () => (await cron()).body, (b) => b.finished && b.queue.waiting === 0);
  await new Promise((r) => setTimeout(r, 1200)); // the index shows changes once a second
};

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const shot = (page, name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}-${engine}.png` });
const errors = [];
const open = async (client, viewport, path) => {
  const context = await openAs(browser, client, { viewport });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text().slice(0, 300)));
  await page.goto(WEB + path);
  return page;
};

try {
  await check('only members can search, and only with a valid request', async () => {
    const token = await tokenOf(reader);
    assert.equal((await post('/api/search', null, { type: 'post', q: 'a' })).status, 401);
    assert.equal((await post('/api/search/sync', null, {})).status, 401);
    for (const body of [{}, { type: 'messages', q: 'a' }, { type: 'post', q: 'a'.repeat(101) }, { type: 'post', q: 'a', limit: 500 }, { type: 'post', q: 'a', cursor: 'eyJhZnRlciI6W119' }, { type: 'post', q: 'a', topic: '"},{"' }]) assert.equal((await post('/api/search', token, body)).status, 400, JSON.stringify(body).slice(0, 80));
    assert.equal((await cron('wrong')).status, 404);
  });

  if (!indexed) {
    await check('while the index is away, changes wait in the queue with the reason', async () => {
      await write(writer, [{ content: `Waiting ${mark}` }]);
      const res = await cron();
      if (!process.env.CRON_SECRET || res.body.configured === false) return;
      assert.equal(res.status, 503);
      assert.ok(!/127\.0\.0\.1|ApiKey/.test(JSON.stringify(res.body)));
      assert.ok(Number(sql(`select count(*) from app_private.search_queue q join public.posts p on p.id = q.item_id where p.content = 'Waiting ${mark}'`)) === 1);
    });
  } else {
    await check('the index fills itself', () => caughtUp());
  }

  const page = await open(writing, { width: 1280, height: 900 }, '/');
  let made;
  await check('a new post can be found a moment after it was written', async () => {
    await page.getByRole('button', { name: "What's on your mind?" }).click();
    const composer = page.getByRole('form', { name: 'New post' });
    await composer.getByLabel('Post text').fill(`Kubernetes autoscaling notes ${mark}`);
    await chooseTopic(composer, 'Design');
    await composer.getByRole('button', { name: 'Post', exact: true }).click();
    await composer.waitFor({ state: 'detached' });
    made = sql(`select id from public.posts where content like '%${mark}' and user_id = '${writer.id}' and content like 'Kube%'`);
    await until(() => ids(reader, 'post', mark), (found) => found.includes(made));
  });
  await check('a post is found by a beginning, by its author and by its topic', async () => {
    for (const q of [mark.slice(0, 6), 'Marchetti', 'marchet', 'kubernetes autoscaling', 'AUTOSCALING', 'esign']) assert.ok((await ids(reader, 'post', q)).includes(made) || (q === 'esign' && indexed), q);
    assert.ok((await ids(reader, 'post', mark, { topic: 'design' })).includes(made));
    assert.ok(!(await ids(reader, 'post', mark, { topic: 'finance' })).includes(made));
    assert.ok((await ids(reader, 'profile', 'marchet')).includes(writer.id));
    assert.ok((await ids(reader, 'profile', '@qa_search_writer')).includes(writer.id));
    assert.ok(!(await ids(reader, 'profile', 'Tobias Quill')).includes(reader.id), 'the member themself');
  });
  if (indexed) {
    await check('typing mistakes, missing accents, words apart and parts of words still find it', async () => {
      for (const q of ['kubernets', 'Kuberentes autoscalng', `marchetti ${mark}`, `${mark} design`, 'autoscaling kubernetes marchetti', 'bernetes']) assert.ok((await ids(reader, 'post', q)).includes(made), q);
      for (const q of ['Zsofia', 'zsófia', 'Zsofa', 'rchett']) assert.ok((await ids(reader, 'profile', q)).includes(writer.id), q);
      assert.deepEqual(await ids(reader, 'post', `${mark} giraffe`), [], 'every word has to fit');
      assert.deepEqual(await ids(reader, 'post', '!!! ???'), []);
    });
    await check('the best fit comes first, then the newer one', async () => {
      const old = new Date(Date.now() - 200 * 86400_000).toISOString();
      const [inside, whole, older] = await write(writer, [{ content: `x${mark}rank is part of a longer word` }, { content: `${mark}rank is the word` }, { content: `${mark}rank is the word`, created_at: old }]);
      const [typo] = await write(writer, [{ content: `${mark}ramk is the word` }]);
      await caughtUp();
      const found = await ids(reader, 'post', `${mark}rank`);
      assert.deepEqual(found.slice(0, 2), [whole, older]);
      assert.deepEqual(new Set(found.slice(2)), new Set([inside, typo]));
    });
    await check('code is found by what it says and by its language, also by the short name', async () => {
      const [code] = await write(writer, [{ content: '', post_type: 'code', code_snippet: `fn ${mark}fn() {}`, code_language: 'rust' }]);
      await caughtUp();
      assert.ok((await ids(reader, 'post', `${mark}fn`)).includes(code));
      for (const q of ['rust', 'rs']) assert.ok((await ids(reader, 'post', `${q} ${mark}fn`)).includes(code), q);
    });
  }
  await check('an edited post is found by its new words only', async () => {
    const [id] = await write(writer, [{ content: `${mark}before` }]);
    await caughtUp();
    assert.deepEqual(await ids(reader, 'post', `${mark}before`), [id]);
    sql(`update public.posts set content = '${mark}after' where id = '${id}'`);
    await caughtUp();
    assert.ok(!(await ids(reader, 'post', `${mark}before`)).includes(id));
    assert.deepEqual(await ids(reader, 'post', `${mark}after`), [id]);
  });
  await check('what is private, blocked, ended or deleted is never returned, even before the index knows', async () => {
    const [open1, secret, gone] = await write(writer, [{ content: `${mark}vis open` }, { content: `${mark}vis secret`, is_private: true }, { content: `${mark}vis gone` }]);
    const [hidden] = await write(hermit, [{ content: `${mark}vis hidden` }]);
    const day = 86400_000;
    const { data: [live, ended], error } = await service.from('updates').insert([[1, 'live'], [0.5, 'ended']].map(([d, text]) => ({ id: randomUUID(), user_id: writer.id, category_id: 'tech', content: `${mark}vis ${text}`, media_type: 'none', expires_at: new Date(Date.now() + d * day).toISOString() }))).select('id');
    assert.equal(error, null);
    await caughtUp();
    sql(`update public.profiles set is_private = true where id = '${hermit.id}'; update public.updates set expires_at = now() - interval '1 minute' where id = '${ended.id}'; delete from public.posts where id = '${gone}';`);
    assert.deepEqual(await ids(reader, 'post', `${mark}vis`), [open1]);
    assert.ok((await ids(writer, 'post', `${mark}vis`)).includes(secret), 'the writer finds their own');
    assert.ok((await ids(hermit, 'post', `${mark}vis`)).includes(hidden));
    const following = async (person) => ids(person, 'update', `${mark}vis`);
    assert.deepEqual(await following(writer), [live.id]);
    sql(`insert into public.blocked_users (blocker_user_id, blocked_user_id) values ('${writer.id}', '${reader.id}')`);
    assert.deepEqual(await ids(reader, 'post', `${mark}vis`), []);
    assert.deepEqual(await following(reader), []);
    assert.ok(!(await ids(reader, 'profile', 'Marchetti')).includes(writer.id));
    sql(`delete from public.blocked_users where blocker_user_id = '${writer.id}'; update public.profiles set is_private = false where id = '${hermit.id}';`);
    await caughtUp();
    if (indexed) assert.equal(sql(`select count(*) from app_private.search_queue`), '0');
  });
  await check('pages follow each other without gaps or repeats, past what the member may not see', async () => {
    await write(writer, Array.from({ length: 70 }, (_, i) => ({ content: `${mark}zoological ${i}`, is_private: i % 7 !== 0 && i < 50, created_at: new Date(Date.now() - i * 60_000).toISOString() })));
    await caughtUp();
    const visible = Number(sql(`select count(*) from public.posts where content like '${mark}zoological%' and not is_private`));
    const seen = [];
    let cursor;
    for (let i = 0; i < 12; i++) {
      const answer = await ask(reader, 'post', `${mark}zoological`, { cursor, limit: 7 });
      seen.push(...answer.items.map((p) => p.id));
      cursor = answer.next ?? undefined;
      if (!cursor) break;
    }
    assert.equal(new Set(seen).size, seen.length);
    assert.equal(seen.length, visible);
  });

  const other = await open(reading, { width: 1280, height: 900 }, '/search');
  const field = other.getByRole('searchbox');
  const cards = other.locator('.search-post-result-card:not(.is-loading)');
  await check('the page searches while typing, in every kind, and loads more on scrolling', async () => {
    await field.pressSequentially(`${mark}vis`, { delay: 30 });
    await other.getByRole('heading', { name: 'Posts', exact: true }).waitFor();
    await cards.filter({ hasText: `${mark}vis open` }).first().waitFor();
    // People of the words before may still be shown for a moment; these words fit nobody.
    await other.locator('.profile-result-item').first().waitFor({ state: 'detached' });
    assert.deepEqual(await ids(reader, 'profile', `${mark}vis`), []);
    await shot(other, 'search-all');
    await other.getByRole('tab', { name: 'Posts', exact: true }).click();
    await field.fill(`${mark}zoological`);
    await until(() => cards.count(), (n) => n === 20 || n > 20);
    await until(async () => { await cards.last().scrollIntoViewIfNeeded(); return cards.count(); }, (n) => n === 28);
    await other.getByRole('button', { name: 'Show more' }).waitFor({ state: 'detached' });
  });
  await check('nothing found says so, and a failure can be tried again', async () => {
    await field.fill(`${mark}nothing`);
    await other.getByText(`No results for “${mark}nothing”`).waitFor();
    await other.route('**/api/search', (r) => r.fulfill({ status: 503, json: { error: 'x' } }));
    await field.fill(`${mark}after`);
    await other.getByText('Search did not load').waitFor();
    await shot(other, 'search-failed');
    await other.unroute('**/api/search');
    await other.getByRole('button', { name: 'Try again' }).click();
    await cards.filter({ hasText: `${mark}after` }).waitFor();
  });
  await check('an update is found and opens, and closing it goes back to the results', async () => {
    sql(`insert into public.follow_requests (follower_user_id, following_user_id, status) values ('${reader.id}', '${writer.id}', 'accepted') on conflict do nothing`);
    await other.getByRole('tab', { name: 'Updates', exact: true }).click();
    await field.fill(`${mark}vis`);
    await cards.filter({ hasText: `${mark}vis live` }).waitFor();
    assert.equal(await cards.count(), 1);
    await shot(other, 'search-updates');
    await cards.first().press('Enter');
    await other.getByRole('button', { name: 'Close updates' }).click();
    await cards.first().waitFor();
    assert.equal(await field.inputValue(), `${mark}vis`);
  });
  await check('the quick search suggests people and hands its words to the page', async () => {
    await other.goto(WEB);
    await other.keyboard.press('Control+k');
    const quick = other.getByRole('dialog', { name: 'Command palette' });
    await quick.getByRole('combobox').fill('marchet');
    await quick.getByRole('option', { name: /Zsófia Marchetti/ }).waitFor();
    await shot(other, 'search-quick');
    await quick.getByRole('option', { name: /Search everything/ }).click();
    await until(() => other.getByRole('searchbox').inputValue(), (v) => v === 'marchet');
    await other.locator('.profile-result-item').filter({ hasText: 'Zsófia Marchetti' }).waitFor();
  });
  await check('on a phone nothing is too wide', async () => {
    const phone = await open(reading, { width: 360, height: 740 }, '/search');
    await phone.getByRole('searchbox').fill(mark.slice(0, 7));
    await phone.locator('.profile-result-item').first().waitFor({ state: 'detached' });
    await phone.locator('.search-post-result-card:not(.is-loading)').first().waitFor();
    assert.deepEqual(await tooWide(phone), []);
    await shot(phone, 'search-phone');
  });
  await check('no errors on the pages', () => assert.deepEqual(errors, []));
} finally {
  await browser.close();
  cleanUp();
}
process.exit(done() ? 1 : 0);
