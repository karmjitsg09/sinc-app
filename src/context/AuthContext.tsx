'use client';

import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { supabase, isSupabaseConfigured, openedFromResetLink } from '../lib/supabase';
import { getOAuthRedirectUrl } from '../lib/authConfig';
import { endPasswordReset, passwordResetUrl, resetEmailProblem, resetLinkProblem } from '../lib/passwordReset';
import { markPendingLogin, clearPendingLogin } from '../lib/sessionStartup';
import { queryClient } from '../lib/queryClient';
import { needsProfileSetup } from '../lib/profileFields';
import { clearAllUserLocalCache } from '../lib/cacheCleanup';
import { unsubscribeFromPush } from '../lib/pushNotificationService';
import { forget, remember, rememberVerified } from '../lib/cachedRead';
import type { UserProfile } from '../types';
import { TEAM_CONTACT_EMAIL } from '@sinc/shared';
import { deleteWaiting } from '../lib/deleteLater';

export interface SignUpDetails {
  name: string;
  email: string;
  password: string;
  username: string;
  /** YYYY-MM-DD. Kept with the member's private details. */
  dateOfBirth: string;
}

export interface AuthContextType {
  isAuthenticated: boolean;
  user: UserProfile | null;
  authRoute: string;
  loadingSession: boolean;
  oauthError: string;
  clearOauthError: () => void;
  signInWithGoogle: (acceptedTerms?: boolean) => Promise<{ success: boolean; error?: string; data?: any }>;
  login: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  signup: (details: SignUpDetails) => Promise<{ success: boolean; error?: string; requiresEmailConfirmation?: boolean; message?: string; user?: any }>;
  forgotPassword: (email: string) => Promise<{ success: boolean; error?: string }>;
  /** Opened from a reset email and still has to choose a new password. */
  isResettingPassword: boolean;
  finishPasswordReset: () => void;
  updatePassword: (newPassword: string) => Promise<{ success: boolean; error?: string; data?: any }>;
  updateProfile: (updatedFields: Partial<UserProfile>) => Promise<void>;
  confirmTerms: () => Promise<{ success: boolean; error?: string }>;
  logout: () => Promise<void>;
  navigateAuth: (route: string) => void;
}

// Set when the sign-up box was ticked before leaving for Google, so the member is not asked twice.
const TERMS_TICKED_KEY = 'sinc_signup_terms_ticked';

const AuthContext = createContext<AuthContextType | null>(null);

// In-flight profile fetch cache to guarantee idempotency and prevent duplicate concurrent database queries/inserts
const activeProfileFetchPromises = new Map<string, Promise<UserProfile | null>>();

// Every way this account can sign in, e.g. ['email', 'google']
const getSignInProviders = (authUser: any): string[] => {
  const meta = authUser?.app_metadata;
  if (Array.isArray(meta?.providers) && meta.providers.length > 0) return meta.providers;
  return meta?.provider ? [meta.provider] : [];
};

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const getInitialAuthRoute = (): string => {
    const path = typeof window !== 'undefined' ? window.location.pathname.toLowerCase() : '';
    if (path === '/signup') return 'signup';
    if (path === '/forgot-password') return 'forgot-password';
    return 'login';
  };

  const hasLikelyStoredSession = (): boolean => {
    if (typeof window === 'undefined') return false;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('sb-') && key.endsWith('-auth-token')) {
          const val = localStorage.getItem(key);
          if (val && val !== 'null' && val !== 'undefined') return true;
        }
      }
    } catch (e) {}
    return false;
  };

  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authRoute, setAuthRoute] = useState<string>(getInitialAuthRoute);
  const [loadingSession, setLoadingSession] = useState<boolean>(true);
  const [oauthError, setOauthError] = useState<string>('');
  const [isResettingPassword, setIsResettingPassword] = useState<boolean>(openedFromResetLink);
  const finishPasswordReset = () => {
    endPasswordReset();
    setIsResettingPassword(false);
  };

  /** Whose login this tab holds now. A profile that arrives after signing out or switching account is not for them. */
  const sessionUserId = useRef<string | null>(null);
  const shownUserId = useRef<string | null>(null);

  /** Shows the app as this member, or signed out. Everything loaded for someone else is forgotten first. */
  const showMember = (profile: UserProfile | null) => {
    if (shownUserId.current && shownUserId.current !== profile?.id) {
      clearAllUserLocalCache(shownUserId.current);
      queryClient.clear();
    }
    shownUserId.current = profile?.id ?? null;
    setUser(profile);
    setIsAuthenticated(Boolean(profile));
  };

  // Listen to popstate when unauthenticated to sync login / signup routes
  useEffect(() => {
    const syncRouteFromPath = () => {
      const path = window.location.pathname.toLowerCase();
      if (path === '/signup') setAuthRoute('signup');
      else if (path === '/forgot-password') setAuthRoute('forgot-password');
      else if (path === '/login') setAuthRoute('login');
    };
    syncRouteFromPath();
    window.addEventListener('popstate', syncRouteFromPath);
    return () => window.removeEventListener('popstate', syncRouteFromPath);
  }, []);

  // Check URL parameters for OAuth errors on initial page load
  useEffect(() => {
    try {
      const searchParams = new URLSearchParams(window.location.search);
      const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      const errorParam =
        searchParams.get('error_description') ||
        searchParams.get('error') ||
        hashParams.get('error_description') ||
        hashParams.get('error');

      if (errorParam) {
        const friendlyMessage = errorParam.replace(/\+/g, ' ');
        console.warn('[Supabase OAuth Notice]: OAuth callback reported:', friendlyMessage);
        setOauthError(resetLinkProblem(window.location.pathname, friendlyMessage));

        const cleanUrl = window.location.pathname;
        window.history.replaceState({}, document.title, cleanUrl);
      }
    } catch (e) {
      console.warn('OAuth URL parameter check notice:', e);
    }
  }, []);

  /**
   * Helper to load or initialize user profile from public.profiles.
   * Ensures profiles.id strictly matches authUser.id.
   */
  const fetchUserProfile = async (authUser: any): Promise<UserProfile | null> => {
    if (!authUser || !authUser.id) return null;

    if (activeProfileFetchPromises.has(authUser.id)) {
      return activeProfileFetchPromises.get(authUser.id)!;
    }

    const fetchPromise = (async (): Promise<UserProfile | null> => {
      const rawGoogleName =
        authUser.user_metadata?.full_name ||
        authUser.user_metadata?.name ||
        authUser.email?.split('@')[0] ||
        'User';

      const rawGoogleAvatar =
        authUser.user_metadata?.avatar_url ||
        authUser.user_metadata?.picture ||
        null;

      const emailUsername = authUser.email ? authUser.email.split('@')[0].toLowerCase().replace(/[^a-z0-9_]/g, '') : '';

      try {
        // Together: every screen waits for these two.
        const [{ data: dbProfile, error: profileErr }, { data: privData }] = await Promise.all([
          supabase.from('profiles').select('*').eq('id', authUser.id).maybeSingle(),
          supabase.from('user_private_details').select('*').eq('user_id', authUser.id).maybeSingle()
        ]);

        if (profileErr && profileErr.code !== 'PGRST116') {
          console.warn('[Profile Fetch Notice]:', profileErr.message);
        }

        let privateDetails: any = null;
        if (privData) {
          privateDetails = privData;
          remember('private-details', authUser.id, privData);
        }

        // Missing column (migration not deployed yet) or a failed read: do not lock the member out.
        let termsRequired = privateDetails?.terms_required === true;
        if (termsRequired && sessionStorage.getItem(TERMS_TICKED_KEY) === '1') {
          const { error: termsError } = await supabase.rpc('confirm_signup_terms');
          if (!termsError) {
            termsRequired = false;
            forget('private-details');
          }
        }
        sessionStorage.removeItem(TERMS_TICKED_KEY);

        if (dbProfile) {
          remember('profile', authUser.id, dbProfile);
          rememberVerified([dbProfile]);
          const userAvatar = dbProfile.avatar_url || rawGoogleAvatar || null;

          const profileData: UserProfile = {
            id: authUser.id,
            name: dbProfile.name || rawGoogleName,
            username: dbProfile.username || emailUsername || 'user',
            email: authUser.email,
            created_at: authUser.created_at,
            sign_in_providers: getSignInProviders(authUser),
            role: dbProfile.role || 'Member',
            bio: dbProfile.bio || '',
            avatarUrl: userAvatar,
            avatar_url: userAvatar,
            skills: dbProfile.skills || [],
            domains: dbProfile.domains || [],
            is_private: Boolean(dbProfile.is_private),
            isPrivate: Boolean(dbProfile.is_private),
            privacy_settings: privateDetails?.privacy_settings || null,
            show_online_status: privateDetails?.show_online_status !== false,
            show_last_seen: privateDetails?.show_last_seen !== false,
            onboarding_completed: Boolean(dbProfile.onboarding_completed),
            profile_setup_completed_steps: dbProfile.profile_setup_completed_steps || [],
            isNewUser: needsProfileSetup(authUser.created_at, Boolean(dbProfile.onboarding_completed)),
            terms_required: termsRequired
          };

          if (!dbProfile.avatar_url && rawGoogleAvatar) {
            try {
              await supabase
                .from('profiles')
                .update({ avatar_url: rawGoogleAvatar })
                .eq('id', authUser.id);
            } catch (e) {}
          }

          return profileData;
        }

        // New user initialization with standard core schema fields
        const uniqueUsername = `${emailUsername || 'user'}_${authUser.id.substring(0, 4)}`;

        let newRecord: any = null;
        try {
          const { data: createdBase } = await supabase
            .from('profiles')
            .upsert(
              [
                {
                  id: authUser.id,
                  name: rawGoogleName,
                  username: uniqueUsername,
                  role: 'Member',
                  avatar_url: rawGoogleAvatar,
                  bio: '',
                  skills: [],
                  domains: []
                }
              ],
              { onConflict: 'id', ignoreDuplicates: true }
            )
            .select()
            .maybeSingle();

          if (createdBase) newRecord = createdBase;
        } catch (insertErr) {
          console.warn('[Profile Init Exception]:', insertErr);
        }

        return {
          id: authUser.id,
          name: newRecord?.name || rawGoogleName,
          username: newRecord?.username || uniqueUsername,
          email: authUser.email,
          created_at: authUser.created_at,
          sign_in_providers: getSignInProviders(authUser),
          role: newRecord?.role || 'Member',
          avatarUrl: rawGoogleAvatar,
          avatar_url: rawGoogleAvatar,
          bio: '',
          skills: [],
          domains: [],
          onboarding_completed: false,
          profile_setup_completed_steps: [],
          isNewUser: true
        };
      } catch (err) {
        console.warn('[Fetch Profile Global Exception]:', err);
        return {
          id: authUser.id,
          name: rawGoogleName,
          username: emailUsername || 'user',
          email: authUser.email,
          created_at: authUser.created_at,
          sign_in_providers: getSignInProviders(authUser),
          role: 'Member',
          avatarUrl: rawGoogleAvatar,
          avatar_url: rawGoogleAvatar,
          bio: '',
          skills: [],
          domains: [],
          onboarding_completed: false,
          profile_setup_completed_steps: [],
          isNewUser: false
        };
      }
    })();

    activeProfileFetchPromises.set(authUser.id, fetchPromise);
    try {
      return await fetchPromise;
    } finally {
      activeProfileFetchPromises.delete(authUser.id);
    }
  };

  // Initialize and listen to Auth state changes
  useEffect(() => {
    let isMounted = true;
    let safetyTimeoutId: NodeJS.Timeout | null = null;

    // Safety safeguard: 12-second timeout aligned with system fallback
    safetyTimeoutId = setTimeout(() => {
      if (isMounted) {
        setLoadingSession(false);
      }
    }, 12000);

    async function initAuth() {
      if (isSupabaseConfigured) {
        try {
          // Handle PKCE OAuth exchange if code is present in URL
          if (typeof window !== 'undefined' && window.location.search.includes('code=')) {
            const code = new URLSearchParams(window.location.search).get('code');
            if (code) {
              try {
                await supabase.auth.exchangeCodeForSession(code);
                const cleanUrl = window.location.pathname;
                window.history.replaceState({}, document.title, cleanUrl);
              } catch (codeErr) {
                console.warn('[Supabase OAuth Code Exchange Notice]:', codeErr);
              }
            }
          }

          const { data: { session }, error } = await supabase.auth.getSession();

          if (error) {
            console.warn('[Supabase getSession notice]:', error.message);
          }

          if (session?.user && isMounted) {
            sessionUserId.current = session.user.id;
            try {
              const pendingOAuth = sessionStorage.getItem('sinc_pending_oauth');
              const hasOAuthHash = window.location.hash.includes('access_token=') || window.location.hash.includes('refresh_token=');
              if (pendingOAuth === '1' || hasOAuthHash) {
                markPendingLogin();
                sessionStorage.removeItem('sinc_pending_oauth');
              }
            } catch (_) {}

            const profile = await fetchUserProfile(session.user);
            if (isMounted && profile && sessionUserId.current === session.user.id) showMember(profile);
          }
        } catch (e) {
          console.warn('[Supabase getSession exception]:', e);
        }
      }

      if (safetyTimeoutId) clearTimeout(safetyTimeoutId);
      if (isMounted) {
        setLoadingSession(false);
      }
    }

    initAuth();

    if (isSupabaseConfigured) {
      const {
        data: { subscription }
      } = supabase.auth.onAuthStateChange((event: string, session: any) => {
        if (!isMounted) return;
        sessionUserId.current = session?.user?.id ?? null;

        // Defer asynchronous database calls to a non-blocking macrotask
        // to prevent deadlocking supabase-js internal auth state transitions
        setTimeout(async () => {
          if (!isMounted) return;

          if (session?.user && (event === 'SIGNED_IN' || event === 'USER_UPDATED' || event === 'TOKEN_REFRESHED' || event === 'INITIAL_SESSION')) {
            try {
              if (sessionStorage.getItem('sinc_pending_oauth') === '1') {
                markPendingLogin();
                sessionStorage.removeItem('sinc_pending_oauth');
              }
            } catch (_) {}

            try {
              const profile = await fetchUserProfile(session.user);
              if (isMounted && sessionUserId.current === session.user.id) {
                if (profile) {
                  showMember(profile);
                } else {
                  // Fallback profile if database row not ready
                  const fallbackProfile: UserProfile = {
                    id: session.user.id,
                    name: session.user.user_metadata?.name || session.user.email?.split('@')[0] || 'User',
                    username: session.user.email?.split('@')[0] || 'user',
                    email: session.user.email,
                    created_at: session.user.created_at,
                    sign_in_providers: getSignInProviders(session.user),
                    role: 'Member',
                    bio: '',
                    avatarUrl: session.user.user_metadata?.avatar_url || null,
                    avatar_url: session.user.user_metadata?.avatar_url || null,
                    skills: [],
                    domains: [],
                    onboarding_completed: true,
                    profile_setup_completed_steps: [],
                    isNewUser: false
                  };
                  showMember(fallbackProfile);
                }
                setLoadingSession(false);
              }
            } catch (err) {
              console.warn('[AuthContext] Deferred profile fetch error:', err);
              if (isMounted) {
                setLoadingSession(false);
              }
            }
          } else if (event === 'SIGNED_OUT' || !session) {
            // Someone else may have signed in since.
            if (isMounted && !sessionUserId.current) {
              showMember(null);
              finishPasswordReset();
              setLoadingSession(false);
            }
          }
        }, 0);
      });

      return () => {
        isMounted = false;
        if (safetyTimeoutId) clearTimeout(safetyTimeoutId);
        subscription?.unsubscribe();
      };
    }

    return () => {
      isMounted = false;
      if (safetyTimeoutId) clearTimeout(safetyTimeoutId);
    };
  }, []);

  const signInWithGoogle = async (acceptedTerms = false) => {
    setOauthError('');

    if (!isSupabaseConfigured) {
      const errorMsg = 'Authentication service is not configured. Please configure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or NEXT_PUBLIC_SUPABASE_ANON_KEY) in .env.local.';
      setOauthError(errorMsg);
      return { success: false, error: errorMsg };
    }

    try {
      try {
        sessionStorage.setItem('sinc_pending_oauth', '1');
        if (acceptedTerms) sessionStorage.setItem(TERMS_TICKED_KEY, '1');
        else sessionStorage.removeItem(TERMS_TICKED_KEY);
        markPendingLogin();
      } catch (e) {}
      const redirectUrl = getOAuthRedirectUrl();

      // Standard Supabase OAuth browser redirect
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: redirectUrl,
          queryParams: {
            access_type: 'offline',
            prompt: 'consent'
          }
        }
      });

      if (error) {
        setOauthError(error.message);
        return { success: false, error: error.message };
      }

      return { success: true, data };
    } catch (err: any) {
      const friendly = err.message || 'An unexpected error occurred while initiating Google sign-in.';
      setOauthError(friendly);
      return { success: false, error: friendly };
    }
  };

  const login = async (email: string, password: string): Promise<{ success: boolean; error?: string }> => {
    setOauthError('');
    if (!isSupabaseConfigured) {
      return { success: false, error: 'Authentication service is not configured. Please check your Supabase environment variables.' };
    }

    try {
      sessionStorage.removeItem(TERMS_TICKED_KEY); // a tick only counts for the Google sign-up it was made for
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password: password
      });

      if (error) {
        if (error.code === 'user_banned') return { success: false, error: `This account is suspended permanently. Questions? Write to ${TEAM_CONTACT_EMAIL}.` };
        return { success: false, error: error.message };
      }

      if (data.user) {
        markPendingLogin();
        const profile = await fetchUserProfile(data.user);
        if (sessionUserId.current === data.user.id) showMember(profile);
        return { success: true };
      }
      return { success: false, error: 'Unable to authenticate user session.' };
    } catch (e: any) {
      return { success: false, error: e.message || 'Unable to sign in' };
    }
  };

  const signup = async ({ name, email, password, username, dateOfBirth }: SignUpDetails): Promise<{ success: boolean; error?: string; requiresEmailConfirmation?: boolean; message?: string; user?: any }> => {
    setOauthError('');
    const trimmedEmail = email.trim();
    const trimmedName = name.trim() || 'New User';

    if (!isSupabaseConfigured) {
      return { success: false, error: 'Authentication service is not configured. Please check your Supabase environment variables.' };
    }

    try {
      const { data, error } = await supabase.auth.signUp({
        email: trimmedEmail,
        password: password,
        options: {
          data: {
            name: trimmedName,
            username,
            date_of_birth: dateOfBirth,
            // The form requires the 18+ and terms box; the database records the date.
            terms_accepted: true
          }
        }
      });

      if (error) {
        return { success: false, error: error.message };
      }

      if (data.user && !data.session) {
        return {
          success: true,
          requiresEmailConfirmation: true,
          message: 'Account created! Please check your email to confirm your account before signing in.'
        };
      }

      if (data.user && data.session) {
        markPendingLogin();
        // Trigger handle_new_user (migration 004) is the authoritative single creator
        // of public.profiles and public.user_private_details.
        const profile = await fetchUserProfile(data.user);
        if (sessionUserId.current === data.user.id) showMember(profile);
        return { success: true, user: data.user };
      }
      return { success: false, error: 'Failed to create user account.' };
    } catch (e: any) {
      return { success: false, error: e.message || 'Unable to register account' };
    }
  };

  const forgotPassword = async (email: string): Promise<{ success: boolean; error?: string }> => {
    if (!isSupabaseConfigured) return { success: false, error: 'Authentication service not configured' };
    // Supabase reports success for unknown addresses too, so an error never reveals who has an account.
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: passwordResetUrl(getOAuthRedirectUrl()) });
    return error ? { success: false, error: resetEmailProblem(error) } : { success: true };
  };

  const updatePassword = async (newPassword: string): Promise<{ success: boolean; error?: string; data?: any }> => {
    if (isSupabaseConfigured) {
      try {
        const { data, error } = await supabase.auth.updateUser({
          password: newPassword
        });
        if (error) {
          return { success: false, error: error.message };
        }
        endPasswordReset();
        return { success: true, data };
      } catch (e: any) {
        return { success: false, error: e.message || 'Unable to update password' };
      }
    }
    return { success: false, error: 'Authentication service not configured' };
  };

  const updateProfile = async (updatedFields: Partial<UserProfile>): Promise<void> => {
    const sanitized = { ...updatedFields };

    if (user?.id && isSupabaseConfigured && !user.id.startsWith('u-')) {
      try {
        const dbUpdates: any = {};
        if (sanitized.name) dbUpdates.name = sanitized.name;
        if (sanitized.role) dbUpdates.role = sanitized.role;
        if (sanitized.avatarUrl) dbUpdates.avatar_url = sanitized.avatarUrl;
        if (sanitized.avatar_url) dbUpdates.avatar_url = sanitized.avatar_url;
        if (sanitized.bio) dbUpdates.bio = sanitized.bio;
        if (sanitized.skills) dbUpdates.skills = sanitized.skills;
        if (sanitized.domains) dbUpdates.domains = sanitized.domains;
        if (sanitized.is_private !== undefined) dbUpdates.is_private = sanitized.is_private;
        if (sanitized.isPrivate !== undefined) dbUpdates.is_private = sanitized.isPrivate;
        if (sanitized.onboarding_completed !== undefined) {
          dbUpdates.onboarding_completed = sanitized.onboarding_completed;
        }

        // Some fields live only in the app's state or in another table
        if (Object.keys(dbUpdates).length > 0) {
          const { error } = await supabase
            .from('profiles')
            .update(dbUpdates)
            .eq('id', user.id);

          if (error) {
            throw new Error(error.message);
          }
          forget('profile');
        }
      } catch (e: any) {
        console.error('Update profile error:', e);
        throw e;
      }
    }

    setUser((prev) => (prev ? {
      ...prev,
      ...sanitized,
      isNewUser: sanitized.onboarding_completed ? false : prev?.isNewUser
    } : null));
  };

  const confirmTerms = async (): Promise<{ success: boolean; error?: string }> => {
    const { error } = await supabase.rpc('confirm_signup_terms');
    if (error) {
      console.error('Confirm terms error:', error.message);
      return { success: false, error: 'Could not save your confirmation. Check your connection and try again.' };
    }
    forget('private-details');
    setUser((prev) => (prev ? { ...prev, terms_required: false } : null));
    return { success: true };
  };

  const logout = async (): Promise<void> => {
    clearPendingLogin();
    // Both need the login that is about to end.
    await deleteWaiting();
    await unsubscribeFromPush(user?.id);
    if (isSupabaseConfigured) {
      const { error } = await supabase.auth.signOut();
      if (error) {
        // Without a connection the server cannot be told, but this browser must not stay signed in.
        console.warn('[Auth] Signing out on this device only:', error.message);
        await supabase.auth.signOut({ scope: 'local' });
      }
    }
    sessionUserId.current = null;
    showMember(null);
    finishPasswordReset();
    setAuthRoute('login');
    setOauthError('');
    setLoadingSession(false);

    if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
      window.history.pushState({ authRoute: 'login' }, '', '/login');
    }
  };

  const navigateAuth = (route: string) => {
    // It was about the page being left.
    setOauthError('');
    setAuthRoute(route);
    const targetPath = route === 'login' ? '/login' : route === 'signup' ? '/signup' : '/forgot-password';
    if (typeof window !== 'undefined' && window.location.pathname !== targetPath) {
      window.history.pushState({ authRoute: route }, '', targetPath);
    }
  };

  const clearOauthError = () => {
    setOauthError('');
  };

  return (
    <AuthContext.Provider
      value={{
        isAuthenticated,
        user,
        authRoute,
        loadingSession,
        oauthError,
        clearOauthError,
        signInWithGoogle,
        login,
        signup,
        forgotPassword,
        isResettingPassword,
        finishPasswordReset,
        updatePassword,
        updateProfile,
        confirmTerms,
        logout,
        navigateAuth
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
