'use client';

import React, { createContext, useContext, useState, useEffect, useLayoutEffect, useRef } from 'react';
import { appearanceFrom, appearanceToSave, type AppearancePreference } from '@sinc/shared';
import { useAuth } from './AuthContext';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { forget } from '../lib/cachedRead';
import { showToastError } from './ToastContext';
import { getProfileRow } from '../lib/profileService';
import { applyTheme, DARK_QUERY, effectiveTheme as themeFor, THEME_KEY, type EffectiveTheme } from '../lib/theme';

export interface ThemeContextType {
  /** What the member chose. */
  theme: AppearancePreference;
  /** What is on screen now. */
  effectiveTheme: EffectiveTheme;
  setTheme: (newTheme: AppearancePreference) => void;
}

const ThemeContext = createContext<ThemeContextType>({
  theme: 'default',
  effectiveTheme: 'light',
  setTheme: () => {}
});

const remember = (theme: AppearancePreference) => {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch (e) {
    console.warn('[Theme] this browser does not keep the choice', e);
  }
};

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<AppearancePreference>(() => {
    if (typeof window === 'undefined') return 'default';
    try {
      return appearanceFrom(localStorage.getItem(THEME_KEY));
    } catch (e) {
      console.warn('[Theme] the saved choice could not be read', e);
      return 'default';
    }
  });
  const [deviceIsDark, setDeviceIsDark] = useState(() => typeof window !== 'undefined' && window.matchMedia(DARK_QUERY).matches);

  useEffect(() => {
    const device = window.matchMedia(DARK_QUERY);
    const follow = () => setDeviceIsDark(device.matches);
    device.addEventListener('change', follow);
    follow(); // the device may have changed between the first render and this listener
    return () => device.removeEventListener('change', follow);
  }, []);

  const effectiveTheme = themeFor(theme, deviceIsDark);
  useLayoutEffect(() => applyTheme(effectiveTheme), [effectiveTheme]);

  // The choice follows the account (profiles.appearance), so web and the mobile app match; the copy
  // in this browser only serves the first paint. On sign-in the account wins, unless the member has
  // chosen something here while it was loading.
  const { user } = useAuth();
  const userId = (user as { id?: string } | null)?.id;
  const choices = useRef(0);
  useEffect(() => {
    if (!userId || !isSupabaseConfigured) return;
    let cancelled = false;
    const before = choices.current;
    getProfileRow(userId)
      .then((profile) => {
        if (cancelled || !profile?.appearance || choices.current !== before) return;
        const saved = appearanceFrom(profile.appearance);
        setThemeState(saved);
        remember(saved);
      })
      .catch((err) => console.warn('[Theme] could not load the saved appearance', err?.message));
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const setTheme = (newTheme: AppearancePreference) => {
    choices.current += 1;
    setThemeState(newTheme);
    remember(newTheme);
    if (userId && isSupabaseConfigured) {
      supabase.from('profiles').update({ appearance: appearanceToSave(newTheme) }).eq('id', userId).then(({ error }) => {
        if (error) {
          console.warn('[Theme] could not save appearance to the account', error.message);
          showToastError('The theme changed on this device, but could not be saved to your account.');
        } else {
          forget('profile');
        }
      });
    }
  };

  return <ThemeContext.Provider value={{ theme, effectiveTheme, setTheme }}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextType {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}
