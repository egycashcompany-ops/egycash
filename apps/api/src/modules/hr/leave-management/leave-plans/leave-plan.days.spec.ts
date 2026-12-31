// Which days of the leave year may be proposed (leave design §19).
import { describe, expect, it } from 'vitest';
import { filedDays, isOpenDay, type PlanCalendar } from './leave-plan.days';

/** Leave year 2027 on Sunday 10 January, with 25 January a public holiday. */
const CALENDAR: PlanCalendar = {
  from: '2026-12-25',
  to: '2027-12-24',
  today: '2027-01-10',
  weekendDays: [5, 6],
  holidays: new Set(['2027-01-25']),
};

const leave = (startDate: string, endDate: string, returned: string | null = null) => ({
  startDate: new Date(startDate),
  endDate: new Date(endDate),
  actualReturnDate: returned === null ? null : new Date(returned),
});

describe('the days filed leaves take', () => {
  it('are the working days of each, once and in order', () => {
    expect(
      filedDays(CALENDAR, [
        leave('2027-01-24', '2027-01-26'),
        leave('2027-01-13', '2027-01-17'),
        leave('2027-01-13', '2027-01-13'),
      ]),
    ).toEqual(['2027-01-13', '2027-01-14', '2027-01-17', '2027-01-24', '2027-01-26']);
  });

  it('stop the day before an early return, and at the ends of the leave year', () => {
    expect(filedDays(CALENDAR, [leave('2027-01-03', '2027-01-07', '2027-01-05')])).toEqual([
      '2027-01-03',
      '2027-01-04',
    ]);
    expect(filedDays(CALENDAR, [leave('2027-01-03', '2027-01-07', '2027-01-03')])).toEqual([]);
    expect(filedDays(CALENDAR, [leave('2026-12-23', '2026-12-27')])).toEqual(['2026-12-27']);
    expect(filedDays(CALENDAR, [leave('2027-12-23', '2027-12-30')])).toEqual(['2027-12-23']);
  });
});

describe('a day that may be proposed', () => {
  const open = (day: string): boolean => isOpenDay(CALENDAR, new Set(['2027-01-12']), day);

  it('is a working day from today to the end of the leave year', () => {
    expect(['2027-01-10', '2027-01-11', '2027-12-23'].map(open)).toEqual([true, true, true]);
  });

  it('is not one that passed, rested, was a holiday, has leave filed or is in another year', () => {
    expect(
      ['2027-01-07', '2027-01-15', '2027-01-16', '2027-01-25', '2027-01-12', '2027-12-26'].filter(
        open,
      ),
    ).toEqual([]);
  });
});
