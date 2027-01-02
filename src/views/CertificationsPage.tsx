import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import ProfileCertifications from '../components/profile/ProfileCertifications';
import CertificationModal from '../components/profile/CertificationModal';
import ProfileItemPostModal from '../components/profile/ProfileItemPostModal';
import ProfileItemUpdateModal from '../components/profile/ProfileItemUpdateModal';
import {
  getCertificationsByUserId,
  createCertification,
  updateCertification,
  deleteCertification,
  subscribeToCertificationState
} from '../lib/certificationService';
import { useProfileSection, type ProfileSection } from '../lib/useProfileSection';
import { EntryCardsLoading } from '../components/common/Skeletons';

const SECTION: ProfileSection<any> = {
  name: 'Certification',
  itemType: 'certification',
  table: 'profile_certifications',
  loadFailed: 'Unable to load certifications.',
  load: getCertificationsByUserId,
  subscribe: subscribeToCertificationState,
  create: createCertification,
  update: updateCertification,
  remove: deleteCertification
};

export interface CertificationsPageProps {
  onBack?: () => void;
  onViewAllUpdates?: (itemType: string, itemId: string, itemTitle: string) => void;
}

export default function CertificationsPage({ onBack, onViewAllUpdates }: CertificationsPageProps) {
  const { user: currentUser } = useAuth();
  const { items: certifications, loading, error, reload, form, openForm, closeForm, save, remove } = useProfileSection(SECTION, currentUser?.id);
  const [postModalItem, setPostModalItem] = useState<{ itemType: string; item: any } | null>(null);
  const [updateModalItem, setUpdateModalItem] = useState<{ itemType: string; item: any } | null>(null);

  return (
    <div
      className="main-content profile-management-page"
      style={{
        width: '100%',
        minHeight: '0',
        overflowY: 'auto',
        display: 'flex',
        justifyContent: 'flex-start',
        alignItems: 'stretch',
        padding: 'clamp(12px, 2vw, 24px) clamp(10px, 2vw, 16px)',
        boxSizing: 'border-box'
      }}
    >
      <div
        style={{
          width: 'min(100%, 720px)',
          margin: '0 auto',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px'
        }}
      >
        {/* Top Header Row with Back Button */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingBottom: '12px',
            borderBottom: '1px solid var(--border-color)'
          }}
        >
          <button
            type="button"
            className="profile-menu-back-btn"
            onClick={onBack}
            aria-label="Back to Profile Menu"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="19" y1="12" x2="5" y2="12"></line>
              <polyline points="12 19 5 12 12 5"></polyline>
            </svg>
            <span>Back</span>
          </button>

          <h2
            style={{
              fontSize: '18px',
              fontWeight: '800',
              color: 'var(--text-primary)',
              margin: 0
            }}
          >
            Certifications
          </h2>

          <div style={{ width: '64px' }} />
        </div>

        {loading ? (
          <EntryCardsLoading label="Loading certifications" />
        ) : error ? (
          <div style={{ textAlign: 'center', padding: '30px', backgroundColor: 'var(--sinc-danger-surface)', borderRadius: '14px', border: '1px solid var(--danger-border)', color: 'var(--sinc-danger)' }}>
            {error}
          </div>
        ) : (
          <ProfileCertifications
            certifications={certifications}
            isOwnProfile={true}
            onAddClick={() => openForm()}
            onEditClick={openForm}
            onDeleteClick={remove}
            onOpenPostModal={(type: string, item: any) => setPostModalItem({ itemType: type, item })}
            onOpenUpdateModal={(type: string, item: any) => setUpdateModalItem({ itemType: type, item })}
            onViewAllUpdates={onViewAllUpdates}
          />
        )}
      </div>

      {form && (
        <CertificationModal
          isOpen
          initialData={form.item}
          onSave={(data: any) => void save(data)}
          onClose={closeForm}
        />
      )}

      {/* Post to Feed Modal */}
      {postModalItem && (
        <ProfileItemPostModal
          isOpen={Boolean(postModalItem)}
          onClose={() => setPostModalItem(null)}
          itemType={postModalItem.itemType}
          item={postModalItem.item}
          userId={currentUser?.id}
        />
      )}

      {/* Add / Edit Update Modal */}
      {updateModalItem && (
        <ProfileItemUpdateModal
          isOpen={Boolean(updateModalItem)}
          onClose={() => setUpdateModalItem(null)}
          itemType={updateModalItem.itemType}
          item={updateModalItem.item}
          userId={currentUser?.id}
          onSuccess={reload}
        />
      )}
    </div>
  );
}
