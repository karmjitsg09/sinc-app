import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { isAuthRetryableFetchError, type Session, type User } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { createUnsavedClient, storedSession, supabase } from '@/lib/supabase';
import { env } from '@/lib/env';
import { errorCode } from '@/lib/errors';
import { queryClient } from '@/providers/QueryProvider';

export interface Profile {
  id: string;
  name: string;
  username: string;
  role: string | null;
  bio: string | null;
  avatar_url: string | null;
}

export interface SignUpDetails {
  name: string;
  email: string;
  password: string;
  username: string;
  /** YYYY-MM-DD. Kept with the member's private details. */
  dateOfBirth: string;
}

/** What a new member still has to do. Google cannot ask for the terms or a username, so those come after it. */
export type Onboarding = 'email' | 'google';

/** An account waiting for its email to be confirmed. Held in memory only, never stored. */
interface PendingAccount {
  email: string;
  password: string;
}

interface AuthState {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  isLoading: boolean;
  /** Signed in, and not in the middle of choosing a new password or checking a Google account. */
  isSignedIn: boolean;
  onboarding: Onboarding | null;
  finishOnboarding: () => void;
  /** The session ended without the member asking for it. */
  sessionExpired: boolean;
  clearSessionExpired: () => void;
  signIn: (email: string, password: string) => Promise<void>;
  /** False when the member closed Google's page. */
  signInWithGoogle: () => Promise<boolean>;
  signUp: (details: SignUpDetails) => Promise<{ needsConfirmation: boolean }>;
  pending: PendingAccount | null;
  setPending: (account: PendingAccount | null) => void;
  confirmWithCode: (code: string) => Promise<void>;
  /** Signs in if the link in the email was opened. False when it was not opened yet. */
  confirmWithLink: () => Promise<boolean>;
  resendConfirmation: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  startPasswordReset: (email: string, code: string) => Promise<void>;
  cancelPasswordReset: () => Promise<void>;
  /** Saves the new password and signs out everywhere, so an old session cannot be used. */
  finishPasswordReset: (password: string) => Promise<void>;
  confirmTerms: () => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

const normalizeEmail = (email: string) => email.trim().toLowerCase();
/** A page of the website that opens this app again (+native-intent.ts). */
const CONFIRMATION_REDIRECT = `${env.webUrl}/confirmed`;

async function needsTerms(userId: string): Promise<boolean> {
  const { data, error } = await supabase.from('user_private_details').select('terms_required').eq('user_id', userId).maybeSingle();
  // A failed read does not lock the member out; it is read again the next time the app opens.
  return !error && data?.terms_required === true;
}

/** Ends the session on the server, or only on this phone when the server cannot be reached. */
async function endSession() {
  const { error } = await supabase.auth.signOut();
  if (!error) return;
  await supabase.auth.signOut({ scope: 'local' });
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isLoading, setLoading] = useState(true);
  const [onboarding, setOnboarding] = useState<Onboarding | null>(null);
  const [pending, setPending] = useState<PendingAccount | null>(null);
  /** Holds the app back while a session exists that is not ready to be used. */
  const [holdBack, setHoldBack] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const leaving = useRef(false);
  /** Whose login the phone holds now, so a slow answer about someone else is dropped. */
  const currentId = useRef<string | undefined>(undefined);
  const recovery = useRef<ReturnType<typeof createUnsavedClient> | null>(null);

  const loadProfile = useCallback(async (userId: string | undefined) => {
    currentId.current = userId;
    if (!userId) {
      setProfile(null);
      return;
    }
    const [{ data, error }, termsNeeded] = await Promise.all([
      supabase.from('profiles').select('id, name, username, role, bio, avatar_url').eq('id', userId).maybeSingle(),
      needsTerms(userId),
    ]);
    if (currentId.current !== userId) return;
    // Offline: keep showing the profile already loaded.
    if (!error) setProfile(data as Profile | null);
    if (termsNeeded) setOnboarding('google');
  }, []);

  useEffect(() => {
    let mounted = true;
    let hadSession = false;
    let answered = false;
    // Opens the app at once. The server still decides: a login it refuses ends in SIGNED_OUT below.
    storedSession()
      .then((stored) => {
        if (!mounted || answered || !stored) return;
        hadSession = true;
        setSession(stored);
        setLoading(false);
      })
      .catch((error: unknown) => console.warn('[auth] stored login could not be read:', error));
    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        answered = true;
        if (!mounted) return;
        // No connection: keep the stored login. It is renewed as soon as there is one.
        if (hadSession && error && isAuthRetryableFetchError(error)) return;
        hadSession = Boolean(data.session);
        setSession(data.session);
        // Not awaited: on a slow network the app opens at once and the name and photo follow.
        void loadProfile(data.session?.user.id);
      })
      .finally(() => mounted && setLoading(false));

    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === 'INITIAL_SESSION') return; // getSession above handles it
      answered = true;
      setSession(next);
      if (event === 'SIGNED_OUT') {
        // The next member on this phone must not see anything this one loaded.
        queryClient.clear();
        setOnboarding(null);
        setPending(null);
        if (hadSession && !leaving.current) setSessionExpired(true);
      }
      // What failed while the login could not be renewed.
      if (event === 'TOKEN_REFRESHED') void queryClient.refetchQueries({ type: 'active', predicate: (q) => q.state.status === 'error' });
      hadSession = Boolean(next);
      // Defer: never await Supabase calls inside the auth callback (avoids a client deadlock).
      setTimeout(() => loadProfile(next?.user.id), 0);
    });
    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const signOut = useCallback(async () => {
    leaving.current = true;
    try {
      await endSession();
    } finally {
      leaving.current = false;
    }
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      session,
      user: session?.user ?? null,
      profile,
      isLoading,
      isSignedIn: Boolean(session) && !holdBack,
      onboarding,
      finishOnboarding: () => setOnboarding(null),
      sessionExpired,
      clearSessionExpired: () => setSessionExpired(false),

      async signIn(email, password) {
        const address = normalizeEmail(email);
        // Someone who signed up a moment ago and then logged in still sees the last sign-up steps.
        if (pending?.email !== address) setOnboarding(null);
        const { error } = await supabase.auth.signInWithPassword({ email: address, password });
        if (error) throw error;
        setHoldBack(false);
        setPending(null);
      },

      async signInWithGoogle() {
        const redirectTo = Linking.createURL('auth-callback');
        const oauth = createUnsavedClient();
        const { data, error } = await oauth.auth.signInWithOAuth({ provider: 'google', options: { redirectTo, skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } } });
        if (error) throw error;
        const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
        if (result.type !== 'success') return false;
        const params = Linking.parse(result.url).queryParams ?? {};
        if (params.error === 'access_denied') return false;
        if (typeof params.code !== 'string') throw new Error('Google could not log you in. Please try again.');
        setHoldBack(true);
        try {
          const { data: signedIn, error: exchangeError } = await oauth.auth.exchangeCodeForSession(params.code);
          if (exchangeError) throw exchangeError;
          const { error: sessionError } = await supabase.auth.setSession(signedIn.session);
          if (sessionError) throw sessionError;
          // The unconfirmed account and its password are of no use to someone who is signed in.
          setPending(null);
          setOnboarding((await needsTerms(signedIn.user.id)) ? 'google' : null);
        } finally {
          setHoldBack(false);
        }
        return true;
      },

      async signUp({ name, email, password, username, dateOfBirth }) {
        const address = normalizeEmail(email);
        setOnboarding('email');
        const { data, error } = await supabase.auth.signUp({
          email: address,
          password,
          options: {
            // The database trigger (handle_new_user) creates the profile row from this metadata, and
            // refuses under-18s and usernames someone else has. terms_accepted records the date.
            data: { full_name: name.trim(), name: name.trim(), username, date_of_birth: dateOfBirth, terms_accepted: true },
            emailRedirectTo: CONFIRMATION_REDIRECT,
          },
        });
        if (error) {
          setOnboarding(null);
          throw error;
        }
        // The server does not say that an account exists, and gives one without identities. It is not a new member.
        if (!data.user?.identities?.length) setOnboarding(null);
        if (!data.session) setPending({ email: address, password });
        return { needsConfirmation: !data.session };
      },

      pending,
      setPending,
      async confirmWithCode(code) {
        if (!pending) throw new Error('Start again with your email.');
        const { error } = await supabase.auth.verifyOtp({ email: pending.email, token: code, type: 'email' });
        if (error) throw error;
        setPending(null);
      },
      async confirmWithLink() {
        if (!pending) throw new Error('Start again with your email.');
        const { error } = await supabase.auth.signInWithPassword(pending);
        if (errorCode(error) === 'email_not_confirmed') return false;
        if (error) throw error;
        setPending(null);
        return true;
      },
      async resendConfirmation() {
        if (!pending) throw new Error('Start again with your email.');
        const { error } = await supabase.auth.resend({ type: 'signup', email: pending.email, options: { emailRedirectTo: CONFIRMATION_REDIRECT } });
        if (error) throw error;
      },

      async sendPasswordReset(email) {
        const { error } = await supabase.auth.resetPasswordForEmail(normalizeEmail(email), { redirectTo: `${env.webUrl}/forgot-password` });
        if (error) throw error;
      },
      async startPasswordReset(email, code) {
        const client = createUnsavedClient();
        const { error } = await client.auth.verifyOtp({ email: normalizeEmail(email), token: code, type: 'recovery' });
        if (error) throw error;
        recovery.current = client;
      },
      async cancelPasswordReset() {
        const { error } = (await recovery.current?.auth.signOut({ scope: 'local' })) ?? {};
        if (error) console.warn('[auth] the unfinished reset was not ended on the server:', error.message);
        recovery.current = null;
      },
      async finishPasswordReset(password) {
        if (!recovery.current) throw new Error('Start again with your email.');
        const { error } = await recovery.current.auth.updateUser({ password });
        if (error) throw error;
        // Also on other phones and computers: whoever knew the old password is out.
        const { error: signOutError } = await recovery.current.auth.signOut();
        if (signOutError) console.warn('[auth] other devices may still be logged in:', signOutError.message);
        recovery.current = null;
      },

      async confirmTerms() {
        const { error } = await supabase.rpc('confirm_signup_terms');
        if (error) throw error;
      },
      signOut,
      async refreshProfile() {
        await loadProfile(session?.user.id);
      },
    }),
    [session, profile, isLoading, holdBack, onboarding, pending, sessionExpired, loadProfile, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
