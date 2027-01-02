import { supabase } from '@/lib/supabase';
import { queryClient } from '@/lib/queryClient';
import type { AdminCallInput, AdminCallName } from './calls';

export class AdminError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Everything the admin area caches starts with 'admin', so it can be cleared in one go. */
export const adminKey = (...parts: unknown[]) => ['admin', ...parts];

async function send(path: string, input: unknown, requestId?: string): Promise<Response> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new AdminError('signed_out', 'Log in first');
  let res: Response;
  try {
    res = await fetch(`/api/admin/${path}`, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session.access_token}`, ...(requestId && { 'x-request-id': requestId }) },
      body: JSON.stringify(input),
    });
  } catch {
    throw new AdminError('offline', 'You appear to be offline. Check your connection and try again.');
  }
  if (res.ok) return res;
  const body = (await res.json().catch(() => null)) as { code?: string; message?: string } | null;
  const code = body?.code ?? 'failed';
  // Access ended while the page was open: check again, which leads to the right screen.
  if ((code === 'no_access' || code === 'signed_out') && path !== 'session') void queryClient.invalidateQueries({ queryKey: adminKey('session') });
  throw new AdminError(code, body?.message ?? 'This did not work. Try again in a moment.');
}

/** A reported file as a local address; release it with URL.revokeObjectURL. */
export async function adminFile(input: AdminCallInput<'open-file'>): Promise<string> {
  return URL.createObjectURL(await (await send('file', input)).blob());
}

export async function adminCall<T = { ok: true; unfinished?: boolean }, N extends AdminCallName = AdminCallName>(name: N, input: AdminCallInput<N>, requestId?: string): Promise<T> {
  return (await send(name, input, requestId)).json() as Promise<T>;
}
