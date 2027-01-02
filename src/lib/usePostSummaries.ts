import { useEffect, useRef, useState } from 'react';
import { getBatchPostInteractionSummaries, subscribeToFeedInteractions, PostInteractionSummary } from './postInteractionService';

const COLLECT_MS = 300;

/**
 * Likes, comments, shares and saves for every post in a list, read together instead of once per post.
 * Posts added later (the next page, a new post) are read on their own, and live changes to several posts share one read.
 */
export function usePostSummaries(posts: { id: string }[], userId: string | null = null): Record<string, PostInteractionSummary> {
  const [summaries, setSummaries] = useState<Record<string, PostInteractionSummary>>({});
  const requested = useRef(new Set<string>());
  const viewer = useRef(userId);
  const ids = posts.map((p) => p.id).filter(Boolean).join(',');

  useEffect(() => {
    if (viewer.current !== userId) {
      viewer.current = userId;
      requested.current.clear();
    }
    const missing = ids.split(',').filter((id) => id && !requested.current.has(id));
    if (missing.length === 0) return;
    missing.forEach((id) => requested.current.add(id));
    getBatchPostInteractionSummaries(missing, userId)
      .then((found) => viewer.current === userId && setSummaries((prev) => ({ ...prev, ...found })))
      .catch((err) => {
        missing.forEach((id) => requested.current.delete(id));
        console.warn('[usePostSummaries] Could not load the counts:', err);
      });
  }, [ids, userId]);

  const hasPosts = ids !== '';
  useEffect(() => {
    if (!hasPosts) return;
    const changed = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;
    const refresh = (postIds: Iterable<string>) => {
      for (const postId of postIds) if (requested.current.has(postId)) changed.add(postId);
      if (changed.size === 0) return;
      timer ??= setTimeout(() => {
        timer = null;
        const batch = [...changed];
        changed.clear();
        getBatchPostInteractionSummaries(batch, userId)
          .then((found) => !stopped && setSummaries((prev) => ({ ...prev, ...found })))
          .catch((err) => console.warn('[usePostSummaries] Could not refresh the counts:', err));
      }, COLLECT_MS);
    };
    const unsubscribe = subscribeToFeedInteractions((postId) => refresh([postId]), () => refresh(requested.current));
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [hasPosts, userId]);

  return summaries;
}
