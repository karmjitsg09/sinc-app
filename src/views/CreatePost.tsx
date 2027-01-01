import React from 'react';
import PostComposer from '../components/post/PostComposer';
import type { FormattedPost } from '../lib/postService';

export interface CreatePostProps {
  onBack: () => void;
  onPostCreated: (newPost: FormattedPost) => void;
  initialDomain?: string;
  initialMediaType?: 'image' | 'video' | 'link' | 'code' | 'none' | string;
}

/** The composer on a page of its own: on phones, from the menu, and from a profile. */
export default function CreatePost({ onBack, onPostCreated, initialDomain = 'tech', initialMediaType = 'none' }: CreatePostProps) {
  return (
    <div className="post-page">
      <h1 className="post-page-title">Create post</h1>
      <section className="composer-card">
        <PostComposer initialTopic={initialDomain} initialMediaType={initialMediaType} onPublished={onPostCreated} onCancel={onBack} autoFocus />
      </section>
    </div>
  );
}
