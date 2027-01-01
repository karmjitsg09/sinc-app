import React, { useEffect, useState } from 'react';
import { useToast } from '../../context/ToastContext';
import { getUserPrivateDetails, upsertUserPrivateDetails } from '../../lib/profileService';
import { getPushSubscriptionState, sendPush, subscribeToPush, subscribeToPushState, unsubscribeFromPush } from '../../lib/pushNotificationService';
import { savesDone, trackSave } from './pendingSave';
import { SettingsGroup, SettingsRow, SwitchRow } from './SettingsParts';

const KINDS = [
  { key: 'direct_messages', label: 'Direct messages', text: 'Someone sends you a message' },
  { key: 'follow_requests', label: 'Followers', text: 'Someone asks to follow you, or accepts your request' },
  { key: 'interactions', label: 'Likes and comments', text: 'Someone likes or comments on your posts' },
];
const ALL_ON: Record<string, boolean> = { direct_messages: true, follow_requests: true, interactions: true };

const STATE_TEXT: Record<string, string> = {
  loading: 'Checking…',
  granted_subscribed: 'On in this browser, also while SINC is closed',
  denied: 'Blocked by your browser. Open the site settings next to the address, allow notifications, and reload the page.',
  unsupported: 'This browser cannot show notifications.',
};

export default function NotificationsSection({ userId }: { userId?: string }) {
  const toast = useToast();
  const { error: showError } = toast; // stays the same function, unlike the object around it
  const [state, setState] = useState('loading');
  const [changing, setChanging] = useState(false);
  const [error, setError] = useState('');
  const [test, setTest] = useState('');
  const [kinds, setKinds] = useState(ALL_ON);
  const [savingKind, setSavingKind] = useState(true); // until the saved choices are here
  const on = state === 'granted_subscribed';

  useEffect(() => {
    let here = true;
    const load = () => getPushSubscriptionState().then((s) => here && setState(s), () => here && setState('default'));
    load();
    const stop = subscribeToPushState(load);
    return () => { here = false; stop(); };
  }, []);

  useEffect(() => {
    if (!userId) return;
    let here = true;
    savesDone().then(() => getUserPrivateDetails(userId)).then(({ data, error: failed }) => {
      if (!here) return;
      if (failed) {
        showError('Could not load your notification choices. Check your connection and reload the page.');
        return;
      }
      if (data?.notification_preferences) setKinds({ ...ALL_ON, ...data.notification_preferences });
      setSavingKind(false);
    });
    return () => { here = false; };
  }, [userId, showError]);

  const togglePush = async () => {
    if (!userId) return;
    setChanging(true);
    setError('');
    setTest('');
    try {
      const result = on ? await unsubscribeFromPush(userId) : await subscribeToPush(userId);
      if (!result.success) setError(result.error || 'Could not change notifications. Try again.');
      setState(await getPushSubscriptionState());
    } catch (e: any) {
      setError(e?.message || 'Could not change notifications. Try again.');
    } finally {
      setChanging(false);
    }
  };

  // Kept on the account, because the server decides whether to send each notification
  const toggleKind = async (key: string) => {
    if (!userId || savingKind) return;
    const before = kinds;
    const next = { ...kinds, [key]: !kinds[key] };
    setKinds(next);
    setSavingKind(true);
    const result = await trackSave(upsertUserPrivateDetails(userId, { notification_preferences: next }));
    setSavingKind(false);
    if (result.success) return;
    console.warn('[Settings] Notification choice not saved:', result.error);
    setKinds(before);
    toast.error('Could not save your notification choice. Try again.');
  };

  const sendTest = async () => {
    setTest('Sending…');
    const reached = await sendPush({ recipientId: userId!, type: 'system' }).catch(() => undefined);
    setTest(reached ? 'Sent. It should appear in a moment.' : reached === 0 ? 'No browser was reached. Turn notifications off and on again, then retry.' : 'Could not send the test. Try again.');
  };

  return (
    <>
      <SettingsGroup title="This browser">
        <SwitchRow
          id="web-push-master-toggle"
          label="Notifications"
          text={STATE_TEXT[state] || 'Off in this browser'}
          on={on}
          onToggle={togglePush}
          disabled={changing || state === 'loading' || state === 'unsupported'}
        />
        {error && <p className="settings-error" role="alert">{error}</p>}
        {on && (
          <SettingsRow label="Test" text={<span role="status">{test || 'Send one to this browser to see if it arrives.'}</span>}>
            <button type="button" id="test-push-notification-btn" className="sinc-btn sinc-btn-secondary" onClick={sendTest} disabled={test === 'Sending…'}>Send a test</button>
          </SettingsRow>
        )}
      </SettingsGroup>

      <SettingsGroup title="What to notify you about" text="Counts for all your devices. Everything stays in your Notifications page, whatever you choose here. SINC does not email you about activity.">
        {KINDS.map(({ key, label, text }) => (
          <SwitchRow key={key} label={label} text={text} on={Boolean(kinds[key])} onToggle={() => toggleKind(key)} disabled={savingKind} />
        ))}
      </SettingsGroup>
    </>
  );
}
