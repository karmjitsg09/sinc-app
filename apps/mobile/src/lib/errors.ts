const OFFLINE = 'You appear to be offline. Check your connection and try again.';
const NOT_SENT = 'We could not send the email right now. Please try again later.';

/** Supabase Auth error codes, which stay the same when the wording of a message changes. */
const BY_CODE: Record<string, string> = {
  invalid_credentials: 'That email and password do not match.',
  email_not_confirmed: 'Confirm your email first. We sent you a message when you signed up.',
  user_already_exists: 'An account with this email already exists. Try logging in.',
  email_exists: 'An account with this email already exists. Try logging in.',
  over_request_rate_limit: 'Too many attempts. Wait a minute and try again.',
  over_email_send_rate_limit: 'We just sent you an email. Wait a minute before asking for another.',
  otp_expired: 'That code is wrong or has expired. Check it, or ask for a new one.',
  same_password: 'Choose a password you have not used for this account.',
  weak_password: 'Choose a stronger password.',
  user_banned: 'This account is suspended permanently. Questions? Write to contact@sincommunity.in.',
  session_expired: 'Your session expired. Log in again.',
};

export function errorCode(error: unknown): string {
  return typeof error === 'object' && error && 'code' in error ? String((error as { code: unknown }).code) : '';
}

/** The server asked this phone to slow down. */
export function isRateLimited(error: unknown): boolean {
  const status = typeof error === 'object' && error && 'status' in error ? (error as { status: unknown }).status : undefined;
  return status === 429 || errorCode(error).startsWith('over_');
}

const messageOf = (error: unknown): string =>
  typeof error === 'object' && error && 'message' in error ? String((error as { message: unknown }).message) : '';

/**
 * This address was sent an email less than a minute ago, and that one is still valid.
 * The server uses the same code when it has reached its limit for everyone. Then no email was sent at all.
 */
export function isEmailJustSent(error: unknown): boolean {
  return errorCode(error) === 'over_email_send_rate_limit' && /only request this after/i.test(messageOf(error));
}

/** Turns Supabase / network errors into short, user-facing copy. */
export function friendlyError(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const message = messageOf(error);
  const m = message.toLowerCase();
  if (m.startsWith('error sending') || (errorCode(error) === 'over_email_send_rate_limit' && !isEmailJustSent(error))) return NOT_SENT;
  const known = BY_CODE[errorCode(error)];
  if (known) return known;
  if (!message) return fallback;
  if (m.includes('network request failed') || m.includes('failed to fetch') || m.includes('fetch failed') || m.includes('network error')) return OFFLINE;
  if (m.includes('invalid login credentials')) return BY_CODE.invalid_credentials;
  if (m.includes('email not confirmed')) return BY_CODE.email_not_confirmed;
  if (m.includes('user already registered')) return BY_CODE.user_already_exists;
  if (m.includes('rate limit') || m.includes('too many')) return BY_CODE.over_request_rate_limit;
  if (m.includes('jwt expired')) return BY_CODE.session_expired;
  if (m.includes('database error')) return 'We could not save that. Check your details and try again.';
  if (m.includes('row-level security') || m.includes('permission denied')) return 'You do not have permission to do that.';
  return message.length < 140 ? message : fallback;
}
