'use client';

import React, { lazy, Suspense, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getSharedStory } from '../lib/updatesService';
import Dialog from './moderation/Dialog';

const UpdateStoryViewer = lazy(() => import('../views/UpdateStoryViewer'));

/** The story behind a /story/… address. */
export default function LinkedStory({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: story, isPending, isError, refetch } = useQuery({ queryKey: ['messaging-shared-story', id], queryFn: () => getSharedStory(id) });
  const group = useMemo(() => story && { user: story.profile, updates: [story] }, [story]);
  if (isPending) return null;
  if (group) return <Suspense fallback={null}><UpdateStoryViewer initialGroup={group} onClose={onClose} /></Suspense>;
  return (
    <Dialog
      open
      onClose={onClose}
      title={isError ? 'This update did not load' : 'This update is not available'}
      footer={<button type="button" className="sinc-btn sinc-btn-primary" onClick={() => (isError ? void refetch() : onClose())}>{isError ? 'Try again' : 'Back to SINC'}</button>}
    >
      <p className="sinc-dialog-text">{isError ? 'Check your connection and try again.' : 'Updates can be seen for 24 hours. It may have ended, been deleted, or not be shared with you.'}</p>
    </Dialog>
  );
}
