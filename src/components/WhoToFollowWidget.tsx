import React, { useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../context/AuthContext';
import { isSupabaseConfigured } from '../lib/supabase';
import { useToast } from '../context/ToastContext';
import { WHO_TO_FOLLOW } from '../lib/cachedRead';
import { watchFollowChanges, getBatchFollowStatuses, removeFollow, sendFollowRequest, searchProfiles, type FollowInfo } from '../lib/socialService';
import { Users, UserPlus, Check, Clock } from 'lucide-react';
import VerifiedBadge from '@/components/common/VerifiedBadge';

export interface WhoToFollowUser {
  id: string;
  name?: string;
  avatar_url?: string | null;
  avatarUrl?: string | null;
  role?: string | null;
  bio?: string | null;
  [key: string]: any;
}

export interface WhoToFollowWidgetProps {
  onNavigateToProfile?: (user: WhoToFollowUser) => void;
}

interface Suggestions {
  users: WhoToFollowUser[];
  statuses: Record<string, Pick<FollowInfo, 'status'>>;
}

/** A few members, without anyone blocked in either direction, and how this member follows them. */
async function loadSuggestions(currentUserId: string): Promise<Suggestions> {
  const members = (await searchProfiles('', currentUserId, 12)).filter((p: any) => p.id !== currentUserId);
  const statuses = await getBatchFollowStatuses(currentUserId, members.map((p: any) => p.id));
  return { users: members.filter((p: any) => !statuses[p.id]?.isBlocked).slice(0, 4), statuses };
}

export default function WhoToFollowWidget({ onNavigateToProfile }: WhoToFollowWidgetProps) {
  const { user: currentUser } = useAuth();
  const currentUserId = currentUser?.id;
  const toast = useToast();
  const queryClient = useQueryClient();
  const queryKey = [...WHO_TO_FOLLOW, currentUserId];
  const { data } = useQuery({
    queryKey,
    queryFn: () => loadSuggestions(currentUserId!),
    enabled: Boolean(currentUserId) && isSupabaseConfigured,
    staleTime: 10 * 60_000
  });
  React.useEffect(() => {
    if (!currentUserId) return;
    return watchFollowChanges('suggestions:' + currentUserId, () => {
      void queryClient.invalidateQueries({ queryKey: [...WHO_TO_FOLLOW, currentUserId] });
    });
  }, [currentUserId, queryClient]);
  const recommendedUsers = data?.users || [];
  const followStatuses = data?.statuses || {};
  const sending = useRef(new Set<string>());

  // Shown at once and reconciled with the server's actual accepted/pending status.
  const handleFollowClick = async (e: React.MouseEvent, targetUser: WhoToFollowUser) => {
    e.stopPropagation();
    if (!currentUserId || sending.current.has(targetUser.id)) return;
    const show = (status: FollowInfo['status']) =>
      queryClient.setQueryData<Suggestions>(queryKey, (old) => old && { ...old, statuses: { ...old.statuses, [targetUser.id]: { status } } });

    const previous = followStatuses[targetUser.id]?.status || 'none';
    sending.current.add(targetUser.id);
    if (previous === 'accepted' || previous === 'pending_sent') {
      show('none');
      const res = await removeFollow(currentUserId, targetUser.id);
      if (!res?.success) {
        show(previous);
        toast.error(res?.error || 'Could not update follow status. Please try again.');
      }
    } else {
      show(targetUser.is_private ? 'pending_sent' : 'accepted');
      const res = await sendFollowRequest(currentUserId, targetUser.id);
      if (!res?.success) {
        show(previous);
        toast.error(res?.error || 'Could not update follow status. Please try again.');
      } else {
        show(res.status === 'accepted' ? 'accepted' : 'pending_sent');
      }
    }
    sending.current.delete(targetUser.id);
  };

  const getInitials = (name?: string) => {
    if (!name) return 'U';
    return name
      .split(' ')
      .filter(Boolean)
      .map((n) => n[0])
      .join('')
      .substring(0, 2)
      .toUpperCase();
  };

  if (recommendedUsers.length === 0) return null;

  return (
    <div className="right-widget-card who-to-follow-widget">
      <div className="widget-header">
        <div className="widget-header-title">
          <Users size={17} className="widget-icon text-blue" />
          <h3>Who to Follow</h3>
        </div>
      </div>

      <div className="recommended-users-list">
        {recommendedUsers.map((recUser) => {
          const status = followStatuses[recUser.id]?.status || 'none';
          const isPending = status === 'pending_sent';
          const isFollowing = status === 'accepted';
          const initials = getInitials(recUser.name);

          return (
            <div
              key={recUser.id}
              className="recommended-user-row"
              onClick={() => onNavigateToProfile && onNavigateToProfile(recUser)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onNavigateToProfile && onNavigateToProfile(recUser);
              }}
            >
              <div className="rec-user-avatar">
                {recUser.avatar_url || recUser.avatarUrl ? (
                  <img src={(recUser.avatar_url || recUser.avatarUrl) ?? undefined} loading="lazy" decoding="async" alt={recUser.name || 'User'} className="avatar-img" />
                ) : (
                  <span className="avatar-initials">{initials}</span>
                )}
              </div>

              <div className="rec-user-meta">
                <span className="rec-user-name">{recUser.name} <VerifiedBadge userId={recUser.id} size={14} /></span>
                <span className="rec-user-role">{recUser.role || recUser.bio || 'Member'}</span>
              </div>

              <button
                type="button"
                className={`rec-follow-btn ${isFollowing ? 'following' : ''} ${isPending ? 'pending' : ''}`}
                onClick={(e) => handleFollowClick(e, recUser)}
                title={isFollowing ? 'Unfollow' : isPending ? 'Cancel follow request' : 'Follow'}
              >
                {isFollowing ? (
                  <>
                    <Check size={13} />
                    <span>Following</span>
                  </>
                ) : isPending ? (
                  <>
                    <Clock size={13} />
                    <span>Requested</span>
                  </>
                ) : (
                  <>
                    <UserPlus size={13} />
                    <span>Follow</span>
                  </>
                )}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
