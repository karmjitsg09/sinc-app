import React, { useRef, useState } from 'react';
import { type TextInputInstance } from 'react-native';
import { router, usePreventRemove } from 'expo-router';
import { fieldErrors, forgotPasswordSchema, resetPasswordSchema } from '@sinc/shared';
import { AppText, FormError } from '@/components/ui';
import { AuthScreen, PrimaryButton, backOr } from '@/components/auth/AuthScreen';
import { AuthTextInput, PasswordInput, PasswordRules, ValidationMessage } from '@/components/auth/AuthTextInput';
import { CODE_LENGTH, OTPInput } from '@/components/auth/OTPInput';
import { RESEND_SECONDS, ResendButton } from '@/components/auth/ResendButton';
import { SuccessAnimation } from '@/components/auth/SuccessAnimation';
import { useCountdown } from '@/hooks/useCountdown';
import { env } from '@/lib/env';
import { friendlyError, isEmailJustSent } from '@/lib/errors';
import { maskEmail } from '@/lib/maskEmail';
import { useAuth } from '@/providers/AuthProvider';

type Step = 'email' | 'sent' | 'password' | 'done';

/** Email, then the code (or the link, which finishes on the website), then a new password. */
export default function ForgotPassword() {
  const auth = useAuth();
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [form, setForm] = useState({ password: '', confirmPassword: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [left, restart] = useCountdown();
  const confirmField = useRef<TextInputInstance>(null);

  const run = async (work: () => Promise<void>, onError?: () => void) => {
    if (busy) return;
    setBusy(true);
    setFormError(null);
    try {
      await work();
    } catch (e) {
      onError?.();
      setFormError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const send = () => {
    const parsed = forgotPasswordSchema.safeParse({ email });
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    void run(async () => {
      try {
        await auth.sendPasswordReset(parsed.data.email);
      } catch (e) {
        // Asked a moment ago: that email is still valid, so carry on to the next step.
        if (!isEmailJustSent(e)) throw e;
      }
      setEmail(parsed.data.email);
      restart(RESEND_SECONDS);
      setStep('sent');
    });
  };
  const check = (value: string) =>
    run(async () => {
      await auth.startPasswordReset(email, value);
      setStep('password');
    }, () => setCode(''));
  const save = () => {
    const parsed = resetPasswordSchema.safeParse(form);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    void run(async () => {
      await auth.finishPasswordReset(parsed.data.password);
      setStep('done');
    });
  };
  // The code already opened a session. Leaving without a new password, by any kind of Back, must end it.
  usePreventRemove(step === 'password', ({ repeat }) => {
    void run(async () => {
      await auth.cancelPasswordReset();
      repeat();
    });
  });

  if (step === 'email') {
    return (
      <AuthScreen title="Forgot your password?" subtitle="Enter the email you use for SINC and we’ll help you choose a new one." onBack={backOr('/sign-in')} footer={{ label: 'Back to log in', onPress: () => router.dismissTo('/sign-in') }}>
        <FormError message={formError} />
        <AuthTextInput
          label="Email"
          value={email}
          onChangeText={(v) => {
            setEmail(v);
            setErrors({});
          }}
          error={errors.email}
          clearable
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          keyboardType="email-address"
          textContentType="emailAddress"
          returnKeyType="send"
          submitBehavior="submit"
          onSubmitEditing={send}
        />
        <PrimaryButton title={env.emailCodes ? 'Send code' : 'Send link'} onPress={send} loading={busy} disabled={!email.trim()} />
      </AuthScreen>
    );
  }

  if (step === 'sent') {
    // The same words whether or not the account exists, so nobody can test which emails are members.
    const address = <AppText variant="bodyStrong">{maskEmail(email)}</AppText>;
    return (
      <AuthScreen
        title={env.emailCodes ? 'Enter the code' : 'Check your email'}
        subtitle={env.emailCodes ? <>If {address} has a SINC account, we sent it a {CODE_LENGTH}-digit code.</> : <>If {address} has a SINC account, we sent it a link. It opens the SINC website, where you choose a new password. Then log in here with it.</>}
        onBack={() => {
          setCode('');
          setFormError(null);
          setStep('email');
        }}
        footer={{ label: 'Back to log in', onPress: () => router.dismissTo('/sign-in') }}
      >
        {env.emailCodes ? (
          <>
            <OTPInput
              value={code}
              disabled={busy}
              error={Boolean(formError)}
              onChange={(value) => {
                setCode(value);
                setFormError(null);
                if (value.length === CODE_LENGTH) void check(value);
              }}
            />
            <ValidationMessage message={formError} />
            <PrimaryButton title="Continue" onPress={() => check(code)} disabled={code.length < CODE_LENGTH} loading={busy} />
          </>
        ) : null}
        <ResendButton what={env.emailCodes ? 'code' : 'link'} onResend={() => auth.sendPasswordReset(email)} left={left} restart={restart} />
      </AuthScreen>
    );
  }

  if (step === 'password') {
    return (
      <AuthScreen title="Create a new password" subtitle="You’ll be logged out on your other devices." onBack={backOr('/sign-in')}>
        <FormError message={formError} />
        <PasswordInput
          label="New password"
          value={form.password}
          onChangeText={(password) => setForm((f) => ({ ...f, password }))}
          error={errors.password}
          autoFocus
          autoComplete="new-password"
          textContentType="newPassword"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => confirmField.current?.focus()}
        />
        <PasswordRules password={form.password} />
        <PasswordInput
          ref={confirmField}
          label="Repeat new password"
          value={form.confirmPassword}
          onChangeText={(confirmPassword) => setForm((f) => ({ ...f, confirmPassword }))}
          error={errors.confirmPassword}
          autoComplete="new-password"
          textContentType="newPassword"
          returnKeyType="done"
          onSubmitEditing={save}
        />
        <PrimaryButton title="Save password" onPress={save} loading={busy} disabled={!form.password || !form.confirmPassword} />
      </AuthScreen>
    );
  }

  return (
    <AuthScreen title="Password changed" subtitle="Log in with your new password.">
      <SuccessAnimation size={72} />
      <PrimaryButton title="Log in" onPress={() => router.dismissTo('/sign-in')} />
    </AuthScreen>
  );
}
