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
  login as apiLogin,
  signup as apiSignup,
  logout as apiLogout,
  onUnauthorized,
} from '../lib/api';
import { clearLocalCache } from '../lib/storage';
import { navigate } from '../lib/router';
import type { AuthContextData, AuthUser, Organization } from '../types';

interface AuthContextType {
  user: AuthUser | null;
  organization: Organization | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (
    businessName: string,
    fullName: string,
    email: string,
    password: string,
  ) => Promise<void>;
  logout: () => Promise<void>;
  refreshAuth: () => Promise<void>;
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

/**
 * AuthProvider manages the auth session across the whole app.
 *
 * On mount it calls /auth/me to restore the session from the HttpOnly cookie.
 * Any 401/403 on a non-auth endpoint clears local state and redirects to /login.
 */
export const AuthProvider: React.FC<AuthProviderProps> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [loading, setLoading] = useState(true);

  // Tracks whether the initial /auth/me check has completed. Prevents
  // flashing the login screen before we know the session state.
  const checkedRef = useRef(false);

  const setAuth = useCallback(
    (data: AuthContextData | null) => {
      clearLocalCache();
      if (data) {
        setUser(data.user);
        setOrganization(data.organization ?? null);
      } else {
        setUser(null);
        setOrganization(null);
      }
      setLoading(false);
      checkedRef.current = true;
    },
    [],
  );

  const refreshAuth = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getMe();
      setAuth(data);
    } catch (err) {
      // 401 on /auth/me means no session: treat as unauthenticated, not an error.
      if (err instanceof Error && typeof err === 'object' && 'status' in err && (err as { status: number }).status === 401) {
        setAuth(null);
        return;
      }
      setAuth(null);
    }
  }, [setAuth]);

  // Restore session on mount.
  useEffect(() => {
    refreshAuth();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Listen for 401/403 on non-auth endpoints: clear state and redirect to /login.
  useEffect(() => {
    return onUnauthorized(() => {
      clearLocalCache();
      setUser(null);
      setOrganization(null);
      if (window.location.hash !== '#/login' && window.location.hash !== '#/signup') {
        window.location.hash = '#/login';
      }
    });
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await apiLogin({ email, password });
      clearLocalCache();
      setUser(res.user);
      setOrganization(res.organization ?? null);
      setLoading(false);
      navigate(res.user.role === 'super_admin' ? '/super-admin' : '/');
    },
    [],
  );

  const signup = useCallback(
    async (
      businessName: string,
      fullName: string,
      email: string,
      password: string,
    ) => {
      const res = await apiSignup({ businessName, fullName, email, password });
      clearLocalCache();
      setUser(res.user);
      setOrganization(res.organization ?? null);
      setLoading(false);
      navigate('/');
    },
    [],
  );

  const logout = useCallback(async () => {
    try {
      await apiLogout();
    } catch {
      // Ignore network errors on logout
    } finally {
      clearLocalCache();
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
        loading,
        login,
        signup,
        logout,
        refreshAuth,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
