import React, { useState, useEffect } from 'react';
import { Building2, Lock, Mail, ArrowRight } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useRoute } from '../lib/router';
import { getPublicAuthConfig } from '../lib/api';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { GoogleSignInButton } from '../components/auth/AuthWidgets';
import type { PublicAuthConfig } from '../types';

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const route = useRoute();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(route.query['error'] ?? null);
  const [publicConfig, setPublicConfig] = useState<PublicAuthConfig | null>(null);

  useEffect(() => {
    if (route.query['error']) {
      setErrorMsg(route.query['error']);
    }
  }, [route.query]);

  useEffect(() => {
    getPublicAuthConfig()
      .then(setPublicConfig)
      .catch(() => {
        // Non-blocking if backend is starting up
      });
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      setErrorMsg('Please enter your email and password.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      await login(email, password);
    } catch (err) {
      if (err instanceof Error) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('Invalid credentials or network error.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 flex flex-col">
      <div className="flex-1 flex flex-col justify-center py-12 sm:px-6 lg:px-8 animate-page-enter">
        <div className="sm:mx-auto sm:w-full sm:max-w-md">
          <div className="flex justify-center">
            <div className="w-12 h-12 rounded-xl bg-accent-600 flex items-center justify-center text-white shadow-lg">
              <Building2 className="w-7 h-7" />
            </div>
          </div>
          <h2 className="mt-4 text-center text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
            Staff Portal & Super Admin
          </h2>
          <p className="mt-1 text-center text-xs text-zinc-500 dark:text-zinc-400">
            Sign in to your organization workspace or operator console
          </p>
        </div>

        <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md px-4">
          <div className="bg-white dark:bg-zinc-900 py-8 px-4 shadow-pop border border-zinc-200 dark:border-zinc-800 rounded-lg sm:px-10">
            {errorMsg && (
              <div className="mb-4 p-3 rounded bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-300">
                {errorMsg}
              </div>
            )}

            <GoogleSignInButton
              enabled={Boolean(publicConfig?.googleOAuthEnabled)}
              label="Continue with Google"
              onUnavailable={() =>
                setErrorMsg(
                  'Google Sign-In is ready in code — add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to .env to enable it.',
                )
              }
            />

            <div className="relative my-5">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-zinc-200 dark:border-zinc-800" />
              </div>
              <div className="relative flex justify-center text-[11px]">
                <span className="px-2 bg-white dark:bg-zinc-900 text-zinc-400">
                  or sign in with email
                </span>
              </div>
            </div>

            <form className="space-y-4" onSubmit={handleSubmit}>
              <div>
                <Input
                  label="Work Email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="owner@company.com"
                  prefixNode={<Mail className="w-4 h-4 text-zinc-400" />}
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Password <span className="text-red-500">*</span>
                  </label>
                  <a
                    href="#/forgot-password"
                    className="text-[11px] font-medium text-accent-600 dark:text-accent-400 hover:underline"
                  >
                    Forgot password?
                  </a>
                </div>
                <div className="relative flex items-center">
                  <Input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    prefixNode={<Lock className="w-4 h-4 text-zinc-400" />}
                    className="pr-16"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 text-[11px] font-medium text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300 focus:outline-none"
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>

              <Button
                type="submit"
                variant="primary"
                className="w-full justify-center mt-2"
                loading={loading}
                icon={<ArrowRight className="w-4 h-4" />}
              >
                Sign In
              </Button>
            </form>

            <div className="mt-6 pt-6 border-t border-zinc-100 dark:border-zinc-800 text-center">
              {publicConfig?.signupMode === 'closed' ? (
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  New business registrations are currently <span className="font-semibold">invite-only</span>.
                </p>
              ) : (
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  New business?{' '}
                  <a
                    href="#/signup"
                    className="font-medium text-accent-600 dark:text-accent-400 hover:underline"
                  >
                    Register your organization
                  </a>
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
