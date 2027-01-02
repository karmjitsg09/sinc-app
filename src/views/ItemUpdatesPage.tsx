import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { getUpdates, deleteUpdate, subscribeToUpdates, ProfileItemUpdate } from '../lib/profileItemUpdateService';
import { extractItemDetails, ITEM_TYPE_ICONS, shareUpdateToFeed } from '../lib/profileItemPostService';
import { useCommunityTermsGate } from '../components/moderation/useCommunityTermsGate';
import Dialog from '../components/moderation/Dialog';
import TopicPicker, { TOPIC_NEEDED } from '../components/topics/TopicPicker';
import ProfileItemUpdateModal from '../components/profile/ProfileItemUpdateModal';
import { EntryCardsLoading } from '../components/common/Skeletons';
import { useSaveId } from '../lib/saveOnce';

export interface ItemUpdatesPageProps {
  itemType: string;
  itemId: string;
  item: any;
  onBack?: () => void;
  onNavigateToPostView?: (postId: string) => void;
}

function formatUpdateDate(dateString: string) {
  if (!dateString) return '';
  const d = new Date(dateString);
  if (isNaN(d.getTime())) return dateString;
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
}

function getStatusBadgeStyle(status: string) {
  switch (status) {
    case 'Completed':
      return { backgroundColor: 'var(--sinc-success-surface)', color: 'var(--sinc-success)', border: '1px solid var(--success-border)' };
    case 'In Progress':
      return { backgroundColor: 'var(--sinc-brand-surface)', color: 'var(--text-link)', border: '1px solid var(--brand-border)' };
    case 'Planned':
      return { backgroundColor: 'var(--sinc-warning-surface)', color: 'var(--sinc-warning)', border: '1px solid var(--warning-border)' };
    case 'Updated':
      return { backgroundColor: 'var(--accent-surface)', color: 'var(--text-accent)', border: '1px solid var(--accent-border)' };
    default:
      return { backgroundColor: 'var(--bg-surface-secondary)', color: 'var(--text-secondary)', border: '1px solid var(--border-color)' };
  }
}

export default function ItemUpdatesPage({
  itemType,
  itemId,
  item,
  onBack,
  onNavigateToPostView
}: ItemUpdatesPageProps) {
  const { user: currentUser } = useAuth();
  const toast = useToast();
  const [updates, setUpdates] = useState<ProfileItemUpdate[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [isUpdateModalOpen, setIsUpdateModalOpen] = useState(false);
  const [editingUpdate, setEditingUpdate] = useState<ProfileItemUpdate | null>(null);
  const [deletingUpdate, setDeletingUpdate] = useState<ProfileItemUpdate | null>(null);
  const [sharingUpdateId, setSharingUpdateId] = useState<string | null>(null);
  // The update waiting for a topic before it goes to the feed.
  const [toShare, setToShare] = useState<ProfileItemUpdate | null>(null);
  const [topic, setTopic] = useState('');
  const [topicOpen, setTopicOpen] = useState(true);
  const [topicError, setTopicError] = useState('');
  const [sharedSuccessId, setSharedSuccessId] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState('');

  const terms = useCommunityTermsGate();
  const details = extractItemDetails(itemType, item);
  const icon = ITEM_TYPE_ICONS[itemType] || '📌';

  const isOwner = currentUser?.id && item?.user_id && currentUser.id === item.user_id;

  const loadUpdates = useCallback(async () => {
    if (!itemType || !itemId) return;
    setLoading(true);
    setLoadFailed(false);
    try {
      const data = await getUpdates(itemType, itemId);
      setUpdates(data);
    } catch (err) {
      console.error('[ItemUpdatesPage] Load error:', err);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, [itemType, itemId]);

  useEffect(() => {
    loadUpdates();
    const unsub = subscribeToUpdates(() => {
      loadUpdates();
    });
    return () => {
      unsub();
    };
  }, [loadUpdates]);

  const handleDelete = async (update: ProfileItemUpdate) => {
    if (!currentUser?.id) return;
    const previous = updates;
    setDeletingUpdate(null);
    setUpdates((prev) => prev.filter((u) => u.id !== update.id));
    try {
      await deleteUpdate(update.id, currentUser.id, itemType, itemId);
      toast.success('Update deleted successfully.');
    } catch (err: any) {
      console.error('[ItemUpdatesPage] Failed to delete update:', err);
      setUpdates(previous);
      toast.error(err?.message || 'Failed to delete update.');
    }
  };

  const openShare = (update: ProfileItemUpdate) => {
    setTopic('');
    setTopicError('');
    setTopicOpen(true);
    setToShare(update);
  };

  const saveId = useSaveId();
  const handleShareUpdate = async (update: ProfileItemUpdate) => {
    if (!isOwner || sharingUpdateId || !currentUser?.id) return;
    if (!topic) {
      setTopicError(TOPIC_NEEDED);
      return setTopicOpen(true);
    }
    setToShare(null);
    setSharingUpdateId(update.id);
    try {
      if (!(await terms.ensureAccepted(currentUser.id))) {
        setSharingUpdateId(null);
        return;
      }
      await shareUpdateToFeed({
        id: saveId.for([update.id, topic]),
        userId: currentUser.id,
        update,
        itemType,
        item,
        domain: topic,
        caption: `Progress update on my ${itemType}: ${update.title || details.title}`
      });
      saveId.done();
      setSharedSuccessId(update.id);
      toast.success('Update shared to Feed successfully!');
      setTimeout(() => {
        setSharedSuccessId(null);
        setSharingUpdateId(null);
      }, 1500);
    } catch (err: any) {
      console.error('[ItemUpdatesPage] Failed to share update:', err);
      toast.error(err?.message || 'Failed to share update.');
      setSharingUpdateId(null);
    }
  };

  return (
    <div className="main-content item-updates-page">
      {terms.dialog}
      <Dialog
        open={!!toShare}
        onClose={() => setToShare(null)}
        title="Share to feed"
        description={toShare?.title || details.title}
        footer={
          <>
            <button type="button" className="sinc-btn sinc-btn-secondary" onClick={() => setToShare(null)}>Cancel</button>
            <button type="button" className="sinc-btn sinc-btn-primary" onClick={() => toShare && handleShareUpdate(toShare)}>Share</button>
          </>
        }
      >
        <TopicPicker
          value={topic}
          onChange={(id) => {
            setTopic(id);
            setTopicError('');
          }}
          open={topicOpen}
          onOpenChange={setTopicOpen}
          error={topicError}
        />
      </Dialog>
      <div
        className="content-card"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '20px',
          backgroundColor: 'var(--bg-card)',
          borderRadius: '20px',
          padding: '24px',
          border: '1.5px solid var(--border-app)',
          boxShadow: '0 4px 16px rgba(0, 0, 0, 0.04)'
        }}
      >
        {/* Navigation Bar */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1.5px solid var(--border-color)', paddingBottom: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button
              type="button"
              onClick={onBack}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '36px',
                height: '36px',
                borderRadius: '10px',
                backgroundColor: 'var(--sinc-brand-surface)',
                border: '1.5px solid var(--brand-border)',
                color: 'var(--text-primary)',
                cursor: 'pointer'
              }}
              title="Back"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="19" y1="12" x2="5" y2="12"></line>
                <polyline points="12 19 5 12 12 5"></polyline>
              </svg>
            </button>
            <div>
              <div style={{ fontSize: '11.5px', fontWeight: '700', textTransform: 'uppercase', color: 'var(--text-link)' }}>
                {icon} {itemType.toUpperCase()} UPDATES
              </div>
              <h2 style={{ margin: '2px 0 0 0', fontSize: '18px', fontWeight: '800', color: 'var(--text-main)' }}>
                {details.title}
              </h2>
            </div>
          </div>

          {isOwner && (
            <button
              type="button"
              onClick={() => {
                setEditingUpdate(null);
                setIsUpdateModalOpen(true);
              }}
              style={{
                padding: '8px 16px',
                borderRadius: '10px',
                backgroundColor: 'var(--sinc-brand)',
                color: '#ffffff',
                border: 'none',
                fontWeight: '700',
                fontSize: '13px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                boxShadow: '0 2px 8px rgba(37, 99, 235, 0.25)'
              }}
            >
              <span>➕</span>
              <span>Add Update</span>
            </button>
          )}
        </div>

        {/* Feedback Alert */}
        {feedbackMessage && (
          <div
            style={{
              padding: '10px 16px',
              backgroundColor: 'var(--sinc-success-surface)',
              border: '1px solid var(--success-border)',
              color: 'var(--sinc-success)',
              borderRadius: '10px',
              fontSize: '13px',
              fontWeight: '600'
            }}
          >
            {feedbackMessage}
          </div>
        )}

        {/* Timeline Content */}
        {loading ? (
          <EntryCardsLoading label="Loading updates" />
        ) : loadFailed ? (
          <div role="alert" style={{ textAlign: 'center', padding: '40px 16px', color: 'var(--text-muted)', fontSize: '13.5px' }}>
            The updates could not be loaded.{' '}
            <button type="button" className="sinc-inline-action" onClick={loadUpdates}>Try again</button>
          </div>
        ) : updates.length === 0 ? (
          <div
            style={{
              textAlign: 'center',
              padding: '40px 16px',
              backgroundColor: 'var(--bg-surface-secondary)',
              borderRadius: '14px',
              border: '1.5px dashed var(--sinc-border-strong)'
            }}
          >
            <div style={{ fontSize: '32px', marginBottom: '8px' }}>📝</div>
            <div style={{ fontSize: '14px', fontWeight: '700', color: 'var(--text-primary)', marginBottom: '4px' }}>
              No updates yet
            </div>
            <div style={{ fontSize: '12.5px', color: 'var(--text-muted)', maxWidth: '360px', margin: '0 auto 14px auto' }}>
              {isOwner
                ? 'Track progress, milestones, and breakthroughs for this record by adding your first update.'
                : 'No updates have been posted for this record yet.'}
            </div>
            {isOwner && (
              <button
                type="button"
                onClick={() => {
                  setEditingUpdate(null);
                  setIsUpdateModalOpen(true);
                }}
                style={{
                  padding: '8px 16px',
                  borderRadius: '10px',
                  backgroundColor: 'var(--sinc-brand-surface)',
                  border: '1.5px solid var(--brand-border)',
                  color: 'var(--text-link)',
                  fontWeight: '700',
                  fontSize: '13px',
                  cursor: 'pointer'
                }}
              >
                + Add First Update
              </button>
            )}
          </div>
        ) : (
          <div style={{ position: 'relative', paddingLeft: '24px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {/* Timeline vertical bar */}
            <div
              style={{
                position: 'absolute',
                left: '7px',
                top: '8px',
                bottom: '8px',
                width: '2px',
                backgroundColor: 'var(--sinc-border-strong)'
              }}
            />

            {updates.map((update) => {
              const badgeStyle = getStatusBadgeStyle(update.status);
              const isSharing = sharingUpdateId === update.id;
              const isShared = sharedSuccessId === update.id;

              return (
                <div key={update.id} style={{ position: 'relative' }}>
                  {/* Timeline dot */}
                  <div
                    style={{
                      position: 'absolute',
                      left: '-24px',
                      top: '12px',
                      width: '16px',
                      height: '16px',
                      borderRadius: '50%',
                      backgroundColor: 'var(--sinc-brand)',
                      border: '3px solid #ffffff',
                      boxShadow: '0 0 0 2px var(--brand-border)'
                    }}
                  />

                  {/* Update Card */}
                  <div
                    style={{
                      backgroundColor: 'var(--bg-surface-secondary)',
                      border: '1.5px solid var(--border-color)',
                      borderRadius: '14px',
                      padding: '16px 18px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '10px'
                    }}
                  >
                    {/* Top Row: Status badge, Title, Date, and Actions */}
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span
                          style={{
                            fontSize: '10.5px',
                            fontWeight: '700',
                            padding: '2px 8px',
                            borderRadius: '6px',
                            textTransform: 'uppercase',
                            ...badgeStyle
                          }}
                        >
                          {update.status || 'In Progress'}
                        </span>
                        {update.title && (
                          <h4 style={{ margin: 0, fontSize: '15px', fontWeight: '800', color: 'var(--text-main)' }}>
                            {update.title}
                          </h4>
                        )}
                      </div>

                      <span style={{ fontSize: '11.5px', color: 'var(--text-muted)', fontWeight: '500' }}>
                        {formatUpdateDate(update.created_at)}
                      </span>
                    </div>

                    {/* Content text */}
                    <div style={{ fontSize: '13.5px', color: 'var(--text-secondary)', lineHeight: '1.5', whiteSpace: 'pre-line' }}>
                      {update.content}
                    </div>

                    {/* Optional Image */}
                    {update.image_url && (
                      <div style={{ marginTop: '4px', borderRadius: '10px', overflow: 'hidden', aspectRatio: '16 / 9', maxHeight: '280px' }}>
                        <img
                          src={update.image_url}
                          loading="lazy"
                          decoding="async"
                          alt={update.title || 'Update screenshot'}
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          onError={(e) => {
                            (e.currentTarget as HTMLElement).style.display = 'none';
                          }}
                        />
                      </div>
                    )}

                    {/* Owner Action Buttons */}
                    {isOwner && (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          marginTop: '4px',
                          borderTop: '1px solid var(--border-color)',
                          paddingTop: '10px',
                          flexWrap: 'wrap',
                          gap: '8px'
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => openShare(update)}
                          disabled={isSharing || isShared}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '4px 10px',
                            borderRadius: '8px',
                            backgroundColor: isShared ? 'var(--sinc-success-surface)' : 'var(--sinc-brand-surface)',
                            border: '1px solid',
                            borderColor: isShared ? 'var(--success-border)' : 'var(--brand-border)',
                            color: isShared ? 'var(--sinc-success)' : 'var(--text-link)',
                            fontSize: '12px',
                            fontWeight: '700',
                            cursor: isSharing || isShared ? 'default' : 'pointer'
                          }}
                          title="Share this update as a Feed post"
                        >
                          <span>📢</span>
                          <span>{isShared ? 'Shared!' : isSharing ? 'Sharing...' : 'Share Update'}</span>
                        </button>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingUpdate(update);
                              setIsUpdateModalOpen(true);
                            }}
                            style={{
                              padding: '4px 10px',
                              borderRadius: '6px',
                              backgroundColor: 'var(--bg-card)',
                              border: '1px solid var(--sinc-border-strong)',
                              color: 'var(--text-secondary)',
                              fontSize: '12px',
                              fontWeight: '600',
                              cursor: 'pointer'
                            }}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingUpdate(update)}
                            style={{
                              padding: '4px 10px',
                              borderRadius: '6px',
                              backgroundColor: 'var(--sinc-danger-surface)',
                              border: '1px solid var(--danger-border)',
                              color: 'var(--sinc-danger)',
                              fontSize: '12px',
                              fontWeight: '600',
                              cursor: 'pointer'
                            }}
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Update Modal (Add / Edit) */}
      <ProfileItemUpdateModal
        isOpen={isUpdateModalOpen}
        onClose={() => {
          setIsUpdateModalOpen(false);
          setEditingUpdate(null);
        }}
        itemType={itemType}
        item={item}
        userId={currentUser?.id}
        initialUpdate={editingUpdate ?? undefined}
        onSuccess={() => {
          loadUpdates();
          setFeedbackMessage(editingUpdate ? 'Update saved.' : 'Update added successfully.');
          setTimeout(() => setFeedbackMessage(''), 3000);
        }}
      />

      {/* Delete Confirmation Modal */}
      {deletingUpdate && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'var(--backdrop-dialog)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 10000,
            padding: '16px'
          }}
        >
          <div
            style={{
              backgroundColor: 'var(--bg-card)',
              borderRadius: '16px',
              maxWidth: '400px',
              width: '100%',
              padding: '24px',
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1)',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px'
            }}
          >
            <h3 style={{ margin: 0, fontSize: '17px', fontWeight: '800', color: 'var(--text-primary)' }}>
              Delete Update?
            </h3>
            <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-muted)', lineHeight: '1.4' }}>
              Are you sure you want to delete this update? This action cannot be undone.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="button"
                onClick={() => setDeletingUpdate(null)}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--bg-surface-secondary)',
                  color: 'var(--text-secondary)',
                  border: 'none',
                  fontSize: '13px',
                  fontWeight: '600',
                  cursor: 'pointer'
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleDelete(deletingUpdate)}
                style={{
                  padding: '8px 16px',
                  borderRadius: '8px',
                  backgroundColor: '#dc2626',
                  color: '#ffffff',
                  border: 'none',
                  fontSize: '13px',
                  fontWeight: '700',
                  cursor: 'pointer'
                }}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
