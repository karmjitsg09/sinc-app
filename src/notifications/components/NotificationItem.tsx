import { canAnswerFollow } from '../../lib/followStatus';
import React, { useState, useEffect } from 'react';
import { respondToFollowRequest } from '../../lib/socialService';
import { rejectAndBlockUser } from '../../lib/blockService';
import RejectFollowRequestModal from '../../components/RejectFollowRequestModal';
import { showToastError } from '../../context/ToastContext';
import { SincNotification } from '../hooks/useNotifications';
import {
  User,
  UserPlus,
  Check,
  X,
  MessageSquare,
  Heart,
  AtSign,
  Bell
} from 'lucide-react';
import VerifiedBadge from '@/components/common/VerifiedBadge';

export interface NotificationItemProps {
  notification: SincNotification;
  onSelectNotification?: (notification: SincNotification) => void;
  currentUserId?: string | null;
}

export default function NotificationItem({
  notification,
  onSelectNotification,
  currentUserId
}: NotificationItemProps) {
  const [requestState, setRequestState] = useState<string | null>(
    notification.followRequestStatus || null
  ); // null | 'accepted' | 'rejected' | 'pending'
  const [loading, setLoading] = useState<boolean>(false);
  const [showRejectModal, setShowRejectModal] = useState<boolean>(false);

  useEffect(() => {
    if (notification.followRequestStatus) {
      setRequestState(notification.followRequestStatus);
    }
  }, [notification.followRequestStatus]);

  const actor = notification.actor || { id: notification.actor_id || 'unknown', name: 'User', username: 'user' };
  const actorAvatar = actor.avatar_url || (actor as any).avatarUrl;
  const initials = (actor.name || actor.username || 'U')
    .split(' ')
    .filter(Boolean)
    .map((n) => n[0])
    .join('')
    .substring(0, 2)
    .toUpperCase();

  const isFollowRequest = notification.type === 'follow_request';

  const handleViewProfile = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onSelectNotification) {
      onSelectNotification({ ...notification, type: 'view_profile' });
    }
  };

  // The answer shows at once. If it could not be saved, the buttons come back with a message.
  const answer = async (state: 'accepted' | 'rejected', save: (requestId: string | null) => Promise<any>, failed: string) => {
    if (loading) return;
    const previous = requestState;
    setLoading(true);
    setRequestState(state);
    try {
      const res = await save(notification.entity_id || notification.id || null);
      if (!res?.success) throw new Error(res?.error);
    } catch (err) {
      console.error('[NotificationItem] Follow request answer failed:', err);
      setRequestState(previous);
      showToastError(failed);
    } finally {
      setLoading(false);
    }
  };

  const handleAccept = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (requestState === 'accepted') return;
    void answer(
      'accepted',
      (requestId) => respondToFollowRequest(requestId, currentUserId, actor.id, 'accepted'),
      'Could not accept the follow request. Please try again.'
    );
  };

  const handleOpenRejectModal = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (loading || requestState === 'rejected') return;
    setShowRejectModal(true);
  };

  const handleRejectOnly = () => {
    void answer(
      'rejected',
      (requestId) => respondToFollowRequest(requestId, currentUserId, actor.id, 'rejected'),
      'Could not decline the follow request. Please try again.'
    );
  };

  const handleRejectAndBlock = () => {
    void answer(
      'rejected',
      (requestId) => rejectAndBlockUser(actor.id, requestId, currentUserId),
      'Could not block this member. Please try again.'
    );
  };

  const formatTimeAgo = (isoString?: string) => {
    if (!isoString) return 'Just now';
    const diffMs = Date.now() - new Date(isoString).getTime();
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h`;
    const days = Math.floor(hours / 24);
    return `${days}d`;
  };

  const renderTypeIcon = () => {
    switch (notification.type) {
      case 'follow_request':
      case 'follow_accepted':
      case 'new_follower':
        return <UserPlus size={12} className="text-blue" />;
      case 'post_like':
        return <Heart size={12} className="text-red" fill="currentColor" />;
      case 'post_comment':
      case 'comment_reply':
        return <MessageSquare size={12} className="text-blue" />;
      case 'mention':
        return <AtSign size={12} className="text-purple" />;
      default:
        return <Bell size={12} className="text-blue" />;
    }
  };

  return (
    <div
      className={`notification-item-row ${!notification.is_read ? 'unread' : ''}`}
      onClick={() => onSelectNotification && onSelectNotification(notification)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelectNotification && onSelectNotification(notification);
        }
      }}
      aria-label={`Notification from ${actor.name || actor.username || 'User'}: ${notification.message}`}
    >
      {/* 1. Left: Avatar Column */}
      <div className="notif-avatar-col">
        <div className="notif-avatar">
          {actorAvatar ? (
            <img src={actorAvatar} loading="lazy" decoding="async" alt={actor.name || actor.username} className="avatar-img" />
          ) : (
            <span className="avatar-initials">{initials}</span>
          )}
        </div>
        <span className={`notif-type-badge ${notification.type}`} title={notification.type}>
          {renderTypeIcon()}
        </span>
      </div>

      {/* 2. Center: Metadata & Message Column */}
      <div className="notif-center-col">
        <div className="notif-header-line">
          <div className="notif-actor-meta">
            <span className="actor-name" title={actor.name || actor.username}>
              {actor.name || actor.username || 'User'} <VerifiedBadge userId={actor.id} size={14} />
            </span>
            {actor.username && (
              <span className="actor-handle">@{actor.username}</span>
            )}
          </div>

          <div className="notif-timestamp-wrapper">
            {!notification.is_read && <span className="notif-unread-dot" title="Unread" />}
            <span className="notif-time-ago">{formatTimeAgo(notification.created_at)}</span>
          </div>
        </div>

        <p className="notif-body-message">{notification.message}</p>
      </div>

      {/* 3. Right: Follow Request Action Buttons */}
      {isFollowRequest && notification.followRequestStatus && (
        <div className="notif-actions-col notif-action-row" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            className="notif-action-btn notif-sub-btn notif-profile-btn"
            onClick={handleViewProfile}
            title="View Profile"
          >
            <User size={13} />
            <span>View Profile</span>
          </button>

          {requestState === 'accepted' ? (
            <span className="notif-status-badge accepted">
              <Check size={13} strokeWidth={2.5} />
              <span>Accepted</span>
            </span>
          ) : requestState === 'rejected' ? (
            <span className="notif-status-badge rejected">
              <X size={13} strokeWidth={2.5} />
              <span>Declined</span>
            </span>
          ) : canAnswerFollow(notification.type, notification.followRequestStatus, requestState) && (
            <>
              <button
                type="button"
                className="notif-action-btn notif-sub-btn notif-accept-btn"
                onClick={handleAccept}
                disabled={loading}
                title="Accept follow request"
              >
                {loading ? (
                  <span className="notif-btn-spinner" />
                ) : (
                  <Check size={13} strokeWidth={2.5} />
                )}
                <span>{loading ? 'Processing...' : 'Accept'}</span>
              </button>

              <button
                type="button"
                id="reject-notification-btn"
                className="notif-action-btn notif-sub-btn notif-decline-btn"
                onClick={handleOpenRejectModal}
                disabled={loading}
                title="Decline follow request"
              >
                <X size={13} strokeWidth={2.5} />
                <span>Decline</span>
              </button>
            </>
          )}
        </div>
      )}

      {/* Reject & Block Confirmation Modal */}
      <RejectFollowRequestModal
        isOpen={showRejectModal}
        targetUser={actor}
        onClose={() => setShowRejectModal(false)}
        onRejectOnly={handleRejectOnly}
        onRejectAndBlock={handleRejectAndBlock}
        loading={loading}
      />
    </div>
  );
}
