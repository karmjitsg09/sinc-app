// Every admin operation, tried by every kind of visitor, against the LOCAL stack: through the website's API and
// straight at the database functions. A call that is not in this table fails the test, so new ones cannot be forgotten.
// Usage: as for admin-team.mjs. Brings its own team.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { signedInClient } from '../../scripts/local-supabase.mjs';
import { api, checker, cookieOf, leaveTeam, member, ok, service, sessionOf, sql, stack, teamLogin } from './admin-people.mjs';

const { check, done } = checker();
const people = await Promise.all([
  member('qa_owner', 'Asha Rao'), member('qa_mod', 'Ben Ortiz'), member('qa_support', 'Chen Li'), member('qa_plain', 'Dara Quinn'),
  member('qa_revoked', 'Kim Novak'), member('qa_expired', 'Lars Holm'), member('qa_target', 'Mara Vint'), member('qa_reporter', 'Farah Aziz'), member('qa_checker', 'Noor Haddad'),
]);
const [owner, mod, sup, plain, revoked, expired, target, reporter, checks] = people;
const cleanUp = () => sql(`set session_replication_role = replica; delete from public.admin_operations where target_id = '${target.id}'; delete from public.member_suspensions where user_id = '${target.id}'; delete from public.content_reports where target_user_id = '${target.id}'; delete from public.moderation_blocked_terms where term = 'qa matrix word';`);

const O = ['owner'], OM = ['owner', 'moderator'], OS = ['owner', 'support'], ALL = ['owner', 'moderator', 'support'], VERIFY = ['owner', 'moderator', 'verification_team'], TEAM = [...ALL, 'verification_team'];
const why = 'Tried by the matrix test';
const item = { p_type: 'profile', p_id: target.id };
const decide = (p_decision, extra) => ({ ...item, p_decision, p_reason: why, p_remove: false, p_days: null, ...extra });
const act = (p_measure, extra) => ({ p_user_id: target.id, p_measure, p_reason: why, p_days: null, ...extra });
// call, input, who may. The heavy ones are last: the owner really does them.
const TABLE = [
  ['team', {}, O], ['dashboard', {}, ALL], ['members', { p_search: 'qa_', p_before: null, p_before_id: null }, ALL], ['member', { p_user_id: target.id }, ALL],
  ['reports', { p_tab: 'waiting', p_before: null, p_before_id: null }, OM], ['report', item, OM], ['open-file', { ...item, p_n: 0 }, OM],
  ['passed-reports', {}, ALL], ['words', { p_search: 'qa', p_category: null }, OM], ['activity', {}, TEAM], ['open-operations', {}, ALL],
  ['add-word', { p_term: 'qa matrix word', p_category: 'other' }, OM], ['remove-word', { p_term: 'qa matrix word' }, OM],
  ['send-email', { p_user_id: target.id, p_kind: 'send_password_reset', p_reason: why }, OS],
  ['raise-report', { p_user_id: target.id, p_reason: 'spam', p_note: why }, ALL],
  ['act-on-member', act('warn_member'), OM], ['act-on-member', act('suspend_member', { p_days: 2 }), OM], ['lift-suspension', { p_user_id: target.id, p_reason: why }, OM],
  ['set-verified', { p_user_id: target.id, p_verified: true, p_reason: why }, OM], ['set-verified', { p_user_id: target.id, p_verified: false, p_reason: why }, OM],
  ['decide-report', decide('ask_owner'), OM], ['decide-report', decide('ban_member'), O], ['decide-report', decide('no_violation'), OM],
  ['verification-figures', { p_zone: 'UTC' }, VERIFY], ['verification-requests', { p_filter: 'all', p_search: 'qa_', p_sort: 'newest', p_page: 1 }, VERIFY], ['verification-news', { p_seen: false }, VERIFY],
  ['verification-request', { p_id: randomUUID() }, VERIFY], ['verification-note', { p_id: randomUUID(), p_note: why }, VERIFY],
  ...['start', 'ask_info', 'approve', 'decline'].map((p_decision) => ['verification-decide', { p_id: randomUUID(), p_decision, p_message: why, p_note: why }, VERIFY]),
  ['verification-decide', { p_id: randomUUID(), p_decision: 'revoke', p_message: why, p_note: why }, OM],
  ['verification-assign', { p_id: randomUUID(), p_user_id: null }, VERIFY], ['verification-assign', { p_id: randomUUID(), p_user_id: owner.id }, O],
  ['verification-team', {}, O], ['verification-mode', { p_mode: 'both' }, O],
  ['invite', { p_username: 'nobody_with_this_name', p_role: 'support' }, O], ['change-role', { p_user_id: randomUUID(), p_role: 'support', p_reason: why }, O],
  ['remove-team-member', { p_user_id: randomUUID(), p_reason: why }, O], ['reset-authenticator', { p_user_id: randomUUID(), p_reason: why }, O],
  ['act-on-member', act('ban_member'), O], ['act-on-member', act('delete_account'), O],
];
// The account can be deleted only once, so the same through a report is checked for the roles that may not.
const DENIED_ONLY = [['decide-report', decide('delete_account'), O]];
const SEPARATE = ['session', 'confirm-authenticator', 'run-operation']; // tested on their own below and in tests/db/admin_team.sql
const source = readFileSync('src/admin/calls.ts', 'utf8');
const FN = Object.fromEntries([...source.matchAll(/^ {2}'?([a-z-]+)'?: \{\s*fn: '(admin_[a-z_]+)'/gm)].map((m) => [m[1], m[2]]));

cleanUp();
try {
  const reporterClient = await signedInClient(stack, reporter.email, reporter.password);
  /** The person as they were: one waiting report, no suspension. Every measure starts from here. */
  const startAgain = async () => {
    cleanUp();
    ok(await reporterClient.from('content_reports').insert({ target_type: 'profile', target_id: target.id, reason: 'spam' }));
  };
  await startAgain();
  const logins = await Promise.all([teamLogin(owner, 'owner'), teamLogin(mod, 'moderator'), teamLogin(sup, 'support'), teamLogin(revoked, 'moderator'), teamLogin(expired, 'moderator'), teamLogin(checks, 'verification_team')]);
  sql(`update public.team_members set status = 'revoked' where user_id = '${revoked.id}'; update public.team_members set status = 'invited', accepted_at = null, setup_expires_at = now() - interval '1 minute' where user_id = '${expired.id}';`);
  const clients = { owner: logins[0].client, moderator: logins[1].client, support: logins[2].client, verification_team: logins[5].client };
  const outside = {
    'logged out': null, member: await signedInClient(stack, plain.email, plain.password), 'removed from the team': logins[3].client,
    'expired invitation': logins[4].client, 'team login without a code': await signedInClient(stack, sup.email, sup.password),
  };
  const tokenOf = async (client) => client && (await sessionOf(client)).access_token;
  /** The answer of the database function itself: 'ok' or the code it refuses with. */
  const direct = async (token, call, input) => {
    const res = await fetch(`${stack.url}/rest/v1/rpc/${FN[call]}`, { method: 'POST', headers: { apikey: stack.anonKey, Authorization: `Bearer ${token ?? stack.anonKey}`, 'Content-Type': 'application/json', ...(token && cookieOf(token) && { 'x-sinc-admin-login': cookieOf(token) }) }, body: JSON.stringify(input) });
    const body = await res.json().catch(() => null);
    if (res.ok) return body && !Array.isArray(body) && body.ok === false ? body.code : 'ok';
    return body.hint || body.code;
  };

  await check('every call of the website is in the table', async () => {
    const listed = [...source.slice(source.indexOf('ADMIN_CALLS')).matchAll(/^ {2}'?([a-z-]+)'?: \{/gm)].map((m) => m[1]);
    assert.deepEqual(listed.sort(), [...new Set([...TABLE.map(([c]) => c), ...SEPARATE])].sort());
    assert.equal(Object.keys(FN).length, listed.length);
  });
  for (const [who, client] of Object.entries(outside)) {
    await check(`${who}: every operation is refused, by the website and by the database`, async () => {
      const token = await tokenOf(client);
      const wrong = [];
      await Promise.all([...TABLE, ['run-operation', { p_id: randomUUID() }]].map(async ([call, input]) => {
        const web = await api(call, token, input);
        if (web.status !== (client ? 403 : 401)) wrong.push(`${call}: website ${web.status}`);
        const db = await direct(token, call, input);
        // 42501: the function itself is closed to people who are not logged in.
        if (db !== (client ? 'not_found' : '42501')) wrong.push(`${call}: database ${db}`);
      }));
      assert.deepEqual(wrong, []);
    });
  }
  for (const role of ['verification_team', 'support', 'moderator', 'owner']) {
    await check(`${role}: exactly the operations of the role`, async () => {
      const token = await tokenOf(clients[role]);
      const wrong = [];
      const denied = [...TABLE, ...DENIED_ONLY].filter(([, , may]) => !may.includes(role));
      await Promise.all(denied.map(async ([call, input]) => {
        const name = `${call} ${input.p_measure ?? input.p_decision ?? ''}`;
        const web = await api(call, token, input);
        if (web.status !== 403 || web.body.code !== 'not_allowed') wrong.push(`${name}: website ${web.status} ${web.body?.code}`);
        const db = await direct(token, call, input);
        if (db !== 'not_allowed') wrong.push(`${name}: database ${db}`);
      }));
      for (const [call, input] of TABLE.filter(([, , may]) => may.includes(role))) {
        if (['decide-report', 'act-on-member'].includes(call)) await startAgain();
        if (call === 'lift-suspension') await api('act-on-member', token, act('suspend_member', { p_days: 2 }));
        const web = await api(call, token, input);
        // Made-up people and files are refused for what they are, never for the role.
        const madeUp = ['invite', 'change-role', 'remove-team-member', 'reset-authenticator', 'open-file', 'verification-request', 'verification-note', 'verification-decide', 'verification-assign'].includes(call);
        if (madeUp ? !['invalid', 'not_found'].includes(web.body?.code) : web.status !== 200) wrong.push(`${call} ${input.p_measure ?? input.p_decision ?? ''}: website ${web.status} ${JSON.stringify(web.body)}`);
      }
      assert.deepEqual(wrong, []);
    });
  }
  await check('the owner\'s last step really happened, and refused attempts are in the log', async () => {
    assert.equal(sql(`select count(*) from auth.users where id = '${target.id}'`), '0');
    assert.ok(Number(sql(`select count(*) from public.admin_log where actor_id = '${sup.id}' and result = 'refused' and created_at > now() - interval '3 minutes'`)) > 0);
  });
} finally {
  cleanUp();
  people.forEach(leaveTeam);
}
process.exit(done() ? 1 : 0);
