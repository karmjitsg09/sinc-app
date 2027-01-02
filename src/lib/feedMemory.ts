import type { FormattedPost } from './postService';

/** The home feed as it was left, so coming back from a profile or a post does not start at the top again. */
interface KeptFeed {
  userId?: string;
  category: string;
  posts: FormattedPost[];
  page: number;
  hasMore: boolean;
  /** The first post in view and how far below the top of the page it was. */
  anchor: { postId: string; top: number } | null;
}

const KEEP_MS = 10 * 60 * 1000;
/** More than this is read again from the start rather than checked post by post. */
const KEEP_POSTS = 90;
let kept: (KeptFeed & { at: number }) | null = null;

export const rememberFeed = (feed: KeptFeed): void => void (kept = feed.posts.length && feed.posts.length <= KEEP_POSTS ? { ...feed, at: Date.now() } : null);
export const recallFeed = (userId: string | undefined, category: string): KeptFeed | null =>
  kept && kept.userId === userId && kept.category === category && Date.now() - kept.at < KEEP_MS ? kept : null;
export const forgetFeed = (): void => void (kept = null);
