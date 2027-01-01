import { z } from 'zod';
import { getLinkPreview } from '@/lib/linkPreviewServer';
import { verifyServerAuth } from '@/lib/serverAuth';

export const maxDuration = 15;

const Body = z.object({ url: z.string().max(2048) });
const PER_MINUTE = 60;
/** How many each member asked for this minute. Every server instance counts for itself, which is enough to stop a loop. */
const asked = new Map<string, number>();
let minute = 0;

const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** The title and picture behind a link in a chat. For signed-in members only, so it is no open door to other websites. */
export async function POST(req: Request) {
  const auth = await verifyServerAuth(req);
  if (!auth.authenticated) return answer({ error: 'Sign in first' }, auth.status);

  const now = Math.floor(Date.now() / 60_000);
  if (now !== minute) {
    minute = now;
    asked.clear();
  }
  const count = (asked.get(auth.userId) ?? 0) + 1;
  asked.set(auth.userId, count);
  if (count > PER_MINUTE) return answer({ error: 'Too many links at once. Try again in a minute.' }, 429);

  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return answer({ error: 'That is not a link' }, 400);
  return answer({ preview: await getLinkPreview(body.data.url) });
}
