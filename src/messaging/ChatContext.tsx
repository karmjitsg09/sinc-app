'use client';

import { createContext, useContext } from 'react';
import type { ChatClient } from '@sinc/shared';
import type { UpdateRecord } from '../lib/updatesService';

/** The message something was opened from, so coming back leads to it. */
export interface ChatPlace {
  id: string;
  createdAt: string;
  conversationId: string;
}

export interface ChatContextValue {
  me: string;
  client: ChatClient<File>;
  openConversation: (id: string | null) => void;
  openProfile: (user: { id: string }, from?: ChatPlace) => void;
  openPost: (postId: string, from?: ChatPlace) => void;
  openStory: (story: UpdateRecord) => void;
}

export const ChatContext = createContext<ChatContextValue | null>(null);

export function useChatContext(): ChatContextValue {
  const ctx = useContext(ChatContext);
  if (!ctx) throw new Error('useChatContext must be used inside the messages page');
  return ctx;
}
