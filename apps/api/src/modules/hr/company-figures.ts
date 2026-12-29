// What HR tells the company-wide screens (docs/12-planning/executive-module-design.md §4).
//
// ATTENDANCE: of the people who were due at work, how many came. A day off, a holiday, a leave and
// a day with no shift are nobody's absence, so they are out of both numbers. This is not the daily
// sheet's percentage, which is out of everybody on it, whether they were due or not.
//
// Today is resolved live, as the sheet resolves it: somebody who has not arrived has no stored row
// yet, and a rate over the stored rows alone would read near 100% every morning. The days before it
// are the stored rows the nightly job wrote for everybody.
import {
  EMPLOYED_STATUSES,
  LINKABLE_JOB_REQUISITION_STATUSES,
  addDaysYmd,
  cairoYmd,
  ymdToUtcDate,
  type AttendanceDayStatus,
  type CompanyFigureBranch,
} from '@ecms/contracts';
import {
  branchCounts,
  branchReading,
  registerCompanyFigures,
  type CompanyFiguresWindow,
} from '../../platform/company-figures';
import { dayRecordRepository, dayRecordService } from './attendance/day-records';
import { ATTENDED_STATUSES } from './attendance/day-records/period-figures';
import { employeeRepository } from './employee-management/employees';
import { leaveRequestRepository } from './leave-management/leave-requests';
import { jobRequisitionRepository } from './recruitment/job-requisitions/job-requisition.repository';

const NOT_DUE: readonly AttendanceDayStatus[] = [
  'weekend',
  'holiday',
  'dayOff',
  'substituteDay',
  'onLeave',
  'other',
  'noSchedule',
];

export interface AttendanceCount {
  branchId: string | null;
  status: AttendanceDayStatus;
  count: number;
}

/** Pure: came and were due, per branch. */
export const attendanceByBranch = (rows: readonly AttendanceCount[]): CompanyFigureBranch[] => {
  const byBranch = new Map<string | null, { value: number; of: number }>();
  for (const { branchId, status, count } of rows) {
    if (NOT_DUE.includes(status)) continue;
    const at = byBranch.get(branchId) ?? { value: 0, of: 0 };
    byBranch.set(branchId, {
      value: at.value + (ATTENDED_STATUSES.includes(status) ? count : 0),
      of: at.of + count,
    });
  }
  return [...byBranch].map(([branchId, counts]) => ({ branchId, ...counts }));
};

const storedDays = async (from: string, to: string): Promise<AttendanceCount[]> => {
  if (from > to) return [];
  const byBranch = await dayRecordRepository.countByStatusGrouped('branchId', {
    workDate: { $gte: ymdToUtcDate(from), $lte: ymdToUtcDate(to) },
  });
  return Object.entries(byBranch).flatMap(([branchId, statuses]) =>
    Object.entries(statuses).map(([status, count]) => ({
      branchId: branchId === 'null' ? null : branchId,
      status: status as AttendanceDayStatus,
      count,
    })),
  );
};

const liveDay = async (day: string): Promise<AttendanceCount[]> =>
  (await dayRecordService.resolveSheetDay({ date: ymdToUtcDate(day) })).rows.map((row) => ({
    branchId: row.branchId,
    status: row.status,
    count: 1,
  }));

const attendanceOver = async ({ from, to, now }: CompanyFiguresWindow) => {
  const today = cairoYmd(now);
  const coversToday = from <= today && today <= to;
  const [past, live] = await Promise.all([
    storedDays(from, coversToday ? addDaysYmd(today, -1) : to),
    coversToday ? liveDay(today) : Promise.resolve([]),
  ]);
  return branchReading('attendance', attendanceByBranch([...past, ...live]));
};

export const registerHrCompanyFigures = (): void => {
  registerCompanyFigures({
    moduleId: 'hr',
    keys: ['attendance'],
    read: async (window) => [await attendanceOver(window)],
  });
  registerCompanyFigures({
    moduleId: 'hr',
    keys: ['employees', 'employeesOnLeave', 'requisitionsOpen'],
    read: async ({ now }) => {
      const today = ymdToUtcDate(cairoYmd(now));
      const [employees, onLeave, requisitions] = await Promise.all([
        // Somebody else's people working here are not the company's headcount.
        employeeRepository.countBy('branchId', {
          status: { $in: [...EMPLOYED_STATUSES] },
          origin: { $ne: 'external' },
        }),
        leaveRequestRepository.countBy('branchId', {
          status: { $in: ['approved', 'active'] },
          startDate: { $lte: today },
          endDate: { $gte: today },
        }),
        jobRequisitionRepository.countBy('branchId', {
          status: { $in: [...LINKABLE_JOB_REQUISITION_STATUSES] },
        }),
      ]);
      return [
        branchCounts('employees', employees),
        branchCounts('employeesOnLeave', onLeave),
        branchCounts('requisitionsOpen', requisitions),
      ];
    },
  });
};
