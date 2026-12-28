// Core domain types for Staff Portal (Nepal)
// All monetary amounts are stored as integer paisa (1 Rupee = 100 Paisa).

export type Paisa = number;
export type ISODate = string; // YYYY-MM-DD
export type MonthKey = string; // YYYY-MM

export type UserRole = 'super_admin' | 'org_admin';
export type OrganizationStatus = 'active' | 'pending' | 'suspended';
export type OrganizationPlan = 'free' | 'pro' | 'enterprise';
export type SignupMode = 'open' | 'approval' | 'closed';
export type AnnouncementLevel = 'info' | 'warning' | 'critical';
export type AuthProviderType = 'local' | 'google' | 'both';

export interface Organization {
  id: string;
  name: string;
  slug: string;
  status: OrganizationStatus;
  plan: OrganizationPlan;
  maxEmployees: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuthUser {
  id: string;
  organizationId: string | null;
  fullName: string;
  email: string;
  role: UserRole;
  emailVerified: boolean;
  mustChangePassword: boolean;
  hasPassword: boolean;
  authProvider: AuthProviderType;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface PlatformAnnouncement {
  enabled: boolean;
  message: string;
  level: AnnouncementLevel;
  updatedAt: string;
}

export interface PlatformSettings {
  signupMode: SignupMode;
  requireEmailVerification: boolean;
  announcementEnabled: boolean;
  announcementMessage: string;
  announcementLevel: AnnouncementLevel;
  updatedAt: string;
  emailProvider: 'resend' | 'brevo' | 'console';
  googleOAuthConfigured: boolean;
}

export interface PublicAuthConfig {
  signupMode: SignupMode;
  requireEmailVerification: boolean;
  googleOAuthEnabled: boolean;
  emailProviderConfigured: boolean;
  announcement: PlatformAnnouncement | null;
}

export interface AuthContextData {
  user: AuthUser;
  organization: Organization | null;
  requireEmailVerification?: boolean;
  announcement?: PlatformAnnouncement | null;
}

export interface SuperAdminOrganizationSummary extends Organization {
  ownerName: string | null;
  ownerEmail: string | null;
  ownerEmailVerified: boolean;
  ownerAuthProvider: AuthProviderType;
  ownerMustChangePassword: boolean;
  lastLoginAt: string | null;
  activeEmployeeCount: number;
  totalEmployeeCount: number;
}

export interface SuperAdminOrganizationDetail extends SuperAdminOrganizationSummary {
  archivedEmployeeCount: number;
  activeSessionCount: number;
  attendanceRecordCount: number;
  lastAttendanceDate: string | null;
  activeAdvanceCount: number;
  pendingAdvanceCount: number;
  unrecoveredAdvancePaisa: Paisa;
  finalizedPayrollCount: number;
  lastFinalizedMonth: string | null;
  activityCount: number;
}

export interface SuperAdminAuditLog {
  id: string;
  actorUserId: string | null;
  actorEmail: string;
  action: string;
  targetOrgId: string | null;
  targetOrgName: string | null;
  details: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
}

export type EmployeeStatus = 'active' | 'inactive';

export interface Employee {
  id: string;
  fullName: string;
  phone: string;
  department: string;
  role: string;
  baseSalary: Paisa;
  joiningDate: ISODate;
  status: EmployeeStatus;
  archivedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type AttendanceStatus =
  | 'present'
  | 'absent'
  | 'half_day'
  | 'paid_leave'
  | 'holiday';

export interface AttendanceRecord {
  employeeId: string;
  date: ISODate;
  status: AttendanceStatus;
  note?: string;
  updatedAt: string;
}

export type AdvanceStatus = 'pending' | 'approved' | 'deducted' | 'rejected';

export interface Advance {
  id: string;
  employeeId: string;
  date: ISODate;
  amount: Paisa;
  note: string;
  status: AdvanceStatus;
  installments: number; // 1 = recover all in the first applicable month
  recoveryStartMonth: MonthKey;
  recovered: Paisa; // running total of paisa recovered so far
  overCap: boolean; // true when the advance exceeds the configured salary cap
  createdAt: string;
  updatedAt: string;
}

export interface PayrollAdjustment {
  employeeId: string;
  month: MonthKey;
  bonus: Paisa;
  otherDeductions: Paisa;
  note?: string;
}

export interface PayrollRow {
  employeeId: string;
  employeeName: string;
  department: string;
  role: string;
  baseSalary: Paisa;
  dailyRate: Paisa;
  totalDaysInMonth: number;
  calendarWorkingDays: number; // excluding weekly offs
  payableDays: number; // present + paid_leave + holiday + 0.5*half_day
  presentDays: number;
  absentDays: number;
  halfDays: number;
  paidLeaveDays: number;
  holidayDays: number;
  weeklyOffDays: number;
  unmarkedDays: number;
  daysBeforeJoining: number; // unpaid mid-month joiner days
  daysEmployed: number; // days in month >= joiningDate
  proratedBaseSalary: Paisa; // equals baseSalary for full-month staff; additive prorated amount for mid-month joiners
  absenceDeduction: Paisa;
  halfDayDeduction: Paisa;
  midMonthDeduction: Paisa;
  advanceRecovery: Paisa;
  advanceCarryForward: Paisa; // advance recovery that could not fit this month
  advanceAllocations?: Array<{ advanceId: string; amount: Paisa }>; // exact allocations for each advance
  bonus: Paisa;
  otherDeductions: Paisa;
  grossEarnings: Paisa; // base + bonus
  totalDeductions: Paisa;
  netPay: Paisa; // strictly >= 0
}

export interface PayrollMonth {
  month: MonthKey;
  finalized: boolean;
  finalizedAt?: string;
  finalizedBy?: string;
  rows?: PayrollRow[]; // snapshot taken when finalized
}

export type DivisorMode = '30' | 'month_days' | 'custom';

export interface Settings {
  businessName: string;
  currencySymbol: string;
  numberFormat: 'indian' | 'international';
  divisor: {
    mode: DivisorMode;
    custom: number; // used when mode === 'custom'
  };
  weeklyOff: number | null; // 0 = Sunday … 6 = Saturday (default 6 for Nepal); null = no weekly off
  theme: 'system' | 'light' | 'dark';
  maxAdvancePercent: number; // 1-200 (% of base salary)
}

export interface ActivityEntry {
  id: string;
  at: string;
  type:
    | 'employee_created'
    | 'employee_updated'
    | 'employee_archived'
    | 'employee_restored'
    | 'employee_deleted'
    | 'attendance_marked'
    | 'advance_created'
    | 'advance_status'
    | 'payroll_finalized'
    | 'payroll_unlocked'
    | 'settings_updated'
    | 'data_reset'
    | 'sample_data_loaded';
  message: string;
  meta?: Record<string, unknown>;
}

export interface BackupData {
  version: 1;
  exportedAt: string;
  settings: Settings;
  employees: Employee[];
  attendance: AttendanceRecord[];
  advances: Advance[];
  adjustments: PayrollAdjustment[];
  payrollMonths: PayrollMonth[];
  activities: ActivityEntry[];
}
