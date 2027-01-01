// One place for the theme: what can be chosen, where the choice is kept, and how it reaches the page.
import type { AppearancePreference, designTokens } from '@sinc/shared';

export type EffectiveTheme = designTokens.ThemeName;
export const THEME_KEY = 'sinc_theme';
export const DARK_QUERY = '(prefers-color-scheme: dark)';

/** Runs in <head> before the first paint, so the wrong theme never shows. Same rule as effectiveTheme: the member's choice, otherwise the device's. */
export const THEME_SCRIPT = `(function(){var c=null;try{c=localStorage.getItem('${THEME_KEY}')}catch(e){/* storage is blocked: follow the device */}var t=c==='light'||c==='dark'?c:matchMedia('${DARK_QUERY}').matches?'dark':'light',r=document.documentElement;r.setAttribute('data-theme',t);r.style.colorScheme=t})()`;

export const effectiveTheme = (choice: AppearancePreference, deviceIsDark: boolean): EffectiveTheme => (choice !== 'default' ? choice : deviceIsDark ? 'dark' : 'light');

let settled: ReturnType<typeof setTimeout> | undefined;

/** Puts a theme on the page. A change is faded in by `.theme-changing` (system.css). */
export function applyTheme(theme: EffectiveTheme) {
  const root = document.documentElement;
  if (root.getAttribute('data-theme') !== theme) {
    root.classList.add('theme-changing');
    clearTimeout(settled);
    settled = setTimeout(() => root.classList.remove('theme-changing'), 250);
  }
  root.setAttribute('data-theme', theme);
  // Native controls (date pickers, scrollbars, checkboxes) follow this, not data-theme.
  root.style.colorScheme = theme;
  // There is one tag per device setting; an explicit choice has to win over both.
  const page = getComputedStyle(root).getPropertyValue('--sinc-bg-app').trim();
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', page));
}
