// The order the open boards are read in, and the indexes that read them — ONE definition for both
// operation logs (replenishments and maintenances share one lifecycle and one repository,
// operation-log.repository.ts), so the rows the board asks for and the keys the indexes hold can
// never drift apart.
//
// SINCE 2026-12-09 THE BOARD HAS A FLOOR — the work day (`openBoardPredicate`: open, opened since
// 06:00 Cairo of the current work day; the owner: «الماكينات اللى يعدى عليها اليوم ومتتقفلش ..
// متظهرش خلاص»). The rows below it stay open in the log, hidden, and nobody closes what nobody
// sees: they pile up for good. So the indexes are keyed by the open time, read as a range from the
// floor — the hidden rows are never walked — and the board order is sorted in memory over the rows
// shown (a board is at most `ATM_OPEN_BOARD_MAX_ROWS` + 1 rows; a day's board a few hundred).
//
// They REPLACE the two board-order indexes (`RETIRED_OPEN_BOARD_INDEX_NAMES`, dropped at boot by
// atm-indexes.ts) rather than sit beside them: an index in the board order needs no sort, so for a
// large board the planner preferred it over a day-keyed one — and it holds every open row of every
// day, so each refresh would have fetched the whole hidden backlog to drop it row by row (measured
// in tests/integration/atm-board-work-day.spec.ts). Two out, two in: no index is added.

/**
 * The board order: area descending — the legacy `.sort({ area: -1 })` of every board variant
 * (contad_app.js:263 / :1100) — then `_id` descending, the tiebreak the paged list closes the same
 * sort with (`BaseRepository.list`), so the board read and the paged list agree row for row.
 */
export const OPEN_BOARD_ORDER = { area: -1, _id: -1 } as const;

/** The organization-wide readers' index — the boot index step builds by name (atm-indexes.ts). */
export const OPEN_BOARD_INDEX_NAME = 'ix_open_board_day';

/**
 * The rows the indexes hold: open and not deleted — exactly the board's predicate (`closedAt: null`
 * from the repository, `isDeleted: false` from `baseFilter`), which is what lets the planner use a
 * partial index for it. A fresh object per call — Mongoose keeps the options it is handed.
 */
export const openBoardIndexFilter = (): Record<string, unknown> => ({
  closedAt: null,
  isDeleted: false,
});

/**
 * The index keys for a reader with no branch to lead with (an organization-wide caller on «كل
 * الشركة»): the open time, read from the work day's floor up.
 */
export const openBoardIndexKeys = (): Record<string, 1 | -1> => ({ openedAt: 1 });

/** The branch callers' index — the same rows, led by the branch (boot-built by name). */
export const BRANCH_OPEN_BOARD_INDEX_NAME = 'ix_branch_open_board_day';

/**
 * The index keys for a branch reader — most ATM staff: `branchId` first, then the open time. A
 * reader of one branch is one range of it, from the floor up; a reader of several is one range per
 * branch. Without the branch first, a branch reader's range would hold every branch's rows of the
 * day, and `ix_branch_area_opened` (not partial) would hand it the day's closed rows too.
 */
export const branchOpenBoardIndexKeys = (): Record<string, 1 | -1> => ({
  branchId: 1,
  openedAt: 1,
});

/**
 * The board-order indexes the day-keyed ones replace (2026-12-09): `ix_open_board` { area: -1,
 * _id: -1 } and `ix_branch_open_board` { branchId: 1, area: -1, _id: -1 }, both partial on the open
 * rows. Dropped by name at boot on both logs (atm-indexes.ts); dropping an index removes no row.
 */
export const RETIRED_OPEN_BOARD_INDEX_NAMES: readonly string[] = [
  'ix_open_board',
  'ix_branch_open_board',
];
