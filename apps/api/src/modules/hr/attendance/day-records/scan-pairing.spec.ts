// Which day a scan belongs to when nobody has said when the person works — the owner's ruling of
// 23 December: attendance is a check-in and a check-out, tied to no shift. The cases below are the
// ones that used to need a shift to come out right (a night, a 24-hour guard, a late exit), and the
// ones that must NOT be joined now that nothing says when a day ends.
import { describe, expect, it } from 'vitest';
import { cairoInstant, deriveDay, type DeriveDayInput, type EnginePunch } from './derive-day';
import { openCheckInMs, punchesByScan, scanDayWindow, scanWindowFor } from './scan-pairing';

const BRANCH = 'branch-1';
const day = (d: number): Date => new Date(Date.UTC(2026, 11, d));
const at = (d: number, h: number, m = 0): Date =>
  cairoInstant(day(d), `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
const scan = (
  instant: Date,
  direction: EnginePunch['direction'],
  over: Partial<EnginePunch> = {},
): EnginePunch => ({ at: instant, direction, source: 'device', branchIdAtPunch: BRANCH, ...over });
const phone = (instant: Date, direction: 'in' | 'out', workDate: Date): EnginePunch =>
  scan(instant, direction, { source: 'mobile', workDate });

const LIMIT = openCheckInMs(null);
/** Every date's scans, from the same list — so a scan counted twice or on no day shows. */
const split = (punches: EnginePunch[], dates: number[], limit = LIMIT): EnginePunch[][] =>
  dates.map((d) => punchesByScan(day(d), punches, limit));

const derive = (d: number, punches: EnginePunch[], over: Partial<DeriveDayInput> = {}) =>
  deriveDay({
    workDate: day(d),
    employed: true,
    leave: null,
    holiday: false,
    weekend: false,
    shift: null,
    punches: punchesByScan(day(d), punches, LIMIT),
    employeeBranchId: BRANCH,
    decision: null,
    minPunchGapMinutes: 10,
    countAbsence: false,
    workingTimes: false,
    now: at(28, 12),
    ...over,
  });

describe('a check-out belongs to the check-in it closes', () => {
  it('a night: in at 20:00, out at 08:00 is one day, the evening’s', () => {
    const night = [scan(at(20, 20), 'in'), scan(at(21, 8), 'out')];
    expect(split(night, [20, 21])).toEqual([night, []]);
    expect(derive(20, night)).toMatchObject({
      status: 'present',
      firstInAt: at(20, 20),
      lastOutAt: at(21, 8),
      workedMinutes: 720,
      lateMinutes: 0,
      overtimeMinutes: 0,
      requiredMinutes: null,
    });
    expect(derive(21, night)?.status).toBe('noRecord');
  });

  it('a week of nights: each holds its own two scans', () => {
    const nights = [20, 21, 22].flatMap((d) => [
      scan(at(d, 19, 55), 'in'),
      scan(at(d + 1, 8, 5), 'out'),
    ]);
    expect(split(nights, [20, 21, 22, 23])).toEqual([
      nights.slice(0, 2),
      nights.slice(2, 4),
      nights.slice(4, 6),
      [],
    ]);
  });

  it('what came before that check-out in the morning goes with it, and so does a second press', () => {
    const scans = [
      scan(at(20, 20), 'in'),
      scan(at(21, 2), 'unknown'),
      scan(at(21, 8), 'out'),
      scan(at(21, 8, 15), 'out'),
      scan(at(21, 20), 'in'),
    ];
    expect(split(scans, [20, 21])).toEqual([scans.slice(0, 4), scans.slice(4)]);
  });

  it('out after midnight closes a day started in the morning, until 03:00', () => {
    const late = [scan(at(20, 9), 'in'), scan(at(21, 2, 59), 'out')];
    expect(split(late, [20, 21])).toEqual([late, []]);
  });

  it('back in the evening after a full day: that night’s exit is not the next morning’s', () => {
    const scans = [
      scan(at(20, 9), 'in'),
      scan(at(20, 17), 'out'),
      scan(at(20, 22), 'in'),
      scan(at(21, 6), 'out'),
    ];
    expect(split(scans, [20, 21])).toEqual([scans, []]);
  });
});

describe('what is not joined', () => {
  it('a forgotten check-out, then the wrong button the next morning', () => {
    const scans = [scan(at(20, 9), 'in'), scan(at(21, 8, 55), 'out')];
    expect(split(scans, [20, 21])).toEqual([[scans[0]], [scans[1]]]);
    expect(derive(21, scans)?.status).toBe('checkedOut');
  });

  it('a check-out with a check-in before it that morning', () => {
    const scans = [scan(at(20, 20), 'in'), scan(at(21, 7), 'in'), scan(at(21, 8), 'out')];
    expect(split(scans, [20, 21])).toEqual([[scans[0]], scans.slice(1)]);
  });

  it('an evening already checked out', () => {
    const scans = [scan(at(20, 9), 'in'), scan(at(20, 17), 'out'), scan(at(21, 1), 'out')];
    expect(split(scans, [20, 21])).toEqual([scans.slice(0, 2), [scans[2]]]);
  });

  it('a reader that sends no direction: its scans stay on the date they were made', () => {
    const scans = [scan(at(20, 20), 'unknown'), scan(at(21, 8), 'unknown')];
    expect(split(scans, [20, 21])).toEqual([[scans[0]], [scans[1]]]);
  });
});

describe('a 24-hour department', () => {
  const duty = [scan(at(20, 8), 'in'), scan(at(21, 8, 5), 'out')];

  it('keeps its guard’s duty on the day it started', () => {
    expect(split(duty, [20, 21], openCheckInMs(24))).toEqual([duty, []]);
  });

  it('and everybody else’s limit does not move', () => {
    expect(openCheckInMs(8)).toBe(LIMIT);
    expect(split(duty, [20, 21])).toEqual([[duty[0]], [duty[1]]]);
  });
});

describe('the phone — written for a work date, and it stays there', () => {
  it('a check-out written for last night counts on last night', () => {
    const night = [phone(at(20, 20), 'in', day(20)), phone(at(21, 8), 'out', day(20))];
    expect(split(night, [20, 21])).toEqual([night, []]);
    expect(derive(20, night)).toMatchObject({ status: 'present', workedMinutes: 720 });
  });

  it('a check-out written for today is never taken by last night', () => {
    const scans = [scan(at(20, 20), 'in'), phone(at(21, 8), 'out', day(21))];
    expect(split(scans, [20, 21])).toEqual([[scans[0]], [scans[1]]]);
  });

  it('checked out on the phone and at the reader, minutes apart: one leaving, either way round', () => {
    const phoneFirst = [
      phone(at(20, 20), 'in', day(20)),
      phone(at(21, 8), 'out', day(20)),
      scan(at(21, 8, 4), 'out'),
    ];
    expect(split(phoneFirst, [20, 21])).toEqual([phoneFirst, []]);
    expect(derive(21, phoneFirst)?.status).toBe('noRecord');

    const readerFirst = [
      phone(at(20, 20), 'in', day(20)),
      scan(at(21, 8), 'out'),
      phone(at(21, 8, 3), 'out', day(20)),
    ];
    expect(split(readerFirst, [20, 21])).toEqual([readerFirst, []]);
    // «احسب الأولى»: the first of the two is the departure.
    expect(derive(20, readerFirst)?.lastOutAt).toEqual(at(21, 8));
    expect(derive(21, readerFirst)?.status).toBe('noRecord');
  });

  it('but the evening’s own check-out, after a morning check-in, stays on its date', () => {
    const scans = [
      phone(at(20, 20), 'in', day(20)),
      phone(at(21, 8), 'out', day(20)),
      scan(at(21, 9), 'in'),
      scan(at(21, 9, 30), 'out'),
    ];
    expect(split(scans, [20, 21])).toEqual([scans.slice(0, 2), scans.slice(2)]);
  });

  it('a phone check-in is closed by the reader’s check-out the next morning', () => {
    const night = [phone(at(20, 20), 'in', day(20)), scan(at(21, 8), 'out')];
    expect(split(night, [20, 21])).toEqual([night, []]);
  });
});

describe('a working day with no scan', () => {
  it('is still open until the day is over, then has no record — never «no schedule»', () => {
    expect(derive(20, [], { now: at(20, 10) })?.status).toBe('pending');
    expect(derive(20, [], { now: at(20, 23, 59) })?.status).toBe('pending');
    expect(derive(20, [], { now: at(21, 0) })?.status).toBe('noRecord');
    expect(derive(20, [], { now: at(21, 0), countAbsence: true })?.status).toBe('absent');
  });

  it('with working times in force it is still the gap HR can close', () => {
    expect(derive(20, [], { workingTimes: true })?.status).toBe('noSchedule');
  });
});

describe('the windows the scans are read from', () => {
  it('a date and both its neighbours; a punch counts on its date and the one after', () => {
    expect(scanWindowFor(day(20))).toEqual({
      from: at(19, 0),
      to: new Date(at(22, 0).getTime() - 1),
    });
    expect(scanDayWindow(day(20))).toEqual({
      from: at(20, 0),
      to: new Date(at(22, 0).getTime() - 1),
    });
  });
});
