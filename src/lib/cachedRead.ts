import { queryClient } from './queryClient';

/** Everything kept here is forgotten when it is edited, when the member signs out, and when they return to this tab. */
const ROOT = 'cached';
const FIVE_MINUTES = 5 * 60_000;

export type CachedName =
  | 'profile'
  | 'private-details'
  | 'blocked'
  | 'domains'
  | 'projects'
  | 'experience'
  | 'education'
  | 'certifications'
  | 'achievements';

/** Reads something that rarely changes: at most once in five minutes, and once for everyone asking at the same time. */
export function cachedRead<T>(name: CachedName, id: string, read: () => Promise<T>): Promise<T> {
  return queryClient.fetchQuery({ queryKey: [ROOT, name, id], queryFn: read, staleTime: FIVE_MINUTES });
}

/** Keeps something that was just read anyway, so the next screen does not ask for it again. */
export function remember<T>(name: CachedName, id: string, value: T): void {
  queryClient.setQueryData([ROOT, name, id], value);
}

/** Call after an edit. A read that is still on its way with the old value is dropped too. */
export function forget(...names: CachedName[]): void {
  names.forEach((name) => queryClient.removeQueries({ queryKey: [ROOT, name] }));
}

/** Refresh only the viewed member's visibility-dependent data. */
export function forgetProfileSections(id: string): void {
  const sections: CachedName[] = ['profile', 'projects', 'experience', 'education', 'certifications', 'achievements'];
  for (const name of sections) queryClient.removeQueries({ queryKey: [ROOT, name, id] });
}

/** Tells the verified badges what the database just said about these people, so they need not ask again. */
export function rememberVerified(people: ({ id: string; is_verified?: boolean | null } | null | undefined)[]): void {
  for (const p of people) if (p && typeof p.is_verified === 'boolean') queryClient.setQueryData(['verified', p.id], p.is_verified);
}

/** The suggestions on the home page; their buttons show who is followed already. */
export const WHO_TO_FOLLOW = ['who-to-follow'];

/** Lists of posts that show again at once (useKeptPosts). */
export const KEPT_POSTS = ['kept-posts'];

/** What a member can see of others changes with follows and blocks. */
export function forgetProfiles(): void {
  void queryClient.invalidateQueries({ queryKey: WHO_TO_FOLLOW });
  queryClient.removeQueries({ queryKey: KEPT_POSTS, type: 'inactive' });
  void queryClient.invalidateQueries({ queryKey: KEPT_POSTS });
  forget('profile', 'projects', 'experience', 'education', 'certifications', 'achievements');
}

// Something may have been edited in the app or another tab in the meantime.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') queryClient.removeQueries({ queryKey: [ROOT] });
  });
}
