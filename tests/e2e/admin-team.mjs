// The admin area, part 1, in a real browser against the LOCAL stack: first owner, authenticator set-up,
// team, activity log, and everyone who must be kept out.
// Usage: node scripts/web-local.mjs dev, then: node tests/e2e/admin-team.mjs   (CHROMIUM=<path> uses an installed browser, SHOTS=<folder> saves screenshots)
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright';
import { signedInClient } from '../../scripts/local-supabase.mjs';
import { totp } from '../db/totp.mjs';
import { api, checker, leaveTeam, member, openAs, service, sessionOf, sql, stack, teamLogin, tooWide, WEB } from './admin-people.mjs';

const { check, done } = checker();
const [owner, mod, sup, plain] = await Promise.all([member('qa_owner', 'Asha Rao'), member('qa_mod', 'Ben Ortiz'), member('qa_support', 'Chen Li'), member('qa_plain', 'Dara Novak')]);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const problems = [];
const row = (page, person) => page.locator('.adm-row').filter({ has: page.getByText(`@${person.username}`, { exact: true }) });
const shot = async (page, name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
const watch = (page) => {
  page.setDefaultTimeout(8_000);
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/404|403|401|400|409|422/.test(m.text()) && problems.push(m.text().slice(0, 200)));
  return page;
};

try {
  const bootstrap = (username, answer = username) => spawnSync(process.execPath, ['scripts/admin-bootstrap-owner.mjs', '--username', username, '--local'], { input: `${answer}\n`, encoding: 'utf8' });
  await check('first owner: unknown name, unconfirmed, confirmed, and only once', async () => {
    assert.equal((await service.rpc('admin_has_owner')).data, false, 'this test needs a local stack without an owner');
    assert.match(bootstrap('nobody_here').stderr, /No SINC member/);
    assert.match(bootstrap(owner.username, 'no').stderr, /Not confirmed/);
    assert.equal((await service.rpc('admin_has_owner')).data, false);
    const run = bootstrap(owner.username);
    assert.equal(run.status, 0, run.stderr);
    assert.ok(!`${run.stdout}${run.stderr}`.includes(stack.serviceKey), 'the key is not printed');
    assert.match(bootstrap(mod.username).stderr, /already has an owner/);
  });

  const plainClient = await signedInClient(stack, plain.email, plain.password);
  await check('visitors are sent to the login page, members are told they have no access', async () => {
    for (const client of [null, plainClient]) {
      const page = watch(await (await openAs(browser, client)).newPage());
      for (const path of ['/admin', '/admin/team']) {
        await page.goto(WEB + path);
        await (client ? page.getByRole('heading', { name: 'You do not have access' }) : page.locator('#email')).waitFor();
        assert.equal(await page.locator('.adm').count(), 0);
      }
      await page.context().close();
    }
  });
  await check('the page source and robots give nothing away or invite search engines', async () => {
    const res = await fetch(`${WEB}/admin/team`);
    const html = await res.text();
    assert.match(html, /name="robots" content="noindex/);
    assert.match(res.headers.get('cache-control'), /no-store/);
    assert.doesNotMatch(html, /<title>[^<]*(admin|team)/i);
    assert.match(await (await fetch(`${WEB}/robots.txt`)).text(), /Disallow: \/admin/);
    assert.doesNotMatch(await (await fetch(`${WEB}/sitemap.xml`)).text(), /admin/);
  });

  const ownerContext = await openAs(browser, null);
  const page = watch(await ownerContext.newPage());
  let secret;
  await check('the owner logs in normally, scans the QR code and gets in', async () => {
    await page.goto(`${WEB}/login`);
    await page.locator('#email').fill(owner.email);
    await page.locator('#password').fill(owner.password);
    await page.getByRole('button', { name: 'Sign In', exact: true }).click();
    await page.locator('.sinc-app-shell').waitFor();
    await page.goto(`${WEB}/admin`);
    await page.getByRole('heading', { name: 'Protect your team access' }).waitFor();
    await shot(page, 'setup-1');
    await page.getByRole('button', { name: 'Show the QR code' }).click();
    await page.locator('.adm-qr').waitFor();
    assert.ok(await page.locator('.adm-qr').evaluate((img) => img.naturalWidth > 50), 'the QR image shows');
    await page.getByText('Type the key').click();
    secret = await page.locator('.adm-key code').innerText();
    await shot(page, 'setup-2');
    const code = totp(secret);
    await page.getByLabel(/enter the code/).fill(code === '000000' ? '111111' : '000000');
    await page.getByRole('button', { name: 'Finish' }).click();
    await page.getByText('That code is not right').waitFor();
    await page.getByLabel(/enter the code/).fill(totp(secret));
    await page.getByRole('button', { name: 'Finish' }).click();
    await page.getByRole('navigation', { name: 'Sections' }).waitFor();
    assert.ok(!(await page.content()).includes(secret), 'the key is gone after set-up');
  });

  await check('the owner invites a moderator, who sees the invitation in the log', async () => {
    await page.getByRole('link', { name: 'Team', exact: true }).click();
    await page.getByRole('heading', { name: 'Team' }).waitFor();
    await page.getByText('SINC has one owner').waitFor();
    await page.getByRole('button', { name: 'Invite' }).click();
    await page.getByLabel('SINC username').fill('nobody_here');
    await page.getByRole('button', { name: 'Send invitation' }).click();
    await page.getByText('No SINC member has that username').waitFor();
    await page.getByLabel('SINC username').fill(mod.username);
    await shot(page, 'team-invite');
    await page.getByRole('button', { name: 'Send invitation' }).click();
    await row(page, mod).getByText(/Invited, ends/).waitFor();
    await shot(page, 'team');
    assert.ok(await row(page, owner).getByRole('button', { name: 'Remove' }).isDisabled(), 'the only owner cannot be removed');
    await page.getByRole('link', { name: 'Activity log' }).click();
    await page.locator('.adm-log-row', { hasText: 'Invited to the team' }).first().waitFor();
    await page.locator('.adm-log-row', { hasText: 'Became the first owner' }).first().waitFor();
    await shot(page, 'activity');
  });

  await check('an old code is not enough for team changes; a new one is asked for', async () => {
    sql(`update auth.mfa_amr_claims set updated_at = now() - interval '10 minutes', created_at = now() - interval '10 minutes' where authentication_method = 'totp' and session_id in (select id from auth.sessions where user_id = '${owner.id}')`);
    sql(`update public.team_members set authenticator_verified_at = now() - interval '1 hour' where user_id = '${owner.id}'`);
    await page.evaluate(() => {
      const key = 'sb-127-auth-token';
      const session = JSON.parse(localStorage.getItem(key));
      localStorage.setItem(key, JSON.stringify({ ...session, expires_at: 1 })); // makes the client fetch a new token
    });
    await page.goto(`${WEB}/admin/team`);
    await row(page, mod).getByRole('button', { name: 'Change role' }).click();
    await page.getByRole('combobox', { name: 'Role' }).selectOption('support');
    await page.getByLabel('Reason').fill('Starts in support first');
    await page.getByRole('dialog').getByRole('button', { name: 'Change role' }).click();
    await page.getByRole('heading', { name: 'Confirm it is you' }).waitFor();
    await shot(page, 'code-again');
    await page.getByLabel('6-digit code').fill(totp(secret, Date.now() + 30_000)); // the next code: this one was used
    await page.getByRole('button', { name: 'Confirm' }).click();
    await row(page, mod).getByText('Support', { exact: true }).waitFor();
  });

  const { client: modClient } = await teamLogin(mod, 'moderator');
  const { client: supClient } = await teamLogin(sup, 'support');
  await check('a moderator sees their own sections and their own log only', async () => {
    const modPage = watch(await (await openAs(browser, modClient)).newPage());
    await modPage.goto(`${WEB}/admin/activity`);
    await modPage.getByText('What you did here').waitFor();
    assert.equal(await modPage.getByRole('link', { name: 'Team', exact: true }).count(), 0);
    assert.equal(await modPage.getByText('@qa_owner').count(), 0);
    await modPage.goto(`${WEB}/admin/team`);
    await modPage.getByText('Your role cannot open this').waitFor();
    await check('removing them from the team closes their open page', async () => {
      const token = (await sessionOf(modClient)).access_token;
      assert.equal((await api('activity', token)).status, 200);
      sql(`update public.team_members set status = 'revoked' where user_id = '${mod.id}'`);
      assert.equal((await api('activity', token)).status, 403, 'the same token stops working at once');
      await modPage.getByRole('link', { name: 'Activity log' }).click();
      await modPage.getByRole('heading', { name: 'You do not have access' }).waitFor();
    });
  });

  await check('direct API calls: no token, member, forged, no code, wrong role, bad input', async () => {
    const noCode = await signedInClient(stack, sup.email, sup.password);
    const [memberToken, noCodeToken, supToken] = await Promise.all([plainClient, noCode, supClient].map(async (c) => (await sessionOf(c)).access_token));
    const [head, body, signature] = supToken.split('.');
    const forgedBody = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url')), sub: owner.id })).toString('base64url');
    const unsigned = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${forgedBody}.`;
    const ADMIN_CALL = { team: 1, activity: 1, invite: 1, 'run-operation': 1, __proto__: null };
    for (const [who, token] of Object.entries({ nobody: null, member: memberToken, noCode: noCodeToken, forged: `${head}.${forgedBody}.${signature}`, unsigned, 'publishable key': stack.anonKey, 'secret key': stack.serviceKey })) {
      for (const call of ['team', 'activity', 'invite', 'run-operation', 'constructor', '__proto__', 'nothing']) {
        const res = await api(call, token, { p_username: 'qa_plain', p_role: 'owner', p_id: owner.id });
        const want = !(call in ADMIN_CALL) ? 404 : ['member', 'noCode'].includes(who) ? 403 : 401;
        assert.equal(res.status, want, `${who} on ${call} got ${res.status}`);
        assert.match(res.cache, /no-store/);
      }
    }
    assert.equal((await api('session', memberToken)).status, 403);
    assert.equal((await api('team', supToken)).status, 403);
    assert.equal((await api('invite', supToken, { p_username: 'qa_plain', p_role: 'owner' })).status, 403);
    assert.equal((await api('change-role', supToken, { p_user_id: 'x', p_role: 'owner', p_reason: 'long enough' })).status, 400);
    assert.equal((await api('activity', supToken, { p_actor: 'x'.repeat(30_000) })).status, 400);
    assert.equal((await fetch(`${WEB}/api/admin/team`, { headers: { Authorization: `Bearer ${supToken}` } })).status, 405, 'only POST');
  });

  await check('the owner resets an authenticator: access ends, the factor is gone, both are told', async () => {
    await page.goto(`${WEB}/admin/team`);
    await row(page, sup).getByRole('button', { name: 'Reset authenticator' }).click();
    await page.getByLabel('Reason').fill('Lost their phone, confirmed by call');
    await page.getByRole('dialog').getByRole('button', { name: 'Reset authenticator' }).click();
    await row(page, sup).getByText('No authenticator yet').waitFor();
    assert.equal(sql(`select count(*) from auth.mfa_factors where user_id = '${sup.id}'`), '0');
    assert.equal((await api('activity', (await sessionOf(supClient)).access_token)).status, 403);
    assert.equal(sql(`select count(*) from public.member_notices where user_id = '${sup.id}' and message like '%reset your authenticator%'`), '1');
    await page.getByRole('link', { name: 'Activity log' }).click();
    await page.locator('.adm-log-row', { hasText: 'Reset an authenticator' }).filter({ hasText: 'Done' }).first().waitFor();
    await page.locator('.adm-log-row', { hasText: 'Reset an authenticator' }).filter({ hasText: 'Started' }).first().waitFor();
  });

  await check('filters, phone and tablet width, light theme, no sideways scrolling', async () => {
    await page.getByLabel('Action').selectOption('invite_member');
    await page.getByRole('button', { name: 'Show', exact: true }).click();
    await page.locator('.adm-log-row', { hasText: 'Reset an authenticator' }).first().waitFor({ state: 'detached' });
    for (const [name, width, height] of [['phone', 360, 740], ['tablet', 768, 1024]]) {
      await page.setViewportSize({ width, height });
      for (const path of ['team', 'activity']) {
        await page.goto(`${WEB}/admin/${path}`);
        await page.locator('.adm-row').first().waitFor();
        if (path === 'activity' && name === 'phone') await page.getByRole('button', { name: 'Filters' }).click();
        await page.waitForTimeout(200);
        assert.deepEqual(await tooWide(page), [], `${path} is too wide at ${width}`);
        await shot(page, `${path}-${name}`);
      }
    }
    // The one button goes round all three choices.
    const themeButton = page.getByRole('button', { name: /^Theme: / });
    const first = await themeButton.getAttribute('aria-label');
    for (let i = 0; i < 3; i++) {
      const next = (await themeButton.getAttribute('aria-label')).split('Change to ')[1];
      await themeButton.click();
      await page.getByRole('button', { name: `Theme: ${next}.` }).waitFor();
      if (next !== 'Default') assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), next.toLowerCase());
    }
    assert.equal(await themeButton.getAttribute('aria-label'), first);
    await themeButton.click();
    await shot(page, 'activity-tablet-other-theme');
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto(`${WEB}/admin/team`);
    await page.locator('.adm-row').first().waitFor();
    await shot(page, 'team-other-theme');
  });

  await check('logging out clears what was on screen', async () => {
    await page.getByRole('button', { name: 'Log out' }).click();
    await page.locator('#email').waitFor();
    await page.goto(`${WEB}/admin/team`);
    await page.waitForURL('**/login');
  });
  await check('no errors in the browser console', async () => assert.deepEqual(problems, []));
} finally {
  await browser.close();
  for (const person of [owner, mod, sup, plain]) leaveTeam(person);
}
process.exit(done() ? 1 : 0);
