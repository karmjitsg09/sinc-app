import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { getFollowStatus, sendFollowRequest, respondToFollowRequest, removeFollow, subscribeToLocalState } from '../lib/socialService';
import { classifyFollowRealtimeEvent, createStatsRefreshTracker } from '../lib/followStatus';
import { rejectAndBlockUser, unblockUser, blockUser, subscribeToBlockState } from '../lib/blockService';
import ReportDialog from '../components/moderation/ReportDialog';
import ShareSheet from '../components/share/ShareSheet';
import Dialog from '../components/moderation/Dialog';
import RejectFollowRequestModal from '../components/RejectFollowRequestModal';
import { getPostsByAuthor, subscribeToPostState, FormattedPost } from '../lib/postService';
import { useCommunityTermsGate } from '../components/moderation/useCommunityTermsGate';
import {
  getProfileStats,
  updateBasicProfile,
  subscribeToProfileState,
  getUserPrivateDetails,
  getProfileLocation,
  getProfileActivityStatus,
  getProfileRow
} from '../lib/profileService';
import { onReconnect } from '../lib/onReconnect';
import { isPrivateVisibility, normalizePrivacySettings } from '../lib/privacySettings';
import { loadProfileFields } from '../lib/profileFields';
import { getOrCreateDirectConversation } from '../messaging/services/conversationService';
import { getChatClient } from '../messaging/services/chatClient';

import ProfileHeader from '../components/profile/ProfileHeader';
import ProfileFollowersModal from '../components/profile/ProfileFollowersModal';
import ProfileFollowingModal from '../components/profile/ProfileFollowingModal';
import ProfileEditModal from '../components/profile/ProfileEditModal';
import ProfileSetupWizard from '../components/profile/ProfileSetupWizard';
import VerificationCard from '../components/profile/VerificationCard';
import { usePostSummaries } from '../lib/usePostSummaries';
import PostCard, { PostCardsLoading } from '../components/post/PostCard';
import { getUserProjects } from '../lib/projectService';
import { getExperiencesByUserId } from '../lib/experienceService';
import { getEducationByUserId } from '../lib/educationService';
import ProfileProjects from '../components/profile/ProfileProjects';
import ProfileExperience from '../components/profile/ProfileExperience';
import ProfileEducation from '../components/profile/ProfileEducation';
import ProjectsPage from './ProjectsPage';
import ExperiencePage from './ExperiencePage';
import EducationPage from './EducationPage';
import { useQueryClient } from '@tanstack/react-query';
import { Lock, FileText, FolderGit2, Briefcase, GraduationCap, Info } from 'lucide-react';

export interface ProfileProps {
  targetUser?: any;
  onBack?: () => void;
  onOpenConversation?: (conversation: any) => void;
  onOpenCreatePost?: () => void;
  onNavigateToPostView?: (post: FormattedPost) => void;
  onNavigateToProfile?: (user: any) => void;
  onSelectTopic?: (topicId: string) => void;
  onOpenMenu?: () => void;
  onOpenProfileDetails?: (user: any) => void;
  onViewAllUpdates?: (itemType: string, item: any) => void;
  /** Opens the edit form as soon as the own profile has loaded. */
  openEditor?: boolean;
  onEditorOpened?: () => void;
}

export default function Profile({
  targetUser,
  onBack,
  onOpenConversation,
  onOpenCreatePost,
  onNavigateToPostView,
  onNavigateToProfile,
  onSelectTopic,
  onOpenMenu,
  onOpenProfileDetails,
  onViewAllUpdates,
  openEditor,
  onEditorOpened
}: ProfileProps) {
  const { user: currentUser, updateProfile: updateAuthProfile } = useAuth();
  const terms = useCommunityTermsGate();
  const toast = useToast();

  const isSelf = Boolean(!targetUser || (currentUser?.id && targetUser.id === currentUser.id));
  const activeUserId = isSelf ? currentUser?.id : targetUser?.id;

  // Profile data & loading states
  const queryClient = useQueryClient();
  const [profileData, setProfileData] = useState<any>(isSelf ? currentUser : targetUser);
  const [loadingProfile, setLoadingProfile] = useState<boolean>(true);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Stats
  const [stats, setStats] = useState<{ followersCount: number; followingCount: number; postsCount: number }>({
    followersCount: 0,
    followingCount: 0,
    postsCount: 0
  });

  // Follow status state (for other user's profile)
  const [followInfo, setFollowInfo] = useState<any>({ status: 'none', request: null });
  const [activityStatus, setActivityStatus] = useState<{ online: boolean; last_seen_at: string | null } | null>(null);
  const [loadingAction, setLoadingAction] = useState<boolean>(false);
  const [showRejectModal, setShowRejectModal] = useState<boolean>(false);

  // User posts state
  const [userPosts, setUserPosts] = useState<FormattedPost[]>([]);
  const summaries = usePostSummaries(userPosts, currentUser?.id);
  const [loadingPosts, setLoadingPosts] = useState<boolean>(false);

  // Modals & Wizard state
  const [isWizardOpen, setIsWizardOpen] = useState<boolean>(false);
  const [wizardInitialStep, setWizardInitialStep] = useState<number>(1);
  const [showEditModal, setShowEditModal] = useState<boolean>(false);
  const [showFollowersModal, setShowFollowersModal] = useState<boolean>(false);
  const [showFollowingModal, setShowFollowingModal] = useState<boolean>(false);

  // Tab navigation state
  const [activeProfileTab, setActiveProfileTab] = useState<'posts' | 'projects' | 'experience' | 'education' | 'about'>('posts');
  const [projectsList, setProjectsList] = useState<any[]>([]);
  const [experienceList, setExperienceList] = useState<any[]>([]);
  const [educationList, setEducationList] = useState<any[]>([]);
  const [, setLoadingSectionTab] = useState<boolean>(false);

  // Tab data loader for other members' profiles (your own tabs load and edit their own data)
  useEffect(() => {
    if (!activeUserId || isSelf) return;
    let isMounted = true;
    async function loadTabData() {
      if (activeProfileTab === 'projects' && projectsList.length === 0) {
        setLoadingSectionTab(true);
        const data = await getUserProjects(activeUserId);
        if (isMounted) { setProjectsList(data || []); setLoadingSectionTab(false); }
      } else if (activeProfileTab === 'experience' && experienceList.length === 0) {
        setLoadingSectionTab(true);
        const data = await getExperiencesByUserId(activeUserId);
        if (isMounted) { setExperienceList(data || []); setLoadingSectionTab(false); }
      } else if (activeProfileTab === 'education' && educationList.length === 0) {
        setLoadingSectionTab(true);
        const data = await getEducationByUserId(activeUserId);
        if (isMounted) { setEducationList(data || []); setLoadingSectionTab(false); }
      }
    }
    loadTabData();
    return () => { isMounted = false; };
  }, [activeProfileTab, activeUserId, isSelf, projectsList.length, experienceList.length, educationList.length]);

  // Create post modal state (internal fallback)

  // Ref and wheel forwarding for pinned profile header & scrollable lower body
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const handleHeaderWheel = useCallback((e: React.WheelEvent) => {
    if (scrollBodyRef.current) {
      scrollBodyRef.current.scrollTop += e.deltaY;
    }
  }, []);

  useEffect(() => {
    // Reset viewport scroll position when profile mounts so header stays aligned at top
    const viewport = document.querySelector('.sinc-viewport-scroll-area');
    if (viewport && viewport.scrollTop > 0) {
      viewport.scrollTop = 0;
    }
  }, []);

  // 1. Fetch Profile, Stats and Projects from Database
  const fetchProfileDetails = useCallback(async (isMountedRef?: { current: boolean }) => {
    if (!activeUserId) {
      if (isMountedRef?.current !== false) setLoadingProfile(false);
      return;
    }

    try {
      setProfileError(null);

      // Load cached wizard metadata if present
      let savedWizardMeta: any = {};
      try {
        const rawMeta = localStorage.getItem(`sync_profile_wizard_${activeUserId}`);
        if (rawMeta) savedWizardMeta = JSON.parse(rawMeta);
      } catch (e) {}

      // Load cached structured location if present
      let savedLocationData: any = {};
      try {
        const rawLoc = localStorage.getItem(`sync_profile_location_${activeUserId}`);
        if (rawLoc) savedLocationData = JSON.parse(rawLoc);
      } catch (e) {}

      // Base profile, private details (owner-only) or shared location, and the numbers, all at the same time
      let userObj = isSelf ? currentUser : targetUser;
      const statsToken = statsTrackerRef.current.begin(activeUserId);
      const [privRes, dbProfile, sharedPlace, statsData] = await Promise.all([
        isSelf ? getUserPrivateDetails(activeUserId) : null,
        isSupabaseConfigured
          ? getProfileRow(activeUserId).catch((err) => {
              console.warn('[Profile] Could not load the profile row:', err?.message);
              return null;
            })
          : null,
        isSelf ? null : getProfileLocation(activeUserId),
        getProfileStats(activeUserId)
      ]);
      const privateDetails: any = privRes?.data || null;

      if (isSupabaseConfigured) {
        if (dbProfile) {
          // This device's cached copy is only for your own profile
          const place = isSelf ? privateDetails : sharedPlace;
          if (!isSelf) savedLocationData = {};
          userObj = {
            id: dbProfile.id,
            name: dbProfile.name || userObj?.name || 'User',
            username: dbProfile.username || userObj?.username || 'user',
            role: dbProfile.role || userObj?.role || 'Member',
            email: isSelf ? (currentUser?.email || userObj?.email) : null,
            bio: dbProfile.bio || '',
            avatarUrl: dbProfile.avatar_url || null,
            avatar_url: dbProfile.avatar_url || null,
            skills: dbProfile.skills || [],
            domains: dbProfile.domains || [],
            location: place?.location || savedLocationData?.displayLocation || '',
            location_place_name: place?.location_place_name || savedLocationData?.placeName || '',
            location_city: place?.location_city || savedLocationData?.city || '',
            location_state: place?.location_state || savedLocationData?.state || '',
            location_country: place?.location_country || savedLocationData?.country || (isSelf ? 'India' : ''),
            location_address: isSelf ? (privateDetails?.location_address || savedLocationData?.address || '') : '',
            location_area: isSelf ? (privateDetails?.location_area || savedLocationData?.area || '') : '',
            location_landmark: isSelf ? (privateDetails?.location_landmark || savedLocationData?.landmark || '') : '',
            location_pincode: isSelf ? (privateDetails?.location_pincode || savedLocationData?.pincode || '') : '',
            location_latitude: isSelf ? (privateDetails?.location_latitude ?? savedLocationData?.latitude ?? null) : null,
            location_longitude: isSelf ? (privateDetails?.location_longitude ?? savedLocationData?.longitude ?? null) : null,
            date_of_birth: isSelf ? (privateDetails?.date_of_birth || savedWizardMeta.date_of_birth || null) : null,
            gender: isSelf ? (privateDetails?.gender || savedWizardMeta.gender || null) : null,
            gender_custom: isSelf ? (privateDetails?.gender_custom || savedWizardMeta.gender_custom || null) : null,
            is_private: Boolean(dbProfile.is_private),
            isPrivate: Boolean(dbProfile.is_private),
            locationData: savedLocationData,
            ...loadProfileFields(dbProfile, privateDetails, isSelf ? savedWizardMeta : {}),
            // After the device's cached copy, so an old choice can't override the saved one
            ...(isSelf && privateDetails?.date_of_birth ? { date_of_birth: privateDetails.date_of_birth } : {}),
            ...(isSelf && privateDetails?.gender ? { gender: privateDetails.gender, gender_custom: privateDetails.gender_custom } : {}),
            ...(isSelf && (privateDetails?.location || privateDetails?.location_city)
              ? {
                  location: privateDetails.location || '',
                  location_place_name: privateDetails.location_place_name || '',
                  location_city: privateDetails.location_city || '',
                  location_state: privateDetails.location_state || '',
                  location_country: privateDetails.location_country || ''
                }
              : {}),
            privacy_settings: isSelf
              ? normalizePrivacySettings(privateDetails?.privacy_settings || savedWizardMeta.privacy_settings, Boolean(dbProfile.is_private))
              : {}
          };
        }
      } else {
        userObj = { ...userObj, ...savedWizardMeta, ...savedLocationData };
      }

      if (isMountedRef?.current !== false) {
        if (userObj) setProfileData(userObj);
        if (statsTrackerRef.current.isCurrent(statsToken)) setStats(statsData);
        setLoadingProfile(false);
      }
    } catch (err) {
      console.error('[Profile] fetchProfileDetails error:', err);
      if (isMountedRef?.current !== false) {
        setProfileError('Unable to load profile.');
        setLoadingProfile(false);
      }
    }
  }, [activeUserId, isSelf, currentUser, targetUser]);

  // 2. Fetch User Posts
  const fetchUserPosts = useCallback(async (isMountedRef?: { current: boolean }) => {
    if (!activeUserId) return;
    try {
      if (isMountedRef?.current !== false) setLoadingPosts(true);
      const posts = await getPostsByAuthor(activeUserId);
      if (isMountedRef?.current !== false) {
        setUserPosts(posts || []);
        setLoadingPosts(false);
      }
    } catch (err) {
      console.error('[Profile] fetchUserPosts error:', err);
      if (isMountedRef?.current !== false) setLoadingPosts(false);
    }
  }, [activeUserId]);

  // One per-profile stats refresh tracker so slower, older reads cannot overwrite newer counts.
  const statsTrackerRef = useRef(createStatsRefreshTracker());
  useEffect(() => {
    statsTrackerRef.current.setProfile(activeUserId || '');
  }, [activeUserId]);

  const refreshProfileStats = useCallback(
    (isAlive?: () => boolean) => {
      if (!activeUserId) return;
      const token = statsTrackerRef.current.begin(activeUserId);
      getProfileStats(activeUserId)
        .then((s) => {
          if ((isAlive ? isAlive() : true) && statsTrackerRef.current.isCurrent(token)) {
            setStats(s);
          }
        })
        .catch(() => {});
    },
    [activeUserId]
  );

  useEffect(() => {
    const isMounted = { current: true };
    fetchProfileDetails(isMounted);
    fetchUserPosts(isMounted);

    // Subscribe to post mutations
    const unsubPost = subscribeToPostState(() => {
      fetchUserPosts(isMounted);
      refreshProfileStats(() => isMounted.current);
    });

    // Subscribe to profile mutations
    const unsubProfile = subscribeToProfileState(() => {
      fetchProfileDetails(isMounted);
    });

    return () => {
      isMounted.current = false;
      statsTrackerRef.current.invalidate();
      unsubPost();
      unsubProfile();
    };
  }, [fetchProfileDetails, fetchUserPosts, refreshProfileStats, activeUserId]);

  // 3. Fetch Follow Status & live follower/following counts (including own profile)
  useEffect(() => {
    if (!activeUserId) return;
    let isSubscribed = true;

    async function checkStatus() {
      if (isSelf || !currentUser?.id || !activeUserId) return;
      try {
        const info = await getFollowStatus(currentUser.id, activeUserId);
        if (isSubscribed) setFollowInfo(info);
      } catch (err) {
        console.error('[Profile] checkStatus error:', err);
      }
    }

    const refreshStats = () => refreshProfileStats(() => isSubscribed);

    if (!isSelf) checkStatus();

    // 1. Subscribe to local state updates
    const unsubLocal = subscribeToLocalState(() => {
      if (!isSubscribed) return;
      if (!isSelf) checkStatus();
      refreshStats();
    });

    // 2. Subscribe to block state updates
    const unsubBlock = subscribeToBlockState(() => {
      if (!isSubscribed) return;
      if (!isSelf) checkStatus();
      refreshStats();
    });

    // 3. Subscribe to Supabase Realtime changes for follow_requests
    let channel: any = null;
    if (isSupabaseConfigured && currentUser?.id) {
      channel = supabase
        .channel(`follow_status:${currentUser.id}_${activeUserId}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'follow_requests'
          },
          (payload: any) => {
            if (!isSubscribed) return;
            const { touchesProfile, touchesPair } = classifyFollowRealtimeEvent(payload, activeUserId, currentUser.id);
            if (touchesProfile) refreshStats();
            if (!isSelf && touchesPair) {
              checkStatus();
            }
          }
        )
        .subscribe(
          onReconnect(() => {
            if (!isSubscribed) return;
            if (!isSelf) void checkStatus();
            refreshStats();
          })
        );
    }

    return () => {
      isSubscribed = false;
      unsubLocal();
      unsubBlock();
      if (channel) {
        supabase.removeChannel(channel);
      }
    };
  }, [isSelf, currentUser?.id, activeUserId, refreshProfileStats]);

  // 3b. Fetch & live-sync privacy-enforced activity status for another user's profile
  useEffect(() => {
    setActivityStatus(null);
    if (isSelf || !currentUser?.id || !activeUserId || followInfo?.isBlocked || !isSupabaseConfigured) return;
    let active = true;
    const load = () => {
      getProfileActivityStatus(activeUserId).then((next) => {
        if (active) setActivityStatus(next);
      });
    };
    load();
    const unsubPresence = getChatClient(currentUser.id).subscribePresence((event) => {
      if (active && event.user_id === activeUserId) {
        setActivityStatus({ online: event.online, last_seen_at: event.last_seen_at });
      }
    });
    const onVisible = () => {
      if (document.visibilityState === 'visible') load();
    };
    const timer = window.setInterval(onVisible, 60_000);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      unsubPresence();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [isSelf, currentUser?.id, activeUserId, followInfo?.isBlocked, followInfo?.status]);

  // Follow and block actions show their result at once. If it could not be saved,
  // the earlier state comes back with a message.
  const isChangingFollow = useRef(false);
  const changeFollow = async (
    next: any,
    followersBy: number,
    save: () => Promise<any>,
    done: (res: any) => void,
    failed: string
  ) => {
    if (!currentUser?.id || !activeUserId || isChangingFollow.current) return;
    isChangingFollow.current = true;
    const previous = followInfo;
    const addFollowers = (by: number) =>
      setStats((prev) => ({ ...prev, followersCount: Math.max(0, prev.followersCount + by) }));
    setFollowInfo(next);
    if (followersBy) addFollowers(followersBy);
    let message: string | null = null;
    try {
      const res = await save();
      if (res?.success) done(res);
      else message = res?.error || failed;
    } catch (err) {
      console.error('[Profile] Follow or block action failed:', err);
      message = failed;
    }
    if (message) {
      setFollowInfo(previous);
      if (followersBy) addFollowers(-followersBy);
      toast.error(message);
    }
    isChangingFollow.current = false;
  };

  const syncProfileStats = () => refreshProfileStats();

  const handleFollow = async () => {
    // If currently following or requested, clicking unfollows / cancels only our outgoing relationship.
    if (followInfo.status === 'accepted' || followInfo.status === 'pending_sent') {
      const wasAccepted = followInfo.status === 'accepted';
      return changeFollow(
        {
          ...followInfo,
          status: followInfo.incomingRequest ? 'pending_received' : 'none',
          request: followInfo.incomingRequest || null
        },
        wasAccepted ? -1 : 0,
        () => removeFollow(currentUser!.id, activeUserId),
        () => {
          toast.success(wasAccepted ? 'Unfollowed successfully.' : 'Follow request cancelled.');
          syncProfileStats();
        },
        'Failed to remove follow.'
      );
    }

    const isTargetPrivate = Boolean(profileData?.is_private || profileData?.isPrivate);
    const optimisticStatus = isTargetPrivate ? followInfo.status : 'accepted';
    const optimisticDelta = isTargetPrivate ? 0 : 1;

    return changeFollow(
      { ...followInfo, status: optimisticStatus },
      optimisticDelta,
      () => sendFollowRequest(currentUser!.id, activeUserId),
      (res) => {
        const finalStatus = res.status === 'accepted' ? 'accepted' : 'pending_sent';
        setFollowInfo((prev: any) => ({
          ...prev,
          status: finalStatus,
          request: res.request || prev.request
        }));
        syncProfileStats();
        toast.success(finalStatus === 'accepted' ? 'Following!' : 'Follow request sent!');
      },
      'Failed to send follow request.'
    );
  };

  const handleAccept = () => {
    const requestId = followInfo.incomingRequest?.id || followInfo.request?.id;
    const nextStatus = followInfo.status === 'pending_received' ? 'none' : followInfo.status;
    return changeFollow(
      { ...followInfo, status: nextStatus, followsMe: true, incomingRequest: null, request: nextStatus === 'none' ? null : followInfo.request },
      0,
      () => respondToFollowRequest(requestId, currentUser!.id, activeUserId, 'accepted'),
      () => {
        toast.success('Follow request accepted.');
        syncProfileStats();
      },
      'Failed to accept follow request.'
    );
  };

  const handleReject = () => {
    if (!currentUser?.id || !activeUserId) return;
    setShowRejectModal(true);
  };

  const BLOCKED = { status: 'blocked_by_me', isBlocked: true, blockedByMe: true, request: null, followsMe: false, incomingRequest: null };

  const handleRejectOnly = () => {
    const requestId = followInfo.incomingRequest?.id || followInfo.request?.id;
    const nextStatus = followInfo.status === 'pending_received' ? 'none' : followInfo.status;
    void changeFollow(
      { ...followInfo, status: nextStatus, incomingRequest: null, request: nextStatus === 'none' ? null : followInfo.request },
      0,
      () => respondToFollowRequest(requestId, currentUser!.id, activeUserId, 'rejected'),
      () => {
        toast.info('Follow request declined.');
        syncProfileStats();
      },
      'Failed to decline follow request.'
    );
  };

  const handleRejectAndBlock = () => {
    const requestId = followInfo.incomingRequest?.id || followInfo.request?.id;
    void changeFollow(
      BLOCKED,
      0,
      () => rejectAndBlockUser(activeUserId, requestId, currentUser!.id),
      () => {
        toast.success('User blocked.');
        syncProfileStats();
      },
      'Failed to block user.'
    );
  };

  const [showReport, setShowReport] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [confirmBlock, setConfirmBlock] = useState(false);

  const handleBlock = () => {
    setConfirmBlock(false);
    void changeFollow(
      BLOCKED,
      0,
      () => blockUser(currentUser!.id, activeUserId),
      () => toast.success('Member blocked. You will no longer see their content.'),
      'Failed to block this member.'
    );
  };

  const handleUnblock = () =>
    changeFollow(
      { status: 'none', request: null },
      0,
      () => unblockUser(currentUser!.id, activeUserId),
      () => toast.success('User unblocked.'),
      'Failed to unblock user.'
    );

  const handleStartChat = async () => {
    if (!onOpenConversation || isSelf || !currentUser?.id || !activeUserId) return;
    setLoadingAction(true);
    try {
      const conversation = await getOrCreateDirectConversation(currentUser.id, activeUserId);
      setLoadingAction(false);
      if (conversation?.error) {
        toast.error(conversation.error);
        return;
      }
      onOpenConversation(conversation);
    } catch (err) {
      setLoadingAction(false);
      console.error('[Profile] Start chat error:', err);
      toast.error('Unable to open direct message. Please try again.');
    }
  };

  // Save profile updates from ProfileSetupWizard or ProfileEditModal
  const handleSaveProfile = async (updates: any) => {
    if (!currentUser?.id) return;

    try {
      const saved = await updateBasicProfile(currentUser.id, updates);
      const visibility = updates.privacy_settings?.profile_visibility;
      const privateFlag = visibility
        ? { is_private: isPrivateVisibility(visibility), isPrivate: isPrivateVisibility(visibility) }
        : {};
      if (updateAuthProfile) {
        updateAuthProfile({ ...updates, ...privateFlag });
      }
      setProfileData((prev: any) => ({
        ...prev,
        ...updates,
        ...privateFlag,
        avatar_url: updates.avatarUrl || updates.avatar_url || prev?.avatar_url
      }));

      void queryClient.invalidateQueries({ queryKey: ['my-verification'] });
      setIsWizardOpen(false);
      if (saved?._notice) {
        toast.warning(saved._notice);
      } else {
        toast.success('Profile updated successfully.');
      }
    } catch (err: any) {
      console.error('[Profile] Save profile error:', err);
      // The form stays open and shows the message, so nothing typed is lost
      throw err;
    }
  };

  useEffect(() => {
    if (!openEditor || !isSelf || loadingProfile) return;
    setWizardInitialStep(1);
    setIsWizardOpen(true);
    onEditorOpened?.();
  }, [openEditor, isSelf, loadingProfile, onEditorOpened]);

  // The edit form closes and the profile changes at once. If it could not be saved, the old profile
  // comes back with a message, and the form opens again with everything that was typed.
  const [unsavedEdit, setUnsavedEdit] = useState<any>(null);
  const handleEditProfile = (updates: any) => {
    const before = profileData;
    const edited = { ...before, ...updates, username: updates.username || before?.username };
    setProfileData({ ...edited, avatar_url: updates.avatar_url || before?.avatar_url });
    handleSaveProfile(updates).catch((err: any) => {
      setProfileData(before);
      setUnsavedEdit(edited);
      setShowEditModal(true);
      toast.error(err?.message || 'Failed to save changes.');
    });
  };

  const handleOpenWizardAtStep = (stepNumber: number) => {
    setWizardInitialStep(stepNumber);
    setIsWizardOpen(true);
  };

  // Loading State
  if (loadingProfile && !profileData) {
    return (
      <div className="main-content">
        <div className="content-card" style={{ padding: '60px 20px', textAlign: 'center', color: 'var(--text-muted)' }}>
          <div style={{ fontSize: '14px', fontWeight: 600 }}>Loading profile...</div>
        </div>
      </div>
    );
  }

  // Error State
  if (profileError && !profileData) {
    return (
      <div className="main-content">
        <div className="content-card" style={{ padding: '40px 20px', textAlign: 'center' }}>
          <div style={{ fontSize: '32px', marginBottom: '12px' }}>⚠️</div>
          <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-main)', margin: '0 0 8px 0' }}>
            Unable to load profile.
          </h3>
          <button
            type="button"
            onClick={() => fetchProfileDetails({ current: true })}
            style={{
              padding: '8px 18px',
              borderRadius: '10px',
              backgroundColor: 'var(--sinc-brand)',
              color: '#ffffff',
              border: 'none',
              fontWeight: 700,
              fontSize: '13px',
              cursor: 'pointer'
            }}
          >
            Try Again
          </button>
        </div>
      </div>
    );
  }

  // Multi-step Profile Setup / Edit Wizard (Image flow)
  if (isWizardOpen && isSelf) {
    return (
      <div className="main-content profile-wizard-page">
        <div className="content-card profile-wizard-card">
          <ProfileSetupWizard
            profileUser={profileData}
            initialStep={wizardInitialStep}
            onSave={handleSaveProfile}
            onCancel={() => setIsWizardOpen(false)}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="main-content profile-page-content">
      {terms.dialog}
      <div className="content-card profile-content-card">
        {sharing && activeUserId && <ShareSheet item={{ kind: 'profile', id: activeUserId }} onClose={() => setSharing(false)} />}
        {showReport && activeUserId && (
          <ReportDialog
            open
            targetType="profile"
            targetId={activeUserId}
            authorName={profileData?.name}
            onClose={() => setShowReport(false)}
            onBlockAuthor={() => setConfirmBlock(true)}
          />
        )}
        <Dialog
          open={confirmBlock}
          onClose={() => setConfirmBlock(false)}
          title={`Block ${profileData?.name || 'this member'}?`}
          description="They will not be able to message you or see your content, and you will not see theirs. They are not notified. You can unblock them in Settings."
          footer={
            <>
              <button type="button" className="sinc-btn sinc-btn-ghost" onClick={() => setConfirmBlock(false)}>Cancel</button>
              <button type="button" className="sinc-btn sinc-btn-danger" onClick={handleBlock}>Block</button>
            </>
          }
        >
          {null}
        </Dialog>
        {/* 1. PINNED PROFILE HEADER */}
        <div
          className="profile-pinned-header-container"
          onWheel={handleHeaderWheel}
        >
          <ProfileHeader
            profileUser={profileData}
            isSelf={isSelf}
            followInfo={followInfo}
            activityStatus={!isSelf && !followInfo?.isBlocked ? activityStatus : null}
            loadingAction={loadingAction}
            onFollow={handleFollow}
            onAccept={handleAccept}
            onReject={handleReject}
            onUnblock={handleUnblock}
            onShare={currentUser?.id && activeUserId ? () => setSharing(true) : undefined}
            onReport={!isSelf && currentUser?.id ? () => setShowReport(true) : undefined}
            onBlock={!isSelf && currentUser?.id ? () => setConfirmBlock(true) : undefined}
            onStartChat={handleStartChat}
            onOpenEdit={() => setIsWizardOpen(true)}
            onOpenCreatePost={() => onOpenCreatePost?.()}
            onOpenMenu={onOpenMenu}
            onBack={onBack}
            stats={stats}
            onOpenFollowers={() => setShowFollowersModal(true)}
            onOpenFollowing={() => setShowFollowingModal(true)}
            onScrollToPosts={() => {
              const el = document.querySelector('.profile-tabs-header-bar') || document.getElementById('my-posts');
              if (el) {
                el.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }
            }}
            onOpenProfileDetails={() => {
              if (onOpenProfileDetails) {
                onOpenProfileDetails(profileData || targetUser || currentUser);
              }
            }}
          />
        </div>

        {/* 2. SCROLLABLE LOWER PROFILE BODY */}
        <div
          className="profile-scrollable-body"
          id="profile-scrollable-body"
          ref={scrollBodyRef}
        >
          {isSelf && activeUserId && <VerificationCard userId={activeUserId} onOpenStep={handleOpenWizardAtStep} />}

        {/* 3. PROFILE TABS BAR */}
        <div className="profile-tabs-header-bar" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeProfileTab === 'posts'}
            className={`profile-tab-button ${activeProfileTab === 'posts' ? 'active' : ''}`}
            onClick={() => setActiveProfileTab('posts')}
          >
            <FileText size={15} />
            <span>Posts</span>
            <span className="profile-tab-counter">{stats?.postsCount ?? 0}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeProfileTab === 'projects'}
            className={`profile-tab-button ${activeProfileTab === 'projects' ? 'active' : ''}`}
            onClick={() => setActiveProfileTab('projects')}
          >
            <FolderGit2 size={15} />
            <span>Projects</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeProfileTab === 'experience'}
            className={`profile-tab-button ${activeProfileTab === 'experience' ? 'active' : ''}`}
            onClick={() => setActiveProfileTab('experience')}
          >
            <Briefcase size={15} />
            <span>Experience</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeProfileTab === 'education'}
            className={`profile-tab-button ${activeProfileTab === 'education' ? 'active' : ''}`}
            onClick={() => setActiveProfileTab('education')}
          >
            <GraduationCap size={15} />
            <span>Education</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeProfileTab === 'about'}
            className={`profile-tab-button ${activeProfileTab === 'about' ? 'active' : ''}`}
            onClick={() => setActiveProfileTab('about')}
          >
            <Info size={15} />
            <span>About</span>
          </button>
        </div>

        {/* 4. TAB CONTENTS WITH PRIVACY CHECK */}
        {(() => {
          const isPrivate = profileData?.is_private || profileData?.isPrivate;
          const isAcceptedFollower = followInfo?.status === 'accepted';
          const canViewRestricted = isSelf || !isPrivate || isAcceptedFollower;

          if (!canViewRestricted) {
            return (
              <div className="profile-private-lock-card">
                <div className="lock-icon-circle">
                  <Lock size={30} className="text-blue" />
                </div>
                <h3>This Account is Private</h3>
                <p>Follow @{profileData?.username || 'user'} to see their posts, projects, and professional background.</p>
              </div>
            );
          }

          // TAB 1: POSTS
          if (activeProfileTab === 'posts') {
            return (
              <div id="my-posts" className="profile-section-card">
                <div className="section-card-header">
                  <h3>{isSelf ? 'My Posts' : `Posts by ${profileData?.name || 'User'}`}</h3>
                  {isSelf && (
                    <button
                      type="button"
                      onClick={() => onOpenCreatePost?.()}
                      className="section-add-btn"
                    >
                      + Add Post
                    </button>
                  )}
                </div>

                {loadingPosts ? (
                  <PostCardsLoading />
                ) : userPosts.length === 0 ? (
                  <div className="section-empty-box">
                    {isSelf ? 'You have not posted yet. Share a project, a question or something you learned.' : 'No posts yet.'}
                    {isSelf && (
                      <div>
                        <button
                          type="button"
                          className="sinc-btn sinc-btn-primary sinc-empty-action"
                          onClick={() => onOpenCreatePost?.()}
                        >
                          Write your first post
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="profile-posts-list">
                    {userPosts.map((post) => (
                      <PostCard
                        key={post.id}
                        post={post}
                        summary={summaries[post.id]}
                        onOpen={onNavigateToPostView}
                        onNavigateToProfile={onNavigateToProfile}
                        onSelectTopic={onSelectTopic}
                        onChanged={(saved) => setUserPosts((prev) => prev.map((p) => (p.id === saved.id ? saved : p)))}
                        onGone={(gone) => {
                          const left = userPosts.filter((p) => !gone(p));
                          setUserPosts(left);
                          setStats((prev) => ({ ...prev, postsCount: Math.max(0, prev.postsCount - (userPosts.length - left.length)) }));
                        }}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          }

          // TAB 2: PROJECTS
          if (activeProfileTab === 'projects') {
            if (isSelf) return <ProjectsPage embedded onViewAllUpdates={onViewAllUpdates as any} />;
            return (
              <ProfileProjects
                projects={projectsList as any}
                isOwner={false}
                onOpenAddProject={() => {}}
                onOpenEditProject={() => {}}
                onDeleteProject={() => {}}
                onOpenPostModal={() => {}}
                onOpenUpdateModal={() => {}}
                onViewAllUpdates={onViewAllUpdates as any}
              />
            );
          }

          // TAB 3: EXPERIENCE
          if (activeProfileTab === 'experience') {
            if (isSelf) return <ExperiencePage embedded onViewAllUpdates={onViewAllUpdates as any} />;
            return (
              <ProfileExperience
                experiences={experienceList as any}
                isOwnProfile={false}
                onViewAllUpdates={onViewAllUpdates as any}
              />
            );
          }

          // TAB 4: EDUCATION
          if (activeProfileTab === 'education') {
            if (isSelf) return <EducationPage embedded onViewAllUpdates={onViewAllUpdates as any} />;
            return (
              <ProfileEducation
                educationList={educationList as any}
                isOwnProfile={false}
                onViewAllUpdates={onViewAllUpdates as any}
              />
            );
          }

          // TAB 5: ABOUT
          if (activeProfileTab === 'about') {
            return (
              <div className="profile-section-card profile-about-card">
                <div className="section-card-header">
                  <h3>About & Domains</h3>
                </div>

                <div className="about-content-body">
                  <div className="about-bio-section">
                    <h4>Biography</h4>
                    <p>{profileData?.bio || 'No biography added yet.'}</p>
                  </div>

                  {Array.isArray(profileData?.skills) && profileData.skills.length > 0 && (
                    <div className="about-skills-section">
                      <h4>Skills & Tech Stack</h4>
                      <div className="skills-chips-row">
                        {profileData.skills.map((skill: string, idx: number) => (
                          <span key={idx} className="skill-chip">{skill}</span>
                        ))}
                      </div>
                    </div>
                  )}

                  {Array.isArray(profileData?.domains) && profileData.domains.length > 0 && (
                    <div className="about-domains-section">
                      <h4>Active Domain Hubs</h4>
                      <div className="domains-chips-row">
                        {profileData.domains.map((dom: string, idx: number) => (
                          <span key={idx} className="domain-chip">#{dom}</span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          }

          return null;
        })()}
        </div>
      </div>

      {/* EDIT PROFILE MODAL (PHASE 1) */}
      {showEditModal && isSelf && (
        <ProfileEditModal
          profileUser={unsavedEdit || profileData}
          onSave={handleEditProfile}
          onClose={() => {
            setShowEditModal(false);
            setUnsavedEdit(null);
          }}
        />
      )}

      {/* PROFILE SETUP / EDIT WIZARD (9-STEP SYSTEM) */}
      {isWizardOpen && isSelf && (
        <ProfileSetupWizard
          profileUser={profileData}
          initialStep={wizardInitialStep}
          onSave={handleSaveProfile}
          onCancel={() => setIsWizardOpen(false)}
        />
      )}

      {/* FOLLOWERS MODAL */}
      {showFollowersModal && (
        <ProfileFollowersModal
          userId={activeUserId}
          onClose={() => setShowFollowersModal(false)}
          onSelectUser={(user) => {
            if (onNavigateToProfile) onNavigateToProfile(user);
          }}
        />
      )}

      {/* FOLLOWING MODAL */}
      {showFollowingModal && (
        <ProfileFollowingModal
          userId={activeUserId}
          onClose={() => setShowFollowingModal(false)}
          onSelectUser={(user) => {
            if (onNavigateToProfile) onNavigateToProfile(user);
          }}
        />
      )}

      {/* REJECT & BLOCK CONFIRMATION MODAL */}
      <RejectFollowRequestModal
        isOpen={showRejectModal}
        targetUser={profileData}
        onClose={() => setShowRejectModal(false)}
        onRejectOnly={handleRejectOnly}
        onRejectAndBlock={handleRejectAndBlock}
        loading={loadingAction}
      />
    </div>
  );
}
