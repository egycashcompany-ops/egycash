// The phone check-in's card contract (D13), pinned where it moved when the phone was re-based on
// the attendance engine: the re-tap gap is the ORGANIZATION'S SETTING, carried on the card, never
// a constant of its own; and the card's expectation may be a working pattern with no shift name.
import { describe, expect, it } from 'vitest';
import * as contracts from '../index.js';
import { HrAttendanceSettingKeys } from './hr-attendance.js';
import * as mobile from './hr-attendance-mobile.js';
import { type MyMobileAttendanceDto, type MyPunchDto } from './hr-attendance-mobile.js';

type Has<T, K extends PropertyKey> = K extends keyof T ? true : false;
type Shift = NonNullable<MyMobileAttendanceDto['shift']>;

describe('the card’s re-tap gap', () => {
  it('is the engine’s setting, not a constant of the phone’s', () => {
    // `DUPLICATE_PUNCH_WINDOW_MINUTES` (15) counted a check-out within it as the check-in again,
    // while the day row collapsed re-taps by `hr.attendance.minPunchGapMinutes` (10 by default,
    // HR's to change). Two numbers for one rule meant the card and the day row could disagree
    // about whether the same check-out counted. There is one number now, and it is the setting.
    expect('DUPLICATE_PUNCH_WINDOW_MINUTES' in mobile).toBe(false);
    expect('DUPLICATE_PUNCH_WINDOW_MINUTES' in contracts).toBe(false);
    expect(HrAttendanceSettingKeys.MinPunchGapMinutes).toBe('hr.attendance.minPunchGapMinutes');
  });

  it('travels on the card, beside the counted check-in it is measured from', () => {
    const carries: Has<MyMobileAttendanceDto, 'minPunchGapMinutes'> = true;
    const gap: MyMobileAttendanceDto['minPunchGapMinutes'] = 10;
    expect([carries, gap]).toEqual([true, 10]);
  });
});

describe('the card’s expectation', () => {
  it('may be a pattern with no name — the department’s hours or the branch default', () => {
    // A pattern is not a shift document: naming it would claim a shift nobody assigned.
    const pattern: Shift = {
      name: null,
      startTime: '09:00',
      endTime: '17:00',
      crossesMidnight: false,
    };
    const assigned: Shift = {
      name: 'الوردية الصباحية',
      startTime: '09:00',
      endTime: '17:00',
      crossesMidnight: false,
    };
    expect([pattern.name, assigned.name]).toEqual([null, 'الوردية الصباحية']);
  });
});

describe('the card’s punches', () => {
  it('carry what the scan said, so a last scan is never read as a check-out', () => {
    // With nobody checked out, the engine reports the last later scan as the departure — a
    // lunch-break code mapped to `unknown`. Without the direction the card read it as the day's
    // check-out and hid the button that closes the day.
    const lastScan: MyPunchDto = {
      at: '2026-11-30T11:00:00.000Z',
      origin: 'device',
      areaName: null,
      direction: 'unknown',
    };
    const carries: Has<MyPunchDto, 'direction'> = true;
    expect([carries, lastScan.direction]).toEqual([true, 'unknown']);
  });

  it('come with the instant the work date opens, when it has not yet', () => {
    // Before a date's punch window opens no day can count a punch: the server writes none, and
    // the card holds its button until then.
    const carries: Has<MyMobileAttendanceDto, 'dayOpensAt'> = true;
    const open: MyMobileAttendanceDto['dayOpensAt'] = null;
    const waits: MyMobileAttendanceDto['dayOpensAt'] = '2026-11-30T14:00:00.000Z';
    expect([carries, open, waits]).toEqual([true, null, '2026-11-30T14:00:00.000Z']);
  });
});
