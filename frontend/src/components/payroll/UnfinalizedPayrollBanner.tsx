import React from 'react';
import { AlertCircle, ChevronRight } from 'lucide-react';
import { formatDisplayMonth } from '../../lib/dates';
import { navigate } from '../../lib/router';
import type { PayrollMonth, Settings } from '../../types';

interface UnfinalizedPayrollBannerProps {
  payrollMonths: PayrollMonth[];
  settings: Settings;
  prevMonthKey: string;
  activeEmployees: import('../../types').Employee[];
}

export const UnfinalizedPayrollBanner: React.FC<UnfinalizedPayrollBannerProps> = ({
  payrollMonths,
  prevMonthKey,
  activeEmployees,
}) => {
  // Check if previous month is not finalized
  const prevMonthPayroll = payrollMonths.find((pm) => pm.month === prevMonthKey);
  const isPrevMonthFinalized = Boolean(prevMonthPayroll?.finalized);

  // Check if there are any active non-archived employees who joined on/before that month's end
  const monthEnd = `${prevMonthKey}-${new Date(Number(prevMonthKey.slice(0, 4)), Number(prevMonthKey.slice(5)), 0).getDate()}`;
  const hasEligibleEmployees = activeEmployees.some((e) => e.joiningDate <= monthEnd);

  if (isPrevMonthFinalized || !hasEligibleEmployees) {
    return null;
  }

  const handleReview = () => {
    navigate(`/payroll?month=${prevMonthKey}`);
  };

  return (
    <div className="p-3.5 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-center justify-between gap-3">
      <div className="flex items-center gap-2.5">
        <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
        <div>
          <span className="font-semibold text-amber-900 dark:text-amber-200">
            {formatDisplayMonth(prevMonthKey)} payroll not finalized
          </span>
          <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">
            Review and finalize to lock advance deductions and generate payslips.
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={handleReview}
        className="px-3 py-1.5 rounded bg-amber-600 text-white text-xs font-medium hover:bg-amber-700 active:bg-amber-800 transition-colors flex items-center gap-1.5"
        aria-label={`Review and finalize ${formatDisplayMonth(prevMonthKey)} payroll`}
      >
        <span>Review & Finalize</span>
        <ChevronRight className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};