import { describe, expect, it } from 'vitest';
import {
  ATTENDANCE_DAY_STATUSES,
  HR_DAY_PARTS,
  type AttendanceDayStatus,
  type AttendanceSheetRowDto,
} from '@ecms/contracts';
import { ATTENDED_STATUSES } from '../attendance/day-records/period-figures';
import { attendanceByBranch } from '../company-figures';
import {
  correctedLeavings,
  lastMonths,
  lastMonthsPeriod,
  monthLines,
  monthToDate,
  splitDay,
} from './dashboard-rules';

const row = (
  employeeId: string,
  status: AttendanceDayStatus,
  branchId = 'a',
  arrivedLateMinutes: number | null = null,
): AttendanceSheetRowDto =>
  ({ employeeId, status, branchId, arrivedLateMinutes }) as unknown as AttendanceSheetRowDto;

describe('the parts of a day', () => {
  it('holds every status once', () => {
    expect(Object.values(HR_DAY_PARTS).flat().sort()).toEqual([...ATTENDANCE_DAY_STATUSES].sort());
  });

  it('counts who came and who was due as the company-wide screens do', () => {
    expect([...HR_DAY_PARTS.came].sort()).toEqual([...ATTENDED_STATUSES].sort());
    for (const status of ATTENDANCE_DAY_STATUSES) {
      const [reading] = attendanceByBranch([{ branchId: 'a', status, count: 1 }]);
      const { total } = splitDay([row('1', status)], new Set(['1']));
      expect([total.came, total.came + total.notCome], status).toEqual([
        reading?.value ?? 0,
        reading?.of ?? 0,
      ]);
    }
  });

  it('puts everybody in one part, by branch and together', () => {
    const { total, byBranch } = splitDay(
      [
        row('1', 'present'),
        row('2', 'checkedIn', 'a', 12),
        row('3', 'late', 'b'),
        row('4', 'pending'),
        row('5', 'pending', 'b'),
        row('6', 'onLeave'),
        row('7', 'weekend', 'b'),
        row('8', 'noSchedule'),
      ],
      new Set(['1', '2', '3', '4']),
    );
    expect(total).toEqual({
      came: 3,
      late: 2,
      notCome: 1,
      unregistered: 1,
      off: 2,
      onLeave: 1,
      noSchedule: 1,
    });
    expect(byBranch.get('b')).toEqual({
      came: 1,
      late: 1,
      notCome: 0,
      unregistered: 1,
      off: 1,
      onLeave: 0,
      noSchedule: 0,
    });
    const { came, notCome, unregistered, off, noSchedule } = total;
    expect(came + notCome + unregistered + off + noSchedule).toBe(8);
  });

  it('never calls somebody who came unregistered, or somebody off', () => {
    const { total } = splitDay(
      [row('1', 'mission'), row('2', 'holiday'), row('3', 'other')],
      new Set(),
    );
    expect(total).toMatchObject({ came: 1, off: 2, unregistered: 0, notCome: 0 });
  });
});

describe('the months', () => {
  it('runs the month from its first day to today', () => {
    expect(monthToDate('2026-12-28')).toEqual({ from: '2026-12-01', to: '2026-12-28' });
  });

  it('ends with this month and crosses the year', () => {
    const months = lastMonths('2026-03-31');
    expect(months).toHaveLength(12);
    expect([months[0], months[10], months[11]]).toEqual(['2025-04', '2026-02', '2026-03']);
    expect(lastMonthsPeriod('2026-03-31')).toEqual({ from: '2025-04-01', to: '2026-03-31' });
  });

  it('shows a month nobody moved in as zero', () => {
    expect(
      monthLines(
        ['2026-01', '2026-02'],
        [{ id: '2026-02', people: 3 }],
        [{ id: '2025-12', people: 9 }],
      ),
    ).toEqual([
      { month: '2026-01', hired: 0, left: 0 },
      { month: '2026-02', hired: 3, left: 0 },
    ]);
  });
});

describe('a leaving corrected since', () => {
  type Step = Parameters<typeof correctedLeavings>[0][number];
  const step = (
    employeeId: string,
    type: string,
    day: string,
    changes: { field: string; to: string }[] = [],
  ): Step => ({ employeeId, type, effectiveDate: new Date(day), changes }) as unknown as Step;
  const to = (type: string | null, day: string | null): { field: string; to: string }[] => [
    ...(type === null ? [] : [{ field: 'exit.type', to: type }]),
    ...(day === null ? [] : [{ field: 'exit.effectiveDate', to: `${day}T00:00:00.000Z` }]),
  ];
  const read = (steps: Step[]): string[] =>
    correctedLeavings(steps).map(
      (one) =>
        `${String(one.employeeId)} ${one.type} ${one.effectiveDate.toISOString().slice(0, 10)}`,
    );

  it('takes the last correction, of the leaving before it alone', () => {
    const recorded = step('a', 'resignation', '2026-12-15');
    expect(
      read([
        step('a', 'resignation', '2026-01-01'),
        step('a', 'rehire', '2026-05-01'),
        recorded,
        step('a', 'exitCorrection', '2026-12-20', to('termination', '2026-12-10')),
        step('a', 'exitCorrection', '2026-12-21', to(null, '2026-12-01')),
        step('b', 'probationFail', '2026-11-01'),
        step('b', 'exitCorrection', '2026-12-21', to(null, '2026-11-05')),
      ]),
    ).toEqual([
      'a resignation 2026-01-01',
      'a termination 2026-12-01',
      'b probationFail 2026-11-05',
    ]);
    expect(recorded.effectiveDate).toEqual(new Date('2026-12-15'));
  });

  it('leaves the earlier one alone when the corrected leaving wrote no action', () => {
    expect(
      read([
        step('a', 'resignation', '2026-01-01'),
        step('a', 'rehire', '2026-05-01'),
        step('a', 'exitCorrection', '2026-12-20', to('termination', '2026-12-10')),
        step('b', 'exitCorrection', '2026-12-21', to(null, '2026-11-05')),
      ]),
    ).toEqual(['a resignation 2026-01-01']);
  });
});
