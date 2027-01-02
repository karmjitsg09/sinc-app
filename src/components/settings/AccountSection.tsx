import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Copy, LogOut, Pencil } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { supabase } from '../../lib/supabase';
import DeleteAccountCard from './DeleteAccountCard';
import { LinkRow, SettingsGroup, SettingsRow } from './SettingsParts';

const PROVIDERS: Record<string, string> = { google: 'Google', email: 'Email and password' };

export default function AccountSection({ user, onEditProfile }: { user: any; onEditProfile?: () => void }) {
  const { forgotPassword, logout } = useAuth();
  const toast = useToast();
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState('');
  const [leaving, setLeaving] = useState(false);
  // Only decides whether the link shows. The admin area checks everyone again.
  const team = useQuery({
    queryKey: ['on-the-team', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('admin_session');
      if (error) throw error;
      return (data as { state: string }).state !== 'none';
    },
    enabled: Boolean(user?.id),
    staleTime: 5 * 60_000,
  });
  const providers: string[] = user?.sign_in_providers || [];
  const hasPassword = providers.includes('email');
  const avatar = user?.avatar_url || user?.user_metadata?.avatar_url;
  const name = user?.name || user?.user_metadata?.full_name || 'Member';

  const sendPasswordLink = async () => {
    setSending(true);
    const result = await forgotPassword(user.email);
    setSending(false);
    if (result.success) setSentTo(user.email);
    else toast.error(result.error || 'We could not send the link. Try again.');
  };

  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(user.id);
      toast.success('User ID copied');
    } catch {
      toast.error('Your browser did not allow copying. Select the ID and copy it yourself.');
    }
  };

  const signOut = async () => {
    setLeaving(true);
    try {
      await logout();
    } catch {
      setLeaving(false);
      toast.error('Could not sign you out. Try again.');
    }
  };

  return (
    <>
      <SettingsGroup title="Profile">
        <div className="settings-row">
          <div className="settings-person">
            {avatar ? <img src={avatar} alt="" /> : <span aria-hidden="true">{name.trim().charAt(0).toUpperCase()}</span>}
            <div className="settings-row-words">
              <div className="settings-row-label">{name}</div>
              <div className="settings-row-text">{user?.role || 'No profession added yet'}</div>
            </div>
          </div>
          {onEditProfile && (
            <button type="button" id="settings-edit-profile-btn" className="sinc-btn sinc-btn-secondary" onClick={onEditProfile}>
              <Pencil size={15} aria-hidden="true" />
              <span>Edit profile</span>
            </button>
          )}
        </div>
        <SettingsRow label="Username" text={<>@{user?.username || 'not chosen yet'}. Change it in Edit profile.</>} />
      </SettingsGroup>

      {team.data && (
        <SettingsGroup title="SINC team">
          <LinkRow label="Admin area" text="Opens with a code from your authenticator app." href="/admin" />
        </SettingsGroup>
      )}

      <SettingsGroup title="Signing in">
        <SettingsRow label="Email address" text={user?.email || 'Not available'} />
        <SettingsRow label="Ways to sign in" text={providers.map((p) => PROVIDERS[p] || p).join(' and ') || 'Not available'} />
        {user?.email && (
          <SettingsRow
            label="Password"
            text={
              <span role="status">
                {sentTo
                  ? `We sent a link to ${sentTo}. Open it to choose your new password.`
                  : hasPassword
                    ? 'We email you a link to choose a new one.'
                    : 'You have none yet. We email you a link to choose one.'}
              </span>
            }
          >
            <button type="button" className="sinc-btn sinc-btn-secondary" onClick={sendPasswordLink} disabled={sending || Boolean(sentTo)}>
              {sending ? 'Sending…' : hasPassword ? 'Change password' : 'Add a password'}
            </button>
          </SettingsRow>
        )}
        <SettingsRow label="This browser" text="Sign out if other people use this device.">
          <button type="button" className="sinc-btn sinc-btn-secondary" onClick={signOut} disabled={leaving}>
            <LogOut size={15} aria-hidden="true" />
            <span>{leaving ? 'Signing out…' : 'Sign out'}</span>
          </button>
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title="Account details">
        {user?.created_at && (
          <SettingsRow label="Member since" text={new Date(user.created_at).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })} />
        )}
        <SettingsRow label="User ID" text={<><span className="settings-code">{user?.id}</span> Our team may ask for it when you need help.</>}>
          <button type="button" className="sinc-btn sinc-btn-secondary" onClick={copyId} aria-label="Copy user ID">
            <Copy size={15} aria-hidden="true" />
            <span>Copy</span>
          </button>
        </SettingsRow>
      </SettingsGroup>

      <DeleteAccountCard />
    </>
  );
}
