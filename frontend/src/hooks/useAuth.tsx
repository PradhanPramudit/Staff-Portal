import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
} from 'react';
import {
  getMe,
  getPublicAuthConfig,
  login as apiLogin,
  signup as apiSignup,
  completeGoogleOnboarding,
  logout as apiLogout,
  onUnauthorized,
} from '../lib/api';
import { clearLocalCache } from '../lib/storage';
import { navigate } from '../lib/router';
import type {
  AuthContextData,
  AuthUser,
  Organization,
  PlatformAnnouncement,
} from '../types';

interface AuthContextType {
  user: AuthUser | null;
  organization: Organization | null;
  requireEmailVerification: boolean;
  announcement: PlatformAnnouncement | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (
    businessName: string,
    fullName: string,
    email: string,
    password: string,
  ) => Promise<void>;
  completeGoogleSignup: (businessName: string, fullName?: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshAuth: (opts?: { silent?: boolean }) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

export const useAuth = (): AuthContextType => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
};

interface AuthProviderProps {
  children: React.ReactNode;
}

const BANNER_DISMISSED_STORAGE_KEY = 'sp_banner_dismissed_key';

function clearDismissedBanner(): void {
  try {
    sessionStorage.removeItem(BANNER_DISMISSED_STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}

export const AuthProvider: React.FC<AuthProviderProps> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [requireEmailVerification, setRequireEmailVerification] = useState<boolean>(false);
  const [announcement, setAnnouncement] = useState<PlatformAnnouncement | null>(null);
  const [loading, setLoading] = useState(true);

  const checkedRef = useRef(false);

  const setAuth = useCallback((data: AuthContextData | null) => {
    clearLocalCache();
    if (data) {
      setUser(data.user);
      setOrganization(data.organization ?? null);
      setRequireEmailVerification(Boolean(data.requireEmailVerification));
      setAnnouncement(data.announcement ?? null);
    } else {
      setUser(null);
      setOrganization(null);
      setRequireEmailVerification(false);
      setAnnouncement(null);
    }
    setLoading(false);
    checkedRef.current = true;
  }, []);

  const refreshAuth = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!opts?.silent) {
        setLoading(true);
      }
      try {
        const data = await getMe();
        setAuth(data);
      } catch {
        setAuth(null);
      }
    },
    [setAuth],
  );

  useEffect(() => {
    refreshAuth();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the global announcement banner fresh when returning to the tab
  useEffect(() => {
    if (!user || user.role !== 'org_admin') return;
    const syncAnnouncement = () => {
      getPublicAuthConfig()
        .then((cfg) => setAnnouncement(cfg.announcement ?? null))
        .catch(() => {
          // Non-blocking
        });
    };
    window.addEventListener('focus', syncAnnouncement);
    return () => window.removeEventListener('focus', syncAnnouncement);
  }, [user]);

  useEffect(() => {
    return onUnauthorized(() => {
      clearLocalCache();
      setUser(null);
      setOrganization(null);
      const h = window.location.hash;
      const onPublicRoute =
        h.startsWith('#/login') ||
        h.startsWith('#/signup') ||
        h.startsWith('#/forgot-password') ||
        h.startsWith('#/reset-password') ||
        h.startsWith('#/complete-signup');
      if (!onPublicRoute) {
        window.location.hash = '#/login';
      }
    });
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await apiLogin({ email, password });
      clearDismissedBanner();
      setAuth(res);
      navigate(res.user.role === 'super_admin' ? '/super-admin' : '/');
    },
    [setAuth],
  );

  const signup = useCallback(
    async (
      businessName: string,
      fullName: string,
      email: string,
      password: string,
    ) => {
      const res = await apiSignup({ businessName, fullName, email, password });
      clearDismissedBanner();
      setAuth(res);
      navigate(
        res.requireEmailVerification && !res.user.emailVerified ? '/verify-email' : '/',
      );
    },
    [setAuth],
  );

  const completeGoogleSignup = useCallback(
    async (businessName: string, fullName?: string) => {
      const res = await completeGoogleOnboarding({ businessName, fullName });
      clearDismissedBanner();
      setAuth(res);
      navigate('/');
    },
    [setAuth],
  );

  const logout = useCallback(async () => {
    try {
      await apiLogout();
    } catch {
      // Ignore network errors on logout
    } finally {
      clearLocalCache();
      clearDismissedBanner();
      setUser(null);
      setOrganization(null);
      window.location.hash = '#/login';
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        organization,
        requireEmailVerification,
        announcement,
        loading,
        login,
        signup,
        completeGoogleSignup,
        logout,
        refreshAuth,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
