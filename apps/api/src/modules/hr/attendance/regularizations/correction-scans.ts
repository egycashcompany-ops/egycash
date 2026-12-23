// WHICH SCANS AN APPROVED CORRECTION REPLACES — the corrected date's own, and nobody else's.
//
// The proposal declares one date's check-in and check-out. It used to supersede every scan from
// twelve hours before the one to twelve hours after the other, and for somebody on 20:00–08:00
// those are, to the minute, the leaving of the night before and the arrival of the night after:
// correcting one night cut its two neighbours in half.
//
// So it replaces what the date counted until now, as the day engine reads it. A scan another date
// reads too is left: with working times in force the windows of two neighbouring nights overlap, and
// it is not this date's to take. Nothing is lost by leaving one, because a corrected date is derived
// from the correction alone (`evidenceOf`), and nothing is taken on a guess: a press the correction
// draws to its date — a leaving on the wrong button the next morning — stays as it was recorded, and
// is the next date's again if a later press says it was an arrival after all.
//
// And it settles which date that is (`dateOfCorrection`), because the form has no box for it.
//
// PURE — no I/O. `read` is the engine's own reading of a date (`scanReaderFor`).
import { addDays, cairoCalendarDate, dateOnlyIso } from '../../shared/business-date';
import {
  beforeArrivals,
  cairoInstant,
  type EnginePunch,
  type EngineShift,
  isCorrection,
  type ScanReader,
  shiftWindow,
} from '../day-records';

/** Scans this near the times typed are about the same duty; further away, they are another's. */
const BESIDE_MS = 2 * 60 * 60 * 1000;

/** The dates around a corrected one whose reading its scans can change. */
export const CORRECTION_NEIGHBOURS = [-1, 1, 2] as const;

export interface CorrectionEffect<P> {
  /** The scans the correction supersedes. */
  replaced: P[];
  /** The neighbouring dates that read other scans than before, and have to be derived again. */
  changed: Date[];
}

export const correctionEffect = <P extends EnginePunch>(
  workDate: Date,
  punches: readonly P[],
  correction: readonly P[],
  read: (date: Date, punches: readonly P[]) => P[],
): CorrectionEffect<P> => {
  const neighbours = CORRECTION_NEIGHBOURS.map((offset) => addDays(workDate, offset));
  const before = neighbours.map((date) => read(date, punches));
  const elsewhere = new Set(before.flat());
  // A check-in long after the leaving typed opens another duty: midnight's, begun at 23:50 of a date
  // that began at 00:02. The date shows the correction either way; the scan is not cancelled for it.
  const over = Math.max(...correction.map((p) => p.at.getTime())) + BESIDE_MS;
  const opensAnother = (p: P): boolean =>
    p.direction === 'in' && !isCorrection(p) && p.at.getTime() >= over;
  const replaced = read(workDate, punches).filter((p) => !elsewhere.has(p) && !opensAnother(p));
  const after = [...punches.filter((p) => !replaced.includes(p)), ...correction];
  return {
    replaced,
    changed: neighbours.filter((date, i) => {
      const was = before[i] ?? [];
      const is = new Set(read(date, after));
      return was.length !== is.size || was.some((p) => !is.has(p));
    }),
  };
};

/** The dates `dateOfCorrection` chooses from: the check-in's own, and the one either side of it. */
export const datesAround = (checkIn: Date): [Date, Date, Date] => {
  const own = cairoCalendarDate(checkIn);
  return [addDays(own, -1), own, addDays(own, 1)];
};

export interface Span {
  from: Date;
  to: Date;
}

const sharedMs = (a: Span, b: Span): number =>
  Math.min(a.to.getTime(), b.to.getTime()) - Math.max(a.from.getTime(), b.from.getTime());

/** Two proposals for one duty, one of them perhaps with a time put right: they mostly overlap. */
export const sameDuty = (a: Span, b: Span): boolean =>
  sharedMs(a, b) * 2 >
  Math.max(a.to.getTime() - a.from.getTime(), b.to.getTime() - b.from.getTime());

/**
 * THE DATE A CORRECTION IS FOR, from the two times typed. The request names one, but the form only
 * knows the date it was opened on, and a person can type another's.
 *
 *   1. A duty already corrected is corrected again where it stands.
 *   2. With hours expected, the date whose hours the check-in opens, up to two hours early, or
 *      whose hours hold more than half of the time typed.
 *   3. Otherwise the check-in's own date, or the night of it before 03:00 if that is the one named.
 *
 * Around midnight the third leaves two dates it could be, and the scans say which. The duty may
 * have its check-in on the date beside: 23:45 at the reader, 00:00 typed. And if the date already
 * shows another duty, whole and hours away, the correction is not of that duty: it is the date
 * beside it, as long as what that one shows is within two hours of the times typed. If it is not,
 * neither date can take the correction without losing a duty, and there is none: null. So a night
 * begun at 23:50 is not written over the one before it, begun at 00:02.
 */
export const dateOfCorrection = (
  named: Date,
  typed: Span,
  shiftOn: (date: Date) => EngineShift | null,
  shows: (date: Date) => ReturnType<ScanReader['shows']>,
): Date | null => {
  const { from, to } = typed;
  const dates = datesAround(from);
  const [before, own, after] = dates;

  const corrected = dates.find((date) => {
    const { arrival, departure } = shows(date);
    if (arrival === null || departure === null || !isCorrection(arrival)) return false;
    return sameDuty({ from: arrival.at, to: departure.at }, typed);
  });
  if (corrected !== undefined) return corrected;

  const hoursOf = (date: Date): Span | null => {
    const shift = shiftOn(date);
    if (shift === null) return null;
    const { start, end } = shiftWindow(date, shift);
    return { from: start, to: end };
  };
  const opened = dates.find((date) => {
    const early = (hoursOf(date)?.from.getTime() ?? -Infinity) - from.getTime();
    return early >= 0 && early <= BESIDE_MS;
  });
  const held = dates.find((date) => {
    const hours = hoursOf(date);
    return hours !== null && sharedMs(hours, typed) * 2 > to.getTime() - from.getTime();
  });
  const expected = opened ?? held;
  if (expected !== undefined) return expected;

  const night = beforeArrivals(from, own);
  const midnight = cairoInstant(after, '00:00').getTime();
  const beside = night ? before : midnight - from.getTime() <= BESIDE_MS ? after : null;
  const [date, other] =
    night && dateOnlyIso(named) === dateOnlyIso(before) ? [before, own] : [own, beside];
  if (other === null) return date;

  const here = shows(date);
  const there = shows(other);
  const opensIt = (p: EnginePunch | null): boolean =>
    p !== null && Math.abs(p.at.getTime() - from.getTime()) <= BESIDE_MS;
  if (opensIt(here.arrival)) return date;
  if (opensIt(there.arrival)) return other;

  // Two hours away and not merely apart: a date whose presses carry no direction, or the wrong one,
  // reads «this morning's leaving → this evening's arrival», which ends where the night typed begins.
  const earliest = from.getTime() - BESIDE_MS;
  const latest = to.getTime() + BESIDE_MS;
  const another =
    here.arrival !== null &&
    here.departure !== null &&
    (here.departure.at.getTime() <= earliest || here.arrival.at.getTime() >= latest);
  if (!another) return date;
  const free = [there.arrival, there.departure].every(
    (p) => p === null || (p.at.getTime() >= earliest && p.at.getTime() <= latest),
  );
  return free ? other : null;
};
