// The mobile app (run in a browser at phone size) talking to the website, against the LOCAL Supabase stack.
// Usage: node scripts/web-local.mjs dev, node scripts/mobile-web-local.mjs, then: node tests/e2e/messaging-mobile.mjs
// SHOTS=<folder> saves screenshots, CHROMIUM=<path> uses an installed browser.
import { chromium } from 'playwright';
import { adminClient, getLocalStack } from '../../scripts/local-supabase.mjs';
import { preparePeople } from './chat-people.mjs';

const WEB = process.env.BASE_URL ?? 'http://localhost:3100';
const APP = process.env.APP_URL ?? 'http://localhost:8090';
const SHOTS = process.env.SHOTS;
const stack = getLocalStack();
const people = await preparePeople(stack, adminClient(stack));

let failed = 0;
let total = 0;
const problems = [];
const assert = (ok, why) => {
  if (!ok) throw new Error(why);
};
async function check(name, work) {
  total++;
  try {
    await work();
    console.log(`PASS ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}\n     ${String(e.message ?? e).split('\n').slice(0, 5).join('\n     ')}`);
    await shot(`failed-${total}`);
  }
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
async function newPage(key, options) {
  const context = await browser.newContext(options);
  await context.addInitScript(() => localStorage.setItem('sinc.welcomeFilmSeen', '1')); // the opening film would cover the first screen
  await context.route(/supabase\.co/, (r) => {
    problems.push(`${key}: not using the local stack`);
    return r.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  page.on('pageerror', (e) => problems.push(`${key}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && problems.push(`${key}: ${m.text().slice(0, 300)}`));
  return page;
}
// The app: Asha, on a phone.
const a = await newPage('app', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: process.env.DARK ? 'dark' : 'light', permissions: ['clipboard-read', 'clipboard-write'] });
const shot = (name) => (SHOTS ? a.screenshot({ path: `${SHOTS}/app-${name}.png` }) : undefined);
await a.goto(APP, { timeout: 180_000 });
await a.getByRole('button', { name: 'Log in', exact: true }).click(); // the welcome screen
await a.getByLabel('Email').fill(people.asha.email);
await a.getByLabel('Password', { exact: true }).fill(people.asha.password);
await a.getByRole('button', { name: 'Log in', exact: true }).last().click();
await a.getByRole('tab', { name: /^Messages/ }).click({ timeout: 30_000 });
// The website: Ben, on a computer.
const b = await newPage('web', { viewport: { width: 1280, height: 800 } });
await b.goto(`${WEB}/login`);
await b.locator('#email').fill(people.ben.email);
await b.locator('#password').fill(people.ben.password);
await b.getByRole('button', { name: 'Sign In', exact: true }).click();
await b.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30_000 });
await b.goto(`${WEB}/messages`);

const appBox = a.getByRole('textbox', { name: /^Message / });
const say = async (text) => {
  await appBox.fill(text);
  await a.getByRole('button', { name: 'Send', exact: true }).click();
};
const appMessage = (text) => a.locator('[data-testid^="message-"]', { hasText: text }).first();
const webMessage = (text) => b.locator('.chat-msg', { hasText: text }).last();
const webSay = async (text) => {
  await b.locator('.chat-composer textarea').fill(text);
  await b.locator('.chat-composer textarea').press('Enter');
};
async function hold(locator) {
  // Wait for an earlier sheet to finish fading, as a person would.
  await a.getByRole('button', { name: 'Close', exact: true }).waitFor({ state: 'detached' });
  const r = await locator.boundingBox();
  await a.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  await a.mouse.down();
  await a.waitForTimeout(600);
  await a.mouse.up();
}
const choose = async (text, action) => {
  await hold(appMessage(text));
  await a.getByRole('button', { name: action, exact: true }).click();
};
const line = (name) => a.getByRole('button', { name: new RegExp(`^${name}`) }).first();

await check('empty list offers to start a conversation', async () => {
  await a.getByText('No conversations yet').waitFor();
  await shot('01-empty');
  await a.getByRole('button', { name: 'Start a conversation' }).click();
  await a.getByRole('textbox', { name: 'Search by name or username' }).fill('Ben Osei');
  await a.getByRole('button', { name: /^Ben Osei/ }).click();
  await appBox.waitFor();
});
await check('app to website, with delivered and read receipts', async () => {
  await say('Hello from the app');
  await appMessage('Hello from the app').waitFor();
  assert((await appBox.inputValue()) === '', 'the box was not cleared');
  const row = b.locator('.chat-list .chat-row', { hasText: 'Asha Kumar' });
  await row.waitFor();
  await a.locator('[data-testid^="message-"][aria-label*="Delivered"]').waitFor();
  await row.click();
  await webMessage('Hello from the app').waitFor();
  await a.locator('[data-testid^="message-"][aria-label*="Read"]').waitFor();
});
await check('typing and the reply arrive live', async () => {
  await b.locator('.chat-composer textarea').pressSequentially('Hi Asha', { delay: 40 });
  await a.getByText('Typing…').first().waitFor();
  await b.locator('.chat-composer textarea').press('Enter');
  await appMessage('Hi Asha').waitFor();
  await a.getByText('Typing…').first().waitFor({ state: 'detached' });
  await webMessage('Hi Asha').getByRole('img', { name: 'Read' }).waitFor();
});
await check('rapid messages arrive once each, in order', async () => {
  for (let i = 1; i <= 8; i++) await say(`quick ${i}.`);
  await webMessage('quick 8.').waitFor();
  const seen = (await b.locator('.chat-text').allInnerTexts()).filter((t) => t.startsWith('quick'));
  assert(seen.join() === Array.from({ length: 8 }, (_, i) => `quick ${i + 1}.`).join(), seen.join());
});
await check('long press opens options; reply shows the quote', async () => {
  await hold(appMessage('quick 1.'));
  await a.getByRole('button', { name: 'React with ❤️' }).waitFor();
  await a.waitForTimeout(400);
  await shot('02-options');
  await a.getByRole('button', { name: 'Reply', exact: true }).click();
  await say('Answering you');
  await webMessage('Answering you').locator('.chat-quote', { hasText: 'quick 1.' }).waitFor();
});
await check('swipe right to reply, and scrolling does not trigger it', async () => {
  const r = await appMessage('Hi Asha').boundingBox();
  const cdp = await a.context().newCDPSession(a);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const y = r.y + r.height / 2;
  await touch('touchStart', r.x + 20, y);
  for (let i = 1; i <= 12; i++) await touch('touchMove', r.x + 20, y + i * 6);
  await touch('touchEnd');
  assert(!(await a.getByRole('button', { name: 'Cancel reply' }).count()), 'scrolling started a reply');
  const r2 = await appMessage('Hi Asha').boundingBox();
  const y2 = r2.y + r2.height / 2;
  await touch('touchStart', r2.x + 20, y2);
  for (let i = 1; i <= 12; i++) await touch('touchMove', r2.x + 20 + i * 9, y2);
  await touch('touchEnd');
  await a.getByRole('button', { name: 'Cancel reply' }).click();
});
await check('react from the app and from the website', async () => {
  await hold(appMessage('Hi Asha'));
  await a.getByRole('button', { name: 'React with ❤️' }).click();
  await webMessage('Hi Asha').locator('.chat-reactions button').waitFor();
});
await check('edit and delete', async () => {
  await choose('quick 8.', 'Edit');
  await appBox.fill('quick eight');
  await a.getByRole('button', { name: 'Save changes' }).click();
  await webMessage('quick eight').getByText('Edited').waitFor();
  await choose('quick 7.', 'Delete for everyone');
  await a.getByRole('button', { name: 'Delete', exact: true }).click();
  await webMessage('This message was deleted').waitFor();
});
await check('copy text', async () => {
  await choose('Hi Asha', 'Copy text');
  await a.getByText('Copied').waitFor();
  assert((await a.evaluate(() => navigator.clipboard.readText())) === 'Hi Asha', 'clipboard');
});
await check('photo and document, app to website', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const attach = async (kind, file) => {
    await a.getByRole('button', { name: 'Attach photos, videos or files' }).click();
    const chooser = a.waitForEvent('filechooser');
    await a.getByRole('button', { name: kind, exact: true }).click();
    await (await chooser).setFiles(file);
    await a.getByRole('button', { name: `Remove ${file.name}` }).waitFor();
  };
  await attach('Photos and videos', { name: 'dot.png', mimeType: 'image/png', buffer: png });
  await attach('Files', { name: 'plan.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 test') });
  await shot('03-attachments');
  await say('Two files');
  await webMessage('Two files').locator('img').first().waitFor();
  await webMessage('Two files').getByText('plan.pdf').waitFor();
  await appMessage('Two files').getByRole('button', { name: /plan\.pdf.*Open/ }).waitFor();
});
await check('photo from the website opens full screen', async () => {
  await b.locator('.chat-composer input[type=file]').setInputFiles({ name: 'web.png', mimeType: 'image/png', buffer: await b.screenshot({ clip: { x: 0, y: 0, width: 600, height: 400 } }) });
  await b.locator('.chat-tray li').waitFor();
  await webSay('From the web');
  await appMessage('From the web').getByLabel('Photo, web.png').click();
  await a.getByRole('button', { name: 'Save or share' }).waitFor();
  await shot('04-viewer');
  await a.getByRole('button', { name: 'Close', exact: true }).last().click();
});
await check('a file type that is not allowed is refused', async () => {
  await a.getByRole('button', { name: 'Attach photos, videos or files' }).click();
  const chooser = a.waitForEvent('filechooser');
  await a.getByRole('button', { name: 'Files', exact: true }).click();
  await (await chooser).setFiles({ name: 'run.exe', mimeType: 'application/x-msdownload', buffer: Buffer.from('MZ') });
  await a.getByText('run.exe is not a supported file type.').waitFor();
});
await check('sending while offline fails visibly and goes out by itself later', async () => {
  // The browser's connection object does not announce Playwright's offline mode by itself.
  const network = async (off) => {
    await a.context().setOffline(off);
    await a.evaluate(() => navigator.connection?.dispatchEvent(new Event('change')));
  };
  await network(true);
  await say('Written offline');
  await a.getByText(/Not sent\./).waitFor({ timeout: 30_000 });
  await shot('05-offline');
  await network(false);
  await webMessage('Written offline').waitFor({ timeout: 40_000 });
  await a.getByText(/Not sent\./).waitFor({ state: 'detached' });
});
await check('older messages load on scrolling back, and search jumps to one', async () => {
  for (let i = 0; i < 60; i++) await webSay(`history ${i}.`);
  await appMessage('history 59.').waitFor({ timeout: 40_000 });
  await shot('06-chat');
  await a.getByRole('button', { name: 'Search in conversation' }).click();
  await a.getByRole('textbox', { name: 'Search in conversation' }).fill('Hello from the app');
  await a.getByText('1 of 1').waitFor();
  await appMessage('Hello from the app').waitFor();
  const r = await appMessage('Hello from the app').boundingBox();
  assert(r.y > 60 && r.y < 780, `found message is off screen (${Math.round(r.y)})`);
  await a.getByRole('button', { name: 'Close search' }).click();
  await a.getByRole('button', { name: /latest message|new messages/ }).click();
  await a.waitForTimeout(700);
  assert((await appMessage('history 59.').boundingBox()).y < 800, 'did not return to the latest message');
});
await check('details: mute, shared files, pin', async () => {
  await a.getByRole('button', { name: 'Conversation details' }).click();
  await a.getByRole('button', { name: 'Mute notifications' }).click();
  await a.getByRole('button', { name: 'For 8 hours' }).click();
  await a.getByRole('button', { name: 'Unmute notifications' }).waitFor();
  await a.getByRole('button', { name: 'Pin to top' }).click();
  await a.getByRole('button', { name: 'Unpin' }).waitFor();
  await a.getByRole('tab', { name: 'Files' }).click();
  await a.getByRole('button', { name: /plan\.pdf/ }).last().waitFor();
  await shot('07-details');
  await a.goBack();
  await a.goBack();
});
await check('list shows unread, pinned and muted, and the tab shows a badge', async () => {
  await line('Ben Osei').waitFor();
  await line('Ben Osei').and(a.locator('[aria-label*="pinned"]')).waitFor();
  await hold(line('Ben Osei'));
  await a.getByRole('button', { name: 'Unmute', exact: true }).click();
  await webSay('Are you there?');
  await a.locator('[aria-label*="1 unread"]').first().waitFor();
  await a.getByRole('tab', { name: 'Messages, 1 new' }).waitFor();
  await shot('08-list');
});
await check('list search finds chats, messages and people', async () => {
  await a.getByRole('textbox', { name: 'Search people and messages' }).fill('quick eight');
  await a.getByRole('button', { name: /^Message in Ben Osei/ }).waitFor();
  await a.getByRole('textbox', { name: 'Search people and messages' }).fill('Cleo Martin');
  await a.getByRole('button', { name: /^Message Cleo Martin/ }).waitFor();
  await shot('09-search');
  await a.getByRole('button', { name: 'Clear search' }).first().click();
});
await check('create a group, write in it, rename it', async () => {
  await a.getByRole('button', { name: 'New message' }).click();
  await a.getByRole('button', { name: /^New group/ }).click();
  await a.getByRole('textbox', { name: 'Group name' }).fill('App crew');
  for (const name of ['Ben Osei', 'Cleo Martin']) {
    await a.getByRole('textbox', { name: 'Search by name or username' }).fill(name);
    await a.getByRole('button', { name: new RegExp(`^${name},`) }).click();
  }
  await shot('10-new-group');
  await a.getByRole('button', { name: 'Create group' }).click();
  await appBox.waitFor();
  await say('Welcome all');
  await b.locator('.chat-list .chat-row', { hasText: 'App crew' }).click();
  await webMessage('Welcome all').waitFor();
  await webSay('Thanks!');
  await appMessage('Thanks!').waitFor();
  await a.getByRole('button', { name: 'Conversation details' }).click();
  await a.getByRole('button', { name: 'Rename group' }).click();
  await a.getByRole('textbox', { name: 'Group name' }).fill('Launch crew');
  await a.getByRole('button', { name: 'Save', exact: true }).click();
  await b.locator('.chat-list .chat-row', { hasText: 'Launch crew' }).waitFor();
  await shot('11-group-details');
  await a.goBack();
  await shot('12-group-chat');
  await a.goBack();
});
await check('archive, and delete a chat', async () => {
  await hold(line('Launch crew'));
  await a.getByRole('button', { name: 'Archive', exact: true }).click();
  await a.getByRole('button', { name: 'Archived', exact: true }).click();
  await line('Launch crew').waitFor();
  await hold(line('Launch crew'));
  await a.getByRole('button', { name: 'Delete chat', exact: true }).click();
  await a.getByRole('button', { name: 'Delete chat', exact: true }).last().click();
  await line('Launch crew').waitFor({ state: 'detached' });
});
await check('nothing is wider than the screen from 320 to 1024 pixels', async () => {
  await a.getByRole('button', { name: 'All', exact: true }).last().click();
  await line('Ben Osei').click();
  await appBox.waitFor();
  for (const [width, height] of [[320, 568], [375, 667], [430, 932], [768, 1024], [1024, 768]]) {
    await a.setViewportSize({ width, height });
    await a.waitForTimeout(300);
    const over = await a.evaluate(() => [...document.querySelectorAll('[role=button],[role=textbox],textarea,[data-testid^="message-"]')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < -1); }).map((e) => e.getAttribute('aria-label')));
    assert(!over.length, `${width}: ${over.join(', ')}`);
    if (width === 320 || width === 768) await shot(`13-${width}`);
  }
});

const unique = [...new Set(problems)];
if (unique.length) console.log(`\nConsole and network problems:\n${unique.join('\n')}`);
console.log(`\n${total - failed} of ${total} passed`);
await browser.close();
process.exit(failed ? 1 : 0);
