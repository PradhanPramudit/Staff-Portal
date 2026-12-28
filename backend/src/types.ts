// API shapes. Mirrors frontend/src/types/index.ts (kept separate so the backend builds on its own).
// Money is integer paisa.

export type EmployeeStatus = 'active' | 'inactive';
export type AttendanceStatus = 'present' | 'absent' | 'half_day' | 'paid_leave' | 'holiday';
export type AdvanceStatus = 'pending' | 'approved' | 'deducted' | 'rejected';
export type DivisorMode = '30' | 'month_days' | 'custom';
export type NumberFormat = 'indian' | 'international';
export type Theme = 'system' | 'light' | 'dark';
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

export interface AuthContext {
  user: AuthUser;
  organization: Organization | null;
  requireEmailVerification: boolean;
  announcement: PlatformAnnouncement | null;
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
  unrecoveredAdvancePaisa: number;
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

export interface Employee {
  id: string;
  fullName: string;
  phone: string;
  department: string;
  role: string;
  baseSalary: number;
  joiningDate: string;
  status: EmployeeStatus;
  archivedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AttendanceRecord {
  id: number;
  employeeId: string;
  date: string;
  status: AttendanceStatus;
  note?: string;
  updatedAt: string;
}

export interface Advance {
  id: string;
  employeeId: string;
  date: string;
  amount: number;
  note: string;
  status: AdvanceStatus;
  installments: number;
  recoveryStartMonth: string;
  recovered: number;
  overCap: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PayrollAdjustment {
  employeeId: string;
  month: string;
  bonus: number;
  otherDeductions: number;
  note?: string;
}

export interface PayrollMonth {
  month: string;
  finalized: boolean;
  finalizedAt?: string;
  finalizedBy?: string;
  rows?: unknown;
}

export interface Settings {
  businessName: string;
  currencySymbol: string;
  numberFormat: NumberFormat;
  divisor: { mode: DivisorMode; custom: number };
  weeklyOff: number | null; // 0 = Sunday … 6 = Saturday; null = no weekly off
  theme: Theme;
  maxAdvancePercent: number; // 1-200 (% of base salary)
}

export interface ActivityEntry {
  id: string;
  at: string;
  type: string;
  message: string;
  meta?: Record<string, unknown>;
}
