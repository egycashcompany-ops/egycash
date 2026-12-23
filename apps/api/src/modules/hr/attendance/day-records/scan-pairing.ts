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
// People press the wrong button and press it twice, so «ends on» and «first» are read after the
// organization's re-tap gap, as the day itself reads its scans, and before 03:00 nobody arrives: a
// check-in pressed at 00:30 on the way back into the site does not end the night.
//
// Everything else stays on its own calendar date, and a phone punch stays on the work date it was
// written for (D13). Every scan is one day's and one day's only. A reader that sends no direction
// says nothing here: its scans stay on the date they were made.
//
// AN APPROVED CORRECTION IS ITS OWN DATE'S TOO, and it says for certain when that day was left. So
// the scans of the leaving go with it, whatever button they carry (`scansOfDeclaredLeaving`), and it
// says nothing of the evening before: approving it leaves that one's arrival and check-out alone.
//
// PURE — no I/O — and used by every path that draws a day's punches: the screens, the stored row
// and the phone card, so the three cannot disagree about a night.
import { cairoCalendarDate } from '../../shared/business-date';
import {
  attributePunches,
  cairoInstant,
  isCorrection,
  namesItsDate,
  punchWindowFor,
  type EnginePunch,
  type EngineShift,
} from './derive-day';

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

/**
 * How long the PHONE CARD goes on offering a check-out: a twelve-hour night and the same two hours.
 * Shorter than the limit above, because the card has one button. A reader is told «out» by the
 * person; the card, still offering last night's check-out at 08:00 to somebody in at 16:00 who
 * forgot it, would leave them no way to check in this morning.
 */
const PHONE_OPEN_CHECK_IN_MS = 14 * HOUR_MS;

/** Before this hour (Cairo) a punch belongs to the night before, never to an arrival. */
const FIRST_ARRIVAL = '03:00';

/** A second press of Check-out this soon after the first is the same leaving. */
const CHECK_OUT_REPEAT_MS = 2 * HOUR_MS;

/** How long a long duty's check-out stays on the phone card after the next duty's check-in. */
const NEXT_DUTY_BEGUN_MS = 30 * 60 * 1000;

/** How many dates before a date its scans are followed from (`punchesByScan`). */
const CHAIN_DAYS = 3;

/** What the pairing needs to know of the person and of the organization. */
export interface ScanPairing {
  /** The hours stored for their department (`openCheckInMs`), or null. */
  departmentHours: number | null;
  /** `hr.attendance.minPunchGapMinutes`, as `deriveDay` collapses re-taps by. */
  minPunchGapMinutes: number;
}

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

/** Before 03:00 of `date`: too early for anybody to be arriving for it. */
export const beforeArrivals = (at: Date, date: Date): boolean =>
  at.getTime() < cairoInstant(date, FIRST_ARRIVAL).getTime();

/**
 * Today's first check-in that is an arrival: not one pressed before 03:00 — from today's scans, the
 * night's already taken out of them (`punchesByScan`).
 */
export const arrivalOn = (today: Date, punches: readonly EnginePunch[]): Date | null =>
  punches.find((p) => p.direction === 'in' && (namesItsDate(p) || !beforeArrivals(p.at, today)))
    ?.at ?? null;

/**
 * Does the phone card still offer the check-out of a check-in made the day before `today`?
 *
 * Within fourteen hours of the check-in, always: a check-in at a reader this morning does not say
 * the night is over, because a reader left on «حضور» at the exit writes one too. Past that — a
 * 24-hour duty — the next duty's check-in ends it, half an hour later: the guard who presses for
 * the new duty first still has the old one to check out of.
 */
export const phoneCheckInOpen = (
  checkInAt: Date,
  now: Date,
  today: Date,
  departmentHours: number | null,
  arrivedTodayAt: Date | null = null,
): boolean => {
  const since = now.getTime() - checkInAt.getTime();
  if (since > openCheckInMs(departmentHours)) return false;
  if (since <= PHONE_OPEN_CHECK_IN_MS) return true;
  if (arrivedTodayAt !== null && now.getTime() - arrivedTodayAt.getTime() >= NEXT_DUTY_BEGUN_MS) {
    return false;
  }
  return (
    beforeArrivals(now, today) ||
    (departmentHours !== null && since <= departmentHours * HOUR_MS + LONG_DUTY_MARGIN_MS)
  );
};

/** A duty that runs into the next one: a 24-hour guard is due again as this one ends. */
export const isRoundTheClock = (departmentHours: number | null): boolean =>
  departmentHours !== null && departmentHours * HOUR_MS > OPEN_CHECK_IN_MS;

const cairoMidnight = (workDate: Date, days: number): Date =>
  cairoInstant(new Date(workDate.getTime() + days * DAY_MS), '00:00');

/**
 * The scans `punchesByScan` has to see, inclusive: the date's own, the next one's, and two before —
 * which of yesterday's scans closed the evening before it says whether yesterday was left open.
 */
export const scanWindowFor = (workDate: Date): { from: Date; to: Date } => ({
  from: cairoMidnight(workDate, -CHAIN_DAYS),
  to: new Date(cairoMidnight(workDate, 2).getTime() - 1),
});

/**
 * What to load to read a date: all that its scans are told by, and with a shift the shift's own
 * window too. The wider of the two, because a correction may be far from the shift it replaces.
 */
export const loadWindowFor = (
  workDate: Date,
  shift: EngineShift | null,
): { from: Date; to: Date } => {
  const scans = scanWindowFor(workDate);
  if (shift === null) return scans;
  const { from, to } = punchWindowFor(workDate, shift);
  return { from: from < scans.from ? from : scans.from, to: to > scans.to ? to : scans.to };
};

/** When a punch written for `workDate` can still be counted on it: that date and the one after. */
export const scanDayWindow = (workDate: Date): { from: Date; to: Date } => ({
  from: cairoMidnight(workDate, 0),
  to: scanWindowFor(workDate).to,
});

const dateOnlyText = (date: Date): string => date.toISOString().slice(0, 10);

/**
 * How a date's scans end, re-taps folded: on a check-in nobody closed (`openSince`, the first one
 * after the last check-out), or on a check-out (`closedAt`). Of presses less than the gap apart the
 * first directional one counts, as it does on the day itself, so a check-out pressed by mistake two
 * minutes after the check-in closes nothing. A check-in right after a check-out counts where the
 * check-out had nothing to close — the mistake came first, and was put right — and where it is a
 * 24-hour guard's, whose next duty starts then.
 */
const endOf = (
  day: readonly EnginePunch[],
  { departmentHours, minPunchGapMinutes }: ScanPairing,
): { openSince: number | null; closedAt: number | null } => {
  const gap = minPunchGapMinutes * 60_000;
  const guard = isRoundTheClock(departmentHours);
  let openSince: number | null = null;
  let closedAt: number | null = null;
  let visitAt = -Infinity;
  let visit: EnginePunch['direction'] = 'unknown';
  let closedNothing = false;
  for (const p of day) {
    const at = p.at.getTime();
    if (at - visitAt >= gap) {
      visitAt = at;
      visit = 'unknown';
    }
    if (p.direction === 'unknown') continue;
    const begins = visit === 'out' && p.direction === 'in' && (guard || closedNothing);
    if (visit !== 'unknown' && !begins) continue;
    visit = p.direction;
    if (p.direction === 'out') {
      closedNothing = openSince === null;
      openSince = null;
      closedAt = at;
    } else {
      openSince ??= at;
    }
  }
  return { openSince, closedAt: openSince === null ? closedAt : null };
};

/** The reader's first check-out of a date, if any: the others say themselves which date they are for. */
const firstReaderOut = (scans: readonly EnginePunch[]): number | null =>
  scans.find((p) => p.direction === 'out' && !namesItsDate(p))?.at.getTime() ?? null;

/**
 * `next`'s scans that belong to the day before being left at `closedAt`. None when somebody had
 * already arrived on `next` by then: the check-out is not the day before's. A check-in pressed
 * before 03:00 is no arrival, and neither is the wrong button of the leaving itself.
 */
const scansOfLeaving = <P extends EnginePunch>(
  closedAt: number,
  openSince: number | null,
  next: readonly P[],
  nextDate: Date,
  { departmentHours, minPunchGapMinutes }: ScanPairing,
): P[] => {
  const gap = minPunchGapMinutes * 60_000;
  const guard = isRoundTheClock(departmentHours);
  // Check-in pressed within the gap of the leaving. What comes next says what it was: a check-out
  // means that somebody was there to leave again, so it was an arrival; a check-in means that
  // nobody was, so it was the leaving. With nothing after it, it is the leaving only if it came
  // first, at the end of an ordinary night: a check-in after a check-out may be a morning worked.
  // Up to midnight: a phone check-out made after it is beyond the scans `closedAt`'s date is read from.
  // Nor does a correction's check-out count: it closes the check-in the same correction states.
  const over = cairoMidnight(nextDate, 1).getTime();
  const later = next.filter(
    (p) =>
      !(isCorrection(p) && p.direction === 'out') &&
      p.at.getTime() < over &&
      p.at.getTime() - closedAt >= (p.direction === 'out' ? CHECK_OUT_REPEAT_MS : gap),
  );
  const nextPress = later.find((p) => p.direction !== 'unknown')?.direction ?? null;
  const ordinaryNight = openSince === null || closedAt - openSince <= PHONE_OPEN_CHECK_IN_MS;
  const sameLeaving = (p: P): boolean => {
    if (guard || namesItsDate(p) || Math.abs(p.at.getTime() - closedAt) >= gap) return false;
    if (p.at.getTime() >= closedAt) {
      return nextPress === 'in' || (later.length === 0 && beforeArrivals(p.at, nextDate));
    }
    return ordinaryNight && (nextPress === 'in' || later.length === 0);
  };
  // A 24-hour guard who pressed for the new duty first, then checked out of the old one.
  const nextDuty = (p: P): boolean =>
    guard && p.direction === 'in' && !namesItsDate(p) && Math.abs(p.at.getTime() - closedAt) < gap;

  // A correction of `next` says when that day began, not when the one before it ended.
  const checkIns = next.filter((p) => p.direction === 'in' && !isCorrection(p) && !sameLeaving(p));
  const arrived = checkIns.some(
    (p) =>
      p.at.getTime() < closedAt &&
      !nextDuty(p) &&
      (namesItsDate(p) || !beforeArrivals(p.at, nextDate)),
  );
  if (arrived) return [];
  const nextIn = checkIns.find((p) => p.at.getTime() >= closedAt)?.at.getTime() ?? Infinity;
  return next.filter(
    (p) =>
      !namesItsDate(p) &&
      !nextDuty(p) &&
      (p.at.getTime() <= closedAt ||
        sameLeaving(p) ||
        (p.direction === 'out' &&
          p.at.getTime() < nextIn &&
          p.at.getTime() - closedAt < CHECK_OUT_REPEAT_MS)),
  );
};

/**
 * `next`'s scans that belong to the day before when an approved correction says it was left at
 * `closedAt`: all of them until two hours after it. That the person was still at work, and then
 * left, is settled, so neither the wrong button nor a reader that sends none makes an arrival of
 * them. A check-in is one only when the next press that date is a check-out after those two hours:
 * somebody stayed on, or came back — so while they are still at work it is read as the leaving, and
 * as the arrival once they check out. A 24-hour guard's next duty begins as this one ends, so from
 * two hours before it what is not a check-out is the new duty's.
 */
const scansOfDeclaredLeaving = <P extends EnginePunch>(
  closedAt: number,
  next: readonly P[],
  nextDate: Date,
  { departmentHours, minPunchGapMinutes }: ScanPairing,
): P[] => {
  const over = cairoMidnight(nextDate, 1).getTime();
  const left = closedAt + CHECK_OUT_REPEAT_MS;
  const guard = isRoundTheClock(departmentHours);
  const gap = Math.max(1, minPunchGapMinutes * 60_000);
  const arrives = (p: P): boolean => {
    if (p.direction !== 'in' || isCorrection(p)) return false;
    const since = (other: P): number => other.at.getTime() - p.at.getTime();
    const after = next.find(
      (other) => other.direction !== 'unknown' && other.at.getTime() < over && since(other) >= gap,
    );
    return after?.direction === 'out' && after.at.getTime() >= left;
  };
  const arrivedAt = next.find(arrives)?.at.getTime() ?? Infinity;
  return next.filter((p) => {
    const at = p.at.getTime();
    if (namesItsDate(p) || at >= left) return false;
    if (guard) return p.direction === 'out' || at < closedAt - CHECK_OUT_REPEAT_MS;
    return at < arrivedAt;
  });
};

/** The leaving an approved correction gives a date, if it has one. */
const declaredLeaving = (day: readonly EnginePunch[]): number | null =>
  day
    .filter((p) => isCorrection(p) && p.direction === 'out')
    .at(-1)
    ?.at.getTime() ?? null;

/**
 * `next`'s scans that belong to `day`, the date before it, both sorted. `day` is left by the
 * reader's first check-out of `next` over a check-in still open — or by a check-out it already
 * holds, made on the phone after midnight or up to two hours before midnight, whose second press at
 * the door is the same leaving and not a «checked out only» of the new date. An approved correction
 * of `day` settles it before either.
 */
const scansOfDayBefore = <P extends EnginePunch>(
  day: readonly P[],
  next: readonly P[],
  nextDate: Date,
  pairing: ScanPairing,
): P[] => {
  const declared = declaredLeaving(day);
  if (declared !== null) return scansOfDeclaredLeaving(declared, next, nextDate, pairing);
  const { openSince, closedAt } = endOf(day, pairing);
  if (openSince === null) {
    const midnight = cairoMidnight(nextDate, 0).getTime();
    return closedAt !== null && closedAt >= midnight - CHECK_OUT_REPEAT_MS
      ? scansOfLeaving(closedAt, null, next, nextDate, pairing)
      : [];
  }
  const out = firstReaderOut(next);
  return out !== null && out - openSince <= openCheckInMs(pairing.departmentHours)
    ? scansOfLeaving(out, openSince, next, nextDate, pairing)
    : [];
};

/**
 * Check-in pressed before 03:00 with the evening's check-in the last button before it: nobody
 * arrives then, so it is the evening's scan — the way back into the site, or a leaving on the wrong
 * button, which then reads as the leaving exactly as one pressed before midnight does. Said by the
 * two presses alone, within an ordinary night of each other: a duty that starts at midnight has its
 * own last press further back than that.
 */
const isEveningsCheckIn = (p: EnginePunch, previous: EnginePunch | null, date: Date): boolean =>
  p.direction === 'in' &&
  !namesItsDate(p) &&
  beforeArrivals(p.at, date) &&
  previous?.direction === 'in' &&
  previous.at.getTime() < cairoMidnight(date, 0).getTime() &&
  p.at.getTime() - previous.at.getTime() <= PHONE_OPEN_CHECK_IN_MS;

/**
 * The scans of `workDate`, from punches that cover `scanWindowFor(workDate)` — any order in, time
 * order out, the caller's own references.
 */
export const punchesByScan = <P extends EnginePunch>(
  workDate: Date,
  punches: readonly P[],
  pairing: ScanPairing,
): P[] => {
  const sorted = [...punches].sort((a, b) => a.at.getTime() - b.at.getTime());
  const dateAt = (offset: number): Date => new Date(workDate.getTime() + offset * DAY_MS);
  const days = new Map<string, P[]>();
  let previous: P | null = null;
  for (const p of sorted) {
    const scannedOn = cairoCalendarDate(p.at);
    const evenings = isEveningsCheckIn(p, previous, scannedOn);
    const date = namesItsDate(p)
      ? (p.workDate as Date)
      : new Date(scannedOn.getTime() - (evenings ? DAY_MS : 0));
    const key = dateOnlyText(date);
    days.set(key, [...(days.get(key) ?? []), p]);
    if (p.direction !== 'unknown' && !evenings) previous = p;
  }
  const onDay = (offset: number): P[] => days.get(dateOnlyText(dateAt(offset))) ?? [];
  const without = (own: readonly P[], taken: readonly P[]): P[] =>
    own.filter((p) => !taken.includes(p));

  // Each date is read without what belongs to the one before it. Of the date before the first, only
  // a phone or a corrected check-out made after midnight is here; without one, a reader's check-out
  // the first date opens with is taken for the end of a night, as it nearly always is — if a night
  // can end so late.
  const first = onDay(-CHAIN_DAYS);
  const firstDate = dateAt(-CHAIN_DAYS);
  const start = cairoMidnight(workDate, -CHAIN_DAYS).getTime();
  const outsBefore = onDay(-CHAIN_DAYS - 1).filter(
    (p) => p.direction === 'out' && p.at.getTime() >= start,
  );
  const declared = declaredLeaving(outsBefore);
  const firstLeft = outsBefore[0]?.at.getTime() ?? firstReaderOut(first);
  let kept =
    declared !== null
      ? without(first, scansOfDeclaredLeaving(declared, first, firstDate, pairing))
      : firstLeft === null || firstLeft - start > openCheckInMs(pairing.departmentHours)
        ? first
        : without(first, scansOfLeaving(firstLeft, null, first, firstDate, pairing));
  for (let offset = 1 - CHAIN_DAYS; offset <= 0; offset += 1) {
    const own = onDay(offset);
    kept = without(own, scansOfDayBefore(kept, own, dateAt(offset), pairing));
  }
  return [...kept, ...scansOfDayBefore(kept, onDay(1), dateAt(1), pairing)].sort(
    (a, b) => a.at.getTime() - b.at.getTime(),
  );
};

/**
 * THE PUNCHES OF A DATE, from those `loadWindowFor` loads: with a shift, what its window holds and
 * `attributePunches` gives it; with none, what the scans say. An approved correction counts however
 * far from the shift it is, because HR said when the person worked.
 */
export const punchesOfDate = <P extends EnginePunch>(
  workDate: Date,
  shift: EngineShift | null,
  punches: readonly P[],
  pairing: ScanPairing,
): P[] => {
  if (shift === null) return punchesByScan(workDate, punches, pairing);
  const { from, to } = punchWindowFor(workDate, shift);
  return attributePunches(
    workDate,
    shift,
    punches.filter((p) => isCorrection(p) || (p.at >= from && p.at <= to)),
  );
};
