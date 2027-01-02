import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import AuthLayout, { AuthPhoto } from '../components/AuthLayout';
import AuthInput from '../components/AuthInput';
import PasswordInput from '../components/PasswordInput';
import AuthButton from '../components/AuthButton';
import { validatePassword, PASSWORD_POLICY_HINT } from '../lib/passwordPolicy';

const LAYOUT = {
  headline: 'Let’s get you back in',
  picture: <AuthPhoto name="desk" size={[1280, 853]} place="wide" message="Good to have you back" />,
};

/** Asks for the email address and sends the reset link. */
export default function ForgotPassword() {
  const { forgotPassword, navigateAuth, oauthError, clearOauthError } = useAuth();
  const [email, setEmail] = useState<string>('');
  const [emailError, setEmailError] = useState<string>('');
  const [generalError, setGeneralError] = useState<string>('');
  const [isSubmitted, setIsSubmitted] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setGeneralError('');
    clearOauthError();
    const address = email.trim();
    if (!address) {
      setEmailError('Email is required');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      setEmailError('Please enter a valid email address');
      return;
    }

    setIsLoading(true);
    const res = await forgotPassword(address);
    setIsLoading(false);
    if (res.success) setIsSubmitted(true);
    else setGeneralError(res.error || '');
  };

  if (isSubmitted) {
    return (
      <AuthLayout {...LAYOUT} title="Check your email">
        <p className="login-intro" role="status">
          If <strong>{email.trim()}</strong> has a SINC account, a reset link is on its way. It can take a minute, so check your spam folder too.
        </p>
        <AuthButton type="button" onClick={() => navigateAuth('login')}>Back to Sign In</AuthButton>
        <button type="button" className="login-signup-btn" onClick={() => setIsSubmitted(false)}>
          Use a different email
        </button>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout {...LAYOUT} title="Reset your password" intro="Enter the email you signed up with and we’ll send you a link to choose a new password.">
      {(generalError || oauthError) && <div className="auth-general-error" role="alert">{generalError || oauthError}</div>}
      <form onSubmit={handleSubmit} className="auth-form" noValidate>
        <AuthInput
          label="Email"
          id="forgot-email"
          type="email"
          autoComplete="email"
          placeholder="Enter your email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setEmailError('');
          }}
          error={emailError}
        />
        <AuthButton type="submit" isLoading={isLoading}>Send Reset Link</AuthButton>
      </form>
      <button type="button" className="login-signup-btn" onClick={() => navigateAuth('login')}>
        Back to Sign In
      </button>
    </AuthLayout>
  );
}

/** Shown after opening the emailed link, which has already signed the member in. */
export function SetNewPassword() {
  const { updatePassword, finishPasswordReset } = useAuth();
  const [newPassword, setNewPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [errors, setErrors] = useState<{ newPassword?: string; confirmPassword?: string }>({});
  const [generalError, setGeneralError] = useState<string>('');
  const [isDone, setIsDone] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setGeneralError('');
    const found = {
      newPassword: validatePassword(newPassword) || '',
      confirmPassword: !confirmPassword ? 'Please confirm your password' : newPassword !== confirmPassword ? 'Passwords do not match' : '',
    };
    setErrors(found);
    if (found.newPassword || found.confirmPassword) return;

    setIsLoading(true);
    const res = await updatePassword(newPassword);
    setIsLoading(false);
    if (res.success) setIsDone(true);
    else setGeneralError(res.error || 'Unable to update password. Please try again.');
  };

  if (isDone) {
    return (
      <AuthLayout {...LAYOUT} title="Password updated">
        <p className="login-intro" role="status">You’re signed in. Use your new password next time.</p>
        <AuthButton type="button" onClick={finishPasswordReset}>Continue to SINC</AuthButton>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout {...LAYOUT} title="Choose a new password">
      {generalError && <div className="auth-general-error" role="alert">{generalError}</div>}
      <form onSubmit={handleSubmit} className="auth-form" noValidate>
        <PasswordInput
          label="New password"
          id="new-password"
          autoComplete="new-password"
          placeholder="Enter a new password"
          hint={PASSWORD_POLICY_HINT}
          value={newPassword}
          onChange={(e) => {
            setNewPassword(e.target.value);
            setErrors((prev) => ({ ...prev, newPassword: '' }));
          }}
          error={errors.newPassword}
        />
        <PasswordInput
          label="Confirm new password"
          id="confirm-password"
          autoComplete="new-password"
          placeholder="Enter it again"
          value={confirmPassword}
          onChange={(e) => {
            setConfirmPassword(e.target.value);
            setErrors((prev) => ({ ...prev, confirmPassword: '' }));
          }}
          error={errors.confirmPassword}
        />
        <AuthButton type="submit" isLoading={isLoading}>Update Password</AuthButton>
      </form>
      <button type="button" className="login-signup-btn" onClick={finishPasswordReset}>
        Keep my current password
      </button>
    </AuthLayout>
  );
}
