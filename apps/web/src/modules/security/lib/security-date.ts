// EVERY DATE THE SECURITY MODULE WRITES, IN ONE SHAPE: `31/01/2027`.
//
// «اي تواريخ مكتوبه هتبقا مكتوبه بال english رجعها تاني» — the owner, 2026-12-28, after reading
// «312027/01/» off the licence registers. Asked which shape he wanted he answered `31/01/2027`,
// and asked where, «فال security فكل الجداول اللي موجوده و اي تاريخ موجود».
//
// WHAT WAS ACTUALLY BROKEN. The shared `formatDate` writes an Arabic-locale date, and `ar-EG`
// puts a RIGHT-TO-LEFT MARK (U+200F) before each separator: `31‏/01‏/2027`. The marks are
// invisible and they are not decoration — they tell the browser's bidi algorithm that the
// separators run right to left. Inside the `dir="ltr"` span every register wraps a date in, the
// line re-orders and renders «312027/01/»: the day, then the year, then a trailing slash. The
// date was never wrong, only unreadable, which is exactly how the owner put it on 2026-12-28:
// «بتكون ملغبطه بس تاريخ نفسو صح». Dropping `dir="ltr"` does not save it either — the same marks
// then render it «2027/01/31».
//
// WHY `en-GB` AND NOT A STRIPPED `ar-EG`. `en-GB` writes `31/01/2027` with no marks at all, so
// there is nothing to strip and nothing to re-order: it reads the same inside `dir="ltr"`,
// outside it, and in a cell a reader copies. It is also day-first, which is how every date in the
// owner's own sheets is written (1 534 cells, not one of them contradicting it). The
// reader-digits guard allows a quoted English tag anywhere for this reason — `en-GB` is Latin in
// both languages — and these two helpers are the security module's only date writers.
//
// THE READER'S «الأرقام» CHOICE DOES NOT REACH THESE. A security date is Latin for every reader,
// which is the owner's instruction above; the rest of the app keeps `shared/lib/format`.

/** What a missing date reads as — the same em-dash `shared/lib/format` uses, so tables stay tidy. */
const PLACEHOLDER = '—';

/** A stored calendar date: `2027-01-31`. */
const YMD = /^(\d{4})-(\d{2})-(\d{2})$/u;

const DATE: Intl.DateTimeFormatOptions = { day: '2-digit', month: '2-digit', year: 'numeric' };
const DATE_TIME: Intl.DateTimeFormatOptions = {
  ...DATE,
  hour: '2-digit',
  minute: '2-digit',
  // 24-hour: «٢:٣٠ م» would put Arabic back inside a line that is otherwise all Latin, and an
  // English «pm» is two more letters in a column that is read by its figures.
  hour12: false,
};

const dateFormat = new Intl.DateTimeFormat('en-GB', DATE);
const dateTimeFormat = new Intl.DateTimeFormat('en-GB', DATE_TIME);

const toDate = (value: string | Date): Date | null => {
  const date = typeof value === 'string' ? new Date(value) : value;
  return Number.isNaN(date.getTime()) ? null : date;
};

/**
 * A date — an expiry, a birth date, a hire date — as `31/01/2027`.
 *
 * A STORED `yyyy-mm-dd` IS REORDERED, NEVER PARSED. `2027-01-31` is a day on a calendar, not a
 * moment: handing it to `new Date` makes it midnight UTC, and a browser set to a timezone behind
 * UTC would then print the day before. Reordering the three parts cannot drift.
 */
export const securityDate = (value: string | Date | null | undefined): string => {
  if (value === null || value === undefined) return PLACEHOLDER;
  if (typeof value === 'string') {
    const parts = YMD.exec(value);
    if (parts !== null) return `${parts[3]}/${parts[2]}/${parts[1]}`;
  }
  const date = toDate(value);
  return date === null ? PLACEHOLDER : dateFormat.format(date);
};

/**
 * A moment — a visit, a movement, an incident — as `31/01/2027, 14:30`, in the reader's own
 * timezone, which is what the shared `formatDateTime` these call sites used has always done.
 */
export const securityDateTime = (value: string | Date | null | undefined): string => {
  if (value === null || value === undefined) return PLACEHOLDER;
  const date = toDate(value);
  return date === null ? PLACEHOLDER : dateTimeFormat.format(date);
};
