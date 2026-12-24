import { describe, expect, it } from 'vitest';
import { NO_FIGURES, type AttendanceSheetRowDto } from '@ecms/contracts';
import { addUpPeriod } from './period-report';

const row = (
  name: string,
  branch: string,
  over: Partial<AttendanceSheetRowDto> = {},
): AttendanceSheetRowDto =>
  ({
    employeeId: name,
    employeeCode: name,
    employeeName: name,
    employeeBranch: { ar: branch, en: branch },
    employeeDepartment: null,
    status: 'absent',
    day: null,
    provisionalDay: null,
    figures: NO_FIGURES,
    date: '2026-12-21',
    ...over,
  }) as unknown as AttendanceSheetRowDto;
const worked = (date: string, lateMinutes: number): Partial<AttendanceSheetRowDto> => ({
  status: lateMinutes > 0 ? 'late' : 'present',
  provisionalDay: { firstInAt: `${date}T07:00:00.000Z`, lastOutAt: `${date}T15:00:00.000Z` },
  figures: { ...NO_FIGURES, workedMinutes: 480, lateMinutes, overtimeMinutes: 10 },
});

describe('a period of the sheet, added up per person', () => {
  it('gives each person one line for all their dates', () => {
    const period = addUpPeriod('2026-12-24');
    period.add([row('a', 'x', worked('2026-12-21', 0))]);
    period.add([row('a', 'x', worked('2026-12-22', 25))]);
    period.add([row('a', 'x')]);
    period.add([row('a', 'x', { status: 'weekend' })]);
    expect(period.lines()).toEqual([
      expect.objectContaining({
        employeeId: 'a',
        daysPresent: 2,
        daysExpected: 3,
        lateDays: 1,
        lateMinutesTotal: 25,
        absentDays: 1,
        totalWorkedMinutes: 960,
        overtimeMinutesTotal: 20,
      }),
    ]);
  });

  it('counts a late arrival whose hours were completed', () => {
    const period = addUpPeriod('2026-12-24');
    const late = { ...worked('2026-12-21', 0), arrivedLateMinutes: 40 };
    period.add([row('a', 'x', { ...late, completedShift: true })]);
    expect(period.lines()[0]).toMatchObject({
      lateDays: 1,
      lateDoneDays: 1,
      lateMinutesTotal: 40,
    });
  });

  it('does not call somebody still at work today a day with no check-out', () => {
    const open = (date: string) =>
      row('a', 'x', {
        date,
        status: 'checkedIn',
        provisionalDay: { firstInAt: `${date}T07:00:00.000Z`, lastOutAt: null },
      });
    const period = addUpPeriod('2026-12-24');
    period.add([open('2026-12-23')]);
    period.add([open('2026-12-24')]);
    expect(period.lines()[0]).toMatchObject({ daysPresent: 2, incompleteDays: 1 });
  });

  it('keeps the people of a branch together, each branch by name', () => {
    const period = addUpPeriod('2026-12-24');
    period.add([row('c', 'x'), row('a', 'y'), row('b', 'x')]);
    expect(period.lines().map((line) => line.employeeId)).toEqual(['b', 'c', 'a']);
  });
});
