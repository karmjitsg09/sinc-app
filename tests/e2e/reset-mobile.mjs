// Resetting a password in the mobile app (run in a browser at phone size), against the LOCAL Supabase stack.
// Usage: node scripts/mobile-web-local.mjs, then: node tests/e2e/reset-mobile.mjs
// CODES_URL=<address> also tests an app started with EXPO_PUBLIC_EMAIL_CODES=1.
// SHOTS=<folder> saves screenshots, CHROMIUM=<path> uses an installed browser.
import { chromium } from 'playwright';
import { adminClient, anonClient, ensureUser, getLocalStack, randomPassword } from '../../scripts/local-supabase.mjs';
import { must } from './chat-people.mjs';

const APP = process.env.APP_URL ?? 'http://localhost:8090';
const CODES = process.env.CODES_URL;
const admin = adminClient(getLocalStack());
const email = 'qa-reset-mobile@sinc.test';
const { id, password } = await ensureUser(admin, email, 'Reset Phone');
must(await admin.from('profiles').update({ onboarding_completed: true }).eq('id', id));
must(await admin.from('user_private_details').update({ terms_required: false }).eq('user_id', id));

let failed = 0;
const problems = [];
const assert = (ok, why) => {
  if (!ok) throw new Error(why);
};
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
async function check(name, url, work) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(() => localStorage.setItem('sinc.welcomeFilmSeen', '1')); // the opening film would cover the first screen
  await context.route(/supabase\.co/, (r) => {
    problems.push('not using the local stack');
    return r.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (e) => problems.push(e.message));
  const shot = (file) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${file}.png` });
  try {
    await page.goto(`${url}/forgot-password`);
    await page.getByText('Forgot your password?').waitFor({ timeout: 30_000 });
    await work(page, shot);
    console.log(`PASS ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}\n     ${String(e.message ?? e).split('\n').slice(0, 4).join('\n     ')}`);
    await shot(`reset-failed-${failed}`);
  }
  await context.close();
}
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'x-supabase-api-version': '2024-01-01', 'access-control-expose-headers': '*' };
const answer = (page, status, json) => page.route('**/auth/v1/recover**', (r) => (r.request().method() === 'OPTIONS' ? r.continue() : r.fulfill({ status, headers: cors, json })));
const ask = async (page, button = 'Send link') => {
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByRole('button', { name: button, exact: true }).click();
};

await check('link: a wrong address is refused, then the email is asked for', APP, async (page, shot) => {
  await page.getByLabel('Email', { exact: true }).fill('nobody');
  await page.getByRole('button', { name: 'Send link', exact: true }).click();
  await page.getByText('Enter a valid email address').waitFor();
  const [request] = await Promise.all([page.waitForRequest((r) => r.url().includes('/auth/v1/recover') && r.method() === 'POST'), ask(page)]);
  assert(new URL(request.url()).searchParams.get('redirect_to')?.endsWith('/forgot-password'), request.url());
  await page.getByText('Check your email', { exact: true }).waitFor();
  await page.getByText(/Send a new link in \d+s/).waitFor();
  await shot('reset-mobile-sent');
});
await check('link: no promise of an email when the service has reached its limit', APP, async (page, shot) => {
  await answer(page, 429, { code: 'over_email_send_rate_limit', message: 'email rate limit exceeded' });
  await ask(page);
  await page.getByText(/could not send/i).waitFor();
  assert(!(await page.getByText('Check your email', { exact: true }).count()), 'the app said an email was sent');
  await shot('reset-mobile-limit');
});
await check('link: asked again within the minute, the first email still counts', APP, async (page) => {
  await answer(page, 429, { code: 'over_email_send_rate_limit', message: 'For security purposes, you can only request this after 42 seconds.' });
  await ask(page);
  await page.getByText('Check your email', { exact: true }).waitFor();
});
await check('link: a failure on the server is explained', APP, async (page) => {
  await answer(page, 500, { code: 'unexpected_failure', message: 'Error sending recovery email' });
  await ask(page);
  await page.getByText(/could not send/i).waitFor();
});
await check('link: no connection is explained', APP, async (page) => {
  await page.route('**/auth/v1/recover**', (r) => r.abort());
  await ask(page);
  await page.getByText(/appear to be offline/).waitFor();
});

if (CODES) {
  const enterCode = async (page) => {
    await ask(page, 'Send code');
    await page.getByText('Enter the code', { exact: true }).waitFor();
    // The local email has a link only, so the code comes from the admin address.
    const { data, error } = await admin.auth.admin.generateLink({ type: 'recovery', email });
    if (error) throw error;
    return data.properties.email_otp;
  };
  await check('code: leaving before choosing a password logs no one in', CODES, async (page) => {
    await page.getByLabel('6-digit code').fill(await enterCode(page));
    await page.getByText('Create a new password').waitFor();
    await page.getByRole('button', { name: /back/i }).first().click();
    await page.getByText('Create a new password').waitFor({ state: 'detached' });
    await page.goto(CODES);
    await page.getByText('Create new account').first().waitFor();
    const { error } = await anonClient().auth.signInWithPassword({ email, password });
    assert(!error, 'the old password stopped working');
  });
  await check('code: a wrong code is refused, the right one changes the password, and it logs in', CODES, async (page, shot) => {
    const code = await enterCode(page);
    await page.getByLabel('6-digit code').fill(code === '000000' ? '111111' : '000000');
    await page.getByText(/wrong or has expired/).waitFor();
    await page.getByLabel('6-digit code').fill(code);
    await page.getByText('Create a new password').waitFor();
    const secret = randomPassword();
    await page.getByLabel('New password', { exact: true }).fill(secret);
    await page.getByLabel('Repeat new password', { exact: true }).fill(`${secret}x`);
    await page.getByRole('button', { name: 'Save password' }).click();
    await page.getByText('Passwords do not match').waitFor();
    await shot('reset-mobile-new-password');
    await page.getByLabel('Repeat new password', { exact: true }).fill(secret);
    await page.getByRole('button', { name: 'Save password' }).click();
    await page.getByText('Password changed').waitFor();
    const old = await anonClient().auth.signInWithPassword({ email, password });
    assert(old.error, 'the old password still works');
    await page.getByRole('button', { name: 'Log in', exact: true }).click();
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(secret);
    await page.getByRole('button', { name: 'Log in', exact: true }).last().click();
    await page.getByRole('tab').first().waitFor();
    await shot('reset-mobile-logged-in');
  });
}
if (problems.length) {
  failed++;
  console.log(`FAIL no page errors\n     ${[...new Set(problems)].join('\n     ')}`);
} else console.log('PASS no page errors');

await browser.close();
process.exit(failed ? 1 : 0);
