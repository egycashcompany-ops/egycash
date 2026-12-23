// An approved correction replaces its own date's scans and leaves every other date as it was. The
// owner, 2026-12-23: «صلّح طلبات التصحيح».
import { describe, expect, it } from 'vitest';
import {
  cairoInstant,
  countedPair,
  type EnginePunch,
  type EngineShift,
  punchesByScan,
  punchesOfDate,
  scanWindowFor,
} from '../day-records';
import { type ScanPairing } from '../day-records/scan-pairing';
import { correctionEffect, dateOfCorrection } from './correction-scans';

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

type Read = (date: Date, punches: readonly EnginePunch[]) => EnginePunch[];
/** The arrival and the departure a date shows. */
const shows = (read: Read, d: number, punches: readonly EnginePunch[], gap = 10) => {
  const { arrival, departure } = countedPair(read(day(d), punches), gap);
  return [arrival, departure];
};

/** Corrects a date, and says what each date reads then, and what it shows. */
const corrected = (
  d: number,
  pair: EnginePunch[],
  scans: EnginePunch[],
  read: Read = byScan(ANYBODY),
) => {
  const { replaced, changed } = correctionEffect(day(d), scans, pair, read);
  const after = [...scans.filter((p) => !replaced.includes(p)), ...pair];
  return {
    replaced,
    changed: changed.map((date) => date.getUTCDate()),
    after,
    on: (other: number): EnginePunch[] => read(day(other), after),
    shows: (other: number) => shows(read, other, after),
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
    expect(out.replaced).toEqual([]);
    expect(out.changed).toEqual([21]);
    expect(out.shows(20)).toEqual(pair);
    expect([19, 21].map(out.on)).toEqual([nights.first, nights.last]);
  });

  it('left on Check-in in the morning: that press goes with the night, a rest day after it or another', () => {
    const open = scan(at(20, 20), 'in');
    for (const minutesOff of [-25, -1, 0, 1, 25, 90]) {
      const wrong = scan(new Date(at(21, 8).getTime() + minutesOff * 60_000), 'in');
      for (const next of [nights.last, []]) {
        const out = corrected(20, pair, [...nights.first, open, wrong, ...next]);
        // Drawn to the night, and kept: only a later press could say that it was an arrival.
        expect(out.replaced).toEqual([open]);
        expect([19, 21].map(out.on)).toEqual([nights.first, next]);
        expect(out.on(20)).toContain(wrong);
        expect(out.shows(20)).toEqual(pair);
        // The press had also kept the night after it from its check-out, a day away from it.
        expect(out.changed).toEqual(next.length === 0 ? [21] : [21, 22]);
      }
    }
  });

  it('a reader that sends no direction: the same', () => {
    const open = scan(at(20, 20), 'unknown');
    const left = scan(at(21, 8, 2), 'unknown');
    const evening = scan(at(21, 20), 'unknown');
    const out = corrected(20, pair, [open, left, evening]);
    expect(out.replaced).toEqual([open]);
    expect(out.shows(20)).toEqual(pair);
    expect(out.on(21)).toEqual([evening]);
  });

  it('stayed on into the morning and checked out in the afternoon: that is the next date’s', () => {
    const open = scan(at(20, 20), 'in');
    const morning = [scan(at(21, 8, 5), 'in'), scan(at(21, 15), 'out')];
    const out = corrected(20, pair, [open, ...morning]);
    expect(out.replaced).toEqual([open]);
    expect(out.on(21)).toEqual(morning);
  });

  it('approved while they are still at work: the check-out they make later gives the day its arrival back', () => {
    const open = scan(at(20, 20), 'in');
    const arrival = scan(at(21, 8, 10), 'in');
    const early = corrected(20, pair, [open, arrival]);
    expect(early.on(21)).toEqual([]);
    const leaving = scan(at(21, 15), 'out');
    const since = [...early.after, leaving];
    expect(shows(byScan(ANYBODY), 21, since)).toEqual([arrival, leaving]);
    expect(shows(byScan(ANYBODY), 20, since)).toEqual(pair);
  });

  it('a morning corrected right after a night left on the wrong button: the night keeps its leaving', () => {
    const night = [scan(at(20, 20), 'in'), scan(at(21, 7, 58), 'in'), scan(at(21, 8, 3), 'out')];
    for (const from of [at(21, 7, 50), at(21, 8), at(21, 8, 10), at(21, 8, 30)]) {
      const morning = correction(21, from, at(21, 16));
      const out = corrected(21, morning, night);
      expect(out.replaced).toEqual([]);
      expect(out.on(20)).toEqual(night);
      expect(out.shows(21)).toEqual(morning);
    }
  });

  it('a duty begun hours after the leaving typed keeps its check-in, though the date shows one pair', () => {
    const midnight = scan(at(19, 0, 2), 'in');
    const following = scan(at(19, 23, 50), 'in');
    const typed = correction(19, at(19, 0, 0), at(19, 8));
    const out = corrected(19, typed, [midnight, following, scan(at(20, 8, 1), 'out')]);
    expect(out.replaced).not.toContain(following);
    expect(out.shows(19)).toEqual(typed);
  });

  it('scans the branch sends after the approval do not argue with it', () => {
    const out = corrected(20, correction(20, at(20, 9), at(20, 17)), [scan(at(20, 9), 'in')]);
    for (const late of [
      scan(at(20, 13), 'out'),
      scan(at(20, 8, 55), 'out'),
      scan(at(20, 7), 'in'),
    ]) {
      expect(shows(byScan(ANYBODY), 20, [...out.after, late])).toEqual(out.shows(20));
    }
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
      expect([19, 21].map(out.on)).toEqual([before, after]);
      expect(out.shows(20)).toEqual(pair);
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
  const rostered =
    (shift: EngineShift): Read =>
    (date, punches) =>
      punchesOfDate(date, shift, punches, ANYBODY);

  it('a scan the next night reads too is not taken from it', () => {
    const pair = correction(20, at(20, 20), at(21, 8));
    const open = scan(at(20, 20, 5), 'unknown');
    const evening = scan(at(21, 19, 55), 'unknown');
    const out = corrected(20, pair, [open, evening], rostered(NIGHT));
    expect(out.replaced).toEqual([open]);
    expect(out.on(21)).toEqual([evening]);
    expect(out.shows(20)).toEqual(pair);
  });

  it('and one that is left does not stand in the way of the times approved', () => {
    const NOON: EngineShift = {
      ...NIGHT,
      startTime: '14:00',
      endTime: '22:00',
      crossesMidnight: false,
    };
    const LATE: EngineShift = { ...NIGHT, startTime: '22:00', endTime: '06:00' };
    const read: Read = (date, punches) =>
      rostered(date.getUTCDate() === 19 ? LATE : NOON)(date, punches);
    const pair = correction(20, at(20, 14), at(20, 22));
    for (const scans of [
      [scan(at(20, 14), 'in'), scan(at(20, 17), 'out')],
      [scan(at(20, 13, 55), 'out')],
    ]) {
      expect(corrected(20, pair, scans, read).shows(20)).toEqual(pair);
    }
  });
});

describe('hours far from the shift expected', () => {
  it('are what the date shows all the same', () => {
    const NINE: EngineShift = {
      startTime: '09:00',
      endTime: '17:00',
      crossesMidnight: false,
      breakMinutes: 0,
      graceInMinutes: 0,
      graceOutMinutes: 0,
    };
    const read: Read = (date, punches) => punchesOfDate(date, NINE, punches, ANYBODY);
    for (const [from, to] of [
      [at(20, 20), at(21, 8)],
      [at(20, 18), at(21, 3, 30)],
    ] as const) {
      const pair = correction(20, from, to);
      expect(corrected(20, pair, [scan(at(20, 9), 'in')], read).shows(20)).toEqual(pair);
    }
  });
});

describe('the date a correction is for', () => {
  const hours = (startTime: string, endTime: string): EngineShift => ({
    startTime,
    endTime,
    crossesMidnight: endTime <= startTime,
    breakMinutes: 0,
    graceInMinutes: 0,
    graceOutMinutes: 0,
  });
  const dateFor = (
    named: number,
    from: Date,
    to: Date,
    {
      scans = [],
      shift = () => null,
    }: { scans?: EnginePunch[]; shift?: (d: number) => EngineShift | null } = {},
  ): number | undefined =>
    dateOfCorrection(
      day(named),
      { from, to },
      (date) => shift(date.getUTCDate()),
      (date) => countedPair(byScan(ANYBODY)(date, scans), 10),
    )?.getUTCDate();

  it('the check-in’s own, whatever date the form was opened on', () => {
    for (const named of [10, 19, 20, 21, 23]) {
      expect(dateFor(named, at(20, 9), at(20, 17))).toBe(20);
      expect(dateFor(named, at(20, 20), at(21, 8))).toBe(20);
      expect(dateFor(named, at(20, 20), at(21, 8), { shift: () => hours('09:00', '17:00') })).toBe(
        20,
      );
    }
  });

  it('before 03:00, the night of it when that is the one named', () => {
    expect(dateFor(20, at(21, 0, 30), at(21, 8))).toBe(20);
    expect(dateFor(21, at(21, 0, 30), at(21, 8))).toBe(21);
    expect(dateFor(20, at(21, 4), at(21, 8))).toBe(21);
  });

  it('with hours expected, the date whose hours hold most of the time typed', () => {
    const cases: [EngineShift, Date, Date][] = [
      [hours('00:00', '08:00'), at(19, 23, 50), at(20, 8)],
      [hours('00:30', '08:30'), at(19, 23, 55), at(20, 8, 30)],
      [hours('20:00', '08:00'), at(21, 0, 30), at(21, 8)],
      [hours('08:00', '08:00'), at(20, 20), at(21, 8)],
      [hours('20:00', '08:00'), at(20, 8), at(20, 16)],
      [hours('06:00', '14:00'), at(20, 6), at(21, 0, 30)],
      [hours('00:00', '08:00'), at(19, 23, 50), at(20, 16)],
    ];
    for (const [shift, from, to] of cases) {
      for (const named of [19, 20, 21, 22, 23]) {
        expect(dateFor(named, from, to, { shift: () => shift })).toBe(20);
      }
    }
    const rota = (d: number): EngineShift =>
      d === 21 ? hours('22:00', '06:00') : hours('09:00', '17:00');
    expect(dateFor(22, at(21, 22), at(22, 6), { shift: rota })).toBe(21);
  });

  it('begun just before midnight, on a date that already shows the night before: the next one', () => {
    const scans = [scan(at(19, 0, 2), 'in'), scan(at(19, 8), 'out'), scan(at(20, 8, 1), 'out')];
    expect(dateFor(19, at(19, 23, 50), at(20, 8), { scans })).toBe(20);
    // Nothing else on the date, or a duty it writes over: the date itself.
    expect(dateFor(19, at(19, 23, 50), at(20, 8))).toBe(19);
    const same = [scan(at(19, 23, 55), 'in'), scan(at(20, 8, 1), 'out')];
    expect(dateFor(19, at(19, 23, 50), at(20, 8), { scans: same })).toBe(19);
  });

  it('begun just after midnight, on a date that already shows its own evening: the one before', () => {
    const scans = [scan(at(21, 8), 'out'), scan(at(21, 20, 5), 'in'), scan(at(22, 8), 'out')];
    expect(dateFor(21, at(21, 0, 30), at(21, 8), { scans })).toBe(20);
  });

  it('none, when the date beside it has a duty of its own too', () => {
    const own = [scan(at(20, 8), 'in'), scan(at(20, 16), 'out')];
    const next = [scan(at(21, 22, 30), 'in')];
    expect(dateFor(20, at(20, 22, 30), at(21, 6), { scans: [...own, ...next] })).toBeUndefined();
    // The same night begun at 23:50, once the one after it has begun as well.
    const first = [scan(at(19, 0, 2), 'in'), scan(at(19, 8), 'out'), scan(at(20, 8, 1), 'out')];
    const typed = [at(19, 23, 50), at(20, 8)] as const;
    expect(dateFor(19, ...typed, { scans: first })).toBe(20);
    expect(
      dateFor(20, ...typed, { scans: [...first, scan(at(20, 23, 55), 'in')] }),
    ).toBeUndefined();
  });

  it('the check-in itself on the date beside it: that one', () => {
    const open = [scan(at(19, 23, 45), 'in')];
    expect(dateFor(20, at(20, 0, 0), at(20, 8), { scans: open })).toBe(19);
    const whole = [...open, scan(at(20, 8), 'out')];
    expect(dateFor(20, at(20, 0, 0), at(20, 8, 30), { scans: whole })).toBe(19);
    expect(dateFor(19, at(19, 23, 50), at(20, 8), { scans: [scan(at(20, 0, 2), 'in')] })).toBe(20);
  });

  it('left on the wrong button, or with no direction, that morning: the date itself all the same', () => {
    for (const direction of ['in', 'unknown'] as const) {
      const scans = [
        scan(at(19, 21, 57), direction),
        scan(at(20, 6, 3), direction),
        scan(at(20, 21, 55), direction),
      ];
      const later = scan(at(21, 21, 58), direction);
      for (const seen of [scans, [...scans, later]]) {
        expect(dateFor(20, at(20, 22), at(21, 6), { scans: seen })).toBe(20);
      }
    }
  });

  it('far from midnight, the check-in’s own over whatever it shows', () => {
    const own = [scan(at(20, 8), 'in'), scan(at(20, 16), 'out')];
    expect(dateFor(20, at(20, 20), at(21, 6), { scans: own })).toBe(20);
  });

  it('corrected again, the date the duty was corrected on', () => {
    const first = [scan(at(19, 0, 2), 'in'), scan(at(19, 8), 'out')];
    const stored = correction(20, at(19, 23, 50), at(20, 8));
    for (const to of [at(20, 5), at(20, 8), at(20, 9, 30)]) {
      expect(dateFor(19, at(19, 23, 45), to, { scans: [...first, ...stored] })).toBe(20);
    }
    expect(
      dateFor(19, at(19, 23, 45), at(20, 8), { scans: correction(20, at(20, 0, 5), at(20, 8)) }),
    ).toBe(20);
    // One approved for a whole day by mistake is not every duty of that day.
    const long = correction(20, at(20, 20), at(21, 20));
    expect(dateFor(21, at(21, 9), at(21, 17), { scans: long })).toBe(21);
    // The day that follows a corrected night, an hour of it shared, is its own.
    const night = correction(20, at(20, 20), at(21, 8));
    expect(dateFor(21, at(21, 7), at(21, 16), { scans: night })).toBe(21);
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
    [at(20, 23, 50), at(21, 8)],
  ] as [Date, Date][];

  /** A correction beside the one tested: of the same date or a neighbour's, pinned or older. */
  const another = (): EnginePunch[] => {
    const d = 20 + next(3);
    const pinned = correction(d, at(d, 9 + next(3)), at(d, 17 + next(3)));
    return next(2) === 0 ? pinned : pinned.map((p) => ({ ...p, workDate: null }));
  };

  it('the date shows what was approved, the date before what it showed, and no scan is on two dates', () => {
    for (let round = 0; round < 1500; round += 1) {
      const scans = Array.from({ length: 3 + next(12) }, () => {
        const minute = (instants[next(instants.length)] ?? 0) + next(3);
        const instant = at(19 + next(5), Math.floor(minute / 60) % 24, minute % 60);
        const direction = directions[next(directions.length)] ?? 'in';
        if (direction === 'unknown' || next(4) > 0) return scan(instant, direction);
        const own = new Date(Math.floor((instant.getTime() + 7200_000) / 86400_000) * 86400_000);
        const back = direction === 'out' && next(2) === 0 ? 86400_000 : 0;
        return scan(instant, direction, {
          source: 'mobile',
          workDate: new Date(own.getTime() - back),
        });
      });
      if (next(3) === 0) scans.push(...another());
      const [from, to] = duties[next(duties.length)] as [Date, Date];
      const pair = correction(21, from, to);
      const gap = [0, 10, 60][next(3)] as number;
      for (const hours of [null, 24]) {
        const read = byScan({ departmentHours: hours, minPunchGapMinutes: gap });
        const out = corrected(21, pair, scans, read);
        const name = `round ${String(round)}`;
        expect(shows(read, 21, out.after, gap), name).toEqual(pair);
        for (const d of [18, 19, 20]) {
          expect(shows(read, d, out.after, gap), name).toEqual(shows(read, d, scans, gap));
        }
        const counted = [16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26].flatMap(out.on);
        expect(new Set(counted).size, name).toBe(counted.length);
        expect(counted.length, name).toBe(out.after.length);
        const own = read(day(21), scans);
        expect(
          out.replaced.every((p) => own.includes(p)),
          name,
        ).toBe(true);
      }
    }
  });
});
