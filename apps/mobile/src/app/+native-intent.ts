/**
 * Two links open the app without being a screen, so the router must not look for one.
 *
 * sinc://auth-callback: Google returns here, and the sign-in page that opened it is already waiting for it
 * (AuthProvider.signInWithGoogle).
 *
 * sinc://confirmed: a new member opened the link in the email, and the website sends them back here
 * (src/app/confirmed in the website). The verify screen looks again whenever the app comes to the front. If the
 * phone closed the app in the meantime, the password it held is gone and they log in.
 */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | null {
  if (path.includes('auth-callback')) return initial ? '/' : null;
  if (/^sinc:\/\/\/?confirmed\/?($|[?#])/.test(path)) return initial ? '/sign-in' : null;
  return path;
}
