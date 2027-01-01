import { z } from 'zod';
import { getLinkPreview } from '@/lib/linkPreviewServer';
import { perMinute } from '@/lib/rateLimit';
import { verifyServerAuth } from '@/lib/serverAuth';

export const maxDuration = 15;

const Body = z.object({ url: z.string().max(2048) });
const allowed = perMinute(60);

const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** The title and picture behind a link in a chat. For signed-in members only, so it is no open door to other websites. */
export async function POST(req: Request) {
  const auth = await verifyServerAuth(req);
  if (!auth.authenticated) return answer({ error: 'Sign in first' }, auth.status);

  if (!allowed(auth.userId)) return answer({ error: 'Too many links at once. Try again in a minute.' }, 429);

  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return answer({ error: 'That is not a link' }, 400);
  return answer({ preview: await getLinkPreview(body.data.url) });
}
