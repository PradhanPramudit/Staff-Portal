import React, { useState, useMemo, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Search,
  MoreVertical,
  Pencil,
  Trash2,
  CheckCircle,
  XCircle,
  AlertTriangle,
} from 'lucide-react';
import { advanceStatusBadge } from '../ui/Badge';
import { EmptyState } from '../ui/EmptyState';
import { formatPaisa } from '../../lib/money';
import { formatDisplayDate } from '../../lib/dates';
import type { Advance, Employee, Settings } from '../../types';

export interface AdvanceTableProps {
  advances: Advance[];
  employees: Employee[];
  allEmployees: Employee[]; // Includes archived employees for name lookup
  settings: Settings;
  onEdit: (advance: Advance) => void;
  onDelete: (advance: Advance) => void;
  onStatusChange: (advance: Advance, newStatus: Advance['status']) => void;
}

export const AdvanceTable: React.FC<AdvanceTableProps> = ({
  advances,
  allEmployees,
  settings,
  onEdit,
  onDelete,
  onStatusChange,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [employeeFilter, setEmployeeFilter] = useState<string>('all');
  const [openActionId, setOpenActionId] = useState<string | null>(null);
  const [menuPos, setMenuPos] = useState<{ top?: number; bottom?: number; right: number } | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  useEffect(() => {
    if (!openActionId) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        menuRef.current &&
        !menuRef.current.contains(e.target as Node) &&
        !(e.target as HTMLElement).closest('[data-action-btn]')
      ) {
        setOpenActionId(null);
        setMenuPos(null);
      }
    };
    const handleScroll = () => {
      setOpenActionId(null);
      setMenuPos(null);
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('scroll', handleScroll, true);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [openActionId]);

  // Combine active and archived employees for name lookup
  const allEmpMap = useMemo(() => {
    const map = new Map<string, Employee>();
    for (const e of allEmployees) {
      map.set(e.id, e);
    }
    return map;
  }, [allEmployees]);

  const filteredAdvances = useMemo(() => {
    return advances.filter((adv) => {
      if (statusFilter !== 'all' && adv.status !== statusFilter) return false;
      if (employeeFilter !== 'all' && adv.employeeId !== employeeFilter) return false;

      if (search.trim()) {
        const query = search.toLowerCase();
        const emp = allEmpMap.get(adv.employeeId);
        const nameMatch = emp?.fullName.toLowerCase().includes(query);
        const noteMatch = adv.note ? adv.note.toLowerCase().includes(query) : false;
        if (!nameMatch && !noteMatch) return false;
      }
      return true;
    });
  }, [advances, statusFilter, employeeFilter, search, allEmpMap]);

  return (
    <div className="space-y-3">
      {/* Filters Bar */}
      <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="Search by staff name or note..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 text-xs rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-accent-600 focus:border-accent-600"
          />
        </div>

        <div className="flex items-center gap-2">
          {/* Employee Filter */}
          <select
            value={employeeFilter}
            onChange={(e) => setEmployeeFilter(e.target.value)}
            className="text-xs px-2.5 py-1.5 rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-accent-600"
          >
            <option value="all">All Staff Members</option>
            {allEmployees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.fullName} {e.archivedAt ? '(Archived)' : ''}
              </option>
            ))}
          </select>

          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="text-xs px-2.5 py-1.5 rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-accent-600"
          >
            <option value="all">All Statuses</option>
            <option value="approved">Approved</option>
            <option value="pending">Pending</option>
            <option value="deducted">Deducted</option>
            <option value="rejected">Rejected</option>
          </select>
        </div>
      </div>

      {filteredAdvances.length === 0 ? (
        <EmptyState
          title="No salary advances found"
          description={
            search || statusFilter !== 'all' || employeeFilter !== 'all'
              ? 'Try adjusting your filters or search terms.'
              : 'Record a salary advance to get started.'
          }
        />
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden sm:block rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-zinc-50 dark:bg-zinc-950/80 border-b border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 font-medium">
                  <tr>
                    <th className="px-4 py-2.5">Staff Member</th>
                    <th className="px-4 py-2.5">Date Given</th>
                    <th className="px-4 py-2.5 text-right">Advance Amount</th>
                    <th className="px-4 py-2.5 text-right">Recovered</th>
                    <th className="px-4 py-2.5 text-right">Remaining Due</th>
                    <th className="px-4 py-2.5 text-center">Plan</th>
                    <th className="px-4 py-2.5 text-center">Status</th>
                    <th className="px-4 py-2.5">Remarks</th>
                    <th className="px-4 py-2.5 text-right w-16 sticky right-0 z-10 bg-zinc-50 dark:bg-zinc-950 border-l border-zinc-200 dark:border-zinc-800">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {filteredAdvances.map((adv) => {
                    const emp = allEmpMap.get(adv.employeeId);
                    const remaining = Math.max(0, adv.amount - (adv.recovered || 0));
                    const isArchived = emp?.archivedAt != null;

                    return (
                      <tr
                        key={adv.id}
                        className={`hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40 transition-colors group ${isArchived ? 'opacity-70' : ''}`}
                      >
                        <td className="px-4 py-3 font-medium text-zinc-900 dark:text-zinc-100">
                          <div>
                            <span>{emp?.fullName || 'Unknown'}</span>
                            {isArchived && <span className="ml-2 text-[10px] text-zinc-400">[Archived]</span>}
                          </div>
                          <div className="text-[11px] text-zinc-400 font-normal">
                            {emp?.department}
                          </div>
                        </td>

                        <td className="px-4 py-3 text-zinc-600 dark:text-zinc-300 font-mono">
                          {formatDisplayDate(adv.date)}
                        </td>

                        <td className="px-4 py-3 text-right font-mono font-medium text-zinc-900 dark:text-zinc-100 tabular-nums">
                          {formatPaisa(adv.amount, {
                            currencySymbol: settings.currencySymbol,
                            numberFormat: settings.numberFormat,
                          })}
                        </td>

                        <td className="px-4 py-3 text-right font-mono text-zinc-500 tabular-nums">
                          {formatPaisa(adv.recovered || 0, {
                            currencySymbol: settings.currencySymbol,
                            numberFormat: settings.numberFormat,
                          })}
                        </td>

                        <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                          <span
                            className={
                              remaining > 0
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-zinc-400'
                            }
                          >
                            {formatPaisa(remaining, {
                              currencySymbol: settings.currencySymbol,
                              numberFormat: settings.numberFormat,
                            })}
                          </span>
                        </td>

                        <td className="px-4 py-3 text-center text-zinc-600 dark:text-zinc-400 text-[11px]">
                          {adv.installments > 1 ? (
                            <span title={`Starts: ${adv.recoveryStartMonth}`}>
                              {adv.installments} mos
                            </span>
                          ) : (
                            <span>1 mo</span>
                          )}
                        </td>

                        <td className="px-4 py-3 text-center">
                          <div className="inline-flex items-center justify-center gap-1 flex-wrap">
                            {advanceStatusBadge(adv.status)}
                            {adv.overCap && (
                              <span
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300 dark:border-amber-700"
                                title="Exceeds configured salary advance cap"
                              >
                                <AlertTriangle className="w-2.5 h-2.5" />
                                Over-Cap
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="px-4 py-3 text-zinc-500 dark:text-zinc-400 max-w-xs truncate" title={adv.note}>
                          {adv.note || '—'}
                        </td>

                        {/* Action menu */}
                        <td className="px-4 py-3 text-right sticky right-0 z-10 bg-white dark:bg-zinc-900 border-l border-zinc-200 dark:border-zinc-800">
                          <div className="relative inline-block text-left">
                            <button
                              data-action-btn="true"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (openActionId === adv.id) {
                                  setOpenActionId(null);
                                  setMenuPos(null);
                                } else {
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  const spaceBelow = window.innerHeight - rect.bottom;
                                  const openUpwards = spaceBelow < 180;
                                  setMenuPos({
                                    ...(openUpwards
                                      ? { bottom: window.innerHeight - rect.top + 4 }
                                      : { top: rect.bottom + 4 }),
                                    right: window.innerWidth - rect.right,
                                  });
                                  setOpenActionId(adv.id);
                                }
                              }}
                              className="p-1 rounded text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                              aria-label="Actions"
                            >
                              <MoreVertical className="w-4 h-4" />
                            </button>

                            {openActionId === adv.id && menuPos && createPortal(
                              <div
                                ref={menuRef}
                                onClick={(e) => e.stopPropagation()}
                                style={{
                                  position: 'fixed',
                                  ...(menuPos.top !== undefined ? { top: `${menuPos.top}px` } : {}),
                                  ...(menuPos.bottom !== undefined ? { bottom: `${menuPos.bottom}px` } : {}),
                                  right: `${menuPos.right}px`,
                                  zIndex: 50,
                                }}
                                className="w-36 rounded bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-lg py-1 text-xs text-left"
                              >
                                {adv.status === 'pending' && (
                                  <>
                                    <button
                                      onClick={() => {
                                        setOpenActionId(null);
                                        setMenuPos(null);
                                        onStatusChange(adv, 'approved');
                                      }}
                                      className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300"
                                    >
                                      <CheckCircle className="w-3.5 h-3.5" />
                                      <span>Approve</span>
                                    </button>
                                    <button
                                      onClick={() => {
                                        setOpenActionId(null);
                                        setMenuPos(null);
                                        onStatusChange(adv, 'rejected');
                                      }}
                                      className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-red-50 dark:hover:bg-red-950/40 text-red-700 dark:text-red-300"
                                    >
                                      <XCircle className="w-3.5 h-3.5" />
                                      <span>Reject</span>
                                    </button>
                                    <div className="border-t border-zinc-100 dark:border-zinc-800 my-1" />
                                  </>
                                )}

                                <button
                                  onClick={() => {
                                    setOpenActionId(null);
                                    setMenuPos(null);
                                    onEdit(adv);
                                  }}
                                  className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                  <span>Edit</span>
                                </button>

                                {(adv.recovered || 0) === 0 && (
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setOpenActionId(null);
                                      setMenuPos(null);
                                      onDelete(adv);
                                    }}
                                    className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>Delete</span>
                                  </button>
                                )}
                              </div>,
                              document.body
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Cards */}
          <div className="sm:hidden space-y-2">
            {filteredAdvances.map((adv) => {
              const emp = allEmpMap.get(adv.employeeId);
              const remaining = Math.max(0, adv.amount - (adv.recovered || 0));
              const isArchived = emp?.archivedAt != null;

              return (
                <div
                  key={adv.id}
                  className={`p-3.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-2 ${isArchived ? 'opacity-70' : ''}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        {emp?.fullName || 'Staff'} {isArchived && <span className="text-[10px] text-zinc-400 ml-1">[Archived]</span>}
                      </h4>
                      <p className="text-[11px] text-zinc-500">
                        {formatDisplayDate(adv.date)} • {adv.note || 'No note'}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 flex-wrap justify-end">
                      {advanceStatusBadge(adv.status)}
                      {adv.overCap && (
                        <span
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300 dark:border-amber-700"
                          title="Exceeds configured salary advance cap"
                        >
                          <AlertTriangle className="w-2.5 h-2.5" />
                          Over-Cap
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs pt-1 border-t border-zinc-100 dark:border-zinc-800 font-mono">
                    <span className="text-zinc-500">
                      Total: {formatPaisa(adv.amount, { currencySymbol: settings.currencySymbol, numberFormat: settings.numberFormat })}
                    </span>
                    <span className="font-semibold text-amber-600">
                      Due: {formatPaisa(remaining, { currencySymbol: settings.currencySymbol, numberFormat: settings.numberFormat })}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Delete confirmation modal */}
      {deleteConfirmId && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-zinc-900/50 backdrop-blur-sm">
          <div className="w-full max-w-md rounded bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-xl p-5">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-1">Delete advance?</h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-4">
                  This action cannot be undone. The advance will be permanently deleted.
                </p>
                {deleteConfirmId && (
                  <div className="flex items-center justify-end gap-2">
                    <button
                      onClick={() => {
                        setDeleteConfirmId(null);
                        setMenuPos(null);
                      }}
                      className="px-3 py-1.5 rounded text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={() => {
                        const advanceToDelete = advances.find((a) => a.id === deleteConfirmId);
                        if (advanceToDelete) {
                          onDelete(advanceToDelete);
                        }
                        setDeleteConfirmId(null);
                        setMenuPos(null);
                      }}
                      className="px-3 py-1.5 rounded text-xs font-medium bg-red-600 text-white hover:bg-red-700"
                    >
                      Delete
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
