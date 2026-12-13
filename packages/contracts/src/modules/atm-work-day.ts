// «يوم العمل» of the ATM open boards — from 06:00 Cairo to 06:00 the next morning.
//
// The owner, 2026-12-09, removing «أيام سابقة لم تُغلق» from /atm/replenishments and
// /atm/maintenance: «مش عايز "أيام سابقة لم تُغلق" الماكينات اللى يعدى عليها اليوم ومتتقفلش ..
// متظهرش خلاص». Asked when a board's day ends, he chose 06:00, the end of the night shift
// (16:00 → 06:00), not midnight: a replenishment opened at 20:00 and still being worked at 02:00
// belongs to the day that started at 06:00 yesterday, and stays on the board until that shift ends.
// 06:00 is also when a forced replenishment opens (`resolveReplenishmentOpenTime`).
//
// So an operation's work day is the Cairo date of its open time, one day earlier when it was opened
// before 06:00. An open operation whose work day has passed is no longer shown anywhere (it stays
// open in the data: «إخفاء فقط»), and nothing may be opened, moved or reopened onto a work day that
// has passed («تظهر النهارده»).
import { addDaysYmd, cairoWallClockInstant, cairoYmd } from '../common/cairo-date.js';

/** The Cairo wall-clock hour a work day begins. */
export const ATM_WORK_DAY_START_HOUR = 6;

/** The instant the work day `ymd` begins: 06:00 Cairo on that date. */
export const atmWorkDayStart = (ymd: string): Date =>
  cairoWallClockInstant(ymd, ATM_WORK_DAY_START_HOUR);

/** The work day (`YYYY-MM-DD`) an instant belongs to. */
export const atmWorkDayOf = (instant: Date): string => {
  const day = cairoYmd(instant);
  return instant.getTime() < atmWorkDayStart(day).getTime() ? addDaysYmd(day, -1) : day;
};

/** The instant the work day `now` falls in began — the floor of everything an open board shows. */
export const atmCurrentWorkDayStart = (now: Date): Date => atmWorkDayStart(atmWorkDayOf(now));

/** Has the work day of `openedAt` already ended at `now`? Such an operation is no longer shown. */
export const isPastAtmWorkDay = (openedAt: Date, now: Date): boolean =>
  openedAt.getTime() < atmCurrentWorkDayStart(now).getTime();

/**
 * The refusals of «تظهر النهارده» (the owner, 2026-12-09): nothing may be opened, moved or reopened
 * onto a work day that has passed, since it would be born hidden. ONE wording for the server's
 * refusal (`BusinessRuleError`) and the screens' own checks before they send.
 *   · open   — a replenishment whose open time (a force date opens at 06:00 of its day) or a
 *              maintenance whose open time falls on a work day that has passed;
 *   · move   — an edit that moves an OPEN operation's open time onto such a day;
 *   · reopen — the done pages' «إعادة فتح» of an operation whose open time's work day has passed.
 */
export const ATM_PAST_WORK_DAY_MESSAGES = {
  open: 'لا يمكن فتح عملية في يوم عمل انتهى؛ يبدأ يوم العمل الساعة 6:00 صباحًا. اختر اليوم الحالي أو يومًا قادمًا.',
  move: 'لا يمكن نقل وقت فتح العملية إلى يوم عمل انتهى؛ يبدأ يوم العمل الساعة 6:00 صباحًا.',
  reopen: 'لا يمكن إرجاع عملية من يوم سابق.',
} as const;
