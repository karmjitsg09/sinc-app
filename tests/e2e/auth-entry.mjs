// Opening the site, signing up, signing in, resetting a password, reloading and signing out, against the LOCAL Supabase stack.
// Usage: node scripts/web-local.mjs dev, then: node tests/e2e/auth-entry.mjs
// CHROMIUM=<path> uses an installed browser, SHOTS=<folder> saves screenshots.
import { chromium } from 'playwright';
import { adminClient, anonClient, ensureUser, getLocalStack, randomPassword } from '../../scripts/local-supabase.mjs';
import { must } from './chat-people.mjs';

const WEB = process.env.BASE_URL ?? 'http://localhost:3100';
const admin = adminClient(getLocalStack());
const email = 'qa-auth-entry@sinc.test';
const { id, password } = await ensureUser(admin, email, 'Entry Tester');
must(await admin.from('profiles').update({ onboarding_completed: true }).eq('id', id));
must(await admin.from('user_private_details').update({ terms_required: false }).eq('user_id', id));

let failed = 0;
const problems = [];
const assert = (ok, why) => {
  if (!ok) throw new Error(why);
};
async function check(name, work) {
  try {
    await work();
    console.log(`PASS ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}\n     ${String(e.message ?? e).split('\n').slice(0, 4).join('\n     ')}`);
  }
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
// Records any full-screen canvas from the first moment of every page, however briefly it shows. The small one that fills the sides of a video post is not meant.
async function newContext(options) {
  const context = await browser.newContext({ reducedMotion: 'no-preference', ...options });
  await context.addInitScript(() => {
    new MutationObserver(() => {
      if (document.querySelector('canvas:not(.reel-backdrop)')) sessionStorage.setItem('qa_canvas_seen', '1');
    }).observe(document, { childList: true, subtree: true });
  });
  context.on('page', (page) => {
    page.setDefaultTimeout(12_000);
    page.on('pageerror', (e) => problems.push(e.message));
    page.on('response', (r) => r.url().includes('/sinc-intro/') && problems.push(`requested ${r.url()}`));
  });
  return context;
}
const noAnimation = async (page) => assert(!(await page.evaluate(() => sessionStorage.getItem('qa_canvas_seen'))), 'a canvas animation was shown');
const shell = (page) => page.locator('.sinc-app-shell');
const signIn = async (page, secret) => {
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(secret);
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
};

const context = await newContext({ viewport: { width: 1280, height: 800 } });
const page = await context.newPage();
await check('opening the site signed out goes straight to the sign-in form', async () => {
  await page.goto(WEB);
  await page.locator('#email').waitFor();
  assert(new URL(page.url()).pathname === '/login', page.url());
  assert(!(await page.getByRole('button', { name: 'Skip', exact: true }).count()), 'Skip button shown');
  await noAnimation(page);
  await page.waitForFunction(() => [...document.querySelectorAll('.login-page img')].every((i) => i.naturalWidth > 0));
  assert((await page.locator('.login-photo img').count()) === 3, 'photos missing');
  const moving = await page.evaluate(() => document.getAnimations().filter((x) => x instanceof CSSAnimation).map((x) => x.animationName));
  assert(!moving.length, `still animating: ${moving}`);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/entry-login.png` });
});
await check('sign-up and forgot password open, and back to sign-in', async () => {
  await page.goto(`${WEB}/signup`);
  await page.locator('#signup-submit-btn').waitFor();
  await page.locator('#auth-switch-to-signin-btn').click();
  await page.getByRole('button', { name: 'Sign In', exact: true }).waitFor();
  await page.goto(`${WEB}/forgot-password`);
  await page.getByText(/reset|forgot/i).first().waitFor();
  await noAnimation(page);
});
await check('a wrong password keeps the form and says so', async () => {
  await page.goto(`${WEB}/settings`);
  await page.locator('#email').waitFor();
  await signIn(page, 'not-the-password-1');
  await page.getByText(/invalid|incorrect/i).first().waitFor();
  assert(!(await shell(page).count()), 'the app opened');
});
await check('signing in opens the page first asked for', async () => {
  await signIn(page, password);
  await shell(page).waitFor();
  await page.waitForURL(`${WEB}/settings`);
  await noAnimation(page);
});
await check('reload and a new tab open the app directly', async () => {
  await page.reload();
  await shell(page).waitFor();
  assert(new URL(page.url()).pathname === '/settings', page.url());
  await noAnimation(page);
  const tab = await context.newPage();
  await tab.goto(WEB);
  await shell(tab).waitFor();
  await noAnimation(tab);
  if (process.env.SHOTS) await tab.screenshot({ path: `${process.env.SHOTS}/entry-home.png` });
  await tab.close();
});
await check('the intro is gone from Settings and the profile menu', async () => {
  await page.goto(`${WEB}/profile/menu`);
  await shell(page).waitFor();
  await page.getByText('Log Out').first().waitFor();
  assert(!(await page.getByText(/SINC Intro|Play Intro|Welcome Film/i).count()), 'replay option still there');
});
await check('signing out goes straight to the form, and signing in again opens Home', async () => {
  await page.goto(WEB);
  await page.locator('.sidebar-logout-btn').click();
  await page.locator('#email').waitFor();
  await noAnimation(page);
  await page.reload();
  await page.locator('#email').waitFor();
  await signIn(page, password);
  await shell(page).waitFor();
  assert(!new URL(page.url()).pathname.startsWith('/login'), page.url());
  await noAnimation(page);
});
await check('phone: opens straight to the form', async () => {
  const phone = await (await newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true })).newPage();
  await phone.goto(WEB);
  await phone.locator('#email').waitFor();
  assert(!(await phone.locator('.login-photo').first().isVisible()), 'photos shown on a phone');
  assert(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the page scrolls sideways');
  await noAnimation(phone);
  if (process.env.SHOTS) await phone.screenshot({ path: `${process.env.SHOTS}/entry-login-phone.png` });
});

const fresh = async () => (await newContext({ viewport: { width: 1280, height: 800 } })).newPage();
const shot = async (p, name) => process.env.SHOTS && (await p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));
const fillBirthDate = async (p, day, month, year) => {
  await p.locator('#birth-day').selectOption(day);
  await p.locator('#birth-month').selectOption({ label: month });
  await p.locator('#birth-year').selectOption(year);
};
const noSidewaysScroll = async (p) => assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the page scrolls sideways');
const heading = (p, name) => p.getByRole('heading', { level: 1, name, exact: true });
const setupStep = (p, n) => p.getByRole('region', { name: `Profile setup step ${n} of 9` });
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

await check('sign-up explains each missing field, and Google needs the terms box first', async () => {
  const p = await fresh();
  await p.goto(`${WEB}/signup`);
  await p.locator('#google-signin-btn').click();
  await p.locator('#acceptedTerms-error').waitFor();
  assert(await p.locator('#acceptedTerms').evaluate((box) => box === document.activeElement), 'the terms box is not focused');
  await p.locator('#email').fill('not-an-email');
  await p.locator('#password').fill('short');
  await p.locator('#signup-submit-btn').click();
  for (const text of ['Please enter a valid email address', 'Password must be at least 8 characters', 'Enter your date of birth', 'Full name is required']) {
    await p.getByText(text, { exact: true }).waitFor();
  }
  assert(new URL(p.url()).pathname === '/signup', p.url());
  await p.context().close();
});
await check('sign-up makes a username from the full name, and says when one is taken', async () => {
  const taken = must(await admin.from('profiles').select('username').eq('id', id).single()).username;
  for (const viewport of [{ width: 1280, height: 800 }, { width: 375, height: 812 }]) {
    const p = await (await newContext({ viewport })).newPage();
    const username = p.locator('#username');
    const shows = (value) => p.waitForFunction((v) => document.querySelector('#username').value === v, value);
    await p.goto(`${WEB}/signup`);
    await p.locator('#name').fill('Zzqa Naïve Person');
    await shows('zzqanaiveperson');
    await p.getByText('@zzqanaiveperson is available').waitFor();
    // It keeps following the name until the member types their own.
    await p.locator('#name').fill('Zzqa Someone');
    await shows('zzqasomeone');
    await username.fill(taken.toUpperCase());
    await p.getByText('This username is taken. Try another one').waitFor();
    await shot(p, `entry-signup-taken-${viewport.width}`);
    await username.fill('ab');
    await p.getByText('Username must be at least 3 characters').waitFor();
    await username.fill('zzqa_mine');
    await p.getByText('@zzqa_mine is available').waitFor();
    await p.locator('#name').fill('Zzqa Changed');
    await p.waitForTimeout(700);
    assert((await username.inputValue()) === 'zzqa_mine', 'typing the name replaced a chosen username');
    await username.fill('');
    await username.blur();
    await shows('zzqachanged');
    await fillBirthDate(p, '31', 'February', '1999');
    await p.locator('#signup-submit-btn').click();
    await p.getByText('That date does not exist. Check the day and month').waitFor();
    await fillBirthDate(p, '1', 'January', String(new Date().getFullYear() - 10));
    await p.locator('#signup-submit-btn').click();
    await p.getByText('You must be 18 or older to join SINC').waitFor();
    await noSidewaysScroll(p);
    // A failed check is never reported as available.
    await p.route('**/rpc/username_available', (r) => r.fulfill({ status: 500, headers: cors, json: { message: 'down' } }));
    await username.fill('zzqa_offline');
    await p.getByText('We could not check this username.').waitFor();
    await p.getByRole('button', { name: 'Back to sign in' }).click();
    await heading(p, 'Sign in to SINC').waitFor();
    await p.context().close();
  }
});
await check('a username taken at the last moment asks for another, and no account is made', async () => {
  const taken = must(await admin.from('profiles').select('username').eq('id', id).single()).username;
  const who = `qa-race-${Date.now()}@sinc.test`;
  const p = await fresh();
  let answers = 0;
  // The form is told the name is free, as it was a moment earlier; the database then refuses it.
  await p.route('**/rpc/username_available', (r) => (r.request().method() === 'POST' && ++answers <= 2 ? r.fulfill({ headers: cors, json: true }) : r.continue()));
  await p.goto(`${WEB}/signup`);
  await p.locator('#email').fill(who);
  await p.locator('#password').fill(randomPassword());
  await fillBirthDate(p, '12', 'April', '1999');
  await p.locator('#name').fill('Race Tester');
  await p.locator('#username').fill(taken);
  await p.getByText(`@${taken} is available`).waitFor();
  await p.locator('#acceptedTerms').check();
  await p.locator('#signup-submit-btn').click();
  await p.getByText('This username is taken. Try another one').waitFor();
  const { data } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  assert(!data.users.some((u) => u.email === who), 'an account was made');
  await p.context().close();
});
await check('sign-up refuses a used address, then creates an account and sets up its profile', async () => {
  const p = await fresh();
  await p.goto(`${WEB}/signup`);
  await p.locator('#email').fill(email);
  await p.locator('#password').fill(randomPassword());
  await p.locator('#name').fill('New Member');
  await fillBirthDate(p, '12', 'April', '1999');
  const chosen = `qa_new_${Date.now()}`;
  await p.locator('#username').fill(chosen);
  await p.locator('#acceptedTerms').check();
  await p.locator('#signup-submit-btn').click();
  await p.getByText('An account with this email already exists. Try signing in.').waitFor();
  const newEmail = `qa-signup-${Date.now()}@sinc.test`;
  await p.locator('#email').fill(newEmail);
  await p.locator('#signup-submit-btn').click();
  await p.locator('.login-page').waitFor({ state: 'detached' });
  const { data } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const member = data.users.find((u) => u.email === newEmail);
  assert(member, 'the account was not created');
  try {
    await setupStep(p, 1).waitFor();
    await shot(p, 'entry-setup');
    // Answers are saved step by step, and a reload carries on from there.
    assert((await p.locator('input[type="date"]').inputValue()) === '1999-04-12', 'the birth date from sign-up is not filled in');
    assert((await p.getByPlaceholder('choose_a_username').inputValue()) === chosen, 'the chosen username was not kept');
    await p.getByPlaceholder('choose_a_username').fill('QaAuth Entry');
    await p.getByText('@qaauthentry is available').waitFor();
    await p.getByPlaceholder('choose_a_username').fill(chosen);
    await p.getByRole('button', { name: /^Save & Continue/ }).click();
    await setupStep(p, 2).waitFor();
    await p.getByRole('button', { name: /^Skip/ }).click();
    await setupStep(p, 3).waitFor();
    await p.getByPlaceholder(/university|college|institution/i).first().fill('Anna University');
    await p.getByPlaceholder(/b\.?tech|course|degree|computer/i).first().fill('Design');
    await p.getByRole('button', { name: /^Save & Continue/ }).click();
    await setupStep(p, 4).waitFor();
    await p.reload();
    await setupStep(p, 2).waitFor();
    for (let step = 2; step <= 8; step++) {
      await setupStep(p, step).waitFor();
      await p.getByRole('button', { name: /^Skip/ }).click();
    }
    assert((await p.getByText('Not added', { exact: true }).count()) === 1, 'only the skipped location should read as not added');
    await p.getByRole('button', { name: /^Complete Profile/ }).click();
    await shell(p).waitFor();
    const row = must(await admin.from('profiles').select('username, onboarding_completed, role, profession_type').eq('id', member.id).single());
    const own = must(await admin.from('user_private_details').select('date_of_birth, profession_details, location_country').eq('user_id', member.id).single());
    assert(row.username === chosen && row.onboarding_completed && row.role === 'Student at Anna University', JSON.stringify(row));
    assert(own.date_of_birth === '1999-04-12' && own.profession_details?.course === 'Design', 'a saved answer was lost');
    assert(!own.location_country, 'a skipped location was saved');
    await p.reload();
    await shell(p).waitFor();
  } finally {
    const { error } = await admin.auth.admin.deleteUser(member.id);
    if (error) throw error;
  }
  await p.context().close();
});
await check('a new member who signs in later is offered setup once, and can leave it', async () => {
  // Same path as confirming by email or joining with Google: the account exists before the first sign-in.
  const who = `qa-later-${Date.now()}@sinc.test`;
  const secret = randomPassword();
  const { data, error } = await admin.auth.admin.createUser({ email: who, password: secret, email_confirm: true, user_metadata: { name: 'Later Member', terms_accepted: true } });
  if (error) throw error;
  try {
    const p = await fresh();
    await p.goto(WEB);
    await p.locator('#email').fill(who);
    await p.locator('#password').fill(secret);
    await p.getByRole('button', { name: 'Sign In', exact: true }).click();
    await setupStep(p, 1).waitFor();
    await p.getByRole('button', { name: 'Set up later' }).click();
    await shell(p).waitFor();
    await p.waitForFunction(() => !document.querySelector('.profile-setup-wizard-card'));
    for (;;) {
      if (must(await admin.from('profiles').select('onboarding_completed').eq('id', data.user.id).single()).onboarding_completed) break;
      await p.waitForTimeout(100);
    }
    await p.reload();
    await shell(p).waitFor();
    assert(must(await admin.from('profiles').select('role, profession_type').eq('id', data.user.id).single()).role === 'Member', 'the role changed');
    await p.context().close();
  } finally {
    await admin.auth.admin.deleteUser(data.user.id);
  }
});
await check('sign-up says to check the email when confirmation is needed', async () => {
  const p = await fresh();
  await p.route('**/auth/v1/signup**', (r) => r.fulfill({ headers: cors, json: { id, aud: 'authenticated', email: 'someone@sinc.test', identities: [] } }));
  await p.goto(`${WEB}/signup`);
  await p.locator('#email').fill('someone@sinc.test');
  await p.locator('#password').fill(randomPassword());
  await p.locator('#name').fill('Someone');
  await fillBirthDate(p, '12', 'April', '1999');
  await p.locator('#acceptedTerms').check();
  await p.locator('#signup-submit-btn').click();
  await heading(p, 'Check your email').waitFor();
  await shot(p, 'entry-signup-check-email');
  await p.getByRole('button', { name: 'Back to Sign In' }).click();
  await heading(p, 'Sign in to SINC').waitFor();
  await p.context().close();
});
await check('forgot password reports a failure, then confirms the link was sent', async () => {
  const p = await fresh();
  let status = 429;
  await p.route('**/auth/v1/recover**', (r) => r.fulfill({ status, headers: cors, json: status === 200 ? {} : { code: 'over_email_send_rate_limit', message: 'limit' } }));
  await p.goto(`${WEB}/forgot-password`);
  await p.getByRole('button', { name: 'Send Reset Link' }).click();
  await p.getByText('Email is required').waitFor();
  await p.locator('#forgot-email').fill(email);
  await p.getByRole('button', { name: 'Send Reset Link' }).click();
  await p.getByText('Too many requests.').waitFor();
  status = 200;
  await p.getByRole('button', { name: 'Send Reset Link' }).click();
  await heading(p, 'Check your email').waitFor();
  await shot(p, 'entry-reset-sent');
  await p.context().close();
});
await check('a reset link asks for a new password, saves it and opens the app', async () => {
  const who = 'qa-reset@sinc.test';
  const user = await ensureUser(admin, who, 'Reset Tester');
  must(await admin.from('profiles').update({ onboarding_completed: true }).eq('id', user.id));
  must(await admin.from('user_private_details').update({ terms_required: false }).eq('user_id', user.id));
  const { data, error } = await admin.auth.admin.generateLink({ type: 'recovery', email: who });
  if (error) throw error;
  const landing = new URL((await fetch(data.properties.action_link, { redirect: 'manual' })).headers.get('location'));
  const p = await fresh();
  await p.goto(`${WEB}/${landing.hash}`);
  await heading(p, 'Choose a new password').waitFor();
  assert(!(await shell(p).count()), 'the app opened before the password was changed');
  await p.reload();
  await heading(p, 'Choose a new password').waitFor();
  assert(!(await shell(p).count()), 'a reload opened the app before the password was changed');
  await shot(p, 'entry-new-password');
  const secret = randomPassword();
  await p.locator('#new-password').fill(secret);
  await p.locator('#confirm-password').fill(`${secret}x`);
  await p.getByRole('button', { name: 'Update Password' }).click();
  await p.getByText('Passwords do not match').waitFor();
  await p.locator('#confirm-password').fill(secret);
  await p.getByRole('button', { name: 'Update Password' }).click();
  await heading(p, 'Password updated').waitFor();
  await p.getByRole('button', { name: 'Continue to SINC' }).click();
  await shell(p).waitFor();
  const old = await anonClient().auth.signInWithPassword({ email: who, password: user.password });
  assert(old.error, 'the old password still works');
  const now = await anonClient().auth.signInWithPassword({ email: who, password: secret });
  assert(!now.error, `the new password does not work: ${now.error?.message}`);
  // The same link a second time has expired.
  const again = new URL((await fetch(data.properties.action_link, { redirect: 'manual' })).headers.get('location'));
  const q = await fresh();
  await q.goto(`${WEB}/${again.hash}`);
  await q.getByText(/invalid or has expired/i).waitFor();
  await shot(q, 'entry-reset-expired');
  // New links open the reset page, which says what happened and offers another one.
  await q.goto('about:blank');
  await q.goto(`${WEB}/forgot-password${again.hash}`);
  await q.getByRole('alert').getByText(/reset link is invalid or has expired/i).waitFor();
  await shot(q, 'entry-reset-expired-page');
  await q.getByRole('button', { name: 'Back to Sign In' }).click();
  await heading(q, 'Sign in to SINC').waitFor();
  assert(!(await q.getByText(/has expired/i).count()), 'the message followed to the sign-in page');
  await p.context().close();
  await q.context().close();
});
await check('Edit Profile checks a new username before saving', async () => {
  const taken = must(await admin.from('profiles').select('username').neq('id', id).limit(1).single()).username;
  const p = await fresh();
  await p.goto(`${WEB}/profile`);
  await signIn(p, password);
  await p.getByRole('button', { name: /edit profile/i }).first().click();
  const field = p.getByPlaceholder('choose_a_username');
  await field.waitFor();
  await p.getByText('This is your username').waitFor();
  await field.fill(taken);
  await p.getByText('This username is taken. Try another one').waitFor();
  await p.getByRole('button', { name: /^Save & Continue/ }).click();
  assert(await field.isVisible(), 'a taken username was accepted');
  await shot(p, 'entry-edit-username');
  await p.context().close();
});
await check('an account that has not agreed to the terms sees the last step', async () => {
  must(await admin.from('user_private_details').update({ terms_required: true }).eq('user_id', id));
  const p = await fresh();
  await p.goto(WEB);
  await signIn(p, password);
  await heading(p, 'One last step').waitFor();
  await shot(p, 'entry-terms');
  await p.locator('#confirm-terms-btn').click();
  await p.locator('#acceptedTerms-error').waitFor();
  await p.locator('#acceptedTerms').check();
  await p.locator('#confirm-terms-btn').click();
  await shell(p).waitFor();
  await p.context().close();
});
await check('no page errors', async () => assert(!problems.length, [...new Set(problems)].join('; ')));

await browser.close();
process.exit(failed ? 1 : 0);
