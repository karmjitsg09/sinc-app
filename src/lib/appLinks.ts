import type { FormattedPost } from './postService';

/**
 * What an @name, a #tag or the full-screen button of a video opens. The app says how; posts appear in too many places to
 * pass that along.
 */
export type AppLink = { member: string } | { tag: string } | { reel: FormattedPost };

let open: (link: AppLink) => void = () => {};
export const onAppLink = (handler: (link: AppLink) => void): void => void (open = handler);
export const openAppLink = (link: AppLink): void => open(link);

export type TextPart = string | { url: string } | { member: string } | { tag: string };

// An @ or # counts only at the start of a word, so mail addresses and parts of links stay as they are. The names follow the
// same rule as app_private.mentioned() in the database, which tells the members who are named.
const TOKEN = /(https?:\/\/[^\s<>"]*[^\s<>".,:;!?)\]}'])|(^|[^\p{L}\p{N}_@./#&])(?:@([a-z0-9_.]{1,39}[a-z0-9_])|#([\p{L}\p{M}\p{N}_]{1,60}))/giu;

/** A text in pieces: plain words, web addresses, @names and #tags. */
export function textParts(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let at = 0;
  for (const m of text.matchAll(TOKEN)) {
    const [all, url, before = '', member, tag] = m;
    if (tag && !/\p{L}/u.test(tag)) continue; // "#1" is a number
    const start = m.index + before.length;
    if (start > at) parts.push(text.slice(at, start));
    parts.push(url ? { url } : member ? { member } : { tag });
    at = m.index + all.length;
  }
  if (at < text.length) parts.push(text.slice(at));
  return parts;
}
