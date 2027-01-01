/** What a member can choose: whatever the device uses, always white, or always black. */
export type AppearancePreference = 'default' | 'light' | 'dark';

/** Reads a saved choice. Accounts (profiles.appearance) store "default" as "system", the database's word for it. */
export const appearanceFrom = (saved: unknown): AppearancePreference => (saved === 'light' || saved === 'dark' ? saved : 'default');
export const appearanceToSave = (choice: AppearancePreference) => (choice === 'default' ? 'system' : choice);
