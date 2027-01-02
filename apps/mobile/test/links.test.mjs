// What the app does with a link that opens it from outside.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redirectSystemPath } from '../src/app/+native-intent.ts';

const open = (path, initial = false) => redirectSystemPath({ path, initial });

test('coming back from the confirmation email stays on the screen that is waiting for it', () => {
  for (const link of ['sinc://confirmed', 'sinc://confirmed/', 'sinc:///confirmed', 'sinc://confirmed?from=email']) assert.equal(open(link), null, link);
});

test('when the phone had closed the app in the meantime, it opens at log in', () => {
  assert.equal(open('sinc://confirmed', true), '/sign-in');
});

test('other links are left alone', () => {
  for (const link of ['sinc://post/1', 'sinc://user/confirmed', 'sinc://confirmed-people', '/confirmedx', '']) {
    assert.equal(open(link), link);
    assert.equal(open(link, true), link);
  }
  assert.equal(open('sinc://auth-callback?code=1'), null);
  assert.equal(open('sinc://auth-callback?code=1', true), '/');
});
