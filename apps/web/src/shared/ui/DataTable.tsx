// Generic, RTL-safe data table with built-in loading (skeleton), error (retry), and empty
// states, optional column sorting, row selection (bulk), and row-click. Presentation only —
// data fetching/paging is the caller's (a feature api/ hook via TanStack Query).
import { type HTMLAttributes, type ReactNode } from 'react';
import { cn } from '../lib/cn';
import { useReaderNumeral } from '../lib/figure-scope';
import { hasColumnFilters } from '../lib/column-filter';
import { hasError } from '../lib/errors';
import { ColumnFilterSelect } from './ColumnFilterSelect';
import { Skeleton } from './Skeleton';
import { ChevronIcon } from './icons';
import { EmptyState } from './states/EmptyState';
import { ErrorState } from './states/ErrorState';
import { type TableSelection } from './useTableSelection';
import { SteadyColGroup, useSteadyColumns } from './useSteadyColumns';

export interface Column<T> {
  key: string;
  header: string;
  /**
   * Drawn INSTEAD of `header`, for the rare column whose heading is a drawing rather than a word —
   * the attendance timeline's hour scale, whose labels have to sit at the positions the row's
   * marks use. `header` stays required and keeps doing its other two jobs: it names the column in
   * the list's accessible name, and it is what the column-width memory is keyed on.
   */
  headerNode?: ReactNode;
  /**
   * `index` is the row's position in THIS page, 0-based — a serial column turns it into a number
   * a reader can call a row by. It is deliberately page-local: the table is handed one page and
   * knows nothing about the paging around it, so a column that must count from the start of the
   * whole list adds its own offset from the pagination meta.
   */
  render: (row: T, index: number) => ReactNode;
  sortable?: boolean;
  /**
   * What the SERVER calls this column, when that is not what the table calls it.
   *
   * A column's `key` is a React key and a name for the cell; the sort parameter is an API field.
   * Usually they are the same word and this stays unset. They part company where the column shows
   * something DERIVED from what is stored — «النوع» renders a name and is ordered by `typeName`,
   * which is joined in from the vehicle types — and then the screen must be able to say so.
   */
  sortKey?: string;
  align?: 'start' | 'center' | 'end';
  className?: string;
  headerClassName?: string;
  /**
   * The column takes a list in the table's filter row (`columnFilters`). The page filters the rows
   * itself, on the text this column's cell shows (`shared/lib/column-filter.ts`).
   */
  filterable?: boolean;
}

export interface SortState {
  by: string;
  dir: 'asc' | 'desc';
}

export interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  /**
   * The thrown value, if the fetch failed. Pass a TanStack Query `error` straight through:
   * `null` (its "no failure" value) and `undefined` both mean no error — see `hasError`.
   */
  error?: unknown;
  onRetry?: () => void;
  empty?: ReactNode;
  /**
   * What the table is sorted by. ONE column, or SEVERAL in precedence order — «انا عاوز اقدر
   * اعمل الاتنين مع بعض»: a registry is read by more than one question at a time, and a header
   * that can only hold one answer throws the last one away on every click.
   *
   * An array is rendered with a small ordinal beside each arrow, so the reader can see that the
   * table is on «code, then expiry» rather than guessing from two identical arrows. Passing a
   * single object is exactly what it always was: no badge, no change. What a CLICK does — replace
   * or add — is the caller's rule, not this table's (Fleet's lives in `lib/table-sort`).
   */
  sort?: SortState | readonly SortState[];
  onSortChange?: (key: string) => void;
  onRowClick?: (row: T) => void;
  /**
   * The whole selection model in one prop — pass `useTableSelection(rows.map(rowKey))` and the
   * table is selectable (RW17). Its presence is what makes the table selectable.
   */
  selection?: TableSelection;
  /**
   * Show the head's «select all» box. On by default — every selectable table has it. A screen
   * that keeps it out of reach until asked for (the ATM boards: «شيل الـ Select all من فوق
   * الجدول … خليها تظهر فقط عند الضغط على F8») passes false and the head keeps an empty cell, so
   * the columns stay where they were; the row boxes are untouched.
   */
  selectAll?: boolean;
  /** Drop the table's own border/rounding/background when it sits inside a ListView surface. */
  embedded?: boolean;
  /**
   * Highlight the row under the pointer even though it is not clickable. A row full of buttons is
   * still a row you track with your eyes across eight columns; the highlight is for reading, not
   * for promising navigation, which is why it is separate from `onRowClick`.
   */
  hoverable?: boolean;
  /**
   * A tighter grid, for a table whose cells carry avatars, chips and inline controls: those set
   * the row's height on their own, so the padding around them is doing nothing but pushing rows
   * off the screen. Trims both gutters and lands a 40px-avatar row at about 60px — the height the
   * rest of the system's tables sit at.
   */
  dense?: boolean;
  /**
   * Extra classes for ONE row, from the row itself — a state the reader should be able to see
   * without reading the cell that carries it.
   *
   * Opt-in, and colour is never allowed to be the only carrier of that state: a row tinted here
   * must still say what it is in a cell, or the state is invisible to anyone who cannot separate
   * the two tints. Returning `undefined` leaves the row exactly as it was.
   */
  rowClassName?: (row: T) => string | undefined;
  /**
   * How big the table's own text is. Orthogonal to `dense`, which is about PADDING: a table can be
   * tight and legible, or roomy and small, and the two questions have different answers.
   *
   * `compact` is the default and what every table has always been. `comfortable` is one step up
   * the scale for a screen that is read rather than scanned — a register of files somebody works
   * through for an hour, where `text-xs` headers over `text-sm` cells is a squint, not a density
   * saving. It moves only the type; the gutters and the row heights follow the text, not a second
   * decision.
   */
  textScale?: 'compact' | 'comfortable';
  /**
   * KEEP THE HEAD IN VIEW while the rows scroll under it — for a board somebody works down for a
   * while, where losing the column names forty rows in means scrolling back to read one cell.
   *
   * It makes THIS table the thing that scrolls: the wrapper takes the height its parent gives it
   * (`h-full`, so the caller sizes it — `min-h-0 flex-1` in a column) and scrolls in both axes.
   * That is not a style preference but the mechanism: `position: sticky` sticks to the nearest
   * scrolling ancestor, so a head inside a wrapper that does not scroll vertically would simply
   * ride away with the parent that does.
   *
   * The head also turns OPAQUE. It is drawn over the rows, and at `dark:bg-slate-800/60` they show
   * through it — which reads as a broken header rather than as a translucent one.
   */
  /**
   * The per-column floor, in rem — how narrow a column is allowed to get before the table stops
   * squeezing and starts scrolling. 7.5 by default; see `minTableWidth` for what that number is.
   *
   * Lower it for a table whose columns genuinely hold LESS than that — a three-digit code, a
   * chip, two icon buttons — and which has to live inside half a screen. The default would make
   * such a table demand more width than its panel has and hand the reader a sideways scrollbar
   * for columns that would have fitted.
   */
  minColumnWidth?: number;
  /**
   * EVERY CELL ON ONE LINE, and each column as wide as what it holds — «يعني يكون مثلا اسم محمود
   * محمد محمود جمب بعضه مفيش حاجه فوق او تحت حاجه كل حاجه تاخد مساحتها» (2026-12-13).
   *
   * A table squeezed into a narrower wrapper breaks its cells instead: a three-word Arabic name
   * stacks onto two or three lines, the rows grow, and a register somebody reads down the page
   * stops being scannable. With this on, the cells keep their words together, the columns take
   * the width their content needs, and the WRAPPER scrolls sideways for whatever is left over —
   * a scrollbar is a thing a reader can use, a broken name is not.
   *
   * A column that genuinely holds a sentence — an address, a reason, how an incident ended —
   * says so for itself with `className: 'whitespace-normal'`, which is applied after this.
   */
  nowrap?: boolean;
  /**
   * Trim the side gutter by 8px a column. For a board that has to live inside half a screen: it
   * buys back the width that decides between «everything is visible» and a sideways scrollbar,
   * and it costs nothing vertical — the row height and the type size are untouched.
   */
  tightGutter?: boolean;
  stickyHead?: boolean;
  /**
   * KEEP THE COLUMNS' WIDTHS while the rows change — for a table its page filters («عرض الأعمدة
   * فى الجدول بيتغير لما بعمل فلتر !! عايزك تثبته», 2026-11-03). The widths are taken the first
   * time the table is drawn with rows and kept as shares of its width (`useSteadyColumns`), so a
   * filter that drops the longest names no longer narrows the columns, and lifting it no longer
   * widens them. Each set of columns (another view, another language) keeps its own; a value
   * wider than its share takes them again, once, from the table as it then stands.
   */
  steadyColumns?: boolean;
  /**
   * The PAGE's own filters narrow the rows (a bank, an area, a search) — for `steadyColumns`:
   * widths taken from a narrowed table are provisional, and are taken again at the first draw with
   * no filter on. A page that remembers its filters can open on a few rows, and the full table
   * must not inherit their widths. The table's own column lists count without being told.
   */
  filtered?: boolean;
  /**
   * EXTRA ATTRIBUTES FOR ONE ROW, from the row itself — what a table cannot know and its caller
   * can: that this row is a drag source, that it carries a hook a test presses it by.
   *
   * Deliberately narrow in spirit even though `HTMLAttributes` is wide: it is for a BEHAVIOUR the
   * caller owns, not for restyling (`rowClassName` is that, and a `className` returned here is
   * merged with it rather than replacing it). Returning `undefined` leaves the row as it was.
   */
  rowProps?: (row: T) => HTMLAttributes<HTMLTableRowElement> | undefined;
  /**
   * A ROW OF FILTER LISTS UNDER THE HEAD, one per `filterable` column — the ATM tables' «فلتر لكل
   * عمود», as multi-pick drop-downs (2026-11-02). The table draws the lists and reports what is
   * picked (`onChange`); the PAGE filters the rows, before it counts, groups, selects or exports
   * them, so the rows handed in here are already the filtered ones. The row sticks with the head.
   */
  columnFilters?: {
    values: Readonly<Record<string, readonly string[]>>;
    onChange: (key: string, picked: readonly string[]) => void;
    /**
     * One column's values to list — asked for when its list opens (`columnFilterChoicesOf`), from
     * the rows the filters above the table keep, before this row's own picks.
     */
    choices: (key: string) => readonly string[];
    /** The list's accessible name, from the column's header — the table holds no locale. */
    label: (header: string) => string;
    /** `useColumnFilters().generation`: the row remounts on a reset, closing an open list. */
    generation?: number;
    /** The columns whose list starts over each time it opens (`ColumnFilterSelect` `freshOnOpen`). */
    freshOnOpen?: readonly string[];
    /**
     * What a column's value is also known by, or null (`ColumnFilterSelect` `note`). One function for as
     * long as its answers are the same: an open list is made again when it is another.
     */
    note?: (key: string, value: string) => string | null;
  };
  /**
   * A HEADER LINE BEFORE EACH RUN OF ROWS THAT SHARE A GROUP. The ATM open boards use it, grouped
   * by area: «كل منطقة تظهر اعطالها وتغذياتها تحت بعض».
   *
   * The table only DRAWS the groups. `rows` must already come in group order: a line is drawn
   * wherever `of` changes from one row to the next, so a group split in two would show twice.
   * `label` is what the line says; the table adds how many rows the run holds. The line spans
   * the whole row, the selection box included, and takes no part in the selection, the sort or
   * a row's `index`.
   */
  group?: {
    of: (row: T) => string;
    label: (group: string) => ReactNode;
    /** How the run's row count is written — the reader's digits. */
    count: (rows: number) => string;
  };
}

/** Pure: where each run of rows sharing a group starts, and how long it is. */
export const groupRuns = <T,>(
  rows: readonly T[],
  of: (row: T) => string,
): { group: string; start: number; size: number }[] => {
  const runs: { group: string; start: number; size: number }[] = [];
  rows.forEach((row, index) => {
    const group = of(row);
    const last = runs[runs.length - 1];
    if (last !== undefined && last.group === group) last.size += 1;
    else runs.push({ group, start: index, size: 1 });
  });
  return runs;
};

/** A column with nothing picked — one array, so its list is not handed a new one each render. */
const NO_PICKS: readonly string[] = [];

const alignClass: Record<'start' | 'center' | 'end', string> = {
  start: 'text-start',
  center: 'text-center',
  end: 'text-end',
};

export const DataTable = <T,>({
  columns,
  rows,
  rowKey,
  loading = false,
  error,
  onRetry,
  empty,
  sort,
  onSortChange,
  onRowClick,
  selection,
  selectAll = true,
  embedded = false,
  hoverable = false,
  dense = false,
  rowClassName,
  textScale = 'compact',
  minColumnWidth = 7.5,
  nowrap = false,
  tightGutter = false,
  stickyHead = false,
  steadyColumns = false,
  filtered = false,
  rowProps,
  group,
  columnFilters,
}: DataTableProps<T>): JSX.Element => {
  // One shape inside, whichever shape came in: the single-column callers (every module but Fleet)
  // and the multi-column ones read the same way from here down.
  const sorts: readonly SortState[] = sort === undefined ? [] : Array.isArray(sort) ? sort : [sort];
  const numeral = useReaderNumeral();
  const roomy = textScale === 'comfortable';
  // `tight` trims the SIDE gutter only — the row keeps its height, so nothing gets harder to hit
  // or to read; what it gives back is the 8px per column that decides whether a board of eight
  // columns fits inside half a screen or hands the reader a sideways scrollbar.
  const cellPadding = dense ? (tightGutter ? 'px-2 py-2' : 'px-3 py-2') : roomy ? 'px-4 py-3.5' : 'px-4 py-3';
  const cellText = roomy ? 'text-base' : 'text-sm';
  const headerText = roomy ? 'text-sm' : 'text-xs';
  // One prop wins; the loose props remain as the deprecated form.
  const isSelectable = selection !== undefined;
  const selected = selection?.selectedIds ?? new Set<string>();
  const toggleRow = selection?.toggleRow;
  const toggleAll = selection?.toggleAll;
  const colCount = columns.length + (isSelectable ? 1 : 0);

  /**
   * HOW NARROW THE TABLE MAY GET BEFORE ITS WRAPPER SCROLLS — by how many columns it has.
   *
   * It was a flat `min-w-[40rem]`, chosen when no table in the app carried more than about six
   * columns. The Fleet registers now carry thirteen: below the floor the browser stops scrolling
   * and starts SQUEEZING, so every column shrinks to fit and a driver's name, a date and a
   * six-digit reading each wrap onto two or three lines. The grid is still all there and is no
   * longer readable — «ظبط عرض الجداول بعد الأعمدة الجديدة».
   *
   * A floor PER COLUMN instead: ~7.5rem is a date, a three-word Arabic name or a reading plus the
   * cell's own gutters, which is what these columns actually hold. The old 40rem stays as the
   * minimum, so every table of five columns or fewer is exactly as wide as it was today and only
   * the ones that outgrew the wrapper start using it.
   *
   * A table that holds narrower things than that says so with `minColumnWidth` — the floor is a
   * default, not a law, and a board living inside half a screen is exactly the case where the
   * default asks for more room than the panel has.
   *
   * Inline rather than a class because Tailwind cannot build a class name from a count, and the
   * alternative — a handful of fixed buckets — would be the same arithmetic with worse rounding.
   */
  const minTableWidth = Math.max(40, colCount * minColumnWidth);
  const steady = useSteadyColumns({
    enabled: steadyColumns,
    ready: !loading && !hasError(error) && rows.length > 0,
    signature: `${isSelectable ? 'select|' : ''}${columns.map((c) => `${c.key}:${c.header}`).join('|')}`,
    count: colCount,
    filtered: filtered || (columnFilters !== undefined && hasColumnFilters(columnFilters.values)),
    watch: rows,
  });
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(rowKey(r)));
  const someSelected = rows.some((r) => selected.has(rowKey(r)));

  const body = ((): ReactNode => {
    if (hasError(error) && !loading) {
      return (
        <tr>
          <td colSpan={colCount}>
            <ErrorState error={error} {...(onRetry === undefined ? {} : { onRetry })} />
          </td>
        </tr>
      );
    }
    if (loading) {
      return Array.from({ length: 5 }).map((_, i) => (
        <tr key={`sk-${i}`} className="border-t border-slate-100 dark:border-slate-800">
          {isSelectable && (
            <td className="px-4 py-3">
              <Skeleton className="h-4 w-4" />
            </td>
          )}
          {columns.map((c) => (
            <td key={c.key} className={cellPadding}>
              <Skeleton className="h-4 w-full max-w-[12rem]" />
            </td>
          ))}
        </tr>
      ));
    }
    if (rows.length === 0) {
      return (
        <tr>
          <td colSpan={colCount}>{empty ?? <EmptyState />}</td>
        </tr>
      );
    }
    // The run that starts at each row, if one does — the group line goes before that row.
    const runAt = new Map(
      group === undefined ? [] : groupRuns(rows, group.of).map((run) => [run.start, run]),
    );
    return rows.flatMap((row, index) => {
      const id = rowKey(row);
      const isSelected = selected.has(id);
      // `className` is pulled out and folded in with the rest below, so a caller adding a drag
      // hook does not silently drop the table's own row styling.
      const { className: extraClass, ...extra } = rowProps?.(row) ?? {};
      const run = runAt.get(index);
      const groupLine =
        group === undefined || run === undefined ? null : (
          <tr
            key={`group:${index}`}
            data-row-group={run.group}
            className="border-t border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800/60"
          >
            {/* A spanning cell, not a `<th>`: one `<tbody>` holds every group (Ctrl+A on the ATM
                boards selects it whole), and a row-group header there would claim every later
                row too. The cells' own side gutter, so the name lines up with the column under it.
                The name STICKS to the start edge: a board wider than the screen scrolls sideways
                (on a laptop the maintenance board does), and a line whose name scrolled away
                would be a blank bar over rows nobody could place. */}
            <td
              colSpan={colCount}
              className={cn(
                dense ? (tightGutter ? 'px-2' : 'px-3') : 'px-4',
                'py-1.5 text-start text-xs font-semibold text-slate-600 dark:text-slate-300',
              )}
            >
              <span
                className={cn(
                  'sticky inline-flex items-center gap-1.5',
                  dense ? (tightGutter ? 'start-2' : 'start-3') : 'start-4',
                )}
              >
                {group.label(run.group)}
                <span className="rounded bg-slate-200 px-1.5 tabular-nums text-slate-600 dark:bg-slate-700 dark:text-slate-200">
                  {group.count(run.size)}
                </span>
              </span>
            </td>
          </tr>
        );
      const line = (
        <tr
          key={id}
          {...extra}
          // A cell that paints its own background — a pinned one (`PINNED_ACTIONS`) — reads the
          // row's checked tint from here.
          data-selected={isSelected ? 'true' : undefined}
          onClick={onRowClick === undefined ? undefined : () => onRowClick(row)}
          className={cn(
            // `group` so a cell can reveal its secondary controls when the pointer is on the row —
            // see `RowActions`. Costs nothing on a row that does not use it.
            'group border-t border-slate-100 transition-colors dark:border-slate-800',
            // Enough to feel which row you are on across a wide table, and no more: one step of
            // the neutral ramp, not a tint that competes with the badges sitting in the row.
            (onRowClick !== undefined || hoverable) &&
              'hover:bg-slate-100/70 dark:hover:bg-slate-800/70',
            onRowClick !== undefined && 'cursor-pointer',
            isSelected && 'bg-brand-50/60 dark:bg-brand-950/40',
            // Last, so a row that names its own tone wins over the neutral default.
            rowClassName?.(row),
            extraClass,
          )}
        >
          {isSelectable && (
            <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                checked={isSelected}
                onChange={() => toggleRow?.(id)}
                aria-label="select row"
              />
            </td>
          )}
          {columns.map((c) => (
            <td
              key={c.key}
              className={cn(
                cellPadding,
                cellText,
                'text-slate-700 dark:text-slate-200',
                alignClass[c.align ?? 'start'],
                // Numeric (end-aligned) columns line up cleanly with lining figures.
                c.align === 'end' && 'tabular-nums',
                nowrap && 'whitespace-nowrap',
                // Last, so a column that must wrap says so and wins.
                c.className,
              )}
            >
              {c.render(row, index)}
            </td>
          ))}
        </tr>
      );
      return groupLine === null ? [line] : [groupLine, line];
    });
  })();

  return (
    // `relative` IS THE CONTAINING BLOCK, and it is what keeps a wide table inside its own scroll.
    // A cell's absolutely positioned child with no positioned ancestor — the `sr-only` label of a
    // file input, on the vehicles screen — takes the page as its containing block, escapes the
    // `overflow-x-auto` clip, and stretches the DOCUMENT to the table's width: on a phone the
    // whole screen zoomed out to fit it («الشاشة بتبوس كده في التليفون»). Positioned here, every
    // such child is clipped by the scroll like the rest of the table.
    <div
      className={cn(
        'relative',
        stickyHead ? 'h-full overflow-auto' : 'overflow-x-auto',
        !embedded &&
          'rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900',
      )}
      data-surface={embedded ? undefined : 'table'}
    >
      <table
        ref={steady.ref}
        className="w-full border-collapse"
        style={{ minWidth: `${minTableWidth}rem` }}
      >
        <SteadyColGroup shares={steady.shares} />
        {/* `undefined`, not `cn(false && …)`: that renders `class=""` on every table in the app
            and turns a plain `<thead>` into one nothing else can match on. */}
        <thead className={stickyHead ? 'sticky top-0 z-10' : undefined}>
          <tr
            className={cn(
              'bg-slate-50 uppercase tracking-wide text-slate-500 dark:text-slate-400',
              // See-through only where nothing scrolls under it.
              stickyHead ? 'dark:bg-slate-800' : 'dark:bg-slate-800/60',
              headerText,
            )}
          >
            {isSelectable && (
              <th className="w-10 px-4 py-3">
                {selectAll && (
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                    checked={allSelected}
                    ref={(el) => {
                      if (el !== null) el.indeterminate = someSelected && !allSelected;
                    }}
                    onChange={(e) => toggleAll?.(e.target.checked)}
                    aria-label="select all"
                    data-table-select-all="true"
                  />
                )}
              </th>
            )}
            {columns.map((c) => {
              const sortKey = c.sortKey ?? c.key;
              const at = sorts.findIndex((entry) => entry.by === sortKey);
              const active = at !== -1;
              const dir = active ? sorts[at]?.dir : undefined;
              return (
                <th
                  key={c.key}
                  className={cn(
                    // Same gutter as the cells below it, or the header stops lining up with them.
                    cellPadding,
                    'font-semibold',
                    // Emphasize the column the table is currently sorted by.
                    active && 'text-slate-700 dark:text-slate-200',
                    alignClass[c.align ?? 'start'],
                    nowrap && 'whitespace-nowrap',
                    c.headerClassName,
                  )}
                >
                  {c.sortable === true && onSortChange !== undefined ? (
                    <button
                      type="button"
                      onClick={() => onSortChange(sortKey)}
                      className={cn(
                        'inline-flex items-center gap-1 rounded hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600/30 dark:hover:text-slate-200',
                        active && 'text-slate-700 dark:text-slate-200',
                      )}
                    >
                      {c.headerNode ?? c.header}
                      <ChevronIcon
                        className={cn(
                          'h-3.5 w-3.5 transition-transform',
                          active ? 'opacity-100' : 'opacity-30',
                          active && dir === 'asc' && 'rotate-180',
                        )}
                      />
                      {/* WHICH column decides first, when more than one does — an ordinal marker
                          on a control, read beside an arrow rather than in a sentence, in the
                          reader's digits («الأرقام»), and Latin inside Fleet's `LatinFigures`. */}
                      {active && sorts.length > 1 && (
                        <span
                          data-sort-order={at + 1}
                          className="rounded-sm bg-slate-200 px-1 text-[0.625rem] font-bold leading-4 text-slate-600 dark:bg-slate-700 dark:text-slate-200"
                        >
                          {numeral(at + 1)}
                        </span>
                      )}
                    </button>
                  ) : (
                    (c.headerNode ?? c.header)
                  )}
                </th>
              );
            })}
          </tr>
          {columnFilters !== undefined && columns.some((c) => c.filterable === true) && (
            <tr
              key={`filters-${String(columnFilters.generation ?? 0)}`}
              data-column-filters="true"
              className={cn(
                'bg-slate-50',
                stickyHead ? 'dark:bg-slate-800' : 'dark:bg-slate-800/60',
              )}
            >
              {isSelectable && <th className="px-4 pb-2" />}
              {columns.map((c) => (
                <th
                  key={c.key}
                  className={cn(
                    dense ? (tightGutter ? 'px-2' : 'px-3') : 'px-4',
                    'pb-2 font-normal',
                    c.headerClassName,
                  )}
                >
                  {c.filterable === true && (
                    <ColumnFilterSelect
                      value={columnFilters.values[c.key] ?? NO_PICKS}
                      choices={() => columnFilters.choices(c.key)}
                      onChange={(picked) => columnFilters.onChange(c.key, picked)}
                      label={columnFilters.label(c.header)}
                      columnKey={c.key}
                      freshOnOpen={columnFilters.freshOnOpen?.includes(c.key) === true}
                      {...(columnFilters.note === undefined
                        ? {}
                        : {
                            note: (value: string) => columnFilters.note?.(c.key, value) ?? null,
                            noteKey: columnFilters.note,
                          })}
                    />
                  )}
                </th>
              ))}
            </tr>
          )}
        </thead>
        <tbody>{body}</tbody>
      </table>
    </div>
  );
};
