import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Building2,
  Users,
  ShieldCheck,
  Plus,
  Search,
  MoreVertical,
  Key,
  Trash2,
  Ban,
  CheckCircle2,
  LogOut,
  Moon,
  Sun,
  Copy,
  Check,
  Sliders,
  History,
  Eye,
  Megaphone,
  RefreshCw,
  MailCheck,
  Clock,
  Sparkles,
  LogOut as RevokeIcon,
} from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Drawer } from '../components/ui/Drawer';
import { Dialog } from '../components/ui/Dialog';
import { Input } from '../components/ui/Input';
import { TableSkeleton } from '../components/ui/Skeleton';
import { PasswordStrengthBar } from '../components/auth/AuthWidgets';
import { useAuth } from '../hooks/useAuth';
import { useTheme } from '../hooks/useTheme';
import { useToast } from '../hooks/useToast';
import * as api from '../lib/api';
import type {
  AnnouncementLevel,
  OrganizationPlan,
  OrganizationStatus,
  PlatformSettings,
  SignupMode,
  SuperAdminAuditLog,
  SuperAdminOrganizationDetail,
  SuperAdminOrganizationSummary,
} from '../types';

type AdminTab = 'organizations' | 'controls' | 'audit';

function generateClientRandomPassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*';
  const all = upper + lower + digits + symbols;
  const bytes = new Uint32Array(12);
  window.crypto.getRandomValues(bytes);
  const chars = [
    upper[(bytes[0] ?? 0) % upper.length]!,
    lower[(bytes[1] ?? 0) % lower.length]!,
    digits[(bytes[2] ?? 0) % digits.length]!,
    symbols[(bytes[3] ?? 0) % symbols.length]!,
  ];
  for (let i = 4; i < 12; i++) {
    chars.push(all[(bytes[i] ?? 0) % all.length]!);
  }
  return chars.join('');
}

function formatNprFromPaisa(paisa: number): string {
  const rupees = Math.round(paisa / 100);
  return `Rs. ${rupees.toLocaleString('en-IN')}`;
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatAuditDetails(details: Record<string, unknown> | null): string {
  if (!details) return '—';
  const entries = Object.entries(details).filter(([, v]) => v !== undefined && v !== '');
  if (entries.length === 0) return '—';
  return entries
    .map(([k, v]) => `${k}: ${v === null ? 'unlimited' : String(v)}`)
    .join(' • ');
}

export const SuperAdminPage: React.FC = () => {
  const { user, logout } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const { success, error } = useToast();

  const [activeTab, setActiveTab] = useState<AdminTab>('organizations');

  // Organizations state
  const [orgs, setOrgs] = useState<SuperAdminOrganizationSummary[]>([]);
  const [loading, setLoading] = useState(true);

  // Platform settings state
  const [platformSettings, setPlatformSettings] = useState<PlatformSettings | null>(null);
  const [savingPlatform, setSavingPlatform] = useState(false);
  const [signupMode, setSignupMode] = useState<SignupMode>('open');
  const [requireEmailVerif, setRequireEmailVerif] = useState(true);
  const [bannerEnabled, setBannerEnabled] = useState(false);
  const [bannerLevel, setBannerLevel] = useState<AnnouncementLevel>('info');
  const [bannerMessage, setBannerMessage] = useState('');

  // Audit logs state
  const [auditLogs, setAuditLogs] = useState<SuperAdminAuditLog[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditSearch, setAuditSearch] = useState('');

  // Search & Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | OrganizationStatus>('all');
  const [planFilter, setPlanFilter] = useState<'all' | OrganizationPlan>('all');

  // Drawers / Modals state
  const [createDrawerOpen, setCreateDrawerOpen] = useState(false);
  const [detailOrgId, setDetailOrgId] = useState<string | null>(null);
  const [detailData, setDetailData] = useState<SuperAdminOrganizationDetail | null>(null);
  const [detailAuditLogs, setDetailAuditLogs] = useState<SuperAdminAuditLog[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);

  const [editOrgModal, setEditOrgModal] = useState<SuperAdminOrganizationSummary | null>(null);
  const [suspendTarget, setSuspendTarget] = useState<SuperAdminOrganizationSummary | null>(null);
  const [resetPwdTarget, setResetPwdTarget] = useState<SuperAdminOrganizationSummary | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SuperAdminOrganizationSummary | null>(null);

  const [actionLoading, setActionLoading] = useState(false);

  // Create form state
  const [newBizName, setNewBizName] = useState('');
  const [newOwnerName, setNewOwnerName] = useState('');
  const [newOwnerEmail, setNewOwnerEmail] = useState('');
  const [newOwnerPassword, setNewOwnerPassword] = useState('');
  const [newShowPwd, setNewShowPwd] = useState(false);
  const [newMustChangePwd, setNewMustChangePwd] = useState(true);
  const [newPlan, setNewPlan] = useState<OrganizationPlan>('free');
  const [newMaxEmp, setNewMaxEmp] = useState<string>('10');
  const [unlimitedEmp, setUnlimitedEmp] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Edit form state
  const [editName, setEditName] = useState('');
  const [editStatus, setEditStatus] = useState<OrganizationStatus>('active');
  const [editPlan, setEditPlan] = useState<OrganizationPlan>('free');
  const [editMaxEmp, setEditMaxEmp] = useState<string>('10');
  const [editUnlimited, setEditUnlimited] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Reset password state (Generate Random OR Set Custom)
  const [resetMode, setResetMode] = useState<'generate' | 'custom'>('generate');
  const [customResetPwd, setCustomResetPwd] = useState('');
  const [showCustomResetPwd, setShowCustomResetPwd] = useState(false);
  const [resetMustChangePwd, setResetMustChangePwd] = useState(true);
  const [appliedPassword, setAppliedPassword] = useState('');
  const [copiedPwd, setCopiedPwd] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  // Delete confirm input
  const [deleteConfirmName, setDeleteConfirmName] = useState('');

  // Row dropdown action menu open id + fixed portal position
  const [activeMenuOrgId, setActiveMenuOrgId] = useState<string | null>(null);
  const [menuPos, setMenuPos] = useState<{ top?: number; bottom?: number; right: number } | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!activeMenuOrgId) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        menuRef.current &&
        !menuRef.current.contains(e.target as Node) &&
        !(e.target as HTMLElement).closest('[data-org-action-btn]')
      ) {
        setActiveMenuOrgId(null);
        setMenuPos(null);
      }
    };
    const handleScroll = () => {
      setActiveMenuOrgId(null);
      setMenuPos(null);
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('scroll', handleScroll, true);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [activeMenuOrgId]);

  const loadOrganizations = useCallback(async () => {
    try {
      const data = await api.listSuperAdminOrganizations();
      setOrgs(data);
    } catch (err) {
      console.error('Failed to load super admin organizations:', err);
      error('Failed to load organizations.');
    } finally {
      setLoading(false);
    }
  }, [error]);

  const loadPlatformSettings = useCallback(async () => {
    try {
      const ps = await api.getSuperAdminPlatformSettings();
      setPlatformSettings(ps);
      setSignupMode(ps.signupMode);
      setRequireEmailVerif(ps.requireEmailVerification);
      setBannerEnabled(ps.announcementEnabled);
      setBannerLevel(ps.announcementLevel);
      setBannerMessage(ps.announcementMessage);
    } catch (err) {
      console.error('Failed to load platform settings:', err);
    }
  }, []);

  const loadAuditLogs = useCallback(async () => {
    setAuditLoading(true);
    try {
      const logs = await api.listSuperAdminAuditLogs({ limit: 150 });
      setAuditLogs(logs);
    } catch (err) {
      console.error('Failed to load audit logs:', err);
      error('Failed to load audit logs.');
    } finally {
      setAuditLoading(false);
    }
  }, [error]);

  const loadOrgDetail = useCallback(
    async (orgId: string) => {
      setDetailLoading(true);
      try {
        const [detail, logs] = await Promise.all([
          api.getSuperAdminOrganizationDetail(orgId),
          api.listSuperAdminAuditLogs({ orgId, limit: 8 }),
        ]);
        setDetailData(detail);
        setDetailAuditLogs(logs);
      } catch (err) {
        error(err instanceof Error ? err.message : 'Failed to load organization details.');
      } finally {
        setDetailLoading(false);
      }
    },
    [error],
  );

  useEffect(() => {
    void loadOrganizations();
    void loadPlatformSettings();
  }, [loadOrganizations, loadPlatformSettings]);

  useEffect(() => {
    if (activeTab === 'audit') {
      void loadAuditLogs();
    }
  }, [activeTab, loadAuditLogs]);

  useEffect(() => {
    if (detailOrgId) {
      void loadOrgDetail(detailOrgId);
    } else {
      setDetailData(null);
      setDetailAuditLogs([]);
    }
  }, [detailOrgId, loadOrgDetail]);

  // KPIs
  const totalOrgs = orgs.length;
  const activeOrgs = orgs.filter((o) => o.status === 'active').length;
  const pendingOrgs = orgs.filter((o) => o.status === 'pending').length;
  const suspendedOrgs = orgs.filter((o) => o.status === 'suspended').length;
  const totalActiveStaff = orgs.reduce((sum, o) => sum + (o.activeEmployeeCount || 0), 0);

  // Filtered orgs
  const filteredOrgs = orgs.filter((o) => {
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      o.name.toLowerCase().includes(q) ||
      o.slug.toLowerCase().includes(q) ||
      Boolean(o.ownerEmail && o.ownerEmail.toLowerCase().includes(q)) ||
      Boolean(o.ownerName && o.ownerName.toLowerCase().includes(q));

    const matchesStatus = statusFilter === 'all' || o.status === statusFilter;
    const matchesPlan = planFilter === 'all' || o.plan === planFilter;

    return matchesSearch && matchesStatus && matchesPlan;
  });

  const filteredAuditLogs = auditLogs.filter((log) => {
    if (!auditSearch.trim()) return true;
    const q = auditSearch.toLowerCase();
    return (
      log.action.toLowerCase().includes(q) ||
      log.actorEmail.toLowerCase().includes(q) ||
      Boolean(log.targetOrgName && log.targetOrgName.toLowerCase().includes(q))
    );
  });

  // Handlers
  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);

    if (!newBizName.trim() || !newOwnerName.trim() || !newOwnerEmail.trim() || !newOwnerPassword) {
      setCreateError('Please fill in Business Name, Owner Full Name, Owner Email, and Temporary Password.');
      return;
    }
    if (newOwnerPassword.length < 8) {
      setCreateError('Owner password must be at least 8 characters long.');
      return;
    }
    const parsedMax = parseInt(newMaxEmp, 10);
    if (!unlimitedEmp && (Number.isNaN(parsedMax) || parsedMax < 1)) {
      setCreateError('Max Employees limit must be at least 1 (or check Unlimited).');
      return;
    }

    setActionLoading(true);
    try {
      const maxEmployees = unlimitedEmp ? null : parsedMax;
      await api.createSuperAdminOrganization({
        businessName: newBizName.trim(),
        ownerName: newOwnerName.trim(),
        ownerEmail: newOwnerEmail.trim(),
        ownerPassword: newOwnerPassword,
        plan: newPlan,
        maxEmployees,
        mustChangePassword: newMustChangePwd,
      });
      success(`Created organization "${newBizName.trim()}"`);
      setCreateDrawerOpen(false);
      setNewBizName('');
      setNewOwnerName('');
      setNewOwnerEmail('');
      setNewOwnerPassword('');
      setNewMustChangePwd(true);
      setNewPlan('free');
      setNewMaxEmp('10');
      setUnlimitedEmp(false);
      await loadOrganizations();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create organization.';
      setCreateError(msg);
      error(msg);
    } finally {
      setActionLoading(false);
    }
  };

  const handleOpenEdit = (o: SuperAdminOrganizationSummary) => {
    setEditOrgModal(o);
    setEditName(o.name);
    setEditStatus(o.status);
    setEditPlan(o.plan);
    setEditMaxEmp(o.maxEmployees !== null ? String(o.maxEmployees) : '50');
    setEditUnlimited(o.maxEmployees === null);
    setEditError(null);
    setActiveMenuOrgId(null);
  };

  const handleUpdateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editOrgModal) return;
    setEditError(null);

    if (!editName.trim()) {
      setEditError('Organization name cannot be empty.');
      return;
    }
    const parsedMax = parseInt(editMaxEmp, 10);
    if (!editUnlimited && (Number.isNaN(parsedMax) || parsedMax < 1)) {
      setEditError('Max Employees must be at least 1 (or check Unlimited).');
      return;
    }

    setActionLoading(true);
    try {
      const maxEmployees = editUnlimited ? null : parsedMax;
      await api.updateSuperAdminOrganization(editOrgModal.id, {
        name: editName.trim(),
        status: editStatus,
        plan: editPlan,
        maxEmployees,
      });
      success(`Updated organization "${editName.trim()}"`);
      const editedId = editOrgModal.id;
      setEditOrgModal(null);
      await loadOrganizations();
      if (detailOrgId === editedId) {
        await loadOrgDetail(editedId);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update organization.';
      setEditError(msg);
      error(msg);
    } finally {
      setActionLoading(false);
    }
  };

  const handleQuickApprove = async (org: SuperAdminOrganizationSummary) => {
    setActionLoading(true);
    try {
      await api.updateSuperAdminOrganization(org.id, { status: 'active' });
      success(`Approved organization "${org.name}"!`);
      await loadOrganizations();
      if (detailOrgId === org.id) {
        await loadOrgDetail(org.id);
      }
    } catch (err) {
      error(err instanceof Error ? err.message : 'Failed to approve organization.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleToggleSuspend = async () => {
    if (!suspendTarget) return;
    setActionLoading(true);
    const newStatus: OrganizationStatus =
      suspendTarget.status === 'active' ? 'suspended' : 'active';
    try {
      await api.updateSuperAdminOrganization(suspendTarget.id, { status: newStatus });
      success(
        `Organization "${suspendTarget.name}" has been ${
          newStatus === 'suspended' ? 'suspended' : 'activated'
        }`,
      );
      const targetId = suspendTarget.id;
      setSuspendTarget(null);
      await loadOrganizations();
      if (detailOrgId === targetId) {
        await loadOrgDetail(targetId);
      }
    } catch (err) {
      error(err instanceof Error ? err.message : 'Failed to change organization status.');
    } finally {
      setActionLoading(false);
    }
  };

  const openResetPasswordModal = (org: SuperAdminOrganizationSummary) => {
    setResetPwdTarget(org);
    setResetMode('generate');
    setCustomResetPwd('');
    setShowCustomResetPwd(false);
    setResetMustChangePwd(true);
    setAppliedPassword('');
    setCopiedPwd(false);
    setResetError(null);
    setActiveMenuOrgId(null);
    setMenuPos(null);
  };

  const handleResetPassword = async () => {
    if (!resetPwdTarget) return;
    setResetError(null);

    if (resetMode === 'custom' && customResetPwd.length < 8) {
      setResetError('Custom password must be at least 8 characters long.');
      return;
    }

    setActionLoading(true);
    try {
      const res =
        resetMode === 'generate'
          ? await api.resetSuperAdminOrgPassword(resetPwdTarget.id, {
              generateRandom: true,
              mustChangePassword: resetMustChangePwd,
            })
          : await api.resetSuperAdminOrgPassword(resetPwdTarget.id, {
              newPassword: customResetPwd,
              mustChangePassword: resetMustChangePwd,
            });

      const finalPwd =
        resetMode === 'generate' ? res.generatedPassword ?? '' : customResetPwd;
      setAppliedPassword(finalPwd);
      success(`Reset owner password for "${resetPwdTarget.name}"`);
      await loadOrganizations();
      if (detailOrgId === resetPwdTarget.id) {
        await loadOrgDetail(resetPwdTarget.id);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to reset password.';
      setResetError(msg);
      error(msg);
    } finally {
      setActionLoading(false);
    }
  };

  const handleVerifyOwnerEmail = async (orgId: string, orgName: string) => {
    setActionLoading(true);
    try {
      await api.verifySuperAdminOrgEmail(orgId);
      success(`Marked owner email as verified for "${orgName}"`);
      await loadOrganizations();
      if (detailOrgId === orgId) {
        await loadOrgDetail(orgId);
      }
    } catch (err) {
      error(err instanceof Error ? err.message : 'Failed to verify owner email.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleRevokeSessions = async (orgId: string, orgName: string) => {
    setActionLoading(true);
    try {
      const res = await api.revokeSuperAdminOrgSessions(orgId);
      success(`Signed out ${res.revokedCount} active session(s) for "${orgName}"`);
      if (detailOrgId === orgId) {
        await loadOrgDetail(orgId);
      }
    } catch (err) {
      error(err instanceof Error ? err.message : 'Failed to revoke sessions.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeleteOrg = async () => {
    if (!deleteTarget) return;
    if (deleteConfirmName.trim() !== 'CONFIRM') {
      error('Please type "CONFIRM" in uppercase to permanently delete this organization.');
      return;
    }
    setActionLoading(true);
    try {
      const deletedId = deleteTarget.id;
      await api.deleteSuperAdminOrganization(deletedId);
      success(`Permanently deleted organization "${deleteTarget.name}"`);
      setDeleteTarget(null);
      setDeleteConfirmName('');
      if (detailOrgId === deletedId) {
        setDetailOrgId(null);
      }
      await loadOrganizations();
    } catch (err) {
      error(err instanceof Error ? err.message : 'Failed to delete organization.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleSavePlatformSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bannerEnabled && !bannerMessage.trim()) {
      error('Please enter a banner message before enabling the global announcement.');
      return;
    }
    setSavingPlatform(true);
    try {
      const updated = await api.updateSuperAdminPlatformSettings({
        signupMode,
        requireEmailVerification: requireEmailVerif,
        announcementEnabled: bannerEnabled,
        announcementLevel: bannerLevel,
        announcementMessage: bannerMessage.trim(),
      });
      setPlatformSettings(updated);
      success('Platform controls & global banner saved!');
    } catch (err) {
      error(err instanceof Error ? err.message : 'Failed to update platform settings.');
    } finally {
      setSavingPlatform(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 flex flex-col">
      {/* Super Admin Topbar */}
      <header className="h-14 border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 sticky top-0 z-20 px-4 sm:px-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-accent-600 dark:text-accent-400" />
            <h1 className="text-base font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
              Super Admin Console
            </h1>
          </div>
          <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono bg-accent-50 text-accent-800 dark:bg-accent-950/60 dark:text-accent-300 border border-accent-200 dark:border-accent-800">
            Platform Operator
          </span>
        </div>

        <div className="flex items-center gap-3">
          {user && (
            <span className="hidden md:inline text-xs text-zinc-500 dark:text-zinc-400 font-mono">
              {user.email}
            </span>
          )}

          <Button variant="outline" size="sm" onClick={toggleTheme} aria-label="Toggle theme">
            {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
          </Button>

          <Button
            variant="outline"
            size="sm"
            icon={<LogOut className="w-4 h-4 text-red-500" />}
            onClick={() => logout()}
          >
            Sign Out
          </Button>
        </div>
      </header>

      <main className="flex-1 p-4 sm:p-6 max-w-7xl mx-auto w-full space-y-6">
        {/* KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <div className="p-4 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-xs flex items-center justify-between animate-card-enter stagger-1">
            <div>
              <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Total Organizations</p>
              <p className="text-2xl font-bold text-zinc-900 dark:text-zinc-100 mt-1 tabular-nums">
                {totalOrgs}
              </p>
            </div>
            <div className="w-10 h-10 rounded-lg bg-accent-50 dark:bg-accent-950/50 flex items-center justify-center text-accent-600 dark:text-accent-400">
              <Building2 className="w-5 h-5" />
            </div>
          </div>

          <div className="p-4 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-xs flex items-center justify-between animate-card-enter stagger-2">
            <div>
              <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Active / Suspended</p>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {activeOrgs}
                </span>
                <span className="text-xs text-zinc-400">active</span>
                {suspendedOrgs > 0 && (
                  <>
                    <span className="text-zinc-300 dark:text-zinc-700">•</span>
                    <span className="text-lg font-semibold text-red-600 dark:text-red-400 tabular-nums">
                      {suspendedOrgs}
                    </span>
                    <span className="text-xs text-zinc-400">susp.</span>
                  </>
                )}
              </div>
            </div>
            <div className="w-10 h-10 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
              <ShieldCheck className="w-5 h-5" />
            </div>
          </div>

          <div className="p-4 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-xs flex items-center justify-between animate-card-enter stagger-3">
            <div>
              <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Pending Approvals</p>
              <div className="flex items-baseline gap-2 mt-1">
                <span
                  className={`text-2xl font-bold tabular-nums ${
                    pendingOrgs > 0
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-zinc-900 dark:text-zinc-100'
                  }`}
                >
                  {pendingOrgs}
                </span>
                <span className="text-xs text-zinc-400">
                  gate: {platformSettings?.signupMode ?? 'open'}
                </span>
              </div>
            </div>
            <div className="w-10 h-10 rounded-lg bg-amber-50 dark:bg-amber-950/50 flex items-center justify-center text-amber-600 dark:text-amber-400">
              <Clock className="w-5 h-5" />
            </div>
          </div>

          <div className="p-4 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-xs flex items-center justify-between animate-card-enter stagger-4">
            <div>
              <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Total Active Staff</p>
              <p className="text-2xl font-bold text-zinc-900 dark:text-zinc-100 mt-1 tabular-nums">
                {totalActiveStaff}
              </p>
            </div>
            <div className="w-10 h-10 rounded-lg bg-sky-50 dark:bg-sky-950/50 flex items-center justify-center text-sky-600 dark:text-sky-400">
              <Users className="w-5 h-5" />
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 dark:border-zinc-800 pb-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTab('organizations')}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-medium transition-colors ${
                activeTab === 'organizations'
                  ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>Organizations Directory</span>
              {pendingOrgs > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-amber-500 text-white">
                  {pendingOrgs}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('controls')}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-medium transition-colors ${
                activeTab === 'controls'
                  ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Platform Controls & Banner</span>
              {platformSettings?.announcementEnabled && (
                <span className="w-2 h-2 rounded-full bg-emerald-500" title="Global banner active" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('audit')}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-medium transition-colors ${
                activeTab === 'audit'
                  ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>Security Audit Log</span>
            </button>
          </div>

          {activeTab === 'organizations' && (
            <Button
              variant="primary"
              size="sm"
              icon={<Plus className="w-4 h-4" />}
              onClick={() => {
                setCreateError(null);
                setCreateDrawerOpen(true);
              }}
            >
              Create Organization
            </Button>
          )}
        </div>

        {/* ===================================================================== */}
        {/* TAB 1: ORGANIZATIONS DIRECTORY */}
        {/* ===================================================================== */}
        {activeTab === 'organizations' && (
          <div key="tab-orgs" className="bg-white dark:bg-zinc-900 rounded-lg border border-zinc-200 dark:border-zinc-800 shadow-xs animate-page-enter">
            {/* Search and Filters bar */}
            <div className="p-4 border-b border-zinc-100 dark:border-zinc-800 grid grid-cols-1 sm:grid-cols-3 gap-3 bg-zinc-50/50 dark:bg-zinc-900/50">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                <input
                  type="text"
                  placeholder="Search by name, slug or owner email..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 pl-9 pr-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-accent-600"
                />
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs text-zinc-500 font-medium shrink-0">Status:</span>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'all' | OrganizationStatus)}
                  className="w-full rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-accent-600"
                >
                  <option value="all">All Statuses</option>
                  <option value="active">Active</option>
                  <option value="pending">Pending Approval</option>
                  <option value="suspended">Suspended</option>
                </select>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs text-zinc-500 font-medium shrink-0">Plan:</span>
                <select
                  value={planFilter}
                  onChange={(e) => setPlanFilter(e.target.value as 'all' | OrganizationPlan)}
                  className="w-full rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-accent-600"
                >
                  <option value="all">All Plans</option>
                  <option value="free">Free</option>
                  <option value="pro">Pro</option>
                  <option value="enterprise">Enterprise</option>
                </select>
              </div>
            </div>

            {/* Table */}
            <div className="overflow-x-auto">
              {loading ? (
                <div className="p-6">
                  <TableSkeleton rows={5} cols={7} />
                </div>
              ) : filteredOrgs.length === 0 ? (
                <div className="text-center py-12 px-4">
                  <Building2 className="w-10 h-10 text-zinc-300 dark:text-zinc-700 mx-auto mb-3" />
                  <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">No organizations found</p>
                  <p className="text-xs text-zinc-400 mt-1">Try adjusting your search query or filters.</p>
                </div>
              ) : (
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/80 text-zinc-500 dark:text-zinc-400 font-medium">
                      <th className="py-3 px-4">Organization & Slug</th>
                      <th className="py-3 px-4">Owner & Auth</th>
                      <th className="py-3 px-4">Plan</th>
                      <th className="py-3 px-4">Staff Usage</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Last Login</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                    {filteredOrgs.map((org) => {
                      const maxEmpStr = org.maxEmployees === null ? '∞' : String(org.maxEmployees);
                      const usagePercent =
                        org.maxEmployees === null
                          ? 0
                          : Math.min(100, Math.round((org.activeEmployeeCount / org.maxEmployees) * 100));

                      return (
                        <tr
                          key={org.id}
                          onClick={() => setDetailOrgId(org.id)}
                          className="hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40 transition-colors cursor-pointer"
                        >
                          <td className="py-3 px-4">
                            <div className="font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
                              <span>{org.name}</span>
                            </div>
                            <div className="text-[11px] text-zinc-400 font-mono mt-0.5">{org.slug}</div>
                          </td>

                          <td className="py-3 px-4">
                            <div className="font-medium text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5">
                              <span>{org.ownerName || '—'}</span>
                              {!org.ownerEmailVerified && (
                                <span
                                  className="px-1.5 py-0.2 rounded text-[10px] bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                                  title="Owner email not yet verified"
                                >
                                  unverified
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-zinc-400 font-mono">{org.ownerEmail || '—'}</div>
                          </td>

                          <td className="py-3 px-4">
                            <Badge
                              variant={
                                org.plan === 'enterprise'
                                  ? 'accent'
                                  : org.plan === 'pro'
                                  ? 'info'
                                  : 'neutral'
                              }
                            >
                              {org.plan.toUpperCase()}
                            </Badge>
                          </td>

                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2">
                              <span className="font-mono tabular-nums">
                                {org.activeEmployeeCount} / {maxEmpStr}
                              </span>
                            </div>
                            {org.maxEmployees !== null && (
                              <div className="w-24 h-1.5 bg-zinc-200 dark:bg-zinc-800 rounded-full mt-1 overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    usagePercent > 90
                                      ? 'bg-red-500'
                                      : usagePercent > 75
                                      ? 'bg-amber-500'
                                      : 'bg-accent-600'
                                  }`}
                                  style={{ width: `${usagePercent}%` }}
                                />
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-4">
                            <Badge
                              variant={
                                org.status === 'active'
                                  ? 'success'
                                  : org.status === 'pending'
                                  ? 'warning'
                                  : 'danger'
                              }
                            >
                              {org.status}
                            </Badge>
                          </td>

                          <td className="py-3 px-4 font-mono text-zinc-500 dark:text-zinc-400">
                            {org.lastLoginAt ? org.lastLoginAt.slice(0, 10) : 'Never'}
                          </td>

                          <td
                            className="py-3 px-4 text-right relative"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-1.5">
                              {org.status === 'pending' && (
                                <Button
                                  variant="primary"
                                  size="sm"
                                  loading={actionLoading}
                                  onClick={() => handleQuickApprove(org)}
                                >
                                  Approve
                                </Button>
                              )}

                              <Button
                                variant="ghost"
                                size="sm"
                                data-org-action-btn="true"
                                className="p-1 h-7 w-7"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (activeMenuOrgId === org.id) {
                                    setActiveMenuOrgId(null);
                                    setMenuPos(null);
                                  } else {
                                    const rect = e.currentTarget.getBoundingClientRect();
                                    const spaceBelow = window.innerHeight - rect.bottom;
                                    const openUpwards = spaceBelow < 230;
                                    setMenuPos({
                                      ...(openUpwards
                                        ? { bottom: window.innerHeight - rect.top + 4 }
                                        : { top: rect.bottom + 4 }),
                                      right: window.innerWidth - rect.right,
                                    });
                                    setActiveMenuOrgId(org.id);
                                  }
                                }}
                                aria-label="Row actions"
                              >
                                <MoreVertical className="w-4 h-4" />
                              </Button>

                              {activeMenuOrgId === org.id &&
                                menuPos &&
                                createPortal(
                                  <div
                                    ref={menuRef}
                                    style={{
                                      position: 'fixed',
                                      ...(menuPos.top !== undefined ? { top: `${menuPos.top}px` } : {}),
                                      ...(menuPos.bottom !== undefined
                                        ? { bottom: `${menuPos.bottom}px` }
                                        : {}),
                                      right: `${menuPos.right}px`,
                                      zIndex: 50,
                                    }}
                                    className="w-52 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-pop py-1 text-left"
                                  >
                                    <button
                                      className="w-full px-3 py-1.5 text-xs text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-2"
                                      onClick={() => {
                                        setActiveMenuOrgId(null);
                                        setMenuPos(null);
                                        setDetailOrgId(org.id);
                                      }}
                                    >
                                      <Eye className="w-3.5 h-3.5 text-accent-500" />
                                      <span>Inspect Health & Details</span>
                                    </button>

                                    <button
                                      className="w-full px-3 py-1.5 text-xs text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-2"
                                      onClick={() => {
                                        setMenuPos(null);
                                        handleOpenEdit(org);
                                      }}
                                    >
                                      <Building2 className="w-3.5 h-3.5 text-zinc-400" />
                                      <span>Edit Plan & Limits</span>
                                    </button>

                                    <button
                                      className="w-full px-3 py-1.5 text-xs text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-2"
                                      onClick={() => openResetPasswordModal(org)}
                                    >
                                      <Key className="w-3.5 h-3.5 text-sky-500" />
                                      <span>Reset Owner Password</span>
                                    </button>

                                    <button
                                      className="w-full px-3 py-1.5 text-xs text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-2"
                                      onClick={() => {
                                        setSuspendTarget(org);
                                        setActiveMenuOrgId(null);
                                        setMenuPos(null);
                                      }}
                                    >
                                      <Ban className="w-3.5 h-3.5 text-amber-500" />
                                      <span>
                                        {org.status === 'active'
                                          ? 'Suspend Organization'
                                          : 'Activate Organization'}
                                      </span>
                                    </button>

                                    <div className="border-t border-zinc-100 dark:border-zinc-800 my-1" />

                                    <button
                                      className="w-full px-3 py-1.5 text-xs text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center gap-2"
                                      onClick={() => {
                                        setDeleteTarget(org);
                                        setDeleteConfirmName('');
                                        setActiveMenuOrgId(null);
                                        setMenuPos(null);
                                      }}
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                      <span>Delete Organization</span>
                                    </button>
                                  </div>,
                                  document.body,
                                )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* ===================================================================== */}
        {/* TAB 2: PLATFORM CONTROLS & GLOBAL BANNER */}
        {/* ===================================================================== */}
        {activeTab === 'controls' && (
          <form key="tab-controls" onSubmit={handleSavePlatformSettings} className="space-y-6 animate-page-enter">
            {/* Signup Gate & Verification Controls */}
            <div className="bg-white dark:bg-zinc-900 rounded-lg border border-zinc-200 dark:border-zinc-800 p-5 shadow-xs space-y-5">
              <div>
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-accent-600" />
                  <span>Public Registration & Verification Gate</span>
                </h2>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Control how new businesses onboard onto your Staff Portal platform
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {(
                  [
                    {
                      mode: 'open' as SignupMode,
                      title: 'Open Self-Signup',
                      desc: 'New businesses can register and launch their isolated workspace immediately.',
                    },
                    {
                      mode: 'approval' as SignupMode,
                      title: 'Approval Required',
                      desc: 'New registrations enter "pending" status until you approve them here.',
                    },
                    {
                      mode: 'closed' as SignupMode,
                      title: 'Closed (Invite-Only)',
                      desc: 'Disables public signup. Only Super Admin can provision new organizations.',
                    },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.mode}
                    type="button"
                    onClick={() => setSignupMode(opt.mode)}
                    className={`p-3.5 rounded-lg border text-left transition-colors ${
                      signupMode === opt.mode
                        ? 'border-accent-600 bg-accent-50/50 dark:bg-accent-950/30 ring-1 ring-accent-600'
                        : 'border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      <span>{opt.title}</span>
                      {signupMode === opt.mode && <Check className="w-4 h-4 text-accent-600" />}
                    </div>
                    <p className="text-[11px] text-zinc-500 mt-1 leading-relaxed">{opt.desc}</p>
                  </button>
                ))}
              </div>

              <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={requireEmailVerif}
                      onChange={(e) => setRequireEmailVerif(e.target.checked)}
                      className="rounded border-zinc-300 text-accent-600 focus:ring-accent-600"
                    />
                    <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      Require 6-digit Email OTP Verification on new sign-ups
                    </span>
                  </label>
                  <p className="text-[11px] text-zinc-500 mt-1 ml-6">
                    Blocks workspace access for newly registered accounts until their 6-digit email code is confirmed.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <Badge
                    variant={
                      platformSettings?.emailProvider === 'console' ? 'warning' : 'success'
                    }
                  >
                    Mailer: {(platformSettings?.emailProvider ?? 'console').toUpperCase()}
                  </Badge>
                  <Badge
                    variant={platformSettings?.googleOAuthConfigured ? 'success' : 'neutral'}
                  >
                    Google OAuth: {platformSettings?.googleOAuthConfigured ? 'READY' : 'ENV NOT SET'}
                  </Badge>
                </div>
              </div>
            </div>

            {/* Global Announcement / Maintenance Banner */}
            <div className="bg-white dark:bg-zinc-900 rounded-lg border border-zinc-200 dark:border-zinc-800 p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                    <Megaphone className="w-4 h-4 text-accent-600" />
                    <span>Global Announcement & Maintenance Banner</span>
                  </h2>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    Broadcast an instant notice at the top of every logged-in organization workspace
                  </p>
                </div>

                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bannerEnabled}
                    onChange={(e) => setBannerEnabled(e.target.checked)}
                    className="rounded border-zinc-300 text-accent-600 focus:ring-accent-600"
                  />
                  <span className="text-xs font-semibold">Banner Active</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Severity Level
                  </label>
                  <select
                    value={bannerLevel}
                    onChange={(e) => setBannerLevel(e.target.value as AnnouncementLevel)}
                    className="w-full rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs"
                  >
                    <option value="info">Info (Dismissible)</option>
                    <option value="warning">Warning (Dismissible)</option>
                    <option value="critical">Critical / Maintenance (Pinned)</option>
                  </select>
                </div>

                <div className="sm:col-span-3">
                  <Input
                    label="Announcement Message"
                    value={bannerMessage}
                    onChange={(e) => setBannerMessage(e.target.value)}
                    placeholder="e.g. Scheduled database maintenance Sunday 11:00 PM – 11:30 PM NPT."
                  />
                </div>
              </div>

              {bannerMessage.trim() && (
                <div className="pt-2">
                  <p className="text-[11px] text-zinc-400 mb-1">Live Preview:</p>
                  <div
                    className={`px-3.5 py-2 rounded text-xs font-medium border ${
                      bannerLevel === 'critical'
                        ? 'bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200'
                        : bannerLevel === 'warning'
                        ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800 text-amber-950 dark:text-amber-200'
                        : 'bg-sky-50 dark:bg-sky-950/60 border-sky-200 dark:border-sky-800 text-sky-900 dark:text-sky-200'
                    }`}
                  >
                    {bannerMessage}
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end">
              <Button variant="primary" type="submit" loading={savingPlatform}>
                Save Platform Controls
              </Button>
            </div>
          </form>
        )}

        {/* ===================================================================== */}
        {/* TAB 3: SUPER ADMIN AUDIT LOG */}
        {/* ===================================================================== */}
        {activeTab === 'audit' && (
          <div key="tab-audit" className="bg-white dark:bg-zinc-900 rounded-lg border border-zinc-200 dark:border-zinc-800 shadow-xs animate-page-enter">
            <div className="p-4 border-b border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                <input
                  type="text"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Filter by action, organization, or actor email..."
                  className="w-full rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 pl-9 pr-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-accent-600"
                />
              </div>

              <Button
                variant="outline"
                size="sm"
                loading={auditLoading}
                icon={<RefreshCw className="w-3.5 h-3.5" />}
                onClick={() => loadAuditLogs()}
              >
                Refresh Log
              </Button>
            </div>

            <div className="overflow-x-auto">
              {auditLoading ? (
                <div className="p-6">
                  <TableSkeleton rows={6} cols={5} />
                </div>
              ) : filteredAuditLogs.length === 0 ? (
                <div className="text-center py-12 px-4 text-xs text-zinc-500">
                  No audit events recorded yet.
                </div>
              ) : (
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/80 text-zinc-500 dark:text-zinc-400 font-medium">
                      <th className="py-2.5 px-4">Timestamp</th>
                      <th className="py-2.5 px-4">Action</th>
                      <th className="py-2.5 px-4">Target Organization</th>
                      <th className="py-2.5 px-4">Actor</th>
                      <th className="py-2.5 px-4">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                    {filteredAuditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-zinc-50/60 dark:hover:bg-zinc-800/30">
                        <td className="py-2.5 px-4 font-mono text-[11px] text-zinc-500 whitespace-nowrap">
                          {formatTimestamp(log.createdAt)}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200">
                            {log.action}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 font-medium">
                          {log.targetOrgName || 'Platform'}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[11px] text-zinc-500">
                          <div>{log.actorEmail}</div>
                          {log.ipAddress && (
                            <div className="text-[10px] text-zinc-400">{log.ipAddress}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-[11px] text-zinc-500 max-w-md truncate">
                          {formatAuditDetails(log.details)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}
      </main>

      {/* ===================================================================== */}
      {/* 1. CREATE ORGANIZATION DRAWER (FIXED FORM SUBMIT + INLINE ERRORS) */}
      {/* ===================================================================== */}
      <Drawer
        open={createDrawerOpen}
        onClose={() => setCreateDrawerOpen(false)}
        title="Create New Organization"
        description="Provision an isolated business workspace with owner credentials and plan limits"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setCreateDrawerOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              type="submit"
              form="create-org-form"
              loading={actionLoading}
            >
              Create Organization
            </Button>
          </>
        }
      >
        <form id="create-org-form" onSubmit={handleCreateOrg} className="space-y-4">
          {createError && (
            <div className="p-3 rounded bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-300">
              {createError}
            </div>
          )}

          <Input
            label="Business Name"
            required
            value={newBizName}
            onChange={(e) => setNewBizName(e.target.value)}
            placeholder="Everest Café & Restaurant"
          />

          <Input
            label="Owner Full Name"
            required
            value={newOwnerName}
            onChange={(e) => setNewOwnerName(e.target.value)}
            placeholder="Bimal Shrestha"
          />

          <Input
            label="Owner Work Email"
            type="email"
            required
            value={newOwnerEmail}
            onChange={(e) => setNewOwnerEmail(e.target.value)}
            placeholder="bimal@everestcafe.com"
          />

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Owner Initial Password <span className="text-red-500">*</span>
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setNewOwnerPassword(generateClientRandomPassword());
                    setNewShowPwd(true);
                  }}
                  className="text-[11px] font-medium text-accent-600 dark:text-accent-400 hover:underline inline-flex items-center gap-1"
                >
                  <Sparkles className="w-3 h-3" /> Generate
                </button>
                <button
                  type="button"
                  onClick={() => setNewShowPwd((v) => !v)}
                  className="text-[11px] text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                >
                  {newShowPwd ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>
            <Input
              type={newShowPwd ? 'text' : 'password'}
              required
              minLength={8}
              value={newOwnerPassword}
              onChange={(e) => setNewOwnerPassword(e.target.value)}
              placeholder="Minimum 8 characters"
            />
            <PasswordStrengthBar password={newOwnerPassword} />
          </div>

          <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={newMustChangePwd}
              onChange={(e) => setNewMustChangePwd(e.target.checked)}
              className="rounded border-zinc-300 text-accent-600 focus:ring-accent-600"
            />
            <span>Require owner to set a new password on first sign-in</span>
          </label>

          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              Subscription Plan
            </label>
            <select
              value={newPlan}
              onChange={(e) => {
                const p = e.target.value as OrganizationPlan;
                setNewPlan(p);
                if (p === 'free') {
                  setUnlimitedEmp(false);
                  setNewMaxEmp('10');
                } else if (p === 'pro') {
                  setUnlimitedEmp(false);
                  setNewMaxEmp('50');
                } else {
                  setUnlimitedEmp(true);
                }
              }}
              className="w-full rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
            >
              <option value="free">Free (Default limit: 10 staff)</option>
              <option value="pro">Pro (Default limit: 50 staff)</option>
              <option value="enterprise">Enterprise (Custom or Unlimited)</option>
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Max Employees Limit
              </label>
              <label className="flex items-center gap-1.5 text-xs text-zinc-500 cursor-pointer">
                <input
                  type="checkbox"
                  checked={unlimitedEmp}
                  onChange={(e) => setUnlimitedEmp(e.target.checked)}
                  className="rounded border-zinc-300 text-accent-600 focus:ring-accent-600"
                />
                <span>Unlimited</span>
              </label>
            </div>
            {!unlimitedEmp && (
              <Input
                type="number"
                min="1"
                required
                value={newMaxEmp}
                onChange={(e) => setNewMaxEmp(e.target.value)}
              />
            )}
          </div>
        </form>
      </Drawer>

      {/* ===================================================================== */}
      {/* 2. ORG HEALTH & DETAILS DRAWER */}
      {/* ===================================================================== */}
      <Drawer
        open={Boolean(detailOrgId)}
        onClose={() => setDetailOrgId(null)}
        title={detailData ? detailData.name : 'Organization Health & Details'}
        description={detailData ? `Slug: ${detailData.slug} • ID: ${detailData.id}` : 'Loading metrics…'}
        width="xl"
        footer={
          detailData ? (
            <div className="flex flex-wrap items-center justify-between w-full gap-2">
              <Button
                variant="destructive"
                size="sm"
                icon={<Trash2 className="w-3.5 h-3.5" />}
                onClick={() => {
                  setDeleteTarget(detailData);
                  setDeleteConfirmName('');
                }}
              >
                Delete
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  icon={<Key className="w-3.5 h-3.5" />}
                  onClick={() => openResetPasswordModal(detailData)}
                >
                  Reset Password
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => handleOpenEdit(detailData)}
                >
                  Edit Plan & Limits
                </Button>
              </div>
            </div>
          ) : undefined
        }
      >
        {detailLoading || !detailData ? (
          <TableSkeleton rows={6} cols={2} />
        ) : (
          <div className="space-y-5 text-xs">
            {/* Pending approval banner inside drawer */}
            {detailData.status === 'pending' && (
              <div className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 flex items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-amber-900 dark:text-amber-200">
                    Pending Administrator Approval
                  </p>
                  <p className="text-[11px] text-amber-800/80 dark:text-amber-300/80 mt-0.5">
                    Approve this organization to unlock their Staff Portal dashboard.
                  </p>
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  loading={actionLoading}
                  onClick={() => handleQuickApprove(detailData)}
                >
                  Approve Now
                </Button>
              </div>
            )}

            {/* Status & Plan overview */}
            <div className="grid grid-cols-3 gap-3">
              <div className="p-3 rounded border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950">
                <p className="text-[11px] text-zinc-500">Status</p>
                <div className="mt-1">
                  <Badge
                    variant={
                      detailData.status === 'active'
                        ? 'success'
                        : detailData.status === 'pending'
                        ? 'warning'
                        : 'danger'
                    }
                  >
                    {detailData.status}
                  </Badge>
                </div>
              </div>

              <div className="p-3 rounded border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950">
                <p className="text-[11px] text-zinc-500">Plan & Cap</p>
                <p className="font-semibold text-sm mt-1">
                  {detailData.plan.toUpperCase()} ({detailData.activeEmployeeCount} /{' '}
                  {detailData.maxEmployees ?? '∞'})
                </p>
              </div>

              <div className="p-3 rounded border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950">
                <p className="text-[11px] text-zinc-500">Created</p>
                <p className="font-mono mt-1">{detailData.createdAt.slice(0, 10)}</p>
              </div>
            </div>

            {/* Owner Security Profile */}
            <div className="p-4 rounded-lg border border-zinc-200 dark:border-zinc-800 space-y-3">
              <h4 className="font-semibold text-zinc-900 dark:text-zinc-100">
                Owner Security & Sessions
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <p className="text-[11px] text-zinc-500">Owner</p>
                  <p className="font-medium">{detailData.ownerName || '—'}</p>
                  <p className="font-mono text-[11px] text-zinc-500">{detailData.ownerEmail || '—'}</p>
                </div>
                <div>
                  <p className="text-[11px] text-zinc-500">Last Sign-In</p>
                  <p className="font-mono">{formatTimestamp(detailData.lastLoginAt)}</p>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    Provider: <span className="font-semibold uppercase">{detailData.ownerAuthProvider}</span>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                <div className="flex flex-wrap items-center gap-2">
                  {detailData.ownerEmailVerified ? (
                    <Badge variant="success">Email Verified</Badge>
                  ) : (
                    <>
                      <Badge variant="warning">Email Unverified</Badge>
                      <Button
                        variant="outline"
                        size="sm"
                        icon={<MailCheck className="w-3.5 h-3.5" />}
                        loading={actionLoading}
                        onClick={() => handleVerifyOwnerEmail(detailData.id, detailData.name)}
                      >
                        Mark Verified
                      </Button>
                    </>
                  )}

                  {detailData.ownerMustChangePassword && (
                    <Badge variant="info">Temp Password Active</Badge>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] text-zinc-500">
                    {detailData.activeSessionCount} active session(s)
                  </span>
                  {detailData.activeSessionCount > 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      icon={<RevokeIcon className="w-3.5 h-3.5" />}
                      loading={actionLoading}
                      onClick={() => handleRevokeSessions(detailData.id, detailData.name)}
                    >
                      Force Sign Out
                    </Button>
                  )}
                </div>
              </div>
            </div>

            {/* Workspace Usage & Payroll Health */}
            <div className="p-4 rounded-lg border border-zinc-200 dark:border-zinc-800 space-y-3">
              <h4 className="font-semibold text-zinc-900 dark:text-zinc-100">
                Workspace Usage & Payroll Health
              </h4>
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                  <p className="text-[11px] text-zinc-500">Employees</p>
                  <p className="text-sm font-bold mt-0.5 tabular-nums">
                    {detailData.activeEmployeeCount} active
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    {detailData.archivedEmployeeCount} archived
                  </p>
                </div>

                <div className="p-3 rounded bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                  <p className="text-[11px] text-zinc-500">Attendance Logs</p>
                  <p className="text-sm font-bold mt-0.5 tabular-nums">
                    {detailData.attendanceRecordCount.toLocaleString()}
                  </p>
                  <p className="text-[11px] text-zinc-400 font-mono">
                    Latest: {detailData.lastAttendanceDate || '—'}
                  </p>
                </div>

                <div className="p-3 rounded bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                  <p className="text-[11px] text-zinc-500">Unrecovered Advances</p>
                  <p className="text-sm font-bold mt-0.5 tabular-nums">
                    {formatNprFromPaisa(detailData.unrecoveredAdvancePaisa)}
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    {detailData.activeAdvanceCount} active ({detailData.pendingAdvanceCount} pending)
                  </p>
                </div>

                <div className="p-3 rounded bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                  <p className="text-[11px] text-zinc-500">Finalized Payrolls</p>
                  <p className="text-sm font-bold mt-0.5 tabular-nums">
                    {detailData.finalizedPayrollCount} month(s)
                  </p>
                  <p className="text-[11px] text-zinc-400 font-mono">
                    Latest: {detailData.lastFinalizedMonth || '—'}
                  </p>
                </div>
              </div>
            </div>

            {/* Recent Audit Events for this Org */}
            <div className="space-y-2">
              <h4 className="font-semibold text-zinc-900 dark:text-zinc-100">
                Recent Audit Trail
              </h4>
              {detailAuditLogs.length === 0 ? (
                <p className="text-[11px] text-zinc-500">No audit entries recorded for this organization yet.</p>
              ) : (
                <div className="divide-y divide-zinc-100 dark:divide-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-lg">
                  {detailAuditLogs.map((log) => (
                    <div key={log.id} className="px-3 py-2 flex items-center justify-between gap-2">
                      <div>
                        <span className="font-mono text-[11px] font-semibold">{log.action}</span>
                        <p className="text-[11px] text-zinc-500">{formatAuditDetails(log.details)}</p>
                      </div>
                      <span className="font-mono text-[10px] text-zinc-400 shrink-0">
                        {formatTimestamp(log.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Drawer>

      {/* ===================================================================== */}
      {/* 3. EDIT PLAN & LIMITS MODAL */}
      {/* ===================================================================== */}
      <Dialog
        open={Boolean(editOrgModal)}
        onClose={() => setEditOrgModal(null)}
        title="Edit Organization, Plan & Limits"
        description={editOrgModal ? `Updating ${editOrgModal.name}` : ''}
        confirmLabel="Save Changes"
        confirmVariant="primary"
        loading={actionLoading}
        onConfirm={() => {
          const fakeEvent = { preventDefault: () => {} } as React.FormEvent;
          void handleUpdateOrg(fakeEvent);
        }}
      >
        <form onSubmit={handleUpdateOrg} className="space-y-4">
          {editError && (
            <div className="p-2.5 rounded bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-300">
              {editError}
            </div>
          )}

          <Input
            label="Organization Name"
            required
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
          />

          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              Status
            </label>
            <select
              value={editStatus}
              onChange={(e) => setEditStatus(e.target.value as OrganizationStatus)}
              className="w-full rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
            >
              <option value="active">Active</option>
              <option value="pending">Pending Approval</option>
              <option value="suspended">Suspended (Blocks access immediately)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              Plan
            </label>
            <select
              value={editPlan}
              onChange={(e) => setEditPlan(e.target.value as OrganizationPlan)}
              className="w-full rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
            >
              <option value="free">Free</option>
              <option value="pro">Pro</option>
              <option value="enterprise">Enterprise</option>
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Max Employees
              </label>
              <label className="flex items-center gap-1.5 text-xs text-zinc-500 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editUnlimited}
                  onChange={(e) => setEditUnlimited(e.target.checked)}
                  className="rounded border-zinc-300 text-accent-600 focus:ring-accent-600"
                />
                <span>Unlimited</span>
              </label>
            </div>
            {!editUnlimited && (
              <Input
                type="number"
                min="1"
                value={editMaxEmp}
                onChange={(e) => setEditMaxEmp(e.target.value)}
              />
            )}
          </div>
        </form>
      </Dialog>

      {/* ===================================================================== */}
      {/* 4. SUSPEND / ACTIVATE CONFIRMATION DIALOG */}
      {/* ===================================================================== */}
      <Dialog
        open={Boolean(suspendTarget)}
        onClose={() => setSuspendTarget(null)}
        title={
          suspendTarget?.status === 'active'
            ? 'Suspend Organization?'
            : 'Activate Organization?'
        }
        description={
          suspendTarget
            ? suspendTarget.status === 'active'
              ? `Suspending "${suspendTarget.name}" will immediately terminate all active sessions and block portal access without deleting data.`
              : `Activating "${suspendTarget.name}" will grant full access for their owner and workspace.`
            : ''
        }
        confirmLabel={
          suspendTarget?.status === 'active' ? 'Suspend Organization' : 'Activate Organization'
        }
        confirmVariant={suspendTarget?.status === 'active' ? 'destructive' : 'primary'}
        loading={actionLoading}
        onConfirm={handleToggleSuspend}
      />

      {/* ===================================================================== */}
      {/* 5. RESET OWNER PASSWORD MODAL (AUTO-GENERATE OR CUSTOM PASSWORD) */}
      {/* ===================================================================== */}
      <Dialog
        open={Boolean(resetPwdTarget)}
        onClose={() => {
          setResetPwdTarget(null);
          setAppliedPassword('');
          setCopiedPwd(false);
          setResetError(null);
        }}
        title="Reset Owner Password"
        description={
          resetPwdTarget
            ? `Reset password for ${resetPwdTarget.ownerName || 'Owner'} (${
                resetPwdTarget.ownerEmail || resetPwdTarget.name
              }). All active sessions will be signed out.`
            : ''
        }
        confirmLabel={
          appliedPassword
            ? 'Done'
            : resetMode === 'generate'
            ? 'Generate & Reset Password'
            : 'Save Custom Password'
        }
        confirmVariant="primary"
        loading={actionLoading}
        onConfirm={() => {
          if (!appliedPassword) {
            void handleResetPassword();
          } else {
            setResetPwdTarget(null);
            setAppliedPassword('');
          }
        }}
      >
        {appliedPassword ? (
          <div className="space-y-3">
            <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" /> Password updated! Share this password securely with the owner:
            </p>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={appliedPassword}
                className="w-full font-mono text-sm bg-zinc-100 dark:bg-zinc-800 px-3 py-2 rounded border border-zinc-300 dark:border-zinc-700"
              />
              <Button
                variant="outline"
                size="sm"
                icon={
                  copiedPwd ? (
                    <Check className="w-4 h-4 text-emerald-500" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )
                }
                onClick={() => {
                  void navigator.clipboard.writeText(appliedPassword);
                  setCopiedPwd(true);
                  setTimeout(() => setCopiedPwd(false), 2000);
                }}
              >
                {copiedPwd ? 'Copied' : 'Copy'}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Segmented toggle: Auto-Generate vs Custom */}
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-xs">
              <button
                type="button"
                onClick={() => {
                  setResetMode('generate');
                  setResetError(null);
                }}
                className={`py-1.5 px-2.5 rounded font-medium transition-colors ${
                  resetMode === 'generate'
                    ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                    : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                }`}
              >
                Auto-Generate Random
              </button>
              <button
                type="button"
                onClick={() => {
                  setResetMode('custom');
                  setResetError(null);
                }}
                className={`py-1.5 px-2.5 rounded font-medium transition-colors ${
                  resetMode === 'custom'
                    ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                    : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                }`}
              >
                Set Custom Password
              </button>
            </div>

            {resetError && (
              <div className="p-2.5 rounded bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-300">
                {resetError}
              </div>
            )}

            {resetMode === 'generate' ? (
              <p className="text-xs text-zinc-500">
                Generates a cryptographically random 12-character password containing upper/lowercase letters, digits, and symbols.
              </p>
            ) : (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Custom Owner Password <span className="text-red-500">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowCustomResetPwd((v) => !v)}
                    className="text-[11px] text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                  >
                    {showCustomResetPwd ? 'Hide' : 'Show'}
                  </button>
                </div>
                <Input
                  type={showCustomResetPwd ? 'text' : 'password'}
                  required
                  autoFocus
                  value={customResetPwd}
                  onChange={(e) => setCustomResetPwd(e.target.value)}
                  placeholder="Enter custom password (min 8 chars)"
                />
                <PasswordStrengthBar password={customResetPwd} />
              </div>
            )}

            <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={resetMustChangePwd}
                onChange={(e) => setResetMustChangePwd(e.target.checked)}
                className="rounded border-zinc-300 text-accent-600 focus:ring-accent-600"
              />
              <span>Require owner to pick a new password on next sign-in</span>
            </label>
          </div>
        )}
      </Dialog>

      {/* ===================================================================== */}
      {/* 6. DELETE ORGANIZATION MODAL */}
      {/* ===================================================================== */}
      <Dialog
        open={Boolean(deleteTarget)}
        onClose={() => {
          setDeleteTarget(null);
          setDeleteConfirmName('');
        }}
        title="Delete Organization Permanently?"
        description={
          deleteTarget
            ? `WARNING: This action is irreversible. All staff records, attendance, advances, and payroll history for "${deleteTarget.name}" will be permanently destroyed. Type CONFIRM to proceed.`
            : ''
        }
        confirmLabel="Delete Permanently"
        confirmVariant="destructive"
        loading={actionLoading}
        onConfirm={handleDeleteOrg}
      >
        {deleteTarget && (
          <div className="space-y-3 mt-2">
            <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Type <span className="font-mono font-bold text-red-600">CONFIRM</span> to enable delete:
            </p>
            <input
              type="text"
              value={deleteConfirmName}
              onChange={(e) => setDeleteConfirmName(e.target.value)}
              placeholder="CONFIRM"
              autoFocus
              className="w-full rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-red-500"
            />
          </div>
        )}
      </Dialog>
    </div>
  );
};
