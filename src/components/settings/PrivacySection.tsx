import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { forget } from '../../lib/cachedRead';
import { isPrivateVisibility, normalizePrivacySettings, type PrivacySettings } from '../../lib/privacySettings';
import { getProfileRow, getUserPrivateDetails, upsertUserPrivateDetails } from '../../lib/profileService';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import BlockedAccounts from './BlockedAccounts';
import { LinkRow, SettingsGroup, SettingsRow } from './SettingsParts';

const ACCOUNT_CHOICES = [
  { value: 'everyone', name: 'Public', text: 'Every member can see your profile and posts, and follow you right away.' },
  { value: 'followers_only', name: 'Private', text: 'Only followers you approved can see your posts and details. New followers send a request first.' },
];

export default function PrivacySection({ user }: { user: any }) {
  const { updateProfile: updateAuthProfile } = useAuth();
  const toast = useToast();
  const { error: showError } = toast; // stays the same function, unlike the object around it
  const [settings, setSettings] = useState<PrivacySettings>(() => normalizePrivacySettings(user?.privacy_settings, user?.is_private));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user?.id) return;
    let here = true;
    Promise.all([getUserPrivateDetails(user.id), getProfileRow(user.id)])
      .then(([details, account]) => {
        if (here && details.data?.privacy_settings) setSettings(normalizePrivacySettings(details.data.privacy_settings, account?.is_private));
      })
      .catch((e) => {
        console.warn('[Settings] Privacy choices not loaded:', e);
        if (here) showError('Could not load your privacy choices. Check your connection and reload the page.');
      });
    return () => { here = false; };
  }, [user?.id, showError]);

  const save = async (change: Partial<PrivacySettings>) => {
    if (!user?.id || saving) return;
    const before = settings;
    const next = { ...settings, ...change };
    setSettings(next);
    setSaving(true);
    try {
      const changesAccount = change.profile_visibility !== undefined;
      if (changesAccount && isSupabaseConfigured) {
        // The private-account flag is what the database enforces
        const isPrivate = isPrivateVisibility(next.profile_visibility);
        const { error } = await supabase.from('profiles').update({ is_private: isPrivate }).eq('id', user.id);
        if (error) throw new Error(error.message);
        forget('profile');
        updateAuthProfile({ is_private: isPrivate, isPrivate } as any);
      }
      // The detailed choices. The flag above is enough for the account setting on its own.
      const details = await upsertUserPrivateDetails(user.id, { privacy_settings: next });
      if (!details.success && !(changesAccount && details.pendingMigration)) throw new Error(details.error);
      if (details.success) updateAuthProfile({ privacy_settings: next } as any);
      toast.success('Privacy choice saved');
    } catch (e) {
      console.error('[Settings] Privacy choice not saved:', e);
      setSettings(before);
      toast.error('Could not save your privacy choice. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <SettingsGroup title="Who can see your account">
        <div role="radiogroup" aria-label="Who can see your account">
          {ACCOUNT_CHOICES.map(({ value, name, text }) => (
            <label key={value} className="settings-row settings-choice">
              <input
                type="radio"
                name="profile_visibility"
                value={value}
                checked={isPrivateVisibility(settings.profile_visibility) === isPrivateVisibility(value)}
                onChange={() => save({ profile_visibility: value })}
                disabled={saving}
              />
              <span className="settings-row-words">
                <span className="settings-row-label">{name}</span>
                <span className="settings-row-text">{text}</span>
              </span>
            </label>
          ))}
        </div>
      </SettingsGroup>

      <SettingsGroup title="Who can see what">
        <SettingsRow label="Posts" text="You choose the audience for each post when you write it." />
        <SettingsRow label="Location" text="Your city and country on your profile">
          <select className="settings-select" aria-label="Who can see your location" value={settings.location_visibility} onChange={(e) => save({ location_visibility: e.target.value })} disabled={saving}>
            <option value="everyone">Everyone</option>
            <option value="followers">Followers</option>
            <option value="only_me">Only me</option>
          </select>
        </SettingsRow>
        <SettingsRow label="Date of birth and email address" text="Never shown to other members." />
      </SettingsGroup>

      <BlockedAccounts userId={user?.id} />

      <SettingsGroup title="Your data">
        <LinkRow label="Cookie preferences" text="Choose what SINC may keep in this browser" href="/cookie-preferences" />
        <LinkRow label="Privacy Policy" text="What SINC stores and who can see it" href="/privacy-policy" />
      </SettingsGroup>
    </>
  );
}
