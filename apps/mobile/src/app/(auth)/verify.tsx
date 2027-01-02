import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { Redirect, router } from 'expo-router';
import { AppText, FormError } from '@/components/ui';
import { AuthScreen, PrimaryButton, SIGN_UP_STEPS, backOr } from '@/components/auth/AuthScreen';
import { ValidationMessage } from '@/components/auth/AuthTextInput';
import { CODE_LENGTH, OTPInput } from '@/components/auth/OTPInput';
import { RESEND_SECONDS, ResendButton } from '@/components/auth/ResendButton';
import { useCountdown } from '@/hooks/useCountdown';
import { env } from '@/lib/env';
import { errorCode, friendlyError } from '@/lib/errors';
import { maskEmail } from '@/lib/maskEmail';
import { useAuth } from '@/providers/AuthProvider';

/** Confirms the email of a new account: with the code from the email, or by opening the link in it. */
export default function Verify() {
  const { pending, confirmWithCode, confirmWithLink, resendConfirmation } = useAuth();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [left, restart] = useCountdown();
  const running = useRef(false);

  useEffect(() => restart(RESEND_SECONDS), [restart]);

  const run = useCallback(async (work: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await work();
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);

  const submitCode = (value: string) =>
    run(async () => {
      try {
        await confirmWithCode(value);
      } catch (e) {
        setCode('');
        setError(friendlyError(e));
      }
    });

  /** `asked` is false when the app checks by itself, which must not show an error nobody caused. */
  const checkLink = useCallback(
    (asked: boolean) =>
      run(async () => {
        try {
          const confirmed = await confirmWithLink();
          if (!confirmed && asked) setError('Your email is not confirmed yet. Open the link we sent, then come back here.');
        } catch (e) {
          if (asked) setError(errorCode(e) === 'invalid_credentials' ? 'We could not log you in. If you already had an account with this email, log in with its password.' : friendlyError(e));
        }
      }),
    [run, confirmWithLink],
  );

  // Coming back from the email app: look right away, so the member does not have to tap anything.
  useEffect(() => {
    if (env.emailCodes) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void checkLink(false);
    });
    return () => sub.remove();
  }, [checkLink]);

  if (!pending) return busy ? null : <Redirect href="/sign-in" />;
  const email = <AppText variant="bodyStrong">{maskEmail(pending.email)}</AppText>;

  return (
    <AuthScreen
      title={env.emailCodes ? 'Enter the code' : 'Check your email'}
      subtitle={env.emailCodes ? <>Enter the {CODE_LENGTH}-digit code we sent to {email}.</> : <>We sent a link to {email}. Open it on this phone and it brings you back here.</>}
      step={SIGN_UP_STEPS}
      onBack={backOr('/welcome')}
      footer={{ label: 'I already have an account', onPress: () => router.replace('/sign-in') }}
    >
      {env.emailCodes ? (
        <>
          <OTPInput
            value={code}
            disabled={busy}
            error={Boolean(error)}
            onChange={(value) => {
              setCode(value);
              setError(null);
              if (value.length === CODE_LENGTH) void submitCode(value);
            }}
          />
          <ValidationMessage message={error} />
          <PrimaryButton title="Confirm" onPress={() => submitCode(code)} disabled={code.length < CODE_LENGTH} loading={busy} />
        </>
      ) : (
        <>
          <FormError message={error} />
          <PrimaryButton title="I’ve opened the link" onPress={() => checkLink(true)} loading={busy} />
        </>
      )}
      <ResendButton what={env.emailCodes ? 'code' : 'link'} onResend={resendConfirmation} left={left} restart={restart} />
      <AppText variant="footnote" tone="secondary" style={{ textAlign: 'center' }}>
        Nothing there? Look in your spam folder. If you already have a SINC account with this email, log in instead.
      </AppText>
    </AuthScreen>
  );
}
