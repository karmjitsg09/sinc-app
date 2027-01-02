// Who gets into the admin area, and from where, against the LOCAL stack: visitors, members, the team on the website,
// and the same team account in the phone app, which must never get in, not even with a correct authenticator code.
// Usage: as for admin-team.mjs. Brings its own people.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { signedInClient } from '../../scripts/local-supabase.mjs';
import { totp } from '../db/totp.mjs';
import { api, BROWSER, checker, cookieOf, leaveTeam, member, ok, openAdmin, openAs, PHONE_APP, sessionOf, sql, stack, WEB } from './admin-people.mjs';

const { check, done } = checker();
const [boss, plain] = await Promise.all([member('qa_access_boss', 'Ida Boss'), member('qa_access_plain', 'Per Plain')]);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const open = async (client, options) => {
  const page = await (await openAs(browser, client, options)).newPage();
  page.setDefaultTimeout(10_000);
  return page;
};
const tokenOf = async (client) => (await sessionOf(client)).access_token;
const rpc = async (fn, token, body = {}, headers = {}) => {
  const res = await fetch(`${stack.url}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: stack.anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const data = await res.json();
  return res.ok ? (data?.ok === false ? data.code : 'ok') : data.hint || data.code;
};
const SECTIONS = { '/admin': 'Overview', '/admin/reports': 'Reports', '/admin/verification': 'Verification', '/admin/members': 'Members', '/admin/words': 'Blocked words', '/admin/team': 'Team', '/admin/activity': 'Activity log' };
const signIn = async (page, person) => {
  await page.locator('#email').fill(person.email);
  await page.locator('#password').fill(person.password);
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
};

try {
  sql(`insert into public.team_members (user_id, role, setup_expires_at) values ('${boss.id}', 'owner', now() + interval '1 day')`);

  await check('a visitor is sent to the login page and comes back after logging in', async () => {
    const page = await open(null);
    await page.goto(`${WEB}/admin/members`);
    await page.waitForURL('**/login');
    await signIn(page, boss);
    await page.waitForURL('**/admin/members');
    await page.getByRole('heading', { name: 'Protect your team access' }).waitFor();
    await page.context().close();
  });
  await check('coming back from Google leads to the admin area too', async () => {
    const page = await open(null);
    await page.goto(`${WEB}/admin`);
    await page.waitForURL('**/login');
    // Google sends people to the start page with a finished login; the button leaves the same mark.
    const session = JSON.stringify(await sessionOf(await signedInClient(stack, boss.email, boss.password, BROWSER)));
    await page.evaluate((value) => {
      sessionStorage.setItem('sinc_pending_oauth', '1');
      sessionStorage.setItem('sinc_pending_login', '1');
      localStorage.setItem('sb-127-auth-token', value);
    }, session);
    await page.goto(`${WEB}/`);
    await page.waitForURL('**/admin');
    await page.getByRole('heading', { name: 'Protect your team access' }).waitFor();
    await page.context().close();
  });

  const plainClient = await signedInClient(stack, plain.email, plain.password, BROWSER);
  await check('a member is refused on every page, sees no link, and gets 403', async () => {
    const page = await open(plainClient);
    for (const path of Object.keys(SECTIONS)) {
      await page.goto(WEB + path);
      await page.getByRole('heading', { name: 'You do not have access' }).waitFor();
      assert.equal(await page.locator('.adm').count(), 0);
    }
    await page.goto(`${WEB}/settings?section=account`);
    await page.getByText('Ways to sign in').waitFor();
    await page.waitForTimeout(1000);
    assert.equal(await page.getByRole('link', { name: /Admin area/ }).count(), 0);
    for (const call of ['session', 'confirm-authenticator', 'team', 'members']) assert.equal((await api(call, await tokenOf(plainClient))).status, 403, call);
    await page.context().close();
  });
  await check('no login, or a broken one, gets 401', async () => {
    for (const token of [null, 'x.y.z', `${(await tokenOf(plainClient)).slice(0, -6)}AAAAAA`]) for (const call of ['session', 'team']) assert.equal((await api(call, token)).status, 401, call);
  });

  // The same account in the phone app, by someone who also knows the code.
  const phone = await signedInClient(stack, boss.email, boss.password, PHONE_APP);
  const factor = ok(await phone.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'SINC team' }));
  ok(await phone.auth.mfa.challengeAndVerify({ factorId: factor.id, code: totp(factor.totp.secret) }));
  const phoneToken = await tokenOf(phone);
  const ADMIN_READS = [['admin_team'], ['admin_dashboard'], ['admin_members', { p_search: null }], ['admin_activity'], ['admin_words'], ['admin_verification_team'], ['admin_open_operations']];
  await check('phone app: the team account is a normal member', async () => {
    assert.equal(ok(await phone.from('profiles').select('username').eq('id', boss.id).single()).username, boss.username);
    ok(await phone.rpc('get_conversations'));
  });
  await check('phone app: a correct code opens nothing, straight at the database', async () => {
    assert.equal(ok(await phone.rpc('admin_confirm_authenticator')).ok, true, 'the code itself was right');
    for (const [fn, body] of ADMIN_READS) assert.equal(await rpc(fn, phoneToken, body), 'not_found', fn);
    for (const guess of ['', 'x', 'null']) assert.equal(await rpc('admin_team', phoneToken, {}, { 'x-sinc-admin-login': guess }), 'not_found', 'a made-up secret');
    assert.equal(await rpc('admin_open_website_login', phoneToken, { p_user_id: boss.id, p_session_id: boss.id, p_secret_hash: '0'.repeat(64) }), '42501', 'only the server opens it');
  });
  await check('phone app: the website refuses it too, with and without pretending to be a page', async () => {
    for (const origin of [null, 'https://evil.example', WEB]) for (const call of ['confirm-authenticator', 'team', 'members']) {
      const res = await api(call, phoneToken, {}, { origin });
      assert.equal(res.status, 403, `${call} from ${origin}: ${res.status}`);
      assert.equal(res.cookie, null);
    }
  });

  const web = await signedInClient(stack, boss.email, boss.password, BROWSER);
  ok(await web.auth.mfa.challengeAndVerify({ factorId: factor.id, code: totp(factor.totp.secret, Date.now() + 30_000) }));
  const opened = await openAdmin(web);
  const webToken = await tokenOf(web);
  await check('website: the same account gets in, with a cookie no script can read', async () => {
    assert.equal(opened.status, 200, JSON.stringify(opened.body));
    for (const flag of [/^__Host-sinc_admin=[\w-]{43};/, /; HttpOnly/, /; Secure/, /; SameSite=Strict/, /; Path=\//]) assert.match(opened.cookie, flag);
    assert.equal((await api('team', webToken)).status, 200);
    assert.equal(sql(`select count(*) from public.admin_log where actor_id = '${boss.id}' and action = 'open_admin_area' and created_at > now() - interval '2 minutes'`), '1');
  });
  await check('website: every section opens, and Settings leads there', async () => {
    const page = await open(web);
    await page.goto(`${WEB}/settings?section=account`);
    await page.getByRole('link', { name: /Admin area/ }).click();
    await page.waitForURL('**/admin');
    for (const [path, title] of Object.entries(SECTIONS)) {
      await page.goto(WEB + path);
      await page.getByRole('heading', { name: title, exact: true, level: 1 }).waitFor();
    }
    assert.ok(!(await page.evaluate(() => document.cookie)).includes('sinc_admin'));
    await page.context().close();
  });
  await check('website: a new report shows by itself, and only a website login of the team hears about it', async () => {
    const listen = async (client) => {
      await client.realtime.setAuth();
      let channel;
      const status = await new Promise((resolve) => { channel = client.channel('admin-news', { config: { private: true } }).subscribe((s) => s !== 'CLOSED' && resolve(s)); });
      await client.removeChannel(channel);
      return status;
    };
    assert.equal(await listen(web), 'SUBSCRIBED');
    assert.equal(await listen(phone), 'CHANNEL_ERROR', 'the app, with a correct code');
    assert.equal(await listen(plainClient), 'CHANNEL_ERROR', 'a member');

    const page = await open(web);
    let joined = false;
    let heard = '';
    page.on('websocket', (ws) => ws.on('framereceived', ({ payload }) => {
      if (/admin-news/.test(payload)) heard += payload;
      if (/admin-news[^]*"status":"ok"/.test(payload)) joined = true;
    }));
    await page.goto(`${WEB}/admin`);
    await page.getByRole('heading', { name: 'Overview', exact: true, level: 1 }).waitFor();
    for (let i = 0; !joined; i++) { assert.ok(i < 40, 'never joined'); await page.waitForTimeout(250); }
    const before = Number(/\d+/.exec(await page.getByRole('link', { name: /^Reports/ }).first().innerText())?.[0] ?? 0);
    ok(await plainClient.from('content_reports').insert({ reporter_id: plain.id, target_type: 'profile', target_id: boss.id, reason: 'spam', details: 'Live check' }));
    await page.waitForFunction((n) => [...document.querySelectorAll('.adm-nav a[href="/admin/reports"] .adm-count')].some((e) => parseInt(e.textContent, 10) > n), before, { timeout: 5000 });
    assert.ok(!/Live check|spam/.test(heard), 'the message says nothing about the report');
    sql(`delete from public.content_reports where reporter_id = '${plain.id}'`);
    await page.context().close();
  });
  await check('the token alone, or the cookie with another login, is not enough', async () => {
    assert.equal((await api('team', webToken, {}, { cookie: null })).status, 403);
    assert.equal(await rpc('admin_team', webToken), 'not_found');
    assert.equal((await api('team', await tokenOf(plainClient), {}, { cookie: cookieOf(webToken) })).status, 403);
    assert.equal((await api('team', webToken, {}, { origin: 'https://evil.example' })).status, 403);
  });
  await check('it ends after 7 days and at log-out', async () => {
    const age = (interval) => sql(`update admin_private.website_logins set opened_at = now() - interval '${interval}' where session_id = (select id from auth.sessions where user_id = '${boss.id}' order by created_at desc limit 1)`);
    age('8 days');
    assert.equal((await api('team', webToken)).status, 403);
    age('1 minute');
    assert.equal((await api('team', webToken)).status, 200);
    ok(await web.auth.signOut().then(({ error }) => ({ data: true, error })));
    assert.equal((await api('team', webToken)).status, 403);
  });
} finally {
  await browser.close();
  for (const person of [boss, plain]) leaveTeam(person);
}
process.exit(done() ? 1 : 0);
