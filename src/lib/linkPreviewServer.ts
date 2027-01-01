/**
 * Reads what a public web page says about itself, for links in chats. Members choose the address, so this only
 * ever talks to public addresses: the check is made on the address the connection really uses, at every redirect.
 */
import { lookup } from 'node:dns';
import * as http from 'node:http';
import * as https from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import sharp from 'sharp';

export interface LinkPreviewData {
  title: string;
  description: string;
  site: string;
  /** A small copy of the page's picture, as a data address. */
  image: string | null;
}

const TIMEOUT_MS = 6000;
const MAX_REDIRECTS = 4;
const MAX_PAGE = 768 * 1024;
const MAX_IMAGE = 6 * 1024 * 1024;

const notPublic = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
] as const) notPublic.addSubnet(net, bits, 'ipv4');
// Parts of the public range that are tunnels, examples or reserved.
for (const [net, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) notPublic.addSubnet(net, bits, 'ipv6');
const publicV6 = new BlockList();
publicV6.addSubnet('2000::', 3, 'ipv6');

export function isPublicAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return !notPublic.check(ip, 'ipv4');
  return family === 6 && publicV6.check(ip, 'ipv6') && !notPublic.check(ip, 'ipv6');
}

/** The address when it may be read, otherwise null. */
export function publicUrl(value: string, base?: string): URL | null {
  if (!URL.canParse(value, base)) return null;
  const url = new URL(value, base);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port) return null;
  if (isIP(host) ? !isPublicAddress(host) : !host.includes('.') || /\.(local|localhost|internal|home\.arpa)\.?$/i.test(host)) return null;
  return url;
}

/** Gives the connection only the public addresses of a name. Some networks add a translated one of their own (64:ff9b::). */
export const publicLookup: LookupFunction = (host, options, done) =>
  lookup(host, { ...options, all: true }, (err, all) => {
    if (err) return done(err, '', 4);
    const found = all.filter((a) => isPublicAddress(a.address));
    if (!found.length) return done(new Error('Not a public address'), '', 4);
    if (options.all) done(null, found);
    else done(null, found[0].address, found[0].family);
  });

interface Found {
  url: URL;
  type: string;
  body: Buffer;
}

/** A longer page is cut off, which is fine: its description is at the top. A longer picture is left out. */
function get(url: URL, accept: RegExp, max: number, cut: boolean, signal: AbortSignal): Promise<Found | URL | null> {
  return new Promise((resolve, reject) => {
    const request = (url.protocol === 'https:' ? https : http).get(url, {
      agent: false,
      lookup: publicLookup,
      signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; LinkPreview/1.0)', Accept: cut ? 'text/html,application/xhtml+xml' : 'image/*', 'Accept-Encoding': 'identity', 'Accept-Language': 'en' },
    }, (res) => {
      const end = (value: Found | URL | null) => {
        resolve(value);
        res.destroy();
      };
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location) return end(publicUrl(res.headers.location, url.href));
      const type = res.headers['content-type'] ?? '';
      if (status !== 200 || !accept.test(type) || !/^(identity)?$/.test(res.headers['content-encoding'] ?? '')) return end(null);
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > max && !cut) return end(null);
        chunks.push(chunk);
        if (size >= max) end({ url, type, body: Buffer.concat(chunks) });
      });
      res.on('end', () => end({ url, type, body: Buffer.concat(chunks) }));
      res.on('error', reject);
    });
    request.on('error', reject);
  });
}

async function read(start: URL, accept: RegExp, max: number, cut: boolean, signal: AbortSignal): Promise<Found | null> {
  let url = start;
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    const found = await get(url, accept, max, cut, signal);
    if (!(found instanceof URL)) return found;
    url = found;
  }
  return null;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', middot: '·' };
const character = (code: number) => (code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '');
const plain = (html: string, max: number) => {
  const text = html
    .replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]+));/gi, (all, dec, hex, name) => (dec ? character(Number(dec)) : hex ? character(parseInt(hex, 16)) : ENTITIES[name.toLowerCase()] ?? all))
    .replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069\s]+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
};

/** The title, description and picture address in the head of a page. Null when it has no title. */
export function readMeta(html: string, pageUrl: string): (Omit<LinkPreviewData, 'image'> & { imageUrl: string | null }) | null {
  const meta = new Map<string, string>();
  for (const [tag] of html.matchAll(/<meta\b[^>]{1,4000}>/gi)) {
    const attrs: Record<string, string> = {};
    for (const a of tag.matchAll(/([a-z:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) attrs[a[1].toLowerCase()] = a[2] ?? a[3] ?? a[4];
    const key = (attrs.property ?? attrs.name ?? '').toLowerCase();
    if (key && attrs.content?.trim() && !meta.has(key)) meta.set(key, attrs.content);
  }
  const first = (...keys: string[]) => keys.map((k) => meta.get(k)).find((v) => v) ?? '';
  const title = plain(first('og:title', 'twitter:title') || (html.match(/<title[^>]*>([^<]{1,2000})/i)?.[1] ?? ''), 160);
  if (!title) return null;
  const image = publicUrl(plain(first('og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src'), 2048), pageUrl);
  return {
    title,
    description: plain(first('og:description', 'twitter:description', 'description'), 240),
    // The real address, not the name a page gives itself: that could pretend to be another site.
    site: new URL(pageUrl).hostname.replace(/^www\./, ''),
    imageUrl: image?.href ?? null,
  };
}

const decode = ({ body, type }: Found) => {
  const charset = type.match(/charset=["']?([\w-]+)/i)?.[1] ?? body.subarray(0, 2048).toString('latin1').match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1];
  try {
    return new TextDecoder(charset).decode(body);
  } catch {
    return body.toString('utf8'); // a charset that does not exist
  }
};

/** Made small again here, so a chat never loads a large file and nothing but a plain picture gets through. */
async function smallCopy(imageUrl: string, signal: AbortSignal): Promise<string | null> {
  const found = await read(new URL(imageUrl), /^image\/(jpeg|png|webp|gif|avif)\b/i, MAX_IMAGE, false, signal);
  if (!found) return null;
  const image = sharp(found.body, { limitInputPixels: 30_000_000 });
  const { width, height } = await image.metadata();
  if (width < 160 || height < 80) return null; // an icon, which would be stretched
  const small = await image.rotate().resize({ width: 640, height: 640, fit: 'inside', withoutEnlargement: true }).webp({ quality: 74 }).toBuffer();
  return `data:image/webp;base64,${small.toString('base64')}`;
}

export async function getLinkPreview(address: string): Promise<LinkPreviewData | null> {
  const url = publicUrl(address);
  if (!url) return null;
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const page = await read(url, /^(text\/html|application\/xhtml\+xml)\b/i, MAX_PAGE, true, signal).catch(() => null); // unreachable, refused or too slow: no preview
  const meta = page && readMeta(decode(page), page.url.href);
  if (!meta) return null;
  const { imageUrl, ...rest } = meta;
  return { ...rest, image: imageUrl ? await smallCopy(imageUrl, signal).catch(() => null) : null }; // the words are enough without the picture
}
