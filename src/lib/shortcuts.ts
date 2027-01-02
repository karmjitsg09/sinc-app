import { useSyncExternalStore } from 'react';

const never = () => () => {};

/** The key that goes with K or Enter here: ⌘ on Apple devices, Ctrl elsewhere. */
export const useModKey = (): '⌘' | 'Ctrl' =>
  useSyncExternalStore(never, () => (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl'), () => 'Ctrl');

/** What a button's tooltip says, with the key that does the same. */
export const withKey = (label: string, key: string): string => `${label} (${key})`;
