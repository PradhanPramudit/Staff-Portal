// Type-safe API client for backend REST endpoints.
// No `any` types. All requests and responses strongly typed.
// Cache disabled for multi-tab/cross-origin sync.

import type {
  AnnouncementLevel,
  AuthContextData,
  Employee,
  AttendanceRecord,
  Advance,
  PayrollAdjustment,
  PayrollMonth,
  PlatformSettings,
  PublicAuthConfig,
  Settings,
  ActivityEntry,
  Organization,
  OrganizationPlan,
  OrganizationStatus,
  SignupMode,
  SuperAdminAuditLog,
  SuperAdminOrganizationDetail,
  SuperAdminOrganizationSummary,
} from '../types';

const BASE_URL = import.meta.env['VITE_API_URL'] ?? 'http://localhost:5000/api';

// Auth paths that never trigger the onUnauthorized redirect (to avoid redirect loops).
const AUTH_PATHS = new Set([
  '/auth/public-config',
  '/auth/login',
  '/auth/signup',
  '/auth/me',
  '/auth/logout',
  '/auth/forgot-password',
  '/auth/reset-password',
  '/auth/google/pending',
  '/auth/google/complete',
]);

type UnauthorizedListener = () => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();

export function onUnauthorized(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => unauthorizedListeners.delete(listener);
}

function notifyUnauthorized(): void {
  for (const listener of unauthorizedListeners) {
    try {
      listener();
    } catch {
      // Swallow listener errors so one failing listener does not silence the rest.
    }
  }
}

class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request<T>(path: string, options: RequestInit = {}, timeoutMs: number = 10000): Promise<T> {
  const url = `${BASE_URL}${path}`;
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('Cache-Control', 'no-store');
  headers.set('Pragma', 'no-cache');

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      ...options,
      headers,
      credentials: 'include',
      signal: controller.signal,
    });

    if (!response.ok) {
      const text = await response.text();
      let message = text;
      try {
        const json = JSON.parse(text) as { error?: string };
        if (json.error) message = json.error;
      } catch {
        // Keep text as message
      }

      const isSessionRevoked =
        response.status === 401 ||
        (response.status === 403 && message.toLowerCase().includes('suspended'));
      if (isSessionRevoked && !AUTH_PATHS.has(path)) {
        notifyUnauthorized();
      }

      throw new ApiError(response.status, message || `HTTP ${response.status}`);
    }

    if (response.status === 204) return undefined as T;
    return response.json() as Promise<T>;
  } finally {
    clearTimeout(timeoutId);
  }
}

function GET<T>(path: string): Promise<T> {
  return request<T>(path, { method: 'GET' });
}

function POST<T>(path: string, body: unknown, timeoutMs?: number): Promise<T> {
  return request<T>(path, { method: 'POST', body: JSON.stringify(body) }, timeoutMs);
}

function PUT<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, { method: 'PUT', body: JSON.stringify(body) });
}

function PATCH<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, { method: 'PATCH', body: JSON.stringify(body) });
}

function DELETE<T>(path: string): Promise<T> {
  return request<T>(path, { method: 'DELETE' });
}

// Health
export interface HealthResponse {
  status: string;
  uptime: number;
  db: string;
}
export function getHealth(): Promise<HealthResponse> {
  return GET<HealthResponse>('/health');
}

// Auth (Stage 1-3)
export function getPublicAuthConfig(): Promise<PublicAuthConfig> {
  return GET<PublicAuthConfig>('/auth/public-config');
}
export function getMe(): Promise<AuthContextData> {
  return GET<AuthContextData>('/auth/me');
}
export function login(data: { email: string; password: string }): Promise<AuthContextData> {
  return POST<AuthContextData>('/auth/login', data);
}
export function signup(data: {
  businessName: string;
  fullName: string;
  email: string;
  password: string;
}): Promise<AuthContextData> {
  return POST<AuthContextData>('/auth/signup', data);
}
export function logout(): Promise<void> {
  return POST<void>('/auth/logout', {});
}
export function changePassword(data: {
  currentPassword?: string;
  newPassword: string;
}): Promise<{ success: boolean }> {
  return POST<{ success: boolean }>('/auth/change-password', data);
}
export function verifyEmail(data: { code: string }): Promise<{ success: boolean }> {
  return POST<{ success: boolean }>('/auth/verify-email', data);
}
export function resendVerificationEmail(): Promise<{ success: boolean; alreadyVerified?: boolean }> {
  return POST<{ success: boolean; alreadyVerified?: boolean }>('/auth/resend-verification', {});
}
export function forgotPassword(data: { email: string }): Promise<{ success: boolean; message: string }> {
  return POST<{ success: boolean; message: string }>('/auth/forgot-password', data);
}
export function resetPassword(data: {
  token: string;
  newPassword: string;
}): Promise<{ success: boolean }> {
  return POST<{ success: boolean }>('/auth/reset-password', data);
}
export function getGoogleAuthUrl(): string {
  return `${BASE_URL}/auth/google`;
}
export function getGooglePendingOnboarding(): Promise<{ email: string; fullName: string }> {
  return GET<{ email: string; fullName: string }>('/auth/google/pending');
}
export function completeGoogleOnboarding(data: {
  businessName: string;
  fullName?: string;
}): Promise<AuthContextData> {
  return POST<AuthContextData>('/auth/google/complete', data);
}

// Super Admin
export function listSuperAdminOrganizations(): Promise<SuperAdminOrganizationSummary[]> {
  return GET<SuperAdminOrganizationSummary[]>('/super-admin/organizations');
}
export function getSuperAdminOrganizationDetail(id: string): Promise<SuperAdminOrganizationDetail> {
  return GET<SuperAdminOrganizationDetail>(`/super-admin/organizations/${id}`);
}
export function createSuperAdminOrganization(data: {
  businessName: string;
  ownerName: string;
  ownerEmail: string;
  ownerPassword: string;
  plan: OrganizationPlan;
  maxEmployees: number | null;
  mustChangePassword?: boolean;
}): Promise<SuperAdminOrganizationSummary> {
  return POST<SuperAdminOrganizationSummary>('/super-admin/organizations', data);
}
export function updateSuperAdminOrganization(
  id: string,
  data: {
    name?: string;
    plan?: OrganizationPlan;
    maxEmployees?: number | null;
    status?: OrganizationStatus;
  },
): Promise<Organization> {
  return PATCH<Organization>(`/super-admin/organizations/${id}`, data);
}
export function resetSuperAdminOrgPassword(
  id: string,
  data: { newPassword?: string; generateRandom?: boolean; mustChangePassword?: boolean },
): Promise<{ success: boolean; generatedPassword?: string }> {
  return POST<{ success: boolean; generatedPassword?: string }>(
    `/super-admin/organizations/${id}/reset-password`,
    data,
  );
}
export function verifySuperAdminOrgEmail(id: string): Promise<{ success: boolean }> {
  return POST<{ success: boolean }>(`/super-admin/organizations/${id}/verify-email`, {});
}
export function revokeSuperAdminOrgSessions(
  id: string,
): Promise<{ success: boolean; revokedCount: number }> {
  return POST<{ success: boolean; revokedCount: number }>(
    `/super-admin/organizations/${id}/revoke-sessions`,
    {},
  );
}
export function deleteSuperAdminOrganization(id: string): Promise<void> {
  return DELETE<void>(`/super-admin/organizations/${id}`);
}
export function getSuperAdminPlatformSettings(): Promise<PlatformSettings> {
  return GET<PlatformSettings>('/super-admin/platform-settings');
}
export function updateSuperAdminPlatformSettings(data: {
  signupMode?: SignupMode;
  requireEmailVerification?: boolean;
  announcementEnabled?: boolean;
  announcementMessage?: string;
  announcementLevel?: AnnouncementLevel;
}): Promise<PlatformSettings> {
  return PUT<PlatformSettings>('/super-admin/platform-settings', data);
}
export function listSuperAdminAuditLogs(params?: {
  limit?: number;
  orgId?: string;
}): Promise<SuperAdminAuditLog[]> {
  const qs = new URLSearchParams();
  if (params?.limit) qs.set('limit', String(params.limit));
  if (params?.orgId) qs.set('orgId', params.orgId);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return GET<SuperAdminAuditLog[]>(`/super-admin/audit-logs${suffix}`);
}

// Employees
export function listEmployees(): Promise<Employee[]> {
  return GET<Employee[]>('/employees');
}
export function getEmployee(id: string): Promise<Employee> {
  return GET<Employee>(`/employees/${id}`);
}
export function createEmployee(data: Omit<Employee, 'id' | 'createdAt' | 'updatedAt'>): Promise<Employee> {
  return POST<Employee>('/employees', data);
}
export function updateEmployee(id: string, data: Partial<Omit<Employee, 'id' | 'createdAt' | 'updatedAt'>>): Promise<Employee> {
  return PUT<Employee>(`/employees/${id}`, data);
}
export function deleteEmployee(id: string): Promise<void> {
  return DELETE<void>(`/employees/${id}`);
}

// Attendance
export function listAttendance(month?: string): Promise<AttendanceRecord[]> {
  const query = month ? `?month=${month}` : '';
  return GET<AttendanceRecord[]>(`/attendance${query}`);
}
export function getAttendanceByDate(date: string): Promise<AttendanceRecord[]> {
  return GET<AttendanceRecord[]>(`/attendance/date?date=${date}`);
}
export function getAttendanceByEmployee(employeeId: string, month?: string): Promise<AttendanceRecord[]> {
  const query = month ? `?month=${month}` : '';
  return GET<AttendanceRecord[]>(`/attendance/employee/${employeeId}${query}`);
}
export function upsertAttendance(data: Omit<AttendanceRecord, 'id' | 'updatedAt'>): Promise<AttendanceRecord> {
  return POST<AttendanceRecord>('/attendance', data);
}
export function bulkUpsertAttendance(
  records: Array<{ employeeId: string; date: string; status: AttendanceRecord['status']; note?: string | null }>
): Promise<AttendanceRecord[]> {
  return POST<AttendanceRecord[]>('/attendance/bulk', { records });
}
export function deleteAttendanceRecord(id: number): Promise<void> {
  return DELETE<void>(`/attendance/${id}`);
}

// Advances
export function listAdvances(): Promise<Advance[]> {
  return GET<Advance[]>('/advances');
}
export function createAdvance(data: Omit<Advance, 'id' | 'createdAt' | 'updatedAt' | 'recovered'>): Promise<Advance> {
  return POST<Advance>('/advances', data);
}
export function updateAdvance(id: string, data: Partial<Omit<Advance, 'id' | 'employeeId' | 'createdAt' | 'updatedAt'>>): Promise<Advance> {
  return PUT<Advance>(`/advances/${id}`, data);
}
export function deleteAdvance(id: string): Promise<void> {
  return DELETE<void>(`/advances/${id}`);
}

// Payroll
export function listAdjustments(month?: string): Promise<PayrollAdjustment[]> {
  const query = month ? `?month=${month}` : '';
  return GET<PayrollAdjustment[]>(`/payroll/adjustments${query}`);
}
export function upsertAdjustment(data: PayrollAdjustment): Promise<PayrollAdjustment> {
  return POST<PayrollAdjustment>('/payroll/adjustments', data);
}
export function deleteAdjustment(employeeId: string, month: string): Promise<void> {
  return DELETE<void>(`/payroll/adjustments/${employeeId}/${month}`);
}
export function listPayrollMonths(): Promise<PayrollMonth[]> {
  return GET<PayrollMonth[]>('/payroll/months');
}
export function getPayrollMonth(month: string): Promise<PayrollMonth> {
  return GET<PayrollMonth>(`/payroll/months/${month}`);
}
export function finalizePayrollMonth(month: string, finalized: boolean, rows?: unknown): Promise<PayrollMonth> {
  return POST<PayrollMonth>(`/payroll/months/${month}/finalize`, { finalized, rows });
}

// Settings
export function getSettingsFromAPI(): Promise<Settings> {
  return GET<Settings>('/settings');
}
export function updateSettingsOnAPI(data: Partial<Settings>): Promise<Settings> {
  return PUT<Settings>('/settings', data);
}

// Advances - single advance recovery update
export function updateAdvanceRecovery(id: string, data: { recovered: number; status?: 'deducted' | 'approved' }): Promise<Advance> {
  return PUT<Advance>(`/advances/${id}/recovery`, data);
}

// Payroll - bulk advance recovery updates from payroll finalization
export function updateAdvancesFromPayroll(data: { advances: Array<{ id: string; recovered: number; status?: 'deducted' | 'approved' }> }): Promise<Advance[]> {
  return POST<Advance[]>('/payroll/advances/update', data);
}

// Activities - uses ActivityEntry from types/index.ts
export function listActivities(limit = 10): Promise<ActivityEntry[]> {
  return GET<ActivityEntry[]>(`/activities?limit=${limit}`);
}
export function createActivity(data: Omit<ActivityEntry, 'at'>): Promise<ActivityEntry> {
  return POST<ActivityEntry>('/activities', data);
}

// Admin endpoints
export function resetDatabase(): Promise<{ success: boolean }> {
  return POST<{ success: boolean }>('/admin/reset', {}, 15000);
}

export function importBackup(data: unknown): Promise<{ success: boolean }> {
  return POST<{ success: boolean }>('/admin/import', data, 15000);
}

export { ApiError };
