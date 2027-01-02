import { useCallback, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { KEPT_POSTS } from './cachedRead';
import type { FormattedPost } from './postService';
import { queryClient } from './queryClient';

/**
 * A list of posts members keep coming back to. What was there last time shows at once, and the list is read again
 * behind it: on every visit, on returning to this tab and when the connection is back.
 */
export function useKeptPosts(list: 'profile' | 'saved', userId: string | undefined, read: (userId: string) => Promise<FormattedPost[]>) {
  const queryKey = useMemo(() => [...KEPT_POSTS, list, userId], [list, userId]);
  const { data, isPending, isError, refetch } = useQuery({
    queryKey,
    queryFn: () => read(userId!),
    enabled: Boolean(userId),
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  /** Changes the list on screen. A read that is still on its way with the old list is dropped. */
  const setPosts = useCallback(
    (change: (now: FormattedPost[]) => FormattedPost[]) => {
      void queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<FormattedPost[]>(queryKey, (now) => now && change(now));
    },
    [queryKey],
  );
  return { posts: data ?? NONE, loading: isPending && Boolean(userId), failed: isError && !data, setPosts, reload: refetch };
}
const NONE: FormattedPost[] = [];
