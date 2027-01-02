import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { decodeJwt } from 'jose';
import { z } from 'zod';
import { getServerSupabaseAdminClient, verifyServerAuth } from '@/lib/serverAuth';
import { performOperation } from './operations';
import { ADMIN_CALLS, type AdminCallDefinition, type AdminCallName } from './calls';

/** What a database function answers when it refuses, and what the browser receives. */
export interface AdminRefusal {
  ok: false;
  code: string;
  message: string;
}

const STATUS: Record<string, number> = { signed_out: 401, no_access: 403, not_found: 404, not_allowed: 403, team_protected: 403, code_needed: 403, last_owner: 409, slow_down: 429, running: 409 };
const NOT_FOUND: AdminRefusal = { ok: false, code: 'not_found', message: 'Not found' };
const SIGNED_OUT: AdminRefusal = { ok: false, code: 'signed_out', message: 'Log in first' };
const NO_ACCESS: AdminRefusal = { ok: false, code: 'no_access', message: 'You do not have access to this' };
const FAILED: AdminRefusal = { ok: false, code: 'failed', message: 'This did not work. Try again in a moment.' };
const MAX_BODY = 20_000;
/** Proves that this website opened the admin area for a login. The browser sends it only here, and no script can read it. */
const LOGIN_COOKIE = '__Host-sinc_admin';
/** As long as the database accepts it (admin_private.through_website). */
const LOGIN_SECONDS = 7 * 24 * 60 * 60;

export function answer(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
}
export const refuse = (refusal: AdminRefusal): Response => answer(refusal, STATUS[refusal.code] ?? (refusal.code === 'failed' ? 500 : 400));

export interface AdminCaller {
  userId: string;
  sessionId: string;
  /** The address of this website, for links in emails. */
  origin: string;
  /** Acts as the person themselves: the database decides what they may do. */
  db: SupabaseClient;
}

/** Browsers name the page a POST comes from. The phone app and other programs have no page on this website. */
function fromThisWebsite(req: Request): boolean {
  const origin = req.headers.get('origin');
  return Boolean(origin && URL.canParse(origin) && new URL(origin).host === req.headers.get('host'));
}

const loginCookie = (req: Request) => req.headers.get('cookie')?.split('; ').find((c) => c.startsWith(`${LOGIN_COOKIE}=`))?.slice(LOGIN_COOKIE.length + 1);

/**
 * Who is calling, from their signed token only. Whether they are on the team, and whether this website
 * opened the admin area for their login, is decided by the database.
 */
export async function getCaller(req: Request, needsCode: boolean): Promise<AdminCaller | Response> {
  const auth = await verifyServerAuth(req);
  if (!auth.authenticated) {
    if (auth.status >= 500) console.error(`[admin] ${auth.error}`);
    return refuse(SIGNED_OUT);
  }
  if (!fromThisWebsite(req)) return refuse(NO_ACCESS);
  const claims = decodeJwt(auth.token); // the signature was checked above
  if (claims.aud !== 'authenticated' || claims.role !== 'authenticated' || typeof claims.session_id !== 'string') return refuse(SIGNED_OUT);
  if (needsCode && claims.aal !== 'aal2') return refuse(NO_ACCESS);

  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    console.error('[admin] SUPABASE_URL or the publishable key is not set');
    return refuse(FAILED);
  }
  const login = loginCookie(req);
  const requestId = z.uuid().safeParse(req.headers.get('x-request-id'));
  return {
    userId: auth.userId,
    sessionId: claims.session_id,
    origin: new URL(req.url).origin,
    db: createClient(url, key, {
      global: { headers: { Authorization: `Bearer ${auth.token}`, ...(login && { 'x-sinc-admin-login': login }), ...(requestId.success && { 'x-request-id': requestId.data }) } },
      auth: { persistSession: false, autoRefreshToken: false },
    }),
  };
}

/** Runs a database function as the caller. Refusals come back as data, whichever way the database gave them. */
export async function callDatabase(caller: AdminCaller, fn: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await caller.db.rpc(fn, args);
  if (!error) return data;
  if (error.hint && error.hint in STATUS) return { ok: false, code: error.hint, message: error.message } satisfies AdminRefusal;
  // The details can hold member data, so only the code is logged.
  console.error(`[admin] ${fn} failed with ${error.code}`);
  return FAILED;
}

/**
 * The database answers "not found" for a missing item and to everyone without access alike.
 * Only a person who is in the admin area learns that it was the item.
 */
async function refuseFor(caller: AdminCaller, refusal: AdminRefusal): Promise<Response> {
  if (refusal.code !== 'not_found') return refuse(refusal);
  const session = (await callDatabase(caller, 'admin_session', {})) as { state?: string };
  return refuse(session.state === 'ready' ? refusal : NO_ACCESS);
}

/** Right after an accepted code: opens the admin area for this login, in this browser. */
async function openForLogin(caller: AdminCaller): Promise<Response> {
  const service: SupabaseClient | null = getServerSupabaseAdminClient();
  if (!service) {
    console.error('[admin] SUPABASE_SECRET_KEY is not set');
    return refuse(FAILED);
  }
  const secret = randomBytes(32).toString('base64url');
  const { data: opened, error } = await service.rpc('admin_open_website_login', {
    p_user_id: caller.userId,
    p_session_id: caller.sessionId,
    p_secret_hash: createHash('sha256').update(secret).digest('hex'),
  });
  if (error) {
    console.error(`[admin] the admin area could not be opened: ${error.code}`);
    return refuse(FAILED);
  }
  if (!opened) return refuse({ ...NO_ACCESS, message: 'Log in on the SINC website in a browser to use the admin area.' });
  const res = answer({ ok: true });
  res.headers.append('Set-Cookie', `${LOGIN_COOKIE}=${secret}; Path=/; Max-Age=${LOGIN_SECONDS}; HttpOnly; Secure; SameSite=Strict`);
  return res;
}

const isRefusal = (value: unknown): value is AdminRefusal => typeof value === 'object' && value !== null && (value as { ok?: unknown }).ok === false;

/**
 * Work the database cannot do itself. The database checks the caller again and hands the work out
 * once; the secret key is used only for that work and for recording how it ended.
 */
async function runOperation(caller: AdminCaller, id: string): Promise<AdminRefusal | null> {
  const claim = await callDatabase(caller, 'admin_claim_operation', { p_id: id });
  if (isRefusal(claim)) return claim;
  if ((claim as { already_done: boolean }).already_done) return null;

  const service: SupabaseClient | null = getServerSupabaseAdminClient();
  if (!service) {
    console.error('[admin] SUPABASE_SECRET_KEY is not set');
    return FAILED;
  }
  const { data: work, error: workError } = await service.rpc('admin_operation_work', { p_id: id });
  let problem: string | null = workError ? `work ${workError.code}` : null;
  if (!problem) {
    try {
      await performOperation(service, work, caller.origin);
    } catch (error) {
      problem = error instanceof Error ? error.message : 'unknown';
    }
  }
  const { error } = await service.rpc('admin_finish_operation', { p_id: id, p_actor: caller.userId, p_ok: !problem, p_error: problem });
  if (error) console.error(`[admin] operation ${id} could not be recorded: ${error.code}`);
  if (problem) console.error(`[admin] operation ${id} failed: ${problem}`);
  return problem || error ? FAILED : null;
}

/** Types a browser can show without running anything in them. Everything else is only offered as a download. */
const SHOWN = /^(image\/(png|jpeg|gif|webp|avif|heic|heif)|video\/(mp4|webm|quicktime)|audio\/[a-z0-9.+-]+)$/;

/**
 * One file of a reported item. The browser names the item and a number; the database says whether that is
 * allowed, logs it when it is private, and tells only this server where the file is.
 */
export async function handleReportedFile(req: Request): Promise<Response> {
  const caller = await getCaller(req, true);
  if (caller instanceof Response) return caller;
  const input = ADMIN_CALLS['open-file'].input.safeParse(await req.json().catch(() => null));
  if (!input.success) return refuse({ ok: false, code: 'invalid', message: 'This request is not valid' });
  const allowed = await callDatabase(caller, 'admin_open_file', input.data);
  if (isRefusal(allowed)) return refuseFor(caller, allowed);

  const service: SupabaseClient | null = getServerSupabaseAdminClient();
  if (!service) {
    console.error('[admin] SUPABASE_SECRET_KEY is not set');
    return refuse(FAILED);
  }
  const { data: place, error } = await service.rpc('admin_file_place', input.data);
  if (error || !place) return refuse(error ? FAILED : NOT_FOUND);
  const { data: signed, error: signError } = await service.storage.from(place.bucket).createSignedUrl(place.path, 60);
  const file = signed && (await fetch(signed.signedUrl, { cache: 'no-store' }).catch(() => null));
  if (signError || !file?.ok || !file.body) {
    console.error(`[admin] a reported file could not be read: ${signError?.message ?? (file ? file.status : 'no answer')}`);
    return refuse({ ok: false, code: 'failed', message: 'This file could not be opened. It may have been deleted.' });
  }
  return new Response(file.body, {
    headers: {
      'Content-Type': SHOWN.test(place.mime) ? place.mime : 'application/octet-stream',
      'Content-Disposition': 'attachment',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
    },
  });
}

export async function handleAdminCall(req: Request, name: string): Promise<Response> {
  if (!Object.hasOwn(ADMIN_CALLS, name)) return refuse(NOT_FOUND);
  const call = ADMIN_CALLS[name as AdminCallName] as AdminCallDefinition;
  const caller = await getCaller(req, call.needsCode !== false);
  if (caller instanceof Response) return caller;

  const text = await req.text();
  if (text.length > MAX_BODY) return refuse({ ok: false, code: 'invalid', message: 'This is too long' });
  let body: unknown;
  try {
    body = JSON.parse(text || '{}');
  } catch {
    return refuse({ ok: false, code: 'invalid', message: 'This request is not valid' });
  }
  const input = call.input.safeParse(body);
  if (!input.success) return refuse({ ok: false, code: 'invalid', message: input.error.issues[0]?.message ?? 'This request is not valid' });

  if (name === 'run-operation') {
    const refusal = await runOperation(caller, (input.data as { p_id: string }).p_id);
    return refusal ? refuseFor(caller, refusal) : answer({ ok: true });
  }

  const data = await callDatabase(caller, call.fn, input.data as Record<string, unknown>);
  if (isRefusal(data)) return refuseFor(caller, data);
  if (name === 'session' && (data as { state?: string }).state === 'none') return refuse(NO_ACCESS);
  if (name === 'confirm-authenticator') return openForLogin(caller);

  // The change is saved. Files, logins and emails that belong to it follow; a failure there can be run again.
  const operations = (data as { operations?: string[] } | null)?.operations ?? [];
  let unfinished = false;
  for (const id of operations) unfinished = (await runOperation(caller, id)) !== null || unfinished;
  return answer(operations.length ? { ok: true, unfinished } : data);
}
