// A PERIOD OF THE SHEET, ADDED UP PER PERSON. PURE: handed each date's lines, hands back one line each.
//
// The adding is `periodFigures`, the same that the employee's own page reads, so a month in this report
// and the same month on that page are one set of numbers.
import type { AttendancePeriodLineDto, AttendanceSheetRowDto } from '@ecms/contracts';
import { periodFigures, type FigureRow } from './period-figures';

const instant = (at: string | null | undefined): Date | null => (at == null ? null : new Date(at));

export interface PeriodTally {
  add: (rows: readonly AttendanceSheetRowDto[]) => void;
  /** By branch, then by name. */
  lines: () => AttendancePeriodLineDto[];
}

/** `today`: the date still being lived, on which somebody who has not checked out is still at work. */
export const addUpPeriod = (today: string): PeriodTally => {
  const people = new Map<string, { who: AttendanceSheetRowDto; days: FigureRow[] }>();
  return {
    add: (rows) => {
      for (const row of rows) {
        const times = row.day ?? row.provisionalDay;
        const stillIn = row.status === 'checkedIn' && row.date.slice(0, 10) === today;
        const person = people.get(row.employeeId) ?? { who: row, days: [] };
        person.days.push({
          status: row.status,
          // Left out of the days with no check-out, which are told by an arrival with nothing after it.
          firstInAt: stillIn ? null : instant(times?.firstInAt),
          lastOutAt: instant(times?.lastOutAt),
          figures: row.figures,
          arrivedLateMinutes: row.arrivedLateMinutes,
          completedShift: row.completedShift,
        });
        people.set(row.employeeId, person);
      }
    },
    lines: () =>
      [...people.values()]
        .map(({ who, days }): AttendancePeriodLineDto => {
          const all = periodFigures(days);
          return {
            employeeId: who.employeeId,
            employeeCode: who.employeeCode,
            employeeName: who.employeeName,
            employeeBranch: who.employeeBranch,
            employeeDepartment: who.employeeDepartment,
            daysPresent: all.daysPresent,
            daysExpected: all.daysExpected,
            lateDays: all.lateDays,
            lateDoneDays: all.lateDoneDays,
            lateMinutesTotal: all.lateMinutesTotal,
            absentDays: all.absentDays,
            incompleteDays: all.incompleteDays,
            totalWorkedMinutes: all.totalWorkedMinutes,
            shortfallMinutesTotal: all.shortfallMinutesTotal,
            overtimeMinutesTotal: days.reduce(
              (sum, day) => sum + (day.figures.overtimeMinutes ?? 0),
              0,
            ),
          };
        })
        .sort(
          (a, b) =>
            (a.employeeBranch?.ar ?? '').localeCompare(b.employeeBranch?.ar ?? '', 'ar') ||
            a.employeeName.localeCompare(b.employeeName, 'ar'),
        ),
  };
};
