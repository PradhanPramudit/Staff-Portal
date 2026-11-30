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
  } catch {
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
  } catch {
    const list = readJSON<Employee[]>(KEYS.employees, []);
    if (options.includeArchived) return list;
    return list.filter((e) => !e.archivedAt);
  }
}

export async function getEmployee(id: string): Promise<Employee | null> {
  try {
    return await api.getEmployee(id);
  } catch (err) {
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
  } catch {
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
  } catch {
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
    const updated = await api.updateEmployee(id, { archivedAt: undefined });
    await logActivity('employee_restored', `Restored employee: ${updated.fullName}`);
    const list = await listEmployees({ includeArchived: true });
    const idx = list.findIndex((e) => e.id === id);
    if (idx >= 0) list[idx] = updated;
    writeJSON(KEYS.employees, list);
    return updated;
  } catch {
    const list = await listEmployees({ includeArchived: true });
    const idx = list.findIndex((e) => e.id === id);
    if (idx === -1) throw new Error('Employee not found');
    delete list[idx].archivedAt;
    list[idx].updatedAt = new Date().toISOString();
    writeJSON(KEYS.employees, list);
    await logActivity('employee_restored', `Restored employee: ${list[idx].fullName}`);
    return list[idx];
  }
}

// ============================================================================
// ATTENDANCE
// ============================================================================

export async function getAttendanceForDate(date: ISODate): Promise<AttendanceRecord[]> {
  const list = readJSON<AttendanceRecord[]>(KEYS.attendance, []);
  return list.filter((r) => r.date === date);
}

export async function getAttendanceForMonth(month: MonthKey): Promise<AttendanceRecord[]> {
  try {
    const list = await api.listAttendance(month);
    const stored = readJSON<AttendanceRecord[]>(KEYS.attendance, []);
    const merged = [...stored.filter((r) => !r.date.startsWith(month)), ...list];
    cacheJSON(KEYS.attendance, merged);
    return list;
  } catch {
    const list = readJSON<AttendanceRecord[]>(KEYS.attendance, []);
    return list.filter((r) => r.date.startsWith(month));
  }
}

export async function getAttendanceForEmployee(
  employeeId: string,
  month?: MonthKey
): Promise<AttendanceRecord[]> {
  const list = readJSON<AttendanceRecord[]>(KEYS.attendance, []);
  return list.filter((r) => {
    if (r.employeeId !== employeeId) return false;
    if (month && !r.date.startsWith(month)) return false;
    return true;
  });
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
  } catch {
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
  } catch {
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
  } catch {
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
      const updated = await api.updateAdvance(data.id, { status: data.status, installments: data.installments, recoveryStartMonth: data.recoveryStartMonth, recovered: data.recovered ?? 0, note: data.note });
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
  } catch {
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
  } catch {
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
  } catch {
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
  } catch {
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
    if (err instanceof api.ApiError && err.status === 404) {
      const list = readJSON<PayrollMonth[]>(KEYS.payrollMonths, []);
      return list.find((m) => m.month === month) || null;
    }
    const list = readJSON<PayrollMonth[]>(KEYS.payrollMonths, []);
    return list.find((m) => m.month === month) || null;
  }
}

export async function finalizePayrollMonth(month: MonthKey, rows: import('../types').PayrollRow[]): Promise<PayrollMonth> {
  const advances = await listAdvances();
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
          }
        }
      }
    }
  }
  writeJSON(KEYS.advances, advances);
  try {
    const entry = await api.finalizePayrollMonth(month, true, rows);
    const list = readJSON<PayrollMonth[]>(KEYS.payrollMonths, []);
    const idx = list.findIndex((m) => m.month === month);
    if (idx >= 0) list[idx] = entry;
    else list.push(entry);
    writeJSON(KEYS.payrollMonths, list);
    await logActivity('payroll_finalized', `Finalized payroll for ${month}`);
    return entry;
  } catch {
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
  const list = readJSON<PayrollMonth[]>(KEYS.payrollMonths, []);
  const target = list.find((m) => m.month === month);
  if (!target) return;

  if (target.rows) {
    const advances = await listAdvances();
    for (const r of target.rows) {
      if (r.advanceRecovery > 0) {
        let toRevert = r.advanceRecovery;
        for (let i = advances.length - 1; i >= 0; i--) {
          const adv = advances[i];
          if (adv.employeeId === r.employeeId && (adv.recovered || 0) > 0 && toRevert > 0) {
            const revertAmount = Math.min(adv.recovered, toRevert);
            adv.recovered -= revertAmount;
            toRevert -= revertAmount;
            if (adv.status === 'deducted') adv.status = 'approved';
          }
        }
      }
    }
    writeJSON(KEYS.advances, advances);
  }

  try {
    await api.finalizePayrollMonth(month, false);
    const updated = list.filter((m) => m.month !== month);
    writeJSON(KEYS.payrollMonths, updated);
    await logActivity('payroll_unlocked', `Unlocked payroll for ${month}`);
  } catch {
    const updated = list.filter((m) => m.month !== month);
    writeJSON(KEYS.payrollMonths, updated);
    await logActivity('payroll_unlocked', `Unlocked payroll for ${month}`);
  }
}

// ============================================================================
// ACTIVITIES
// ============================================================================

export async function listActivities(limit = 10): Promise<ActivityEntry[]> {
  const list = readJSON<ActivityEntry[]>(KEYS.activities, []);
  return list.slice(0, limit);
}

export async function logActivity(
  type: ActivityEntry['type'],
  message: string,
  meta?: Record<string, unknown>
): Promise<void> {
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
}

// ============================================================================
// BACKUP & RESTORE
// ============================================================================

export async function exportAllData(): Promise<BackupData> {
  const settings = await getSettings();
  const employees = await listEmployees({ includeArchived: true });
  const attendance = readJSON<AttendanceRecord[]>(KEYS.attendance, []);
  const advances = await listAdvances();
  const adjustments = readJSON<PayrollAdjustment[]>(KEYS.adjustments, []);
  const payrollMonths = readJSON<PayrollMonth[]>(KEYS.payrollMonths, []);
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
    await api.getSettingsFromAPI();
    if (data.settings) await api.updateSettingsOnAPI(data.settings);
    writeJSON(KEYS.settings, data.settings ?? {});
    writeJSON(KEYS.employees, data.employees ?? []);
    writeJSON(KEYS.attendance, data.attendance ?? []);
    writeJSON(KEYS.advances, data.advances ?? []);
    writeJSON(KEYS.adjustments, data.adjustments ?? []);
    writeJSON(KEYS.payrollMonths, data.payrollMonths ?? []);
    writeJSON(KEYS.activities, data.activities ?? []);
  } catch {
    if (data.settings) writeJSON(KEYS.settings, data.settings);
    if (data.employees) writeJSON(KEYS.employees, data.employees);
    if (data.attendance) writeJSON(KEYS.attendance, data.attendance);
    if (data.advances) writeJSON(KEYS.advances, data.advances);
    if (data.adjustments) writeJSON(KEYS.adjustments, data.adjustments);
    if (data.payrollMonths) writeJSON(KEYS.payrollMonths, data.payrollMonths);
    if (data.activities) writeJSON(KEYS.activities, data.activities);
  }
}

export async function resetAllData(): Promise<void> {
  for (const k of Object.values(KEYS)) localStorage.removeItem(k);
  localStorage.setItem(`${STORAGE_PREFIX}initialized`, 'reset');
  writeJSON(KEYS.settings, DEFAULT_SETTINGS);
  await logActivity('data_reset', 'Reset all staff and payroll data');
}

/**
 * Bootstrap storage with sample data on first launch if empty
 */
export async function ensureInitialized(): Promise<void> {
  if (typeof window === 'undefined') return;
  const flag = localStorage.getItem(`${STORAGE_PREFIX}initialized`);
  if (!flag) {
    const sample = generateSampleData();
    await importAllData(sample);
    localStorage.setItem(`${STORAGE_PREFIX}initialized`, 'true');
  }
}

