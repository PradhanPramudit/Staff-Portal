import React, { useState, useEffect, useRef } from 'react';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { rupeesToPaisa, paisaToRupees } from '../../lib/money';
import {
  todayISO,
  dateBounds,
  formatDisplayDate,
  type ISODate,
} from '../../lib/dates';
import type { Employee } from '../../types';

export interface EmployeeFormProps {
  initial?: Employee | null;
  onSubmit: (
    data: Omit<Employee, 'id' | 'createdAt' | 'updatedAt'> & { autoMarkPastAttendance?: boolean }
  ) => Promise<void>;
  onCancel: () => void;
  loading?: boolean;
}

const DEPARTMENTS = [
  'Administration',
  'Sales & Marketing',
  'Accounts & Finance',
  'Operations',
  'Customer Support',
  'Logistics',
  'Kitchen / Service',
  'Technical',
];

interface ValidationError {
  field: string;
  message: string;
}

export const EmployeeForm: React.FC<EmployeeFormProps> = ({
  initial,
  onSubmit,
  onCancel,
  loading = false,
}) => {
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [department, setDepartment] = useState(DEPARTMENTS[0]);
  const [customDepartment, setCustomDepartment] = useState('');
  const [role, setRole] = useState('');
  const [baseSalaryRupees, setBaseSalaryRupees] = useState<string>('30000');
  const [joiningDate, setJoiningDate] = useState<string>(todayISO());
  const [status, setStatus] = useState<'active' | 'inactive'>('active');

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [validationError, setValidationError] = useState<ValidationError | null>(null);

  // Refs to focus the invalid input when the blocking popup is dismissed
  const fullNameRef = useRef<HTMLInputElement>(null);
  const joiningDateRef = useRef<HTMLInputElement>(null);
  const customDeptRef = useRef<HTMLInputElement>(null);

  const isAddMode = !initial;

  // Auto-mark past working days this month as Present (Add mode only)
  const [autoMarkPast, setAutoMarkPast] = useState(false);

  const { min: dateMin, max: dateMax } = dateBounds();

  const firstDayOfCurrentMonth = `${todayISO().slice(0, 7)}-01`;

  useEffect(() => {
    if (initial) {
      setFullName(initial.fullName);
      setPhone(initial.phone || '');
      if (DEPARTMENTS.includes(initial.department)) {
        setDepartment(initial.department);
        setCustomDepartment('');
      } else {
        setDepartment('other');
        setCustomDepartment(initial.department);
      }
      setRole(initial.role);
      setBaseSalaryRupees(paisaToRupees(initial.baseSalary).toString());
      setJoiningDate(initial.joiningDate);
      setStatus(initial.status);
      setAutoMarkPast(false);
    } else {
      setFullName('');
      setPhone('');
      setDepartment(DEPARTMENTS[0]);
      setCustomDepartment('');
      setRole('');
      setBaseSalaryRupees('30000');
      setJoiningDate(todayISO());
      setStatus('active');
      setAutoMarkPast(false);
    }
    setErrors({});
    setValidationError(null);
  }, [initial]);

  const validate = (): boolean => {
    const errs: Record<string, string> = {};
    if (!fullName.trim()) {
      errs.fullName = 'Full name is required';
    }
    const cleanSalary = parseFloat(baseSalaryRupees.replace(/,/g, ''));
    if (isNaN(cleanSalary) || cleanSalary < 0) {
      errs.baseSalary = 'Valid base salary is required (cannot be negative)';
    }
    if (!joiningDate) {
      errs.joiningDate = 'Joining date is required';
    } else if (joiningDate < dateMin || joiningDate > dateMax) {
      errs.joiningDate = `Joining date must be between ${dateMin} and ${dateMax}.`;
    }
    if (department === 'other' && !customDepartment.trim()) {
      errs.department = 'Department name is required';
    }
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  // Focus the first invalid field so the user can correct it immediately.
  const focusInvalidField = (field: string) => {
    if (field === 'joiningDate') joiningDateRef.current?.focus();
    else if (field === 'fullName') fullNameRef.current?.focus();
    else if (field === 'department') customDeptRef.current?.focus();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);

    if (!validate()) {
      const firstInvalid = Object.keys(errors)[0];
      setValidationError({
        field: firstInvalid,
        message: errors[firstInvalid],
      });
      focusInvalidField(firstInvalid);
      return;
    }

    const finalDept = department === 'other' ? customDepartment.trim() : department;
    const baseSalaryPaisa = rupeesToPaisa(baseSalaryRupees);

    await onSubmit({
      fullName: fullName.trim(),
      phone: phone.trim(),
      department: finalDept,
      role: role.trim() || 'Staff',
      baseSalary: baseSalaryPaisa,
      joiningDate,
      status,
      autoMarkPastAttendance: isAddMode && autoMarkPast,
    });
  };

  const deptOptions = [
    ...DEPARTMENTS.map((d) => ({ value: d, label: d })),
    { value: 'other', label: 'Other (type custom)' },
  ];

  const joiningDateError = errors.joiningDate;

  return (
    <>
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <Input
          ref={fullNameRef}
          label="Full Name"
          required
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          placeholder="e.g. Ramesh Adhikari"
          error={errors.fullName}
          autoFocus
        />

        <Input
          label="Phone Number"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="e.g. 98XXXXXXXX"
          helperText="Nepali mobile number (optional)"
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Select
            label="Department"
            required
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
            options={deptOptions}
          />

          <Input
            label="Designation / Role"
            value={role}
            onChange={(e) => setRole(e.target.value)}
            placeholder="e.g. Senior Cashier"
          />
        </div>

        {department === 'other' && (
          <Input
            ref={customDeptRef}
            label="Custom Department"
            required
            value={customDepartment}
            onChange={(e) => setCustomDepartment(e.target.value)}
            placeholder="Enter department name"
            error={errors.department}
          />
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label="Monthly Base Salary (Rs.)"
            required
            type="text"
            inputMode="numeric"
            value={baseSalaryRupees}
            onChange={(e) => setBaseSalaryRupees(e.target.value)}
            prefixNode="Rs."
            placeholder="30000"
            error={errors.baseSalary}
            helperText="Gross monthly base pay"
          />

          <Input
            ref={joiningDateRef}
            label="Joining Date"
            required
            type="date"
            min={dateMin}
            max={dateMax}
            value={joiningDate}
            onChange={(e) => setJoiningDate(e.target.value)}
            error={joiningDateError}
          />
        </div>

        {isAddMode && joiningDate && joiningDate < todayISO() && (
          <div className="p-3 rounded border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/30">
            <label className="flex items-center gap-2 cursor-pointer text-sm text-zinc-700 dark:text-zinc-200 select-none">
              <input
                type="checkbox"
                checked={autoMarkPast}
                onChange={(e) => setAutoMarkPast(e.target.checked)}
                className="rounded border-zinc-300 dark:border-zinc-600 text-accent-600 focus:ring-accent-600"
              />
              <span className="font-medium">
                Auto-mark past working days this month as Present
              </span>
            </label>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
              Marks working days from {formatDisplayDate(
                joiningDate < firstDayOfCurrentMonth ? firstDayOfCurrentMonth : joiningDate
              )} through yesterday as present, skipping the configured weekly off day (if one is set).
            </p>
          </div>
        )}

        <Select
          label="Employment Status"
          value={status}
          onChange={(e) => setStatus(e.target.value as 'active' | 'inactive')}
          options={[
            { value: 'active', label: 'Active (eligible for attendance & payroll)' },
            { value: 'inactive', label: 'Inactive / On Leave' },
          ]}
        />

        <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 flex justify-end gap-2">
          <Button variant="outline" size="sm" type="button" onClick={onCancel} disabled={loading}>
            Cancel
          </Button>
          <Button variant="primary" size="sm" type="submit" loading={loading}>
            {initial ? 'Save Changes' : 'Add Employee'}
          </Button>
        </div>
      </form>

      {/* Blocking validation error popup */}
      <Dialog
        open={Boolean(validationError)}
        onClose={() => {
          setValidationError(null);
          if (validationError) focusInvalidField(validationError.field);
        }}
        title="Please Fix Validation Errors"
        description={validationError ? validationError.message : ''}
        confirmLabel="OK, Fix It"
        confirmVariant="destructive"
        onConfirm={() => {
          setValidationError(null);
          if (validationError) focusInvalidField(validationError.field);
        }}
      />
    </>
  );
};
