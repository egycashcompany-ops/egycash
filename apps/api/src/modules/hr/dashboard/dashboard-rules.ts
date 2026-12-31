// What the HR home page counts, once the rows are read. Pure: rows in, figures out.
import {
  EMPLOYEE_EXIT_TYPES,
  HR_DAY_PARTS,
  addDaysYmd,
  arrivedLate,
  type AttendanceSheetRowDto,
  type HrDashboardDayDto,
  type HrDashboardMonthDto,
  type HrDashboardPeriodDto,
  type HrDayPart,
} from '@ecms/contracts';
import { type EmployeeActionDoc } from '../employee-management/employee-actions';

const TURNOVER_MONTHS = 12;

const monthStart = (ymd: string): string => `${ymd.slice(0, 7)}-01`;

/** The month so far. */
export const monthToDate = (today: string): HrDashboardPeriodDto => ({
  from: monthStart(today),
  to: today,
});

/** The twelve calendar months ending with this one, the oldest first ('YYYY-MM'). */
export const lastMonths = (today: string): string[] => {
  const months: string[] = [];
  let day = today;
  for (let index = 0; index < TURNOVER_MONTHS; index += 1) {
    months.unshift(day.slice(0, 7));
    day = addDaysYmd(monthStart(day), -1);
  }
  return months;
};

export const lastMonthsPeriod = (today: string): HrDashboardPeriodDto => ({
  from: `${lastMonths(today)[0] ?? today.slice(0, 7)}-01`,
  to: today,
});

/** Every month in its place: one nobody came in or left in is a zero, not a gap. */
export const monthLines = (
  months: readonly string[],
  hired: readonly { id: string; people: number }[],
  left: readonly { id: string; people: number }[],
): HrDashboardMonthDto[] => {
  const of = (lines: readonly { id: string; people: number }[], month: string): number =>
    lines.find((line) => line.id === month)?.people ?? 0;
  return months.map((month) => ({ month, hired: of(hired, month), left: of(left, month) }));
};

const PART_OF = new Map(
  (Object.keys(HR_DAY_PARTS) as HrDayPart[]).flatMap((part) =>
    HR_DAY_PARTS[part].map((status) => [status as AttendanceSheetRowDto['status'], part] as const),
  ),
);

const emptyDay = (): HrDashboardDayDto => ({
  came: 0,
  late: 0,
  notCome: 0,
  unregistered: 0,
  off: 0,
  onLeave: 0,
  noSchedule: 0,
});

type DayRow = Pick<
  AttendanceSheetRowDto,
  'employeeId' | 'branchId' | 'status' | 'arrivedLateMinutes'
>;

/** A day's sheet split into the page's parts, together and by branch. */
export const splitDay = (
  rows: readonly DayRow[],
  registered: ReadonlySet<string>,
): { total: HrDashboardDayDto; byBranch: Map<string, HrDashboardDayDto> } => {
  const total = emptyDay();
  const byBranch = new Map<string, HrDashboardDayDto>();
  for (const row of rows) {
    const branch = byBranch.get(row.branchId) ?? emptyDay();
    byBranch.set(row.branchId, branch);
    const part = PART_OF.get(row.status) ?? 'notCome';
    for (const day of [total, branch]) {
      if (part === 'notCome' && !registered.has(row.employeeId)) day.unregistered += 1;
      else day[part] += 1;
      if (part === 'came' && arrivedLate(row)) day.late += 1;
      if (row.status === 'onLeave') day.onLeave += 1;
    }
  }
  return { total, byBranch };
};

/** What ends an employment: each exit, and a probation that was not passed. */
export const LEAVING_TYPES = [...EMPLOYEE_EXIT_TYPES, 'probationFail'] as const;

type Step = Pick<EmployeeActionDoc, 'employeeId' | 'type' | 'effectiveDate' | 'changes'>;

/**
 * Each leaving with the kind and the day it was corrected to, out of the leavings, the rehires and the
 * corrections of these people, each person's in order. The action that recorded a leaving stays as it was
 * written, and a correction is about the one before it; after a rehire, about one that wrote no action.
 */
export const correctedLeavings = <A extends Step>(inOrder: readonly A[]): A[] => {
  const leavings: A[] = [];
  let current: A | null = null;
  for (const action of inOrder) {
    if (action.type === 'rehire') {
      current = null;
    } else if (action.type !== 'exitCorrection') {
      current = { ...action };
      leavings.push(current);
    } else if (current !== null && String(current.employeeId) === String(action.employeeId)) {
      for (const { field, to } of action.changes) {
        if (field === 'exit.type') current.type = to as A['type'];
        if (field === 'exit.effectiveDate') current.effectiveDate = new Date(String(to));
      }
    }
  }
  return leavings;
};
