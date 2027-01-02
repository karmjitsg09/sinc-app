// A new account made in the mobile app: the link in the email leads back into the app. Against the LOCAL Supabase stack.
// Usage: node scripts/web-local.mjs dev, node scripts/mobile-web-local.mjs, then: node tests/e2e/confirm-mobile.mjs
// SHOTS=<folder> saves screenshots, CHROMIUM=<path> uses an installed browser.
import { chromium, devices } from 'playwright';
import { adminClient, getLocalStack, randomPassword } from '../../scripts/local-supabase.mjs';
import { must } from './chat-people.mjs';

const WEB = process.env.BASE_URL ?? 'http://localhost:3100';
const APP = process.env.APP_URL ?? 'http://localhost:8090';
const MAIL = process.env.MAIL_URL ?? 'http://127.0.0.1:56324';
const APP_LINK = 'sinc://confirmed';
const admin = adminClient(getLocalStack());

// An account whose email is not confirmed yet, as sign-up leaves it on the live project.
const email = `qa-confirm-${Date.now()}@sinc.test`;
const password = randomPassword();
const { data: made, error: notMade } = await admin.auth.admin.createUser({ email, password, user_metadata: { full_name: 'Confirm Tester' } });
if (notMade) throw notMade;
must(await admin.from('profiles').update({ onboarding_completed: true }).eq('id', made.user.id));
must(await admin.from('user_private_details').update({ terms_required: false }).eq('user_id', made.user.id));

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
async function open(options) {
  const context = await browser.newContext(options);
  await context.addInitScript(() => localStorage.setItem('sinc.welcomeFilmSeen', '1')); // the opening film would cover the first screen
  await context.route(/supabase\.co/, (r) => {
    problems.push('not using the local stack');
    return r.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  page.on('pageerror', (e) => problems.push(e.message));
  // Every address the page tries to open by itself, also those a browser on a computer cannot open.
  page.asked = [];
  const cdp = await context.newCDPSession(page);
  await cdp.send('Page.enable');
  cdp.on('Page.frameRequestedNavigation', (e) => page.asked.push(e.url));
  return page;
}
const shot = (page, name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
const phone = devices['Pixel 7'];
const appLink = (page) => page.getByRole('link', { name: 'Open the SINC app' });

const app = await open({ viewport: { width: 390, height: 844 } });
let landing;
await check('the app asks for a link that comes back to it', async () => {
  const since = Date.now() - 1_000;
  await app.goto(`${APP}/sign-in`);
  await app.getByLabel('Email', { exact: true }).fill(email);
  await app.getByLabel('Password', { exact: true }).fill(password);
  await app.getByRole('button', { name: 'Log in', exact: true }).click();
  await app.getByText('Check your email', { exact: true }).waitFor();
  await shot(app, 'confirm-app-waiting');
  await app.clock.install();
  await app.clock.fastForward(61_000);
  const [request] = await Promise.all([
    app.waitForRequest((r) => r.url().includes('/auth/v1/resend') && r.method() === 'POST'),
    app.getByRole('button', { name: 'Send a new link', exact: true }).click(),
  ]);
  const back = new URL(request.url()).searchParams.get('redirect_to');
  let mail;
  for (let i = 0; i < 30 && !mail; i++) {
    const found = await (await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)).json();
    mail = found.messages?.find((m) => +new Date(m.Created) >= since);
    if (!mail) await new Promise((r) => setTimeout(r, 500));
  }
  assert(mail, 'no email arrived');
  const html = (await (await fetch(`${MAIL}/api/v1/message/${mail.ID}`)).json()).HTML;
  const link = html.match(/href="([^"]*\/auth\/v1\/verify[^"]*)"/)[1].replace(/&amp;/g, '&');
  // The local auth service lists port 3000 only and falls back to it, so take what it adds to the address.
  landing = { link, hash: new URL((await fetch(link, { redirect: 'manual' })).headers.get('location')).hash };
  assert(landing.hash.includes('access_token='), `the link did not work: ${landing.hash}`);
  assert(new URL(back).pathname === '/confirmed', `the link leads to ${back}`);
});
await check('on a phone, the link opens the app and logs no one in on the website', async () => {
  const page = await open(phone);
  await page.goto(`${WEB}/confirmed${landing.hash}`);
  await page.getByRole('heading', { name: 'Your email is confirmed' }).waitFor();
  for (let i = 0; i < 20 && !page.asked.includes(APP_LINK); i++) await page.waitForTimeout(100);
  assert(page.asked.includes(APP_LINK), 'the app was not opened');
  assert((await appLink(page).getAttribute('href')) === APP_LINK, 'the button does not open the app');
  assert(!page.url().includes('access_token'), 'the login is still in the address');
  assert(!(await page.evaluate(() => Object.keys(localStorage).some((k) => k.endsWith('-auth-token')))), 'the website kept a login');
  await shot(page, 'confirm-web-phone');
  await page.context().close();
});
await check('back in the app, the member is logged in without doing anything', async () => {
  await app.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await app.getByRole('tab').first().waitFor();
  await shot(app, 'confirm-app-open');
});
await check('a link that opens the app at log in shows a logged-in member the app', async () => {
  await app.goto(`${APP}/sign-in`);
  await app.getByRole('tab').first().waitFor();
});
await check('a link that was used already says so, and does not jump away', async () => {
  const again = new URL((await fetch(landing.link, { redirect: 'manual' })).headers.get('location')).hash;
  const page = await open({ ...phone, colorScheme: 'dark' });
  await page.goto(`${WEB}/confirmed${again}`);
  await page.getByRole('heading', { name: 'This link no longer works' }).waitFor();
  await page.reload();
  await page.getByRole('heading', { name: 'This link no longer works' }).waitFor();
  assert(!page.asked.includes(APP_LINK), 'the app was opened');
  assert(await appLink(page).isVisible(), 'no way back to the app');
  await shot(page, 'confirm-web-used');
  await page.context().close();
});
await check('on a computer, it says to go back to the phone', async () => {
  const page = await open({ viewport: { width: 1280, height: 800 } });
  await page.goto(`${WEB}/confirmed${landing.hash}`);
  await page.getByText(/SINC app on your phone/).waitFor();
  assert(!page.asked.includes(APP_LINK), 'tried to open an app');
  assert(!(await appLink(page).isVisible()), 'offers an app that is not there');
  await shot(page, 'confirm-web-computer');
  await page.getByRole('link', { name: 'Use SINC on the web' }).click();
  await page.getByRole('heading', { name: 'Sign in to SINC' }).waitFor();
  await page.context().close();
});
await check('no page errors', async () => assert(!problems.length, [...new Set(problems)].join('; ')));

await browser.close();
await admin.auth.admin.deleteUser(made.user.id);
process.exit(failed ? 1 : 0);
