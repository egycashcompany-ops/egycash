// An approved correction replaces its own date's scans and leaves every other date as it was. The
// owner, 2026-12-23: «صلّح طلبات التصحيح».
import { describe, expect, it } from 'vitest';
import { cairoInstant, type EnginePunch, punchesByScan, scanWindowFor } from '../day-records';
import { attributePunches, punchWindowFor, type EngineShift } from '../day-records/derive-day';
import { type ScanPairing } from '../day-records/scan-pairing';
import { correctionEffect } from './correction-scans';

const day = (d: number): Date => new Date(Date.UTC(2026, 11, d));
const at = (d: number, h: number, m = 0): Date =>
  cairoInstant(day(d), `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
const scan = (
  instant: Date,
  direction: EnginePunch['direction'],
  over: Partial<EnginePunch> = {},
): EnginePunch => ({ at: instant, direction, source: 'device', branchIdAtPunch: 'b', ...over });
const correction = (d: number, from: Date, to: Date): EnginePunch[] => [
  scan(from, 'in', { source: 'regularization', workDate: day(d) }),
  scan(to, 'out', { source: 'regularization', workDate: day(d) }),
];

const ANYBODY: ScanPairing = { departmentHours: null, minPunchGapMinutes: 10 };
const GUARD: ScanPairing = { ...ANYBODY, departmentHours: 24 };
/** A date's scans by themselves, given its own window and no more — as every caller loads them. */
const byScan =
  (who: ScanPairing) =>
  (date: Date, punches: readonly EnginePunch[]): EnginePunch[] => {
    const { from, to } = scanWindowFor(date);
    return punchesByScan(
      date,
      punches.filter((p) => p.at >= from && p.at <= to),
      who,
    );
  };

/** Corrects a date, and says what each date reads then. */
const corrected = (
  d: number,
  pair: EnginePunch[],
  scans: EnginePunch[],
  read: (date: Date, punches: readonly EnginePunch[]) => EnginePunch[] = byScan(ANYBODY),
) => {
  const { replaced, changed } = correctionEffect(day(d), scans, pair, read);
  const after = [...scans.filter((p) => !replaced.includes(p)), ...pair];
  return {
    replaced,
    changed: changed.map((date) => date.getUTCDate()),
    on: (other: number): EnginePunch[] => read(day(other), after),
  };
};

describe('the neighbours of a corrected night', () => {
  const nights = {
    first: [scan(at(19, 20), 'in'), scan(at(20, 8), 'out')],
    last: [scan(at(21, 20), 'in'), scan(at(22, 8), 'out')],
  };
  const pair = correction(20, at(20, 20), at(21, 8));

  it('no check-out: the evening’s check-in is replaced, and nothing else', () => {
    const open = scan(at(20, 20, 1), 'in');
    const out = corrected(20, pair, [...nights.first, open, ...nights.last]);
    expect(out.replaced).toEqual([open]);
    expect(out.changed).toEqual([]);
    expect([19, 20, 21].map(out.on)).toEqual([nights.first, pair, nights.last]);
  });

  it('no check-in: the morning’s check-out goes with the night, and the next date is told', () => {
    const lone = scan(at(21, 8, 5), 'out');
    const out = corrected(20, pair, [...nights.first, lone, ...nights.last]);
    expect(out.replaced).toEqual([lone]);
    expect(out.changed).toEqual([21]);
    expect([19, 20, 21].map(out.on)).toEqual([nights.first, pair, nights.last]);
  });

  it('left on Check-in in the morning: that press goes too, with a rest day after it or a night', () => {
    const open = scan(at(20, 20), 'in');
    for (const minutesOff of [-25, -1, 0, 1, 25, 90]) {
      const wrong = scan(new Date(at(21, 8).getTime() + minutesOff * 60_000), 'in');
      for (const next of [nights.last, []]) {
        const out = corrected(20, pair, [...nights.first, open, wrong, ...next]);
        expect(out.replaced).toEqual([open, wrong]);
        expect([19, 20, 21].map(out.on)).toEqual([nights.first, pair, next]);
      }
    }
  });

  it('a reader that sends no direction: the same', () => {
    const open = scan(at(20, 20), 'unknown');
    const left = scan(at(21, 8, 2), 'unknown');
    const evening = scan(at(21, 20), 'unknown');
    const out = corrected(20, pair, [open, left, evening]);
    expect(out.replaced).toEqual([open, left]);
    expect([20, 21].map(out.on)).toEqual([pair, [evening]]);
  });

  it('stayed on into the morning and checked out in the afternoon: that is the next date’s', () => {
    const open = scan(at(20, 20), 'in');
    const morning = [scan(at(21, 8, 5), 'in'), scan(at(21, 15), 'out')];
    const out = corrected(20, pair, [open, ...morning]);
    expect(out.replaced).toEqual([open]);
    expect(out.on(21)).toEqual(morning);
  });

  it('corrected to an earlier leaving: the check-out it replaces does not fall on the next date', () => {
    const scans = [scan(at(20, 20), 'in'), scan(at(21, 11), 'out')];
    const out = corrected(20, pair, scans);
    expect(out.replaced).toEqual(scans);
    expect(out.on(21)).toEqual([]);
  });

  it('an ordinary day corrected beside a night: the night keeps its check-out', () => {
    const own = scan(at(20, 16), 'out');
    const out = corrected(20, correction(20, at(20, 8), at(20, 16)), [...nights.first, own]);
    expect(out.replaced).toEqual([own]);
    expect(out.on(19)).toEqual(nights.first);
  });

  it('corrected again: the first correction is replaced', () => {
    const again = correction(20, at(20, 21), at(21, 7));
    const out = corrected(20, again, [...nights.first, ...pair, ...nights.last]);
    expect(out.replaced).toEqual(pair);
    expect([19, 20, 21].map(out.on)).toEqual([nights.first, again, nights.last]);
  });

  it('a check-out on the phone, written for the night, is replaced; the next date’s is not', () => {
    const phone = (instant: Date, direction: 'in' | 'out', d: number): EnginePunch =>
      scan(instant, direction, { source: 'mobile', workDate: day(d) });
    const own = phone(at(21, 7, 30), 'out', 20);
    const next = phone(at(21, 8, 10), 'in', 21);
    const out = corrected(20, pair, [own, next]);
    expect(out.replaced).toEqual([own]);
    expect(out.on(21)).toEqual([next]);
  });
});

describe('a 24-hour guard', () => {
  const pair = correction(20, at(20, 8), at(21, 8));

  it('keeps the duty before and the duty after, which start and end as this one does', () => {
    const before = [scan(at(19, 8), 'in'), scan(at(20, 8, 4), 'out')];
    const after = [scan(at(21, 8, 1), 'in'), scan(at(22, 8), 'out')];
    const own = [scan(at(20, 8, 6), 'in'), scan(at(21, 8, 3), 'out')];
    for (const scans of [own, own.slice(0, 1), own.slice(1), []]) {
      const out = corrected(20, pair, [...before, ...scans, ...after], byScan(GUARD));
      expect(out.replaced).toEqual(scans);
      expect([19, 20, 21].map(out.on)).toEqual([before, pair, after]);
    }
  });
});

describe('with working times in force', () => {
  const NIGHT: EngineShift = {
    startTime: '20:00',
    endTime: '08:00',
    crossesMidnight: true,
    breakMinutes: 0,
    graceInMinutes: 0,
    graceOutMinutes: 0,
  };
  const rostered = (date: Date, punches: readonly EnginePunch[]): EnginePunch[] => {
    const { from, to } = punchWindowFor(date, NIGHT);
    return attributePunches(
      date,
      NIGHT,
      punches.filter((p) => p.at >= from && p.at <= to),
    );
  };

  it('a scan the next night reads too is not taken from it', () => {
    const pair = correction(20, at(20, 20), at(21, 8));
    const open = scan(at(20, 20, 5), 'unknown');
    const evening = scan(at(21, 19, 55), 'unknown');
    const out = corrected(20, pair, [open, evening], rostered);
    expect(out.replaced).toEqual([open]);
    expect(out.on(21)).toEqual([evening]);
  });
});

describe('whatever was pressed', () => {
  // mulberry32 — seeded, so a failure names the same scans every time.
  let seed = 20261224;
  const next = (n: number): number => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
  };
  const directions: EnginePunch['direction'][] = ['in', 'out', 'in', 'out', 'unknown'];
  const instants = [0, 2, 5, 9, 11, 115, 480, 485, 540, 960, 1195, 1200, 1202, 1435, 1438];
  const duties = [
    [at(21, 9), at(21, 17)],
    [at(21, 20), at(22, 8)],
    [at(21, 16), at(22, 0, 30)],
    [at(21, 8), at(22, 8)],
  ] as [Date, Date][];

  it('the date reads the correction alone, the evening before is untouched, one date per scan', () => {
    for (let round = 0; round < 400; round += 1) {
      const scans = Array.from({ length: 3 + next(12) }, () => {
        const minute = (instants[next(instants.length)] ?? 0) + next(3);
        return scan(
          at(19 + next(5), Math.floor(minute / 60) % 24, minute % 60),
          directions[next(directions.length)] ?? 'in',
        );
      });
      const [from, to] = duties[next(duties.length)] as [Date, Date];
      const pair = correction(21, from, to);
      for (const who of [ANYBODY, GUARD]) {
        const read = byScan(who);
        const out = corrected(21, pair, scans, read);
        const name = `round ${String(round)}`;
        expect(out.on(21), name).toEqual(pair);
        for (const d of [18, 19, 20]) expect(out.on(d), name).toEqual(read(day(d), scans));
        const counted = [16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26].flatMap(out.on);
        expect(new Set(counted).size, name).toBe(counted.length);
        expect(counted.length, name).toBe(scans.length - out.replaced.length + pair.length);
        // Nothing far from the duty is touched.
        for (const p of out.replaced) {
          const own = read(day(21), scans).includes(p);
          expect(own || p.at.getTime() < to.getTime() + 2 * 3600_000, name).toBe(true);
        }
      }
    }
  });
});
