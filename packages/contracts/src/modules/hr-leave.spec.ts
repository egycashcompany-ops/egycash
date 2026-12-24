// The leave year (L12), the balance nobody files (L11) and the past-period note (L13), as the owner
// set them on 2026-12-23. The API and the web read all three from here.
import { describe, expect, it } from 'vitest';
import {
  CreateLeaveTypeSchema,
  isPastPeriodLeave,
  isRequestableLeaveType,
  leaveYearEnd,
  leaveYearOf,
  leaveYearStart,
} from './hr-leave.js';

const day = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);

describe('the leave year', () => {
  it('begins on 25 December and ends on the next 24 December', () => {
    expect(
      ['2026-12-24', '2026-12-25', '2026-12-31', '2027-01-01', '2027-12-24'].map((d) =>
        leaveYearOf(day(d)),
      ),
    ).toEqual([2026, 2027, 2027, 2027, 2027]);
    expect(leaveYearStart(2027)).toEqual(day('2026-12-25'));
    expect(leaveYearEnd(2027)).toEqual(day('2027-12-24'));
  });
});

describe('the leaves somebody can file', () => {
  it('leaves out «سنوية», the balance regular and casual leave are taken from', () => {
    expect(isRequestableLeaveType({ code: 'ANNUAL' })).toBe(false);
    for (const code of ['REGULAR', 'CASUAL', 'SICK', 'UMRAH', 'EXAMS', 'MARRIAGE', 'DEATH']) {
      expect(isRequestableLeaveType({ code }), code).toBe(true);
    }
  });

  it('takes none of the four limits the owner took out', () => {
    const name = { ar: 'إجازة دراسية', en: 'Study leave' };
    const type = { code: 'STUDY', name, balanceSource: 'none' };
    expect(CreateLeaveTypeSchema.safeParse(type).success).toBe(true);
    for (const limit of ['minNoticeDays', 'backdateDays', 'maxPerYearDays', 'maxPerOccasionDays']) {
      expect(CreateLeaveTypeSchema.safeParse({ ...type, [limit]: 3 }).success, limit).toBe(false);
    }
  });
});

describe('a leave for a past period', () => {
  it('is one filed after its first day, by the Cairo date', () => {
    expect(
      isPastPeriodLeave({ startDate: '2026-12-20', filedAt: '2026-12-23T09:00:00.000Z' }),
    ).toBe(true);
    expect(
      isPastPeriodLeave({ startDate: '2026-12-23', filedAt: '2026-12-23T09:00:00.000Z' }),
    ).toBe(false);
    expect(
      isPastPeriodLeave({ startDate: '2027-01-02', filedAt: '2026-12-23T09:00:00.000Z' }),
    ).toBe(false);
    // 22:30 UTC is already the 24th in Cairo.
    expect(
      isPastPeriodLeave({ startDate: '2026-12-23', filedAt: '2026-12-23T22:30:00.000Z' }),
    ).toBe(true);
  });
});
