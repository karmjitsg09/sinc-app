'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { getPostLikers } from '../lib/postInteractionService';
import Dialog from './moderation/Dialog';
import PersonRow, { PersonRowsLoading } from './post/PersonRow';

export interface PostLikersModalProps {
  postId: string;
  onClose: () => void;
  onNavigateToProfile?: (user: { id: string; name: string }) => void;
}

export default function PostLikersModal({ postId, onClose, onNavigateToProfile }: PostLikersModalProps) {
  const { data, isPending, isError, refetch } = useQuery({ queryKey: ['post-likers', postId], queryFn: () => getPostLikers(postId), staleTime: 0 });
  return (
    <Dialog open onClose={onClose} title="Likes">
      {isPending ? (
        <PersonRowsLoading />
      ) : isError ? (
        <p className="comments-note" role="alert">This list could not be loaded. <button type="button" className="comment-act" onClick={() => void refetch()}>Try again</button></p>
      ) : data.length === 0 ? (
        <p className="comments-note">No likes yet.</p>
      ) : (
        <ul className="person-list">
          {data.map((p) => (
            <PersonRow key={p.id} person={p} onOpen={onNavigateToProfile && (() => { onClose(); onNavigateToProfile(p); })} />
          ))}
        </ul>
      )}
    </Dialog>
  );
}
