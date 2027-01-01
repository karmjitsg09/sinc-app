/** Search for a signed-in member. Server only. */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { FEED_CATEGORIES, getCategoryMatchValues, searchTerm } from '@sinc/shared';
import { isIndexReady, rest, searchIndex, type IndexHit, type SearchType } from './searchIndex';

export interface SearchRequest {
  type: SearchType;
  /** Empty: the newest. */
  q: string;
  topic?: string;
  limit: number;
  cursor?: string;
}

export interface SearchPage {
  items: any[];
  /** To ask for the next page, or null at the end. */
  next: string | null;
  engine: 'elasticsearch' | 'database';
}

/** How often the index is asked for more when the member may not see what it found. */
const ROUNDS = 4;

const TABLES = {
  profile: { table: 'profiles', columns: 'id, name, username, role, avatar_url, skills, created_at' },
  post: { table: 'posts', columns: '*, profiles:user_id(id, name, username, role, avatar_url)' },
  update: { table: 'updates', columns: 'id, user_id, category_id, content, media_url, more_media, media_type, created_at, expires_at, profile:user_id(id, name, username, avatar_url)' },
} as const;

type Cursor = { after: unknown[] } | { offset: number };
const pack = (cursor: Cursor) => Buffer.from(JSON.stringify(cursor)).toString('base64url');

/** Null for anything we did not write ourselves. */
export function unpack(cursor: string): Cursor | null {
  try {
    const value = JSON.parse(Buffer.from(cursor, 'base64url').toString());
    if (Array.isArray(value.after) && value.after.length === 3 && value.after.every((v: unknown) => typeof v === 'number' || typeof v === 'string')) return { after: value.after };
    if (Number.isInteger(value.offset) && value.offset >= 0 && value.offset <= 10_000) return { offset: value.offset };
  } catch {
    // Not one of ours.
  }
  return null;
}

/** Acts as the member: the database leaves out what is private, blocked, ended or deleted. */
function as(token: string): SupabaseClient {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error('SUPABASE_URL or the publishable key is not set');
  return createClient(url, key, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
}

async function fromIndex(db: SupabaseClient, userId: string, { type, q, topic, limit }: SearchRequest, after?: unknown[]): Promise<SearchPage> {
  const { table, columns } = TABLES[type];
  const items: any[] = [];
  const size = limit * 2;
  for (let round = 0; round < ROUNDS; round++) {
    const hits: IndexHit[] = await searchIndex(type, q, topic, size, after);
    if (!hits.length) return { items, next: null, engine: 'elasticsearch' };
    let query = db.from(table).select(columns).in('id', hits.map((h) => h.id));
    if (type === 'profile') query = query.neq('id', userId);
    const { data, error } = await query;
    if (error) throw new DatabaseError(error.message);
    const visible = new Map((data as any[]).map((row) => [row.id, row]));
    for (const [i, hit] of hits.entries()) {
      after = hit.sort;
      const row = visible.get(hit.id);
      if (row) items.push(row);
      if (items.length === limit) return { items, next: i === hits.length - 1 && hits.length < size ? null : pack({ after }), engine: 'elasticsearch' };
    }
    if (hits.length < size) return { items, next: null, engine: 'elasticsearch' };
  }
  return { items, next: after ? pack({ after }) : null, engine: 'elasticsearch' };
}

class DatabaseError extends Error {}

/** The newest, or what has these letters in it. Used without words, and whenever the index cannot answer. */
async function fromDatabase(db: SupabaseClient, userId: string, { type, q, topic, limit }: SearchRequest, offset = 0): Promise<SearchPage> {
  const { table, columns } = TABLES[type];
  const term = searchTerm(q);
  if (q && !term) return { items: [], next: null, engine: 'database' };
  const like = `ilike.%${term}%`;
  let query = db.from(table).select(columns);
  if (type === 'profile') {
    query = query.neq('id', userId);
    if (term) query = query.or(`name.${like},username.${like},role.${like}`);
  } else {
    const topicColumn = type === 'post' ? 'domain' : 'category_id';
    if (topic) query = query.in(topicColumn, getCategoryMatchValues(topic));
    if (term) {
      const { data: authors, error } = await db.from('profiles').select('id').or(`name.${like},username.${like}`).limit(50);
      if (error) throw new DatabaseError(error.message);
      const topics = FEED_CATEGORIES.filter((c) => c.id !== 'all' && c.name.toLowerCase().includes(q.toLowerCase())).flatMap((c) => getCategoryMatchValues(c.id));
      query = query.or([
        `content.${like}`,
        ...(type === 'post' ? [`code_snippet.${like}`] : []),
        ...(authors.length ? [`user_id.in.(${authors.map((a) => a.id).join(',')})`] : []),
        ...(topics.length ? [`${topicColumn}.in.(${topics.map((t) => `"${t}"`).join(',')})`] : []),
      ].join(','));
    }
  }
  const { data, error } = await query
    .order(type === 'profile' && term ? 'name' : 'created_at', { ascending: type === 'profile' && !!term })
    .order('id')
    .range(offset, offset + limit);
  if (error) throw new DatabaseError(error.message);
  return { items: data.slice(0, limit), next: data.length > limit ? pack({ offset: offset + limit }) : null, engine: 'database' };
}

export async function searchFor(userId: string, token: string, request: SearchRequest): Promise<SearchPage> {
  const db = as(token);
  const q = request.q.trim().replace(/^@/, '');
  const asked = { ...request, q };
  const cursor = request.cursor ? unpack(request.cursor) : null;
  // A list goes on with the one that began it.
  if (cursor && 'after' in cursor) return fromIndex(db, userId, asked, cursor.after);
  if (q && !cursor && (await isIndexReady())) {
    try {
      return await fromIndex(db, userId, asked);
    } catch (err) {
      if (err instanceof DatabaseError) throw err;
      rest(err);
    }
  }
  return fromDatabase(db, userId, asked, cursor?.offset);
}
