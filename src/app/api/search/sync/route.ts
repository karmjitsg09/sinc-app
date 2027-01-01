import { createHash, timingSafeEqual } from 'node:crypto';
import { after } from 'next/server';
import { perMinute } from '@/lib/rateLimit';
import { syncQuietly, syncSearchIndex } from '@/lib/searchIndex';
import { getServerSupabaseAdminClient, verifyServerAuth } from '@/lib/serverAuth';

export const maxDuration = 60;

const allowed = perMinute(30);
const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const digest = (text: string) => createHash('sha256').update(text).digest();

/** A member's page says that something changed. What changed is in the queue, so nothing is taken from the request. */
export async function POST(req: Request) {
  const auth = await verifyServerAuth(req);
  if (!auth.authenticated) return answer({ error: 'Sign in first' }, auth.status);
  if (allowed(auth.userId)) after(syncQuietly);
  return answer({ ok: true }, 202);
}

/** For a timer, and to see how things are. Needs CRON_SECRET, which Vercel's own timers send like this. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || !timingSafeEqual(digest(req.headers.get('authorization') ?? ''), digest(`Bearer ${secret}`))) return answer({ error: 'Not found' }, 404);
  try {
    const result = await syncSearchIndex();
    if (!result) return answer({ configured: false });
    const { data, error } = await getServerSupabaseAdminClient().rpc('search_queue_state').single();
    if (error) throw new Error(error.message);
    return answer({ configured: true, ...result, queue: data });
  } catch (err) {
    console.error('[Search] The index could not be brought up to date:', err instanceof Error ? err.message : err);
    return answer({ configured: true, error: 'The index could not be brought up to date. The server log says why.' }, 503);
  }
}
