// The phone in the engine (D13), pinned: what a check-in or check-out made on the employee's own
// phone does to the day row, beside the readers.
//
// A phone punch is one more scan, read by the same rules as every other — first check-in, first
// check-out after it, re-taps collapsed by the organization's `minPunchGapMinutes` — with three
// additions of its own, each the owner's:
//   · it counts on the work date it was written for, and on no other (`attributePunches`);
//   · with the reader and the phone both used, the FIRST counts: an earlier reader scan beats a
//     phone check-in made after it («لو بصم على الموبايل وبصم على البصمة احسب الاولى»);
//   · the later one is recorded and not counted («بس هنسجلها عادى») — so a phone check-in is never
//     read as the departure.
// And one thing it must not do: change a reader-only day.
import { describe, expect, it } from 'vitest';
import {
  attributePunches,
  countedPair,
  deriveDay,
  punchTally,
  scanRoles,
  type DeriveDayInput,
  type EnginePunch,
  type EngineShift,
} from './derive-day';

const DAY = new Date(Date.UTC(2026, 10, 18)); // Wednesday 18 November 2026, Cairo UTC+2
const NEXT_DAY = new Date(Date.UTC(2026, 10, 19));
const PREVIOUS_DAY = new Date(Date.UTC(2026, 10, 17));
/** A Cairo wall-clock time on the 18th (or, with `day`, another November date). */
const at = (h: number, m = 0, day = 18): Date => new Date(Date.UTC(2026, 10, day, h - 2, m));
const BRANCH = 'b1';

const reader = (when: Date, direction: EnginePunch['direction'] = 'unknown'): EnginePunch => ({
  at: when,
  direction,
  source: 'device',
  branchIdAtPunch: BRANCH,
});
/** A phone punch, written for `workDate` (D3) — the day it was taken on, unless said otherwise. */
const phone = (when: Date, direction: 'in' | 'out', workDate: Date = DAY): EnginePunch => ({
  at: when,
  direction,
  source: 'mobile',
  branchIdAtPunch: BRANCH,
  workDate,
});

const NINE_TO_FIVE: EngineShift = {
  startTime: '09:00',
  endTime: '17:00',
  crossesMidnight: false,
  breakMinutes: 0,
  graceInMinutes: 0,
  graceOutMinutes: 0,
};
const NIGHT: EngineShift = {
  startTime: '22:00',
  endTime: '06:00',
  crossesMidnight: true,
  breakMinutes: 0,
  graceInMinutes: 0,
  graceOutMinutes: 0,
};

const input = (punches: EnginePunch[], over: Partial<DeriveDayInput> = {}): DeriveDayInput => ({
  workDate: DAY,
  employed: true,
  leave: null,
  holiday: false,
  weekend: false,
  shift: NINE_TO_FIVE,
  punches,
  employeeBranchId: BRANCH,
  decision: null,
  minPunchGapMinutes: 10,
  countAbsence: false,
  workingTimes: true,
  now: new Date(Date.UTC(2026, 10, 25)),
  ...over,
});

describe('a phone punch counts on the work date it was written for, and no other', () => {
  it('with a shift: the night’s own windows overlap, the work date decides', () => {
    // The 18th's night runs 22:00 → 06:00 on the 19th; a check-out is the 18th's when it is within
    // half a day of that end. A phone check-out written for the 19th at 10:00 on the 19th is four
    // hours from it — a reader's check-out there WOULD close the 18th — but it is the 19th's.
    const nineteenths = phone(at(10, 0, 19), 'out', NEXT_DAY);
    const readersOut = reader(at(10, 0, 19), 'out');
    expect(attributePunches(DAY, NIGHT, [nineteenths, readersOut])).toEqual([readersOut]);
    expect(attributePunches(NEXT_DAY, NIGHT, [nineteenths])).toEqual([nineteenths]);
    // And the other way round: written for the 18th, it stays the 18th's whatever the direction
    // rule would have said of a reader's scan at the same instant (13 hours after the start).
    const late = phone(at(11, 0, 19), 'in', DAY);
    expect(attributePunches(DAY, NIGHT, [late, reader(at(11, 0, 19), 'in')])).toEqual([late]);
  });

  it('with no shift: the Cairo day is the window, and still the work date decides', () => {
    // 00:30 on the 18th, written for the 17th (last night's check-out): in the 18th's calendar
    // window, and not the 18th's.
    const lastNight = phone(at(0, 30), 'out', PREVIOUS_DAY);
    const scan = reader(at(0, 30));
    expect(attributePunches(DAY, null, [lastNight, scan])).toEqual([scan]);
    expect(attributePunches(PREVIOUS_DAY, null, [lastNight])).toEqual([lastNight]);
  });

  it('the day row of a neighbouring date never counts it', () => {
    // The 18th: checked in at 22:00 on the reader, no check-out. A phone check-out written for the
    // 19th does not close it — it is not the 18th's to count.
    const day = deriveDay(
      input([reader(at(22), 'in'), phone(at(10, 0, 19), 'out', NEXT_DAY)], { shift: NIGHT }),
    );
    expect(day).toMatchObject({ status: 'checkedIn', firstInAt: at(22), lastOutAt: null });
    expect(day?.flags).not.toContain('repeatedPunches');
    // Without a shift, the same: last night's phone check-out is not this morning's arrival.
    const free = deriveDay(
      input([phone(at(0, 30), 'out', PREVIOUS_DAY), reader(at(9))], { shift: null }),
    );
    expect(free).toMatchObject({ status: 'checkedIn', firstInAt: at(9), lastOutAt: null });
  });

  it('a phone punch with no work date on it is read as any other scan', () => {
    const unpinned: EnginePunch = { ...phone(at(9), 'in'), workDate: null };
    expect(attributePunches(DAY, NINE_TO_FIVE, [unpinned])).toEqual([unpinned]);
  });
});

describe('the reader and the phone: the first counts', () => {
  it('a reader scan at 08:40, the phone’s check-in at 09:10: arrived at 08:40', () => {
    const day = deriveDay(input([reader(at(8, 40)), phone(at(9, 10), 'in')]));
    expect(day?.firstInAt).toEqual(at(8, 40));
    // The phone's check-in is recorded and not counted — and not a departure either.
    expect(day).toMatchObject({ status: 'checkedIn', lastOutAt: null, lateMinutes: 0 });
    expect(day?.flags).toContain('repeatedPunches');
  });

  it('a reader scan at 08:40, the phone in at 09:00 and out at 17:00: here 08:40–17:00', () => {
    const day = deriveDay(input([reader(at(8, 40)), phone(at(9), 'in'), phone(at(17), 'out')]));
    expect(day).toMatchObject({
      status: 'present',
      firstInAt: at(8, 40),
      lastOutAt: at(17),
      workedMinutes: 500,
      lateMinutes: 0,
    });
  });

  it('a reader check-in at 08:40 and the phone’s at 09:00: the phone’s is a repeat', () => {
    const scans = [reader(at(8, 40), 'in'), phone(at(9), 'in')];
    const pair = countedPair(scans, 10);
    expect(pair.arrival).toBe(scans[0]);
    expect(pair.departure).toBeNull();
    expect([...scanRoles(scans, 10).values()]).toEqual(['arrival', 'repeat']);
    expect(punchTally(scans, 10)).toEqual({ checkIns: 2, checkOuts: 0, repeats: 1 });
    expect(deriveDay(input(scans))).toMatchObject({
      status: 'checkedIn',
      firstInAt: at(8, 40),
      lastOutAt: null,
    });
  });

  it('the phone’s check-in at 09:00, then a reader check-in at 09:20: the reader’s is a repeat', () => {
    // The same rule from the other end: whichever came second is «بس هنسجلها عادى». Read as the
    // departure, the reader's 09:20 would have made a twenty-minute day with 7h40 of early leave.
    const repeat = reader(at(9, 20), 'in');
    const pair = countedPair([phone(at(9), 'in'), repeat], 10);
    expect(pair).toEqual({
      arrival: expect.objectContaining({ source: 'mobile' }),
      departure: null,
    });
    expect(deriveDay(input([phone(at(9), 'in'), repeat]))).toMatchObject({
      status: 'checkedIn',
      firstInAt: at(9),
      lastOutAt: null,
    });
    // …and the day still ends on the first check-out after it, from either.
    expect(deriveDay(input([phone(at(9), 'in'), repeat, reader(at(17), 'out')]))).toMatchObject({
      status: 'present',
      firstInAt: at(9),
      lastOutAt: at(17),
    });
  });

  it('a reader check-in long after the phone’s is the departure, as on a reader-only day', () => {
    // The repeat is the gate-then-reader pair of the morning (`PHONE_CHECK_IN_REPEAT_MS`). A reader
    // left on «حضور» at the exit at 17:00 is read by main's rule — the last scan ends the day —
    // rather than leaving a worked day with no departure that only a correction could close.
    expect(deriveDay(input([phone(at(9), 'in'), reader(at(17), 'in')]))).toMatchObject({
      status: 'present',
      firstInAt: at(9),
      lastOutAt: at(17),
    });
    // Inside the two hours it is still the repeat; at exactly two hours it is not.
    expect(deriveDay(input([phone(at(9), 'in'), reader(at(10, 59), 'in')]))).toMatchObject({
      status: 'checkedIn',
      lastOutAt: null,
    });
    expect(countedPair([phone(at(9), 'in'), reader(at(11), 'in')], 10).departure?.at).toEqual(
      at(11),
    );
  });

  it('the phone out at 17:00, then the reader out at 17:30: left at 17:00', () => {
    const day = deriveDay(
      input([reader(at(9), 'in'), phone(at(17), 'out'), reader(at(17, 30), 'out')]),
    );
    expect(day).toMatchObject({ status: 'present', firstInAt: at(9), lastOutAt: at(17) });
    expect(day?.flags).toContain('repeatedPunches');
    // With no check-in at all, the first check-out is still the departure.
    expect(
      countedPair([phone(at(17), 'out'), reader(at(17, 30), 'out')], 10).departure?.at,
    ).toEqual(at(17));
  });
});

describe('a check-out within the gap of the check-in is the check-in again', () => {
  it('the phone in at 09:00 and out at 09:05, gap 10: no departure', () => {
    const scans = [phone(at(9), 'in'), phone(at(9, 5), 'out')];
    expect(deriveDay(input(scans))).toMatchObject({
      status: 'checkedIn',
      firstInAt: at(9),
      lastOutAt: null,
    });
    expect(countedPair(scans, 10).departure).toBeNull();
  });

  it('the gap is the organization’s setting, not a number of the phone’s', () => {
    const scans = [phone(at(9), 'in'), phone(at(9, 5), 'out')];
    // Lowered to three minutes, the same check-out is a departure.
    expect(countedPair(scans, 3).departure).toBe(scans[1]);
    expect(deriveDay(input(scans, { minPunchGapMinutes: 3 }))?.lastOutAt).toEqual(at(9, 5));
    // Exactly the gap apart is two visits, as the re-tap collapse measures it.
    const tenApart = [phone(at(9), 'in'), phone(at(9, 10), 'out')];
    expect(countedPair(tenApart, 10).departure).toBe(tenApart[1]);
  });
});

describe('a day with no phone punch is read exactly as before', () => {
  it('a reader scan with no direction does not outrank a reader check-in after it', () => {
    // Only a PHONE check-in gives way to an earlier scan: the readers' own day keeps «the first
    // check-in», as the owner's rule of 19 November reads it.
    const day = deriveDay(
      input([reader(at(8, 40)), reader(at(9, 10), 'in'), reader(at(17), 'out')]),
    );
    expect(day).toMatchObject({ firstInAt: at(9, 10), lastOutAt: at(17) });
  });

  it('two reader check-ins with no check-out still take the later one as the departure', () => {
    const day = deriveDay(input([reader(at(9), 'in'), reader(at(17), 'in')]));
    expect(day).toMatchObject({ firstInAt: at(9), lastOutAt: at(17) });
  });

  it('a phone check-in that is the arrival leaves a later reader scan as the departure', () => {
    // The phone stands aside only where it came SECOND; first, it is the arrival, and the day ends
    // the way any other does.
    const day = deriveDay(input([phone(at(9), 'in'), reader(at(17))]));
    expect(day).toMatchObject({ status: 'present', firstInAt: at(9), lastOutAt: at(17) });
  });
});

describe('countedPair', () => {
  it('hands back the caller’s own rows, whatever order they came in', () => {
    // The phone card reads the area and the origin off the rows it passed in.
    type Row = EnginePunch & { areaId: string | null };
    const checkIn: Row = { ...phone(at(9), 'in'), areaId: 'hq' };
    const retap: Row = { ...reader(at(9, 2)), areaId: null };
    const checkOut: Row = { ...phone(at(17), 'out'), areaId: 'hq' };
    const rows: Row[] = [checkOut, retap, checkIn];
    const pair = countedPair(rows, 10);
    expect(pair.arrival).toBe(checkIn);
    expect(pair.departure).toBe(checkOut);
    expect(pair.arrival?.areaId).toBe('hq');
    // The caller's list is read, never reordered.
    expect(rows).toEqual([checkOut, retap, checkIn]);
  });

  it('nothing punched is nothing counted', () => {
    expect(countedPair([], 10)).toEqual({ arrival: null, departure: null });
  });

  it('a departure read off the last scan is never an `out` — what lets the card tell the two', () => {
    // The phone card treats the day as checked out only on a departure whose scan said `out`
    // (`MyPunchDto.direction`). That holds because the fallback is reached only when NO check-out
    // follows the arrival: the reader's 08:40 and a lunch-break code at 13:00 give 13:00, and a
    // check-out at 17:00 then replaces it as the departure.
    const lunch = reader(at(13));
    const halfDay = countedPair([reader(at(8, 40), 'in'), lunch], 10);
    expect(halfDay.departure).toBe(lunch);
    expect(halfDay.departure?.direction).toBe('unknown');
    const closed = countedPair([reader(at(8, 40), 'in'), lunch, phone(at(17), 'out')], 10);
    expect(closed.departure?.at).toEqual(at(17));
    expect(closed.departure?.direction).toBe('out');
    expect(deriveDay(input([reader(at(8, 40), 'in'), lunch, phone(at(17), 'out')]))).toMatchObject({
      firstInAt: at(8, 40),
      lastOutAt: at(17),
      earlyLeaveMinutes: 0,
    });
  });
});
