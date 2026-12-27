import React, { useState, useEffect, useCallback } from 'react';
import { UserPlus } from 'lucide-react';
import { Topbar } from '../components/layout/Topbar';
import { Button } from '../components/ui/Button';
import { Drawer } from '../components/ui/Drawer';
import { Dialog } from '../components/ui/Dialog';
import { TableSkeleton } from '../components/ui/Skeleton';
import { EmployeeTable } from '../components/employees/EmployeeTable';
import { EmployeeForm } from '../components/employees/EmployeeForm';
import {
  listEmployees,
  saveEmployee,
  archiveEmployee,
  restoreEmployee,
  deleteEmployee,
  setAttendanceBatch,
  getSettings,
  subscribeToStorage,
} from '../lib/storage';
import {
  todayISO,
  subDaysISO,
  getMonthInterval,
  isWeeklyOffDay,
} from '../lib/dates';
import { useToast } from '../hooks/useToast';
import type { Employee, Settings } from '../types';

export const EmployeesPage: React.FC<{ onOpenMobileNav: () => void }> = ({
  onOpenMobileNav,
}) => {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [allEmployees, setAllEmployees] = useState<Employee[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [loading, setLoading] = useState(true);

  // Drawer state for Add/Edit
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);
  const [formSubmitting, setFormSubmitting] = useState(false);

  // Archive modal state
  const [archiveTarget, setArchiveTarget] = useState<Employee | null>(null);
  const [archiveSubmitting, setArchiveSubmitting] = useState(false);

  // Blocking API error dialog
  const [submitErrorMsg, setSubmitErrorMsg] = useState<string | null>(null);

  const { success, error } = useToast();

  const loadData = useCallback(async () => {
    try {
      const [empList, s] = await Promise.all([listEmployees(), getSettings()]);
      setEmployees(empList);
      setSettings(s);
    } catch (err) {
      console.error('Failed to load employee data:', err);
      error('Failed to load employee records.');
    } finally {
      setLoading(false);
    }
  }, [error]);

  const loadAllEmployees = useCallback(async () => {
    try {
      const list = await listEmployees({ includeArchived: true });
      setAllEmployees(list);
    } catch (err) {
      console.error('Failed to load all employees:', err);
    }
  }, []);

  useEffect(() => {
    loadData();
    loadAllEmployees();
    return subscribeToStorage((key) => {
      if (key.includes('employees') || key.includes('settings')) {
        loadData();
        loadAllEmployees();
      }
    });
  }, [loadData, loadAllEmployees]);

  const handleOpenAdd = () => {
    setEditingEmployee(null);
    setDrawerOpen(true);
  };

  const handleOpenEdit = (emp: Employee) => {
    setEditingEmployee(emp);
    setDrawerOpen(true);
  };

  const handleFormSubmit = async (
    data: Omit<Employee, 'id' | 'createdAt' | 'updatedAt'> & { autoMarkPastAttendance?: boolean }
  ) => {
    setFormSubmitting(true);
    try {
      const { autoMarkPastAttendance, ...employeePayload } = data;
      if (editingEmployee) {
        await saveEmployee({ ...employeePayload, id: editingEmployee.id });
        success(`Updated profile for ${employeePayload.fullName}`);
      } else {
        const created = await saveEmployee(employeePayload);

        // Optional backfill: mark past working days in the current month as Present
        let autoMarkedCount = 0;
        if (autoMarkPastAttendance) {
          const today = todayISO();
          const yesterday = subDaysISO(today, 1);
          const currentMonth = today.slice(0, 7);
          const firstDayOfCurrentMonth = `${currentMonth}-01`;
          const startDate =
            created.joiningDate > firstDayOfCurrentMonth
              ? created.joiningDate
              : firstDayOfCurrentMonth;

          if (startDate <= yesterday && yesterday.slice(0, 7) === currentMonth) {
            const { days } = getMonthInterval(currentMonth);
            const weeklyOffDay = settings ? settings.weeklyOff : null;
            const records = days
              .filter(
                (d) =>
                  d >= startDate &&
                  d <= yesterday &&
                  !isWeeklyOffDay(d, weeklyOffDay)
              )
              .map((d) => ({
                employeeId: created.id,
                date: d,
                status: 'present' as const,
                note: 'Auto-marked present on onboarding',
              }));

            if (records.length > 0) {
              await setAttendanceBatch(records);
              autoMarkedCount = records.length;
            }
          }
        }

        if (autoMarkedCount > 0) {
          success(
            `Added ${created.fullName} and marked ${autoMarkedCount} past working day(s) as Present`
          );
        } else {
          success(`Added ${created.fullName} to staff`);
        }
      }
      setDrawerOpen(false);
      setEditingEmployee(null);
      await Promise.all([loadData(), loadAllEmployees()]);
    } catch (err) {
      console.error(err);
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Failed to save employee. Please try again.';
      setSubmitErrorMsg(msg);
    } finally {
      setFormSubmitting(false);
    }
  };

  const handleConfirmArchive = async () => {
    if (!archiveTarget) return;
    setArchiveSubmitting(true);
    const target = archiveTarget;
    try {
      await archiveEmployee(target.id);
      setArchiveTarget(null);
      await Promise.all([loadData(), loadAllEmployees()]);

      // Show toast with UNDO action
      success(`Archived ${target.fullName}`, {
        label: 'Undo',
        onClick: async () => {
          try {
            await restoreEmployee(target.id);
            await Promise.all([loadData(), loadAllEmployees()]);
            success(`Restored ${target.fullName}`);
          } catch (err) {
            console.error('Failed to restore:', err);
            error('Failed to restore employee.');
          }
        },
      });
    } catch (err) {
      console.error(err);
      error('Failed to archive employee.');
    } finally {
      setArchiveSubmitting(false);
    }
  };

  const handleRestoreEmployee = async (emp: Employee) => {
    try {
      await restoreEmployee(emp.id);
      await Promise.all([loadData(), loadAllEmployees()]);
      success(`Restored ${emp.fullName}`);
    } catch (err) {
      console.error('Failed to restore:', err);
      error('Failed to restore employee.');
    }
  };

  const handleDeleteEmployee = async (emp: Employee) => {
    try {
      await deleteEmployee(emp.id);
      await Promise.all([loadData(), loadAllEmployees()]);
      success(`Permanently deleted ${emp.fullName}`);
    } catch (err) {
      console.error('Failed to delete permanently:', err);
      error('Failed to delete employee permanently.');
    }
  };

  return (
    <div>
      <Topbar
        title="Staff & Employees"
        subtitle="Manage active staff members, designations, base salaries and records"
        onOpenMobileNav={onOpenMobileNav}
        action={
          <Button
            variant="primary"
            size="sm"
            icon={<UserPlus className="w-3.5 h-3.5" />}
            onClick={handleOpenAdd}
          >
            Add Employee
          </Button>
        }
      />

      <div className="p-4 sm:p-6 max-w-7xl mx-auto">
        {loading || !settings ? (
          <TableSkeleton rows={6} cols={6} />
        ) : (
          <EmployeeTable
            employees={employees}
            allEmployees={allEmployees}
            settings={settings}
            onEdit={handleOpenEdit}
            onArchive={(emp) => setArchiveTarget(emp)}
            onRestore={handleRestoreEmployee}
            onDelete={handleDeleteEmployee}
          />
        )}
      </div>

      {/* Drawer for Add/Edit */}
      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editingEmployee ? 'Edit Staff Profile' : 'Add New Staff Member'}
        description={
          editingEmployee
            ? `Update details for ${editingEmployee.fullName}`
            : 'Enter staff credentials, department, joining date and monthly base salary'
        }
      >
        <EmployeeForm
          initial={editingEmployee}
          existingEmployees={allEmployees}
          onSubmit={handleFormSubmit}
          onCancel={() => setDrawerOpen(false)}
          loading={formSubmitting}
        />
      </Drawer>

      {/* Confirmation Dialog for Archiving */}
      <Dialog
        open={Boolean(archiveTarget)}
        onClose={() => setArchiveTarget(null)}
        title="Archive Employee?"
        description={
          archiveTarget
            ? `Are you sure you want to archive ${archiveTarget.fullName}? They will no longer appear in daily attendance sheets or new payroll calculations, but past records will remain preserved.`
            : ''
        }
        confirmLabel="Archive Employee"
        confirmVariant="destructive"
        loading={archiveSubmitting}
        onConfirm={handleConfirmArchive}
      />

      {/* Blocking Error Dialog for backend validation failures */}
      <Dialog
        open={Boolean(submitErrorMsg)}
        onClose={() => setSubmitErrorMsg(null)}
        title="Could Not Save Employee"
        description={submitErrorMsg ?? ''}
        confirmLabel="OK"
        confirmVariant="destructive"
        onConfirm={() => setSubmitErrorMsg(null)}
      />
    </div>
  );
};
