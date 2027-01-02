'use client';

import React, { useState, useEffect, useCallback, Suspense, lazy } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { useSessionStartup, saveReturnUrl } from './lib/sessionStartup';
import TopHeader from './components/TopHeader';
import SidebarNavigation from './components/SidebarNavigation';
import DomainShortcutRail from './components/DomainShortcutRail';
import BottomNav from './components/BottomNav';
import BrandLogo from './components/brand/BrandLogo';
import ErrorBoundary from './components/common/ErrorBoundary';

import LinkedStory from './components/LinkedStory';
import { type AppLink, onAppLink } from './lib/appLinks';
import { forgetFeed } from './lib/feedMemory';
import type { FormattedPost } from './lib/postService';
import MemberNotices from './components/moderation/MemberNotices';

// Each screen's code loads when it is needed; the one in the address starts loading at once (see startView below).
const Feed = lazyView(() => import('./views/Feed'));
const DomainList = lazyView(() => import('./views/DomainList'));
const Domain = lazyView(() => import('./views/Domain'));
const DomainChat = lazyView(() => import('./views/DomainChat'));
const MessagesPage = lazyView(() => import('./views/MessagesPage'));
const PostView = lazyView(() => import('./views/PostView'));
const Search = lazyView(() => import('./views/Search'));
const Profile = lazyView(() => import('./views/Profile'));
const Notifications = lazyView(() => import('./views/Notifications'));
const ConfirmTerms = lazyView(() => import('./views/ConfirmTerms'));
const ReelsView = lazy(() => import('./views/ReelsView'));
const Settings = lazy(() => import('./views/Settings'));
const ProfileDetails = lazy(() => import('./views/ProfileDetails'));
const ProfileMenu = lazy(() => import('./views/ProfileMenu'));
const SavedPosts = lazy(() => import('./views/SavedPosts'));
const ProjectsPage = lazy(() => import('./views/ProjectsPage'));
const ExperiencePage = lazy(() => import('./views/ExperiencePage'));
const EducationPage = lazy(() => import('./views/EducationPage'));
const CertificationsPage = lazy(() => import('./views/CertificationsPage'));
const AchievementsPage = lazy(() => import('./views/AchievementsPage'));
const ItemUpdatesPage = lazy(() => import('./views/ItemUpdatesPage'));
const CreatePost = lazy(() => import('./views/CreatePost'));
const UpdateStoryViewer = lazy(() => import('./views/UpdateStoryViewer'));
const ForgotPassword = lazy(() => import('./views/ForgotPassword'));
const SetNewPassword = lazy(() => import('./views/ForgotPassword').then((m) => ({ default: m.SetNewPassword })));
const NewMemberSetup = lazy(() => import('./components/profile/NewMemberSetup'));

function PageLoadingFallback() {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '200px',
        width: '100%',
        color: 'var(--text-muted)',
        fontSize: '13px'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <div
          style={{
            width: '18px',
            height: '18px',
            border: '2px solid rgba(40, 120, 255, 0.2)',
            borderTopColor: 'var(--sinc-brand)',
            borderRadius: '50%',
            animation: 'spin 0.8s linear infinite'
          }}
        />
        <span>Loading...</span>
      </div>
    </div>
  );
}

import { getProfileByUsername, updateBasicProfile } from './lib/profileService';

import { useConversations } from './messaging/hooks/useConversations';
import { useLiveNotifications, useNotifications } from './notifications/hooks/useNotifications';
import { checkIsDomainMember } from './lib/domainUtils';
import { isPrivateVisibility } from './lib/privacySettings';
import { useMessagingSession } from './messaging/hooks/useChat';
import { getOrCreateDirectConversation } from './messaging/services/conversationService';
import { domains, FEED_CATEGORIES } from './data/mockData';
import { getDomain } from '@sinc/shared';
import { parseRoute, pushRoute, replaceRoute } from './lib/routeUtils';
import { lazyView } from './lib/lazyView';
import Login from './views/Login';
import SignUp from './views/SignUp';
import { useMediaQuery, DESKTOP_QUERY } from './lib/useMediaQuery';
import CommandPalette from './components/CommandPalette';
import { useToast } from './context/ToastContext';

/** The screens the menus lead to. They load when the browser has nothing else to do, so opening one is instant. */
const MAIN_VIEWS = [Feed, Search, MessagesPage, Profile, Notifications, DomainList, PostView, Domain, DomainChat];

/** Starts loading the first screen while the login is still being checked. */
function startView() {
  let memberId: string | undefined;
  try {
    const key = Object.keys(localStorage).find((name) => /^sb-.+-auth-token$/.test(name));
    memberId = key && JSON.parse(localStorage.getItem(key)!)?.user?.id;
  } catch {}
  const { tab, domainSubView, profileSubView = 'view' } = parseRoute();
  if (!memberId) return; // the login and sign-up forms are small and come with this file
  if (tab === 'domains') return (domainSubView === 'chat' ? DomainChat : domainSubView === 'domain' ? Domain : DomainList).preload();
  if (tab === 'profile' && profileSubView === 'view') return Profile.preload();
  if (tab === 'home') void import('./lib/postService').then((m) => m.startFeed(memberId)).catch(() => undefined);
  const first = { home: Feed, messages: MessagesPage, search: Search, notifications: Notifications, 'post-view': PostView }[tab];
  first?.preload();
}
if (typeof window !== 'undefined') startView();

/** The rail switches between hubs too, so it leaves out the topics that have none. */
const RAIL_CATEGORIES = FEED_CATEGORIES.filter((c) => c.id === 'all' || getDomain(c.id));

function isUuid(str: string): boolean {
  if (typeof str !== 'string') return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);
}

/** Opens the @names, #tags and videos pressed anywhere in the app. */
function AppLinks({ onLink }: { onLink: (link: AppLink) => void }) {
  useEffect(() => onAppLink(onLink), [onLink]);
  return null;
}

function AppContent() {
  const { user, isAuthenticated, isResettingPassword, authRoute, loadingSession, logout, updateProfile: updateAuthProfile } = useAuth();
  const toast = useToast();
  const currentUserId = isAuthenticated ? user?.id : null;
  useMessagingSession(currentUserId);
  const { unreadCount: unreadMessagesCount } = useConversations(currentUserId);
  useLiveNotifications(currentUserId);
  const { unreadCount: unreadNotificationsCount } = useNotifications(currentUserId);

  // Parse initial route from address bar on page load or refresh
  const initialRoute = React.useMemo(() => {
    return parseRoute(
      typeof window !== 'undefined' ? window.location.pathname : '/',
      typeof window !== 'undefined' ? window.location.hash : '',
      typeof window !== 'undefined' ? window.location.search : ''
    );
  }, []);

  const [activeTab, setActiveTab] = useState(initialRoute.tab || 'home');
  // What the search page starts with. Another number starts it anew.
  const [searchFor, setSearchFor] = useState({ query: '', number: 0 });
  const [linkedStoryId, setLinkedStoryId] = useState(initialRoute.activeStoryId ?? null);

  // The videos lie over the screen they were opened from, which stays as it is. `over`: that screen is one step back.
  const [reels, setReels] = useState<{ id: string | null; post?: FormattedPost; over?: boolean } | null>(initialRoute.reels ? { id: initialRoute.activeReelId ?? null } : null);
  const openReels = (post?: FormattedPost) => {
    setReels({ id: post?.id ?? null, post, over: true });
    pushRoute({ reels: true, activeReelId: post?.id });
  };
  const closeReels = () => {
    if (reels?.over) return window.history.back(); // the address decides, see handlePopState
    setReels(null);
    replaceRoute({ tab: 'home' });
  };

  const handleNavigateToReturnUrl = useCallback((url: string) => {
    // The admin area is not part of this app; it loads as its own page.
    if (/^\/admin(\/|\?|$)/.test(url)) {
      window.location.assign(url);
      return;
    }
    const [path, search = ''] = url.split('?');
    const parsed = parseRoute(path, undefined, search && `?${search}`);
    setLinkedStoryId(parsed.activeStoryId ?? null);
    setReels(parsed.reels ? { id: parsed.activeReelId ?? null } : null);
    setActiveCommentId(parsed.activeCommentId ?? null);
    if (parsed.tab === 'post-view' && parsed.activePostId) {
      setActivePostId(parsed.activePostId);
      setActiveTab('post-view');
    } else if (parsed.tab === 'domains') {
      setActiveTab('domains');
      if (parsed.activeDomainId) setActiveDomainId(parsed.activeDomainId);
      if (parsed.domainSubView) setDomainSubView(parsed.domainSubView);
      if (parsed.channelId) setSelectedChannel({ id: parsed.channelId, title: parsed.channelId });
    } else if (parsed.tab === 'messages') {
      setActiveTab('messages');
      if (parsed.conversationId) setSelectedConversation({ id: parsed.conversationId });
      if (parsed.messagesSubView) setMessagesSubView(parsed.messagesSubView);
    } else if (parsed.tab === 'profile') {
      setActiveTab('profile');
      if (parsed.profileSubView) setProfileSubView(parsed.profileSubView);
      if (parsed.targetUserId) setSelectedProfileUser({ id: parsed.targetUserId });
    } else {
      setActiveTab(parsed.tab || 'home');
    }
    pushRoute(parsed);
  }, []);

  const {
    startupTimedOut,
    handleRetry,
    handleGoToSignIn
  } = useSessionStartup({
    isAuthenticated,
    loadingSession,
    onNavigateToReturnUrl: handleNavigateToReturnUrl
  });

  const [activeDomainId, setActiveDomainId] = useState(initialRoute.activeDomainId || 'tech');

  // Domain sub-navigation state
  const [domainSubView, setDomainSubView] = useState<string>(initialRoute.domainSubView || 'list'); // 'list' | 'domain' | 'chat'
  const [selectedChannel, setSelectedChannel] = useState<any>(
    initialRoute.channelId ? { id: initialRoute.channelId, title: initialRoute.channelId } : null
  );

  // Messages sub-navigation state
  const [messagesSubView, setMessagesSubView] = useState<string>(initialRoute.messagesSubView || 'list'); // 'list' | 'detail'
  const [selectedConversation, setSelectedConversation] = useState<any>(
    initialRoute.conversationId ? { id: initialRoute.conversationId } : null
  );

  // Profile sub-navigation state
  const [selectedProfileUser, setSelectedProfileUser] = useState<any>(
    initialRoute.targetUserId ? { id: initialRoute.targetUserId } : null
  );
  const [profileOriginTab, setProfileOriginTab] = useState<string>('search');
  const [profileSubView, setProfileSubView] = useState<string>(initialRoute.profileSubView || 'view');
  const [profileDetailsOrigin, setProfileDetailsOrigin] = useState<string>('view');
  const [activeUpdatesContext, setActiveUpdatesContext] = useState<any>(null);

  // Home Feed category state
  const [selectedFeedCategory, setSelectedFeedCategory] = useState<string>('all');
  const [selectedUpdateCategory, setSelectedUpdateCategory] = useState<string>('all');
  const [storyViewerGroup, setStoryViewerGroup] = useState<any>(null);
  const [storyViewerGroups, setStoryViewerGroups] = useState<any[]>([]);
  const [isResolvingConversation, setIsResolvingConversation] = useState<boolean>(false);
  const [targetPostId, setTargetPostId] = useState<string | null>(null);
  const [createPostInitialMediaType, setCreatePostInitialMediaType] = useState<string>('none');

  // Dedicated Post View navigation state
  const [activePostId, setActivePostId] = useState<string | null>(initialRoute.activePostId || null);
  const [activeCommentId, setActiveCommentId] = useState<string | null>(initialRoute.activeCommentId ?? null);
  const [activePostInitialData, setActivePostInitialData] = useState<any>(null);
  const [postViewReturnState, setPostViewReturnState] = useState<any>(null);

  // Independent Navigation Visibility Preferences
  /** Counts up when Settings is chosen in a menu, so an open section makes way for the start of Settings. */
  const [settingsVisit, setSettingsVisit] = useState(0);
  /** Edit profile was chosen in Settings: the profile opens with its form. */
  const [editProfileRequested, setEditProfileRequested] = useState(false);
  const [isLeftSidebarOpen, setIsLeftSidebarOpen] = useState(() => {
    try {
      // Below the desktop breakpoint the sidebar is a drawer over the page: always start closed.
      if (typeof window !== 'undefined' && !window.matchMedia(DESKTOP_QUERY).matches) return false;
      return localStorage.getItem('sinc_left_sidebar_open') !== 'false';
    } catch (e) {
      return true;
    }
  });

  const [showVerticalRail, setShowVerticalRail] = useState(() => {
    try {
      // Off by default: the labeled sidebar is the primary navigation. Members can turn it on in Settings.
      const stored = localStorage.getItem('sinc_show_vertical_rail');
      return stored !== null ? stored !== 'false' : false;
    } catch (e) {
      return false;
    }
  });

  const [showBottomNav, setShowBottomNav] = useState(() => {
    try {
      const stored = localStorage.getItem('sinc_show_bottom_nav');
      return stored !== null ? stored !== 'false' : true;
    } catch (e) {
      return true;
    }
  });

  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);

  // ⌘K / Ctrl+K anywhere, or "/" when not typing, opens the command palette.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = !!target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCommandPaletteOpen((open) => !open);
      } else if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setIsCommandPaletteOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const desktop = window.matchMedia(DESKTOP_QUERY);
    const handleNavPrefsSync = () => {
      try {
        const storedBottom = localStorage.getItem('sinc_show_bottom_nav');
        if (storedBottom !== null) setShowBottomNav(storedBottom !== 'false');
        const storedRail = localStorage.getItem('sinc_show_vertical_rail');
        if (storedRail !== null) setShowVerticalRail(storedRail !== 'false');
        // The saved choice is for the desktop sidebar; it must not open the drawer.
        const storedSidebar = localStorage.getItem('sinc_left_sidebar_open');
        if (storedSidebar !== null && desktop.matches) setIsLeftSidebarOpen(storedSidebar !== 'false');
      } catch (e) {}
    };
    const handleBreakpointChange = () => {
      let open = desktop.matches;
      try {
        open = open && localStorage.getItem('sinc_left_sidebar_open') !== 'false';
      } catch {}
      setIsLeftSidebarOpen(open);
    };

    window.addEventListener('sinc_nav_preferences_changed', handleNavPrefsSync);
    window.addEventListener('storage', handleNavPrefsSync);
    desktop.addEventListener('change', handleBreakpointChange);
    return () => {
      window.removeEventListener('sinc_nav_preferences_changed', handleNavPrefsSync);
      window.removeEventListener('storage', handleNavPrefsSync);
      desktop.removeEventListener('change', handleBreakpointChange);
    };
  }, []);

  const handleToggleLeftSidebar = () => {
    const next = !isLeftSidebarOpen;
    setIsLeftSidebarOpen(next);
    if (!isDesktop) return;
    try {
      localStorage.setItem('sinc_left_sidebar_open', String(next));
      window.dispatchEvent(new Event('sinc_nav_preferences_changed'));
    } catch (e) {}
  };

  // Filter available domains based on authenticated user's selected domain memberships
  const userDomains = React.useMemo(() => {
    const domainIds = user?.domains;
    if (Array.isArray(domainIds) && domainIds.length > 0) {
      const filtered = domains.filter((d) => checkIsDomainMember(domainIds, d.id, d.name));
      if (filtered.length > 0) return filtered;
    }
    return domains.slice(0, 5);
  }, [user?.domains]);

  // Any hub can be opened, joined or not; DomainChat enforces membership for the conversations.
  const activeDomain = domains.find((d) => d.id === activeDomainId) || domains[0];

  // The profile view loads authoritative data itself; no demo-data merge.
  const activeProfileUser = selectedProfileUser ?? null;

  const handleViewAllUpdates = (itemType: string, item: any) => {
    setActiveUpdatesContext({
      itemType,
      itemId: item.id,
      item,
      previousSubView: profileSubView
    });
    setProfileSubView('item-updates');
    pushRoute({ tab: 'profile', profileSubView: 'item-updates' });
  };

  // Browser history popstate handler — synchronizes application state with browser back/forward buttons
  useEffect(() => {
    const handlePopState = () => {
      const parsed = parseRoute(window.location.pathname, window.location.hash, window.location.search);
      setLinkedStoryId(parsed.activeStoryId ?? null);
      setReels(parsed.reels ? { id: parsed.activeReelId ?? null } : null);
      setActiveCommentId(parsed.activeCommentId ?? null);

      if (parsed.tab === 'post-view' && parsed.activePostId) {
        setActivePostId(parsed.activePostId);
        setActiveTab('post-view');
        return;
      }

      if (parsed.tab === 'home' && window.location.hash.startsWith('#post-')) {
        const hashId = window.location.hash.replace('#post-', '');
        if (isUuid(hashId)) {
          setActivePostId(hashId);
          setActiveTab('post-view');
          return;
        }
      }

      setActiveTab(parsed.tab || 'home');

      if (parsed.tab === 'messages') {
        setMessagesSubView(parsed.messagesSubView || 'list');
        if (parsed.conversationId) {
          setSelectedConversation((prev: any) => (prev?.id === parsed.conversationId ? prev : { id: parsed.conversationId }));
        } else {
          setSelectedConversation(null);
        }
      } else if (parsed.tab === 'domains') {
        setDomainSubView(parsed.domainSubView || 'list');
        if (parsed.activeDomainId) {
          setActiveDomainId(parsed.activeDomainId);
        }
        if (parsed.channelId) {
          setSelectedChannel((prev: any) => (prev?.id === parsed.channelId ? prev : { id: parsed.channelId, title: parsed.channelId }));
        } else {
          setSelectedChannel(null);
        }
      } else if (parsed.tab === 'profile') {
        setProfileSubView(parsed.profileSubView || 'view');
        if (parsed.targetUserId) {
          setSelectedProfileUser((prev: any) => (prev?.id === parsed.targetUserId ? prev : { id: parsed.targetUserId }));
        } else {
          setSelectedProfileUser(null);
        }
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Initial load check for direct #post-<uuid> links
  useEffect(() => {
    if (window.location.hash.startsWith('#post-')) {
      const hashId = window.location.hash.replace('#post-', '');
      if (isUuid(hashId)) {
        setActivePostId(hashId);
        setActiveTab('post-view');
      }
    }
  }, []);

  // The other screens, once the first one is there. Not for members who asked their browser to save data.
  useEffect(() => {
    if (loadingSession || (navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
    const views = isAuthenticated ? MAIN_VIEWS : [Feed];
    const load = () => views.forEach((view) => view.preload());
    const timer = window.setTimeout(() => (window.requestIdleCallback ? window.requestIdleCallback(load) : load()), 3000);
    return () => window.clearTimeout(timer);
  }, [isAuthenticated, loadingSession]);

  // Sync auth routes when authentication state changes and preserve safe deep link return URLs
  useEffect(() => {
    if (!loadingSession) {
      const lower = window.location.pathname.toLowerCase();
      if (isAuthenticated) {
        if (lower === '/login' || lower === '/signup' || lower === '/forgot-password') {
          replaceRoute({ tab: 'home' });
        }
      } else {
        if (lower !== '/login' && lower !== '/signup' && lower !== '/forgot-password') {
          const fullPath = window.location.pathname + window.location.search + window.location.hash;
          saveReturnUrl(fullPath);
          window.history.replaceState({ authRoute: 'login' }, '', '/login');
        }
      }
    }
  }, [isAuthenticated, loadingSession]);

  // Checking the session
  if (loadingSession) {
    if (startupTimedOut) {
      return (
        <div className="app-shell" style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'var(--bg-app)', padding: '24px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '20px', maxWidth: '420px', textAlign: 'center' }}>
            <BrandLogo size={72} alt="SINC" priority={true} />
            <div style={{ color: 'var(--text-primary)', fontSize: '18px', fontWeight: 600 }}>Connection taking longer than expected</div>
            <div style={{ color: 'var(--text-muted)', fontSize: '14px', lineHeight: 1.5 }}>
              Initialization timed out. You can retry connecting or proceed directly to sign in.
            </div>
            <div style={{ display: 'flex', gap: '12px', marginTop: '8px' }}>
              <button
                type="button"
                id="startup-retry-btn"
                onClick={handleRetry}
                style={{
                  padding: '10px 20px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--sinc-brand)',
                  color: '#ffffff',
                  fontWeight: 600,
                  fontSize: '14px',
                  border: 'none',
                  cursor: 'pointer'
                }}
              >
                Retry
              </button>
              <button
                type="button"
                id="startup-login-btn"
                onClick={handleGoToSignIn}
                style={{
                  padding: '10px 20px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--sinc-bg-surface-secondary)',
                  color: 'var(--text-secondary)',
                  fontWeight: 500,
                  fontSize: '14px',
                  border: '1px solid var(--sinc-border)',
                  cursor: 'pointer'
                }}
              >
                Go to Sign In
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="app-shell" style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'var(--bg-app)' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px' }}>
          <BrandLogo size={72} alt="SINC" priority={true} />
        </div>
      </div>
    );
  }

  // Signed out: Login, SignUp, ForgotPassword
  if (!isAuthenticated) {
    return (
      <div className="app-shell">
        <Suspense fallback={<PageLoadingFallback />}>
          {authRoute === 'signup' ? <SignUp /> : authRoute === 'forgot-password' ? <ForgotPassword /> : <Login />}
        </Suspense>
      </div>
    );
  }

  // The reset email signs the member in, so they choose a new password before anything else
  if (isResettingPassword) {
    return (
      <div className="app-shell">
        <Suspense fallback={<PageLoadingFallback />}>
          <SetNewPassword />
        </Suspense>
      </div>
    );
  }

  // Accounts created with Google skip the sign-up form, so they confirm 18+ and the terms here once
  if (user?.terms_required) {
    return (
      <div className="app-shell">
        <Suspense fallback={<PageLoadingFallback />}>
          <ConfirmTerms />
        </Suspense>
      </div>
    );
  }

  // New members set up their profile first, or choose to do it later
  if (user?.isNewUser && !user.onboarding_completed) {
    return (
      <div className="app-shell">
        <header className="profile-setup-header">
          <BrandLogo size={32} variant="lockup" />
        </header>
        <div className="profile-wizard-page">
          <Suspense fallback={<PageLoadingFallback />}>
            <NewMemberSetup
              profileUser={user as any}
              onSave={async (updates: any) => {
                if (user?.id) {
                  const saved = await updateBasicProfile(user.id, updates);
                  if (saved?._notice) {
                    toast.warning(saved._notice);
                  }
                }
                if (updateAuthProfile) {
                  const isPrivate = isPrivateVisibility(updates.privacy_settings?.profile_visibility);
                  await updateAuthProfile({ ...updates, is_private: isPrivate, isPrivate, onboarding_completed: true, isNewUser: false });
                }
                setActiveTab('home');
                pushRoute({ tab: 'home' });
              }}
              onCancel={async () => {
                try {
                  await updateAuthProfile({ isNewUser: false, onboarding_completed: true });
                } catch {
                  toast.error('We could not save that choice. Check your connection and try again.');
                  return;
                }
                setActiveTab('home');
                pushRoute({ tab: 'home' });
              }}
            />
          </Suspense>
        </div>
      </div>
    );
  }

  const handleNavigateToPost = (postId: string) => {
    if (!postId) return;
    setTargetPostId(postId);
    setActiveTab('home');
    pushRoute({ tab: 'home' });
  };

  const handleNavigateToPostView = (postId: any, returnContext: any = null) => {
    if (!postId) return;
    const ctx = returnContext || {
      activeTab,
      messagesSubView,
      selectedConversation,
      profileSubView
    };
    if (returnContext && returnContext.initialPost) {
      setActivePostInitialData(returnContext.initialPost);
    } else {
      setActivePostInitialData(null);
    }
    setPostViewReturnState(ctx);
    setActivePostId(postId);
    setActiveCommentId(returnContext?.commentId ?? null);
    setActiveTab('post-view');

    pushRoute({ tab: 'post-view', activePostId: postId }, returnContext?.commentId ? `?comment=${returnContext.commentId}` : '');
  };

  const handleBackFromPostView = () => {
    setActivePostInitialData(null);
    if (postViewReturnState) {
      const {
        activeTab: prevTab,
        messagesSubView: prevSubView,
        conversation,
        selectedConversation: prevConv,
        profileSubView: prevProfileSubView
      } = postViewReturnState;
      const targetConv = conversation || prevConv;

      setActiveTab(prevTab || 'messages');
      if (prevTab === 'messages') {
        setMessagesSubView(prevSubView || 'detail');
        if (targetConv) {
          setSelectedConversation(targetConv);
          pushRoute({ tab: 'messages', messagesSubView: prevSubView || 'detail', conversationId: targetConv.id });
        } else {
          pushRoute({ tab: 'messages', messagesSubView: 'list' });
        }
      } else if (prevTab === 'profile') {
        setProfileSubView(prevProfileSubView || 'view');
        pushRoute({ tab: 'profile', profileSubView: prevProfileSubView || 'view', targetUserId: selectedProfileUser?.id });
      } else if (prevTab === 'notifications') {
        pushRoute({ tab: 'notifications' });
      } else {
        pushRoute({ tab: prevTab || 'home' });
      }
      setActivePostId(null);
      setPostViewReturnState(null);
    } else {
      // Opened from a link: there is no screen to go back to, so show the feed.
      setActiveTab('home');
      setActivePostId(null);
      pushRoute({ tab: 'home' });
    }
  };

  const handleOpenProfileDetails = (targetUser: any = null, origin: string | null = null) => {
    if (targetUser) {
      setSelectedProfileUser(targetUser);
    }
    const detailsOrigin = origin || profileSubView || 'view';
    setProfileDetailsOrigin(detailsOrigin);
    setProfileSubView('details');
    pushRoute({ tab: 'profile', profileSubView: 'details', targetUserId: targetUser?.id });
  };

  const handleOpenProfileMenu = () => {
    setProfileSubView('menu');
    pushRoute({ tab: 'profile', profileSubView: 'menu' });
  };

  const handleOpenProjects = () => {
    setProfileSubView('projects');
    pushRoute({ tab: 'profile', profileSubView: 'projects' });
  };

  const handleOpenExperience = () => {
    setProfileSubView('experience');
    pushRoute({ tab: 'profile', profileSubView: 'experience' });
  };

  const handleOpenEducation = () => {
    setProfileSubView('education');
    pushRoute({ tab: 'profile', profileSubView: 'education' });
  };

  const handleOpenCertifications = () => {
    setProfileSubView('certifications');
    pushRoute({ tab: 'profile', profileSubView: 'certifications' });
  };

  const handleOpenAchievements = () => {
    setProfileSubView('achievements');
    pushRoute({ tab: 'profile', profileSubView: 'achievements' });
  };

  const handleOpenSavedPosts = () => {
    setProfileSubView('saved-posts');
    pushRoute({ tab: 'profile', profileSubView: 'saved-posts' });
  };

  const handleBackFromSavedPosts = () => {
    setProfileSubView('menu');
    pushRoute({ tab: 'profile', profileSubView: 'menu' });
  };

  const handleBackFromProfileMenu = () => {
    setProfileSubView('view');
    pushRoute({ tab: 'profile', profileSubView: 'view', targetUserId: selectedProfileUser?.id });
  };

  const handleTabChange = (tabId: string) => {
    if (tabId === 'reels') return openReels();
    setActiveTab(tabId);
    if (tabId !== 'home') {
      setTargetPostId(null);
    }
    if (tabId !== 'post-view') {
      setActivePostId(null);
      setPostViewReturnState(null);
    }
    if (tabId === 'domains') {
      setDomainSubView('list');
      pushRoute({ tab: 'domains', domainSubView: 'list' });
    } else if (tabId === 'messages') {
      setMessagesSubView('list');
      setSelectedConversation(null);
      pushRoute({ tab: 'messages', messagesSubView: 'list' });
    } else if (tabId === 'profile') {
      setSelectedProfileUser(null);
      setProfileSubView('view');
      pushRoute({ tab: 'profile', profileSubView: 'view' });
    } else if (tabId === 'notifications') {
      pushRoute({ tab: 'notifications' });
    } else if (tabId === 'search') {
      setSearchFor((last) => ({ ...last, query: '' }));
      pushRoute({ tab: 'search' });
    } else if (tabId === 'settings') {
      pushRoute({ tab: 'settings' });
      setSettingsVisit((n) => n + 1);
    } else if (tabId === 'saved') {
      setProfileSubView('saved-posts');
      pushRoute({ tab: 'saved' });
    } else if (tabId === 'create-post') {
      setProfileSubView('create-post');
      pushRoute({ tab: 'profile', profileSubView: 'create-post' });
    } else {
      pushRoute({ tab: 'home' });
    }
  };

  const handleSelectDomainShortcut = (domainId: string) => {
    setActiveDomainId(domainId);
    if (activeTab === 'domains') {
      setDomainSubView('domain');
      pushRoute({ tab: 'domains', domainSubView: 'domain', activeDomainId: domainId });
    }
  };

  const handleSelectDomainFromList = (domain: any) => {
    setActiveDomainId(domain.id);
    setDomainSubView('domain');
    pushRoute({ tab: 'domains', domainSubView: 'domain', activeDomainId: domain.id });
  };

  const handleSelectChannel = (channel: any) => {
    setSelectedChannel(channel);
    setDomainSubView('chat');
    pushRoute({ tab: 'domains', domainSubView: 'chat', activeDomainId, channelId: channel.id });
  };

  const handleSelectConversation = async (convOrUser: any) => {
    if (!convOrUser) {
      setSelectedConversation(null);
      setActiveTab('messages');
      setMessagesSubView('list');
      pushRoute({ tab: 'messages', messagesSubView: 'list' });
      return;
    }

    if (convOrUser.error) {
      toast.error(convOrUser.error);
      return;
    }

    if (isResolvingConversation) return;

    // Distinguish whether convOrUser is an existing conversation or a pure user profile
    const isConv =
      Boolean(convOrUser.otherUser) ||
      Boolean(convOrUser.targetUserId) ||
      Boolean(convOrUser.conversation_id) ||
      convOrUser.type === 'direct' ||
      convOrUser.type === 'group' ||
      convOrUser.lastMessage !== undefined ||
      convOrUser.isConversation === true;

    if (isConv && convOrUser.id) {
      setSelectedConversation(convOrUser);
      setActiveTab('messages');
      setMessagesSubView('detail');
      pushRoute({ tab: 'messages', messagesSubView: 'detail', conversationId: convOrUser.id });
      return;
    }

    const targetUserId = convOrUser.otherUser?.id || convOrUser.targetUserId || convOrUser.id;

    if (user?.id && targetUserId) {
      setIsResolvingConversation(true);
      try {
        const resolved = await getOrCreateDirectConversation(user.id, targetUserId);
        setIsResolvingConversation(false);

        if (resolved && resolved.id && !resolved.error) {
          setSelectedConversation(resolved);
          setActiveTab('messages');
          setMessagesSubView('detail');
          pushRoute({ tab: 'messages', messagesSubView: 'detail', conversationId: resolved.id });
          return;
        } else if (resolved?.error) {
          toast.error(resolved.error);
        }
      } catch (err) {
        console.error('[CHAT NAV DEBUG] conversation exception:', err);
        setIsResolvingConversation(false);
        toast.error('Failed to open conversation. Please try again.');
      }
    }
  };

  const handleSelectChatMember = async (memberOrConv: any) => {
    await handleSelectConversation(memberOrConv);
  };

  const handleSelectProfileFromSearch = (user: any, origin: string | null = null) => {
    setSelectedProfileUser(user);
    setProfileOriginTab(origin || activeTab || 'search');
    setActiveTab('profile');
    setProfileSubView('view');
    pushRoute({ tab: 'profile', profileSubView: 'view', targetUserId: user?.id });
  };

  const handleOpenConversationFromProfile = async (conversation: any) => {
    await handleSelectConversation(conversation);
  };

  /** The feed of one topic, from a post shown anywhere else. */
  const handleOpenTopic = (topicId: string) => {
    setSelectedFeedCategory(topicId);
    setActiveTab('home');
    pushRoute({ tab: 'home' });
  };

  const handleAppLink = async (link: AppLink) => {
    if ('reel' in link) return openReels(link.reel);
    if ('tag' in link) {
      setReels(null);
      handleTabChange('search');
      setSearchFor((last) => ({ query: `#${link.tag}`, number: last.number + 1 }));
      return;
    }
    try {
      const person = await getProfileByUsername(link.member);
      if (!person) return void toast.info(`There is no member called @${link.member}.`);
      setReels(null);
      handleSelectProfileFromSearch(person, activeTab);
    } catch (err) {
      console.error('[App] Could not look up a member:', err);
      toast.error('This profile could not be opened. Please try again.');
    }
  };

  const handleOpenStoryViewer = (group: any, groups: any[]) => {
    setStoryViewerGroup(group);
    setStoryViewerGroups(groups);
    setActiveTab('update-story-viewer');
  };

  const handleCloseStoryViewer = () => {
    setStoryViewerGroup(null);
    setStoryViewerGroups([]);
    setActiveTab('home');
    pushRoute({ tab: 'home' });
  };

  const handleNotificationNavigate = (notif: any) => {
    if (!notif) return;
    if (notif.entity_type === 'user' || notif.type === 'follow_request' || notif.type === 'follow_accepted' || notif.type === 'new_follower' || notif.type === 'view_profile') {
      const targetUser = notif.actor || { id: notif.actor_id, name: 'User' };
      setSelectedProfileUser(targetUser);
      setActiveTab('profile');
      setProfileSubView('view');
      pushRoute({ tab: 'profile', profileSubView: 'view', targetUserId: targetUser.id });
    } else if (notif.entity_type === 'conversation' || notif.type === 'message') {
      const conv = { id: notif.entity_id, name: notif.actor?.name || 'User', otherUser: notif.actor };
      setSelectedConversation(conv);
      setActiveTab('messages');
      setMessagesSubView('detail');
      pushRoute({ tab: 'messages', messagesSubView: 'detail', conversationId: conv.id });
    } else if (notif.entity_type === 'post') {
      handleNavigateToPostView(notif.entity_id, { activeTab: 'notifications', commentId: notif.comment_id });
    }
  };

  const renderScreen = () => {
    switch (activeTab) {
      case 'home':
        return (
          <Feed
            selectedFeedCategory={selectedFeedCategory}
            onSelectFeedCategory={setSelectedFeedCategory}
            selectedUpdateCategory={selectedUpdateCategory}
            onSelectUpdateCategory={setSelectedUpdateCategory}
            onOpenStoryViewer={handleOpenStoryViewer}
            targetPostId={targetPostId as any}
            onClearTargetPostId={() => setTargetPostId(null)}
            onNavigateToProfile={handleSelectProfileFromSearch}
            onOpenCreatePost={(initialType) => {
              setCreatePostInitialMediaType(initialType || 'none');
              setActiveTab('create-post');
              pushRoute({ tab: 'create-post' });
            }}
            onNavigateToPostView={handleNavigateToPostView}
          />
        );

      case 'update-story-viewer':
        return (
          <UpdateStoryViewer
            initialGroup={storyViewerGroup}
            groups={storyViewerGroups}
            onClose={handleCloseStoryViewer}
          />
        );

      case 'domains':
        if (domainSubView === 'chat') {
          // A channel opened from its URL only has an id, so take the name from the hub's own list.
          const currentChan =
            activeDomain?.channels?.find((c: any) => c.id === selectedChannel?.id) ||
            selectedChannel ||
            activeDomain?.channels?.[0] || { id: 'general', title: 'General' };
          return (
            <DomainChat
              domain={activeDomain}
              channel={currentChan}
              channelTitle={currentChan?.title || currentChan?.id || 'Channel'}
              onBack={() => {
                setDomainSubView('domain');
                pushRoute({ tab: 'domains', domainSubView: 'domain', activeDomainId });
              }}
            />
          );
        }
        if (domainSubView === 'domain') {
          return (
            <Domain
              domain={activeDomain}
              onSelectChannel={handleSelectChannel}
              onBack={() => handleTabChange('domains')}
            />
          );
        }
        return (
          <DomainList
            domains={domains}
            onSelectDomain={handleSelectDomainFromList}
          />
        );

      case 'messages':
        return (
          <MessagesPage
            conversationId={selectedConversation?.id ?? null}
            onOpenConversation={(id) => handleSelectConversation(id ? { id, isConversation: true } : null)}
            onNavigateToProfile={handleSelectProfileFromSearch}
            onNavigateToPostView={(postId) => handleNavigateToPostView(postId, { activeTab: 'messages', conversation: selectedConversation })}
          />
        );

      case 'post-view':
        return (
          <PostView
            postId={activePostId}
            initialPost={activePostInitialData}
            focusCommentId={activeCommentId}
            onBack={handleBackFromPostView}
            onSelectTopic={handleOpenTopic}
            onNavigateToProfile={handleSelectProfileFromSearch}
          />
        );

      case 'search':
        return (
          <Search
            key={searchFor.number}
            initialQuery={searchFor.query}
            onSelectDomain={(domain) => {
              setActiveDomainId(domain.id);
              setActiveTab('domains');
              setDomainSubView('domain');
              pushRoute({ tab: 'domains', domainSubView: 'domain', activeDomainId: domain.id });
            }}
            onSelectProfile={handleSelectProfileFromSearch}
            onNavigateToPostView={handleNavigateToPostView}
          />
        );

      case 'profile':
        if (profileSubView === 'create-post') {
          return (
            <CreatePost
              onBack={() => {
                setProfileSubView('view');
                pushRoute({ tab: 'profile', profileSubView: 'view', targetUserId: selectedProfileUser?.id });
              }}
              onPostCreated={() => {
              forgetFeed(); // it starts with the new post
                setProfileSubView('view');
                pushRoute({ tab: 'profile', profileSubView: 'view', targetUserId: selectedProfileUser?.id });
              }}
            />
          );
        }
        if (profileSubView === 'menu') {
          return (
            <ProfileMenu
              onBack={handleBackFromProfileMenu}
              onSelectProjects={handleOpenProjects}
              onSelectExperience={handleOpenExperience}
              onSelectEducation={handleOpenEducation}
              onSelectCertifications={handleOpenCertifications}
              onSelectAchievements={handleOpenAchievements}
              onSelectSavedPosts={handleOpenSavedPosts}
              onSelectProfileDetails={() => handleOpenProfileDetails(null, 'menu')}
              onLogout={logout}
            />
          );
        }
        if (profileSubView === 'projects') {
          return (
            <ProjectsPage
              onBack={() => {
                setProfileSubView('menu');
                pushRoute({ tab: 'profile', profileSubView: 'menu' });
              }}
              onViewAllUpdates={handleViewAllUpdates}
            />
          );
        }
        if (profileSubView === 'experience') {
          return (
            <ExperiencePage
              onBack={() => {
                setProfileSubView('menu');
                pushRoute({ tab: 'profile', profileSubView: 'menu' });
              }}
              onViewAllUpdates={handleViewAllUpdates}
            />
          );
        }
        if (profileSubView === 'education') {
          return (
            <EducationPage
              onBack={() => {
                setProfileSubView('menu');
                pushRoute({ tab: 'profile', profileSubView: 'menu' });
              }}
              onViewAllUpdates={handleViewAllUpdates}
            />
          );
        }
        if (profileSubView === 'certifications') {
          return (
            <CertificationsPage
              onBack={() => {
                setProfileSubView('menu');
                pushRoute({ tab: 'profile', profileSubView: 'menu' });
              }}
              onViewAllUpdates={handleViewAllUpdates}
            />
          );
        }
        if (profileSubView === 'achievements') {
          return (
            <AchievementsPage
              onBack={() => {
                setProfileSubView('menu');
                pushRoute({ tab: 'profile', profileSubView: 'menu' });
              }}
              onViewAllUpdates={handleViewAllUpdates}
            />
          );
        }
        if (profileSubView === 'item-updates' && activeUpdatesContext) {
          return (
            <ItemUpdatesPage
              itemType={activeUpdatesContext.itemType}
              itemId={activeUpdatesContext.itemId}
              item={activeUpdatesContext.item}
              onBack={() => {
                const prev = activeUpdatesContext?.previousSubView || 'menu';
                setProfileSubView(prev);
                pushRoute({ tab: 'profile', profileSubView: prev });
              }}
              onNavigateToPostView={handleNavigateToPostView}
            />
          );
        }
        if (profileSubView === 'saved-posts') {
          return (
            <SavedPosts
              onBack={handleBackFromSavedPosts}
              onExplorePosts={() => {
                setActiveTab('home');
                setProfileSubView('view');
                pushRoute({ tab: 'home' });
              }}
              onNavigateToPostView={handleNavigateToPostView}
              onNavigateToProfile={handleSelectProfileFromSearch}
              onSelectTopic={handleOpenTopic}
            />
          );
        }
        if (profileSubView === 'details') {
          return (
            <ProfileDetails
              targetUser={activeProfileUser || user}
              onBack={() => {
                const prev = profileDetailsOrigin || 'view';
                setProfileSubView(prev);
                pushRoute({ tab: 'profile', profileSubView: prev, targetUserId: selectedProfileUser?.id });
              }}
              onViewAllUpdates={handleViewAllUpdates}
              onOpenConversation={handleOpenConversationFromProfile}
              onNavigateToProfile={(u) => handleSelectProfileFromSearch(u, profileOriginTab || 'search')}
            />
          );
        }
        return (
          <Profile
            targetUser={activeProfileUser}
            onBack={() => {
              setSelectedProfileUser(null);
              setActiveTab(profileOriginTab || 'search');
              pushRoute({ tab: profileOriginTab || 'search' });
            }}
            onOpenConversation={handleOpenConversationFromProfile}
            onOpenCreatePost={() => {
              setProfileSubView('create-post');
              pushRoute({ tab: 'profile', profileSubView: 'create-post' });
            }}
            onNavigateToPostView={(post) => handleNavigateToPostView(post.id, { activeTab: 'profile', profileSubView: 'view', initialPost: post })}
            onNavigateToProfile={(u) => handleSelectProfileFromSearch(u, profileOriginTab || 'search')}
            onSelectTopic={handleOpenTopic}
            onOpenMenu={handleOpenProfileMenu}
            onOpenProfileDetails={handleOpenProfileDetails}
            onViewAllUpdates={handleViewAllUpdates}
            openEditor={editProfileRequested}
            onEditorOpened={() => setEditProfileRequested(false)}
          />
        );

      case 'notifications':
        return (
          <Notifications
            onSelectNotification={handleNotificationNavigate}
            onFindPeople={() => handleTabChange('search')}
          />
        );

      case 'settings':
        return (
          <Settings
            key={settingsVisit}
            currentUser={user}
            onOpenEditProfile={() => {
              setEditProfileRequested(true);
              setSelectedProfileUser(null);
              setActiveTab('profile');
              setProfileSubView('view');
              pushRoute({ tab: 'profile', profileSubView: 'view' });
            }}
            showBottomNav={showBottomNav}
            onToggleBottomNav={() => {
              setShowBottomNav((prev) => {
                const next = !prev;
                try {
                  localStorage.setItem('sinc_show_bottom_nav', String(next));
                  window.dispatchEvent(new Event('sinc_nav_preferences_changed'));
                } catch (e) {}
                return next;
              });
            }}
            showVerticalRail={showVerticalRail}
            onToggleVerticalRail={() => {
              setShowVerticalRail((prev) => {
                const next = !prev;
                try {
                  localStorage.setItem('sinc_show_vertical_rail', String(next));
                  window.dispatchEvent(new Event('sinc_nav_preferences_changed'));
                } catch (e) {}
                return next;
              });
            }}
            isLeftSidebarOpen={isLeftSidebarOpen}
            onToggleLeftSidebar={handleToggleLeftSidebar}
          />
        );

      case 'saved':
        return (
          <SavedPosts
            onBack={() => {
              setActiveTab('home');
              pushRoute({ tab: 'home' });
            }}
            onExplorePosts={() => {
              setActiveTab('home');
              pushRoute({ tab: 'home' });
            }}
            onNavigateToPostView={handleNavigateToPostView}
            onNavigateToProfile={handleSelectProfileFromSearch}
            onSelectTopic={handleOpenTopic}
          />
        );

      case 'create-post':
        return (
          <CreatePost
            onBack={() => {
              setActiveTab('home');
              pushRoute({ tab: 'home' });
            }}
            onPostCreated={() => {
              forgetFeed(); // it starts with the new post
              setActiveTab('home');
              pushRoute({ tab: 'home' });
            }}
            initialMediaType={createPostInitialMediaType || 'none'}
          />
        );

      default:
        return (
          <Feed
            selectedFeedCategory={selectedFeedCategory}
            onSelectFeedCategory={setSelectedFeedCategory}
            selectedUpdateCategory={selectedUpdateCategory}
            onSelectUpdateCategory={setSelectedUpdateCategory}
            onOpenStoryViewer={handleOpenStoryViewer}
            targetPostId={targetPostId as any}
            onClearTargetPostId={() => setTargetPostId(null)}
            onNavigateToProfile={handleSelectProfileFromSearch}
            onOpenCreatePost={(initialType) => {
              setCreatePostInitialMediaType(initialType || 'none');
              setActiveTab('create-post');
              pushRoute({ tab: 'create-post' });
            }}
            onNavigateToPostView={handleNavigateToPostView}
          />
        );
    }
  };

  // Authoritative navigation visibility:
  // 1. If user disabled bottom nav in preferences, keep it hidden.
  // 2. If the main left sidebar is expanded (showing full labels), hide the floating bottom nav (mutually exclusive).
  // 3. If an active direct messaging conversation is open, hide the floating bottom nav (preserves existing messaging rule).
  const isDirectChatOpen = activeTab === 'messages' && Boolean(selectedConversation?.id);
  // Applies at every width: on desktop the bar slides up when the side menu is collapsed to icons.
  const shouldShowBottomNav = showBottomNav && !isLeftSidebarOpen && !isDirectChatOpen;
  // Opening a chat stays on the same screen, so the list keeps its scroll position and loaded chats.
  const screenKey = activeTab === 'messages' ? 'messages' : `${activeTab}:${profileSubView}:${domainSubView}:${selectedProfileUser?.id || ''}`;

  return (
    <div className={`sinc-app-shell${isDirectChatOpen ? ' has-open-chat' : ''}`}>
      {/* Top Header Bar */}
      <TopHeader
        onSelectTab={handleTabChange}
        onSearchSubmit={(query) => {
          setActiveTab('search');
          pushRoute({ tab: 'search' });
        }}
        onOpenCreatePost={() => {
          setActiveTab('create-post');
          pushRoute({ tab: 'create-post' });
        }}
        onToggleSidebar={handleToggleLeftSidebar}
        isSidebarOpen={isLeftSidebarOpen}
        onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
      />

      {linkedStoryId && <LinkedStory id={linkedStoryId} onClose={() => { setLinkedStoryId(null); replaceRoute({ tab: 'home' }); }} />}

      <AppLinks onLink={handleAppLink} />
      {reels && (
        <Suspense fallback={null}>
          <ReelsView
            startId={reels.id}
            startPost={reels.post}
            onClose={closeReels}
            onShow={(postId) => replaceRoute({ reels: true, activeReelId: postId })}
            onNavigateToProfile={(person) => {
              setReels(null);
              handleSelectProfileFromSearch(person, activeTab);
            }}
          />
        </Suspense>
      )}

      <CommandPalette
        open={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
        onNavigate={(tabId) => handleTabChange(tabId)}
        onOpenProfile={(profile) => handleSelectProfileFromSearch(profile, activeTab)}
        onOpenDomain={(domain) => {
          setActiveDomainId(domain.id);
          setActiveTab('domains');
          setDomainSubView('domain');
          pushRoute({ tab: 'domains', domainSubView: 'domain', activeDomainId: domain.id });
        }}
        onFullSearch={(query) => {
          handleTabChange('search');
          setSearchFor((last) => ({ query, number: last.number + 1 }));
        }}
      />

      {/* Main Persistent Layout: Full Left Menu + Floating Vertical Rail + Viewport + Floating Bottom Nav */}
      <div className="sinc-app-body-container">
        {/* 1. Full Left Menu with Visible Labels */}
        <SidebarNavigation
          activeTab={activeTab}
          onSelectTab={handleTabChange}
          unreadNotificationsCount={unreadNotificationsCount}
          unreadMessagesCount={unreadMessagesCount}
          currentUser={user}
          currentProfile={user}
          onOpenCreatePost={() => {
            setActiveTab('create-post');
            pushRoute({ tab: 'create-post' });
          }}
          onCloseMobile={() => setIsLeftSidebarOpen(false)}
          onToggleSidebar={handleToggleLeftSidebar}
          isMobileOpen={isLeftSidebarOpen}
          isOpen={isLeftSidebarOpen}
        />

        {/* 2. Floating Vertical Icon Sidebar */}
        {showVerticalRail && (
          <DomainShortcutRail
            activeTab={activeTab}
            onSelectTab={handleTabChange}
            selectedFeedCategory={selectedFeedCategory}
            onSelectFeedCategory={setSelectedFeedCategory}
            activeDomainId={activeDomainId}
            onSelectDomain={handleSelectDomainShortcut}
            feedCategories={RAIL_CATEGORIES}
            domains={userDomains}
          />
        )}

        {/* 3. Main Content Viewport */}
        <main
          className={`sinc-main-viewport ${shouldShowBottomNav ? 'has-bottom-nav' : 'no-bottom-nav'} ${isDirectChatOpen ? 'direct-chat-open' : ''} ${isLeftSidebarOpen ? 'sidebar-expanded' : 'sidebar-collapsed'}`}
          id="sinc-main-content"
          tabIndex={-1}
        >
          <div
            className="sinc-viewport-scroll-area"
            style={{
              flex: 1,
              minHeight: 0,
              overflowY: 'auto',
              overflowX: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              paddingBottom: shouldShowBottomNav
                ? 'var(--bottom-nav-reserved-height, 78px)'
                : (isDirectChatOpen ? '0px' : '20px'),
              transition: 'padding-bottom 0.22s cubic-bezier(0.16, 1, 0.3, 1)'
            }}
          >
            <Suspense fallback={<PageLoadingFallback />}>
              <ErrorBoundary sectionName={activeTab}>
                <div className="sinc-screen" key={screenKey}>
                  {renderScreen()}
                </div>
              </ErrorBoundary>
            </Suspense>
          </div>

          {/* 4. Floating Horizontal Bottom Navigation Bar */}
          {showBottomNav && (
            <BottomNav
              isVisible={shouldShowBottomNav}
              activeTab={
                activeTab === 'post-view'
                  ? postViewReturnState?.activeTab || 'home'
                  : activeTab === 'update-story-viewer'
                  ? 'home'
                  : activeTab
              }
              onSelectTab={handleTabChange}
              hasUnreadMessages={unreadMessagesCount > 0}
              unreadMessagesCount={unreadMessagesCount}
            />
          )}
        </main>
      </div>
    </div>
  );
}


/** What every member page shows. Messages from the SINC team come before the page itself. */
export function MainAppContent() {
  const { user, isAuthenticated } = useAuth();
  const memberId = isAuthenticated ? user?.id : undefined;
  // Open stories, conversations and profiles belong to one member: another one who signs in starts afresh.
  const [member, setMember] = useState({ id: memberId, turn: 0 });
  if (memberId && memberId !== member.id) setMember({ id: memberId, turn: member.id ? member.turn + 1 : member.turn });
  return (
    <MemberNotices>
      <AppContent key={member.turn} />
    </MemberNotices>
  );
}

export default function App() {
  return <MainAppContent />;
}
