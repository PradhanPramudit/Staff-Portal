// Type-safe API client for backend REST endpoints.
// No `any` types. All requests and responses strongly typed.

import type {
  Employee,
  AttendanceRecord,
  Advance,
  PayrollAdjustment,
  PayrollMonth,
  Settings,
} from '../types';

const BASE_URL = import.meta.env['VITE_API_URL'] ?? 'http://localhost:5000/api';

class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const url = `${BASE_URL}${path}`;
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 3000);
  try {
    const response = await fetch(url, { ...options, headers, signal: controller.signal });
    if (!response.ok) {
      const text = await response.text();
      let message = text;
      try {
        const json = JSON.parse(text) as { error?: string };
        if (json.error) message = json.error;
      } catch {
        // Keep text as message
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

function POST<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, { method: 'POST', body: JSON.stringify(body) });
}

function PUT<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, { method: 'PUT', body: JSON.stringify(body) });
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
export function updateAdvance(id: string, data: Partial<Omit<Advance, 'id' | 'employeeId' | 'date' | 'amount' | 'createdAt' | 'updatedAt'>>): Promise<Advance> {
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

// Activities (API no have endpoint yet, keep localStorage only)
export interface Activity {
  id: string;
  at: string;
  type: string;
  message: string;
}
export function listActivities(_limit?: number): Promise<Activity[]> {
  return Promise.resolve([]);
}

export { ApiError };
