// «تظهر النهارده» — what the owner answered on 2026-12-09, removing «أيام سابقة لم تُغلق» from the
// open boards: work done today onto a past day must show today, or be refused. The boards show the
// open rows of the current work day and later (06:00 Cairo to 06:00, `openBoardPredicate` in
// operation-log.repository.ts); an open row below that floor is hidden, so no path may WRITE one
// there — it would be open, and on no screen, with nothing left to close it from.
//
// Three refusals, one wording each (`ATM_PAST_WORK_DAY_MESSAGES`, shared with the screens' own
// checks), the same for replenishments and maintenance:
//   · open   — an open (the batch open, `insertOpenLines` too) whose open time falls on a work day
//              that has passed: a replenishment's force date, a maintenance's datetime;
//   · move   — an edit that MOVES an open row's open time onto such a day;
//   · reopen — the done pages' «إعادة فتح» of a row whose open time's work day has passed (the
//              reopen keeps the open time).
// The mail accept never refuses: a ticket received on an earlier work day opens at the accept
// instead (`mailAcceptOpenTime`). The legacy importer is exempt — it writes history as it was.
import { ATM_PAST_WORK_DAY_MESSAGES, atmWorkDayOf, isPastAtmWorkDay } from '@ecms/contracts';
import { BusinessRuleError } from '../../../shared/errors';

/** An open whose open time is on a work day that has passed is refused. */
export const refusePastWorkDayOpen = (openedAt: Date, now: Date): void => {
  if (isPastAtmWorkDay(openedAt, now)) {
    throw new BusinessRuleError(ATM_PAST_WORK_DAY_MESSAGES.open);
  }
};

/** Milliseconds in a minute — what the edit dialogs' open-time box holds (`datetime-local`). */
const MINUTE_MS = 60_000;

/**
 * An OPEN row's open time may not be MOVED onto a work day that has passed. An unchanged open time
 * (a row hidden since 06:00 keeps its leader edit) and a closed row's (on no board either way) are
 * left alone. Unchanged is to the MINUTE: the dialog's box holds no seconds, so a row opened by the
 * system (at 20:00:17) would come back at 20:00 from a dialog nobody touched the time in — no move:
 * dropping the seconds never crosses a work day's 06:00. Today's screens send the open time only
 * when the reader changed it (`changedOpenTime`, `open-time-input.ts`); this stays the backstop for
 * a client that sends it back. (The leader cascade's own «is the time moved» question is the
 * legacy's, exact, and unchanged.)
 */
export const refusePastWorkDayMove = (
  before: { openedAt: Date; closedAt: Date | null },
  openedAt: Date | undefined,
  now: Date,
): void => {
  if (openedAt === undefined || before.closedAt !== null) return;
  const minuteOf = (instant: Date): number => Math.floor(instant.getTime() / MINUTE_MS);
  if (minuteOf(openedAt) === minuteOf(before.openedAt)) return;
  if (isPastAtmWorkDay(openedAt, now)) {
    throw new BusinessRuleError(ATM_PAST_WORK_DAY_MESSAGES.move);
  }
};

/** A passed work day's row is not reopened: it would be open below the board's floor. */
export const refusePastWorkDayReopen = (openedAt: Date, now: Date): void => {
  if (isPastAtmWorkDay(openedAt, now)) {
    throw new BusinessRuleError(ATM_PAST_WORK_DAY_MESSAGES.reopen);
  }
};

/**
 * The open time of the maintenance an accept opens (decision D6, amended 2026-12-09): the ticket's
 * received time while the ticket's work day is still the current one (06:00 → 06:00 Cairo,
 * `atmWorkDayOf`), so a mail answered the same shift keeps the time the fault was reported; the
 * accept's own instant once that work day has passed — the owner's «تظهر النهارده»: a maintenance
 * opened at its received time on a past work day would be born below the board's floor, open and
 * on no screen. The ticket keeps its `receivedAt` either way; only the maintenance's open time
 * differs. A received time on a later work day than the accept's (a clock skew) opens now too.
 */
export const mailAcceptOpenTime = (receivedAt: Date, now: Date): Date =>
  atmWorkDayOf(receivedAt) === atmWorkDayOf(now) ? receivedAt : now;
