// Type-safe API client for backend REST endpoints.
// No `any` types. All requests and responses strongly typed.
// Cache disabled for multi-tab/cross-origin sync.

import type {
  AuthUser,
  AuthContextData,
  Employee,
  AttendanceRecord,
  Advance,
  PayrollAdjustment,
  PayrollMonth,
  Settings,
  ActivityEntry,
  Organization,
  OrganizationPlan,
  SuperAdminOrganizationSummary,
} from '../types';

const BASE_URL = import.meta.env['VITE_API_URL'] ?? 'http://localhost:5000/api';

// Auth paths that never trigger the onUnauthorized redirect (to avoid redirect loops).
const AUTH_PATHS = new Set(['/auth/login', '/auth/signup', '/auth/me', '/auth/logout']);

type UnauthorizedListener = () => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();

/**
 * Subscribe to 401/403 responses on non-auth endpoints. Callers (AuthProvider) use
 * this to clear local auth state and redirect to /login when the session is gone.
 */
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
  // Disable browser cache for fresh DB reads
  headers.set('Cache-Control', 'no-store');
  headers.set('Pragma', 'no-cache');

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, headers, credentials: 'include', signal: controller.signal });

    if (!response.ok) {
      const text = await response.text();
      let message = text;
      try {
        const json = JSON.parse(text) as { error?: string };
        if (json.error) message = json.error;
      } catch {
        // Keep text as message
      }

      // Only force logout on 401 Unauthorized, or 403 specifically caused by a suspended organization.
      // Normal 403 business-rule errors (e.g. employee plan limit reached) must NOT log the user out.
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

// Auth
export function getMe(): Promise<AuthContextData> {
  return GET<AuthContextData>('/auth/me');
}
export function login(data: { email: string; password: string }): Promise<{ user: AuthUser; organization: Organization | null }> {
  return POST<{ user: AuthUser; organization: Organization | null }>('/auth/login', data);
}
export function signup(data: {
  businessName: string;
  fullName: string;
  email: string;
  password: string;
}): Promise<{ user: AuthUser; organization: Organization | null }> {
  return POST<{ user: AuthUser; organization: Organization | null }>('/auth/signup', data);
}
export function logout(): Promise<void> {
  return POST<void>('/auth/logout', {});
}

// Super Admin
export function listSuperAdminOrganizations(): Promise<SuperAdminOrganizationSummary[]> {
  return GET<SuperAdminOrganizationSummary[]>('/super-admin/organizations');
}
export function createSuperAdminOrganization(data: {
  businessName: string;
  ownerName: string;
  ownerEmail: string;
  ownerPassword: string;
  plan: OrganizationPlan;
  maxEmployees: number | null;
}): Promise<SuperAdminOrganizationSummary> {
  return POST<SuperAdminOrganizationSummary>('/super-admin/organizations', data);
}
export function updateSuperAdminOrganization(id: string, data: {
  name?: string;
  plan?: OrganizationPlan;
  maxEmployees?: number | null;
  status?: 'active' | 'suspended';
}): Promise<Organization> {
  return PATCH<Organization>(`/super-admin/organizations/${id}`, data);
}
export function resetSuperAdminOrgPassword(id: string, data: { newPassword: string }): Promise<{ success: boolean }> {
  return POST<{ success: boolean }>(`/super-admin/organizations/${id}/reset-password`, data);
}
export function deleteSuperAdminOrganization(id: string): Promise<void> {
  return DELETE<void>(`/super-admin/organizations/${id}`);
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
