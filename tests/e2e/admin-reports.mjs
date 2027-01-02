// The admin area, part 2, in a real browser against the LOCAL stack: reports, decisions, files, blocked words,
// and what the member concerned sees on the website.
// Usage: as for admin-team.mjs. Run after it, or alone: it brings its own team.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';
import { signedInClient } from '../../scripts/local-supabase.mjs';
import { api, checker, leaveTeam, member, ok, openAs, service, sessionOf, sql, stack, teamLogin, tooWide, WEB } from './admin-people.mjs';

const { check, done } = checker();
const [owner, mod, sup, bad, reporter, watcher] = await Promise.all([
  member('qa_owner', 'Asha Rao'), member('qa_mod', 'Ben Ortiz'), member('qa_support', 'Chen Li'),
  member('qa_bad', 'Eli Stone'), member('qa_reporter', 'Farah Aziz'), member('qa_watcher', 'Goran Ilic'),
]);
const mine = [bad, reporter, watcher].map((p) => `'${p.id}'`).join(',');
const cleanUp = () => sql(`set session_replication_role = replica;
  delete from public.content_reports where target_user_id in (${mine}) or reporter_id in (${mine});
  delete from public.member_suspensions where user_id in (${mine}); delete from public.member_notices where user_id in (${mine});
  delete from public.posts where user_id in (${mine}); delete from public.domain_messages where user_id in (${mine});
  delete from public.moderation_blocked_terms where term like 'qazorp%'; update auth.users set banned_until = null where id in (${mine});`);
cleanUp();
sql(`update public.profiles set community_terms_accepted_at = now() where id in (${mine});
  update public.profiles set domains = '{tech}' where id in ('${watcher.id}', '${reporter.id}');`);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const problems = [];
const shot = async (page, name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
const watch = (page) => {
  page.setDefaultTimeout(8_000);
  page.on('pageerror', (e) => problems.push(e.message));
  // 56399: pictures of older local test data that point at a stack that no longer runs.
  page.on('console', (m) => m.type() === 'error' && !/40[0349]|422/.test(m.text()) && !m.location().url.includes(':56399/') && problems.push(m.text().slice(0, 200)));
  return page;
};
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAAEklEQVR4nGP8z4APMOGVHbHSAEEsARN4kHiqAAAAAElFTkSuQmCC', 'base64');
const badClient = await signedInClient(stack, bad.email, bad.password);
const reporterClient = await signedInClient(stack, reporter.email, reporter.password);
const report = async (target_type, target_id, reason, details) => ok(await reporterClient.from('content_reports').insert({ target_type, target_id, reason, details }));
const post = async (content, withFile) => {
  const id = randomUUID();
  const path = `posts/${bad.id}/${id}/a.png`;
  if (withFile) ok(await badClient.storage.from('post-media').upload(path, png, { contentType: 'image/png' }));
  ok(await badClient.from('posts').insert({ id, user_id: bad.id, content, image_url: withFile ? `${stack.url}/storage/v1/object/public/post-media/${path}` : null }));
  return { id, path };
};
const fileExists = async (path) => Boolean((await service.storage.from('post-media').download(path)).data);
const decide = (page, name) => page.getByRole('group', { name: 'Decide' }).getByRole('button', { name, exact: true }).click();
const dialog = (page) => page.getByRole('dialog');
const token = async (client) => (await sessionOf(client)).access_token;

try {
  const [first, second, third, fourth] = await Promise.all([post('First bad post', true), post('Second bad post'), post('Third bad post'), post('Fourth bad post')]);
  for (const [p, reason, details] of [[first, 'spam', 'Selling fake courses'], [second, 'harassment', null], [third, 'hate', null], [fourth, 'violence', null]]) await report('post', p.id, reason, details);
  sql(`update public.content_reports set created_at = now() - interval '30 hours' where target_id = '${first.id}'; update public.content_reports set created_at = now() - interval '7 hours' where target_id = '${second.id}';`);

  const [{ client: ownerClient }, { client: modClient }, { client: supClient }] = await Promise.all([teamLogin(owner, 'owner'), teamLogin(mod, 'moderator'), teamLogin(sup, 'support')]);
  const page = watch(await (await openAs(browser, modClient)).newPage());
  const inList = (words) => page.locator('.adm-report-row').filter({ hasText: words });

  await check('queue: oldest first, late ones marked, person and reason shown', async () => {
    await page.goto(`${WEB}/admin/reports`);
    await inList('First bad post').waitFor();
    const rows = await page.locator('.adm-report-row').filter({ hasText: '@qa_bad' }).allInnerTexts();
    assert.deepEqual(rows.map((r) => /(First|Second|Third|Fourth) bad/.exec(r)[1]).slice(0, 2), ['First', 'Second']);
    assert.match(rows[0], /Late/);
    assert.doesNotMatch(rows[1], /Late/);
    assert.match(rows[0], /Spam or scam/);
  });
  await check('detail: words, report text, picture through the server, never who reported', async () => {
    await inList('First bad post').click();
    const detail = page.locator('.adm-detail');
    await detail.getByText('Selling fake courses').waitFor();
    await detail.getByRole('button', { name: /a\.png/ }).click();
    const image = detail.getByRole('img', { name: /Reported file/ });
    await image.waitFor();
    assert.ok(await image.evaluate((i) => i.complete && i.naturalWidth > 0));
    assert.match(await image.getAttribute('src'), /^blob:/);
    assert.doesNotMatch(await page.locator('.adm-reports').innerText(), /qa_reporter|Farah/);
    await shot(page, 'reports-desktop');
  });
  await check('a reason is required, then removing deletes post and file and keeps the words for the team', async () => {
    await decide(page, 'Remove');
    const confirm = dialog(page).getByRole('button', { name: 'Remove', exact: true });
    await confirm.click();
    await dialog(page).getByText('Write a reason of at least 5 characters.').waitFor();
    await dialog(page).getByLabel('Reason').fill('Selling things that do not exist is not allowed.');
    await shot(page, 'reports-remove');
    await confirm.click();
    await dialog(page).waitFor({ state: 'detached' });
    assert.equal(ok(await service.from('posts').select('id').eq('id', first.id)).length, 0);
    assert.equal(await fileExists(first.path), false);
    await page.locator('.adm-detail').getByText('Second bad post').waitFor(); // the next one opens
    await page.goto(`${WEB}/admin/reports?tab=completed&item=post.${first.id}`);
    await page.locator('.adm-detail').getByText('First bad post').waitFor();
    assert.match(await page.locator('.adm-detail').innerText(), /kept for 90 days/);
  });
  await check('moderator warns, and suspends for 3 days with the post removed too', async () => {
    await page.goto(`${WEB}/admin/reports?item=post.${second.id}`);
    await decide(page, 'Warn');
    await dialog(page).getByLabel('Reason').fill('Please keep it friendly.');
    await dialog(page).getByLabel(/Also remove/).uncheck();
    await dialog(page).getByRole('button', { name: 'Send warning' }).click();
    await dialog(page).waitFor({ state: 'detached' });
    assert.equal(ok(await service.from('posts').select('id').eq('id', second.id)).length, 1);
    await page.goto(`${WEB}/admin/reports?item=post.${third.id}`);
    await decide(page, 'Suspend');
    const select = dialog(page).getByLabel('For how long');
    assert.deepEqual(await select.locator('option').allInnerTexts(), ['1 day', '3 days', '7 days', '14 days', '30 days']);
    await select.selectOption('3');
    await dialog(page).getByLabel('Reason').fill('Repeated insults after a warning.');
    await dialog(page).getByRole('button', { name: 'Suspend for 3 days' }).click();
    await dialog(page).waitFor({ state: 'detached' });
    assert.equal(ok(await service.from('posts').select('id').eq('id', third.id)).length, 0);
  });
  await check('the member sees the suspension page, then each notice until confirmed, and cannot post', async () => {
    const p = watch(await (await openAs(browser, badClient)).newPage());
    await p.goto(WEB);
    await p.getByRole('heading', { name: 'Your account is suspended' }).waitFor();
    await p.getByText('Repeated insults after a warning.').waitFor();
    assert.match(await p.locator('main').innerText(), /ends by itself on/);
    assert.doesNotMatch(await p.locator('main').innerText(), /qa_|Farah|Ben/);
    await shot(p, 'member-suspended');
    await p.getByRole('button', { name: 'Continue to SINC' }).click();
    await dialog(p).getByText('Selling things that do not exist is not allowed.').waitFor();
    await p.keyboard.press('Escape');
    assert.equal(await dialog(p).count(), 1);
    await shot(p, 'member-notice');
    for (let left = ok(await badClient.rpc('my_notices')).length; left > 0; left--) {
      await dialog(p).getByRole('button', { name: 'I understand' }).click();
      await p.waitForTimeout(400);
    }
    await dialog(p).waitFor({ state: 'detached' });
    assert.equal(ok(await badClient.rpc('my_notices')).length, 0);
    const { error } = await badClient.from('posts').insert({ user_id: bad.id, content: 'still here' });
    assert.match(error.message, /suspended/i);
    await p.context().close();
  });
  await check('moderators cannot ban by calling the server directly, nor decide what was passed to an owner', async () => {
    const access = await token(modClient);
    const input = { p_type: 'post', p_id: fourth.id, p_reason: 'a good reason', p_remove: false };
    assert.equal((await api('decide-report', access, { ...input, p_decision: 'ban_member' })).body.code, 'not_allowed');
    assert.equal((await api('decide-report', access, { ...input, p_decision: 'suspend_member', p_days: 31 })).status, 403);
    await page.goto(`${WEB}/admin/reports?item=post.${fourth.id}`);
    await decide(page, 'Ask an owner');
    await dialog(page).getByLabel('Note').fill('Looks like a ban evader to me.');
    await dialog(page).getByRole('button', { name: 'Ask an owner' }).click();
    await dialog(page).waitFor({ state: 'detached' });
    assert.notEqual((await api('decide-report', access, { ...input, p_decision: 'no_violation' })).status, 200);
  });
  const ownerPage = watch(await (await openAs(browser, ownerClient, { colorScheme: 'dark' })).newPage());
  await check('owner bans: name typed, login ends and is refused with a clear text', async () => {
    await ownerPage.goto(`${WEB}/admin/reports?tab=owner&item=post.${fourth.id}`);
    await ownerPage.locator('.adm-report-row').getByText(/Looks like a ban evader/).waitFor();
    await shot(ownerPage, 'reports-owner-dark');
    await decide(ownerPage, 'Suspend permanently');
    await dialog(ownerPage).getByLabel('Reason').fill('Account made to get around a ban.');
    const confirm = dialog(ownerPage).getByRole('button', { name: 'Suspend permanently' });
    await confirm.click();
    await dialog(ownerPage).getByText('Type qa_bad to confirm.').waitFor();
    await dialog(ownerPage).getByLabel(/qa_bad/).fill('qa_bad');
    await confirm.click();
    await dialog(ownerPage).waitFor({ state: 'detached' });
    const { error } = await createClient(stack.url, stack.anonKey, { auth: { persistSession: false } }).auth.signInWithPassword({ email: bad.email, password: bad.password });
    assert.equal(error?.code, 'user_banned');
    const p = watch(await (await openAs(browser, null)).newPage());
    await p.goto(`${WEB}/login`);
    await p.locator('input[type="email"], input[name="email"]').first().fill(bad.email);
    await p.locator('input[type="password"]').first().fill(bad.password);
    await p.keyboard.press('Enter');
    await p.getByText(/suspended permanently/).waitFor();
    await p.context().close();
  });
  await check('lifting the ban opens the login again', async () => {
    assert.equal((await api('lift-suspension', await token(ownerClient), { p_user_id: bad.id, p_reason: 'Wrong person' })).status, 200);
    await signedInClient(stack, bad.email, bad.password);
  });
  await check('support: only what they passed on; the report queue and files stay closed', async () => {
    const access = await token(supClient);
    assert.equal((await api('raise-report', access, { p_user_id: bad.id, p_reason: 'spam', p_note: 'Three members wrote to us.' })).status, 200);
    for (const [call, body] of [['reports', { p_tab: 'waiting' }], ['report', { p_type: 'post', p_id: second.id }], ['file', { p_type: 'post', p_id: second.id, p_n: 0 }], ['words', {}]]) assert.equal((await api(call, access, body)).status, 403, call);
    const p = watch(await (await openAs(browser, supClient)).newPage());
    await p.goto(`${WEB}/admin/reports`);
    await p.getByText('Three members wrote to us.').waitFor();
    assert.equal(await p.getByRole('link', { name: /Blocked words/ }).count(), 0);
    await shot(p, 'support-passed');
    await p.context().close();
  });
  await check('files: members, guessed numbers and typed paths get nothing', async () => {
    const plain = await token(reporterClient);
    assert.equal((await api('file', plain, { p_type: 'post', p_id: second.id, p_n: 0 })).status, 403);
    assert.equal((await api('file', null, { p_type: 'post', p_id: second.id, p_n: 0 })).status, 401);
    const access = await token(modClient);
    assert.notEqual((await api('file', access, { p_type: 'post', p_id: second.id, p_n: 7 })).status, 200);
    assert.notEqual((await api('file', access, { bucket: 'post-media', path: first.path })).status, 200);
  });
  await check('blocked words: add, refused in a post, search, remove', async () => {
    await page.goto(`${WEB}/admin/words`);
    await page.getByRole('button', { name: 'Add a word' }).click();
    await dialog(page).getByLabel('Word or phrase').fill('qazorp deal');
    await dialog(page).getByLabel('Category').selectOption('scam');
    await dialog(page).getByRole('button', { name: 'Block', exact: true }).click();
    await dialog(page).waitFor({ state: 'detached' });
    assert.ok((await reporterClient.from('posts').insert({ user_id: reporter.id, content: 'A QAZORP deal for you' })).error);
    await page.getByLabel('Search').fill('qazorp');
    await page.locator('.adm-word-row').getByText('qazorp deal').waitFor();
    await shot(page, 'words-desktop');
    await page.getByRole('button', { name: 'Remove qazorp deal' }).click();
    await dialog(page).getByRole('button', { name: 'Remove from the list' }).click();
    await page.getByText(/No word matches|No words are blocked/).waitFor();
    assert.equal((await reporterClient.from('posts').insert({ user_id: reporter.id, content: 'A QAZORP deal for you' })).error, null);
  });
  await check('channels: saved messages arrive with a name; one only announced by a browser does not', async () => {
    const p = watch(await (await openAs(browser, await signedInClient(stack, watcher.email, watcher.password))).newPage());
    await p.goto(`${WEB}/domains/tech/chat/general`);
    await p.waitForTimeout(3_000); // the live connection
    const channel = reporterClient.channel('domain_chat_sync_tech_general');
    await new Promise((resolve) => channel.subscribe((s) => s === 'SUBSCRIBED' && resolve()));
    await channel.send({ type: 'broadcast', event: 'new_message', payload: { id: randomUUID(), user_id: reporter.id, content: 'forged hello', domain_id: 'tech', channel_id: 'general', created_at: new Date().toISOString() } });
    ok(await reporterClient.from('domain_messages').insert({ domain_id: 'tech', channel_id: 'general', user_id: reporter.id, content: 'saved hello' }));
    await p.getByText('saved hello').waitFor();
    assert.match(await p.locator('body').innerText(), /Farah Aziz/);
    assert.equal(await p.getByText('forged hello').count(), 0);
    await p.context().close();
  });
  await check('phone and tablet widths, both themes', async () => {
    for (const [width, height, colorScheme] of [[375, 812, 'dark'], [768, 1024, 'light']]) {
      const p = watch(await (await openAs(browser, modClient, { viewport: { width, height }, colorScheme })).newPage());
      for (const [path, wait, name] of [['reports', '.adm-report-row, .adm-empty', 'list'], [`reports?tab=completed&item=post.${third.id}`, '.adm-detail', 'detail'], ['words', '.adm-word-row, .adm-empty', 'words']]) {
        await p.goto(`${WEB}/admin/${path}`);
        await p.locator(wait).first().waitFor();
        assert.deepEqual(await tooWide(p), [], `${path} at ${width}`);
        await shot(p, `${name}-${width}`);
      }
      await p.context().close();
    }
  });
  await check('no errors in any browser console', async () => assert.deepEqual(problems, []));
} finally {
  await browser.close();
  cleanUp();
  [owner, mod, sup].forEach(leaveTeam);
}
process.exit(done() ? 1 : 0);
