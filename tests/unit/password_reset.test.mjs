import { test } from 'node:test';
import assert from 'node:assert/strict';
import { endPasswordReset, isPasswordReset, passwordResetUrl, resetEmailProblem, resetLinkProblem } from '../../src/lib/passwordReset.ts';

const memory = () => {
  const kept = new Map();
  return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
};
const LINK = '#access_token=a&refresh_token=r&type=recovery';

test('the emailed link comes back to the reset page', () => {
  assert.equal(passwordResetUrl('https://web.example.com'), 'https://web.example.com/forgot-password');
  assert.equal(passwordResetUrl('http://localhost:3100/'), 'http://localhost:3100/forgot-password');
});

test('a link that no longer works is explained on the reset page only', () => {
  const expired = 'Email link is invalid or has expired';
  assert.match(resetLinkProblem('/forgot-password', expired), /reset link .*expired.*new one/i);
  assert.match(resetLinkProblem('/Forgot-Password/', expired), /reset link/i);
  assert.equal(resetLinkProblem('/login', expired), expired);
  assert.equal(resetLinkProblem('/', 'access_denied'), 'access_denied');
});

test('reloading the page still asks for the new password', () => {
  const tab = memory();
  assert.equal(isPasswordReset('', tab), false);
  assert.equal(isPasswordReset(LINK, tab), true);
  assert.equal(isPasswordReset('', tab), true, 'a reload skipped the new password');
  endPasswordReset(tab);
  assert.equal(isPasswordReset('', tab), false);
});

test('other links do not ask for a new password, and blocked storage does not break the link', () => {
  const tab = memory();
  assert.equal(isPasswordReset('#access_token=a&type=signup', tab), false);
  assert.equal(isPasswordReset('#error=access_denied&error_code=otp_expired', tab), false);
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  assert.equal(isPasswordReset(LINK, blocked), true);
  assert.equal(isPasswordReset('', blocked), false);
  assert.doesNotThrow(() => endPasswordReset(blocked));
});

test('a failed email names the real reason', () => {
  assert.match(resetEmailProblem({ status: 429 }), /too many requests/i);
  assert.match(resetEmailProblem({ status: 0 }), /connection/i);
  assert.match(resetEmailProblem({}), /connection/i);
  const server = resetEmailProblem({ status: 500 });
  assert.match(server, /could not send/i);
  assert.doesNotMatch(server, /connection/i, 'our own failure was blamed on the connection');
});
