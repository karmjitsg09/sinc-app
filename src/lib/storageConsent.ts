import { useSyncExternalStore } from 'react';

/**
 * What the member allows SINC to keep in this browser. Logging in, the theme and the menu layout
 * are needed or asked for, so they are not part of the choice. Copies that only make pages open
 * faster are: nothing of that kind is written until the member allows it.
 */
export type StorageChoice = 'all' | 'necessary';

const KEY = 'sinc_storage_consent';
const CHANGED = 'sinc_storage_consent_changed';
/** Details the account could not store are kept here so they are not lost. Not a copy, so not optional. */
const NOT_A_COPY = 'sync_profile_wizard_';

export function getStorageChoice(): StorageChoice | null {
  try {
    const choice = localStorage.getItem(KEY);
    return choice === 'all' || choice === 'necessary' ? choice : null;
  } catch {
    return 'necessary'; // this browser stores nothing for websites, so there is nothing to ask
  }
}

/** Keeps something that is not needed, if the member allows it. */
export function saveOptional(key: string, value: string): void {
  if (getStorageChoice() === 'all') localStorage.setItem(key, value);
}

export function setStorageChoice(choice: StorageChoice): void {
  // Deleted first: in a full browser that makes the room to save the choice.
  if (choice === 'necessary') {
    for (const key of Object.keys(localStorage)) {
      if (key === 'sinc_media_ratios' || (key.startsWith('sync_') && !key.startsWith(NOT_A_COPY))) localStorage.removeItem(key);
    }
  }
  localStorage.setItem(KEY, choice);
  window.dispatchEvent(new Event(CHANGED));
}

const subscribe = (onChange: () => void) => {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener('storage', onChange); // chosen in another tab
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener('storage', onChange);
  };
};

/** The choice, kept up to date. `undefined` while the page is still being prepared on the server. */
export const useStorageChoice = () => useSyncExternalStore<StorageChoice | null | undefined>(subscribe, getStorageChoice, () => undefined);
