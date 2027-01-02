import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { forgetProfileSections } from '../lib/cachedRead';
import { getProfileRow, getProfileStats, calculateAge, getUserPrivateDetails, getProfileLocation } from '../lib/profileService';
import { loadProfileFields } from '../lib/profileFields';
import { watchFollowChanges, getFollowStatus, sendFollowRequest } from '../lib/socialService';
import { getUserProjects } from '../lib/projectService';
import { getExperiencesByUserId } from '../lib/experienceService';
import { getEducationByUserId } from '../lib/educationService';
import { getCertificationsByUserId } from '../lib/certificationService';
import { getAchievementsByUserId } from '../lib/achievementService';
import { getPostsByAuthor, FormattedPost } from '../lib/postService';
import { getOrCreateDirectConversation } from '../messaging/services/conversationService';

import VerifiedBadge from '@/components/common/VerifiedBadge';
import VerificationCard from '../components/profile/VerificationCard';
import ProfileProjects from '../components/profile/ProfileProjects';
import ProfileExperience from '../components/profile/ProfileExperience';
import ProfileEducation from '../components/profile/ProfileEducation';
import ProfileCertifications from '../components/profile/ProfileCertifications';
import ProfileAchievements from '../components/profile/ProfileAchievements';
import ProfileDomains from '../components/profile/ProfileDomains';
import { usePostSummaries } from '../lib/usePostSummaries';
import PostCard from '../components/post/PostCard';

function getInitials(name?: string) {
  if (!name) return 'U';
  return name
    .split(' ')
    .filter(Boolean)
    .map((n) => n[0])
    .join('')
    .substring(0, 2)
    .toUpperCase();
}

export interface ProfileDetailsProps {
  targetUser?: any;
  onBack?: () => void;
  onViewAllUpdates?: (itemType: string, itemId: string, itemTitle: string) => void;
  onOpenConversation?: (conversation: any) => void;
  onNavigateToProfile?: (user: any) => void;
}

export default function ProfileDetails({
  targetUser,
  onBack,
  onViewAllUpdates,
  onOpenConversation
}: ProfileDetailsProps) {
  const { user: currentUser } = useAuth();
  const toast = useToast();

  const isSelf = !targetUser || (currentUser?.id && targetUser.id === currentUser.id);
  const activeUserId = targetUser?.id || currentUser?.id;

  const [loading, setLoading] = useState(true);
  const [profileData, setProfileData] = useState<any>(targetUser || currentUser || null);
  const [stats, setStats] = useState({ followersCount: 0, followingCount: 0, postsCount: 0 });
  const [followInfo, setFollowInfo] = useState<any>({ status: 'none', request: null });
  const [loadingAction, setLoadingAction] = useState(false);
  const [proPhotoError, setProPhotoError] = useState(false);
  // The database decides both; the page only shows the answers.
  const [canView, setCanView] = useState(true);

  // Collections
  const [projects, setProjects] = useState<any[]>([]);
  const [experiences, setExperiences] = useState<any[]>([]);
  const [educationList, setEducationList] = useState<any[]>([]);
  const [certifications, setCertifications] = useState<any[]>([]);
  const [achievements, setAchievements] = useState<any[]>([]);
  const [userPosts, setUserPosts] = useState<FormattedPost[]>([]);
  const summaries = usePostSummaries(userPosts, currentUser?.id);

  // Initial loads, reconnects and follow events must share one ordering.
  const sequence = useRef(0);
  const loadAllProfileData = useCallback(async (refresh = false) => {
    const ticket = ++sequence.current;
    if (!activeUserId) {
      setLoading(false);
      return;
    }

    if (refresh) forgetProfileSections(activeUserId);
    else setLoading(true);

    try {
      // 1. Fetch structured location / wizard local cache fallbacks
      let savedWizardMeta: any = {};
      let savedLocationData: any = {};
      try {
        const rawMeta = localStorage.getItem(`sync_profile_wizard_${activeUserId}`);
        if (rawMeta) savedWizardMeta = JSON.parse(rawMeta);
      } catch (e) {}
      try {
        const rawLoc = localStorage.getItem(`sync_profile_location_${activeUserId}`);
        if (rawLoc) savedLocationData = JSON.parse(rawLoc);
      } catch (e) {}

      // 2. Everything on the page is asked for at the same time
      const sections = Promise.allSettled([
        getProfileStats(activeUserId),
        !isSelf && currentUser?.id ? getFollowStatus(currentUser.id, activeUserId) : Promise.resolve({ status: 'none' }),
        getUserProjects(activeUserId),
        getExperiencesByUserId(activeUserId),
        getEducationByUserId(activeUserId),
        getCertificationsByUserId(activeUserId),
        getAchievementsByUserId(activeUserId),
        getPostsByAuthor(activeUserId)
      ]);
      const [privRes, dbProfile, sharedPlace, visible] = await Promise.all([
        isSelf ? getUserPrivateDetails(activeUserId) : null,
        isSupabaseConfigured
          ? getProfileRow(activeUserId).catch((err) => {
              console.warn('[ProfileDetails] Could not load the profile row:', err?.message);
              return null;
            })
          : null,
        isSelf ? null : getProfileLocation(activeUserId),
        isSelf || !currentUser?.id ? null : supabase.rpc('can_view_user_content', { _viewer_id: currentUser.id, _author_id: activeUserId })
      ]);
      if (visible?.error) console.warn('[ProfileDetails] Could not ask who may see this profile:', visible.error.message);

      const privateDetails: any = privRes?.data || null;
      let baseProfile: any = targetUser || currentUser || {};

      if (isSupabaseConfigured) {
        if (dbProfile) {
          // This device's cached copy is only for your own profile
          const place = isSelf ? privateDetails : sharedPlace;
          baseProfile = {
            id: dbProfile.id,
            name: dbProfile.name || baseProfile?.name || 'User',
            username: dbProfile.username || baseProfile?.username || 'user',
            role: dbProfile.role || baseProfile?.role || 'Member',
            bio: dbProfile.bio || '',
            avatarUrl: dbProfile.avatar_url || null,
            avatar_url: dbProfile.avatar_url || null,
            skills: dbProfile.skills || [],
            domains: dbProfile.domains || [],
            location: place?.location || (isSelf ? savedLocationData?.displayLocation : '') || '',
            date_of_birth: isSelf ? (privateDetails?.date_of_birth || savedWizardMeta.date_of_birth || null) : null,
            gender: isSelf ? (privateDetails?.gender || savedWizardMeta.gender || null) : null,
            gender_custom: isSelf ? (privateDetails?.gender_custom || savedWizardMeta.gender_custom || null) : null,
            privacy_settings: isSelf ? (privateDetails?.privacy_settings || savedWizardMeta.privacy_settings || {}) : {},
            ...loadProfileFields(dbProfile, privateDetails, isSelf ? savedWizardMeta : {})
          };
        }
      }


      const [
        statsRes,
        followRes,
        projRes,
        expRes,
        eduRes,
        certRes,
        achRes,
        postsRes
      ] = await sections;
      if (ticket !== sequence.current) return;
      setCanView(!visible || (!visible.error && visible.data === true));
      setProfileData(baseProfile);

      if (statsRes.status === 'fulfilled' && statsRes.value) setStats(statsRes.value);
      if (followRes.status === 'fulfilled' && followRes.value) setFollowInfo(followRes.value);
      if (projRes.status === 'fulfilled') setProjects(projRes.value || []);
      if (expRes.status === 'fulfilled') setExperiences(expRes.value || []);
      if (eduRes.status === 'fulfilled') setEducationList(eduRes.value || []);
      if (certRes.status === 'fulfilled') setCertifications(certRes.value || []);
      if (achRes.status === 'fulfilled') setAchievements(achRes.value || []);
      if (postsRes.status === 'fulfilled') setUserPosts(postsRes.value || []);
    } catch (err) {
      console.error('[ProfileDetails] Error loading details:', err);
    } finally {
      if (ticket === sequence.current) setLoading(false);
    }
  }, [activeUserId, isSelf, currentUser, targetUser]);

  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    loadAllProfileData();
    window.scrollTo(0, 0);
    if (containerRef.current) {
      containerRef.current.scrollTop = 0;
    }
    const stop = activeUserId && currentUser?.id
      ? watchFollowChanges('details:' + activeUserId, () => void loadAllProfileData(true), activeUserId)
      : undefined;
    return () => {
      ++sequence.current;
      stop?.();
    };
  }, [loadAllProfileData, activeUserId, currentUser?.id]);

  const isFollowing = useRef(false);
  const handleFollowAction = async () => {
    if (isSelf || !currentUser?.id || !activeUserId || followInfo.status !== 'none' || isFollowing.current) return;
    isFollowing.current = true;
    const ticket = sequence.current;
    try {
      const req = await sendFollowRequest(currentUser.id, activeUserId);
      if (!req?.success) {
        toast.error(req?.error || 'Failed to send follow request.');
      } else if (ticket === sequence.current) {
        // A local event normally starts the refresh before the action returns.
        void loadAllProfileData(true);
      }
    } finally {
      isFollowing.current = false;
    }
  };

  const handleStartDirectChat = async () => {
    if (!currentUser?.id || !activeUserId) return;
    setLoadingAction(true);
    try {
      const conv = await getOrCreateDirectConversation(currentUser.id, activeUserId);
      setLoadingAction(false);
      if (conv?.error) {
        toast.error(conv.error);
        return;
      }
      if (conv && onOpenConversation) {
        onOpenConversation(conv);
      }
    } catch (err) {
      setLoadingAction(false);
      console.error('[ProfileDetails] Start chat error:', err);
      toast.error('Unable to open direct message. Please try again.');
    }
  };

  const avatar = profileData?.avatarUrl || profileData?.avatar_url;
  const initials = getInitials(profileData?.name);
  const username = profileData?.username || (profileData?.name ? profileData.name.toLowerCase().replace(/\s+/g, '') : 'user');
  const role = profileData?.role || profileData?.profession || 'Member';
  const location = profileData?.location || '';
  const bio = profileData?.bio || '';
  const domainsList = profileData?.domains || [];
  const professionalPhoto = profileData?.professional_photo_url || null;

  // Professional Photo Display Fallback:
  const displayedProfessionalPhoto = (professionalPhoto && String(professionalPhoto).trim())
    ? professionalPhoto
    : ((avatar && String(avatar).trim()) ? avatar : null);

  // Determine if About section has content
  const hasAboutData = Boolean(bio.trim() || role || location);

  return (
    <div className="main-content">
      <div
        ref={containerRef}
        className="content-card profile-details-card"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '20px',
          overflowY: 'auto',
          backgroundColor: 'transparent',
          border: 'none',
          padding: 'clamp(8px, 1.5vw, 16px) 0',
          boxShadow: 'none',
          width: '100%',
          maxWidth: '820px',
          margin: '0 auto',
          boxSizing: 'border-box'
        }}
      >
        {/* Top Navigation Bar with Back Button */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            backgroundColor: 'var(--bg-card)',
            borderRadius: '16px',
            padding: '12px 20px',
            border: '1.5px solid var(--border-app)',
            boxShadow: '0 2px 8px rgba(0, 0, 0, 0.03)'
          }}
        >
          <button
            type="button"
            className="profile-menu-back-btn"
            id="profile-details-back-btn"
            onClick={onBack}
            aria-label="Back to Profile"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 14px',
              backgroundColor: 'var(--sinc-brand-surface)',
              border: '1.5px solid var(--brand-border)',
              borderRadius: '10px',
              color: 'var(--text-link)',
              fontSize: '13px',
              fontWeight: 700,
              cursor: 'pointer',
              transition: 'all 0.15s ease'
            }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="19" y1="12" x2="5" y2="12"></line>
              <polyline points="12 19 5 12 12 5"></polyline>
            </svg>
            <span>Back</span>
          </button>

          <h1
            style={{
              fontSize: '18px',
              fontWeight: 800,
              color: 'var(--text-primary)',
              margin: 0
            }}
          >
            Profile Details
          </h1>

          <div style={{ width: '64px' }} />
        </div>

        {loading ? (
          <div
            style={{
              textAlign: 'center',
              padding: '60px 20px',
              backgroundColor: 'var(--bg-card)',
              borderRadius: '16px',
              border: '1.5px solid var(--border-color)',
              color: 'var(--text-muted)',
              fontSize: '14px',
              fontWeight: 600
            }}
          >
            Loading profile details...
          </div>
        ) : (
          <>
            {isSelf && activeUserId && <VerificationCard userId={activeUserId} />}
            {/* 1. PROFILE HEADER CARD */}
            <div
              className="profile-header-card"
              style={{
                backgroundColor: 'var(--bg-card)',
                borderRadius: '20px',
                padding: '24px',
                border: '1.5px solid var(--border-app)',
                boxShadow: '0 4px 16px rgba(0, 0, 0, 0.04)',
                display: 'flex',
                flexDirection: 'column',
                gap: '20px'
              }}
            >
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: '20px',
                  flexWrap: 'wrap'
                }}
              >
                {/* Profile Photo */}
                <div
                  style={{
                    width: '84px',
                    height: '84px',
                    borderRadius: '50%',
                    backgroundColor: 'var(--sinc-brand-surface-strong)',
                    border: '2.5px solid var(--border-color)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 800,
                    fontSize: '28px',
                    color: 'var(--text-primary)',
                    overflow: 'hidden',
                    flexShrink: 0,
                    boxShadow: 'var(--shadow-photo)'
                  }}
                >
                  {avatar ? (
                    <img src={avatar} alt={profileData?.name || 'User'} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    <span>{initials}</span>
                  )}
                </div>

                {/* Name, Username, Role, Location */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', flex: 1, minWidth: '200px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <h2 style={{ fontSize: '20px', fontWeight: 800, color: 'var(--text-main)', margin: 0 }}>
                      {profileData?.name || 'User'} <VerifiedBadge userId={activeUserId} size={18} />
                    </h2>
                  </div>

                  <span style={{ fontSize: '13.5px', color: 'var(--text-muted)', fontWeight: 600 }}>
                    @{username}
                  </span>

                  {location && (
                    <span style={{ fontSize: '12.5px', color: 'var(--text-link)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <span>📍</span>
                      <span>{location}</span>
                    </span>
                  )}

                  <span style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text-link)', marginTop: '2px' }}>
                    {role}
                  </span>

                  {bio && (
                    <p style={{ margin: '6px 0 0 0', fontSize: '13.5px', color: 'var(--text-secondary)', lineHeight: 1.45, whiteSpace: 'pre-line' }}>
                      {bio}
                    </p>
                  )}
                </div>
              </div>

              {/* Stats Row */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  backgroundColor: 'var(--bg-surface-secondary)',
                  padding: '12px 18px',
                  borderRadius: '14px',
                  border: '1px solid var(--border-color)',
                  justifyContent: 'space-around'
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <span style={{ fontSize: '16px', fontWeight: 800, color: 'var(--text-primary)' }}>
                    {stats?.followersCount ?? 0}
                  </span>
                  <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>Followers</span>
                </div>

                <div style={{ width: '1px', height: '28px', backgroundColor: 'var(--sinc-border-strong)' }} />

                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <span style={{ fontSize: '16px', fontWeight: 800, color: 'var(--text-primary)' }}>
                    {stats?.followingCount ?? 0}
                  </span>
                  <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>Following</span>
                </div>

                <div style={{ width: '1px', height: '28px', backgroundColor: 'var(--sinc-border-strong)' }} />

                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <span style={{ fontSize: '16px', fontWeight: 800, color: 'var(--text-primary)' }}>
                    {stats?.postsCount ?? 0}
                  </span>
                  <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>Posts</span>
                </div>
              </div>

              {/* Follow / Message Actions for Other User */}
              {!isSelf && (
                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                  {followInfo?.status === 'none' && (
                    <button
                      type="button"
                      id="details-follow-btn"
                      onClick={handleFollowAction}
                      disabled={loadingAction}
                      style={{
                        flex: 1,
                        minWidth: '120px',
                        padding: '10px 18px',
                        borderRadius: '12px',
                        backgroundColor: 'var(--sinc-brand)',
                        color: '#ffffff',
                        border: 'none',
                        fontWeight: 700,
                        fontSize: '13.5px',
                        cursor: loadingAction ? 'not-allowed' : 'pointer'
                      }}
                    >
                      Follow
                    </button>
                  )}

                  {followInfo?.status === 'pending_sent' && (
                    <button
                      type="button"
                      disabled
                      style={{
                        flex: 1,
                        minWidth: '120px',
                        padding: '10px 18px',
                        borderRadius: '12px',
                        backgroundColor: 'var(--sinc-border-strong)',
                        color: 'var(--text-secondary)',
                        border: 'none',
                        fontWeight: 600,
                        fontSize: '13.5px',
                        cursor: 'default'
                      }}
                    >
                      Requested
                    </button>
                  )}

                  {followInfo?.status === 'accepted' && (
                    <button
                      type="button"
                      disabled
                      style={{
                        flex: 1,
                        padding: '10px 16px',
                        borderRadius: '12px',
                        backgroundColor: 'var(--bg-surface-secondary)',
                        color: 'var(--text-secondary)',
                        border: '1.5px solid var(--sinc-border-strong)',
                        fontWeight: 700,
                        fontSize: '13.5px',
                        cursor: 'default'
                      }}
                    >
                      Following
                    </button>
                  )}

                  <button
                    type="button"
                    id="details-message-btn"
                    onClick={handleStartDirectChat}
                    disabled={loadingAction}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      flex: 1,
                      minWidth: '120px',
                      padding: '10px 18px',
                      borderRadius: '12px',
                      backgroundColor: 'var(--sinc-brand-surface)',
                      color: 'var(--text-primary)',
                      border: '1.5px solid var(--brand-border)',
                      fontWeight: 700,
                      fontSize: '13.5px',
                      cursor: loadingAction ? 'not-allowed' : 'pointer',
                      opacity: loadingAction ? 0.7 : 1
                    }}
                  >
                    <span>💬</span>
                    <span>{loadingAction ? 'Opening...' : 'Message'}</span>
                  </button>
                </div>
              )}
            </div>

            {/* Conditional Content: Restricted Profile Notice vs Full Details */}
            {!canView ? (
              <div
                style={{
                  backgroundColor: 'var(--bg-card)',
                  borderRadius: '16px',
                  padding: '36px 20px',
                  textAlign: 'center',
                  border: '1.5px solid var(--border-app)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '12px',
                  boxShadow: '0 2px 8px rgba(0, 0, 0, 0.03)'
                }}
              >
                <div style={{ fontSize: '32px' }}>🔒</div>
                <h3 style={{ margin: 0, fontSize: '16.5px', fontWeight: 800, color: 'var(--text-primary)' }}>
                  This profile is private
                </h3>
                <p style={{ margin: 0, fontSize: '13.5px', color: 'var(--text-muted)', maxWidth: '440px', lineHeight: 1.5 }}>
                  Only approved followers can see the full profile and posts.
                </p>
              </div>
            ) : (
              <>
                {/* 1b. PROFESSIONAL PHOTO CARD */}
                <div
                  className="profile-professional-photo-card"
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    borderRadius: '16px',
                    padding: '20px',
                    border: '1.5px solid var(--border-app)',
                    boxShadow: '0 2px 8px rgba(0, 0, 0, 0.03)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '12px'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                    <h3
                      style={{
                        margin: 0,
                        fontSize: '13px',
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        letterSpacing: '0.5px',
                        color: 'var(--text-link)'
                      }}
                    >
                      Professional Photo
                    </h3>
                    {!professionalPhoto && avatar && (
                      <span
                        style={{
                          fontSize: '11px',
                          color: 'var(--text-link)',
                          backgroundColor: 'var(--sinc-brand-surface)',
                          padding: '2px 8px',
                          borderRadius: '6px',
                          fontWeight: 600
                        }}
                      >
                        Using Profile Photo
                      </span>
                    )}
                  </div>
                  <div
                    style={{
                      width: '180px',
                      height: '220px',
                      borderRadius: '16px',
                      overflow: 'hidden',
                      border: '3px solid var(--border-color)',
                      boxShadow: 'var(--shadow-photo-large)',
                      backgroundColor: 'var(--sinc-brand-surface-strong)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 800,
                      fontSize: '44px',
                      color: 'var(--text-primary)'
                    }}
                  >
                    {displayedProfessionalPhoto && !proPhotoError ? (
                      <img
                        src={displayedProfessionalPhoto}
                        loading="lazy"
                        decoding="async"
                        alt={`${profileData?.name || 'User'} - Professional`}
                        onError={(e) => {
                          if (displayedProfessionalPhoto !== avatar && avatar) {
                            (e.currentTarget as HTMLImageElement).src = avatar;
                          } else {
                            setProPhotoError(true);
                          }
                        }}
                        style={{
                          width: '100%',
                          height: '100%',
                          objectFit: 'cover'
                        }}
                      />
                    ) : (
                      <span>{initials}</span>
                    )}
                  </div>
                </div>

                {/* 2. ABOUT CARD */}
                {hasAboutData && (
                  <div
                    style={{
                      backgroundColor: 'var(--bg-card)',
                      borderRadius: '16px',
                      padding: '20px',
                      border: '1.5px solid var(--border-app)',
                      boxShadow: '0 2px 8px rgba(0, 0, 0, 0.03)'
                    }}
                  >
                    <h3
                      style={{
                        margin: '0 0 12px 0',
                        fontSize: '13px',
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        letterSpacing: '0.5px',
                        color: 'var(--text-link)'
                      }}
                    >
                      About
                    </h3>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      {bio && (
                        <p style={{ margin: 0, fontSize: '13.5px', color: 'var(--text-secondary)', lineHeight: 1.5, whiteSpace: 'pre-line' }}>
                          {bio}
                        </p>
                      )}
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', marginTop: '4px' }}>
                        {role && (
                          <div style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>
                            <strong style={{ color: 'var(--text-primary)' }}>Role: </strong> {role}
                          </div>
                        )}
                        {location && (
                          <div style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>
                            <strong style={{ color: 'var(--text-primary)' }}>Location: </strong> 📍 {location}
                          </div>
                        )}
                        {/* Derived Age with privacy check */}
                        {profileData?.date_of_birth && (() => {
                          const age = calculateAge(profileData.date_of_birth);
                          const vis = profileData.privacy_settings?.dob_visibility || 'followers';
                          const canView = isSelf || vis === 'everyone' || (vis === 'followers' && followInfo.status === 'accepted');
                          return canView && age !== null ? (
                            <div style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>
                              <strong style={{ color: 'var(--text-primary)' }}>Age: </strong> {age} yrs
                            </div>
                          ) : null;
                        })()}
                        {/* Languages */}
                        {profileData?.languages && profileData.languages.length > 0 && (
                          <div style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>
                            <strong style={{ color: 'var(--text-primary)' }}>Languages: </strong> {profileData.languages.join(', ')}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* 3. DOMAINS CARD */}
                {domainsList.length > 0 && (
                  <ProfileDomains domains={domainsList} />
                )}

                {/* 4. SKILLS & EXPERTISE CARD */}
                {(
                  (profileData?.skills_technical && profileData.skills_technical.length > 0) ||
                  (profileData?.skills_languages && profileData.skills_languages.length > 0) ||
                  (profileData?.skills_tools && profileData.skills_tools.length > 0) ||
                  (profileData?.skills_technologies && profileData.skills_technologies.length > 0) ||
                  (profileData?.skills_soft && profileData.skills_soft.length > 0) ||
                  (profileData?.skills_expertise && profileData.skills_expertise.length > 0) ||
                  (profileData?.skills && profileData.skills.length > 0)
                ) && (
                  <div
                    style={{
                      backgroundColor: 'var(--bg-card)',
                      borderRadius: '16px',
                      padding: '20px',
                      border: '1.5px solid var(--border-app)',
                      boxShadow: '0 2px 8px rgba(0, 0, 0, 0.03)'
                    }}
                  >
                    <h3
                      style={{
                        margin: '0 0 14px 0',
                        fontSize: '13px',
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        letterSpacing: '0.5px',
                        color: 'var(--text-link)'
                      }}
                    >
                      Skills & Expertise
                    </h3>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                      {profileData?.skills_technical && profileData.skills_technical.length > 0 && (
                        <div>
                          <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '6px' }}>Technical Skills</div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                            {profileData.skills_technical.map((s: string, i: number) => (
                              <span key={i} style={{ padding: '4px 10px', borderRadius: '8px', backgroundColor: 'var(--sinc-brand-surface)', color: 'var(--text-link)', fontSize: '12px', fontWeight: 600 }}>
                                {s}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {profileData?.skills_languages && profileData.skills_languages.length > 0 && (
                        <div>
                          <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '6px' }}>Programming Languages</div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                            {profileData.skills_languages.map((s: string, i: number) => (
                              <span key={i} style={{ padding: '4px 10px', borderRadius: '8px', backgroundColor: 'var(--sinc-success-surface)', color: 'var(--sinc-success)', fontSize: '12px', fontWeight: 600 }}>
                                {s}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {profileData?.skills_tools && profileData.skills_tools.length > 0 && (
                        <div>
                          <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '6px' }}>Tools</div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                            {profileData.skills_tools.map((s: string, i: number) => (
                              <span key={i} style={{ padding: '4px 10px', borderRadius: '8px', backgroundColor: 'var(--accent-surface)', color: 'var(--text-accent)', fontSize: '12px', fontWeight: 600 }}>
                                {s}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {profileData?.skills_technologies && profileData.skills_technologies.length > 0 && (
                        <div>
                          <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '6px' }}>Technologies</div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                            {profileData.skills_technologies.map((s: string, i: number) => (
                              <span key={i} style={{ padding: '4px 10px', borderRadius: '8px', backgroundColor: 'var(--sinc-brand-surface)', color: 'var(--text-link)', fontSize: '12px', fontWeight: 600 }}>
                                {s}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {profileData?.skills_soft && profileData.skills_soft.length > 0 && (
                        <div>
                          <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '6px' }}>Soft Skills</div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                            {profileData.skills_soft.map((s: string, i: number) => (
                              <span key={i} style={{ padding: '4px 10px', borderRadius: '8px', backgroundColor: 'var(--sinc-warning-surface)', color: 'var(--sinc-warning)', fontSize: '12px', fontWeight: 600 }}>
                                {s}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {profileData?.skills_expertise && profileData.skills_expertise.length > 0 && (
                        <div>
                          <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '6px' }}>Areas of Expertise</div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                            {profileData.skills_expertise.map((s: string, i: number) => (
                              <span key={i} style={{ padding: '4px 10px', borderRadius: '8px', backgroundColor: 'var(--accent-surface)', color: 'var(--text-accent)', fontSize: '12px', fontWeight: 600 }}>
                                {s}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* 5. PORTFOLIO & PROFESSIONAL LINKS CARD */}
                {(profileData?.portfolio_url || profileData?.github_url || profileData?.linkedin_url || (profileData?.other_links && profileData.other_links.length > 0)) && (
                  <div
                    style={{
                      backgroundColor: 'var(--bg-card)',
                      borderRadius: '16px',
                      padding: '20px',
                      border: '1.5px solid var(--border-app)',
                      boxShadow: '0 2px 8px rgba(0, 0, 0, 0.03)'
                    }}
                  >
                    <h3
                      style={{
                        margin: '0 0 14px 0',
                        fontSize: '13px',
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        letterSpacing: '0.5px',
                        color: 'var(--text-link)'
                      }}
                    >
                      Portfolio & Professional Links
                    </h3>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
                      {profileData.portfolio_url && (
                        <a
                          href={profileData.portfolio_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '8px 14px',
                            borderRadius: '10px',
                            backgroundColor: 'var(--bg-surface-secondary)',
                            border: '1px solid var(--sinc-border-strong)',
                            color: 'var(--text-primary)',
                            fontWeight: 700,
                            fontSize: '13px',
                            textDecoration: 'none'
                          }}
                        >
                          <span>🌐</span>
                          <span>Portfolio</span>
                        </a>
                      )}

                      {profileData.github_url && (
                        <a
                          href={profileData.github_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '8px 14px',
                            borderRadius: '10px',
                            backgroundColor: 'var(--bg-surface-secondary)',
                            border: '1px solid var(--sinc-border-strong)',
                            color: 'var(--text-primary)',
                            fontWeight: 700,
                            fontSize: '13px',
                            textDecoration: 'none'
                          }}
                        >
                          <span>🐙</span>
                          <span>GitHub</span>
                        </a>
                      )}

                      {profileData.linkedin_url && (
                        <a
                          href={profileData.linkedin_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '8px 14px',
                            borderRadius: '10px',
                            backgroundColor: 'var(--bg-surface-secondary)',
                            border: '1px solid var(--sinc-border-strong)',
                            color: 'var(--text-primary)',
                            fontWeight: 700,
                            fontSize: '13px',
                            textDecoration: 'none'
                          }}
                        >
                          <span>💼</span>
                          <span>LinkedIn</span>
                        </a>
                      )}

                      {profileData.other_links && profileData.other_links.map((link: any, idx: number) => (
                        <a
                          key={idx}
                          href={link.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '8px 14px',
                            borderRadius: '10px',
                            backgroundColor: 'var(--bg-surface-secondary)',
                            border: '1px solid var(--sinc-border-strong)',
                            color: 'var(--text-primary)',
                            fontWeight: 700,
                            fontSize: '13px',
                            textDecoration: 'none'
                          }}
                        >
                          <span>🔗</span>
                          <span>{link.title || link.url}</span>
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {/* 4. PROJECTS SECTION (Read-Only) */}
                <div id="details-projects-section">
                  <ProfileProjects
                    projects={projects as any}
                    isOwner={false}
                    onViewAllUpdates={onViewAllUpdates}
                    onOpenAddProject={() => {}}
                    onOpenEditProject={() => {}}
                    onDeleteProject={() => {}}
                    onOpenPostModal={() => {}}
                    onOpenUpdateModal={() => {}}
                  />
                </div>

                {/* 5. WORK EXPERIENCE SECTION (Read-Only) */}
                <div id="details-experience-section">
                  <ProfileExperience
                    experiences={experiences as any}
                    isOwnProfile={false}
                    onViewAllUpdates={onViewAllUpdates}
                    onAddClick={() => {}}
                    onEditClick={() => {}}
                    onDeleteClick={() => {}}
                    onOpenPostModal={() => {}}
                    onOpenUpdateModal={() => {}}
                  />
                </div>

                {/* 6. EDUCATION SECTION (Read-Only) */}
                <div id="details-education-section">
                  <ProfileEducation
                    educationList={educationList as any}
                    isOwnProfile={false}
                    onViewAllUpdates={onViewAllUpdates}
                    onAddClick={() => {}}
                    onEditClick={() => {}}
                    onDeleteClick={() => {}}
                    onOpenPostModal={() => {}}
                    onOpenUpdateModal={() => {}}
                  />
                </div>

                {/* 7. CERTIFICATIONS SECTION (Read-Only) */}
                <div id="details-certifications-section">
                  <ProfileCertifications
                    certifications={certifications as any}
                    isOwnProfile={false}
                    onViewAllUpdates={onViewAllUpdates}
                    onAddClick={() => {}}
                    onEditClick={() => {}}
                    onDeleteClick={() => {}}
                    onOpenPostModal={() => {}}
                    onOpenUpdateModal={() => {}}
                  />
                </div>

                {/* 8. ACHIEVEMENTS SECTION (Read-Only) */}
                <div id="details-achievements-section">
                  <ProfileAchievements
                    achievements={achievements as any}
                    isOwnProfile={false}
                    onViewAllUpdates={onViewAllUpdates}
                    onAddClick={() => {}}
                    onEditClick={() => {}}
                    onDeleteClick={() => {}}
                    onOpenPostModal={() => {}}
                    onOpenUpdateModal={() => {}}
                  />
                </div>

                {/* 9. RECENT POSTS SECTION */}
                <div
                  id="details-posts-section"
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    borderRadius: '16px',
                    padding: '20px',
                    border: '1.5px solid var(--border-app)',
                    boxShadow: '0 2px 8px rgba(0, 0, 0, 0.03)'
                  }}
                >
                  <h3
                    style={{
                      margin: '0 0 16px 0',
                      fontSize: '13px',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      letterSpacing: '0.5px',
                      color: 'var(--text-link)'
                    }}
                  >
                    Recent Posts ({userPosts.length})
                  </h3>

                  {userPosts.length === 0 ? (
                    <div
                      style={{
                        fontSize: '13px',
                        color: 'var(--text-muted)',
                        textAlign: 'center',
                        padding: '28px 12px',
                        background: 'var(--bg-surface-secondary)',
                        borderRadius: '12px',
                        border: '1px dashed var(--sinc-border-strong)'
                      }}
                    >
                      No posts created yet.
                    </div>
                  ) : (
                    <div className="profile-posts-list">
                      {userPosts.map((post) => (
                        <PostCard
                          key={post.id}
                          post={post}
                          summary={summaries[post.id]}
                          onChanged={(saved) => setUserPosts((prev) => prev.map((p) => (p.id === saved.id ? saved : p)))}
                          onGone={(gone) => setUserPosts((prev) => prev.filter((p) => !gone(p)))}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
