import { after } from 'next/server';
import { z } from 'zod';
import { perMinute } from '@/lib/rateLimit';
import { SEARCH_TYPES, syncQuietly } from '@/lib/searchIndex';
import { searchFor, unpack } from '@/lib/searchServer';
import { verifyServerAuth } from '@/lib/serverAuth';

export const maxDuration = 60;

const Body = z.object({
  type: z.enum(SEARCH_TYPES),
  q: z.string().max(100).default(''),
  topic: z.string().regex(/^[\w -]{1,60}$/).optional(),
  limit: z.int().min(1).max(20).default(20),
  cursor: z.string().max(500).refine((c) => unpack(c) !== null).optional(),
});
const allowed = perMinute(150);

const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** People, posts and updates for a signed-in member: only what they may see. The words are in the body, so no log of addresses has them. */
export async function POST(req: Request) {
  const auth = await verifyServerAuth(req);
  if (!auth.authenticated) return answer({ error: 'Sign in first' }, auth.status);
  if (!allowed(auth.userId)) return answer({ error: 'Too many searches at once. Try again in a minute.' }, 429);
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return answer({ error: 'That search is not valid' }, 400);
  after(syncQuietly);
  try {
    return answer(await searchFor(auth.userId, auth.token, body.data));
  } catch (err) {
    console.error('[Search] A search failed:', err instanceof Error ? err.message : err);
    return answer({ error: 'Search did not answer. Try again.' }, 503);
  }
}
