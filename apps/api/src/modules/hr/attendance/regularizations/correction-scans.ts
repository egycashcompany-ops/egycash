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
// PURE — no I/O. `read` is the engine's own reading of a date (`scanReaderFor`).
import { addDays } from '../../shared/business-date';
import { type EnginePunch } from '../day-records';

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
  const replaced = read(workDate, punches).filter((p) => !elsewhere.has(p));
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
