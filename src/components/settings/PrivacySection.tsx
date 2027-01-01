import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { forget } from '../../lib/cachedRead';
import {
  isPrivateVisibility,
  normalizeActivityPrivacy,
  normalizePrivacySettings,
  type ActivityPrivacySettings,
  type PrivacySettings
} from '../../lib/privacySettings';
import { getProfileRow, getUserPrivateDetails, upsertUserPrivateDetails } from '../../lib/profileService';
import { getChatClient } from '../../messaging/services/chatClient';
import BlockedAccounts from './BlockedAccounts';
import { savesDone, trackSave } from './pendingSave';
import { LinkRow, SettingsGroup, SettingsRow, SwitchRow } from './SettingsParts';

const ACCOUNT_CHOICES = [
  { value: 'everyone', name: 'Public', text: 'Every member can see your profile and posts, and follow you right away.' },
  { value: 'followers_only', name: 'Private', text: 'Only followers you approved can see your posts and details. New followers send a request first.' },
];

export default function PrivacySection({ user }: { user: any }) {
  const { updateProfile: updateAuthProfile } = useAuth();
  const toast = useToast();
  const { error: showError } = toast; // stays the same function, unlike the object around it
  const [settings, setSettings] = useState<PrivacySettings>(() => normalizePrivacySettings(user?.privacy_settings, user?.is_private));
  const [activityPrivacy, setActivityPrivacy] = useState<ActivityPrivacySettings>(() => normalizeActivityPrivacy(user));
  const [saving, setSaving] = useState(true); // until the saved choices are here
  const [loadingActivity, setLoadingActivity] = useState(Boolean(user?.id));
  const [savingActivityKey, setSavingActivityKey] = useState<keyof ActivityPrivacySettings | null>(null);
  const [activityFeedback, setActivityFeedback] = useState<{ kind: 'status' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!user?.id) return;
    let here = true;
    setLoadingActivity(true);
    setActivityFeedback(null);
    savesDone()
      .then(() => Promise.all([getUserPrivateDetails(user.id), getProfileRow(user.id)]))
      .then(([details, account]) => {
        if (details.error) throw new Error(details.error);
        if (!here) return;
        setSettings(normalizePrivacySettings(details.data?.privacy_settings, account?.is_private));
        setActivityPrivacy(normalizeActivityPrivacy(details.data));
        setSaving(false);
        setLoadingActivity(false);
      })
      .catch((e) => {
        console.warn('[Settings] Privacy choices not loaded:', e);
        if (here) {
          setActivityFeedback({ kind: 'error', text: 'Could not load your activity privacy settings. Reload to try again.' });
          showError('Could not load your privacy choices. Check your connection and reload the page.');
        }
      });
    return () => { here = false; };
  }, [user?.id, showError]);

  // Keep activity privacy switches synchronized across tabs and devices.
  useEffect(() => {
    if (!user?.id) return;
    return getChatClient(user.id).subscribeActivityPrivacy((next) => {
      forget('private-details');
      setActivityPrivacy(normalizeActivityPrivacy(next));
      void updateAuthProfile({ show_online_status: next.show_online_status, show_last_seen: next.show_last_seen } as any);
    });
  }, [user?.id, updateAuthProfile]);

  // The account can also become private or public elsewhere, such as in Edit profile.
  useEffect(() => setSettings((now) => normalizePrivacySettings(now, user?.is_private)), [user?.is_private]);

  const save = async (change: Partial<PrivacySettings>) => {
    if (!user?.id || saving) return;
    let saved = settings; // what to go back to
    const next = { ...settings, ...change };
    setSettings(next);
    setSaving(true);
    try {
      await trackSave(
        (async () => {
          const changesAccount = change.profile_visibility !== undefined;
          if (changesAccount) {
            // The private-account flag is what the database enforces, so from here on the choice counts
            const isPrivate = isPrivateVisibility(next.profile_visibility);
            await updateAuthProfile({ is_private: isPrivate, isPrivate } as any);
            saved = next;
          }
          const details = await upsertUserPrivateDetails(user.id, { privacy_settings: next });
          if (details.success) await updateAuthProfile({ privacy_settings: next } as any);
          else if (changesAccount) console.warn('[Settings] Only the private-account flag was saved:', details.error);
          else throw new Error(details.error);
        })(),
      );
      toast.success('Privacy choice saved');
    } catch (e) {
      console.error('[Settings] Privacy choice not saved:', e);
      setSettings(saved);
      toast.error('Could not save your privacy choice. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  const toggleActivityPrivacy = async (key: keyof ActivityPrivacySettings) => {
    if (!user?.id || loadingActivity || savingActivityKey !== null) return;
    const previous = activityPrivacy;
    const nextValue = !activityPrivacy[key];
    const next = { ...activityPrivacy, [key]: nextValue };
    setActivityPrivacy(next);
    setSavingActivityKey(key);
    setActivityFeedback({ kind: 'status', text: 'Saving…' });
    try {
      await trackSave(
        (async () => {
          const result = await upsertUserPrivateDetails(user.id, { [key]: nextValue });
          if (!result.success) throw new Error(result.error || 'Could not save setting.');
          await updateAuthProfile({ [key]: nextValue } as any);
        })(),
      );
      const savedText = key === 'show_online_status'
        ? `Online status ${nextValue ? 'visible' : 'hidden'}`
        : `Last seen ${nextValue ? 'visible' : 'hidden'}`;
      setActivityFeedback({ kind: 'status', text: `${savedText}.` });
      toast.success(`${savedText}.`);
    } catch (e) {
      console.error('[Settings] Activity privacy setting not saved:', e);
      setActivityPrivacy(previous);
      setActivityFeedback({ kind: 'error', text: 'Could not save your activity privacy setting. Please try again.' });
      toast.error('Could not save your activity privacy setting. Check your connection and try again.');
    } finally {
      setSavingActivityKey(null);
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

      <SettingsGroup
        title="Activity Status & Privacy"
        text="Control whether other members can see when you are online or when you were last active. Messaging continues to work normally either way."
      >
        <SwitchRow
          id="show-online-status-toggle"
          label="Show My Online Status"
          text="Allow other members to see when you are currently online. Turn off to hide your online indicator."
          on={activityPrivacy.show_online_status}
          onToggle={() => void toggleActivityPrivacy('show_online_status')}
          disabled={loadingActivity || savingActivityKey !== null}
        />
        <SwitchRow
          id="show-last-seen-toggle"
          label="Show My Last Seen"
          text="Allow other members to see when you were last active. Turn off to hide your last active time."
          on={activityPrivacy.show_last_seen}
          onToggle={() => void toggleActivityPrivacy('show_last_seen')}
          disabled={loadingActivity || savingActivityKey !== null}
        />
        {loadingActivity && !activityFeedback && (
          <p className="settings-status" role="status">Loading your activity privacy settings…</p>
        )}
        {activityFeedback && (
          <p
            className={`settings-status${activityFeedback.kind === 'error' ? ' is-error' : ''}`}
            role={activityFeedback.kind === 'error' ? 'alert' : 'status'}
          >
            {activityFeedback.text}
          </p>
        )}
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
