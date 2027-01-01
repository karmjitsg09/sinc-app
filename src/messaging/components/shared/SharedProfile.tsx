'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { UserX, WifiOff } from 'lucide-react';
import VerifiedBadge from '@/components/common/VerifiedBadge';
import { getSharedProfile } from '@/lib/profileCardService';
import { useChatContext, type ChatPlace } from '../../ChatContext';
import ChatAvatar from '../ChatAvatar';
import { CardLoading, Notice } from './parts';

export default function SharedProfile({ id, place }: { id: string; place: ChatPlace }) {
  const { openProfile } = useChatContext();
  const profile = useQuery({ queryKey: ['messaging-shared-profile', id], queryFn: () => getSharedProfile(id), staleTime: 5 * 60_000 });
  if (profile.isPending) return <CardLoading />;
  if (profile.isError && !profile.data) return <Notice icon={<WifiOff size={20} />} title="This profile did not load" text="Check your connection." onRetry={() => void profile.refetch()} />;
  const p = profile.data;
  if (!p) return <Notice icon={<UserX size={20} />} title="Profile unavailable" text="This account was deleted, or you cannot see it." />;
  return (
    <button type="button" className="share-card is-profile" onClick={() => openProfile({ id }, place)} aria-label={`Open the profile of ${p.name}`}>
      <ChatAvatar name={p.name} url={p.avatar_url} size={76} />
      <strong><span>{p.name}</span><VerifiedBadge userId={id} size={16} /></strong>
      <small>@{p.username}</small>
      {p.role && p.role !== 'Member' && <span className="share-card-role">{p.role}</span>}
      <span className="share-card-pill" aria-hidden="true">View profile</span>
    </button>
  );
}
