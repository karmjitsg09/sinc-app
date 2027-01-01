// The verified badge in the mobile app (run in a browser at phone size), against the LOCAL stack: missing parts, asking,
// answering a question, the badge next to the name, and no page of the team. The team's side is driven through the API.
// Usage: node scripts/web-local.mjs dev, node scripts/mobile-web-local.mjs, then: node tests/e2e/verification-mobile.mjs
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { api, checker, leaveTeam, member, ok, sessionOf, signedIn, sql, teamLogin } from './admin-people.mjs';

const APP = process.env.APP_URL ?? 'http://localhost:8090';
const { check, done } = checker();
const [reviewer, asker] = await Promise.all([member('qa_mreviewer', 'Noor Haddad'), member('qa_masker', 'Bela Nair')]);
const cleanUp = () => sql(`set session_replication_role = replica;
  delete from public.verification_events where request_id in (select id from public.verification_requests where user_id = '${asker.id}');
  delete from public.verification_requests where user_id = '${asker.id}'; delete from public.member_notices where user_id = '${asker.id}';
  update public.profiles set is_verified = false, role = 'Member', profession_type = null, skills = '{}', domains = '{}', location_city = null, location_country = null where id = '${asker.id}';
  update public.user_private_details set location_city = null, location_country = null where user_id = '${asker.id}';`);
cleanUp();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const problems = [];
try {
  const { client } = await teamLogin(reviewer, 'verification_team');
  const token = (await sessionOf(client)).access_token;
  const decide = async (p_decision, p_message, p_note) => {
    const id = sql(`select id from public.verification_requests where user_id = '${asker.id}'`);
    const { status, body } = await api('verification-decide', token, { p_id: id, p_decision, p_message, p_note });
    assert.equal(status, 200, JSON.stringify(body));
  };
  const own = await signedIn(asker);
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: process.env.DARK ? 'dark' : 'light' })).newPage();
  await page.addInitScript(() => localStorage.setItem('sinc.welcomeFilmSeen', '1')); // the opening film would cover the first screen
  page.setDefaultTimeout(15_000);
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text().slice(0, 300)));
  page.on('request', (r) => /admin/.test(r.url()) && problems.push(`the app asked for ${r.url()}`));
  const shot = (name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/app-${name}.png` });
  const profile = async () => {
    await page.goto(`${APP}/profile`);
    await page.getByText('Profile completion', { exact: false }).filter({ visible: true }).waitFor();
  };
  const understand = async (text) => {
    await page.getByText(text).first().waitFor();
    await page.getByRole('button', { name: 'I understand' }).click();
  };
  await page.goto(APP, { timeout: 180_000 });
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await page.getByLabel('Email').fill(asker.email);
  await page.getByLabel('Password', { exact: true }).fill(asker.password);
  await page.getByRole('button', { name: 'Log in', exact: true }).last().click();
  await page.getByRole('tab', { name: /^Messages/ }).waitFor({ timeout: 30_000 });

  await check('an incomplete profile: the missing parts are listed, asking is not offered', async () => {
    await profile();
    await page.getByText('Skills (at least 3)').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Request verification' }).count(), 0);
    await shot('incomplete');
  });
  await check('a complete profile: consent, request, status', async () => {
    ok(await own.from('profiles').update({ role: 'Product designer', profession_type: 'professional', skills: ['Figma', 'Research', 'Writing'], domains: ['design'] }).eq('id', asker.id));
    ok(await own.from('user_private_details').update({ location_city: 'Pune', location_country: 'India' }).eq('user_id', asker.id));
    await profile();
    await page.getByRole('checkbox', { name: /I agree that the SINC team reviews my profile/ }).click();
    await shot('eligible');
    await page.getByRole('button', { name: 'Request verification' }).click();
    await page.getByText('Your request was sent').first().waitFor();
    assert.equal(sql(`select status || source from public.verification_requests where user_id = '${asker.id}'`), 'pendingmanual');
  });
  await check('a question of the team is answered in the app', async () => {
    await decide('ask_info', 'Which of the linked projects are yours?', 'Internal words');
    await profile();
    await understand('Which of the linked projects are yours?');
    assert.equal(await page.getByText('Internal words').count(), 0);
    await page.getByLabel('Your answer').fill('The first two.');
    await shot('question');
    await page.getByRole('button', { name: 'Send answer' }).click();
    await page.getByText('The SINC team is reviewing your profile').waitFor();
    assert.equal(sql(`select status from public.verification_requests where user_id = '${asker.id}'`), 'in_review');
  });
  await check('approved: the badge is next to the name', async () => {
    await decide('approve', null, 'Checked.');
    await profile();
    await understand(/Your profile is verified/);
    await page.getByLabel('Verified member').first().waitFor();
    await page.getByText('You are verified').waitFor();
    await shot('approved');
  });
  await check('there is no page of the team in the app', async () => {
    for (const path of ['admin', 'admin/verification', 'verification']) {
      await page.goto(`${APP}/${path}`);
      await page.waitForLoadState('networkidle');
      assert.ok(!/queue|reviewer|Assigned to me/i.test(await page.locator('body').innerText()), path);
    }
  });
  await check('no errors, and nothing of the admin area was requested', () => assert.deepEqual([...new Set(problems)].filter((p) => !p.includes(`${APP}/admin`)), []));
} finally {
  await browser.close();
  cleanUp();
  leaveTeam(reviewer);
}
process.exit(done() ? 1 : 0);
