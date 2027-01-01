'use client';

import React, { useState } from 'react';
import { Code, Image as ImageIcon, Video } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { FormattedPost } from '../lib/postService';
import { useMediaQuery } from '../lib/useMediaQuery';
import ChatAvatar from '../messaging/components/ChatAvatar';
import PostComposer from './post/PostComposer';

interface Props {
  initialTopic: string;
  onPublished: (post: FormattedPost) => void;
  /** Phones write on a page of their own, where the keyboard leaves enough room. */
  onOpenCreatePost?: (type: string) => void;
}

/** The invitation to post at the top of the feed. On a wide screen it opens in place. */
export default function QuickPostComposer({ initialTopic, onPublished, onOpenCreatePost }: Props) {
  const { user } = useAuth();
  const wide = useMediaQuery('(min-width: 768px)');
  const [open, setOpen] = useState<string | null>(null);
  const start = (type: string) => (wide ? setOpen(type) : onOpenCreatePost?.(type));

  if (open) {
    return (
      <section className="composer-card" aria-label="Create a post">
        <PostComposer initialTopic={initialTopic} initialMediaType={open} autoFocus onCancel={() => setOpen(null)} onPublished={(post) => { setOpen(null); onPublished(post); }} />
      </section>
    );
  }
  return (
    <section className="composer-card composer-prompt" aria-label="Create a post">
      <ChatAvatar name={user?.name || ''} url={user?.avatar_url || user?.avatarUrl} size={44} />
      <button type="button" className="composer-prompt-text" onClick={() => start('none')}>What's on your mind?</button>
      <div className="composer-tools">
        <button type="button" onClick={() => start('image')} aria-label="Post a photo" title="Photo"><ImageIcon size={20} aria-hidden="true" /></button>
        <button type="button" onClick={() => start('video')} aria-label="Post a video" title="Video"><Video size={20} aria-hidden="true" /></button>
        <button type="button" onClick={() => start('code')} aria-label="Post code" title="Code"><Code size={20} aria-hidden="true" /></button>
      </div>
    </section>
  );
}
