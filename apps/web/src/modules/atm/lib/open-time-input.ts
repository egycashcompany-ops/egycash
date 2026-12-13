// The open time a reader types — the replenishment form's force date, the maintenance form's open
// time, the edit dialogs' open time — and the floor «تظهر النهارده» puts on it (the owner,
// 2026-12-09). An open operation whose work day has passed is on no board (`board-day.ts`), so
// nothing may be opened or moved onto such a day: it would be born hidden. The screens refuse it
// before sending — the box's `min` where the control has one, and the field's error in the
// server's own words (`ATM_PAST_WORK_DAY_MESSAGES`, `@ecms/contracts`, through `atm.workDay.*`) —
// and the server refuses it again whatever reaches it.
//
// A work day runs from 06:00 Cairo to 06:00 the next morning (`atmWorkDayOf`): at 02:00 the work
// day that began yesterday at 06:00 is still the current one, and its date is still a force date
// a replenishment may open on.
import { atmCurrentWorkDayStart, atmWorkDayOf, isPastAtmWorkDay } from '@ecms/contracts';

/** Instant → the value a `datetime-local` input edits (LOCAL wall clock, minute precision). */
export const toLocalInputValue = (iso: string): string => {
  const date = new Date(iso);
  const pad = (v: number): string => String(v).padStart(2, '0');
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

/** The earliest force date a replenishment may open on — the current work day's date. */
export const forceDateMin = (now: Date): string => atmWorkDayOf(now);

/**
 * The force date the open form sends: none (now) while the reader has not picked one — the box
 * then shows the current work day, which opens now — or a box they cleared; else the date picked.
 * Sending none, not the shown date, keeps a press made just before 06:00 from reaching the server
 * just after it as a date that has passed.
 */
export const forceDateToSend = (picked: string | null): string | null =>
  picked === null || picked === '' ? null : picked;

/**
 * Would this force date open on a work day that has passed? A force date opens at 06:00 of its
 * day — that work day's first instant — and the current work day's date opens now
 * (`resolveReplenishmentOpenTime`), so it is past exactly when it comes before the current work
 * day. An empty box opens now, never past.
 */
export const isPastForceDate = (forceDate: string, now: Date): boolean =>
  forceDate !== '' && forceDate < forceDateMin(now);

/**
 * The `min` of an open-time box: the current work day's 06:00, on the browser's clock — the clock
 * the box's value is read on (`new Date(value)`).
 */
export const openTimeMin = (now: Date): string =>
  toLocalInputValue(atmCurrentWorkDayStart(now).toISOString());

/** Does a typed open time fall in a work day that has passed? An empty box (now) never does. */
export const isPastOpenTime = (value: string, now: Date): boolean =>
  value !== '' && isPastAtmWorkDay(new Date(value), now);

/**
 * Is the edit dialog's open time a MOVE onto a work day that has passed? Only a moved time is
 * refused: the row's own open time as the box shows it (`own`, to the minute) is no move, so a
 * dialog held open across 06:00 still saves its other edits — the server reads «unchanged» to the
 * minute too (`refusePastWorkDayMove`). `own` is empty on a checked set, whose box starts empty.
 */
export const isPastOpenTimeMove = (value: string, own: string, now: Date): boolean =>
  value !== own && isPastOpenTime(value, now);

/**
 * The open time a single-row edit sends: only a box CHANGED from the row's own time (`own`, as the
 * box showed it), and nothing for a box emptied. The box holds no seconds, so sending it back
 * untouched cut a row opened at 20:00:17 to 20:00 — and the server, comparing to the millisecond
 * (the legacy's «is the time being moved»), read that as a move: a replenishment's new leader with
 * «الوردية» ticked then neither went over the shift nor was written on the row, under a «تم الحفظ»
 * (`update` in replenishment.service.ts). A time in the hour the autumn clock change repeats read
 * back as its first pass, too. Untouched, the open time is not part of the edit at all.
 */
export const changedOpenTime = (value: string, own: string): { openedAt?: string } =>
  value === '' || value === own ? {} : { openedAt: new Date(value).toISOString() };

/**
 * The edit dialog's `min`: the current work day's 06:00 — or the row's own open time when that is
 * earlier (a dialog held open across 06:00), so the browser never refuses the save of a box left
 * as it was. Both are the box's own `YYYY-MM-DDTHH:mm`, which compare as text.
 */
export const editOpenTimeMin = (own: string, now: Date): string => {
  const floor = openTimeMin(now);
  return own !== '' && own < floor ? own : floor;
};
