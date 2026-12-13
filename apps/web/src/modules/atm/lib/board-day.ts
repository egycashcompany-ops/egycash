// Which day an open board shows — «هنا يظهر فقط الماكينات اللى المفروض يتغذى أو يتعمله صيانه في
// اليوم دا مش عموماً · وتعمل زرار Toggle يظهر اللى المفروض يتغذى أو يتعمله صيانه اليوم اللى بعده أو
// متجدول في المستقبل عموماً» (2026-10-27).
//
// A board shows ONE day view at a time, today's by default:
//
//   · today     — opened (or scheduled) for the current work day, the live timer running;
//   · tomorrow  — scheduled for the next work day (a replenishment's force date, a maintenance's
//                 datetime);
//   · upcoming  — everything scheduled after the current work day, tomorrow included.
//
// THERE IS NO FOURTH VIEW. Until 2026-12-09 an «أيام سابقة لم تُغلق» view held the rows left open
// on an earlier day. The owner removed it: «مش عايز "أيام سابقة لم تُغلق" الماكينات اللى يعدى عليها
// اليوم ومتتقفلش .. متظهرش خلاص». Such a row is HIDDEN, not closed («إخفاء فقط»): it stays open in
// the data, and the daily report still counts it on its day — it is only on no view of the board.
// `?day=earlier` from an old link or bookmark reads as today.
//
// THE DAY IS THE WORK DAY, from 06:00 Cairo to 06:00 the next morning (`atmWorkDayOf`,
// `@ecms/contracts`) — the end of the night shift (16:00 → 06:00), not midnight: asked when a
// board's day ends, the owner chose 06:00. A replenishment opened at 20:00 and still open at 02:00
// is on today's board until 06:00, and then it is gone. A row opened before 06:00 belongs to the
// work day that began the morning before.
//
// The board is still read whole; the view only chooses which of its rows the table holds, and
// `shownOnBoard` drops the rows of a work day that has passed before any view, count or list sees
// them — the server stops sending them, and one the browser still holds from before 06:00 goes too.
import { addDaysYmd, atmWorkDayOf } from '@ecms/contracts';

export const BOARD_DAY_VIEWS = ['today', 'tomorrow', 'upcoming'] as const;
export type BoardDayView = (typeof BOARD_DAY_VIEWS)[number];

/**
 * The address bar's `?day=`; anything else — absent, misspelt, an old link (`?day=earlier`, the
 * view removed on 2026-12-09) — is today.
 */
export const readBoardDayView = (raw: string | null): BoardDayView =>
  (BOARD_DAY_VIEWS as readonly string[]).includes(raw ?? '') ? (raw as BoardDayView) : 'today';

/**
 * Each row's work day, read once per row: `atmWorkDayOf` reads the Cairo clock through `Intl`, and
 * a board of thousands is counted, viewed and listed on every filter change. Keyed by the row
 * object — the query's answer is immutable, and a refetch brings new objects — with its open time,
 * so a row edited in place is never read by an old answer.
 */
const workDays = new WeakMap<object, { openedAt: string; day: string }>();

const workDayOfRow = (row: { openedAt: string }): string => {
  const known = workDays.get(row);
  if (known !== undefined && known.openedAt === row.openedAt) return known.day;
  const day = atmWorkDayOf(new Date(row.openedAt));
  workDays.set(row, { openedAt: row.openedAt, day });
  return day;
};

/** Does a work day belong to `view`, against the current work day `today`? A past one, never. */
const dayInView = (day: string, view: BoardDayView, today: string): boolean => {
  switch (view) {
    case 'today':
      return day === today;
    case 'tomorrow':
      return day === addDaysYmd(today, 1);
    case 'upcoming':
      return day > today;
  }
};

/** Does a row opened at `openedAt` belong to `view`, in the work day `now` falls in? */
export const isInDayView = (openedAt: string, view: BoardDayView, now: Date): boolean =>
  dayInView(atmWorkDayOf(new Date(openedAt)), view, atmWorkDayOf(now));

/**
 * The rows an open board shows at all: those whose work day has not passed — exactly
 * `!isPastAtmWorkDay(openedAt, now)`, a work day being on or after the current one exactly when its
 * open time is on or after the current work day's 06:00. In the board's own order.
 */
export const shownOnBoard = <T extends { openedAt: string }>(
  rows: readonly T[],
  now: Date,
): T[] => {
  const today = atmWorkDayOf(now);
  return rows.filter((row) => workDayOfRow(row) >= today);
};

/** The rows of one view, in the board's own order. */
export const rowsInDayView = <T extends { openedAt: string }>(
  rows: readonly T[],
  view: BoardDayView,
  now: Date,
): T[] => {
  const today = atmWorkDayOf(now);
  return rows.filter((row) => dayInView(workDayOfRow(row), view, today));
};

/** How many rows each view holds — the count on its button. A past work day's row: nowhere. */
export const dayViewCounts = (
  rows: readonly { openedAt: string }[],
  now: Date,
): Record<BoardDayView, number> => {
  const today = atmWorkDayOf(now);
  const counts: Record<BoardDayView, number> = { today: 0, tomorrow: 0, upcoming: 0 };
  for (const row of rows) {
    const day = workDayOfRow(row);
    for (const view of BOARD_DAY_VIEWS) if (dayInView(day, view, today)) counts[view] += 1;
  }
  return counts;
};

/**
 * The work days a view's statement is «عن» — what its printed title says. Today and tomorrow are
 * one day each. Upcoming spans the work days its rows actually fall in; with no rows it falls back
 * to tomorrow, so an empty statement still names a day.
 */
export const dayViewRange = (
  view: BoardDayView,
  rows: readonly { openedAt: string }[],
  now: Date,
): { from: string; to: string } => {
  const today = atmWorkDayOf(now);
  const tomorrow = addDaysYmd(today, 1);
  if (view === 'today') return { from: today, to: today };
  if (view === 'tomorrow') return { from: tomorrow, to: tomorrow };
  const days = rows.map(workDayOfRow).sort();
  return { from: days[0] ?? tomorrow, to: days[days.length - 1] ?? tomorrow };
};
