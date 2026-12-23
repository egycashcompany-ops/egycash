// WHICH SCANS AN APPROVED CORRECTION REPLACES — the corrected date's own, and nobody else's.
//
// The proposal declares one date's check-in and check-out. It used to supersede every scan from
// twelve hours before the one to twelve hours after the other, and for somebody on 20:00–08:00
// those are, to the minute, the leaving of the night before and the arrival of the night after:
// correcting one night cut its two neighbours in half.
//
// So the date is read as the day engine reads it, twice. Before the correction: what the date
// counts today is what it replaces. With the correction in place: what the date still draws (the
// morning's scan of a night whose check-in was forgotten, a leaving pressed on Check-in) is that
// day's as well. A scan another date reads too is left: with working times in force the windows of
// two neighbouring nights overlap, and it is not this date's to take.
//
// PURE — no I/O. `read` is the engine's own reading of a date (`scanReaderFor`).
import { addDays } from '../../shared/business-date';
import { type EnginePunch } from '../day-records';

/** The dates after a corrected one that its scans can still be read on, and the one before it. */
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
  /** What the date reads and no neighbour does. */
  const own = (from: readonly P[]): Set<P> => {
    const elsewhere = new Set(neighbours.flatMap((date) => read(date, from)));
    return new Set(read(workDate, from).filter((p) => !elsewhere.has(p)));
  };

  const before = own(punches);
  let left = punches.filter((p) => !before.has(p));
  for (;;) {
    const drawn = own([...left, ...correction]);
    const next = left.filter((p) => !drawn.has(p));
    if (next.length === left.length) break;
    left = next;
  }

  const kept = new Set(left);
  const after = [...left, ...correction];
  return {
    replaced: punches.filter((p) => !kept.has(p)),
    changed: neighbours.filter((date) => {
      const was = read(date, punches);
      const is = new Set(read(date, after));
      return was.length !== is.size || was.some((p) => !is.has(p));
    }),
  };
};
