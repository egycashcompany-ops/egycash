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

describe('the card’s holds and spent phone punches', () => {
  it('carry when a punch would no longer be folded into the last scan, whatever scan it was', () => {
    // A reader check-out pressed by mistake at 08:50 and the phone's check-in at 08:55: the engine
    // folds the check-in into the reader's scan. The card measured only from the check-in, so it
    // offered a punch that could never count — and written, it spent the day's one check-in.
    const carries: Has<MyMobileAttendanceDto, 'retapOpensAt'> = true;
    const held: MyMobileAttendanceDto['retapOpensAt'] = '2026-11-30T07:00:00.000Z';
    expect([carries, held]).toEqual([true, '2026-11-30T07:00:00.000Z']);
  });

  it('say which of the work date’s phone punches are already recorded', () => {
    const recorded: MyMobileAttendanceDto['phoneRecorded'] = { in: true, out: false };
    expect(recorded).toEqual({ in: true, out: false });
  });
});

describe('a punch names the work date its card offered it for', () => {
  const punch = {
    kind: 'out',
    position: { lat: 30.0444, lng: 31.2357, accuracyMeters: 10, fixedAt: '2026-11-30T14:00:00Z' },
    keyId: 'k-this-phone-0000000001',
    deviceSignature: 'A'.repeat(86),
    assertion: {
      id: 'Y3JlZA',
      rawId: 'Y3JlZA',
      type: 'public-key',
      response: { clientDataJSON: 'e30', authenticatorData: 'AAAA', signature: 'AAAA' },
      clientExtensionResults: {},
    },
  };

  it('takes a real day, and a punch from a page loaded before the field existed', () => {
    expect(mobile.MobilePunchSchema.parse({ ...punch, workDate: '2026-11-29' }).workDate).toBe(
      '2026-11-29',
    );
    expect(mobile.MobilePunchSchema.parse(punch).workDate).toBeUndefined();
  });

  it('refuses anything that is not a real day', () => {
    for (const workDate of ['2026-11-31', '29/11/2026', '2026-11-29T00:00:00Z', '']) {
      expect(mobile.MobilePunchSchema.safeParse({ ...punch, workDate }).success).toBe(false);
    }
  });

  it('is answered with what became of it — only `recorded` wrote anything', () => {
    expect(mobile.MOBILE_PUNCH_OUTCOMES).toEqual(['recorded', 'held', 'stale', 'alreadyRecorded']);
    const carries: Has<mobile.MobilePunchResultDto, 'outcome'> = true;
    expect(carries).toBe(true);
  });
});
