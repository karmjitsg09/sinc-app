'use client';

import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CircleDashed, Clock, WifiOff } from 'lucide-react';
import { signStoryMedia, storyTimeLeft } from '@sinc/shared';
import { Picture } from '@/components/PostMedia';
import { mediaRatio } from '@/lib/mediaRatio';
import { supabase } from '@/lib/supabase';
import { getSharedStory, type UpdateRecord } from '@/lib/updatesService';
import { useChatContext, type ChatPlace } from '../../ChatContext';
import { CardLoading, Creator, Details, Notice, VideoPoster } from './parts';

/** True once the moment has passed, also while the chat stays open. */
function usePassed(iso?: string): boolean {
  const left = iso ? Date.parse(iso) - Date.now() : Infinity;
  const [, again] = useState(0);
  useEffect(() => {
    if (!(left > 0 && left < 2 ** 31)) return;
    const timer = setTimeout(() => again((n) => n + 1), left + 50);
    return () => clearTimeout(timer);
  }, [left]);
  return left <= 0;
}

function StoryCard({ story, place }: { story: UpdateRecord; place: ChatPlace }) {
  const { openStory, openProfile } = useChatContext();
  const media = useQuery({
    queryKey: ['messaging-story-media', story.id],
    queryFn: async () => (await signStoryMedia(supabase, [story]))[story.media_url!] ?? '',
    enabled: !!story.media_url,
    staleTime: 30 * 60_000,
  });
  const name = story.profile?.name ?? 'Member';
  const source = story.media_url ?? '';
  // Stories fill a phone, so that is the shape until the file says otherwise.
  const [ratio, setRatio] = useState(() => mediaRatio(source) ?? 9 / 16);
  const open = () => openStory(story);
  const renew = () => {
    if (Date.now() - media.dataUpdatedAt < 60_000) return false;
    void media.refetch();
    return true;
  };
  return (
    <article className="share-card is-portrait is-story" aria-label={`Update by ${name}`}>
      <Creator id={story.user_id} name={name} username={story.profile?.username ?? ''} avatar={story.profile?.avatar_url} onOpen={() => openProfile({ id: story.user_id }, place)} />
      <div
        className="share-card-media"
        style={{ aspectRatio: source ? Math.min(Math.max(ratio, 9 / 16), 1.5) : 1 }}
        onLoadCapture={(e) => {
          const img = e.target as HTMLImageElement;
          if (img.naturalHeight) setRatio(img.naturalWidth / img.naturalHeight);
        }}
      >
        {!source ? (
          <button type="button" className="share-card-story-text" onClick={open} aria-label={`Open the update by ${name}`}><span>{story.content}</span></button>
        ) : story.media_type === 'video' ? (
          <VideoPoster source={source} url={media.data} label={`Play the update by ${name}`} onExpired={() => void renew()} onMeasured={setRatio} onPlay={open} />
        ) : (
          <Picture source={source} url={media.isError ? '' : media.data} fit="contain" alt={`Update by ${name}`} onExpired={renew} onOpen={open} />
        )}
      </div>
      <Details text={source ? story.content ?? undefined : undefined} action="View update" type={storyTimeLeft(story.expires_at)} onOpen={open} />
    </article>
  );
}

export default function SharedStory({ id, until, place }: { id: string; until?: string; place: ChatPlace }) {
  const story = useQuery({ queryKey: ['messaging-shared-story', id], queryFn: () => getSharedStory(id), staleTime: 5 * 60_000 });
  const ended = usePassed(story.data?.expires_at ?? until);
  if (ended) return <Notice icon={<Clock size={20} />} title="This update has ended" text="Updates can be seen for 24 hours." />;
  if (story.isPending) return <CardLoading portrait />;
  if (story.isError && !story.data) return <Notice icon={<WifiOff size={20} />} title="This update did not load" text="Check your connection." onRetry={() => void story.refetch()} />;
  if (!story.data) return <Notice icon={<CircleDashed size={20} />} title="Update unavailable" text="It was deleted, or it is not shared with you." />;
  return <StoryCard story={story.data} place={place} />;
}
