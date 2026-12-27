import React, { useState } from 'react';
import { Building2, User, Mail, Lock, ArrowRight } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { useToast } from '../hooks/useToast';

export const SignupPage: React.FC = () => {
  const { signup } = useAuth();
  const { success } = useToast();

  const [businessName, setBusinessName] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!businessName || !fullName || !email || !password) {
      setErrorMsg('Please fill in all required fields.');
      return;
    }
    if (password.length < 8) {
      setErrorMsg('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      await signup(businessName, fullName, email, password);
      success(`Welcome to Staff Portal, ${fullName}! Organization created successfully.`);
    } catch (err) {
      if (err instanceof Error) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('Failed to create organization. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div className="flex justify-center">
          <div className="w-12 h-12 rounded-xl bg-accent-600 flex items-center justify-center text-white shadow-lg">
            <Building2 className="w-7 h-7" />
          </div>
        </div>
        <h2 className="mt-4 text-center text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
          Register Your Business
        </h2>
        <p className="mt-1 text-center text-xs text-zinc-500 dark:text-zinc-400">
          Get started with automated attendance, advances, and Nepal tax-compliant payroll
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md px-4">
        <div className="bg-white dark:bg-zinc-900 py-8 px-4 shadow-pop border border-zinc-200 dark:border-zinc-800 rounded-lg sm:px-10">
          {errorMsg && (
            <div className="mb-4 p-3 rounded bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          <form className="space-y-4" onSubmit={handleSubmit}>
            <Input
              label="Business Name"
              required
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              placeholder="Himalayan Traders Pvt. Ltd."
              prefixNode={<Building2 className="w-4 h-4 text-zinc-400" />}
            />

            <Input
              label="Owner Full Name"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Ram Prasad Sharma"
              prefixNode={<User className="w-4 h-4 text-zinc-400" />}
            />

            <Input
              label="Work Email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="ram@himalayan.com"
              prefixNode={<Mail className="w-4 h-4 text-zinc-400" />}
            />

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Password <span className="text-red-500">*</span>
                </label>
                <span className="text-[10px] text-zinc-400">Min. 8 characters</span>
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

            <Input
              label="Confirm Password"
              type={showPassword ? 'text' : 'password'}
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="••••••••"
              prefixNode={<Lock className="w-4 h-4 text-zinc-400" />}
            />

            <Button
              type="submit"
              variant="primary"
              className="w-full justify-center mt-2"
              loading={loading}
              icon={<ArrowRight className="w-4 h-4" />}
            >
              Create Business Account
            </Button>
          </form>

          <div className="mt-6 pt-6 border-t border-zinc-100 dark:border-zinc-800 text-center">
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Already have an account?{' '}
              <a
                href="#/login"
                className="font-medium text-accent-600 dark:text-accent-400 hover:underline"
              >
                Sign in instead
              </a>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
