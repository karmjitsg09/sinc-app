/**
 * The search index (Elasticsearch). Server only: it holds the address and the key. See docs/SEARCH.md.
 *
 * The index only says which posts, updates and people fit the words. Who may see them is decided afterwards by the
 * database, for the member who asked (src/lib/searchServer.ts).
 */
import { categoryLabel, codeLanguage, getCategoryMatchValues, searchCodeLanguages } from '@sinc/shared';
import { getServerSupabaseAdminClient } from './serverAuth';

export const SEARCH_TYPES = ['profile', 'post', 'update'] as const;
export type SearchType = (typeof SEARCH_TYPES)[number];

/** Raise the number when INDEX changes: a new index is made and filled, and the old one can be deleted by hand. */
const VERSION = 1;
const BATCH = 200;
const SYNC_MS = 20_000;
const REST_MS = 30_000;

const typed = { type: 'search_as_you_type', analyzer: 'words' };
const partly = { ...typed, fields: { part: { type: 'text', analyzer: 'parts' } } };
const words = { type: 'text', analyzer: 'words' };
const INDEX = {
  settings: {
    analysis: {
      tokenizer: { three: { type: 'ngram', min_gram: 3, max_gram: 3, token_chars: ['letter', 'digit'] } },
      analyzer: {
        words: { type: 'custom', tokenizer: 'standard', filter: ['lowercase', 'asciifolding'] },
        // Every three letters in a row, to find a part in the middle of a word.
        parts: { type: 'custom', tokenizer: 'three', filter: ['lowercase', 'asciifolding'] },
      },
    },
  },
  mappings: {
    dynamic: 'strict',
    _meta: { ready: false },
    properties: {
      type: { type: 'keyword' },
      id: { type: 'keyword' },
      created_at: { type: 'date' },
      expires_at: { type: 'date' },
      topic: { type: 'keyword' },
      code_language: { type: 'keyword' },
      name: partly,
      username: partly,
      author_name: partly,
      author_username: partly,
      text: partly,
      role: partly,
      skills: typed,
      topic_name: typed,
      code_language_name: typed,
      code: words,
      link: words,
    },
  },
};
const FIELDS = ['name^5', 'username^5', 'text^3', 'role^2', 'skills^2', 'code_language_name^2', 'topic_name^1.5', 'author_name^2', 'author_username^2'];
const PART_FIELDS = ['name.part^3', 'username.part^3', 'text.part', 'role.part', 'author_name.part', 'author_username.part'];

function settings(): { url: string; key: string; index: string } | null {
  const url = process.env.ELASTICSEARCH_URL?.trim().replace(/\/+$/, '');
  const key = process.env.ELASTICSEARCH_API_KEY?.trim();
  if (!url || !key) return null;
  const { protocol, hostname } = new URL(url);
  if (protocol !== 'https:' && hostname !== '127.0.0.1' && hostname !== 'localhost') throw new Error('ELASTICSEARCH_URL must start with https://');
  return { url, key, index: `${process.env.ELASTICSEARCH_INDEX?.trim() || 'sinc-search'}-v${VERSION}` };
}

class IndexError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** One request. Its errors name what went wrong, never the key or what a member typed. */
async function ask(method: string, path: string, body: unknown, timeoutMs: number): Promise<any> {
  const { url, key } = settings()!;
  const lines = Array.isArray(body);
  const res = await fetch(`${url}/${path}`, {
    method,
    headers: { Authorization: `ApiKey ${key}`, ...(body !== undefined && { 'Content-Type': lines ? 'application/x-ndjson' : 'application/json' }) },
    body: body === undefined ? undefined : lines ? `${body.map((line) => JSON.stringify(line)).join('\n')}\n` : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
    cache: 'no-store',
  });
  const answer = await res.json().catch(() => null);
  if (!res.ok) throw new IndexError(res.status, `${method} ${path.split('?')[0]} answered ${res.status} ${answer?.error?.type ?? ''}`.trim());
  return answer;
}

const why = (err: unknown) => (err instanceof Error ? `${err.name}: ${err.message}` : String(err)).slice(0, 300);

/** Null when there is no index yet. */
async function readState(): Promise<{ ready: boolean } | null> {
  const { index } = settings()!;
  try {
    const answer = await ask('GET', `${index}/_mapping`, undefined, 3000);
    return { ready: answer[index]?.mappings?._meta?.ready === true };
  } catch (err) {
    if (err instanceof IndexError && err.status === 404) return null;
    throw err;
  }
}

// What this server instance knows of the index.
let ready = false;
let askAgainAt = 0;
let restUntil = 0;

/** Whether searches can use the index: it is set up, filled, and did not fail a moment ago. */
export async function isIndexReady(): Promise<boolean> {
  try {
    if (!settings()) return false;
    if (Date.now() < Math.max(askAgainAt, restUntil)) return false;
    if (!ready) {
      ready = (await readState())?.ready ?? false;
      if (!ready) askAgainAt = Date.now() + 5_000;
    }
    return ready;
  } catch (err) {
    rest(err);
    return false;
  }
}

/** After a failure the index is not asked for a while: members get the database's results at once, and changes wait in the queue. */
export function rest(err: unknown): void {
  console.error(`[Search] The index is left alone for ${REST_MS / 1000} seconds. ${why(err)}`);
  ready = false;
  restUntil = Date.now() + REST_MS;
}

/** Each word must be somewhere: whole, as a beginning, with a typing mistake, or inside another word. The better the fit, the higher. */
function forWord(word: string) {
  const letters = word.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
  const language = searchCodeLanguages(word)[0];
  const exact = language && [language.name.toLowerCase(), language.id, ...language.aliases].includes(word.toLowerCase());
  return {
    bool: {
      should: [
        { multi_match: { query: word, fields: [...FIELDS, 'code', 'link'], operator: 'and', boost: 3 } },
        { multi_match: { query: word, fields: FIELDS, type: 'bool_prefix', operator: 'and' } },
        { multi_match: { query: word, fields: FIELDS, operator: 'and', fuzziness: 'AUTO', prefix_length: 1, boost: 0.4 } },
        ...(letters >= 3 ? [{ multi_match: { query: word, fields: PART_FIELDS, operator: 'and', boost: 0.3 } }] : []),
        ...(exact ? [{ term: { code_language: { value: language.id, boost: 6 } } }] : []),
      ],
    },
  };
}

export interface IndexHit {
  id: string;
  /** Where to go on after this one. */
  sort: unknown[];
}

/** Ids that fit, best first. Throws when the index cannot answer. */
export async function searchIndex(type: SearchType, text: string, topic: string | undefined, size: number, after?: unknown[]): Promise<IndexHit[]> {
  const list = text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).slice(0, 8);
  if (!list.length) return [];
  const answer = await ask('POST', `${settings()!.index}/_search`, {
    size,
    _source: ['id'],
    track_total_hits: false,
    timeout: '2s',
    search_after: after,
    sort: [{ _score: 'desc' }, { created_at: 'desc' }, { id: 'asc' }],
    query: {
      function_score: {
        query: {
          bool: {
            filter: [
              { term: { type } },
              ...(topic ? [{ terms: { topic: getCategoryMatchValues(topic) } }] : []),
              ...(type === 'update' ? [{ range: { expires_at: { gt: 'now' } } }] : []),
            ],
            must: list.map(forWord),
            should: list.length > 1 ? [{ multi_match: { query: list.join(' '), fields: FIELDS, type: 'phrase', boost: 2 } }] : [],
          },
        },
        // Of two that fit equally well the newer one wins; a better fit still beats a newer post.
        functions: [{ weight: 0.7 }, ...(type === 'profile' ? [] : [{ weight: 0.3, gauss: { created_at: { origin: 'now', scale: '30d' } } }])],
        score_mode: 'sum',
        boost_mode: 'multiply',
      },
    },
  }, 3000);
  return answer.hits.hits.map((hit: { _source: { id: string }; sort: unknown[] }) => ({ id: hit._source.id, sort: hit.sort }));
}

interface Change {
  item_type: SearchType;
  item_id: string;
  changed_at: string;
  document: Record<string, any> | null;
}

/** Changes carry their time as the version, so an older text never replaces a newer one, in whatever order they arrive. */
const versionOf = (time: string) => Math.floor(Date.parse(time) / 1000) * 1_000_000 + Number((time.match(/\.(\d+)/)?.[1] ?? '').padEnd(6, '0').slice(0, 6));

function toLines(change: Change): unknown[] {
  const target = { _id: `${change.item_type}:${change.item_id}`, version: versionOf(change.changed_at), version_type: 'external_gte' };
  const doc = change.document;
  if (!doc) return [{ delete: target }];
  return [{ index: target }, {
    ...doc,
    type: change.item_type,
    id: change.item_id,
    ...(doc.topic && { topic_name: categoryLabel(doc.topic) ?? doc.topic }),
    ...(doc.code_language && { code_language_name: codeLanguage(doc.code_language)?.name ?? doc.code_language }),
  }];
}

export interface SyncResult {
  sent: number;
  failed: number;
  /** False when there was no time for everything; the next run goes on. */
  finished: boolean;
}

let lastTidy = 0;

async function run(): Promise<SyncResult> {
  const db = getServerSupabaseAdminClient();
  if (!db) throw new Error('SUPABASE_URL and SUPABASE_SECRET_KEY are needed to fill the search index');
  const call = async (fn: string, args?: object) => {
    const { data, error } = await db.rpc(fn, args);
    if (error) throw new Error(`${fn}: ${error.message}`);
    return data;
  };
  const { index } = settings()!;
  const until = Date.now() + SYNC_MS;

  const state = await readState();
  if (!state) {
    // First into the queue, then the index: if this stops halfway, the next run finds no index and starts again.
    await call('search_queue_everything');
    await ask('PUT', index, INDEX, 15_000).catch((err) => {
      if (!/resource_already_exists/.test(why(err))) throw err;
    });
  }

  const result: SyncResult = { sent: 0, failed: 0, finished: false };
  while (!result.finished && Date.now() < until) {
    const changes: Change[] = await call('search_queue_take', { p_limit: BATCH });
    if (changes.length) {
      let errors: (string | null)[];
      try {
        const answer = await ask('POST', `${index}/_bulk`, changes.flatMap(toLines), 15_000);
        // 404: it was to be deleted and was not there. 409: the index has a newer one.
        errors = answer.items.map((item: any) => {
          const { status, error } = item.index ?? item.delete;
          return status < 300 || status === 404 || status === 409 ? null : `${status} ${error?.type}: ${error?.reason}`;
        });
      } catch (err) {
        await call('search_queue_finish', { p_items: changes.map((c) => ({ item_type: c.item_type, item_id: c.item_id, changed_at: c.changed_at, error: why(err) })) });
        throw err;
      }
      await call('search_queue_finish', { p_items: changes.map((c, i) => ({ item_type: c.item_type, item_id: c.item_id, changed_at: c.changed_at, error: errors[i] })) });
      result.sent += changes.length;
      result.failed += errors.filter(Boolean).length;
    }
    result.finished = changes.length < BATCH;
  }
  if (result.failed) console.error(`[Search] ${result.failed} of ${result.sent} changes were not taken by the index; they are tried again later`);
  if (result.finished && !state?.ready) {
    await ask('POST', `${index}/_refresh`, undefined, 10_000);
    await ask('PUT', `${index}/_mapping`, { _meta: { ready: true } }, 10_000);
    askAgainAt = 0;
  }
  // Updates end after a day. Searches leave them out at once; their text goes within the hour.
  if (Date.now() - lastTidy > 60 * 60_000) {
    lastTidy = Date.now();
    await ask('POST', `${index}/_delete_by_query?conflicts=proceed`, { query: { range: { expires_at: { lt: 'now' } } } }, 15_000);
  }
  return result;
}

let running: Promise<SyncResult> | null = null;
let again = false;

/** Tells the index what changed. Null when there is no index to tell. One run at a time; a call during a run adds one more. */
export async function syncSearchIndex(): Promise<SyncResult | null> {
  if (!settings()) return null;
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    let result = await run();
    while (again) {
      again = false;
      result = await run();
    }
    return result;
  })();
  try {
    return await running;
  } finally {
    running = null;
    again = false;
  }
}

/** For work after an answer was sent: nobody is waiting, so a failure is only logged. The queue keeps what was not done. */
export async function syncQuietly(): Promise<void> {
  if (Date.now() >= restUntil) await syncSearchIndex().catch(rest);
}
