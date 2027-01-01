'use client';

import React, { lazy, Suspense, useCallback, useMemo, useRef, useState } from 'react';
import { MessagesSquare } from 'lucide-react';
import { chatErrorText, type ChatConversation, type ChatMessage } from '@sinc/shared';
import { useAuth } from '../context/AuthContext';
import { ChatContext, type ChatContextValue, type ChatPlace } from '../messaging/ChatContext';
import { getChatClient } from '../messaging/services/chatClient';
import { useConversations } from '../messaging/hooks/useConversations';
import { useConversation } from '../messaging/hooks/useChat';
import ConversationList from '../messaging/components/ConversationList';
import ChatRoom, { type JumpTarget } from '../messaging/components/ChatRoom';
import InfoPanel from '../messaging/components/InfoPanel';
import { NewChatDialog } from '../messaging/components/Dialogs';
import type { UpdateRecord } from '../lib/updatesService';

const UpdateStoryViewer = lazy(() => import('./UpdateStoryViewer'));

/** Where a post or profile was opened from. This page is gone while it is shown, so it is kept outside. */
let cameFrom: ChatPlace | null = null;

export interface MessagesPageProps {
  conversationId: string | null;
  onOpenConversation: (id: string | null) => void;
  onNavigateToProfile: (user: { id: string }) => void;
  onNavigateToPostView: (postId: string) => void;
}

interface OpenChatProps {
  id: string;
  conversations: ChatConversation[];
  me: string;
  jump: JumpTarget | null;
  onJumped: () => void;
  onBack: () => void;
}

function OpenChat({ id, conversations, me, jump, onJumped, onBack }: OpenChatProps) {
  const [infoOpen, setInfoOpen] = useState(false);
  const { conversation, loading, failed, retry } = useConversation(me, id, conversations);
  if (!conversation) {
    return (
      <section className="chat-room" aria-label="Conversation">
        <div className="chat-empty">
          {loading ? <span className="chat-spinner" role="status" aria-label="Loading conversation" /> : (
            <>
              <h2>{failed ? 'This conversation did not load' : 'This conversation is not available'}</h2>
              <p>{failed ? 'Check your connection and try again.' : 'It may have been removed, or you are no longer part of it.'}</p>
              <button type="button" className="sinc-btn sinc-btn-primary" onClick={failed ? () => void retry() : onBack}>{failed ? 'Try again' : 'Back to messages'}</button>
            </>
          )}
        </div>
      </section>
    );
  }
  return (
    <>
      <ChatRoom conversation={conversation} conversations={conversations} jump={jump} onJumped={onJumped} onBack={onBack} infoOpen={infoOpen} onToggleInfo={() => setInfoOpen((v) => !v)} />
      {infoOpen && <InfoPanel conversation={conversation} conversations={conversations} onClose={() => setInfoOpen(false)} />}
    </>
  );
}

export default function MessagesPage({ conversationId, onOpenConversation, onNavigateToProfile, onNavigateToPostView }: MessagesPageProps) {
  const { user } = useAuth();
  const me = user?.id;
  const { conversations, loading, error, retry } = useConversations(me);
  const [composing, setComposing] = useState(false);
  const [jump, setJump] = useState<ChatPlace | null>(() => (cameFrom?.conversationId === conversationId ? cameFrom : null));
  React.useEffect(() => {
    cameFrom = null;
  }, []);
  const [story, setStory] = useState<UpdateRecord | null>(null);
  const storyGroup = useMemo(() => story && { user: story.profile, updates: [story] }, [story]);
  // Chats opened from the list go back through history, so the browser's Back button never loops.
  const cameFromList = useRef(false);

  // The shell passes new callbacks on every render; the chat only needs the latest ones.
  const actions = useRef({ onOpenConversation, onNavigateToProfile, onNavigateToPostView, conversationId });
  React.useEffect(() => {
    actions.current = { onOpenConversation, onNavigateToProfile, onNavigateToPostView, conversationId };
  });
  const open = useCallback((id: string | null) => {
    if (id === actions.current.conversationId) return;
    cameFromList.current = !!id && !actions.current.conversationId;
    actions.current.onOpenConversation(id);
  }, []);
  const back = useCallback(() => {
    if (cameFromList.current) {
      cameFromList.current = false;
      window.history.back();
    } else open(null);
  }, [open]);

  const openProfile = useCallback((p: { id: string }, from?: ChatPlace) => {
    cameFrom = from ?? null;
    actions.current.onNavigateToProfile(p);
  }, []);
  const openPost = useCallback((id: string, from?: ChatPlace) => {
    cameFrom = from ?? null;
    actions.current.onNavigateToPostView(id);
  }, []);

  // iOS keeps the page full height behind the keyboard, so make room for it here.
  const root = useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const fit = () => {
      const covered = viewport.scale > 1.01 ? 0 : Math.max(0, window.innerHeight - viewport.height);
      root.current?.style.setProperty('--chat-keyboard', `${covered > 80 ? covered : 0}px`);
      if (covered > 80) window.scrollTo(0, 0);
    };
    viewport.addEventListener('resize', fit);
    return () => viewport.removeEventListener('resize', fit);
  }, []);

  const context = useMemo<ChatContextValue | null>(() => me ? {
    me,
    client: getChatClient(me),
    openConversation: open,
    openProfile,
    openPost,
    openStory: setStory,
  } : null, [me, open, openProfile, openPost]);
  const onJumped = useCallback(() => setJump(null), []);
  const openMessage = (m: ChatMessage) => {
    setJump({ id: m.id, createdAt: m.created_at, conversationId: m.conversation_id });
    open(m.conversation_id);
  };

  if (!user || !context) return null;
  return (
    <ChatContext.Provider value={context}>
      <div ref={root} className="messaging-desktop-container chat-app" data-view={conversationId ? 'chat' : 'list'}>
        <ConversationList
          conversations={conversations}
          loading={loading}
          error={error}
          onRetry={() => void retry()}
          activeId={conversationId}
          onOpen={open}
          onOpenMessage={openMessage}
          onNewChat={() => setComposing(true)}
          user={{ id: user.id, name: user.name || user.username || 'You', avatarUrl: user.avatarUrl ?? user.avatar_url }}
        />
        {conversationId ? (
          <OpenChat key={conversationId} id={conversationId} me={context.me} conversations={conversations} jump={jump?.conversationId === conversationId ? jump : null} onJumped={onJumped} onBack={back} />
        ) : (
          <section className="chat-room chat-welcome" aria-label="No conversation selected">
            <div className="chat-empty">
              <MessagesSquare size={44} strokeWidth={1.5} aria-hidden="true" />
              <h2>{error && !conversations.length ? 'Messages did not load' : 'Your messages'}</h2>
              <p>{error && !conversations.length ? chatErrorText(error) : 'Pick a conversation, or start a new one.'}</p>
              <button type="button" className="sinc-btn sinc-btn-primary" onClick={() => setComposing(true)}>Start a conversation</button>
            </div>
          </section>
        )}
      </div>
      {storyGroup && <Suspense fallback={null}><UpdateStoryViewer initialGroup={storyGroup} onClose={() => setStory(null)} /></Suspense>}
      {composing && <NewChatDialog conversations={conversations} onClose={() => setComposing(false)} />}
    </ChatContext.Provider>
  );
}
