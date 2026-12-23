// WHICH DAY A SCAN BELONGS TO WHEN NOTHING SAYS WHEN THE PERSON WORKS — read off the scans.
//
// With a shift or a pattern the expected hours answer it (`punchWindowFor`, `attributePunches`).
// With none, the day used to be the Cairo calendar day alone, and that split every night in two: in
// at 20:00 «حضر فقط», out at 08:00 the next date «انصراف فقط». Since the owner switched working
// times off (23 December: «المهم إن الشخص يبصم حضور وانصراف فقط») that is everybody's case, so the
// scans have to answer for themselves:
//
//   A CHECK-OUT BELONGS TO THE CHECK-IN IT CLOSES. When the first directional scan of a date is a
//   check-out, and the date before ends on a check-in nobody closed, not longer ago than a duty can
//   run, that check-out — and what came before it that morning — is the evening before's.
//
// Everything else stays on its own calendar date, and a phone punch stays on the work date it was
// written for (D13). Every scan is one day's and one day's only. A reader that sends no direction
// says nothing here: its scans stay on the date they were made.
//
// PURE — no I/O — and used by every path that draws a day's punches: the screens, the stored row
// and the phone card, so the three cannot disagree about a night.
import { cairoInstant, type EnginePunch } from './derive-day';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/**
 * How long after a check-in a check-out still closes it: eighteen hours, which is until 03:00 for a
 * day started at 09:00 — as late as a check-out counted for that day before working times were
 * switched off — and covers a twelve-hour night with room to spare. Longer than that, the check-in
 * was forgotten, and a check-out the next day is not its end.
 */
const OPEN_CHECK_IN_MS = 18 * HOUR_MS;

/** How long after the full duty a guard may still check out of it. */
const LONG_DUTY_MARGIN_MS = 2 * HOUR_MS;

/** A second press of Check-out this soon after the first is the same leaving. */
const CHECK_OUT_REPEAT_MS = 2 * HOUR_MS;

/**
 * The limit above for one person. The department's stored hours are read for THIS ALONE — never to
 * say when anybody is due — because a 24-hour security duty is longer than any limit that is safe
 * for everybody else: past 18 hours, a day worker's forgotten check-out and the next morning's
 * wrong button look exactly like a guard going home.
 */
export const openCheckInMs = (departmentHours: number | null): number =>
  Math.max(
    OPEN_CHECK_IN_MS,
    departmentHours === null ? 0 : departmentHours * HOUR_MS + LONG_DUTY_MARGIN_MS,
  );

const cairoMidnight = (workDate: Date, days: number): Date =>
  cairoInstant(new Date(workDate.getTime() + days * DAY_MS), '00:00');

/** The scans `punchesByScan` has to see: the date's own and both neighbours', inclusive. */
export const scanWindowFor = (workDate: Date): { from: Date; to: Date } => ({
  from: cairoMidnight(workDate, -1),
  to: new Date(cairoMidnight(workDate, 2).getTime() - 1),
});

/** When a punch written for `workDate` can still be counted on it: that date and the one after. */
export const scanDayWindow = (workDate: Date): { from: Date; to: Date } => ({
  from: cairoMidnight(workDate, 0),
  to: scanWindowFor(workDate).to,
});

const dateOnlyText = (date: Date): string => date.toISOString().slice(0, 10);

const isPinned = (p: EnginePunch): boolean => p.source === 'mobile' && p.workDate != null;

/** `next`'s scans that close `day`'s open check-in. Both sorted; empty when nothing is open. */
const closingScans = <P extends EnginePunch>(
  day: readonly P[],
  next: readonly P[],
  openMs: number,
): P[] => {
  // The check-in still open: the first one after the day's last check-out.
  const lastOut = day.reduce((at, p) => (p.direction === 'out' ? p.at.getTime() : at), -Infinity);
  const open = day.find((p) => p.direction === 'in' && p.at.getTime() > lastOut);
  if (open === undefined) return [];
  const free = next.filter((p) => !isPinned(p));
  const out = free.find((p) => p.direction === 'out');
  if (out === undefined || out.at.getTime() - open.at.getTime() > openMs) return [];
  const nextIn = next.find((p) => p.direction === 'in')?.at.getTime() ?? Infinity;
  if (nextIn < out.at.getTime()) return [];
  return free.filter(
    (p) =>
      p.at.getTime() <= out.at.getTime() ||
      (p.direction === 'out' &&
        p.at.getTime() < nextIn &&
        p.at.getTime() - out.at.getTime() < CHECK_OUT_REPEAT_MS),
  );
};

/**
 * The scans of `workDate`, from punches that cover `scanWindowFor(workDate)` — any order in, time
 * order out, the caller's own references.
 */
export const punchesByScan = <P extends EnginePunch>(
  workDate: Date,
  punches: readonly P[],
  openMs: number,
): P[] => {
  const sorted = [...punches].sort((a, b) => a.at.getTime() - b.at.getTime());
  const onDay = (offset: number): P[] => {
    const date = dateOnlyText(new Date(workDate.getTime() + offset * DAY_MS));
    const from = cairoMidnight(workDate, offset).getTime();
    const to = cairoMidnight(workDate, offset + 1).getTime();
    return sorted.filter((p) =>
      isPinned(p)
        ? dateOnlyText(p.workDate as Date) === date
        : p.at.getTime() >= from && p.at.getTime() < to,
    );
  };
  const own = onDay(0);
  const taken = new Set(closingScans(onDay(-1), own, openMs));
  const kept = own.filter((p) => !taken.has(p));
  return [...kept, ...closingScans(kept, onDay(1), openMs)];
};
