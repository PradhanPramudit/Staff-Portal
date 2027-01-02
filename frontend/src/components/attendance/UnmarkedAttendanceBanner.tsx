import React from 'react';
import { AlertTriangle, CalendarDays, X } from 'lucide-react';
import { Button } from '../ui/Button';
import { formatDisplayDate, subDaysISO, todayISO } from '../../lib/dates';
import type { ISODate } from '../../types';

export interface UnmarkedAttendanceBannerProps {
  unmarkedRecords: Array<{ employeeId: string; employeeName: string; date: ISODate }>;
  onMarkAllPresent?: () => Promise<void> | void;
  onMarkAllAbsent: () => Promise<void> | void;
  onLeaveUnmarked?: () => void;
  onReviewDate: (date: ISODate) => void;
  onDismiss?: () => void;
  loading?: boolean;
}

export const UnmarkedAttendanceBanner: React.FC<UnmarkedAttendanceBannerProps> = ({
  unmarkedRecords,
  onMarkAllPresent,
  onMarkAllAbsent,
  onLeaveUnmarked,
  onReviewDate,
  onDismiss,
  loading,
}) => {
  if (unmarkedRecords.length === 0) {
    return null;
  }

  // Get unique dates and sort them
  const uniqueDates = Array.from(new Set(unmarkedRecords.map((r) => r.date))).sort();

  // Count unique staff with unmarked days
  const uniqueStaff = new Set(unmarkedRecords.map((r) => r.employeeId)).size;

  // Build preview list (first 3 items)
  const previewItems = unmarkedRecords.slice(0, 3);
  const remainingCount = unmarkedRecords.length - previewItems.length;

  // Determine yesterday's date (Nepal timezone-safe)
  const yesterdayISO = subDaysISO(todayISO(), 1);

  // Check if any unmarked records are from yesterday
  const hasYesterdayRecords = uniqueDates.includes(yesterdayISO);
  const yesterdayUnmarkedCount = unmarkedRecords.filter((r) => r.date === yesterdayISO).length;

  // Get the oldest unmarked date (first in sorted list)
  const oldestDate = uniqueDates[0];
  const reviewDate = hasYesterdayRecords ? yesterdayISO : oldestDate;

  const summaryText =
    hasYesterdayRecords && yesterdayUnmarkedCount === unmarkedRecords.length
      ? `${yesterdayUnmarkedCount} staff unmarked from yesterday (${formatDisplayDate(yesterdayISO)})`
      : hasYesterdayRecords && yesterdayUnmarkedCount > 0
      ? `${unmarkedRecords.length} unmarked working day(s) across ${uniqueStaff} staff (including ${yesterdayUnmarkedCount} from yesterday)`
      : `${unmarkedRecords.length} unmarked working day(s) across ${uniqueStaff} staff needing attention`;

  return (
    <div className="p-4 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 shadow-sm">
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <h3 className="text-sm font-semibold text-amber-900 dark:text-amber-200">
              Missing Past Attendance
            </h3>
          </div>
          <p className="text-xs text-amber-800 dark:text-amber-300 mb-3">
            {summaryText}
          </p>

          {/* Preview of affected staff/dates */}
          <div className="flex flex-wrap items-center gap-2 mb-3">
            {previewItems.map((item, idx) => (
              <span
                key={`${item.employeeId}-${item.date}-${idx}`}
                className="inline-flex items-center gap-1.5 px-2 py-1 rounded text-[10px] font-medium bg-white dark:bg-amber-900/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200"
              >
                <CalendarDays className="w-2.5 h-2.5" />
                {formatDisplayDate(item.date)}
                <span className="text-amber-700 dark:text-amber-300 font-semibold">
                  {item.employeeName}
                </span>
              </span>
            ))}
            {remainingCount > 0 && (
              <span className="text-[10px] text-amber-700 dark:text-amber-400 font-medium pl-1">
                +{remainingCount} more
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onMarkAllPresent && (
              <Button
                variant="primary"
                size="sm"
                onClick={onMarkAllPresent}
                disabled={loading}
                loading={loading}
              >
                Mark All Present
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={onMarkAllAbsent}
              disabled={loading}
              loading={loading}
            >
              Mark All Absent
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => onReviewDate(reviewDate)}
              icon={<CalendarDays className="w-3.5 h-3.5" />}
            >
              Review in Sheet
            </Button>
            {(onLeaveUnmarked || onDismiss) && (
              <Button
                variant="outline"
                size="sm"
                onClick={onLeaveUnmarked ?? onDismiss}
                disabled={loading}
              >
                Leave Unmarked
              </Button>
            )}
          </div>
        </div>

        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="p-1.5 rounded-full hover:bg-amber-100 dark:hover:bg-amber-900/60 text-amber-600 dark:text-amber-400 transition-colors"
            aria-label="Dismiss this alert"
            title="Dismiss"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
};
