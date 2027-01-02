'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { Copy, ShieldCheck } from 'lucide-react';
import BrandLogo from '@/components/brand/BrandLogo';
import Dialog from '@/components/moderation/Dialog';
import { useToast } from '@/context/ToastContext';
import { supabase } from '@/lib/supabase';
import { adminCall } from './api';
import type { Role } from './types';
import { ROLE_NAME } from './words';

function codeProblem(error: { status?: number; code?: string }): string {
  if (error.status === 429) return 'Too many tries. Wait a minute, then use a new code.';
  if (error.code === 'mfa_verification_failed') return 'That code is not right. Codes change every 30 seconds; enter the one showing now.';
  if (error.code?.startsWith('mfa_totp')) return 'Authenticator codes are switched off for SINC. Tell an owner.';
  return 'The code could not be checked. Try again.';
}

/** The six-digit field. Checks the code with the login service, then has the database record it. */
function CodeForm({ factorId, label, submitLabel, onDone, formId }: { factorId?: string; label: string; submitLabel?: string; onDone: () => void; formId?: string }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const problem = await (async () => {
      if (!/^\d{6}$/.test(code)) return 'Enter the 6 digits from your authenticator app.';
      setBusy(true);
      try {
        let factor = factorId;
        if (!factor) {
          const { data, error } = await supabase.auth.mfa.listFactors();
          if (error) return codeProblem(error);
          factor = data.totp[0]?.id;
          if (!factor) return 'Your authenticator was removed. Reload this page to set up a new one.';
        }
        const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor, code });
        if (error) return codeProblem(error);
        await adminCall('confirm-authenticator', {});
        return '';
      } catch (e) {
        return e instanceof Error ? e.message : 'The code could not be checked. Try again.';
      } finally {
        setBusy(false);
      }
    })();
    setError(problem);
    if (problem) {
      setCode('');
      input.current?.focus();
    } else onDone();
  };

  return (
    <form id={formId} onSubmit={submit} noValidate>
      <label className="sinc-field" htmlFor={id}>
        <span className="sinc-field-label">{label}</span>
        <input
          ref={input}
          id={id}
          data-autofocus
          className="sinc-input adm-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          placeholder="000000"
          value={code}
          disabled={busy}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
        />
      </label>
      {error && <p id={`${id}-error`} className="sinc-form-error" role="alert">{error}</p>}
      {submitLabel && <button type="submit" className="sinc-btn sinc-btn-primary adm-wide" disabled={busy}>{busy ? 'Checking' : submitLabel}</button>}
    </form>
  );
}

function Frame({ title, children, onSignOut }: { title: string; children: React.ReactNode; onSignOut: () => void }) {
  return (
    <main id="sinc-main-content" className="adm-center">
      <section className="adm-door" aria-labelledby="adm-door-title">
        <BrandLogo size="md" variant="lockup" />
        <h1 id="adm-door-title">{title}</h1>
        {children}
        <button type="button" className="sinc-btn sinc-btn-ghost adm-wide" onClick={onSignOut}>Log out</button>
      </section>
    </main>
  );
}

export function CodeScreen({ username, onDone, onSignOut }: { username: string; onDone: () => void; onSignOut: () => void }) {
  return (
    <Frame title="Enter your code" onSignOut={onSignOut}>
      <p>Open your authenticator app and enter the code for SINC. You are logged in as @{username}.</p>
      <CodeForm label="6-digit code" submitLabel="Continue" onDone={onDone} />
      <p className="adm-small">No access to your authenticator app? Ask an owner to reset it.</p>
    </Frame>
  );
}

export function DeniedScreen({ username, onSignOut }: { username?: string; onSignOut: () => void }) {
  return (
    <Frame title="You do not have access" onSignOut={onSignOut}>
      <p>This page is for the SINC team.{username && ` You are logged in as @${username}.`} If you have a team account, log out and use that one.</p>
      <Link className="sinc-btn sinc-btn-primary adm-wide" href="/">Go to SINC</Link>
    </Frame>
  );
}

export function ExpiredScreen({ onSignOut }: { onSignOut: () => void }) {
  return (
    <Frame title="This invitation has ended" onSignOut={onSignOut}>
      <p>Invitations last 7 days. Ask an owner to invite you again.</p>
    </Frame>
  );
}

export function SetupScreen({ username, role, onDone, onSignOut }: { username: string; role: Role; onDone: () => void; onSignOut: () => void }) {
  const toast = useToast();
  const [factor, setFactor] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const start = async () => {
    setBusy(true);
    setError('');
    // A set-up that was started and left behind would block a new one.
    const { data: existing } = await supabase.auth.mfa.listFactors();
    for (const old of existing?.all ?? []) if (old.status === 'unverified') await supabase.auth.mfa.unenroll({ factorId: old.id });
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', issuer: 'SINC', friendlyName: 'SINC team' });
    setBusy(false);
    if (error) setError(codeProblem(error));
    else setFactor({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(factor!.secret);
      toast.success('Key copied');
    } catch {
      toast.error('Copying is blocked here. Select the key and copy it.');
    }
  };

  if (!factor) {
    return (
      <Frame title="Protect your team access" onSignOut={onSignOut}>
        <p>@{username}, you are joining the SINC team as <strong>{ROLE_NAME[role].toLowerCase()}</strong>. An authenticator app on your phone keeps this area safe if someone learns your password.</p>
        <ul className="adm-notes">
          <li>You need an app such as Google Authenticator, Microsoft Authenticator or 1Password.</li>
          <li>You enter a code at each new login here, and before the most serious actions.</li>
          <li>Entering a code logs you out of SINC on your other devices, including the phone app.</li>
        </ul>
        {error && <p className="sinc-form-error" role="alert">{error}</p>}
        <button type="button" className="sinc-btn sinc-btn-primary adm-wide" onClick={start} disabled={busy}>{busy ? 'Preparing' : 'Show the QR code'}</button>
      </Frame>
    );
  }
  return (
    <Frame title="Scan this code" onSignOut={onSignOut}>
      <p>In your authenticator app, add an account and scan this.</p>
      <img className="adm-qr" src={factor.qr} width={188} height={188} alt="QR code for your authenticator app. The same key is written below." />
      <details className="adm-key">
        <summary>Can’t scan it? Type the key</summary>
        <div>
          <code>{factor.secret}</code>
          <button type="button" className="sinc-icon-btn" aria-label="Copy the key" onClick={copy}><Copy size={16} /></button>
        </div>
      </details>
      <CodeForm factorId={factor.id} label="Then enter the code it shows" submitLabel="Finish" onDone={onDone} />
    </Frame>
  );
}

export function CodeDialog({ open, onDone, onCancel }: { open: boolean; onDone: () => void; onCancel: () => void }) {
  return (
    <Dialog
      open={open}
      title="Confirm it is you"
      description="This action needs a new code from your authenticator app."
      onClose={onCancel}
      footer={
        <>
          <button type="button" className="sinc-btn sinc-btn-ghost" onClick={onCancel}>Cancel</button>
          <button type="submit" form="adm-code-form" className="sinc-btn sinc-btn-primary"><ShieldCheck size={16} aria-hidden /> Confirm</button>
        </>
      }
    >
      <CodeForm formId="adm-code-form" label="6-digit code" onDone={onDone} />
    </Dialog>
  );
}

/** Keeps the browser tab's name in step with the screen. The page itself carries no title, so it gives nothing away. */
export function useAdminTitle(title: string) {
  useEffect(() => {
    document.title = `${title} · SINC admin`;
  }, [title]);
}
