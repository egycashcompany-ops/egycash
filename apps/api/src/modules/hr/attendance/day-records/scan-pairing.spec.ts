// Which day a scan belongs to when nobody has said when the person works — the owner's ruling of
// 23 December: attendance is a check-in and a check-out, tied to no shift. The cases below are the
// ones that used to need a shift to come out right (a night, a 24-hour guard, a late exit), and the
// ones that must NOT be joined now that nothing says when a day ends.
import { describe, expect, it } from 'vitest';
import { cairoInstant, deriveDay, type DeriveDayInput, type EnginePunch } from './derive-day';
import {
  arrivalOn,
  openCheckInMs,
  punchesByScan,
  scanDayWindow,
  scanWindowFor,
  type ScanPairing,
} from './scan-pairing';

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

const ANYBODY: ScanPairing = { departmentHours: null, minPunchGapMinutes: 10 };
const GUARD: ScanPairing = { ...ANYBODY, departmentHours: 24 };
/** Every date's scans, from the same list — so a scan counted twice or on no day shows. */
const split = (punches: EnginePunch[], dates: number[], who = ANYBODY): EnginePunch[][] =>
  dates.map((d) => punchesByScan(day(d), punches, who));

const derive = (d: number, punches: EnginePunch[], over: Partial<DeriveDayInput> = {}) =>
  deriveDay({
    workDate: day(d),
    employed: true,
    leave: null,
    holiday: false,
    weekend: false,
    shift: null,
    punches: punchesByScan(day(d), punches, ANYBODY),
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
    expect(split(duty, [20, 21], GUARD)).toEqual([duty, []]);
  });

  it('out of one duty and into the next a minute later, day after day', () => {
    const days = [20, 21, 22].flatMap((d) => [scan(at(d, 8, 1), 'in'), scan(at(d + 1, 8), 'out')]);
    expect(split(days, [20, 21, 22, 23], GUARD)).toEqual([
      days.slice(0, 2),
      days.slice(2, 4),
      days.slice(4, 6),
      [],
    ]);
  });

  it('pressed for the new duty first, then checked out of the old one on the phone', () => {
    const scans = [
      phone(at(20, 8), 'in', day(20)),
      scan(at(21, 7, 58), 'in'),
      phone(at(21, 8, 3), 'out', day(20)),
    ];
    expect(split(scans, [20, 21], GUARD)).toEqual([[scans[0], scans[2]], [scans[1]]]);
  });

  it('or at the reader', () => {
    const scans = [scan(at(20, 8), 'in'), scan(at(21, 7, 58), 'in'), scan(at(21, 8), 'out')];
    expect(split(scans, [20, 21], GUARD)).toEqual([[scans[0], scans[2]], [scans[1]]]);
  });

  it('in at midnight day after day, never checked out: each check-in stays on its date', () => {
    const scans = [20, 21, 22, 23].map((d) => scan(at(d, 0, 5), 'in'));
    expect(split(scans, [19, 20, 21, 22, 23], GUARD)).toEqual([[], ...scans.map((s) => [s])]);
  });

  it('and everybody else’s limit does not move', () => {
    expect(openCheckInMs(8)).toBe(openCheckInMs(null));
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

describe('the wrong button, and a button pressed twice', () => {
  it('back into the site after midnight does not end the night, nor begin a day', () => {
    const night = [scan(at(20, 20), 'in'), scan(at(21, 0, 30), 'in'), scan(at(21, 8), 'out')];
    expect(split(night, [20, 21])).toEqual([night, []]);
    const onThePhone = [night[0], night[1], phone(at(21, 8), 'out', day(20))] as EnginePunch[];
    expect(split(onThePhone, [20, 21])).toEqual([onThePhone, []]);
    // Not yet checked out: the check-in is no arrival, so the phone card stays on last night.
    const soFar = night.slice(0, 2);
    expect(arrivalOn(day(21), split(soFar, [21])[0] ?? [])).toBeNull();
    expect(arrivalOn(day(21), [scan(at(21, 7), 'in')])).toEqual(at(21, 7));
  });

  it('Check-out pressed by mistake on arrival closes nothing', () => {
    const night = [scan(at(20, 20), 'in'), scan(at(20, 20, 2), 'out'), scan(at(21, 8), 'out')];
    expect(split(night, [20, 21])).toEqual([night, []]);
    expect(derive(20, night)).toMatchObject({ status: 'present', workedMinutes: 720 });
  });

  it('Check-in pressed beside the leaving is the leaving, and the next night stands', () => {
    for (const slip of [at(21, 7, 58), at(21, 8, 2)]) {
      const scans = [
        scan(at(20, 20), 'in'),
        scan(at(21, 8), 'out'),
        scan(slip, 'in'),
        scan(at(21, 20), 'in'),
        scan(at(22, 8), 'out'),
      ].sort((a, b) => a.at.getTime() - b.at.getTime());
      expect(split(scans, [20, 21, 22])).toEqual([scans.slice(0, 3), scans.slice(3), []]);
    }
  });

  it('with nothing after it: the leaving if it came first, a morning worked if it came after', () => {
    const before = [scan(at(20, 20), 'in'), scan(at(21, 7, 58), 'in'), scan(at(21, 8), 'out')];
    expect(split(before, [20, 21])).toEqual([before, []]);
    const after = [scan(at(20, 20), 'in'), scan(at(21, 8), 'out'), scan(at(21, 8, 5), 'in')];
    expect(split(after, [20, 21])).toEqual([after.slice(0, 2), after.slice(2)]);
    // Sixteen hours are no night: an evening left open, and an arrival pressed twice.
    const evening = [
      scan(at(20, 15, 55), 'in'),
      scan(at(21, 7, 55), 'in'),
      scan(at(21, 7, 56), 'out'),
    ];
    expect(split(evening, [20, 21])).toEqual([evening.slice(0, 1), evening.slice(1)]);
  });

  it('Check-out pressed by mistake on arrival, then put right', () => {
    const night = [scan(at(20, 19, 55), 'out'), scan(at(20, 19, 56), 'in'), scan(at(21, 8), 'out')];
    expect(split(night, [20, 21])).toEqual([night, []]);
  });

  it('an evening left on Check-in after midnight, and the next evening', () => {
    const scans = [
      scan(at(20, 15, 55), 'in'),
      scan(at(21, 0, 5), 'in'),
      scan(at(21, 15, 55), 'in'),
      scan(at(22, 0, 5), 'out'),
    ];
    expect(split(scans, [20, 21, 22])).toEqual([scans.slice(0, 2), scans.slice(2), []]);
    expect(derive(20, scans.slice(0, 2))).toMatchObject({ status: 'present', workedMinutes: 490 });
    // Somebody whose duty starts at midnight arrives then: yesterday's check-in is a day old.
    const midnights = [scan(at(20, 0, 5), 'in'), scan(at(21, 0, 5), 'in'), scan(at(21, 8), 'out')];
    expect(split(midnights, [20, 21])).toEqual([midnights.slice(0, 1), midnights.slice(1)]);
  });

  it('a week of evenings on Check-in alone, in and out: each evening holds its own two', () => {
    const scans = [18, 19, 20, 21, 22].flatMap((d) => [
      scan(at(d, 16), 'in'),
      scan(at(d + 1, 0, 7), 'in'),
    ]);
    const each = [0, 2, 4, 6, 8].map((i) => scans.slice(i, i + 2));
    expect(split(scans, [18, 19, 20, 21, 22, 23])).toEqual([...each, []]);
  });

  it('unless somebody checks out again that day: then it was the arrival', () => {
    const scans = [
      scan(at(20, 20), 'in'),
      scan(at(21, 8), 'out'),
      scan(at(21, 8, 2), 'in'),
      scan(at(21, 17), 'out'),
    ];
    expect(split(scans, [20, 21])).toEqual([scans.slice(0, 2), scans.slice(2)]);
    // An evening left open, and the morning’s arrival pressed twice.
    const arrival = [
      scan(at(20, 16), 'in'),
      scan(at(21, 7, 55), 'in'),
      scan(at(21, 7, 56), 'out'),
      scan(at(21, 17), 'out'),
    ];
    expect(split(arrival, [20, 21])).toEqual([arrival.slice(0, 1), arrival.slice(1)]);
  });

  it('a leaving on both sides of midnight is the evening’s', () => {
    const phoneThenDoor = [
      scan(at(20, 16), 'in'),
      phone(at(20, 23, 57), 'out', day(20)),
      scan(at(21, 0, 2), 'out'),
    ];
    expect(split(phoneThenDoor, [20, 21])).toEqual([phoneThenDoor, []]);
    expect(derive(21, phoneThenDoor)?.status).toBe('noRecord');
    // Two hours are the limit, as after midnight.
    const twice = [scan(at(20, 9), 'in'), scan(at(20, 21, 59), 'out'), scan(at(21, 0, 30), 'out')];
    expect(split(twice, [20, 21])).toEqual([twice.slice(0, 2), twice.slice(2)]);
  });
});

describe('whatever was pressed', () => {
  it('every scan is one day’s, and one day’s only', () => {
    // mulberry32 — seeded, so a failure names the same scans every time.
    let seed = 20261223;
    const next = (n: number): number => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
    };
    const directions: EnginePunch['direction'][] = ['in', 'out', 'in', 'out', 'unknown'];
    const instants = [0, 2, 5, 9, 11, 115, 480, 485, 960, 1195, 1200, 1202, 1435, 1438];
    for (let round = 0; round < 3000; round += 1) {
      const punches = Array.from({ length: 3 + next(10) }, () => {
        const minute = (instants[next(instants.length)] ?? 0) + next(3);
        const instant = at(19 + next(5), Math.floor(minute / 60) % 24, minute % 60);
        const direction = directions[next(directions.length)] ?? 'in';
        if (direction === 'unknown' || next(3) > 0) return scan(instant, direction);
        // The phone writes the evening’s check-out for the evening, and everything else for today.
        const own = new Date(
          Math.floor((instant.getTime() + 2 * 3600_000) / 86400_000) * 86400_000,
        );
        const back = direction === 'out' && next(2) === 0 ? 86400_000 : 0;
        return phone(instant, direction, new Date(own.getTime() - back));
      });
      for (const who of [ANYBODY, GUARD, { ...ANYBODY, minPunchGapMinutes: 0 }]) {
        // Each date is given the scans of its own window and no others, as its callers load them.
        const counted = [17, 18, 19, 20, 21, 22, 23, 24, 25].flatMap((d) => {
          const { from, to } = scanWindowFor(day(d));
          return punchesByScan(
            day(d),
            punches.filter((p) => p.at >= from && p.at <= to),
            who,
          );
        });
        expect(new Set(counted).size, `round ${String(round)}`).toBe(counted.length);
        expect(counted.length, `round ${String(round)}`).toBe(punches.length);
      }
    }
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
  it('three dates before and one after; a punch counts on its date and the one after', () => {
    expect(scanWindowFor(day(20))).toEqual({
      from: at(17, 0),
      to: new Date(at(22, 0).getTime() - 1),
    });
    expect(scanDayWindow(day(20))).toEqual({
      from: at(20, 0),
      to: new Date(at(22, 0).getTime() - 1),
    });
  });
});
