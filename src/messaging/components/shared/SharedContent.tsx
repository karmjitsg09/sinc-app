import React from 'react';
import type { SharedRef } from '@sinc/shared';
import type { ChatPlace } from '../../ChatContext';
import SharedPost from './SharedPost';
import SharedProfile from './SharedProfile';
import SharedStory from './SharedStory';

/** A post, story or profile inside a message, each with its own look. */
export default function SharedContent({ item, place }: { item: SharedRef; place: ChatPlace }) {
  if (item.kind === 'post') return <SharedPost id={item.id} place={place} />;
  if (item.kind === 'story') return <SharedStory id={item.id} until={item.until} place={place} />;
  return <SharedProfile id={item.id} place={place} />;
}
