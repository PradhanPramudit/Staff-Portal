import React, { useState } from 'react';
import { Info, AlertTriangle, AlertOctagon, X } from 'lucide-react';
import { getGoogleAuthUrl } from '../../lib/api';
import type { PlatformAnnouncement } from '../../types';

// ============================================================================
// PASSWORD STRENGTH METER
// ============================================================================

export function evaluatePasswordStrength(password: string): {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  colorClass: string;
} {
  if (!password) {
    return { score: 0, label: '', colorClass: 'bg-zinc-200 dark:bg-zinc-800' };
  }
  let pts = 0;
  if (password.length >= 8) pts++;
  if (password.length >= 12) pts++;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) pts++;
  if (/\d/.test(password) || /[^A-Za-z0-9]/.test(password)) pts++;

  const score = Math.min(4, Math.max(1, pts)) as 1 | 2 | 3 | 4;
  if (password.length < 8) {
    return { score: 1, label: 'Too short (min 8 chars)', colorClass: 'bg-red-500' };
  }
  if (score <= 2) {
    return { score: 2, label: 'Fair', colorClass: 'bg-amber-500' };
  }
  if (score === 3) {
    return { score: 3, label: 'Good', colorClass: 'bg-sky-500' };
  }
  return { score: 4, label: 'Strong', colorClass: 'bg-emerald-500' };
}

export const PasswordStrengthBar: React.FC<{ password: string }> = ({ password }) => {
  if (!password) return null;
  const { score, label, colorClass } = evaluatePasswordStrength(password);

  return (
    <div className="mt-1.5 space-y-1">
      <div className="grid grid-cols-4 gap-1 h-1">
        {[1, 2, 3, 4].map((segment) => (
          <div
            key={segment}
            className={`rounded-full transition-colors ${
              segment <= score ? colorClass : 'bg-zinc-200 dark:bg-zinc-800'
            }`}
          />
        ))}
      </div>
      <p className="text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center justify-between">
        <span>Strength: {label}</span>
        <span>Use upper/lowercase, numbers & symbols</span>
      </p>
    </div>
  );
};

// ============================================================================
// GOOGLE SIGN-IN BUTTON
// ============================================================================

export const GoogleSignInButton: React.FC<{
  enabled: boolean;
  label?: string;
  onUnavailable?: () => void;
}> = ({ enabled, label = 'Continue with Google', onUnavailable }) => {
  const handleClick = () => {
    if (!enabled) {
      onUnavailable?.();
      return;
    }
    window.location.href = getGoogleAuthUrl();
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      className="w-full inline-flex items-center justify-center gap-2.5 h-9 px-3.5 rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-600"
    >
      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
        <path
          fill="#4285F4"
          d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.54-5.17 3.54-8.97z"
        />
        <path
          fill="#34A853"
          d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
        />
        <path
          fill="#FBBC05"
          d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
        />
        <path
          fill="#EA4335"
          d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
        />
      </svg>
      <span>{label}</span>
    </button>
  );
};

// ============================================================================
// GLOBAL PLATFORM ANNOUNCEMENT / MAINTENANCE BANNER
// ============================================================================

export const AnnouncementBanner: React.FC<{
  announcement: PlatformAnnouncement | null | undefined;
}> = ({ announcement }) => {
  const dismissKey = announcement
    ? `sp_banner_dismissed:${announcement.level}:${announcement.updatedAt}:${announcement.message}`
    : '';

  const [dismissedKey, setDismissedKey] = useState<string>(() => {
    try {
      return sessionStorage.getItem('sp_banner_dismissed_key') ?? '';
    } catch {
      return '';
    }
  });

  React.useEffect(() => {
    try {
      setDismissedKey(sessionStorage.getItem('sp_banner_dismissed_key') ?? '');
    } catch {
      setDismissedKey('');
    }
  }, [dismissKey]);

  if (!announcement || !announcement.enabled || !announcement.message.trim()) {
    return null;
  }

  // Critical maintenance banners remain visible; info/warning can be dismissed per session
  if (announcement.level !== 'critical' && dismissedKey === dismissKey) {
    return null;
  }

  const styles = {
    info: {
      bar: 'bg-sky-50 dark:bg-sky-950/60 border-b border-sky-200 dark:border-sky-800 text-sky-900 dark:text-sky-200',
      icon: <Info className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />,
    },
    warning: {
      bar: 'bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-800 text-amber-950 dark:text-amber-200',
      icon: <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />,
    },
    critical: {
      bar: 'bg-red-50 dark:bg-red-950/70 border-b border-red-200 dark:border-red-800 text-red-900 dark:text-red-200',
      icon: <AlertOctagon className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />,
    },
  }[announcement.level];

  return (
    <div className={`px-4 py-2.5 text-xs flex items-center justify-between gap-3 ${styles.bar}`}>
      <div className="flex items-center gap-2.5 min-w-0">
        {styles.icon}
        <p className="font-medium break-words">{announcement.message}</p>
      </div>
      {announcement.level !== 'critical' && (
        <button
          type="button"
          onClick={() => {
            setDismissedKey(dismissKey);
            try {
              sessionStorage.setItem('sp_banner_dismissed_key', dismissKey);
            } catch {
              // Ignore
            }
          }}
          className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
          aria-label="Dismiss announcement"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
};
