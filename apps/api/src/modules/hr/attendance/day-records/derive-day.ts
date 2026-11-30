// The derivation core (v1.1 §4) — pure functions, no I/O, because the heart of the module is the
// part whose tests must be able to state "same inputs, byte-identical output" and mean it.
//
// The resolution order is the specification, first match wins:
//   not employed → no row · leave → onLeave · holiday → holiday · weekend → weekend ·
//   no shift → dayOff · no punches → absent · unpaired punch → incomplete · else compute.
//
// WHICH PUNCHES COUNT (D13, owner 2026-11-30). Every punch is evidence and stays recorded, but not
// every punch is counted: two within `DUPLICATE_PUNCH_WINDOW_MINUTES` are one punch and the FIRST
// counts («الاولى لان لو حسبت التانية هيتحسب متأخر ! بس هنسجلها عادى»), and a phone check-out
// closes the day. `countedPunches` is that rule, alone, so the welcome card and the day row read
// the same punches and can never disagree — and `attributedTo` keeps a phone punch on the work
// date it was written for, for both of them.
//
// QUANTITIES ONLY. Late minutes are raw minutes past grace (D4); overtime minutes are derived
// and worth nothing until approved (D5); nothing in this file knows what a minute costs.
import {
  DUPLICATE_PUNCH_WINDOW_MINUTES,
  type AttendanceDayFlag,
  type AttendanceDayStatus,
  type AttendancePunchDirection,
  type AttendancePunchSource,
} from '@ecms/contracts';

const CAIRO_TZ = 'Africa/Cairo';

const cairoClock = new Intl.DateTimeFormat('en-CA', {
  timeZone: CAIRO_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** Minutes Cairo is ahead of UTC at the given instant (120 in winter, 180 under DST). */
const cairoOffsetMinutes = (instant: Date): number => {
  const parts = Object.fromEntries(
    cairoClock.formatToParts(instant).map((p) => [p.type, p.value]),
  ) as Record<string, string>;
  const asUtc = Date.UTC(
    Number(parts['year']),
    Number(parts['month']) - 1,
    Number(parts['day']),
    Number(parts['hour']) === 24 ? 0 : Number(parts['hour']),
    Number(parts['minute']),
  );
  return Math.round((asUtc - instant.getTime()) / 60_000);
};

/**
 * The UTC instant at which a Cairo wall-clock `HH:mm` occurs on a UTC-midnight date-only value.
 * Two correction passes handle a guess that lands on the other side of a DST switch. This is a
 * wall-clock→instant conversion, not a second notion of "today" — date-only work stays on
 * `hr/shared/business-date` (§1.3).
 */
export const cairoInstant = (dateOnly: Date, time: string): Date => {
  const [h, m] = time.split(':').map(Number) as [number, number];
  const wallMinutes = h * 60 + m;
  let guess = new Date(dateOnly.getTime() + (wallMinutes - 120) * 60_000);
  for (let i = 0; i < 2; i += 1) {
    guess = new Date(dateOnly.getTime() + (wallMinutes - cairoOffsetMinutes(guess)) * 60_000);
  }
  return guess;
};

export interface EngineShift {
  startTime: string;
  endTime: string;
  crossesMidnight: boolean;
  breakMinutes: number;
  graceInMinutes: number;
  graceOutMinutes: number;
}

export interface EnginePunch {
  at: Date;
  direction: AttendancePunchDirection;
  source: AttendancePunchSource;
  /** String id or null — compared against the employee's branch for the D8 flag. */
  branchIdAtPunch: string | null;
}

export interface DeriveDayInput {
  /** UTC-midnight date-only; the day's identity is the SHIFT START date (D3). */
  workDate: Date;
  employed: boolean;
  /** Approved leave covering the date; `halfDay` keeps the worked half (§4 step 2). */
  leave: { leaveId: string; halfDay: boolean } | null;
  holiday: boolean;
  weekend: boolean;
  shift: EngineShift | null;
  /** Punches attributed to this work date, superseded ones already excluded, any order. */
  punches: EnginePunch[];
  employeeBranchId: string;
}

export interface DerivedDay {
  status: AttendanceDayStatus;
  firstInAt: Date | null;
  lastOutAt: Date | null;
  workedMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  overtimeMinutes: number;
  leaveId: string | null;
  flags: AttendanceDayFlag[];
}

/** The shift's [start, end] instants on a work date — end lands next day when it crosses midnight. */
export const shiftWindow = (
  workDate: Date,
  shift: Pick<EngineShift, 'startTime' | 'endTime' | 'crossesMidnight'>,
): { start: Date; end: Date } => {
  const start = cairoInstant(workDate, shift.startTime);
  const endDate = shift.crossesMidnight ? new Date(workDate.getTime() + 86_400_000) : workDate;
  return { start, end: cairoInstant(endDate, shift.endTime) };
};

/**
 * The punch-attribution window for a work date (D3): generous margins so an early arrival or a
 * long overtime tail still belongs to the day, tight enough that the next shift's punches do not.
 */
export const PUNCH_WINDOW_BEFORE_MS = 6 * 60 * 60 * 1000;
export const PUNCH_WINDOW_AFTER_MS = 12 * 60 * 60 * 1000;

const minutesBetween = (from: Date, to: Date): number =>
  Math.floor((to.getTime() - from.getTime()) / 60_000);

const empty = {
  firstInAt: null,
  lastOutAt: null,
  workedMinutes: 0,
  lateMinutes: 0,
  earlyLeaveMinutes: 0,
  overtimeMinutes: 0,
  leaveId: null,
  flags: [] as AttendanceDayFlag[],
};

const flagsOf = (punches: readonly EnginePunch[], employeeBranchId: string): AttendanceDayFlag[] => {
  const flags: AttendanceDayFlag[] = [];
  if (punches.some((p) => p.branchIdAtPunch !== null && p.branchIdAtPunch !== employeeBranchId)) {
    flags.push('crossBranchPunch');
  }
  // AT-D2 (D12.3/D12.4) — two different facts, two different signals. A hand-entry is somebody
  // typing a time; an approved correction travelled request → manager → HR before it was written.
  // Until this split both raised `manualPunch`, and a reviewer could not tell them apart.
  if (punches.some((p) => p.source === 'manual')) flags.push('manualPunch');
  if (punches.some((p) => p.source === 'regularization')) flags.push('regularizedPunch');
  return flags;
};

/** What the counting rule reads of a punch: the engine's punches and the card's rows alike. */
export interface CountablePunch {
  at: Date;
  direction: AttendancePunchDirection;
  source: AttendancePunchSource;
}

export interface CountedPunches<T extends CountablePunch> {
  /** The punches that count, oldest first. The others are still evidence, only not counted. */
  kept: T[];
  /** The first counted punch — the engine's first-in. */
  checkIn: T | null;
  /** The last counted punch, when at least two count — the engine's last-out. */
  checkOut: T | null;
}

const DUPLICATE_PUNCH_WINDOW_MS = DUPLICATE_PUNCH_WINDOW_MINUTES * 60_000;

/** A check-out made on the phone: the person said, on purpose, that they are leaving. */
const closesTheDay = (p: CountablePunch): boolean => p.source === 'mobile' && p.direction === 'out';

/** A check-in made on the phone: the person said, on purpose, that they are arriving. */
const checksIn = (p: CountablePunch): boolean => p.source === 'mobile' && p.direction === 'in';

const text = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Oldest first. Two punches at the same instant are ordered by what they are, never by where they
 * stood in the input, so the result does not depend on the input's order (§4): the phone's
 * check-out first (at the same instant, the person's own «I am leaving» is the first word), then
 * by source and direction.
 */
const byTime = (a: CountablePunch, b: CountablePunch): number =>
  a.at.getTime() - b.at.getTime() ||
  Number(closesTheDay(b)) - Number(closesTheDay(a)) ||
  text(a.source, b.source) ||
  text(a.direction, b.direction);

/**
 * The punches that count (D13), in time order:
 *
 * - COLLAPSE — a punch within `DUPLICATE_PUNCH_WINDOW_MINUTES` (inclusive) of the previous KEPT
 *   punch is not kept. Measured from the kept punch, not chained from the dropped one, so a run
 *   of taps a few minutes apart cannot walk the window forward: 09:00, 09:10, 09:20 keeps 09:00
 *   and 09:20.
 * - A PHONE CHECK-IN IS ONLY EVER THE FIRST — a phone check-in (`mobile` + `in`) after a kept
 *   punch is a repeated check-in, recorded and never counted: on both the device and the phone the
 *   FIRST check-in counts, however far apart they are. Pairing is positional, so without this a
 *   device punch imported late (08:40) would turn the phone's 09:00 check-in into the check-out.
 * - CLOSE — the first kept phone check-out (`mobile` + `out`) closes the day: nothing after it is
 *   kept. A device punch after it is recorded, never counted.
 *
 * Pure and order-independent; the input is not mutated.
 */
export const countedPunches = <T extends CountablePunch>(
  punches: readonly T[],
): CountedPunches<T> => {
  const kept: T[] = [];
  for (const p of [...punches].sort(byTime)) {
    const last = kept[kept.length - 1];
    if (last !== undefined) {
      if (closesTheDay(last)) break;
      if (checksIn(p)) continue;
      if (p.at.getTime() - last.at.getTime() <= DUPLICATE_PUNCH_WINDOW_MS) continue;
    }
    kept.push(p);
  }
  return {
    kept,
    checkIn: kept[0] ?? null,
    checkOut: kept.length >= 2 ? (kept[kept.length - 1] ?? null) : null,
  };
};

/** What the attribution reads of a punch: its source and, for a phone punch, its work date. */
export interface AttributablePunch {
  source: AttendancePunchSource;
  /** The work date (UTC-midnight date-only) a phone punch was written for (D3); else absent. */
  workDate?: Date | null;
}

const dateOnlyText = (date: Date): string => date.toISOString().slice(0, 10);

/**
 * Does the punch belong to `workDate`'s day? Punches are attributed by time — the shift's window
 * with its margins — and two neighbouring work dates' windows can overlap. A phone punch, though,
 * names its work date when it is written (D3, the same date its one-a-day slot is taken on), and it
 * counts on that date only: it can never count on, or close, the night before or the day after.
 * Every other punch is attributed by its time alone.
 */
export const attributedTo = (workDate: Date, punch: AttributablePunch): boolean =>
  punch.source !== 'mobile' ||
  punch.workDate === undefined ||
  punch.workDate === null ||
  dateOnlyText(punch.workDate) === dateOnlyText(workDate);

export const deriveDay = (input: DeriveDayInput): DerivedDay | null => {
  // 1 — not employed on that date: no row at all.
  if (!input.employed) return null;

  // Flags read EVERY punch — they are signals about the evidence, and a punch that was not counted
  // is still evidence. The arithmetic below reads only the counted ones.
  const flags = flagsOf(input.punches, input.employeeBranchId);
  const { kept, checkIn, checkOut } = countedPunches(input.punches);

  // 2 — leave wins over absence. A half-day keeps the worked half: presence minutes are computed
  // when they exist, but nothing is "late" against a day the employee was excused from.
  if (input.leave !== null) {
    const worked =
      input.leave.halfDay && checkIn !== null && checkOut !== null
        ? Math.max(0, minutesBetween(checkIn.at, checkOut.at) - (input.shift?.breakMinutes ?? 0))
        : 0;
    return {
      ...empty,
      status: 'onLeave',
      leaveId: input.leave.leaveId,
      firstInAt: input.leave.halfDay ? (checkIn?.at ?? null) : null,
      lastOutAt: input.leave.halfDay ? (checkOut?.at ?? null) : null,
      workedMinutes: worked,
      flags,
    };
  }

  // 3 / 4 — the calendar speaks before absence does.
  if (input.holiday) return { ...empty, status: 'holiday', flags };
  if (input.weekend) return { ...empty, status: 'weekend', flags };

  // 5 — nobody said they should be here.
  if (input.shift === null) return { ...empty, status: 'dayOff', flags };

  // 6 — expected, and no evidence of presence.
  if (kept.length === 0) return { ...empty, status: 'absent', flags };

  // 7 — evidence of arrival but not of leaving: never guessed into a day (D6). Counted punches:
  // two taps a few minutes apart are ONE punch, and one punch is not a day.
  if (checkIn === null || checkOut === null) {
    return {
      ...empty,
      status: 'incomplete',
      firstInAt: checkIn?.at ?? null,
      flags,
    };
  }

  // 8 — compute. First-in / last-out over the counted punches; directions recorded by devices are
  // advisory (many log presence only), so the pairing is positional.
  const firstIn = checkIn.at;
  const lastOut = checkOut.at;
  const { start, end } = shiftWindow(input.workDate, input.shift);

  const workedMinutes = Math.max(
    0,
    minutesBetween(firstIn, lastOut) - input.shift.breakMinutes,
  );
  const graceInEnd = new Date(start.getTime() + input.shift.graceInMinutes * 60_000);
  const lateMinutes = firstIn > graceInEnd ? minutesBetween(start, firstIn) : 0;
  const graceOutStart = new Date(end.getTime() - input.shift.graceOutMinutes * 60_000);
  const earlyLeaveMinutes = lastOut < graceOutStart ? minutesBetween(lastOut, end) : 0;
  const overtimeMinutes = lastOut > end ? minutesBetween(end, lastOut) : 0;

  const status: AttendanceDayStatus =
    lateMinutes > 0 && earlyLeaveMinutes > 0
      ? 'lateAndEarly'
      : lateMinutes > 0
        ? 'late'
        : earlyLeaveMinutes > 0
          ? 'earlyLeave'
          : 'present';

  return {
    status,
    firstInAt: firstIn,
    lastOutAt: lastOut,
    workedMinutes,
    lateMinutes,
    earlyLeaveMinutes,
    overtimeMinutes,
    leaveId: null,
    flags,
  };
};
