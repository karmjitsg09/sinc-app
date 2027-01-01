/** What a member can choose: always Dark Black, or whatever the device uses. */
export type AppearancePreference = 'system' | 'dark';

/** Reads a saved choice. "light" was offered until January 2027; those members now follow their device. */
export const appearanceFrom = (saved: unknown): AppearancePreference => (saved === 'dark' ? 'dark' : 'system');
