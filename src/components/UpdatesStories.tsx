import React, { useEffect, useMemo, useState } from 'react';
import { TOPICS, categoryLabel, signStoryMedia } from '@sinc/shared';
import { Plus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import StoryCreator from './stories/StoryCreator';
import { supabase } from '../lib/supabase';
import {
  classifyUpdateError,
  getActiveUpdates,
  getViewedUpdateIds,
  subscribeToUpdates,
  UpdateRecord
} from '../lib/updatesService';

export type UpdateProfile = UpdateRecord['profile'];
export type UpdateItem = UpdateRecord;

export interface UpdateGroup {
  user?: UpdateProfile | null;
  updates: UpdateItem[];
}

export interface UpdatesStoriesProps {
  selectedUpdateCategory?: string;
  onSelectUpdateCategory: (categoryId: string) => void;
  onOpenStoryViewer: (group: UpdateGroup, allGroups: UpdateGroup[]) => void;
}

function initials(profile?: UpdateProfile | null): string {
  return (profile?.name || profile?.username || 'User')
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

/** One bubble per author, oldest story first inside each, unseen authors first. Your own always leads. */
function groupByUser(updates: UpdateItem[], viewed: Set<string>, me?: string): UpdateGroup[] {
  const groups = new Map<string, UpdateGroup>();
  [...updates]
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .forEach((update) => {
      if (!groups.has(update.user_id)) groups.set(update.user_id, { user: update.profile, updates: [] });
      groups.get(update.user_id)!.updates.push(update);
    });
  const unseen = (g: UpdateGroup) => g.updates.some((u) => !viewed.has(u.id));
  return Array.from(groups.values()).sort((a, b) => {
    const am = a.updates[0].user_id === me ? 1 : 0;
    const bm = b.updates[0].user_id === me ? 1 : 0;
    if (am !== bm) return bm - am;
    return Number(unseen(b)) - Number(unseen(a));
  });
}

export default function UpdatesStories({ selectedUpdateCategory = 'all', onSelectUpdateCategory, onOpenStoryViewer }: UpdatesStoriesProps) {
  const { user: currentUser, isAuthenticated } = useAuth();
  const [updates, setUpdates] = useState<UpdateItem[]>([]);
  const [viewedIds, setViewedIds] = useState<Set<string>>(new Set());
  const [avatars, setAvatars] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');
  const [composerOpen, setComposerOpen] = useState(false);

  const loadUpdates = async () => {
    setError('');
    const result = await getActiveUpdates();
    if (result.error) {
      const type = classifyUpdateError(result.error);
      setError(type === 'authentication' ? 'Sign in again to load updates.' : 'Updates could not be loaded.');
    }
    const next = result.data || [];
    setUpdates(next);
    setViewedIds(await getViewedUpdateIds(next.map((u) => u.id), currentUser?.id));
    setLoading(false);
    // First story of each author doubles as the bubble thumbnail when they have no avatar.
    const firstImages = next.filter((u) => u.media_type === 'image').map(({ media_url, expires_at }) => ({ media_url, expires_at }));
    setAvatars(await signStoryMedia(supabase, firstImages));
  };

  useEffect(() => {
    loadUpdates();
    const unsubscribe = subscribeToUpdates(loadUpdates);
    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id]);

  // Drop stories the moment they expire.
  useEffect(() => {
    const nextExpiry = updates
      .map((u) => new Date(u.expires_at).getTime())
      .filter((t) => t > Date.now())
      .sort((a, b) => a - b)[0];
    if (!nextExpiry) return undefined;
    const timer = window.setTimeout(loadUpdates, Math.max(0, nextExpiry - Date.now() + 50));
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [updates]);

  const filtered = useMemo(
    () => (selectedUpdateCategory === 'all' ? updates : updates.filter((u) => u.category_id === selectedUpdateCategory)),
    [selectedUpdateCategory, updates]
  );
  const groups = useMemo(() => groupByUser(filtered, viewedIds, currentUser?.id), [filtered, viewedIds, currentUser?.id]);
  const mine = groups.find((g) => g.updates[0].user_id === currentUser?.id);
  const others = groups.filter((g) => g !== mine);
  // Only topics that have a story now, so no filter leads to an empty tray.
  const topics = TOPICS.filter((t) => t.id === selectedUpdateCategory || updates.some((u) => u.category_id === t.id));
  const me = currentUser as unknown as { name?: string; username?: string; avatar_url?: string | null; avatarUrl?: string | null } | null;
  const myAvatar = me?.avatar_url || me?.avatarUrl || null;

  const bubble = (group: UpdateGroup) => {
    const unseen = group.updates.some((u) => !viewedIds.has(u.id));
    const thumb = group.user?.avatar_url || avatars[group.updates.find((u) => u.media_type === 'image')?.media_url || ''] || null;
    const name = group.user?.name || group.user?.username || 'Member';
    return (
      <li key={group.updates[0].user_id}>
        <button
          type="button"
          className="story-bubble"
          onClick={() => onOpenStoryViewer(group, groups)}
          aria-label={`${name}, ${group.updates.length} ${group.updates.length === 1 ? 'update' : 'updates'}${unseen ? ', new' : ', seen'}`}
        >
          <span className={`story-bubble-ring ${unseen ? 'is-unseen' : 'is-seen'}`}>
            <span className="story-bubble-avatar">{thumb ? <img src={thumb} loading="lazy" decoding="async" alt="" /> : initials(group.user)}</span>
          </span>
          <span className="story-bubble-name">{name.split(' ')[0]}</span>
        </button>
      </li>
    );
  };

  return (
    <section className="updates-panel" aria-labelledby="updates-title">
      <div className="updates-heading">
        <h2 id="updates-title">Updates</h2>
        {isAuthenticated ? (
          <button type="button" className="updates-add" onClick={() => setComposerOpen(true)}>
            <Plus size={16} aria-hidden="true" /> Create update
          </button>
        ) : null}
      </div>

      {topics.length > 1 || selectedUpdateCategory !== 'all' ? (
        <div className="update-filter-pills" role="group" aria-label="Filter updates by topic">
          {[{ id: 'all', name: 'All' }, ...topics].map((c) => (
            <button key={c.id} type="button" className={`update-filter-pill ${c.id === selectedUpdateCategory ? 'selected' : ''}`} aria-pressed={c.id === selectedUpdateCategory} onClick={() => onSelectUpdateCategory(c.id)}>
              {c.name}
            </button>
          ))}
        </div>
      ) : null}

      {error ? (
        <div className="updates-empty-state updates-error" role="alert">
          <span>{error}</span>
          <button type="button" className="sinc-btn sinc-btn-secondary" onClick={loadUpdates}>
            Try again
          </button>
        </div>
      ) : (
        <ul className="story-tray" aria-label="Updates" aria-busy={loading}>
          {isAuthenticated ? (
            <li>
              <button
                type="button"
                className="story-bubble"
                onClick={() => (mine ? onOpenStoryViewer(mine, groups) : setComposerOpen(true))}
                aria-label={mine ? 'View your updates' : 'Create an update'}
              >
                <span className={`story-bubble-ring ${mine ? 'is-seen is-mine' : 'is-empty'}`}>
                  <span className="story-bubble-avatar">{myAvatar ? <img src={myAvatar} alt="" /> : initials({ name: me?.name || 'You' } as UpdateProfile)}</span>
                </span>
                {mine ? null : (
                  <span className="story-bubble-add" aria-hidden="true">
                    <Plus size={12} strokeWidth={3} />
                  </span>
                )}
                <span className="story-bubble-name">Your updates</span>
              </button>
            </li>
          ) : null}
          {loading
            ? Array.from({ length: 5 }, (_, i) => (
                <li key={`s${i}`} aria-hidden="true">
                  <span className="story-bubble">
                    <span className="story-bubble-ring is-skeleton" />
                    <span className="story-bubble-name is-skeleton" />
                  </span>
                </li>
              ))
            : others.map(bubble)}
          {!loading && others.length === 0 ? (
            <li className="story-tray-empty">{selectedUpdateCategory === 'all' ? 'No updates yet. Share what you are working on.' : `No ${categoryLabel(selectedUpdateCategory)} updates right now.`}</li>
          ) : null}
        </ul>
      )}

      {composerOpen ? <StoryCreator onClose={() => setComposerOpen(false)} onPosted={loadUpdates} /> : null}
    </section>
  );
}
