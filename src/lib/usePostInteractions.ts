import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { queryClient } from './queryClient';
import { EMPTY_SUMMARY, getPostInteractionSummary, PostInteractionSummary, setPostLiked, setPostSaved, subscribeToPostInteractions } from './postInteractionService';

interface Options {
  /** Counts a list has read for all its posts together. Leave out on a page with one post; then they are read and kept live here. */
  summary?: PostInteractionSummary | null;
  inList: boolean;
  onSaveToggle?: (saved: boolean) => void;
}

/** Likes, saves and counts of one post. A choice shows at once and is taken back with a message when it could not be saved. */
export function usePostInteractions(post: { id: string; author_id: string }, { summary, inList, onSaveToggle }: Options) {
  const { user } = useAuth();
  const toast = useToast();
  const [counts, setCounts] = useState<PostInteractionSummary>(summary ?? EMPTY_SUMMARY);
  // While a choice is being saved, counts read a moment earlier must not undo it on screen.
  const liking = useRef(false);
  const saving = useRef(false);
  const shownComments = useRef(counts.commentCount);
  useEffect(() => {
    shownComments.current = counts.commentCount;
  });

  const show = useCallback((fresh: PostInteractionSummary) => {
    // Someone else commented: an open list of comments reads itself again.
    if (fresh.commentCount !== shownComments.current) void queryClient.invalidateQueries({ queryKey: ['post-comments', post.id] });
    setCounts((now) => ({
      ...fresh,
      ...(liking.current && { likeCount: now.likeCount, likedByMe: now.likedByMe }),
      ...(saving.current && { saveCount: now.saveCount, savedByMe: now.savedByMe }),
    }));
  }, [post.id]);

  useEffect(() => {
    if (summary) show(summary);
  }, [summary, show]);

  const readCounts = useCallback(
    () => getPostInteractionSummary(post.id, user?.id).then(show, (err) => console.warn('[usePostInteractions] Could not load the counts:', err)),
    [post.id, user?.id, show],
  );
  useEffect(() => {
    if (inList) return;
    void readCounts();
    return subscribeToPostInteractions(post.id, readCounts);
  }, [inList, post.id, readCounts]);

  const toggleLike = async () => {
    if (!user?.id) return void toast.warning('Please sign in to like posts.');
    if (liking.current) return;
    liking.current = true;
    const liked = !counts.likedByMe;
    const set = (value: boolean) => setCounts((now) => ({ ...now, likedByMe: value, likeCount: now.likesHidden ? 0 : Math.max(0, now.likeCount + (value ? 1 : -1)) }));
    set(liked);
    try {
      await setPostLiked(post.id, user.id, liked, post.author_id);
    } catch (err) {
      console.error('[usePostInteractions] Like error:', err);
      set(!liked);
      toast.error('Unable to update like. Please try again.');
    } finally {
      liking.current = false;
    }
  };

  const toggleSave = async () => {
    if (!user?.id) return void toast.warning('Please sign in to save posts.');
    if (saving.current) return;
    saving.current = true;
    const saved = !counts.savedByMe;
    const saveAgain = async () => {
      set(true);
      try {
        await setPostSaved(post.id, user.id, true);
      } catch (err) {
        console.error('[usePostInteractions] Undo error:', err);
        set(false);
        toast.error('The post could not be saved again. Please try again.');
      }
    };
    const set = (value: boolean) => {
      setCounts((now) => ({ ...now, savedByMe: value, saveCount: Math.max(0, now.saveCount + (value ? 1 : -1)) }));
      onSaveToggle?.(value);
    };
    set(saved);
    try {
      await setPostSaved(post.id, user.id, saved);
      if (saved) toast.success('Saved. Find it under Saved.');
      // In the list of saved posts it is out of sight now, so there is no button left to press again.
      else if (onSaveToggle) toast.show('Removed from saved', 'info', 7000, { action: { label: 'Undo', onSelect: () => void saveAgain() } });
    } catch (err) {
      console.error('[usePostInteractions] Save error:', err);
      set(!saved);
      toast.error('Unable to update save. Please try again.');
    } finally {
      saving.current = false;
    }
  };

  const changeComments = useCallback((by: number) => setCounts((now) => ({ ...now, commentCount: Math.max(0, now.commentCount + by) })), []);
  const addShare = useCallback(() => setCounts((now) => ({ ...now, shareCount: now.shareCount + 1 })), []);

  return { counts, toggleLike, toggleSave, changeComments, readCounts, addShare };
}
