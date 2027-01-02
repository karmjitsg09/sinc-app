// Likes, saves, follows and profile edits show at once and are undone with a message when the server refuses them;
// edited data is not served from the cache; pictures below the fold load late and do not move the page.
// Against the LOCAL Supabase stack. Usage: node scripts/web-local.mjs build && node scripts/web-local.mjs start,
// then: node tests/e2e/instant-updates.mjs   (CHROMIUM=<path> uses an installed browser, SHOTS=<folder> saves screenshots)
import { chromium } from 'playwright';
import { adminClient, ensureUser, getLocalStack, signedInClient } from '../../scripts/local-supabase.mjs';

const WEB = process.env.BASE_URL ?? 'http://localhost:3100';
const SHOTS = process.env.SHOTS;
const stack = getLocalStack();
const admin = adminClient(stack);
const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};
const assert = (ok, why) => {
  if (!ok) throw new Error(why);
};

const email = 'qa-instant-viewer@sinc.test';
const me = await ensureUser(admin, email, 'Ivy Instant');
const author = await ensureUser(admin, 'qa-instant-author@sinc.test', 'Otto Author');
const ids = [me.id, author.id];
must(await admin.from('profiles').update({ onboarding_completed: true, is_private: false }).in('id', ids));
must(await (await signedInClient(stack, email, me.password)).rpc('confirm_signup_terms'));
must(await admin.from('posts').delete().in('user_id', ids));
must(await admin.from('profile_projects').delete().eq('user_id', me.id));
must(await admin.from('follow_requests').delete().or(`follower_user_id.in.(${ids}),following_user_id.in.(${ids})`));
// The oldest first, so "Instant post 0" is at the top of the feed.
for (let i = 9; i >= 0; i--) must(await admin.from('posts').insert({ user_id: author.id, content: `Instant post ${i}`, domain: 'tech', post_type: 'image', image_url: `https://pictures.invalid/${i}.png` }));

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
await context.route(/supabase\.co/, (r) => r.abort()); // never a hosted project
const picturesAsked = [];
await context.route(/pictures\.invalid/, async (r) => {
  picturesAsked.push(r.request().url());
  await new Promise((resolve) => setTimeout(resolve, 1200));
  await r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="400"><rect width="1600" height="400" fill="teal"/></svg>' });
});
const page = await context.newPage();
page.setDefaultTimeout(10_000);
const problems = [];
page.on('pageerror', (e) => problems.push(e.message));

let failed = 0;
async function check(name, work) {
  try {
    await work();
    console.log(`PASS ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}\n     ${String(e.message ?? e).split('\n').slice(0, 5).join('\n     ')}`);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/failed-${failed}.png` });
  }
}

/** Holds back every change to a table until `finish` is called, then lets it through or refuses it. */
async function hold(table) {
  let release;
  const decided = new Promise((resolve) => { release = resolve; });
  const url = new RegExp(`/rest/v1/${table}(\\?|$)`);
  const handler = async (r) => {
    if (!['POST', 'PATCH', 'DELETE'].includes(r.request().method())) return r.fallback();
    return (await decided) ? r.continue() : r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"Test refusal"}' });
  };
  await page.route(url, handler);
  return async (ok) => {
    const answered = page.waitForResponse((res) => url.test(res.url()) && res.request().method() !== 'GET' && res.request().method() !== 'OPTIONS');
    release(ok);
    await answered;
    await page.unroute(url, handler);
  };
}
const until = async (read, why) => {
  for (const end = Date.now() + 5000; Date.now() < end;) {
    if (await read()) return;
    await page.waitForTimeout(50);
  }
  throw new Error(why);
};
const message = (text) => page.locator('[role=alert], [role=status]').filter({ hasText: text }).first().waitFor();

await page.goto(`${WEB}/login`);
await page.locator('#email').fill(email);
await page.locator('#password').fill(me.password);
await page.getByRole('button', { name: 'Sign In', exact: true }).click();
await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30_000 });

await check('pictures: a late picture does not move the page, and far ones are not loaded', async () => {
  picturesAsked.length = 0;
  await page.goto(`${WEB}/`);
  await page.getByText('Instant post 1', { exact: true }).waitFor();
  const second = page.getByText('Instant post 1', { exact: true });
  const picture = page.locator('img[src*="pictures.invalid/0.png"]');
  const loaded = () => picture.evaluate((i) => i.complete && i.naturalWidth > 0);
  assert(!(await loaded()), 'the picture was there too early to measure anything');
  await page.waitForTimeout(300);
  const gap = async () => (await second.boundingBox()).y - (await picture.boundingBox()).y;
  const before = await gap();
  await until(loaded, 'the picture never arrived');
  assert(Math.abs((await gap()) - before) < 1, `the next post moved by ${(await gap()) - before}px`);
  const asked = new Set(picturesAsked).size;
  assert(asked < 10, `all ${asked} pictures were loaded at once`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/feed.png` });
});

const like = page.locator('button[title="Like"], button[title="Unlike"]').first();
const liked = async () => (await like.getAttribute('title')) === 'Unlike';
for (const ok of [false, true]) {
  await check(`like: at once${ok ? ', and kept' : ', and undone with a message when refused'}`, async () => {
    const finish = await hold('post_likes');
    await like.click();
    await until(liked, 'the like did not show before the server answered');
    await finish(ok);
    if (!ok) await message('Unable to update like');
    await until(async () => (await liked()) === ok, 'wrong state after the answer');
  });
}
const save = page.locator('.post-action-btn[aria-pressed]').first();
const saved = async () => (await save.getAttribute('aria-pressed')) === 'true';
for (const ok of [false, true]) {
  await check(`save: at once${ok ? ', and kept' : ', and undone with a message when refused'}`, async () => {
    const finish = await hold('post_saves');
    await save.click();
    await until(saved, 'the save did not show before the server answered');
    await finish(ok);
    if (!ok) await message('Unable to update save');
    await until(async () => (await saved()) === ok, 'wrong state after the answer');
  });
}
await check('likes and saves are in the database', async () => {
  for (const table of ['post_likes', 'post_saves']) {
    const rows = must(await admin.from(table).select('id').eq('user_id', me.id));
    assert(rows.length === 1, `${table}: ${rows.length} rows`);
  }
});
await check('follow: at once, and undone with a message when refused', async () => {
  const button = page.locator('.rec-follow-btn', { hasText: 'Follow' }).and(page.locator(':enabled')).first();
  const row = page.locator('.recommended-user-row').filter({ has: button }).first();
  const name = await row.locator('.rec-user-name').innerText();
  const mine = page.locator('.recommended-user-row', { hasText: name }).locator('.rec-follow-btn');
  const finish = await hold('follow_requests');
  await mine.click();
  await until(async () => /Following|Requested/.test(await mine.innerText()), 'the follow did not show before the server answered');
  await finish(false);
  await page.getByRole('alert').first().waitFor();
  await until(async () => /^\s*Follow\s*$/.test(await mine.innerText()), 'the button did not go back');
});

const title = page.getByPlaceholder('e.g. Distributed Task Engine');
const about = page.getByPlaceholder(/Briefly describe what this project does/);
const submit = page.locator('form button[type="submit"]');
await page.goto(`${WEB}/profile/projects`);
await check('a refused form save: shown at once, then removed, and the form is back with the typed text', async () => {
  await page.getByRole('button', { name: /Add/ }).first().click();
  await title.fill('Refused project');
  await about.fill('Text that must not be lost');
  const finish = await hold('profile_projects');
  await submit.click();
  await page.getByText('Refused project').first().waitFor();
  assert((await title.count()) === 0, 'the form stayed open');
  await finish(false);
  await title.waitFor();
  assert((await title.inputValue()) === 'Refused project' && (await about.inputValue()) === 'Text that must not be lost', 'the typed text was lost');
  assert((await page.locator('h3, h4').filter({ hasText: 'Refused project' }).count()) === 0, 'the project is still in the list');
});
await check('saving again works, and the cached profile shows the new project', async () => {
  await title.fill('Kept project');
  await submit.click();
  await message('Project added successfully');
  await page.reload();
  await page.getByText('Kept project').first().waitFor();
  assert(must(await admin.from('profile_projects').select('id').eq('user_id', me.id)).length === 1, 'not saved exactly once');
});
await check('a refused delete: gone at once, then back', async () => {
  const finish = await hold('profile_projects');
  await page.getByRole('button', { name: /Delete/ }).first().click();
  const confirm = page.getByRole('button', { name: /^(Delete|Yes|Confirm)/ });
  if ((await confirm.count()) > 1) await confirm.last().click();
  await until(async () => (await page.getByText('Kept project', { exact: true }).count()) === 0, 'the project stayed in the list');
  await page.getByRole('button', { name: 'Close notification' }).last().click(); // no longer wanted back, so now it is sent
  await finish(false);
  await page.getByText('Kept project').first().waitFor();
});
await check('no page errors', async () => assert(!problems.length, problems.join('; ')));
await browser.close();
must(await admin.from('posts').delete().in('user_id', ids)); // their pictures cannot load, which other tests would report
process.exit(failed ? 1 : 0);
