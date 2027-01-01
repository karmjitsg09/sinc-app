'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Images, Link2, Newspaper, WifiOff } from 'lucide-react';
import { getSharedPost, type FormattedPost, type PostMediaItem } from '@/lib/postService';
import MediaViewer from '@/components/post/MediaViewer';
import { Picture } from '@/components/PostMedia';
import { mediaRatio } from '@/lib/mediaRatio';
import { parseProfileItemRef } from '@/lib/profileItemPostService';
import { usePostMediaUrls } from '@/lib/usePostMediaUrls';
import { useChatContext, type ChatPlace } from '../../ChatContext';
import { CardLoading, Creator, Details, Notice, VideoPoster } from './parts';

/** Portrait videos up to this long are called reels. */
const REEL_SECONDS = 90;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const isVideo = (m: PostMediaItem) => m.media_type === 'video';

/** Every picture and video of the post on the whole screen. Their addresses are only asked for now. */
function Gallery({ items, author, play, onClose }: { items: PostMediaItem[]; author: string; play: boolean; onClose: () => void }) {
  const { resolve } = usePostMediaUrls(items.map((m) => m.media_url));
  const alt = (m: PostMediaItem, i: number) => `${isVideo(m) ? 'Video' : 'Photo'}${items.length > 1 ? ` ${i + 1} of ${items.length}` : ''} posted by ${author}`;
  return <MediaViewer items={items.map((m, i) => ({ url: resolve(m.media_url), video: isVideo(m), alt: alt(m, i) }))} index={0} play={play} onClose={onClose} />;
}

function typeOf(post: FormattedPost, items: PostMediaItem[], hasItem: boolean, reel: boolean): string {
  if (items.length > 1) return items.every((m) => !isVideo(m)) ? `${items.length} photos` : `${items.length} photos and videos`;
  if (items.length) return isVideo(items[0]) ? (reel ? 'Reel' : 'Video') : 'Photo';
  return hasItem ? 'Profile update' : post.code_snippet ? 'Code' : post.link_url ? 'Link' : 'Text post';
}

function PostCard({ post, place }: { post: FormattedPost; place: ChatPlace }) {
  const { openPost, openProfile } = useChatContext();
  const items = post.media.filter((m) => m?.media_url);
  const first = items[0];
  const { resolve, renew } = usePostMediaUrls([first?.media_url]);
  const [ratio, setRatio] = useState(() => mediaRatio(first?.media_url));
  const [seconds, setSeconds] = useState<number | null>(null);
  const [viewing, setViewing] = useState(false);

  const { caption, itemRef } = parseProfileItemRef(post.content);
  const video = !!first && isVideo(first);
  const portrait = video && items.length === 1 && ratio !== null && ratio < 0.9;
  const type = typeOf(post, items, !!itemRef, portrait && (seconds ?? 0) <= REEL_SECONDS);
  const url = resolve(first?.media_url);
  const open = () => openPost(post.id, place);
  const shape = portrait ? clamp(ratio, 9 / 16, 4 / 5) : clamp(ratio ?? (video ? 16 / 9 : 4 / 3), 4 / 5, 2);

  return (
    <article className={`share-card${portrait ? ' is-portrait' : ''}${first ? '' : ' is-words'}`} aria-label={`${type} by ${post.author}`}>
      <Creator id={post.user_id} name={post.author} username={post.username} avatar={post.avatar_url} onOpen={() => openProfile({ id: post.user_id }, place)} />
      {first && (
        <div
          className="share-card-media"
          style={{ aspectRatio: shape }}
          onLoadCapture={(e) => {
            const img = e.target as HTMLImageElement;
            if (ratio === null && img.naturalHeight) setRatio(img.naturalWidth / img.naturalHeight);
          }}
        >
          {video ? (
            <VideoPoster
              source={first.media_url}
              url={url}
              label={`Play the video by ${post.author}`}
              onExpired={() => void renew(first.media_url)}
              onMeasured={(r, s) => { setRatio(r); setSeconds(s); }}
              onPlay={() => setViewing(true)}
            />
          ) : (
            <Picture source={first.media_url} url={url} fit="contain" alt={`Photo${items.length > 1 ? ` 1 of ${items.length}` : ''} posted by ${post.author}`} onExpired={() => renew(first.media_url)} onOpen={() => setViewing(true)} />
          )}
          {items.length > 1 && (
            <>
              <span className="share-card-badge"><Images size={14} aria-hidden="true" />1/{items.length}</span>
              <span className="post-carousel-dots" aria-hidden="true">{items.slice(0, 6).map((m, i) => <i key={m.media_url} className={i ? undefined : 'is-on'} />)}</span>
            </>
          )}
        </div>
      )}
      {!first && post.code_snippet && <pre className="share-card-code" aria-hidden="true">{post.code_snippet.split('\n').slice(0, 6).join('\n')}</pre>}
      {!first && !post.code_snippet && post.link_url && <span className="share-card-site"><Link2 size={15} aria-hidden="true" /><span>{post.link_url.replace(/^https?:\/\/(www\.)?/i, '')}</span></span>}
      <Details text={caption} action="View post" type={type} onOpen={open} />
      {viewing && <Gallery items={items} author={post.author} play={video} onClose={() => setViewing(false)} />}
    </article>
  );
}

export default function SharedPost({ id, place }: { id: string; place: ChatPlace }) {
  const post = useQuery({ queryKey: ['messaging-shared-post', id], queryFn: () => getSharedPost(id), staleTime: 5 * 60_000 });
  if (post.isPending) return <CardLoading />;
  if (post.isError && !post.data) return <Notice icon={<WifiOff size={20} />} title="This post did not load" text="Check your connection." onRetry={() => void post.refetch()} />;
  if (!post.data) return <Notice icon={<Newspaper size={20} />} title="Post unavailable" text="It was deleted, or it is not shared with you." />;
  return <PostCard post={post.data} place={place} />;
}
