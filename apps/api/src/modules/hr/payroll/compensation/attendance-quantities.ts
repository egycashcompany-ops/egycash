// Turning frozen attendance rows into the quantities a pay item multiplies (PY-4). PURE.
//
// This file knows the SHAPE of a feed row and nothing else about attendance: no model, no query,
// no service. It is handed rows and hands back counts, which is why every calendar case below —
// a rehire mid-month, a row from before the hire date, a slice that covers half the month — is
// tested without a database.
//
// TWO RULES CARRY THE WEIGHT:
//
//   1. a row counts only inside the TRIPLE intersection the rest of PY-3 already uses —
//      assignment ∩ period ∩ employment. The feed knows nothing about employment, so it will
//      happily hand over a day before the hire and a day after the exit; both are dropped here.
//   2. the count IS the proration. Having counted only the days that qualify, multiplying by
//      `daysInForce / daysInPeriod` afterwards would charge the same absence twice — so a
//      quantity line carries no proration factor at all (see `compensation-rules.ts`).
import {
  QUANTITY_SOURCE_UNITS,
  type AttendanceFeedRow,
  type PayItemQuantitySource,
} from '@ecms/contracts';
import { toDateOnly } from '../../shared/business-date';
import { type DateSpan } from './compensation-rules';

/**
 * The statuses that mean "came to work", by name.
 *
 * `checkedIn` IS ONE OF THEM, by the owner's ruling (2026-11-17). On this payroll 70–90% of
 * employees scan on arrival and never scan out, so a check-in with no check-out is what an
 * ordinary attended day looks like here. It contributes 1 to `attendedDays` and 0 worked minutes,
 * which is exactly what is known: they were at work, and for how long is not recorded. The labour
 * rule that used to be missing has now been given — for the arrival, and for nothing else.
 *
 * `incomplete` IS STILL ABSENT, and that is now a statement about HISTORY rather than about the
 * rule. Nothing produces it any more (`derive-day.ts` returns `checkedIn` for a single punch), so
 * the only rows carrying it are days derived before the ruling. Adding it here would re-price
 * every one of them, including the frozen months whose payslips are already paid — so a closed
 * month keeps the figures it closed with, and an unfrozen day picks up the new rule the next time
 * it is recomputed.
 *
 * `mission` («مأمورية») IS ONE OF THEM, by the owner's ruling (E-1, 2026-12-14): the person worked
 * for the company that day, away from their post, and counting it as nothing would take a
 * per-attended-day allowance from somebody who was working. It contributes 1 to `attendedDays`
 * and 0 worked minutes, as `checkedIn` does — a decision says the day was worked, not for how long.
 * Changing this after a frozen month holds a mission would re-price paid payslips.
 *
 * `weekend`, `holiday`, `dayOff` and `noSchedule` stay out: a worked holiday counting twice is a
 * rule nobody has granted this system either, and `noSchedule` — nobody has said when this person
 * works — is a gap in the roster rather than a fact about their attendance. Pricing a gap in
 * either direction would be inventing a labour rule out of missing configuration. `weekend` is a
 * weekly rest day nobody scanned on: one somebody worked is derived `present` (or `checkedIn`, …) and
 * counts once, as any day they came.
 *
 * `substituteDay` («بدل») stays out with them: a day off given in place of a worked one, not
 * deducted (D-SO-3), exactly as `dayOff` is — which now also arrives from a `markRest` decision
 * («راحة») and is a rest day all the same.
 *
 * `other` («أخرى», from `markOther`) stays out too: its reason is a sentence, and a sentence says
 * neither that the person worked nor that they are to be deducted.
 *
 * `pending` (stage 2) IS IN NO GROUP HERE, AND THAT IS THE DESIGN, not an omission to be fixed
 * later. It means "this day is still being lived and nobody has concluded it", so it is neither an
 * attendance nor an absence, and being in no list it contributes 0 to every quantity below. Two
 * things make that safe rather than merely tidy: a period cannot be frozen until its last day has
 * passed (`freezePeriod` refuses), and the feed is complete-or-nothing over frozen rows — so by
 * the time any row reaches this file the nightly pass has long since turned `pending` into the
 * real answer. A `pending` row can never be priced, because it can never be frozen.
 */
const ATTENDED_STATUSES = [
  'present',
  'checkedIn',
  // A check-out alone is a presence too, exactly as a check-in alone is (it was priced as
  // `checkedIn` before it had its own name, so no payroll figure moves).
  'checkedOut',
  'late',
  'earlyLeave',
  'lateAndEarly',
  'mission',
] as const;

/** How each source reads ONE row: a day contributes 1, a minute field contributes its value. */
const CONTRIBUTION: Record<PayItemQuantitySource, (row: AttendanceFeedRow) => number> = {
  attendedDays: (row) => ((ATTENDED_STATUSES as readonly string[]).includes(row.status) ? 1 : 0),
  absentDays: (row) => (row.status === 'absent' ? 1 : 0),
  leaveDays: (row) => (row.status === 'onLeave' ? 1 : 0),
  workedMinutes: (row) => row.workedMinutes,
  lateMinutes: (row) => row.lateMinutes,
  earlyLeaveMinutes: (row) => row.earlyLeaveMinutes,
  approvedOvertimeMinutes: (row) => row.approvedOvertimeMinutes,
};

/** A window a row must fall inside to count. Both ends inclusive, `to: null` = no upper bound. */
export interface QuantityWindow {
  from: Date;
  to: Date | null;
}

const covers = (window: QuantityWindow, day: Date): boolean =>
  window.from.getTime() <= day.getTime() &&
  (window.to === null || window.to.getTime() >= day.getTime());

/** Inside at least one of the employee's employment spans — a rehire's gap is not inside any. */
const employed = (spans: readonly DateSpan[], day: Date): boolean =>
  spans.some((span) => covers(span, day));

/**
 * The quantity for one source over the rows that qualify.
 *
 * Every minute field on a feed row is a non-negative integer by contract, and a day contributes
 * either 0 or 1, so the result can never be negative. The assertion is here anyway: this is the
 * only place a number crosses from another module into a figure someone is paid, and a guard that
 * costs one comparison is cheaper than trusting a schema at a distance.
 */
export const quantityFor = (
  rows: readonly AttendanceFeedRow[],
  source: PayItemQuantitySource,
  inForce: QuantityWindow,
  employmentSpans: readonly DateSpan[],
): number => {
  const contribute = CONTRIBUTION[source];
  let total = 0;
  for (const row of rows) {
    const day = toDateOnly(new Date(`${row.workDate}T00:00:00.000Z`));
    if (!covers(inForce, day)) continue;
    if (!employed(employmentSpans, day)) continue;
    const value = contribute(row);
    if (value < 0) {
      throw new RangeError(`attendance quantity ${source} is negative on ${row.workDate}`);
    }
    total += value;
  }
  return total;
};

/** `days` or `minutes` — restated here so a caller need not import the whole table. */
export const unitOf = (source: PayItemQuantitySource): 'days' | 'minutes' =>
  QUANTITY_SOURCE_UNITS[source];

/**
 * One period's frozen rows for one employee, or the fact that the period is not frozen.
 *
 * `null` is not "no rows" — it is "not knowable yet", and the two produce entirely different
 * lines: an unknown quantity leaves its line `pendingQuantity`, while an empty period of frozen
 * rows produces a real, computed zero.
 */
export interface FrozenAttendance {
  rows: readonly AttendanceFeedRow[];
  /** The freeze stamp the rows carry — the version of the truth being priced. */
  frozenAt: string | null;
}
