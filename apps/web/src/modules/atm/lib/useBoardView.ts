// What an operation table shows of the rows it read — on the open boards one day view — in the
// reader's order, wired to the address bar once for the four tables. The rules are `board-day.ts`
// (which day) and the shared `sort-rows` / `table-sort` (which order: «عايز الجدول يكون فيه Sort
// للأعمده», 2026-10-27).
//
// AN OPEN BOARD'S ROWS ARE ITS WORK DAY'S AND LATER (the owner, 2026-12-09: «الماكينات اللى يعدى
// عليها اليوم ومتتقفلش .. متظهرش خلاص»). `useShownBoard` drops a row whose work day has passed
// ONCE, at the top of the page, so every whole-board use — the views and their counts, the column
// lists, the empty message, the checked rows, the statement's filter line, the cut-short notice —
// reads the same rows. The work day turns at 06:00 Cairo (`atmWorkDayOf`), and so do the memos.
//
// THE ORDER IS THE BROWSER'S, HONESTLY: every one of these tables is read whole, so there is no
// second page for an arrow to be wrong about — the Fleet whole boards' rule. The screen's own order
// (the server's: by area on a board, by close time on a done page — the legacy's) carries no arrow
// and breaks every tie, so rows the reader's columns cannot separate stay where they were (the ATM
// machine list's way: `chosenSorts`).
//
// The two OPEN boards are grouped by area, areas alphabetical («Group by المناطق», 2026-11-02 —
// `area-groups.ts`): the reader's columns order the rows inside each area. The done pages are not
// grouped and keep the plain reader's order.
import { useMemo } from 'react';
import { type useSearchParams } from 'react-router-dom';
import { atmWorkDayOf, type AtmOpenBoardDto } from '@ecms/contracts';
import {
  columnFilterChoicesOf,
  filterRowsByColumns,
  type ColumnFilterValues,
} from '../../../shared/lib/column-filter';
import { sortRows } from '../../../shared/lib/sort-rows';
import {
  chosenSorts,
  clickChosenSort,
  writeSorts,
  type TableSort,
} from '../../../shared/lib/table-sort';
import {
  dayViewCounts,
  dayViewRange,
  readBoardDayView,
  rowsInDayView,
  shownOnBoard,
  type BoardDayView,
} from './board-day';
import { boardAreaOrder, clickBoardSort, groupRowsByArea } from './area-groups';
import {
  knownSorts,
  operationSortValue,
  type AtmOperationRow,
  type SheetColumn,
} from './operation-sheet';

type SearchParams = ReturnType<typeof useSearchParams>;

/** No column filter narrows anything — one shared value, so a page without them keeps its memos. */
const NO_COLUMN_FILTERS: ColumnFilterValues = {};

/** Replaces rather than pushes: a view of a table is not a place to go Back to. */
const patchParam = ([sp, setSp]: SearchParams, key: string, value: string | null): void => {
  const next = new URLSearchParams(sp);
  if (value === null || value === '') next.delete(key);
  else next.set(key, value);
  setSp(next, { replace: true });
};

export interface ReaderOrder<T> {
  /** The rows, in the reader's order — on an open board, grouped by area first. */
  rows: T[];
  /**
   * What the head's arrows show. On a done page: the reader's order, empty until they click a
   * header. On an open board (`useAreaGroupedOrder`): the area first — always, an untouched board
   * included — then the reader's columns.
   */
  sorts: TableSort[];
  changeSort: (key: string) => void;
}

/** `rows` in the order `?sort=` asks for, the rows' own order breaking every tie. */
export const useReaderOrder = <T extends AtmOperationRow>(
  params: SearchParams,
  rows: readonly T[],
  columns: readonly { key: string }[],
): ReaderOrder<T> => {
  const sortParam = params[0].get('sort');
  const keys = columns.map((column) => column.key).join(',');
  const sorts = useMemo(() => knownSorts(chosenSorts(sortParam), columns), [sortParam, keys]);
  const ordered = useMemo(() => {
    const position = new Map(rows.map((row, index) => [row.id, index]));
    return sortRows(
      rows,
      sorts,
      operationSortValue,
      (a, b) => (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0),
    );
  }, [rows, sorts]);
  return {
    rows: ordered,
    sorts,
    changeSort: (key) => patchParam(params, 'sort', writeSorts(clickChosenSort(sortParam, key))),
  };
};

export interface BoardView<T> extends ReaderOrder<T> {
  view: BoardDayView;
  setView: (next: BoardDayView) => void;
  counts: Record<BoardDayView, number>;
  /** The day or days the view's statement is «عن». */
  range: { from: string; to: string };
  /**
   * How many rows the view holds BEFORE the column filters — so an empty table blames them only
   * when they are what emptied it, not a day that has nothing at all.
   */
  beforeBoxes: number;
  /** What each column's filter lists: the values of the view's rows (`columnFilterChoices`). */
  choices: (key: string) => string[];
}

/**
 * An open board's order: grouped by area, the areas alphabetical (`area-groups.ts`). Inside an
 * area, the reader's other columns decide, and the rows' own order breaks every tie. The head
 * shows the area's arrow first, because the area is what orders the board.
 */
export const useAreaGroupedOrder = <T extends AtmOperationRow>(
  params: SearchParams,
  rows: readonly T[],
  columns: readonly { key: string }[],
): ReaderOrder<T> => {
  const sortParam = params[0].get('sort');
  const keys = columns.map((column) => column.key).join(',');
  const chosen = useMemo(() => knownSorts(chosenSorts(sortParam), columns), [sortParam, keys]);
  const { areaDir, within, shown } = useMemo(() => boardAreaOrder(chosen), [chosen]);
  const ordered = useMemo(() => {
    const position = new Map(rows.map((row, index) => [row.id, index]));
    const inside = sortRows(
      rows,
      within,
      operationSortValue,
      (a, b) => (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0),
    );
    return groupRowsByArea(inside, areaDir);
  }, [rows, within, areaDir]);
  return {
    rows: ordered,
    sorts: shown,
    changeSort: (key) => patchParam(params, 'sort', writeSorts(clickBoardSort(chosen, key))),
  };
};

/**
 * What a sheet column's filter knows a row's cell by: the text the cell shows (`filterText` when
 * it shows more than `text`), an empty cell as `''`. A key the table has no column for is null.
 */
export const useSheetCellText = <T>(
  columns: readonly SheetColumn<T>[],
): ((row: T, key: string) => string | null) => {
  // The headers are in the key, not only the keys: the cells' text is the reader's language (a
  // time on the Cairo clock, in its digits), and a language switch must refilter on the new text.
  const identity = columns.map((column) => `${column.key}:${column.header}`).join('|');
  return useMemo(() => {
    const byKey = new Map(columns.map((column) => [column.key, column]));
    return (row: T, key: string) => {
      const column = byKey.get(key);
      if (column === undefined) return null;
      return column.filterText === undefined ? column.text(row, '') : column.filterText(row);
    };
  }, [identity]);
};

/**
 * The rows the table's column filters keep (`shared/lib/column-filter.ts`), matched on the text
 * each column's cell shows, and what each column's list offers — the values of `rows`, the rows
 * the filters above the table already chose.
 */
export const useColumnFiltered = <T>(
  rows: readonly T[],
  columns: readonly SheetColumn<T>[],
  values: ColumnFilterValues,
): { kept: T[]; choices: (key: string) => string[] } => {
  const textOf = useSheetCellText(columns);
  const kept = useMemo(() => filterRowsByColumns(rows, values, textOf), [rows, values, textOf]);
  return { kept, choices: columnFilterChoicesOf(rows, values, textOf) };
};

export interface ShownBoard<T> {
  /** The board's rows whose work day has not passed, in the board's order. */
  rows: T[];
  /**
   * The board read as the cut-short notice counts it: its rows the shown ones, its total less the
   * rows dropped — `undefined` while nothing is read.
   */
  board: AtmOpenBoardDto<T> | undefined;
}

/**
 * The rows of an open board the page may show: none whose work day has passed (`shownOnBoard`,
 * «إخفاء فقط» — hidden, still open in the data). The server stops sending them; a row the browser
 * still holds from before 06:00 goes the moment the work day turns, not at the next read.
 * Recomputed when the read changes or the work day does, not on every tick of `now`.
 */
export const useShownBoard = <T extends AtmOperationRow>(
  read: AtmOpenBoardDto<T> | undefined,
  now: Date,
): ShownBoard<T> => {
  const workDay = atmWorkDayOf(now);
  return useMemo(() => {
    if (read === undefined) return { rows: [], board: undefined };
    const rows = shownOnBoard(read.items, now);
    const dropped = read.items.length - rows.length;
    return {
      rows,
      board: dropped === 0 ? read : { ...read, items: rows, totalItems: read.totalItems - dropped },
    };
  }, [read, workDay]);
};

/**
 * An open board: the rows of its day view (`?day=`, today by default), grouped by area, in the
 * reader's order inside each area. `rows` are the board's shown rows (`useShownBoard`). The column
 * filters narrow the rows FIRST, so the day buttons' counts and the area lines follow them, as they
 * follow the bank and area filters; their lists offer the values of the day view's rows.
 */
export const useBoardView = <T extends AtmOperationRow>(
  params: SearchParams,
  rows: readonly T[],
  columns: readonly SheetColumn<T>[],
  now: Date,
  columnFilters: ColumnFilterValues = NO_COLUMN_FILTERS,
): BoardView<T> => {
  const view = readBoardDayView(params[0].get('day'));
  // The view moves on when the work day does — 06:00 Cairo — not every second the timer ticks.
  const today = atmWorkDayOf(now);
  const textOf = useSheetCellText(columns);
  const kept = useMemo(
    () => filterRowsByColumns(rows, columnFilters, textOf),
    [rows, columnFilters, textOf],
  );
  const inView = useMemo(() => rowsInDayView(kept, view, now), [kept, view, today]);
  // The view's rows before the column filters: what the lists offer, and what an empty table is
  // measured against.
  const viewRows = useMemo(
    () => (kept.length === rows.length ? inView : rowsInDayView(rows, view, now)),
    [rows, kept, inView, view, today],
  );
  const counts = useMemo(() => dayViewCounts(kept, now), [kept, today]);
  const order = useAreaGroupedOrder(params, inView, columns);
  return {
    ...order,
    view,
    setView: (next) => patchParam(params, 'day', next === 'today' ? null : next),
    counts,
    range: dayViewRange(view, order.rows, now),
    beforeBoxes: viewRows.length,
    choices: columnFilterChoicesOf(viewRows, columnFilters, textOf),
  };
};
