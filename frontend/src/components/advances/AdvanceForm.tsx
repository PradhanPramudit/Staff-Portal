import React, { useState, useEffect, useRef } from 'react';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { AlertTriangle } from 'lucide-react';
import { rupeesToPaisa, paisaToRupees } from '../../lib/money';
import { todayISO, currentMonthKey, dateBounds } from '../../lib/dates';
import type { Employee, Advance, Settings, MonthKey } from '../../types';

export interface AdvanceFormProps {
  employees: Employee[];
  settings: Settings;
  advances: Advance[];
  initial?: Advance | null;
  onSubmit: (data: Omit<Advance, 'id' | 'createdAt' | 'updatedAt' | 'recovered'> & { overCap?: boolean }) => Promise<void>;
  onCancel: () => void;
  loading?: boolean;
}

export const AdvanceForm: React.FC<AdvanceFormProps> = ({
  employees,
  settings,
  advances,
  initial,
  onSubmit,
  onCancel,
  loading = false,
}) => {
  const [employeeId, setEmployeeId] = useState<string>(
    initial?.employeeId || employees[0]?.id || ''
  );
  const [amountRupees, setAmountRupees] = useState<string>(
    initial ? paisaToRupees(initial.amount).toString() : '10000'
  );
  const [date, setDate] = useState<string>(initial?.date || todayISO());
  const [installments, setInstallments] = useState<string>(
    initial?.installments?.toString() || '1'
  );
  const [recoveryStartMonth, setRecoveryStartMonth] = useState<MonthKey>(
    initial?.recoveryStartMonth || currentMonthKey()
  );
  const [status, setStatus] = useState<Advance['status']>(
    initial?.status || 'approved'
  );
  const [note, setNote] = useState<string>(initial?.note || '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [overCapDialogOpen, setOverCapDialogOpen] = useState(false);
  const [dialogNote, setDialogNote] = useState<string>('');
  const [dialogLoading, setDialogLoading] = useState(false);

  const amountInputRef = useRef<HTMLInputElement>(null);

  const { min: dateMin, max: dateMax } = dateBounds();
  const { min: monthMin, max: monthMax } = { ...dateBounds(), min: dateBounds().min.slice(0, 7), max: dateBounds().max.slice(0, 7) };

  useEffect(() => {
    if (initial) {
      setEmployeeId(initial.employeeId);
      setAmountRupees(paisaToRupees(initial.amount).toString());
      setDate(initial.date);
      setInstallments(initial.installments.toString());
      setRecoveryStartMonth(initial.recoveryStartMonth);
      setStatus(initial.status);
      setNote(initial.note);
      setDialogNote(initial.note);
    } else if (employees.length > 0 && !employeeId) {
      setEmployeeId(employees[0].id);
    }
  }, [initial, employees, employeeId]);

  const selectedEmployee = employees.find((e) => e.id === employeeId);

  const cleanAmount = (): number => parseFloat(amountRupees.replace(/,/g, ''));
  const amountPaisa = (): number => {
    const c = cleanAmount();
    return isNaN(c) || c <= 0 ? 0 : rupeesToPaisa(amountRupees);
  };

  // Compute the employee's OTHER active unrecovered advance balance (status pending/approved),
  // excluding the advance currently being edited (initial?.id).
  const otherActiveBalance = useMemoCalc(advances, employeeId, initial?.id);
  const currentInputPaisa = amountPaisa();
  // When editing an existing advance that is already approved/pending, its current amount is
  // reflected in projectedTotal so Remaining Cap = max(0, capAmount - projectedTotal).
  const projectedTotal = otherActiveBalance + currentInputPaisa;

  const maxAdvancePercent = settings.maxAdvancePercent ?? 100;
  const baseSalary = selectedEmployee?.baseSalary ?? 0;
  const capAmount = Math.floor((baseSalary * maxAdvancePercent) / 100);
  const isOverCap = projectedTotal > capAmount;
  const overCapBy = Math.max(0, projectedTotal - capAmount);
  const remainingCap = Math.max(0, capAmount - projectedTotal);

  const clearFieldError = (field: string) => {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  // Date / month logical validation (inline checks)
  const dateValid = selectedEmployee ? date >= selectedEmployee.joiningDate : true;
  const recoveryMonthValid = recoveryStartMonth >= date.slice(0, 7);

  const validate = (): boolean => {
    const errs: Record<string, string> = {};
    if (!employeeId) errs.employeeId = 'Please select an employee';
    if (isNaN(cleanAmount()) || cleanAmount() <= 0) {
      errs.amount = 'Advance amount must be greater than zero';
    }
    const cleanInst = parseInt(installments, 10);
    if (isNaN(cleanInst) || cleanInst < 1 || cleanInst > 24) {
      errs.installments = 'Installments must be between 1 and 24 months';
    }
    if (!date) errs.date = 'Date is required';
    else if (date < dateMin || date > dateMax) {
      errs.date = `Date must be between ${dateMin} and ${dateMax}`;
    } else if (!dateValid && selectedEmployee) {
      errs.date = `Date Given must be on or after the employee's joining date (${selectedEmployee.joiningDate})`;
    }
    if (!recoveryStartMonth) errs.recoveryStartMonth = 'Recovery start month is required';
    else if (recoveryStartMonth < monthMin || recoveryStartMonth > monthMax) {
      errs.recoveryStartMonth = `Recovery month must be between ${monthMin} and ${monthMax}`;
    } else if (!recoveryMonthValid) {
      errs.recoveryStartMonth = 'Recovery Start Month must be on or after the month of Date Given';
    }
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    const amount = amountPaisa();

    // If editing an already-approved over-cap advance WITHOUT changing its amount,
    // allow saving metadata (note/installments/etc.) directly without forcing back to pending.
    const isUnchangedApprovedOverCap =
      Boolean(initial) &&
      initial?.status === 'approved' &&
      Boolean(initial?.overCap) &&
      amount === initial?.amount;

    // Over-cap flow: intercept submit and show the warning dialog.
    if (isOverCap && !isUnchangedApprovedOverCap) {
      setDialogNote(note.trim());
      setOverCapDialogOpen(true);
      return;
    }

    await submitAdvance(false, isUnchangedApprovedOverCap ? true : false);
  };

  const submitAdvance = async (proceedWithOverCap: boolean, preserveOverCapFlag = false) => {
    if (!validate()) return;
    setDialogLoading(true);
    try {
      await onSubmit({
        employeeId,
        amount: amountPaisa(),
        date,
        installments: parseInt(installments, 10),
        recoveryStartMonth,
        status: proceedWithOverCap ? 'pending' : status,
        overCap: proceedWithOverCap || preserveOverCapFlag,
        note: proceedWithOverCap ? dialogNote.trim() : note.trim(),
      });
      setOverCapDialogOpen(false);
    } catch (err) {
      console.error(err);
      errorToast(err instanceof Error && err.message ? err.message : 'Failed to save salary advance');
    } finally {
      setDialogLoading(false);
    }
  };

  const errorToast = (msg: string) => {
    setErrors((prev) => ({ ...prev, _submit: msg }));
  };

  const handleContinue = () => {
    if (!dialogNote.trim()) {
      setErrors((prev) => ({
        ...prev,
        note: 'A reason/note is required when an advance exceeds the configured salary cap',
      }));
      return;
    }
    clearFieldError('note');
    void submitAdvance(true);
  };

  const handleReEnter = () => {
    setOverCapDialogOpen(false);
    setTimeout(() => amountInputRef.current?.focus(), 0);
  };

  const calculatedPerMonth =
    cleanAmount() / (parseInt(installments, 10) || 1);

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <Select
        label="Employee"
        required
        value={employeeId}
        onChange={(e) => setEmployeeId(e.target.value)}
        options={employees.map((e) => ({
          value: e.id,
          label: `${e.fullName} (${e.department} - Base: Rs. ${paisaToRupees(e.baseSalary)})`,
        }))}
        error={errors.employeeId}
        disabled={Boolean(initial)}
      />

      {/* Live cap info box for the selected employee */}
      {selectedEmployee && (
        <div className="rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 shadow-xs space-y-2">
          <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
            <span>Salary Cap Check</span>
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
            <div className="p-2 rounded bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-100 dark:border-zinc-700">
              <div className="text-[10px] text-zinc-500 uppercase">Base Salary</div>
              <div className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                Rs. {paisaToRupees(selectedEmployee.baseSalary).toLocaleString('en-US')}
              </div>
            </div>
            <div className="p-2 rounded bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-100 dark:border-zinc-700">
              <div className="text-[10px] text-zinc-500 uppercase">Allowed Cap ({maxAdvancePercent}%)</div>
              <div className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                Rs. {paisaToRupees(capAmount).toLocaleString('en-US')}
              </div>
            </div>
            <div className="p-2 rounded bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-100 dark:border-zinc-700">
              <div className="text-[10px] text-zinc-500 uppercase">Total Active (incl. this)</div>
              <div className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                Rs. {paisaToRupees(projectedTotal).toLocaleString('en-US')}
              </div>
              {otherActiveBalance > 0 && (
                <div className="text-[10px] text-zinc-400 font-mono">
                  Other: Rs. {paisaToRupees(otherActiveBalance).toLocaleString('en-US')}
                </div>
              )}
            </div>
            <div className="p-2 rounded bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-100 dark:border-zinc-700">
              <div className="text-[10px] text-zinc-500 uppercase">Remaining Cap</div>
              <div className={`font-mono font-semibold ${isOverCap ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                Rs. {paisaToRupees(remainingCap).toLocaleString('en-US')}
              </div>
              {overCapBy > 0 && (
                <div className="text-[10px] text-red-600 dark:text-red-400 font-mono font-medium">
                  Over by Rs. {paisaToRupees(overCapBy).toLocaleString('en-US')}
                </div>
              )}
            </div>
          </div>
          {isOverCap && (
            <div className="p-2.5 rounded bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800">
              <div className="flex items-start gap-2 text-xs">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                <span className="text-amber-900 dark:text-amber-300 leading-relaxed">
                  Requested advance (Rs. {paisaToRupees(currentInputPaisa).toLocaleString('en-US')})
                  {otherActiveBalance > 0
                    ? ` + other active balance (Rs. ${paisaToRupees(otherActiveBalance).toLocaleString('en-US')})`
                    : ''}{' '}
                  totals <b>Rs. {paisaToRupees(projectedTotal).toLocaleString('en-US')}</b>, which is{' '}
                  <b>Rs. {paisaToRupees(overCapBy).toLocaleString('en-US')} over</b> the configured cap of Rs.{' '}
                  {paisaToRupees(capAmount).toLocaleString('en-US')}.
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Input
          label="Advance Amount (Rs.)"
          required
          type="text"
          inputMode="numeric"
          value={amountRupees}
          onChange={(e) => {
            setAmountRupees(e.target.value);
            clearFieldError('amount');
          }}
          ref={amountInputRef}
          prefixNode="Rs."
          placeholder="10000"
          error={errors.amount}
          autoFocus={!initial}
        />

        <Input
          label="Date Given"
          required
          type="date"
          value={date}
          onChange={(e) => {
            setDate(e.target.value);
            clearFieldError('date');
          }}
          min={dateMin}
          max={dateMax}
          error={errors.date}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Input
          label="Recovery Installments (Months)"
          required
          type="number"
          min="1"
          max="24"
          value={installments}
          onChange={(e) => setInstallments(e.target.value)}
          helperText="1 = deduct full amount in first month"
          error={errors.installments}
        />

        <Input
          label="Recovery Starts From"
          required
          type="month"
          value={recoveryStartMonth}
          onChange={(e) => setRecoveryStartMonth(e.target.value)}
          min={monthMin}
          max={monthMax}
          helperText="Payroll month to begin deduction"
          error={errors.recoveryStartMonth}
        />
      </div>

      {parseInt(installments, 10) > 1 && !isNaN(calculatedPerMonth) && (
        <div className="p-3 bg-zinc-50 dark:bg-zinc-800/40 rounded border border-zinc-200 dark:border-zinc-700 text-xs text-zinc-600 dark:text-zinc-300 font-mono">
          <span>Scheduled deduction: </span>
          <span className="font-semibold text-zinc-900 dark:text-zinc-100">
            ~Rs. {Math.round(calculatedPerMonth).toLocaleString('en-US')} / month
          </span>
          <span> for {installments} consecutive months</span>
        </div>
      )}

      <Select
        label="Status"
        value={status}
        onChange={(e) => setStatus(e.target.value as Advance['status'])}
        options={[
          { value: 'approved', label: 'Approved (ready for payroll recovery)' },
          { value: 'pending', label: 'Pending Approval' },
          { value: 'deducted', label: 'Deducted / Fully Settled' },
          { value: 'rejected', label: 'Rejected' },
        ]}
      />

      <Input
        label="Reason / Remarks"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="e.g. Festival advance, medical urgency, travel"
        helperText="Brief note for accounting reference (mandatory when the advance exceeds the cap)"
        error={errors.note}
      />

      {selectedEmployee && (
        <div className="text-[11px] text-zinc-500 pt-1">
          Staff base pay: Rs. {paisaToRupees(selectedEmployee.baseSalary).toLocaleString('en-US')} / mo
        </div>
      )}

      <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 flex justify-end gap-2">
        <Button variant="outline" size="sm" type="button" onClick={onCancel} disabled={loading}>
          Cancel
        </Button>
        <Button variant="primary" size="sm" type="submit" loading={loading}>
          {initial ? 'Save Changes' : 'Record Advance'}
        </Button>
      </div>

      {/* Over-Cap Warning Dialog. Dialog's built-in Cancel = "Cancel", Confirm = "Continue Anyway". */}
      <Dialog
        open={overCapDialogOpen}
        onClose={() => {
          setOverCapDialogOpen(false);
          onCancel();
        }}
        title="Advance Exceeds Salary Cap"
        description={`Requested Rs. ${paisaToRupees(currentInputPaisa).toLocaleString('en-US')} + other active Rs. ${paisaToRupees(otherActiveBalance).toLocaleString('en-US')} = Rs. ${paisaToRupees(projectedTotal).toLocaleString('en-US')}, which is Rs. ${paisaToRupees(overCapBy).toLocaleString('en-US')} over the configured cap of Rs. ${paisaToRupees(capAmount).toLocaleString('en-US')} (${maxAdvancePercent}% of base salary).`}
        confirmLabel="Continue Anyway"
        confirmVariant="destructive"
        onConfirm={handleContinue}
        loading={dialogLoading}
      >
        <div className="space-y-3 mt-2">
          <div className="flex items-start gap-2 text-sm">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-zinc-900 dark:text-zinc-100 font-medium">Over-Cap Warning</p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                An over-cap advance is saved as Pending for admin approve/reject review and must include a reason.
              </p>
            </div>
          </div>

          <Input
            label="Reason / Note (required)"
            value={dialogNote}
            onChange={(e) => {
              setDialogNote(e.target.value);
              clearFieldError('note');
            }}
            placeholder="e.g. Medical emergency, urgent travel"
            helperText="This note will be stored with the advance record"
            error={errors.note}
          />

          <div className="text-xs text-zinc-500 dark:text-zinc-400 space-y-1 rounded bg-zinc-50 dark:bg-zinc-800/40 p-2.5 border border-zinc-200 dark:border-zinc-700 font-mono">
            <div className="flex items-center justify-between">
              <span>Requested advance:</span>
              <span className="text-zinc-900 dark:text-zinc-100 font-semibold">Rs. {paisaToRupees(currentInputPaisa).toLocaleString('en-US')}</span>
            </div>
            <div className="flex items-center justify-between">
              <span>Other active balance:</span>
              <span>Rs. {paisaToRupees(otherActiveBalance).toLocaleString('en-US')}</span>
            </div>
            <div className="flex items-center justify-between">
              <span>Projected total:</span>
              <span className="text-zinc-900 dark:text-zinc-100 font-semibold">Rs. {paisaToRupees(projectedTotal).toLocaleString('en-US')}</span>
            </div>
            <div className="flex items-center justify-between">
              <span>Configured cap ({maxAdvancePercent}%):</span>
              <span>Rs. {paisaToRupees(capAmount).toLocaleString('en-US')}</span>
            </div>
            <div className="flex items-center justify-between pt-1 border-t border-zinc-200 dark:border-zinc-700 text-red-600 dark:text-red-400 font-semibold">
              <span>Over cap by:</span>
              <span>Rs. {paisaToRupees(overCapBy).toLocaleString('en-US')}</span>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" size="sm" type="button" onClick={handleReEnter} disabled={dialogLoading}>
              Re-enter Amount
            </Button>
          </div>
        </div>
      </Dialog>
    </form>
  );
};

function useMemoCalc(advances: Advance[], employeeId: string, excludeId: string | undefined): number {
  let total = 0;
  for (const a of advances) {
    if (a.employeeId !== employeeId) continue;
    if (a.id === excludeId) continue;
    if (a.status !== 'pending' && a.status !== 'approved') continue;
    total += Math.max(0, a.amount - (a.recovered ?? 0));
  }
  return total;
}
