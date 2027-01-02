// The admin login with a real authenticator code, against the LOCAL login service: set-up, wrong code,
// access only after the code and only in a login the website opened, a second code, reset, and a login from before
// the reset.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { adminClient, ensureUser, getLocalStack, signedInClient } from '../../scripts/local-supabase.mjs';
import { totp } from './totp.mjs';

const stack = getLocalStack();
const service = adminClient(stack);
const email = 'admin-mfa-test@sinc.test';
const sql = (text) => execFileSync('docker', ['exec', '-i', 'supabase_db_sinc', 'psql', '-U', 'postgres', '-d', 'postgres', '-Atq', '-v', 'ON_ERROR_STOP=1'], { input: text, encoding: 'utf8' }).trim();
const ok = ({ data, error }) => (assert.ifError(error), data);

const { id, password } = await ensureUser(service, email, 'Mfa Test');
const wipe = () => sql(`set session_replication_role = replica; delete from public.team_members where user_id = '${id}'; delete from auth.mfa_factors where user_id = '${id}'; delete from auth.sessions where user_id = '${id}';`);
wipe();
try {
  sql(`insert into public.team_members (user_id, role, setup_expires_at) values ('${id}', 'support', now() + interval '7 days')`);
  // What the website's server does after a code. Each login here sends a secret of its own from the start.
  const secrets = new Map();
  const inBrowser = async () => {
    const secret = randomBytes(32).toString('base64url');
    const client = await signedInClient(stack, email, password, { 'User-Agent': 'Mozilla/5.0 (test)', 'x-sinc-admin-login': secret });
    secrets.set(client, secret);
    return client;
  };
  const sessionOf = async (client) => JSON.parse(Buffer.from((await client.auth.getSession()).data.session.access_token.split('.')[1], 'base64url')).session_id;
  const open = async (client) => ok(await service.rpc('admin_open_website_login', {
    p_user_id: id, p_session_id: await sessionOf(client), p_secret_hash: createHash('sha256').update(secrets.get(client) ?? 'none').digest('hex'),
  }));
  const web = await inBrowser();
  const phone = await signedInClient(stack, email, password);
  const nextCode = () => new Promise((r) => setTimeout(r, 30_000 - (Date.now() % 30_000) + 500)); // a code works once
  const state = async (client) => ok(await client.rpc('admin_session')).state;

  assert.equal(await state(web), 'setup', 'an invited person is asked to set up an authenticator');
  const factor = ok(await web.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'SINC admin' }));
  assert.ok(factor.totp.qr_code.startsWith('data:image/svg+xml'), 'a QR code to scan');

  const now = totp(factor.totp.secret);
  const wrong = await web.auth.mfa.challengeAndVerify({ factorId: factor.id, code: now === '000000' ? '111111' : '000000' });
  console.log(`     wrong code answers: ${wrong.error?.status} ${wrong.error?.code}`);
  assert.ok(wrong.error, 'a wrong code is refused');
  assert.equal(ok(await web.rpc('admin_confirm_authenticator')).ok, false, 'and gives nothing');

  ok(await web.auth.mfa.challengeAndVerify({ factorId: factor.id, code: totp(factor.totp.secret) }));
  assert.equal(ok(await web.auth.mfa.getAuthenticatorAssuranceLevel()).currentLevel, 'aal2');
  assert.equal(await state(web), 'code', 'not in before the set-up is confirmed');
  assert.equal(ok(await web.rpc('admin_confirm_authenticator')).ok, true);
  assert.equal(await state(web), 'code', 'a right code alone opens nothing');
  assert.equal(await open(web), true);
  assert.equal(await state(web), 'ready', 'in');

  const other = await phone.auth.refreshSession();
  console.log(`     another login of the same person after the code: ${other.error ? `ended (${other.error.code})` : 'still works'}`);
  const again = await inBrowser();
  assert.equal(await state(again), 'code', 'every new login needs a code');
  assert.equal(ok(await again.rpc('admin_activity').then((r) => ({ data: r.error?.hint }))), 'not_found', 'and nothing works before it');

  // The phone app: the same person, the same right code, but not a browser.
  const app = await signedInClient(stack, email, password);
  await nextCode();
  ok(await app.auth.mfa.challengeAndVerify({ factorId: factor.id, code: totp(factor.totp.secret) }));
  assert.equal(ok(await app.rpc('admin_confirm_authenticator')).ok, true, 'the code was right');
  assert.equal(await open(app), false, 'the server does not open an app login');
  assert.equal(await state(app), 'code', 'so the app never gets in');
  assert.equal((await app.rpc('admin_team')).error?.hint, 'not_found');
  const ended = await web.auth.refreshSession();
  console.log(`     the website login after a code in the app: ${ended.error ? `ended (${ended.error.code})` : 'still works'}`);

  const codeTime = async () => JSON.parse(Buffer.from((await web.auth.getSession()).data.session.access_token.split('.')[1], 'base64url')).amr.find((m) => m.method === 'totp').timestamp;
  const before = await codeTime();
  await nextCode();
  ok(await web.auth.mfa.challengeAndVerify({ factorId: factor.id, code: totp(factor.totp.secret) }));
  assert.ok((await codeTime()) > before, 'a second code counts as a recent code');

  // What the server does for an authenticator reset.
  sql(`update public.team_members set authenticator_verified_at = null, setup_expires_at = now() + interval '7 days' where user_id = '${id}'`);
  ok(await service.auth.admin.mfa.deleteFactor({ id: factor.id, userId: id }));
  assert.equal(await state(web), 'setup', 'after a reset the old login is out');
  const fresh = await inBrowser();
  const second = ok(await fresh.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'SINC admin' }));
  ok(await fresh.auth.mfa.challengeAndVerify({ factorId: second.id, code: totp(second.totp.secret) }));
  assert.equal(ok(await fresh.rpc('admin_confirm_authenticator')).ok, true);
  assert.equal(await open(fresh), true);
  assert.equal(await state(fresh), 'ready', 'the new authenticator works');
  assert.notEqual(await state(web), 'ready', 'a login from before the reset stays out');
  console.log('PASS admin_mfa: set-up, wrong code, code per login, app refused with a right code, second code, reset');
} finally {
  wipe();
  await service.auth.admin.deleteUser(id);
}
