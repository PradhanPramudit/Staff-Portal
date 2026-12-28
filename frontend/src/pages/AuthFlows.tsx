import React, { useState, useEffect } from 'react';
import {
  Building2,
  Mail,
  Lock,
  KeyRound,
  CheckCircle2,
  RefreshCw,
  LogOut,
  Clock,
  ArrowRight,
  User,
  Terminal,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useRoute, navigate } from '../lib/router';
import { useToast } from '../hooks/useToast';
import * as api from '../lib/api';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { PasswordStrengthBar } from '../components/auth/AuthWidgets';

// ============================================================================
// 1. VERIFY EMAIL PAGE (6-Digit OTP)
// ============================================================================

export const VerifyEmailPage: React.FC = () => {
  const { user, logout, refreshAuth } = useAuth();
  const { success, error } = useToast();

  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [verified, setVerified] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [emailConfigured, setEmailConfigured] = useState<boolean>(true);

  useEffect(() => {
    api
      .getPublicAuthConfig()
      .then((cfg) => setEmailConfigured(cfg.emailProviderConfigured))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(id);
  }, [cooldown]);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = code.replace(/[\s-]/g, '');
    if (!/^\d{6}$/.test(cleaned)) {
      setErrorMsg('Please enter the 6-digit numeric code sent to your email.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      await api.verifyEmail({ code: cleaned });
      setVerified(true);
      await new Promise((resolve) => setTimeout(resolve, 950));
      await refreshAuth({ silent: true });
      navigate('/');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to verify code.');
      setLoading(false);
    }
  };

  const handleResend = async () => {
    setResending(true);
    setErrorMsg(null);
    try {
      await api.resendVerificationEmail();
      setCooldown(45);
      success('A new 6-digit verification code has been sent.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to resend verification code.';
      setErrorMsg(msg);
      error(msg);
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md px-4 animate-page-enter">
        <div className="bg-white dark:bg-zinc-900 py-8 px-6 shadow-pop border border-zinc-200 dark:border-zinc-800 rounded-lg sm:px-10 space-y-5">
          {verified ? (
            <div className="py-6 text-center space-y-4 animate-fade-in">
              <div className="w-14 h-14 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto animate-check-pop">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">
                  Email Verified
                </h2>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  Opening your workspace…
                </p>
              </div>
              <div className="w-40 h-1 bg-zinc-100 dark:bg-zinc-800 rounded-full mx-auto overflow-hidden">
                <div className="h-full bg-emerald-500 rounded-full animate-progress-fill" />
              </div>
            </div>
          ) : (
            <>
              <div className="text-center">
                <div className="w-12 h-12 rounded-xl bg-accent-600/10 text-accent-600 dark:text-accent-400 flex items-center justify-center mx-auto">
                  <Mail className="w-6 h-6" />
                </div>
                <h2 className="mt-3 text-lg font-bold text-zinc-900 dark:text-zinc-100">
                  Verify Your Work Email
                </h2>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  We sent a 6-digit verification code to{' '}
                  <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200">
                    {user?.email}
                  </span>
                </p>
              </div>

              {!emailConfigured && (
                <div className="p-3 rounded bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
                  <Terminal className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Local Console Mailer Active</p>
                    <p className="mt-0.5">
                      No email API key is set in <code className="font-mono">.env</code> yet. View the 6-digit code via{' '}
                      <code className="font-mono bg-amber-100/80 dark:bg-amber-900/50 px-1 rounded">
                        docker compose logs backend
                      </code>{' '}
                      or verify from Super Admin.
                    </p>
                  </div>
                </div>
              )}

              {errorMsg && (
                <div className="p-3 rounded bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-300">
                  {errorMsg}
                </div>
              )}

              <form onSubmit={handleVerify} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1 text-center">
                    6-Digit Verification Code
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    autoFocus
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/[^\d]/g, '').slice(0, 6))}
                    placeholder="123456"
                    className="w-full text-center tracking-[0.5em] font-mono text-xl font-bold rounded border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 py-2.5 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-accent-600"
                  />
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  className="w-full justify-center"
                  loading={loading}
                  icon={<CheckCircle2 className="w-4 h-4" />}
                >
                  Verify & Continue
                </Button>
              </form>

              <div className="flex items-center justify-between pt-3 border-t border-zinc-100 dark:border-zinc-800 text-xs">
                <button
                  type="button"
                  disabled={resending || cooldown > 0}
                  onClick={handleResend}
                  className="font-medium text-accent-600 dark:text-accent-400 hover:underline disabled:opacity-50 disabled:no-underline inline-flex items-center gap-1"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${resending ? 'animate-spin' : ''}`} />
                  <span>{cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => logout()}
                  className="text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 inline-flex items-center gap-1"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign out</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 2. FORGOT PASSWORD PAGE
// ============================================================================

export const ForgotPasswordPage: React.FC = () => {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [submittedMsg, setSubmittedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [emailConfigured, setEmailConfigured] = useState<boolean>(true);

  useEffect(() => {
    api
      .getPublicAuthConfig()
      .then((cfg) => setEmailConfigured(cfg.emailProviderConfigured))
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) {
      setErrorMsg('Please enter your work email address.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await api.forgotPassword({ email: email.trim() });
      setSubmittedMsg(res.message);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to send reset link.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md px-4">
        <div className="bg-white dark:bg-zinc-900 py-8 px-6 shadow-pop border border-zinc-200 dark:border-zinc-800 rounded-lg sm:px-10 space-y-5">
          <div className="text-center">
            <div className="w-12 h-12 rounded-xl bg-accent-600 flex items-center justify-center text-white shadow-lg mx-auto">
              <KeyRound className="w-6 h-6" />
            </div>
            <h2 className="mt-4 text-lg font-bold text-zinc-900 dark:text-zinc-100">
              Reset Your Password
            </h2>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Enter your organization email and we will send a 30-minute reset link
            </p>
          </div>

          {!emailConfigured && (
            <div className="p-3 rounded bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
              <Terminal className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <span>
                <strong>Local Console Mailer:</strong> Reset links are printed to{' '}
                <code className="font-mono">docker compose logs backend</code> until{' '}
                <code className="font-mono">RESEND_API_KEY</code> or{' '}
                <code className="font-mono">BREVO_API_KEY</code> is added to <code className="font-mono">.env</code>.
              </span>
            </div>
          )}

          {submittedMsg ? (
            <div className="space-y-4">
              <div className="p-3.5 rounded bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <span>{submittedMsg}</span>
              </div>
              <div className="text-center">
                <a
                  href="#/login"
                  className="text-xs font-medium text-accent-600 dark:text-accent-400 hover:underline"
                >
                  ← Return to Sign In
                </a>
              </div>
            </div>
          ) : (
            <>
              {errorMsg && (
                <div className="p-3 rounded bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-300">
                  {errorMsg}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <Input
                  label="Work Email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="owner@company.com"
                  prefixNode={<Mail className="w-4 h-4 text-zinc-400" />}
                />

                <Button
                  type="submit"
                  variant="primary"
                  className="w-full justify-center"
                  loading={loading}
                  icon={<ArrowRight className="w-4 h-4" />}
                >
                  Send Reset Link
                </Button>
              </form>

              <div className="pt-4 border-t border-zinc-100 dark:border-zinc-800 text-center">
                <a
                  href="#/login"
                  className="text-xs font-medium text-accent-600 dark:text-accent-400 hover:underline"
                >
                  ← Back to Sign In
                </a>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 3. RESET PASSWORD PAGE (#/reset-password?token=...)
// ============================================================================

export const ResetPasswordPage: React.FC = () => {
  const route = useRoute();
  const { success } = useToast();
  const token = route.query['token'] ?? '';

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(
    token ? null : 'Missing password reset token. Please use the full link from your email.',
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) {
      setErrorMsg('Missing password reset token.');
      return;
    }
    if (newPassword.length < 8) {
      setErrorMsg('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      await api.resetPassword({ token, newPassword });
      setDone(true);
      success('Password updated! You can now sign in with your new password.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to reset password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md px-4">
        <div className="bg-white dark:bg-zinc-900 py-8 px-6 shadow-pop border border-zinc-200 dark:border-zinc-800 rounded-lg sm:px-10 space-y-5">
          <div className="text-center">
            <div className="w-12 h-12 rounded-xl bg-accent-600 flex items-center justify-center text-white shadow-lg mx-auto">
              <Lock className="w-6 h-6" />
            </div>
            <h2 className="mt-4 text-lg font-bold text-zinc-900 dark:text-zinc-100">
              Choose a New Password
            </h2>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Setting a new password will sign out any older sessions on other devices
            </p>
          </div>

          {done ? (
            <div className="space-y-4 text-center">
              <div className="p-3.5 rounded bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200">
                Your password has been updated successfully.
              </div>
              <Button
                variant="primary"
                className="w-full justify-center"
                onClick={() => navigate('/login')}
              >
                Continue to Sign In
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {errorMsg && (
                <div className="p-3 rounded bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-300">
                  {errorMsg}
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    New Password <span className="text-red-500">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="text-[11px] text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
                <Input
                  type={showPassword ? 'text' : 'password'}
                  required
                  disabled={!token}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  prefixNode={<Lock className="w-4 h-4 text-zinc-400" />}
                />
                <PasswordStrengthBar password={newPassword} />
              </div>

              <Input
                label="Confirm New Password"
                type={showPassword ? 'text' : 'password'}
                required
                disabled={!token}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                prefixNode={<Lock className="w-4 h-4 text-zinc-400" />}
              />

              <Button
                type="submit"
                variant="primary"
                className="w-full justify-center"
                disabled={!token}
                loading={loading}
              >
                Save New Password
              </Button>

              <div className="text-center pt-2">
                <a
                  href="#/forgot-password"
                  className="text-xs text-accent-600 dark:text-accent-400 hover:underline"
                >
                  Request a fresh reset link
                </a>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 4. COMPLETE GOOGLE SIGNUP PAGE (#/complete-signup)
// ============================================================================

export const CompleteGoogleSignupPage: React.FC = () => {
  const { completeGoogleSignup } = useAuth();
  const { success } = useToast();

  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [checking, setChecking] = useState(true);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    api
      .getGooglePendingOnboarding()
      .then((info) => {
        setEmail(info.email);
        setFullName(info.fullName);
      })
      .catch(() => {
        navigate('/login?error=' + encodeURIComponent('Google sign-up session expired. Please sign in with Google again.'));
      })
      .finally(() => setChecking(false));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!businessName.trim()) {
      setErrorMsg('Please enter your business or organization name.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      await completeGoogleSignup(businessName.trim(), fullName.trim() || undefined);
      success(`Welcome to Staff Portal! Created workspace "${businessName.trim()}".`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to finish creating workspace.');
    } finally {
      setLoading(false);
    }
  };

  if (checking) {
    return (
      <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 flex items-center justify-center">
        <p className="text-xs text-zinc-500">Preparing your Google workspace profile…</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md px-4">
        <div className="bg-white dark:bg-zinc-900 py-8 px-6 shadow-pop border border-zinc-200 dark:border-zinc-800 rounded-lg sm:px-10 space-y-5">
          <div className="text-center">
            <div className="w-12 h-12 rounded-xl bg-accent-600 flex items-center justify-center text-white shadow-lg mx-auto">
              <Building2 className="w-6 h-6" />
            </div>
            <h2 className="mt-4 text-lg font-bold text-zinc-900 dark:text-zinc-100">
              Name Your Organization
            </h2>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Signed in via Google as <span className="font-mono font-medium">{email}</span>
            </p>
          </div>

          {errorMsg && (
            <div className="p-3 rounded bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              label="Business / Organization Name"
              required
              autoFocus
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              placeholder="Himalayan Traders Pvt. Ltd."
              prefixNode={<Building2 className="w-4 h-4 text-zinc-400" />}
            />

            <Input
              label="Your Full Name"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              prefixNode={<User className="w-4 h-4 text-zinc-400" />}
            />

            <Button
              type="submit"
              variant="primary"
              className="w-full justify-center"
              loading={loading}
              icon={<ArrowRight className="w-4 h-4" />}
            >
              Launch Organization Workspace
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 5. FORCE PASSWORD CHANGE SCREEN (after Super Admin temporary password reset)
// ============================================================================

export const ForcePasswordChangePage: React.FC = () => {
  const { user, logout, refreshAuth } = useAuth();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [updated, setUpdated] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      setErrorMsg('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('New passwords do not match.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      await api.changePassword({ currentPassword, newPassword });
      setUpdated(true);
      await new Promise((resolve) => setTimeout(resolve, 900));
      await refreshAuth({ silent: true });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update password.');
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md px-4 animate-page-enter">
        <div className="bg-white dark:bg-zinc-900 py-8 px-6 shadow-pop border border-zinc-200 dark:border-zinc-800 rounded-lg sm:px-10 space-y-5">
          {updated ? (
            <div className="py-6 text-center space-y-4 animate-fade-in">
              <div className="w-14 h-14 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto animate-check-pop">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">
                  Password Updated
                </h2>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  Unlocking your workspace…
                </p>
              </div>
              <div className="w-40 h-1 bg-zinc-100 dark:bg-zinc-800 rounded-full mx-auto overflow-hidden">
                <div className="h-full bg-emerald-500 rounded-full animate-progress-fill" />
              </div>
            </div>
          ) : (
            <>
              <div className="text-center">
                <div className="w-12 h-12 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
                  <KeyRound className="w-6 h-6" />
                </div>
                <h2 className="mt-3 text-lg font-bold text-zinc-900 dark:text-zinc-100">
                  Update Temporary Password
                </h2>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  Hi {user?.fullName}, your administrator assigned a temporary password. Please choose a private password to continue.
                </p>
              </div>

              {errorMsg && (
                <div className="p-3 rounded bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-300">
                  {errorMsg}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <Input
                  label="Current Temporary Password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Enter temporary password"
                  prefixNode={<Lock className="w-4 h-4 text-zinc-400" />}
                />

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      New Private Password <span className="text-red-500">*</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="text-[11px] text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                    >
                      {showPassword ? 'Hide' : 'Show'}
                    </button>
                  </div>
                  <Input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    prefixNode={<Lock className="w-4 h-4 text-zinc-400" />}
                  />
                  <PasswordStrengthBar password={newPassword} />
                </div>

                <Input
                  label="Confirm New Password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  prefixNode={<Lock className="w-4 h-4 text-zinc-400" />}
                />

                <Button type="submit" variant="primary" className="w-full justify-center" loading={loading}>
                  Save Password & Enter Portal
                </Button>
              </form>

              <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 text-center">
                <button
                  type="button"
                  onClick={() => logout()}
                  className="text-xs text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                >
                  Sign out instead
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 6. PENDING APPROVAL SCREEN (when Signup Gate = 'approval')
// ============================================================================

export const PendingApprovalPage: React.FC = () => {
  const { user, organization, refreshAuth, logout } = useAuth();
  const { info } = useToast();
  const [checking, setChecking] = useState(false);

  const handleCheck = async () => {
    setChecking(true);
    try {
      await refreshAuth({ silent: true });
      info('Checked approval status.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md px-4 animate-page-enter">
        <div className="bg-white dark:bg-zinc-900 py-8 px-6 shadow-pop border border-zinc-200 dark:border-zinc-800 rounded-lg sm:px-10 text-center space-y-5">
          <div className="w-12 h-12 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
            <Clock className="w-6 h-6" />
          </div>

          <div>
            <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">
              Awaiting Administrator Approval
            </h2>
            <p className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
              Your organization <strong>{organization?.name}</strong> ({user?.email}) has been registered and is currently queued for review by the platform administrator.
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <Button
              variant="primary"
              className="w-full justify-center"
              loading={checking}
              icon={<RefreshCw className="w-4 h-4" />}
              onClick={handleCheck}
            >
              Check Approval Status
            </Button>

            <Button
              variant="outline"
              className="w-full justify-center"
              icon={<LogOut className="w-4 h-4" />}
              onClick={() => logout()}
            >
              Sign Out
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
