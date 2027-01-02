// People for the admin browser tests, on the LOCAL stack only.
import { execFileSync } from 'node:child_process';
import { adminClient, ensureUser, getLocalStack, signedInClient } from '../../scripts/local-supabase.mjs';
import { totp } from '../db/totp.mjs';

export const WEB = process.env.BASE_URL ?? 'http://localhost:3100';
export const stack = getLocalStack();
export const service = adminClient(stack);
export const sql = (text) =>
  execFileSync('docker', ['exec', '-i', 'supabase_db_sinc', 'psql', '-U', 'postgres', '-d', 'postgres', '-Atq', '-v', 'ON_ERROR_STOP=1'], { input: text, encoding: 'utf8' }).trim();
export const ok = ({ data, error }) => {
  if (error) throw error;
  return data;
};

/** A member with a finished profile. */
export async function member(username, name) {
  const { id, password } = await ensureUser(service, `${username}@sinc.test`, name);
  ok(await service.from('profiles').update({ username, name, onboarding_completed: true }).eq('id', id));
  ok(await service.from('user_private_details').update({ terms_required: false }).eq('user_id', id));
  const person = { id, username, name, email: `${username}@sinc.test`, password };
  leaveTeam(person);
  return person;
}

/** Team rows, notices and hourly limits of test people, set aside without the "last owner" rule. */
export const leaveTeam = (person) =>
  sql(`set session_replication_role = replica; delete from public.team_members where user_id = '${person.id}'; delete from auth.mfa_factors where user_id = '${person.id}'; delete from public.member_notices where user_id = '${person.id}'; delete from admin_private.rate_limits where user_id = '${person.id}';`);

/** How a login introduces itself: in a browser, or in the phone app. */
export const BROWSER = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0.0.0 Safari/537.36' };
export const PHONE_APP = { 'User-Agent': 'okhttp/4.12.0' };

const sessionIdOf = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).session_id;
/** The cookies the website gave each login when it opened the admin area. */
const cookies = new Map();
/** Has the website open the admin area for a login that just entered a code, as the page does. */
export async function openAdmin(client) {
  const token = (await sessionOf(client)).access_token;
  const res = await api('confirm-authenticator', token);
  if (res.cookie) cookies.set(sessionIdOf(token), res.cookie.split(';')[0].split('=')[1]);
  return res;
}

/** Puts a person on the team and logs them in with a real authenticator code. */
export async function teamLogin(person, role) {
  leaveTeam(person);
  sql(`insert into public.team_members (user_id, role, setup_expires_at) values ('${person.id}', '${role}', now() + interval '1 day')`);
  const client = await signedInClient(stack, person.email, person.password, BROWSER);
  const factor = ok(await client.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'SINC team' }));
  ok(await client.auth.mfa.challengeAndVerify({ factorId: factor.id, code: totp(factor.totp.secret) }));
  const opened = await openAdmin(client);
  if (opened.status !== 200) throw new Error(`team login failed: ${opened.status} ${JSON.stringify(opened.body)}`);
  return { client, secret: factor.totp.secret, factorId: factor.id };
}

export const signedIn = (person) => signedInClient(stack, person.email, person.password);
export const sessionOf = async (client) => ok(await client.auth.getSession()).session;

/** Opens a browser context that is already logged in and has answered the storage question, unless `storage` is null. */
export async function openAs(browser, client, { storage = 'all', ...options } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, ...options });
  if (client) {
    const login = await sessionOf(client);
    const session = JSON.stringify(login);
    const cookie = cookies.get(sessionIdOf(login.access_token));
    if (cookie) await context.addCookies([{ name: '__Host-sinc_admin', value: cookie, url: WEB.replace('http:', 'https:'), httpOnly: true, secure: true, sameSite: 'Strict' }]);
    await context.addInitScript(([value]) => localStorage.getItem('sb-127-auth-token') ?? localStorage.setItem('sb-127-auth-token', value), [session]);
  }
  if (storage) await context.addInitScript((choice) => localStorage.getItem('sinc_storage_consent') ?? localStorage.setItem('sinc_storage_consent', choice), storage);
  if (options.colorScheme) await context.addInitScript((theme) => localStorage.setItem('sinc_theme', theme), options.colorScheme);
  return context;
}

/** Chooses a topic in a form for a post or story. */
export async function chooseTopic(form, name) {
  const picker = form.getByRole('group', { name: 'Topic' });
  const button = picker.getByRole('button', { name: /^Topic/ });
  if ((await button.getAttribute('aria-expanded')) === 'false') await button.click();
  await picker.getByLabel('Search topics').fill(name);
  await picker.getByRole('button', { name, exact: true }).click();
}

/** Parts of the page that stick out to the right, even where the page hides it. */
export const tooWide = (page) =>
  page.evaluate(() => [...document.querySelectorAll('body *')].filter((el) => {
    // What is inside a row that scrolls sideways may be wider; the row itself may not.
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX)) return false;
    const r = el.getBoundingClientRect(); return r.width > 1 && r.right > innerWidth + 1 && getComputedStyle(el).visibility !== 'hidden'; }).map((el) => `${el.tagName}.${el.className}`).slice(0, 3));

/** The cookie that belongs to a login, for requests made without a browser. */
export function cookieOf(token) {
  try {
    return cookies.get(sessionIdOf(token));
  } catch {
    return undefined; // not a real token
  }
}

/** Calls the admin API the way an attacker would: directly, with whatever token is given, and everything a browser would add. */
export async function api(call, token, body = {}, { origin = WEB, cookie = token && cookieOf(token) } = {}) {
  const res = await fetch(`${WEB}/api/admin/${call}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(origin && { Origin: origin }), ...(cookie && { Cookie: `__Host-sinc_admin=${cookie}` }), ...(token && { Authorization: `Bearer ${token}` }) },
    body: JSON.stringify(body),
  });
  return { status: res.status, cache: res.headers.get('cache-control'), cookie: res.headers.get('set-cookie'), body: await res.json().catch(() => null) };
}

export function checker() {
  let failed = 0;
  return {
    async check(name, work) {
      try {
        await work();
        console.log(`PASS ${name}`);
      } catch (e) {
        failed++;
        console.log(`FAIL ${name}\n     ${String(e.message ?? e).split('\n').slice(0, 5).join('\n     ')}`);
      }
    },
    done: () => failed,
  };
}
