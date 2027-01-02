/** The password reset by email: where the link leads, and what to say when it does not work. */

const RESET_PAGE = '/forgot-password';
const RESETTING_KEY = 'sinc_password_reset';

type TabStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Null where the browser blocks storage. */
const tabStorage = (): TabStorage | null => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};

/** The address the emailed link comes back to. The phone app asks for the same page. */
export const passwordResetUrl = (site: string): string => new URL(RESET_PAGE, site).href;

/**
 * True when this tab was opened from a reset email and the new password is not chosen yet.
 * Remembered for the tab, because the link is cleared from the address bar and a reload would forget it.
 */
export function isPasswordReset(hash: string, storage: TabStorage | null = tabStorage()): boolean {
  const fromLink = new URLSearchParams(hash.replace(/^#/, '')).get('type') === 'recovery';
  try {
    if (fromLink) storage?.setItem(RESETTING_KEY, '1');
    return fromLink || storage?.getItem(RESETTING_KEY) === '1';
  } catch {
    return fromLink;
  }
}

/** The new password is saved, or the member decided against it or signed out. */
export function endPasswordReset(storage: TabStorage | null = tabStorage()): void {
  try {
    storage?.removeItem(RESETTING_KEY);
  } catch {
    // Nothing was stored.
  }
}

/** What to say about a link that did not work, given the page it opened. */
export const resetLinkProblem = (pathname: string, message: string): string =>
  pathname.toLowerCase().replace(/\/+$/, '') === RESET_PAGE
    ? 'This reset link is invalid or has expired. Enter your email and we’ll send you a new one.'
    : message;

/** What to say when the reset email could not be sent. Without a status, the request never arrived. */
export function resetEmailProblem({ status }: { status?: number }): string {
  if (status === 429) return 'Too many requests. Wait a few minutes, then ask for another link.';
  if (!status) return 'We could not send the link. Check your connection and try again.';
  return 'We could not send the link just now. Please try again in a few minutes.';
}
