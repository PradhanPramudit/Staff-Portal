// Single storage module for Staff Portal (Nepal)
// All persistent data access goes through this file.
// Can later be swapped for a REST/GraphQL backend without touching UI components.

import type {
  Employee,
  AttendanceRecord,
  Advance,
  PayrollAdjustment,
  PayrollMonth,
  Settings,
  ActivityEntry,
  BackupData,
  MonthKey,
  ISODate,
} from '../types';
import { generateSampleData } from './sampleData';
import * as api from './api';

const STORAGE_PREFIX = 'staffportal:v1:';

const KEYS = {
  settings: `${STORAGE_PREFIX}settings`,
  employees: `${STORAGE_PREFIX}employees`,
  attendance: `${STORAGE_PREFIX}attendance`,
  advances: `${STORAGE_PREFIX}advances`,
  adjustments: `${STORAGE_PREFIX}adjustments`,
  payrollMonths: `${STORAGE_PREFIX}payroll_months`,
  activities: `${STORAGE_PREFIX}activities`,
} as const;

export const DEFAULT_SETTINGS: Settings = {
  businessName: 'Himalayan Enterprises',
  currencySymbol: 'Rs.',
  numberFormat: 'indian',
  divisor: {
    mode: '30',
    custom: 30,
  },
  weeklyOff: 6, // Saturday (standard weekend in Nepal)
  theme: 'system',
  maxAdvancePercent: 100,
};

// Event emitter so components can subscribe to storage updates
type ChangeListener = (key: string) => void;
const listeners = new Set<ChangeListener>();

export function subscribeToStorage(fn: ChangeListener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function notify(key: string) {
  for (const fn of listeners) {
    try {
      fn(key);
    } catch (err) {
      console.error('Storage listener error:', err);
    }
  }
}

// Low-level safe localStorage helpers
function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch (err) {
    console.warn(`Failed to read ${key} from localStorage, using fallback:`, err);
    return fallback;
  }
}

function writeJSON<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    notify(key);
  } catch (err) {
    console.error(`Failed to write ${key} to localStorage:`, err);
    throw new Error('Local storage write failed (storage may be full).');
  }
}

/**
 * Clear every cached key so Organization A's data never flashes for Organization B.
 * Called on login and logout.
 */
export function clearLocalCache(): void {
  for (const k of Object.values(KEYS)) {
    localStorage.removeItem(k);
  }
  localStorage.removeItem(`${STORAGE_PREFIX}initialized`);
}

/**
 * True when the API responded 401/403, meaning the session is gone. These must
 * never be silently papered over with stale localStorage data.
 */
export function isAuthError(err: unknown): err is api.ApiError {
  return err instanceof api.ApiError && (err.status === 401 || err.status === 403);
}

// Silent cache helper: stores to localStorage without notifying subscribers.
// Used only in read/get/list paths; notify() is reserved for user mutations only.
function cacheJSON<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.warn(`Failed to cache ${key}:`, err);
  }
}

// ============================================================================
// SETTINGS
// ============================================================================

export async function getSettings(): Promise<Settings> {
  try {
    const settings = await api.getSettingsFromAPI();
    cacheJSON(KEYS.settings, settings);
    return settings;
  } catch (err) {
    if (isAuthError(err)) throw err;
    const stored = readJSON<Settings | null>(KEYS.settings, null);
    if (!stored) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...stored };
  }
}

export async function updateSettings(partial: Partial<Settings>): Promise<Settings> {
  try {
    const updated = await api.updateSettingsOnAPI(partial);
    writeJSON(KEYS.settings, updated);
    await logActivity('settings_updated', 'Updated business settings');
    return updated;
  } catch {
    const current = await getSettings();
    const updated: Settings = { ...current, ...partial };
    writeJSON(KEYS.settings, updated);
    await logActivity('settings_updated', 'Updated business settings');
    return updated;
  }
}

// ============================================================================
// EMPLOYEES
// ============================================================================

export async function listEmployees(options: { includeArchived?: boolean } = {}): Promise<Employee[]> {
  try {
    const list = await api.listEmployees();
    cacheJSON(KEYS.employees, list);
    if (options.includeArchived) return list;
    return list.filter((e) => !e.archivedAt);
  } catch (err) {
    if (isAuthError(err)) throw err;
    const list = readJSON<Employee[]>(KEYS.employees, []);
    if (options.includeArchived) return list;
    return list.filter((e) => !e.archivedAt);
  }
}

export async function getEmployee(id: string): Promise<Employee | null> {
  try {
    return await api.getEmployee(id);
  } catch (err) {
    if (isAuthError(err)) throw err;
    if (err instanceof api.ApiError && err.status === 404) return null;
    const list = await listEmployees({ includeArchived: true });
    return list.find((e) => e.id === id) || null;
  }
}

export async function saveEmployee(
  data: Omit<Employee, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
): Promise<Employee> {
  try {
    if (data.id) {
      const updated = await api.updateEmployee(data.id, data);
      await logActivity('employee_updated', `Updated employee: ${updated.fullName}`);
      const list = await listEmployees({ includeArchived: true });
      const idx = list.findIndex((e) => e.id === data.id);
      if (idx >= 0) list[idx] = updated;
      else list.unshift(updated);
      writeJSON(KEYS.employees, list);
      return updated;
    } else {
      const created = await api.createEmployee(data);
      await logActivity('employee_created', `Added new employee: ${created.fullName}`);
      const list = await listEmployees({ includeArchived: true });
      list.unshift(created);
      writeJSON(KEYS.employees, list);
      return created;
    }
  } catch (err) {
    if (err instanceof api.ApiError) {
      throw err;
    }
    const list = await listEmployees({ includeArchived: true });
    const now = new Date().toISOString();
    if (data.id) {
      const idx = list.findIndex((e) => e.id === data.id);
      if (idx === -1) throw new Error('Employee not found');
      const updated: Employee = { ...list[idx], ...data, id: data.id, updatedAt: now };
      list[idx] = updated;
      writeJSON(KEYS.employees, list);
      await logActivity('employee_updated', `Updated employee: ${updated.fullName}`);
      return updated;
    }
    const id = `emp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const created: Employee = { ...data, id, createdAt: now, updatedAt: now };
    list.unshift(created);
    writeJSON(KEYS.employees, list);
    await logActivity('employee_created', `Added new employee: ${created.fullName}`);
    return created;
  }
}

export async function archiveEmployee(id: string): Promise<Employee> {
  try {
    const updated = await api.updateEmployee(id, { archivedAt: new Date().toISOString() });
    await logActivity('employee_archived', `Archived employee: ${updated.fullName}`);
    const list = await listEmployees({ includeArchived: true });
    const idx = list.findIndex((e) => e.id === id);
    if (idx >= 0) list[idx] = updated;
    writeJSON(KEYS.employees, list);
    return updated;
  } catch (err) {
    if (err instanceof api.ApiError) {
      throw err;
    }
    const list = await listEmployees({ includeArchived: true });
    const idx = list.findIndex((e) => e.id === id);
    if (idx === -1) throw new Error('Employee not found');
    const now = new Date().toISOString();
    list[idx].archivedAt = now;
    list[idx].updatedAt = now;
    writeJSON(KEYS.employees, list);
    await logActivity('employee_archived', `Archived employee: ${list[idx].fullName}`);
    return list[idx];
  }
}

export async function restoreEmployee(id: string): Promise<Employee> {
  try {
    const updated = await api.updateEmployee(id, { archivedAt: null });
    await logActivity('employee_restored', `Restored employee: ${updated.fullName}`);
    const list = await listEmployees({ includeArchived: true });
    const idx = list.findIndex((e) => e.id === id);
    if (idx >= 0) list[idx] = updated;
    writeJSON(KEYS.employees, list);
    return updated;
  } catch (err) {
    if (err instanceof api.ApiError) {
      throw err;
    }
    const list = await listEmployees({ includeArchived: true });
    const idx = list.findIndex((e) => e.id === id);
    if (idx === -1) throw new Error('Employee not found');
    list[idx].archivedAt = null;
    list[idx].updatedAt = new Date().toISOString();
    writeJSON(KEYS.employees, list);
    await logActivity('employee_restored', `Restored employee: ${list[idx].fullName}`);
    return list[idx];
  }
}

export async function deleteEmployee(id: string): Promise<void> {
  try {
    await api.deleteEmployee(id);
    await logActivity('employee_deleted', `Permanently deleted employee id: ${id}`);
    const list = await listEmployees({ includeArchived: true });
    writeJSON(KEYS.employees, list.filter((e) => e.id !== id));
  } catch (err) {
    if (err instanceof api.ApiError) {
      throw err;
    }
    const list = await listEmployees({ includeArchived: true });
    writeJSON(KEYS.employees, list.filter((e) => e.id !== id));
    await logActivity('employee_deleted', `Permanently deleted employee id: ${id}`);
  }
}

// ============================================================================
// ATTENDANCE
// ============================================================================

export async function getAttendanceForDate(date: ISODate): Promise<AttendanceRecord[]> {
  try {
    const list = await api.getAttendanceByDate(date);
    cacheJSON(KEYS.attendance, list);
    return list;
  } catch (err) {
    if (isAuthError(err)) throw err;
    const stored = readJSON<AttendanceRecord[]>(KEYS.attendance, []);
    return stored.filter((r) => r.date === date);
  }
}

export async function getAttendanceForMonth(month: MonthKey): Promise<AttendanceRecord[]> {
  try {
    const list = await api.listAttendance(month);
    cacheJSON(KEYS.attendance, list);
    return list;
  } catch (err) {
    if (isAuthError(err)) throw err;
    const stored = readJSON<AttendanceRecord[]>(KEYS.attendance, []);
    return stored.filter((r) => r.date.startsWith(month));
  }
}

export async function getAttendanceForEmployee(
  employeeId: string,
  month?: MonthKey
): Promise<AttendanceRecord[]> {
  try {
    if (month) {
      const list = await api.getAttendanceByEmployee(employeeId, month);
      cacheJSON(KEYS.attendance, list);
      return list;
    }
    const list = await api.getAttendanceByEmployee(employeeId);
    cacheJSON(KEYS.attendance, list);
    return list;
  } catch (err) {
    if (isAuthError(err)) throw err;
    const stored = readJSON<AttendanceRecord[]>(KEYS.attendance, []);
    return stored.filter((r) => {
      if (r.employeeId !== employeeId) return false;
      if (month && !r.date.startsWith(month)) return false;
      return true;
    });
  }
}

export async function setAttendance(record: Omit<AttendanceRecord, 'updatedAt'>): Promise<AttendanceRecord> {
  try {
    const saved = await api.upsertAttendance(record);
    const list = readJSON<AttendanceRecord[]>(KEYS.attendance, []);
    const existingIdx = list.findIndex((r) => r.employeeId === record.employeeId && r.date === record.date);
    if (existingIdx >= 0) list[existingIdx] = saved;
    else list.push(saved);
    writeJSON(KEYS.attendance, list);
    return saved;
  } catch (err) {
    if (err instanceof api.ApiError) {
      throw err;
    }
    const list = readJSON<AttendanceRecord[]>(KEYS.attendance, []);
    const now = new Date().toISOString();
    const existingIdx = list.findIndex((r) => r.employeeId === record.employeeId && r.date === record.date);
    const fullRecord: AttendanceRecord = { ...record, updatedAt: now };
    if (existingIdx >= 0) list[existingIdx] = fullRecord;
    else list.push(fullRecord);
    writeJSON(KEYS.attendance, list);
    return fullRecord;
  }
}

export async function setAttendanceBatch(records: Array<Omit<AttendanceRecord, 'updatedAt'>>): Promise<void> {
  if (records.length === 0) return;
  try {
    const saved = await api.bulkUpsertAttendance(records);
    const list = readJSON<AttendanceRecord[]>(KEYS.attendance, []);
    const keyMap = new Map<string, number>();
    list.forEach((r, idx) => keyMap.set(`${r.employeeId}::${r.date}`, idx));
    for (const rec of saved) {
      const key = `${rec.employeeId}::${rec.date}`;
      const existingIdx = keyMap.get(key);
      if (existingIdx !== undefined) list[existingIdx] = rec;
      else { keyMap.set(key, list.length); list.push(rec); }
    }
    writeJSON(KEYS.attendance, list);
    await logActivity('attendance_marked', `Marked attendance for ${records.length} records (${records[0].date})`);
  } catch (err) {
    if (err instanceof api.ApiError) {
      throw err;
    }
    const list = readJSON<AttendanceRecord[]>(KEYS.attendance, []);
    const now = new Date().toISOString();
    const keyMap = new Map<string, number>();
    list.forEach((r, idx) => keyMap.set(`${r.employeeId}::${r.date}`, idx));
    for (const rec of records) {
      const key = `${rec.employeeId}::${rec.date}`;
      const full: AttendanceRecord = { ...rec, updatedAt: now };
      const existingIdx = keyMap.get(key);
      if (existingIdx !== undefined) list[existingIdx] = full;
      else { keyMap.set(key, list.length); list.push(full); }
    }
    writeJSON(KEYS.attendance, list);
    await logActivity('attendance_marked', `Marked attendance for ${records.length} records (${records[0].date})`);
  }
}

// ============================================================================
// ADVANCES
// ============================================================================

export async function listAdvances(options: { employeeId?: string } = {}): Promise<Advance[]> {
  try {
    const list = await api.listAdvances();
    cacheJSON(KEYS.advances, list);
    if (options.employeeId) return list.filter((a) => a.employeeId === options.employeeId);
    return list;
  } catch (err) {
    if (isAuthError(err)) throw err;
    const list = readJSON<Advance[]>(KEYS.advances, []);
    if (options.employeeId) return list.filter((a) => a.employeeId === options.employeeId);
    return list;
  }
}

export async function getAdvance(id: string): Promise<Advance | null> {
  const list = await listAdvances();
  return list.find((a) => a.id === id) || null;
}

export async function saveAdvance(
  data: Omit<Advance, 'id' | 'createdAt' | 'updatedAt' | 'recovered'> & { id?: string; recovered?: number }
): Promise<Advance> {
  try {
    if (data.id) {
      const payload: Partial<Omit<Advance, 'id' | 'employeeId' | 'createdAt' | 'updatedAt'>> = {
        amount: data.amount,
        date: data.date,
        status: data.status,
        installments: data.installments,
        recoveryStartMonth: data.recoveryStartMonth,
        note: data.note,
        overCap: data.overCap,
      };
      if (data.recovered !== undefined) {
        payload.recovered = data.recovered;
      }
      const updated = await api.updateAdvance(data.id, payload);
      await logActivity('advance_created', `Updated salary advance of Rs. ${Math.round(updated.amount / 100)}`);
      const list = await listAdvances();
      const idx = list.findIndex((a) => a.id === data.id);
      if (idx >= 0) list[idx] = updated;
      writeJSON(KEYS.advances, list);
      return updated;
    } else {
      const created = await api.createAdvance(data);
      await logActivity('advance_created', `Recorded salary advance of Rs. ${Math.round(created.amount / 100)}`);
      const list = await listAdvances();
      list.unshift(created);
      writeJSON(KEYS.advances, list);
      return created;
    }
  } catch (err) {
    if (err instanceof api.ApiError) {
      throw err;
    }
    const list = await listAdvances();
    const now = new Date().toISOString();
    if (data.id) {
      const idx = list.findIndex((a) => a.id === data.id);
      if (idx === -1) throw new Error('Advance not found');
      const updated: Advance = { ...list[idx], ...data, id: data.id, recovered: data.recovered ?? list[idx].recovered ?? 0, updatedAt: now };
      list[idx] = updated;
      writeJSON(KEYS.advances, list);
      await logActivity('advance_created', `Updated salary advance of Rs. ${Math.round(updated.amount / 100)}`);
      return updated;
    }
    const id = `adv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const created: Advance = { ...data, id, recovered: 0, createdAt: now, updatedAt: now };
    list.unshift(created);
    writeJSON(KEYS.advances, list);
    await logActivity('advance_created', `Recorded salary advance of Rs. ${Math.round(created.amount / 100)}`);
    return created;
  }
}

export async function updateAdvanceStatus(id: string, status: Advance['status']): Promise<Advance> {
  try {
    const updated = await api.updateAdvance(id, { status });
    await logActivity('advance_status', `Advance marked as ${status}`);
    const list = await listAdvances();
    const idx = list.findIndex((a) => a.id === id);
    if (idx >= 0) list[idx] = updated;
    writeJSON(KEYS.advances, list);
    return updated;
  } catch (err) {
    if (err instanceof api.ApiError) {
      throw err;
    }
    const list = await listAdvances();
    const idx = list.findIndex((a) => a.id === id);
    if (idx === -1) throw new Error('Advance not found');
    list[idx].status = status;
    list[idx].updatedAt = new Date().toISOString();
    writeJSON(KEYS.advances, list);
    await logActivity('advance_status', `Advance marked as ${status}`);
    return list[idx];
  }
}

export async function deleteAdvance(id: string): Promise<void> {
  try {
    await api.deleteAdvance(id);
    const list = await listAdvances();
    writeJSON(KEYS.advances, list.filter((a) => a.id !== id));
  } catch (err) {
    if (err instanceof api.ApiError) {
      throw err;
    }
    const list = await listAdvances();
    writeJSON(KEYS.advances, list.filter((a) => a.id !== id));
  }
}

// ============================================================================
// PAYROLL ADJUSTMENTS (Bonus & Other Deductions)
// ============================================================================

export async function listAdjustments(month: MonthKey): Promise<PayrollAdjustment[]> {
  try {
    const list = await api.listAdjustments(month);
    const stored = readJSON<PayrollAdjustment[]>(KEYS.adjustments, []);
    const merged = [...stored.filter((a) => a.month !== month), ...list];
    cacheJSON(KEYS.adjustments, merged);
    return list;
  } catch (err) {
    if (isAuthError(err)) throw err;
    const list = readJSON<PayrollAdjustment[]>(KEYS.adjustments, []);
    return list.filter((a) => a.month === month);
  }
}

export async function saveAdjustment(adjustment: PayrollAdjustment): Promise<void> {
  try {
    await api.upsertAdjustment(adjustment);
    const list = await api.listAdjustments(adjustment.month);
    const stored = readJSON<PayrollAdjustment[]>(KEYS.adjustments, []);
    const merged = [...stored.filter((a) => a.month !== adjustment.month), ...list];
    writeJSON(KEYS.adjustments, merged);
  } catch {
    const list = readJSON<PayrollAdjustment[]>(KEYS.adjustments, []);
    const idx = list.findIndex((a) => a.employeeId === adjustment.employeeId && a.month === adjustment.month);
    if (idx >= 0) list[idx] = adjustment;
    else list.push(adjustment);
    writeJSON(KEYS.adjustments, list);
  }
}

// ============================================================================
// PAYROLL MONTHS (Finalize / Lock / Unlock)
// ============================================================================

export async function getPayrollMonth(month: MonthKey): Promise<PayrollMonth | null> {
  try {
    const pm = await api.getPayrollMonth(month);
    const list = readJSON<PayrollMonth[]>(KEYS.payrollMonths, []);
    const idx = list.findIndex((m) => m.month === month);
    if (idx >= 0) list[idx] = pm;
    else list.push(pm);
    cacheJSON(KEYS.payrollMonths, list);
    return pm;
  } catch (err) {
    if (isAuthError(err)) throw err;
    if (err instanceof api.ApiError && err.status === 404) {
      return null; // Do NOT fall back to stale localStorage for payroll months
    }
    // For other errors, return null instead of stale data
    return null;
  }
}

export async function listPayrollMonths(): Promise<PayrollMonth[]> {
  try {
    const list = await api.listPayrollMonths();
    cacheJSON(KEYS.payrollMonths, list);
    return list;
  } catch (err) {
    if (isAuthError(err)) throw err;
    return readJSON<PayrollMonth[]>(KEYS.payrollMonths, []);
  }
}

export async function finalizePayrollMonth(month: MonthKey, rows: import('../types').PayrollRow[]): Promise<PayrollMonth> {
  const advances = await listAdvances();
  const updatedAdvances: Array<{ id: string; recovered: number; status?: 'approved' | 'deducted' }> = [];
  for (const r of rows) {
    if (r.advanceRecovery > 0) {
      let remainingToApply = r.advanceRecovery;
      for (const adv of advances) {
        if (adv.employeeId === r.employeeId && adv.status === 'approved') {
          const outstanding = Math.max(0, adv.amount - (adv.recovered || 0));
          if (outstanding > 0 && remainingToApply > 0) {
            const deduction = Math.min(outstanding, remainingToApply);
            adv.recovered = (adv.recovered || 0) + deduction;
            remainingToApply -= deduction;
            if (adv.recovered >= adv.amount) adv.status = 'deducted';
            updatedAdvances.push({ id: adv.id, recovered: adv.recovered, status: adv.status });
          }
        }
      }
    }
  }
  writeJSON(KEYS.advances, advances);
  try {
    // Persist advance recovery updates to PostgreSQL
    if (updatedAdvances.length > 0) {
      await api.updateAdvancesFromPayroll({ advances: updatedAdvances });
    }
    const entry = await api.finalizePayrollMonth(month, true, rows);
    const list = readJSON<PayrollMonth[]>(KEYS.payrollMonths, []);
    const idx = list.findIndex((m) => m.month === month);
    if (idx >= 0) list[idx] = entry;
    else list.push(entry);
    writeJSON(KEYS.payrollMonths, list);
    await logActivity('payroll_finalized', `Finalized payroll for ${month}`);
    return entry;
  } catch (err) {
    // Rethrow ApiError to allow proper error handling upstream
    if (err instanceof api.ApiError) {
      throw err;
    }
    const list = readJSON<PayrollMonth[]>(KEYS.payrollMonths, []);
    const now = new Date().toISOString();
    const entry: PayrollMonth = { month, finalized: true, finalizedAt: now, rows };
    const idx = list.findIndex((m) => m.month === month);
    if (idx >= 0) list[idx] = entry;
    else list.push(entry);
    writeJSON(KEYS.payrollMonths, list);
    await logActivity('payroll_finalized', `Finalized payroll for ${month}`);
    return entry;
  }
}

export async function unlockPayrollMonth(month: MonthKey): Promise<void> {
  // Fetch from API first (fall back to localStorage only if API unreachable)
  const target = await getPayrollMonth(month) || readJSON<PayrollMonth[] | null>(KEYS.payrollMonths, null)?.find((m) => m.month === month);
  if (!target) return;

  const revertedAdvances: Array<{ id: string; recovered: number; status?: 'approved' | 'deducted' }> = [];

  if (target.rows) {
    const advances = await listAdvances();
    for (const r of target.rows) {
      if (r.advanceRecovery > 0) {
        let toRevert = r.advanceRecovery;
        for (let i = advances.length - 1; i >= 0; i--) {
          const adv = advances[i];
          if (adv.employeeId === r.employeeId && (adv.recovered || 0) > 0 && toRevert > 0) {
            const revertAmount = Math.min(adv.recovered, toRevert);
            const oldRecovered = adv.recovered;
            adv.recovered -= revertAmount;
            toRevert -= revertAmount;
            // Track reverted advances for PostgreSQL sync (only for approved/deducted)
            if (oldRecovered > 0 && (adv.recovered || 0) < oldRecovered) {
              const newStatus = adv.recovered >= adv.amount ? 'deducted' : 'approved';
              revertedAdvances.push({
                id: adv.id,
                recovered: adv.recovered,
                status: newStatus,
              });
            }
          }
        }
      }
    }
    writeJSON(KEYS.advances, advances);
  }

  try {
    // Persist advance recovery reverts to PostgreSQL
    if (revertedAdvances.length > 0) {
      await api.updateAdvancesFromPayroll({ advances: revertedAdvances });
    }
    await api.finalizePayrollMonth(month, false);
    const list = readJSON<PayrollMonth[]>(KEYS.payrollMonths, []);
    const updated = list.filter((m) => m.month !== month);
    writeJSON(KEYS.payrollMonths, updated);
    await logActivity('payroll_unlocked', `Unlocked payroll for ${month}`);
  } catch {
    const list = readJSON<PayrollMonth[]>(KEYS.payrollMonths, []);
    const updated = list.filter((m) => m.month !== month);
    writeJSON(KEYS.payrollMonths, updated);
    await logActivity('payroll_unlocked', `Unlocked payroll for ${month}`);
  }
}

// ============================================================================
// ACTIVITIES
// ============================================================================

export async function listActivities(limit = 10): Promise<ActivityEntry[]> {
  try {
    const list = await api.listActivities(limit);
    cacheJSON(KEYS.activities, list);
    return list;
  } catch (err) {
    if (isAuthError(err)) throw err;
    const stored = readJSON<ActivityEntry[]>(KEYS.activities, []);
    return stored.slice(0, limit);
  }
}

export async function logActivity(
  type: ActivityEntry['type'],
  message: string,
  meta?: Record<string, unknown>
): Promise<void> {
  // Try to create on API first (for persistence across browsers/origins)
  try {
    await api.createActivity({ id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, type, message, meta });
  } catch {
    // Fallback to localStorage if API fails
    const list = readJSON<ActivityEntry[]>(KEYS.activities, []);
    const entry: ActivityEntry = {
      id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      at: new Date().toISOString(),
      type,
      message,
      meta,
    };
    list.unshift(entry);
    // Keep last 100 activities
    if (list.length > 100) list.length = 100;
    writeJSON(KEYS.activities, list);
    return;
  }
  // Sync local cache after successful API creation
  try {
    const list = await api.listActivities(100);
    cacheJSON(KEYS.activities, list);
  } catch {
    // Ignore cache sync errors
  }
}

// ============================================================================
// BACKUP & RESTORE
// ============================================================================

export async function exportAllData(): Promise<BackupData> {
  const settings = await getSettings();
  const employees = await listEmployees({ includeArchived: true });
  // Fetch from API with localStorage fallback
  const attendance = await api.listAttendance().catch(() => readJSON<AttendanceRecord[]>(KEYS.attendance, []));
  const advances = await listAdvances();
  // Fetch from API with localStorage fallback
  const adjustments = await api.listAdjustments().catch(() => readJSON<PayrollAdjustment[]>(KEYS.adjustments, []));
  // Fetch from API with localStorage fallback
  const payrollMonths = await api.listPayrollMonths().catch(() => readJSON<PayrollMonth[]>(KEYS.payrollMonths, []));
  const activities = await listActivities(100);

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    settings,
    employees,
    attendance,
    advances,
    adjustments,
    payrollMonths,
    activities,
  };
}

export async function importAllData(data: BackupData): Promise<void> {
  try {
    await api.importBackup(data);
    // On success, update localStorage with imported data
    if (data.settings) writeJSON(KEYS.settings, data.settings);
    if (data.employees) writeJSON(KEYS.employees, data.employees);
    if (data.attendance) writeJSON(KEYS.attendance, data.attendance);
    if (data.advances) writeJSON(KEYS.advances, data.advances);
    if (data.adjustments) writeJSON(KEYS.adjustments, data.adjustments);
    if (data.payrollMonths) writeJSON(KEYS.payrollMonths, data.payrollMonths);
    if (data.activities) writeJSON(KEYS.activities, data.activities);
  } catch {
    // API failed, fall back to localStorage-only import
    if (data.settings) writeJSON(KEYS.settings, data.settings);
    if (data.employees) writeJSON(KEYS.employees, data.employees);
    if (data.attendance) writeJSON(KEYS.attendance, data.attendance);
    if (data.advances) writeJSON(KEYS.advances, data.advances);
    if (data.adjustments) writeJSON(KEYS.adjustments, data.adjustments);
    if (data.payrollMonths) writeJSON(KEYS.payrollMonths, data.payrollMonths);
    if (data.activities) writeJSON(KEYS.activities, data.activities);
    throw new Error('Failed to import backup data');
  }
}

export async function resetAllData(): Promise<void> {
  try {
    await api.resetDatabase();
  } catch {
    // Backend not available, clear localStorage anyway
  }
  for (const k of Object.values(KEYS)) localStorage.removeItem(k);
  localStorage.setItem(`${STORAGE_PREFIX}initialized`, 'reset');
  writeJSON(KEYS.settings, DEFAULT_SETTINGS);
  await logActivity('data_reset', 'Reset all staff and payroll data');
}

/**
 * Bootstrap storage with sample data on first launch if empty.
 * Only seed sample data if backend is not available.
 */
export async function ensureInitialized(): Promise<void> {
  if (typeof window === 'undefined') return;
  const flag = localStorage.getItem(`${STORAGE_PREFIX}initialized`);
  if (!flag) {
    try {
      // Check if backend is available
      await api.getHealth();
      // Backend available - data should be populated by admin, don't seed sample data
      localStorage.setItem(`${STORAGE_PREFIX}initialized`, 'true');
    } catch {
      // Backend not available - seed sample data
      const sample = generateSampleData();
      await importAllData(sample);
      localStorage.setItem(`${STORAGE_PREFIX}initialized`, 'true');
    }
  }
}

// ============================================================================
// WINDOW FOCUS SYNC (for cross-origin tab synchronization)
// ============================================================================

type FocusListener = () => Promise<void>;

const focusListeners = new Set<FocusListener>();
let focusDebounceTimer: NodeJS.Timeout | null = null;

/**
 * Subscribe to window focus events for automatic cross-origin sync.
 * Call this during app initialization and whenever pages need fresh data.
 */
export function subscribeToWindowFocus(listener: FocusListener): () => void {
  focusListeners.add(listener);

  // If this is the first listener, set up the global handlers
  if (focusListeners.size === 1) {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && !focusDebounceTimer) {
        focusDebounceTimer = setTimeout(() => {
          focusDebounceTimer = null;
          triggerFocusListeners();
        }, 1000); // Debounce 1 second to avoid multiple rapid calls
      }
    };

    const handleWindowFocus = () => {
      if (!focusDebounceTimer) {
        focusDebounceTimer = setTimeout(() => {
          focusDebounceTimer = null;
          triggerFocusListeners();
        }, 1000);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleWindowFocus);
  }

  return () => {
    focusListeners.delete(listener);
    if (focusListeners.size === 0) {
      document.removeEventListener('visibilitychange', () => {});
      window.removeEventListener('focus', () => {});
    }
  };
}

async function triggerFocusListeners() {
  for (const listener of focusListeners) {
    try {
      await listener();
    } catch (err) {
      console.error('Window focus listener error:', err);
    }
  }
}

