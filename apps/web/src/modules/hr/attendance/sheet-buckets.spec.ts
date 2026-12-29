import { describe, expect, it } from 'vitest';
import { ATTENDANCE_DAY_STATUSES, type AttendanceDayStatus } from '@ecms/contracts';
import {
  bucketOf,
  bucketQueries,
  cameIn,
  countIn,
  countsOf,
  ENDINGS,
  isIn,
  SHEET_BUCKETS,
  SHEET_GROUPS,
  picksOf,
} from './sheet-buckets';

/** One person in every status, and two who came late: one still in, one who completed the shift. */
const PEOPLE = [
  ...ATTENDANCE_DAY_STATUSES.map((status) => ({
    status,
    arrivedLateMinutes: null,
    completedShift: false,
  })),
  { status: 'checkedIn' as AttendanceDayStatus, arrivedLateMinutes: 68, completedShift: false },
  { status: 'present' as AttendanceDayStatus, arrivedLateMinutes: 20, completedShift: true },
];
const DAY = {
  byStatus: Object.fromEntries(
    ATTENDANCE_DAY_STATUSES.map((s) => [s, s === 'checkedIn' || s === 'present' ? 2 : 1]),
  ) as Record<AttendanceDayStatus, number>,
  // With the `late` and the `lateAndEarly`.
  cameLate: 3,
  cameLateDone: 1,
};

describe.each([true, false])('the tiles of the sheet (day still open: %s)', (live) => {
  const queries = bucketQueries(live);

  it('add up to everybody, so a status the contract gains cannot go uncounted', () => {
    const once = SHEET_BUCKETS.filter((key) => !ENDINGS.includes(key));
    const total = once.reduce((sum, key) => sum + countIn(queries[key], DAY), 0);
    expect(total).toBe(PEOPLE.length);
  });

  it('count the people the report puts in them', () => {
    for (const key of [...SHEET_BUCKETS, ...SHEET_GROUPS]) {
      const inIt = PEOPLE.filter((p) => isIn(key, p, live)).length;
      expect(countIn(queries[key], DAY), key).toBe(inIt);
    }
  });
});

describe('a late arrival whose hours were completed', () => {
  it('is a tile of its own: neither on time nor simply late', () => {
    const row = { status: 'present' as const, arrivedLateMinutes: 20, completedShift: true };
    expect(isIn('lateDone', row, false)).toBe(true);
    expect(isIn('late', row, false)).toBe(false);
    expect(isIn('onTime', row, false)).toBe(false);
    expect(bucketOf(row, false)).toBe('lateDone');
  });
});

describe('an arrival with no check-out', () => {
  const late = { status: 'checkedIn' as const, arrivedLateMinutes: 68, completedShift: false };
  const onTime = { ...late, arrivedLateMinutes: 0 };

  it('stays late or on time once the day is over, and is also a day with no check-out', () => {
    for (const live of [true, false]) {
      expect(isIn('late', late, live)).toBe(true);
      expect(isIn('onTime', onTime, live)).toBe(true);
      expect(isIn('noCheckOut', late, live)).toBe(!live);
    }
  });

  it('is shown as late, or as having no check-out when that is all that is wrong', () => {
    expect(bucketOf(late, false)).toBe('late');
    // Came, and is shown so: the missing check-out is said beside it.
    expect(bucketOf(onTime, false)).toBe('onTime');
    expect(bucketOf(onTime, true)).toBe('onTime');
  });

  it('leaves the people who came the sum of the late and the rest', () => {
    const counts = countsOf(DAY, false);
    expect(cameIn(counts)).toBe(counts.onTime + counts.late + counts.lateDone + counts.noCheckIn);
  });
});

describe('the days that are not work', () => {
  it('keep leave apart from a rest day and a «بدل»', () => {
    expect(bucketQueries(false).onLeave.status).toEqual(['onLeave']);
    expect(bucketQueries(false).offDay.status).toEqual([
      'weekend',
      'holiday',
      'dayOff',
      'substituteDay',
    ]);
  });
  it('leave «أخرى» out of the rest days, in a button of its own', () => {
    expect(bucketQueries(false).other.status).toEqual(['other']);
  });
});

describe('the parts of the day the HR home page opens', () => {
  it('put everybody in one part, whoever was late being among those who came', () => {
    const counts = countsOf(DAY, true);
    expect(counts.came + counts.notCome + counts.off + counts.noSchedule).toBe(PEOPLE.length);
    // The two who came late as the fixture says it, and the `late` and `lateAndEarly` statuses.
    expect(counts.anyLate).toBe(4);
  });

  it('are offered as a button only while one of them is what the page is narrowed to', () => {
    expect(picksOf('all')).toEqual(SHEET_BUCKETS);
    expect(picksOf('late')).toEqual(SHEET_BUCKETS);
    expect(picksOf('came')).toEqual(['came', ...SHEET_BUCKETS]);
  });
});
