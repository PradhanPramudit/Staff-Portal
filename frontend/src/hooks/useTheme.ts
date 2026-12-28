import { useState, useEffect, useCallback } from 'react';
import { getSettings, updateSettings } from '../lib/storage';
import { useAuth } from './useAuth';
import type { Settings } from '../types';

const THEME_STORAGE_KEY = 'staffportal:theme';

function readStoredTheme(): Settings['theme'] {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  } catch {
    // Ignore storage access errors
  }
  return 'system';
}

export function useTheme() {
  const { user, organization, requireEmailVerification } = useAuth();
  const canAccessOrgSettings =
    user?.role === 'org_admin' &&
    organization?.status === 'active' &&
    !user.mustChangePassword &&
    (!requireEmailVerification || user.emailVerified);

  const [theme, setThemeState] = useState<Settings['theme']>(() => readStoredTheme());
  const [isDark, setIsDark] = useState<boolean>(() => {
    return document.documentElement.classList.contains('dark');
  });

  const applyTheme = useCallback((pref: Settings['theme']) => {
    const root = document.documentElement;
    const systemPrefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const shouldBeDark = pref === 'dark' || (pref === 'system' && systemPrefersDark);

    if (shouldBeDark) {
      root.classList.add('dark');
      setIsDark(true);
    } else {
      root.classList.remove('dark');
      setIsDark(false);
    }
  }, []);

  useEffect(() => {
    applyTheme(readStoredTheme());
    if (!canAccessOrgSettings) return;
    getSettings()
      .then((s) => {
        const nextTheme = s.theme || 'system';
        setThemeState(nextTheme);
        applyTheme(nextTheme);
        try {
          localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
        } catch {
          // Ignore
        }
      })
      .catch(() => {
        // Never break UI if settings fetch fails
      });
  }, [canAccessOrgSettings, applyTheme]);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = () => {
      if (theme === 'system') {
        applyTheme('system');
      }
    };
    media.addEventListener('change', listener);
    return () => media.removeEventListener('change', listener);
  }, [theme, applyTheme]);

  const setTheme = useCallback(
    async (newTheme: Settings['theme']) => {
      setThemeState(newTheme);
      applyTheme(newTheme);
      try {
        localStorage.setItem(THEME_STORAGE_KEY, newTheme);
      } catch {
        // Ignore
      }
      if (canAccessOrgSettings) {
        try {
          await updateSettings({ theme: newTheme });
        } catch {
          // Local theme already applied
        }
      }
    },
    [applyTheme, canAccessOrgSettings],
  );

  const toggleTheme = useCallback(async () => {
    const next = isDark ? 'light' : 'dark';
    await setTheme(next);
  }, [isDark, setTheme]);

  return { theme, isDark, setTheme, toggleTheme };
}
