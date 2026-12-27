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
} from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Drawer } from '../components/ui/Drawer';
import { Dialog } from '../components/ui/Dialog';
import { Input } from '../components/ui/Input';
import { TableSkeleton } from '../components/ui/Skeleton';
import { useAuth } from '../hooks/useAuth';
import { useTheme } from '../hooks/useTheme';
import { useToast } from '../hooks/useToast';
import * as api from '../lib/api';
import type { SuperAdminOrganizationSummary, OrganizationPlan, OrganizationStatus } from '../types';

export const SuperAdminPage: React.FC = () => {
  const { user, logout } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const { success, error } = useToast();

  const [orgs, setOrgs] = useState<SuperAdminOrganizationSummary[]>([]);
  const [loading, setLoading] = useState(true);

  // Search & Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended'>('all');
  const [planFilter, setPlanFilter] = useState<'all' | 'free' | 'pro' | 'enterprise'>('all');

  // Drawer / Modals state
  const [createDrawerOpen, setCreateDrawerOpen] = useState(false);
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
  const [newPlan, setNewPlan] = useState<OrganizationPlan>('free');
  const [newMaxEmp, setNewMaxEmp] = useState<string>('10');
  const [unlimitedEmp, setUnlimitedEmp] = useState(false);

  // Edit form state
  const [editName, setEditName] = useState('');
  const [editStatus, setEditStatus] = useState<OrganizationStatus>('active');
  const [editPlan, setEditPlan] = useState<OrganizationPlan>('free');
  const [editMaxEmp, setEditMaxEmp] = useState<string>('10');
  const [editUnlimited, setEditUnlimited] = useState(false);

  // Reset password state
  const [tempPassword, setTempPassword] = useState('');
  const [copiedPwd, setCopiedPwd] = useState(false);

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

  useEffect(() => {
    loadOrganizations();
  }, [loadOrganizations]);

  // KPIs
  const totalOrgs = orgs.length;
  const activeOrgs = orgs.filter((o) => o.status === 'active').length;
  const suspendedOrgs = orgs.filter((o) => o.status === 'suspended').length;
  const totalActiveStaff = orgs.reduce((sum, o) => sum + (o.activeEmployeeCount || 0), 0);

  // Filtered orgs
  const filteredOrgs = orgs.filter((o) => {
    const matchesSearch =
      o.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      o.slug.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (o.ownerEmail && o.ownerEmail.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (o.ownerName && o.ownerName.toLowerCase().includes(searchQuery.toLowerCase()));

    const matchesStatus = statusFilter === 'all' || o.status === statusFilter;
    const matchesPlan = planFilter === 'all' || o.plan === planFilter;

    return matchesSearch && matchesStatus && matchesPlan;
  });

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionLoading(true);
    try {
      const maxEmployees = unlimitedEmp ? null : parseInt(newMaxEmp, 10) || 10;
      await api.createSuperAdminOrganization({
        businessName: newBizName,
        ownerName: newOwnerName,
        ownerEmail: newOwnerEmail,
        ownerPassword: newOwnerPassword,
        plan: newPlan,
        maxEmployees,
      });
      success(`Successfully created organization "${newBizName}"`);
      setCreateDrawerOpen(false);
      setNewBizName('');
      setNewOwnerName('');
      setNewOwnerEmail('');
      setNewOwnerPassword('');
      setNewPlan('free');
      setNewMaxEmp('10');
      setUnlimitedEmp(false);
      await loadOrganizations();
    } catch (err) {
      if (err instanceof Error) error(err.message);
      else error('Failed to create organization.');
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
    setActiveMenuOrgId(null);
  };

  const handleUpdateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editOrgModal) return;
    setActionLoading(true);
    try {
      const maxEmployees = editUnlimited ? null : parseInt(editMaxEmp, 10) || 10;
      await api.updateSuperAdminOrganization(editOrgModal.id, {
        name: editName,
        status: editStatus,
        plan: editPlan,
        maxEmployees,
      });
      success(`Updated organization "${editName}"`);
      setEditOrgModal(null);
      await loadOrganizations();
    } catch (err) {
      if (err instanceof Error) error(err.message);
      else error('Failed to update organization.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleToggleSuspend = async () => {
    if (!suspendTarget) return;
    setActionLoading(true);
    const newStatus = suspendTarget.status === 'active' ? 'suspended' : 'active';
    try {
      await api.updateSuperAdminOrganization(suspendTarget.id, {
        status: newStatus,
      });
      success(`Organization "${suspendTarget.name}" has been ${newStatus === 'suspended' ? 'suspended' : 'reactivated'}`);
      setSuspendTarget(null);
      await loadOrganizations();
    } catch (err) {
      if (err instanceof Error) error(err.message);
      else error('Failed to change organization status.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleResetPassword = async () => {
    if (!resetPwdTarget) return;
    setActionLoading(true);
    try {
      const randomPassword = Math.random().toString(36).slice(2, 10) + 'A1!';
      await api.resetSuperAdminOrgPassword(resetPwdTarget.id, { newPassword: randomPassword });
      setTempPassword(randomPassword);
      success(`Reset owner password for "${resetPwdTarget.name}"`);
      await loadOrganizations();
    } catch (err) {
      if (err instanceof Error) error(err.message);
      else error('Failed to reset password.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeleteOrg = async () => {
    if (!deleteTarget || deleteConfirmName !== deleteTarget.name) return;
    setActionLoading(true);
    try {
      await api.deleteSuperAdminOrganization(deleteTarget.id);
      success(`Permanently deleted organization "${deleteTarget.name}"`);
      setDeleteTarget(null);
      setDeleteConfirmName('');
      await loadOrganizations();
    } catch (err) {
      if (err instanceof Error) error(err.message);
      else error('Failed to delete organization.');
    } finally {
      setActionLoading(false);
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

          <Button
            variant="outline"
            size="sm"
            onClick={toggleTheme}
            aria-label="Toggle theme"
          >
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
        {/* 3 KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-4 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-xs flex items-center justify-between">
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

          <div className="p-4 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-xs flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Active / Suspended Orgs</p>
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
                    <span className="text-xs text-zinc-400">suspended</span>
                  </>
                )}
              </div>
            </div>
            <div className="w-10 h-10 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
              <ShieldCheck className="w-5 h-5" />
            </div>
          </div>

          <div className="p-4 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-xs flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Total Active Staff (All Orgs)</p>
              <p className="text-2xl font-bold text-zinc-900 dark:text-zinc-100 mt-1 tabular-nums">
                {totalActiveStaff}
              </p>
            </div>
            <div className="w-10 h-10 rounded-lg bg-sky-50 dark:bg-sky-950/50 flex items-center justify-center text-sky-600 dark:text-sky-400">
              <Users className="w-5 h-5" />
            </div>
          </div>
        </div>

        {/* Organizations Section Header & Controls */}
        <div className="bg-white dark:bg-zinc-900 rounded-lg border border-zinc-200 dark:border-zinc-800 shadow-xs">
          <div className="p-4 sm:p-5 border-b border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Organizations Directory
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Manage registered businesses, plans, employee caps, and access status
              </p>
            </div>

            <Button
              variant="primary"
              size="sm"
              icon={<Plus className="w-4 h-4" />}
              onClick={() => {
                setCreateDrawerOpen(true);
              }}
            >
              Create Organization
            </Button>
          </div>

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
                onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'suspended')}
                className="w-full rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-accent-600"
              >
                <option value="all">All Statuses</option>
                <option value="active">Active</option>
                <option value="suspended">Suspended</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs text-zinc-500 font-medium shrink-0">Plan:</span>
              <select
                value={planFilter}
                onChange={(e) => setPlanFilter(e.target.value as 'all' | 'free' | 'pro' | 'enterprise')}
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
                    <th className="py-3 px-4">Owner</th>
                    <th className="py-3 px-4">Plan</th>
                    <th className="py-3 px-4">Staff Usage</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Last Login</th>
                    <th className="py-3 px-4">Created Date</th>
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
                      <tr key={org.id} className="hover:bg-zinc-50/60 dark:hover:bg-zinc-800/40 transition-colors">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-zinc-900 dark:text-zinc-100">{org.name}</div>
                          <div className="text-[11px] text-zinc-400 font-mono mt-0.5">{org.slug}</div>
                        </td>

                        <td className="py-3 px-4">
                          <div className="font-medium text-zinc-800 dark:text-zinc-200">{org.ownerName || '—'}</div>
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
                                  usagePercent > 90 ? 'bg-red-500' : usagePercent > 75 ? 'bg-amber-500' : 'bg-accent-600'
                                }`}
                                style={{ width: `${usagePercent}%` }}
                              />
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-4">
                          <Badge variant={org.status === 'active' ? 'success' : 'danger'}>
                            {org.status}
                          </Badge>
                        </td>

                        <td className="py-3 px-4 font-mono text-zinc-500 dark:text-zinc-400">
                          {org.lastLoginAt ? org.lastLoginAt.slice(0, 10) : 'Never'}
                        </td>

                        <td className="py-3 px-4 font-mono text-zinc-500 dark:text-zinc-400">
                          {org.createdAt.slice(0, 10)}
                        </td>

                        <td className="py-3 px-4 text-right relative">
                          <div className="inline-block relative">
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
                                  const openUpwards = spaceBelow < 200;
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

                            {activeMenuOrgId === org.id && menuPos && createPortal(
                              <div
                                ref={menuRef}
                                style={{
                                  position: 'fixed',
                                  ...(menuPos.top !== undefined ? { top: `${menuPos.top}px` } : {}),
                                  ...(menuPos.bottom !== undefined ? { bottom: `${menuPos.bottom}px` } : {}),
                                  right: `${menuPos.right}px`,
                                  zIndex: 50,
                                }}
                                className="w-48 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-pop py-1 text-left"
                              >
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
                                  onClick={() => {
                                    setSuspendTarget(org);
                                    setActiveMenuOrgId(null);
                                    setMenuPos(null);
                                  }}
                                >
                                  <Ban className="w-3.5 h-3.5 text-amber-500" />
                                  <span>{org.status === 'active' ? 'Suspend Organization' : 'Reactivate Organization'}</span>
                                </button>

                                <button
                                  className="w-full px-3 py-1.5 text-xs text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-2"
                                  onClick={() => {
                                    setResetPwdTarget(org);
                                    setTempPassword('');
                                    setActiveMenuOrgId(null);
                                    setMenuPos(null);
                                  }}
                                >
                                  <Key className="w-3.5 h-3.5 text-sky-500" />
                                  <span>Reset Owner Password</span>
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
      </main>

      {/* 1. Create Organization Drawer */}
      <Drawer
        open={createDrawerOpen}
        onClose={() => setCreateDrawerOpen(false)}
        title="Create New Organization"
        description="Provision a new business tenant with initial owner credentials and plan limits"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setCreateDrawerOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" loading={actionLoading} onClick={handleCreateOrg}>
              Create Organization
            </Button>
          </>
        }
      >
        <form onSubmit={handleCreateOrg} className="space-y-4">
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

          <Input
            label="Owner Temporary Password"
            type="password"
            required
            value={newOwnerPassword}
            onChange={(e) => setNewOwnerPassword(e.target.value)}
            placeholder="Minimum 8 characters"
            helperText="Owner will use this password to sign in."
          />

          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              Subscription Plan
            </label>
            <select
              value={newPlan}
              onChange={(e) => {
                const p = e.target.value as OrganizationPlan;
                setNewPlan(p);
                if (p === 'free') setNewMaxEmp('10');
                else if (p === 'pro') setNewMaxEmp('50');
                else setNewMaxEmp('200');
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
                value={newMaxEmp}
                onChange={(e) => setNewMaxEmp(e.target.value)}
              />
            )}
          </div>
        </form>
      </Drawer>

      {/* 2. Edit Plan & Limits Modal */}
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
          handleUpdateOrg(fakeEvent);
        }}
      >
        <form onSubmit={handleUpdateOrg} className="space-y-4">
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

      {/* 3. Suspend / Reactivate Confirmation Dialog */}
      <Dialog
        open={Boolean(suspendTarget)}
        onClose={() => setSuspendTarget(null)}
        title={suspendTarget?.status === 'active' ? 'Suspend Organization?' : 'Reactivate Organization?'}
        description={
          suspendTarget
            ? suspendTarget.status === 'active'
              ? `Suspending "${suspendTarget.name}" will immediately log out all their active sessions and block portal access without deleting their data.`
              : `Reactivating "${suspendTarget.name}" will restore full access for their staff and owner.`
            : ''
        }
        confirmLabel={suspendTarget?.status === 'active' ? 'Suspend Organization' : 'Reactivate Organization'}
        confirmVariant={suspendTarget?.status === 'active' ? 'destructive' : 'primary'}
        loading={actionLoading}
        onConfirm={handleToggleSuspend}
      />

      {/* 4. Reset Owner Password Modal */}
      <Dialog
        open={Boolean(resetPwdTarget)}
        onClose={() => {
          setResetPwdTarget(null);
          setTempPassword('');
          setCopiedPwd(false);
        }}
        title="Reset Owner Password"
        description={resetPwdTarget ? `Generate a new temporary password for ${resetPwdTarget.ownerName} (${resetPwdTarget.name}). Active sessions will be revoked.` : ''}
        confirmLabel={tempPassword ? 'Done' : 'Generate New Password'}
        confirmVariant="primary"
        loading={actionLoading}
        onConfirm={() => {
          if (!tempPassword) {
            handleResetPassword();
          } else {
            setResetPwdTarget(null);
            setTempPassword('');
          }
        }}
      >
        {tempPassword ? (
          <div className="space-y-3">
            <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" /> Password successfully reset! Copy the temporary password below:
            </p>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={tempPassword}
                className="w-full font-mono text-sm bg-zinc-100 dark:bg-zinc-800 px-3 py-2 rounded border border-zinc-300 dark:border-zinc-700"
              />
              <Button
                variant="outline"
                size="sm"
                icon={copiedPwd ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                onClick={() => {
                  navigator.clipboard.writeText(tempPassword);
                  setCopiedPwd(true);
                  setTimeout(() => setCopiedPwd(false), 2000);
                }}
              >
                {copiedPwd ? 'Copied' : 'Copy'}
              </Button>
            </div>
          </div>
        ) : (
          <p className="text-xs text-zinc-500">
            Clicking below will generate a secure random temporary password and terminate any active sessions.
          </p>
        )}
      </Dialog>

      {/* 5. Delete Organization Modal */}
      <Dialog
        open={Boolean(deleteTarget)}
        onClose={() => {
          setDeleteTarget(null);
          setDeleteConfirmName('');
        }}
        title="Delete Organization Permanently?"
        description={
          deleteTarget
            ? `WARNING: This action is completely irreversible. All staff records, attendance, advances, and payroll history for "${deleteTarget.name}" will be permanently destroyed. Type the exact organization name to confirm.`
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
              Type <span className="font-mono font-bold text-red-600">{deleteTarget.name}</span> to enable delete:
            </p>
            <input
              type="text"
              value={deleteConfirmName}
              onChange={(e) => setDeleteConfirmName(e.target.value)}
              placeholder="Enter organization name"
              className="w-full rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-red-500"
            />
          </div>
        )}
      </Dialog>
    </div>
  );
};
