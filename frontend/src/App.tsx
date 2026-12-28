import React, { useEffect, useState, useRef } from 'react';
import { Building2, ShieldCheck } from 'lucide-react';
import { useAuth } from './hooks/useAuth';
import { useRoute, navigate } from './lib/router';
import { ToastProvider } from './hooks/useToast';
import { ToastContainer } from './components/ui/ToastContainer';
import { AppShell } from './components/layout/AppShell';
import { LoginPage } from './pages/Login';
import { SignupPage } from './pages/Signup';
import {
  VerifyEmailPage,
  ForgotPasswordPage,
  ResetPasswordPage,
  CompleteGoogleSignupPage,
  ForcePasswordChangePage,
  PendingApprovalPage,
} from './pages/AuthFlows';
import { SuperAdminPage } from './pages/SuperAdmin';
import { DashboardPage } from './pages/Dashboard';
import { EmployeesPage } from './pages/Employees';
import { EmployeeDetailPage } from './pages/EmployeeDetail';
import { AttendancePage } from './pages/Attendance';
import { AdvancesPage } from './pages/Advances';
import { PayrollPage } from './pages/Payroll';
import { PayslipPage } from './pages/PayslipPage';
import { SettingsPage } from './pages/Settings';

const PUBLIC_UNAUTH_ROUTES = new Set([
  'login',
  'signup',
  'forgot_password',
  'reset_password',
  'complete_signup',
]);

const ShellWithToasts: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <ToastProvider>
    {children}
    <ToastContainer />
  </ToastProvider>
);

const WorkspaceHandoffOverlay: React.FC<{
  title: string;
  subtitle: string;
  isSuperAdmin: boolean;
  exiting: boolean;
}> = ({ title, subtitle, isSuperAdmin, exiting }) => (
  <div
    className={`fixed inset-0 z-50 bg-zinc-50/95 dark:bg-zinc-950/95 backdrop-blur-sm flex items-center justify-center pointer-events-none ${
      exiting ? 'animate-handoff-exit' : 'animate-fade-in'
    }`}
  >
    <div className="text-center space-y-3 px-6 animate-dialog-enter">
      <div className="w-12 h-12 rounded-xl bg-accent-600 text-white flex items-center justify-center mx-auto shadow-md">
        {isSuperAdmin ? (
          <ShieldCheck className="w-6 h-6" />
        ) : (
          <Building2 className="w-6 h-6" />
        )}
      </div>
      <div>
        <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{title}</p>
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">{subtitle}</p>
      </div>
      <div className="w-36 h-1 bg-zinc-200 dark:bg-zinc-800 rounded-full mx-auto overflow-hidden">
        <div className="h-full bg-accent-600 rounded-full animate-progress-fill" />
      </div>
    </div>
  </div>
);

export const App: React.FC = () => {
  const { user, organization, requireEmailVerification, loading } = useAuth();
  const route = useRoute();

  // Choreographed handoff when crossing from unauthenticated/gate screens into an active workspace
  const isWorkspaceReady = Boolean(
    user &&
      (user.role === 'super_admin' ||
        ((user.emailVerified || !requireEmailVerification) &&
          !user.mustChangePassword &&
          organization?.status === 'active')),
  );
  const prevReadyRef = useRef<boolean>(false);
  const initialCheckDoneRef = useRef<boolean>(false);
  const [handoffPhase, setHandoffPhase] = useState<'idle' | 'visible' | 'exiting'>('idle');

  useEffect(() => {
    if (loading) return;

    // Only play the handoff when transitioning INTO workspace AFTER initial boot
    if (initialCheckDoneRef.current && isWorkspaceReady && !prevReadyRef.current) {
      setHandoffPhase('visible');
      const exitTimer = setTimeout(() => setHandoffPhase('exiting'), 480);
      const doneTimer = setTimeout(() => setHandoffPhase('idle'), 740);
      prevReadyRef.current = isWorkspaceReady;
      return () => {
        clearTimeout(exitTimer);
        clearTimeout(doneTimer);
      };
    }

    initialCheckDoneRef.current = true;
    prevReadyRef.current = isWorkspaceReady;
  }, [loading, isWorkspaceReady]);

  // Role & security gate redirects (runs unconditionally before early returns per Rules of Hooks).
  useEffect(() => {
    if (loading) return;

    if (!user) {
      if (!PUBLIC_UNAUTH_ROUTES.has(route.name)) {
        navigate('/login');
      }
      return;
    }

    if (user.role === 'super_admin') {
      if (route.name !== 'super_admin') {
        navigate('/super-admin');
      }
      return;
    }

    // org_admin: if email is already verified and user is on /verify-email, send to dashboard
    if (route.name === 'verify_email' && user.emailVerified) {
      navigate('/');
      return;
    }

    // org_admin: redirect public auth/super-admin routes back to the staff portal
    if (
      route.name === 'login' ||
      route.name === 'signup' ||
      route.name === 'forgot_password' ||
      route.name === 'complete_signup' ||
      route.name === 'super_admin'
    ) {
      navigate('/');
    }
  }, [loading, user, route]);

  if (loading) {
    return (
      <ShellWithToasts>
        <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 flex items-center justify-center">
          <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
            Signing you in…
          </p>
        </div>
      </ShellWithToasts>
    );
  }

  // Unauthenticated public screens
  if (!user) {
    switch (route.name) {
      case 'signup':
        return <ShellWithToasts><SignupPage /></ShellWithToasts>;
      case 'forgot_password':
        return <ShellWithToasts><ForgotPasswordPage /></ShellWithToasts>;
      case 'reset_password':
        return <ShellWithToasts><ResetPasswordPage /></ShellWithToasts>;
      case 'complete_signup':
        return <ShellWithToasts><CompleteGoogleSignupPage /></ShellWithToasts>;
      default:
        return <ShellWithToasts><LoginPage /></ShellWithToasts>;
    }
  }

  // Super Admin Console
  if (user.role === 'super_admin') {
    return (
      <ShellWithToasts>
        <div className="animate-page-enter">
          <SuperAdminPage />
        </div>
        {handoffPhase !== 'idle' && (
          <WorkspaceHandoffOverlay
            title="Super Admin Console"
            subtitle="Loading platform directory & controls…"
            isSuperAdmin
            exiting={handoffPhase === 'exiting'}
          />
        )}
      </ShellWithToasts>
    );
  }

  // Security Gate 1: Email OTP Verification (mandatory when platform requires it, or voluntary via #/verify-email)
  if ((!user.emailVerified && requireEmailVerification) || (route.name === 'verify_email' && !user.emailVerified)) {
    return (
      <ShellWithToasts>
        <VerifyEmailPage />
      </ShellWithToasts>
    );
  }

  // Security Gate 2: Mandatory Password Change after Super Admin temporary reset
  if (user.mustChangePassword) {
    return (
      <ShellWithToasts>
        <ForcePasswordChangePage />
      </ShellWithToasts>
    );
  }

  // Security Gate 3: Pending Super Admin Approval (when signup gate is 'approval')
  if (organization?.status === 'pending') {
    return (
      <ShellWithToasts>
        <PendingApprovalPage />
      </ShellWithToasts>
    );
  }

  // Active Organization Workspace
  const renderOrgContent = (openMobileNav: () => void) => {
    switch (route.name) {
      case 'dashboard':
        return <DashboardPage onOpenMobileNav={openMobileNav} />;
      case 'employees':
        return <EmployeesPage onOpenMobileNav={openMobileNav} />;
      case 'employee_detail':
        return <EmployeeDetailPage id={route.params['id']!} onOpenMobileNav={openMobileNav} />;
      case 'attendance':
        return <AttendancePage onOpenMobileNav={openMobileNav} />;
      case 'advances':
        return <AdvancesPage onOpenMobileNav={openMobileNav} />;
      case 'payroll':
        return <PayrollPage onOpenMobileNav={openMobileNav} />;
      case 'payslip':
        return (
          <PayslipPage
            month={route.params['month']!}
            employeeId={route.params['employeeId']!}
            onOpenMobileNav={openMobileNav}
          />
        );
      case 'settings':
        return <SettingsPage onOpenMobileNav={openMobileNav} />;
      default:
        return <DashboardPage onOpenMobileNav={openMobileNav} />;
    }
  };

  return (
    <ShellWithToasts>
      <AppShell>
        {({ openMobileNav }) => (
          <div key={route.path} className="animate-page-enter">
            {renderOrgContent(openMobileNav)}
          </div>
        )}
      </AppShell>
      {handoffPhase !== 'idle' && (
        <WorkspaceHandoffOverlay
          title={organization?.name || 'Staff Portal'}
          subtitle="Opening your workspace…"
          isSuperAdmin={false}
          exiting={handoffPhase === 'exiting'}
        />
      )}
    </ShellWithToasts>
  );
};
