// Who came back, who left, and what is missing from their history: the rules, without a database.
import { describe, expect, it } from 'vitest';
import { type ImportedPeriod } from '../modules/hr/employee-management/employees';
import {
  endedOnRecord,
  leaverStanding,
  missingPeriods,
  servingSince,
  type EmploymentOnRecord,
} from './past-employment';

const on = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);
const past = (hired: string, left: string): ImportedPeriod => ({
  hiredAt: on(hired),
  exitedAt: on(left),
  exitType: 'resignation',
  reason: null,
});
/** On duty since `hired`, and in the system since `entered`. */
const serving = (hired: string, entered: string): EmploymentOnRecord => ({
  status: 'active',
  hiredAt: on(hired),
  employmentPeriods: [{ hiredAt: on(hired), exitedAt: null }],
  createdAt: on(entered),
});

describe('where somebody on duty stands when the file says they left', () => {
  it('came back: the employment they are serving began after the one in the file', () => {
    const record = serving('2024-02-01', '2026-10-01');
    expect(leaverStanding(record, past('2019-01-01', '2021-02-28'))).toBe('cameBack');
  });

  it('came back the very day the old employment ended', () => {
    const record = serving('2021-03-01', '2026-10-01');
    expect(leaverStanding(record, past('2019-01-01', '2021-03-01'))).toBe('cameBack');
  });

  it('left: they were on duty here when the employment ended', () => {
    const record = serving('2019-01-01', '2026-10-01');
    expect(leaverStanding(record, past('2019-01-01', '2026-11-15'))).toBe('left');
    // Entered and gone the same day.
    expect(leaverStanding(record, past('2019-01-01', '2026-10-01'))).toBe('left');
  });

  it('is not told from the hire date alone: an exit before they were entered here is unsettled', () => {
    const record = serving('2019-01-01', '2026-10-01');
    expect(leaverStanding(record, past('2019-01-01', '2021-02-28'))).toBe('unsettled');
    // The hire date on record falls inside the file's employment.
    expect(
      leaverStanding(serving('2020-05-01', '2026-10-01'), past('2019-01-01', '2021-02-28')),
    ).toBe('unsettled');
  });

  it('left on the day they were hired, and never counted as somebody who came back that day', () => {
    const record = serving('2026-11-01', '2026-11-01');
    expect(leaverStanding(record, past('2026-11-01', '2026-11-01'))).toBe('left');
  });

  it('cannot tell which of two employments ended, when the one in the file is closed here already', () => {
    const record: EmploymentOnRecord = {
      ...serving('2026-11-20', '2026-10-01'),
      employmentPeriods: [
        { hiredAt: on('2019-01-01'), exitedAt: on('2026-11-10') },
        { hiredAt: on('2026-11-20'), exitedAt: null },
      ],
    };
    const late = past('2019-01-01', '2026-11-25');
    expect(leaverStanding(record, late)).toBe('alreadyEnded');
    expect(endedOnRecord(record, late)).toEqual(on('2026-11-10'));
    // The end of the one they are serving is theirs, and before it began they had come back.
    expect(leaverStanding(record, past('2026-11-20', '2026-12-10'))).toBe('left');
    expect(leaverStanding(record, past('2019-01-01', '2026-11-12'))).toBe('cameBack');
  });

  it('reads the hire date alone on a record that has no periods', () => {
    const record: EmploymentOnRecord = {
      ...serving('2024-02-01', '2026-10-01'),
      employmentPeriods: [],
    };
    expect(servingSince(record)).toEqual(on('2024-02-01'));
    expect(leaverStanding(record, past('2019-01-01', '2021-02-28'))).toBe('cameBack');
  });

  it('counts the day somebody was entered in Cairo, not in UTC', () => {
    // 23:30 UTC on 30 September is already 1 October in Cairo.
    const record = {
      ...serving('2019-01-01', '2026-10-01'),
      createdAt: new Date('2026-09-30T23:30:00.000Z'),
    };
    expect(leaverStanding(record, past('2019-01-01', '2026-09-30'))).toBe('unsettled');
  });
});

describe('the employments a record does not have', () => {
  it('is every old one of somebody who came back, in the file’s order', () => {
    const record = serving('2024-02-01', '2026-10-01');
    const file = [past('2015-01-01', '2016-06-30'), past('2019-01-01', '2021-02-28')];
    expect(missingPeriods(record, file)).toEqual(file);
  });

  it('is nothing when they are already on record, whatever the exit date says', () => {
    const record: EmploymentOnRecord = {
      ...serving('2024-02-01', '2026-10-01'),
      employmentPeriods: [
        { hiredAt: on('2019-01-01'), exitedAt: on('2021-02-28') },
        { hiredAt: on('2024-02-01'), exitedAt: null },
      ],
    };
    expect(missingPeriods(record, [past('2019-01-01', '2021-02-28')])).toEqual([]);
    expect(missingPeriods(record, [past('2019-01-01', '2021-03-15')])).toEqual([]);
    expect(missingPeriods(record, [past('2019-01-15', '2021-02-28')])).toEqual([]);
  });

  it('is never one that runs into the employment they are serving', () => {
    const record = serving('2020-05-01', '2026-10-01');
    expect(missingPeriods(record, [past('2019-01-01', '2021-02-28')])).toEqual([]);
  });

  it('may end the day the next one begins', () => {
    const record = serving('2021-03-01', '2026-10-01');
    const file = [past('2019-01-01', '2021-03-01')];
    expect(missingPeriods(record, file)).toEqual(file);
  });

  it('reads the hire date and the exit of somebody gone whose record has no periods', () => {
    const record: EmploymentOnRecord = {
      status: 'exited',
      hiredAt: on('2019-01-01'),
      exit: { type: 'resignation', effectiveDate: on('2021-02-28') },
      createdAt: on('2026-10-01'),
    };
    const later = past('2022-01-01', '2023-01-31');
    expect(missingPeriods(record, [past('2019-01-01', '2021-02-28'), later])).toEqual([later]);
  });
});
