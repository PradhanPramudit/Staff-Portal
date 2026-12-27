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
} from '../../lib/dates';
import type { Employee } from '../../types';

export interface EmployeeFormProps {
  initial?: Employee | null;
  existingEmployees?: Employee[];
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
  existingEmployees = [],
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
  const [duplicateMatch, setDuplicateMatch] = useState<Employee | null>(null);
  const [identifierInput, setIdentifierInput] = useState('');
  const [identifierError, setIdentifierError] = useState('');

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

  const clearFieldError = (field: string) => {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const findDuplicateByName = (candidateName: string): Employee | undefined => {
    const normalized = candidateName.trim().toLowerCase();
    return existingEmployees.find(
      (e) => e.id !== initial?.id && e.fullName.trim().toLowerCase() === normalized
    );
  };

  const validate = (): Record<string, string> => {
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
    return errs;
  };

  // Focus the first invalid field so the user can correct it immediately.
  const focusInvalidField = (field: string) => {
    if (field === 'joiningDate') joiningDateRef.current?.focus();
    else if (field === 'fullName') fullNameRef.current?.focus();
    else if (field === 'department') customDeptRef.current?.focus();
  };

  const submitWithName = async (resolvedFullName: string) => {
    const finalDept = department === 'other' ? customDepartment.trim() : department;
    const baseSalaryPaisa = rupeesToPaisa(baseSalaryRupees);

    await onSubmit({
      fullName: resolvedFullName,
      phone: phone.trim(),
      department: finalDept,
      role: role.trim() || 'Staff',
      baseSalary: baseSalaryPaisa,
      joiningDate,
      status,
      autoMarkPastAttendance: isAddMode && autoMarkPast,
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);

    const errs = validate();
    const firstInvalid = Object.keys(errs)[0];
    if (firstInvalid) {
      setValidationError({
        field: firstInvalid,
        message: errs[firstInvalid],
      });
      return;
    }

    const trimmedName = fullName.trim();
    const dup = findDuplicateByName(trimmedName);
    if (dup) {
      const finalDept = department === 'other' ? customDepartment.trim() : department;
      // Suggest a short, clean identifier that isn't already taken
      let suggested = finalDept && finalDept !== dup.department ? finalDept : '2';
      let candidate = `${trimmedName} (${suggested})`;
      let counter = 2;
      while (findDuplicateByName(candidate)) {
        suggested = String(counter++);
        candidate = `${trimmedName} (${suggested})`;
      }
      setIdentifierInput(suggested);
      setIdentifierError('');
      setDuplicateMatch(dup);
      return;
    }

    await submitWithName(trimmedName);
  };

  const handleConfirmDuplicateIdentifier = async () => {
    const tag = identifierInput.trim();
    if (!tag) {
      setIdentifierError('Please enter a short identifier (e.g. Sales, Jr., or 2).');
      return;
    }
    const disambiguated = `${fullName.trim()} (${tag})`;
    if (findDuplicateByName(disambiguated)) {
      setIdentifierError(`"${disambiguated}" also already exists. Please try a different identifier.`);
      return;
    }
    setFullName(disambiguated);
    setDuplicateMatch(null);
    setIdentifierError('');
    await submitWithName(disambiguated);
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
          onChange={(e) => {
            setFullName(e.target.value);
            clearFieldError('fullName');
          }}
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
            onChange={(e) => {
              setCustomDepartment(e.target.value);
              clearFieldError('department');
            }}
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
            onChange={(e) => {
              setBaseSalaryRupees(e.target.value);
              clearFieldError('baseSalary');
            }}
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
            onChange={(e) => {
              const nextVal = e.target.value;
              setJoiningDate(nextVal);
              if (nextVal && nextVal >= dateMin && nextVal <= dateMax) {
                clearFieldError('joiningDate');
              } else if (!nextVal) {
                clearFieldError('joiningDate');
              }
            }}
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
          const field = validationError?.field;
          setValidationError(null);
          if (field) focusInvalidField(field);
        }}
        title="Please Fix Validation Errors"
        description={validationError ? validationError.message : ''}
        confirmLabel="OK, Fix It"
        confirmVariant="destructive"
        onConfirm={() => {
          const field = validationError?.field;
          setValidationError(null);
          if (field) focusInvalidField(field);
        }}
      />

      {/* Duplicate name identifier dialog */}
      <Dialog
        open={Boolean(duplicateMatch)}
        onClose={() => setDuplicateMatch(null)}
        title="Same Employee Name Found"
        description={
          duplicateMatch
            ? `An employee named "${duplicateMatch.fullName}" (${duplicateMatch.department}${duplicateMatch.role ? ` — ${duplicateMatch.role}` : ''}) already exists. To keep attendance and payroll clear, add a small identifier for this employee. The existing employee's name will stay unchanged.`
            : ''
        }
        confirmLabel="Add Identifier & Save"
        confirmVariant="primary"
        loading={loading}
        onConfirm={handleConfirmDuplicateIdentifier}
      >
        <div className="space-y-3 mt-2">
          <Input
            label="Small Identifier"
            value={identifierInput}
            onChange={(e) => {
              setIdentifierInput(e.target.value);
              if (identifierError) setIdentifierError('');
            }}
            placeholder="e.g. Sales, Jr., Kitchen, or 2"
            error={identifierError}
            autoFocus
          />
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-zinc-500">Quick picks:</span>
            {[
              department === 'other' ? customDepartment.trim() : department,
              role.trim(),
              '2',
              'Jr.',
            ]
              .filter((v): v is string => Boolean(v))
              .filter((v, idx, arr) => arr.indexOf(v) === idx)
              .map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => {
                    setIdentifierInput(chip);
                    setIdentifierError('');
                  }}
                  className="px-2 py-0.5 rounded border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-700"
                >
                  {chip}
                </button>
              ))}
          </div>
          {identifierInput.trim() && (
            <div className="p-2 rounded bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700 text-xs text-zinc-600 dark:text-zinc-300">
              Will save as:{' '}
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                {fullName.trim()} ({identifierInput.trim()})
              </span>
            </div>
          )}
        </div>
      </Dialog>
    </>
  );
};
