import React, { useState, useEffect } from 'react';
import { watchFollowChanges, getBatchFollowStatuses, removeFollow, sendFollowRequest, respondToFollowRequest } from '../lib/socialService';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import VerifiedBadge from '@/components/common/VerifiedBadge';

export interface SearchProfileUser {
  id: string;
  name: string;
  username?: string;
  avatarUrl?: string | null;
  role?: string;
  profession?: string;
  skills?: string[];
  [key: string]: any;
}

export interface ProfileSearchResultsProps {
  users?: SearchProfileUser[];
  onSelectProfile?: (user: SearchProfileUser) => void;
  currentUserId?: string;
}

export default function ProfileSearchResults({
  users = [],
  onSelectProfile,
  currentUserId
}: ProfileSearchResultsProps) {
  const { user: currentUser } = useAuth();
  const toast = useToast();
  const activeUserId = currentUser?.id || currentUserId;

  const [followStatuses, setFollowStatuses] = useState<Record<string, any>>({});
  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({});
  const userIds = users.map((u) => u.id).join(',');

  useEffect(() => {
    if (!activeUserId || !userIds) return;
    let sequence = 0;
    const refresh = () => {
      const ticket = ++sequence;
      void getBatchFollowStatuses(activeUserId, userIds.split(',')).then((statuses) => {
        if (ticket === sequence) setFollowStatuses(statuses);
      });
    };
    refresh();
    const stop = watchFollowChanges('search:' + activeUserId, refresh);
    return () => {
      ++sequence;
      stop();
    };
  }, [userIds, activeUserId]);

  // Shown at once. If it could not be saved, the button goes back with a message.
  const handleFollowAction = async (e: React.MouseEvent, targetUser: SearchProfileUser) => {
    e.stopPropagation();
    if (!activeUserId || busyIds[targetUser.id]) return;
    const currentInfo = followStatuses[targetUser.id] || { status: 'none' };
    const show = (info: any) => setFollowStatuses((prev) => ({ ...prev, [targetUser.id]: info }));
    setBusyIds((prev) => ({ ...prev, [targetUser.id]: true }));

    try {
      if (currentInfo.status === 'none') {
        // Optimistically show the expected state when account privacy is known; always reconcile with backend.
        if (targetUser.is_private === false) show({ ...currentInfo, status: 'accepted' });
        else if (targetUser.is_private === true) show({ ...currentInfo, status: 'pending_sent' });
        const res = await sendFollowRequest(activeUserId, targetUser.id);
        if (!res?.success) {
          show(currentInfo);
          toast.error(res?.error || 'Could not update follow status. Please try again.');
        } else {
          show({
            ...currentInfo,
            status: res.status === 'accepted' ? 'accepted' : 'pending_sent',
            request: res.request || currentInfo.request
          });
        }
      } else if (currentInfo.status === 'accepted' || currentInfo.status === 'pending_sent') {
        const nextInfo = {
          ...currentInfo,
          status: currentInfo.incomingRequest ? 'pending_received' : 'none',
          request: currentInfo.incomingRequest || null
        };
        show(nextInfo);
        const res = await removeFollow(activeUserId, targetUser.id);
        if (!res?.success) {
          show(currentInfo);
          toast.error(res?.error || 'Could not update follow status. Please try again.');
        }
      } else if (currentInfo.status === 'pending_received') {
        show({ ...currentInfo, status: 'none', followsMe: true, incomingRequest: null, request: null });
        const res = await respondToFollowRequest(currentInfo.incomingRequest?.id || currentInfo.request?.id, activeUserId, targetUser.id, 'accepted');
        if (!res?.success) {
          show(currentInfo);
          toast.error(res?.error || 'Could not accept the follow request. Please try again.');
        }
      }
    } finally {
      setBusyIds((prev) => ({ ...prev, [targetUser.id]: false }));
    }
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

  return (
    <div className="search-results-list">
      {users.map((user) => {
        const initials = getInitials(user.name);
        const followInfo = followStatuses[user.id] || { status: 'none' };
        const status = followInfo.status;

        return (
          <div
            key={user.id}
            className="search-card-item profile-result-item"
            style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '16px' }}
            onClick={() => onSelectProfile && onSelectProfile(user)}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px', width: '100%' }}>
              <div className="profile-item-avatar">
                {user.avatarUrl ? (
                  <img src={user.avatarUrl} loading="lazy" decoding="async" alt={user.name} />
                ) : (
                  <span>{initials}</span>
                )}
              </div>
              <div className="profile-item-info" style={{ flex: 1 }}>
                <div className="profile-item-header">
                  <span className="profile-item-name">
                    {user.name} <VerifiedBadge userId={user.id} />
                  </span>
                  <span className="profile-item-username">@{user.username || user.name.toLowerCase().replace(/\s+/g, '')}</span>
                </div>
                <span className="profile-item-role">{user.role || user.profession}</span>
              </div>
            </div>

            {user.skills && user.skills.length > 0 && (
              <div className="profile-item-skills" style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                {user.skills.slice(0, 3).map((skill, idx) => (
                  <span key={idx} className="skill-pill">
                    {skill}
                  </span>
                ))}
              </div>
            )}

            {/* Action buttons row */}
            <div
              className="profile-card-actions"
              style={{
                display: 'flex',
                gap: '10px',
                marginTop: '4px',
                width: '100%'
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                className="profile-btn-primary"
                style={{ flex: 1, padding: '8px 12px', fontSize: '13px' }}
                onClick={() => onSelectProfile && onSelectProfile(user)}
              >
                View Profile
              </button>

              {status !== 'self' && (
                <button
                  type="button"
                  className={
                    status === 'accepted'
                      ? 'profile-btn-secondary'
                      : status === 'pending_sent'
                      ? 'profile-btn-secondary'
                      : 'profile-btn-primary'
                  }
                  style={{
                    flex: 1,
                    padding: '8px 12px',
                    fontSize: '13px',
                    backgroundColor:
                      status === 'accepted'
                        ? 'var(--sinc-border)'
                        : status === 'pending_sent'
                        ? 'var(--sinc-border-strong)'
                        : undefined,
                    color:
                      status === 'accepted' || status === 'pending_sent'
                        ? 'var(--text-secondary)'
                        : undefined
                  }}
                  disabled={Boolean(busyIds[user.id])}
                  title={
                    status === 'accepted'
                      ? 'Unfollow'
                      : status === 'pending_sent'
                      ? 'Cancel follow request'
                      : status === 'pending_received'
                      ? 'Accept follow request'
                      : 'Follow'
                  }
                  onClick={(e) => handleFollowAction(e, user)}
                >
                  {status === 'accepted'
                    ? 'Following'
                    : status === 'pending_sent'
                    ? 'Requested'
                    : status === 'pending_received'
                    ? 'Accept'
                    : 'Follow'}
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
