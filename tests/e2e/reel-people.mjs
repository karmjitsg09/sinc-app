// What the browser tests about post videos share, on the LOCAL stack only.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ok, openAs, service, signedIn, sql, WEB } from './admin-people.mjs';

export const clip = (name) => readFileSync(new URL(`./fixtures/${name}.webm`, import.meta.url));

/** Stores a post as its author's app does, with a file when one is given. */
export async function makePost(author, content, { video, minutesAgo = 0, ...columns } = {}) {
  const id = randomUUID();
  let video_url = null;
  if (video) {
    video_url = `posts/${author.id}/${id}/${randomUUID()}_${video === 'reel' ? '360x640' : '640x360'}.webm`;
    ok(await service.storage.from('post-media').upload(video_url, clip(video), { contentType: 'video/webm' }));
  }
  ok(await service.from('posts').insert({ id, user_id: author.id, content, domain: 'tech', post_type: video ? 'video' : 'text', video_url, created_at: new Date(Date.now() - minutesAgo * 60_000).toISOString(), ...columns }));
  return id;
}

export const cleanUp = (people) => {
  const ids = people.map((p) => `'${p.id}'`).join();
  sql(`update public.profiles set community_terms_accepted_at = now(), is_private = false where id in (${ids}); delete from public.posts where user_id in (${ids}); delete from public.notifications where recipient_id in (${ids}); delete from public.follow_requests where follower_user_id in (${ids}) or following_user_id in (${ids});`);
};

export async function until(read, expected, what = '') {
  for (let i = 0; ; i++) {
    const now = await read();
    if (JSON.stringify(now) === JSON.stringify(expected)) return;
    assert.ok(i < 50, `${what} is still ${JSON.stringify(now)}, not ${JSON.stringify(expected)}`);
    await new Promise((r) => setTimeout(r, 200));
  }
}

/** Opens a page as a member and collects what goes wrong on it. */
export const opener = (browser, errors) => async (person, options, path = '/') => {
  const context = await openAs(browser, await signedIn(person), options);
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text().slice(0, 300)));
  await page.goto(WEB + path);
  return page;
};
