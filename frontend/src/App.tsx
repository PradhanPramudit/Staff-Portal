import React, { useEffect } from 'react';
import { useAuth } from './hooks/useAuth';
import { useRoute, navigate } from './lib/router';
import { ToastProvider } from './hooks/useToast';
import { AppShell } from './components/layout/AppShell';
import { LoginPage } from './pages/Login';
import { SignupPage } from './pages/Signup';
import { SuperAdminPage } from './pages/SuperAdmin';
import { DashboardPage } from './pages/Dashboard';
import { EmployeesPage } from './pages/Employees';
import { EmployeeDetailPage } from './pages/EmployeeDetail';
import { AttendancePage } from './pages/Attendance';
import { AdvancesPage } from './pages/Advances';
import { PayrollPage } from './pages/Payroll';
import { PayslipPage } from './pages/PayslipPage';
import { SettingsPage } from './pages/Settings';

export const App: React.FC = () => {
  const { user, loading } = useAuth();
  const route = useRoute();

  // Role-based redirects (must run unconditionally before any early return to follow Rules of Hooks).
  useEffect(() => {
    if (loading) return;

    if (!user) {
      // Unauthenticated: only /login and /signup are valid. Everything else -> /login.
      if (route.name !== 'login' && route.name !== 'signup') {
        navigate('/login');
      }
      return;
    }

    if (user.role === 'super_admin') {
      if (
        route.name === 'login' ||
        route.name === 'signup' ||
        route.name === 'dashboard' ||
        route.name === 'not_found' ||
        route.path === '/'
      ) {
        navigate('/super-admin');
      }
      return;
    }

    // org_admin: redirect auth/super-admin routes back to the staff portal.
    if (route.name === 'login' || route.name === 'signup' || route.name === 'super_admin') {
      navigate('/');
    }
  }, [loading, user, route]);

  // Minimal shell while the session is being restored from the cookie.
  if (loading) {
    return (
      <ToastProvider>
        <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 flex items-center justify-center">
          <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
            Signing you in…
          </p>
        </div>
      </ToastProvider>
    );
  }

  // Unauthenticated: render login/signup only, no app sidebar.
  if (!user) {
    if (route.name === 'signup') {
      return <ToastProvider><SignupPage /></ToastProvider>;
    }
    return <ToastProvider><LoginPage /></ToastProvider>;
  }

  // Super Admin Console: its own layout, no org-only Attendance/Payroll sidebar.
  if (user.role === 'super_admin') {
    if (route.name === 'super_admin') {
      return <ToastProvider><SuperAdminPage /></ToastProvider>;
    }
    // Fallback for any unhandled route while super_admin.
    return <ToastProvider><SuperAdminPage /></ToastProvider>;
  }

  // org_admin: existing Staff-Portal app with sidebar.
  const renderOrgContent = (openMobileNav: () => void) => {
    switch (route.name) {
      case 'dashboard':
        return <DashboardPage onOpenMobileNav={openMobileNav} />;
      case 'employees':
        return <EmployeesPage onOpenMobileNav={openMobileNav} />;
      case 'employee_detail':
        return <EmployeeDetailPage id={route.params.id} onOpenMobileNav={openMobileNav} />;
      case 'attendance':
        return <AttendancePage onOpenMobileNav={openMobileNav} />;
      case 'advances':
        return <AdvancesPage onOpenMobileNav={openMobileNav} />;
      case 'payroll':
        return <PayrollPage onOpenMobileNav={openMobileNav} />;
      case 'payslip':
        return (
          <PayslipPage
            month={route.params.month}
            employeeId={route.params.employeeId}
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
    <ToastProvider>
      <AppShell>{({ openMobileNav }) => renderOrgContent(openMobileNav)}</AppShell>
    </ToastProvider>
  );
};
