// The months the proposal's calendar draws, and the periods its days read as (leave design §19).
import { describe, expect, it } from 'vitest';
import { isoWeekday, monthsBetween, planPeriods } from './leave-plan';

describe('the months of a leave year', () => {
  const months = monthsBetween('2026-12-25', '2027-12-24');

  it('run from 25 December to 24 December, each day once', () => {
    expect(months.map((month) => month.key)).toEqual([
      '2026-12',
      ...Array.from({ length: 12 }, (_, i) => `2027-${String(i + 1).padStart(2, '0')}`),
    ]);
    const days = months.flatMap((month) => month.days);
    expect(days).toHaveLength(365);
    expect([days[0], days[days.length - 1]]).toEqual(['2026-12-25', '2027-12-24']);
  });

  it('start each month under its own weekday, Saturday first', () => {
    // 25 December 2026 and 1 January 2027 are Fridays; 1 May 2027 is a Saturday.
    const pads = new Map(months.map((month) => [month.key, month.pad]));
    expect([pads.get('2026-12'), pads.get('2027-01'), pads.get('2027-05')]).toEqual([6, 6, 0]);
  });
});

describe('the proposed periods', () => {
  const isOff = (day: string): boolean => day === '2027-01-25' || [5, 6].includes(isoWeekday(day));

  it('join over the days nobody works, and count the working days alone', () => {
    // Thursday, then Sunday; the holiday of the 25th stands between Sunday and Tuesday.
    expect(planPeriods(['2027-01-26', '2027-01-21', '2027-01-24'], isOff)).toEqual([
      { from: '2027-01-21', to: '2027-01-26', days: 3 },
    ]);
  });

  it('break at a working day left out', () => {
    expect(planPeriods(['2027-02-14', '2027-02-16', '2027-02-17'], isOff)).toEqual([
      { from: '2027-02-14', to: '2027-02-14', days: 1 },
      { from: '2027-02-16', to: '2027-02-17', days: 2 },
    ]);
    expect(planPeriods([], isOff)).toEqual([]);
  });
});
