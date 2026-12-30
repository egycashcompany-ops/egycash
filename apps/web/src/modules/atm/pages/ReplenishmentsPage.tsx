// /atm/replenishments — the legacy /atm_replenishment page (atm_replenishment.ejs), by parity:
//
//   · the multi-row open form: machine codes one per line, schedule times aligned BY LINE, one
//     force date for the batch (:558-580);
//   · ONE DAY AT A TIME (2026-10-27, «هنا يظهر فقط الماكينات اللى المفروض يتغذى … في اليوم دا مش
//     عموماً»): today's rows by default, with the live timer; a switch shows tomorrow or everything
//     scheduled ahead (`lib/board-day.ts`). The legacy drew today and «other days» as two groups at
//     once (:1013 / :1086);
//   · the day is the WORK day, 06:00 Cairo to 06:00 (the end of the night shift), and a row whose
//     work day has passed without a close is on no view at all (the owner, 2026-12-09: «مش عايز
//     "أيام سابقة لم تُغلق" … متظهرش خلاص» — hidden only, still open in the data and in the daily
//     report). Nothing is opened, moved or reopened onto such a day: the force date and the edit's
//     open time refuse it (`lib/open-time-input.ts`);
//   · the timer counts from open and paints ≥1h green / ≥2h yellow / ≥3h crimson (:1915-1921);
//   · bank/area narrowing — the legacy saved these per user server-side; the URL carries them
//     here so a bookmark keeps a desk's view. An area can be chosen with no bank (the legacy
//     header filter row), a bank change drops the areas it orphaned, and the board is read WHOLE —
//     every open row the filters match, past the hundred one page holds, in one request
//     (`lib/board-filters.ts`, `GET …/board`, port doc D8) — and one reset clears them;
//   · grouped by area, the areas in alphabetical order, each under a line that names it and
//     counts its rows (2026-11-02, «Group by المناطق + Sorting بالمناطق» — `lib/area-groups.ts`);
//     every column sorts, in the browser, inside each area — the board is whole
//     (`lib/useBoardView.ts`);
//   · only the bank, the code, the name and the schedule take a text selection, so a drag or
//     Ctrl+A copies exactly those (`lib/board-copy.ts`);
//   · row actions: close, edit (schedule/open time/leader, the shift cascade behind the «الوردية»
//     box), delete. The legacy's bulk actions (:1016-1078) have no bar of their own (2026-10-27):
//     a button on a CHECKED row acts on every checked row (`actionTargets`). The head's «select
//     all» appears on F8 only (`lib/select-all-reveal.ts`);
//   · the table leaves as Excel and PDF — «بيان تغذية ماكينات الصراف الآلي عن يوم …»
//     (`components/StatementExportButtons.tsx`).
import { useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { type AtmReplenishmentDto } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { BOARD_FRAME, BOARD_TABLE_FILL } from '../../../shared/ui/board-scroll';
import { useTableSelection } from '../../../shared/ui/useTableSelection';
import { Button } from '../../../shared/ui/Button';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { PINNED_ACTIONS, RowActions } from '../../../shared/ui/RowActions';
import { EditIcon, LockIcon, TrashIcon } from '../../../shared/ui/icons';
import { toast } from '../../../shared/ui/toast/toast-store';
import { cn } from '../../../shared/lib/cn';
import { hasError } from '../../../shared/lib/errors';
import {
  useAtmReplenishmentFacets,
  useCloseAtmReplenishments,
  useDeleteAtmReplenishments,
  useOpenAtmReplenishmentsList,
  useRereadAtWorkDayTurn,
} from '../api/atm-queries';
import { actionTargets } from '../lib/operation-view';
import { COPY_TABLE_CLASS, useSelectBoardText } from '../lib/board-copy';
import { useSelectAllReveal } from '../lib/select-all-reveal';
import { useBoardView, useShownBoard } from '../lib/useBoardView';
import { areaGroupLine } from '../lib/area-groups';
import {
  columnFilterEntries,
  replenishmentColumns,
  sheetColumnClass,
  statementFilterLine,
} from '../lib/operation-sheet';
import { LiveTimerCell, useNowTick } from '../components/LiveTimer';
import { OpenReplenishmentsForm } from '../components/OpenReplenishmentsForm';
import { ConfirmActionDialog, EditReplenishmentDialog } from '../components/ReplenishmentDialogs';
import { BoardDayToggle } from '../components/BoardDayToggle';
import { BoardResetButton } from '../components/BoardResetButton';
import { OpenBoardCutShort } from '../components/OpenBoardCutShort';
import { StatementExportButtons } from '../components/StatementExportButtons';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { useBoardFilters } from '../lib/useBoardFilters';
import { useColumnFilters } from '../../../shared/ui/useColumnFilters';
import { FRESH_ON_OPEN } from '../lib/fresh-filters';
import { useLeaderFilterNote } from '../lib/leader-nicknames';

/**
 * Remembered across visits: this screen's filters and order. `page` is derived, never kept — and
 * nor is the day view: the board opens on today, as asked.
 */
const REMEMBERED_FILTERS = ['areas', 'banks', 'sort'] as const;

export const ReplenishmentsPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state) => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const filters = useBoardFilters([sp, setSp], useAtmReplenishmentFacets);
  const list = useOpenAtmReplenishmentsList(filters, !filters.settling);

  const now = useNowTick();
  // The board's rows less those whose work day has passed — once, here, so the views, the lists,
  // the empty message, the checked rows and the cut-short notice all read the same rows.
  const shown = useShownBoard(list.data, now);
  const rows = shown.rows;
  // The bank and area lists are the server's: read again when the work day turns, at 06:00.
  useRereadAtWorkDayTurn('replenishments', now);
  const sheetColumns = replenishmentColumns(t, locale, 'open');
  // The row of lists under the table's head, one per column (2026-11-02, «فلتر لكل عمود», as
  // multi-pick drop-downs): they narrow the rows the bank and area filters brought back, before
  // the day view and its counts.
  const columnFilters = useColumnFilters();
  // «القائد» is found by «اسم الشهرة» too (atm-crew-board.md §27).
  const leaderNote = useLeaderFilterNote();
  const board = useBoardView([sp, setSp], rows, sheetColumns, now, columnFilters.values);

  // Selection is over the rows of the view on screen — another day's rows are another table.
  const selection = useTableSelection(board.rows.map((row) => row.id));

  const close = useCloseAtmReplenishments();
  const remove = useDeleteAtmReplenishments();

  const [closing, setClosing] = useState<AtmReplenishmentDto[] | null>(null);
  const [deleting, setDeleting] = useState<AtmReplenishmentDto[] | null>(null);
  const [editing, setEditing] = useState<AtmReplenishmentDto[] | null>(null);
  const dialogUp = closing !== null || deleting !== null || editing !== null;
  const selectAllShown = useSelectAllReveal(!dialogUp);
  const tableRef = useRef<HTMLDivElement>(null);
  useSelectBoardText(tableRef, !dialogUp);

  const boardReady = !list.isLoading && !filters.settling && !hasError(list.error);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const selectedRows = selection.ids
    .map((id) => byId.get(id))
    .filter((row): row is AtmReplenishmentDto => row !== undefined);

  const confirmClose = async (): Promise<void> => {
    if (closing === null) return;
    try {
      await close.mutateAsync(closing.map((row) => row.id));
      toast.success(t('atm.replenishments.closed'));
      selection.clear();
      setClosing(null);
    } catch {
      toast.error(t('atm.common.actionFailed'));
    }
  };

  const confirmDelete = async (): Promise<void> => {
    if (deleting === null) return;
    try {
      await remove.mutateAsync(deleting.map((row) => row.id));
      toast.success(t('atm.common.deleted'));
      selection.clear();
      setDeleting(null);
    } catch {
      toast.error(t('atm.common.actionFailed'));
    }
  };

  // The table is the sheet's columns, in its order, with the live timer after the open time on
  // today's view and the row's buttons at the end.
  const textColumns: Column<AtmReplenishmentDto>[] = sheetColumns.map((column) => ({
    key: column.key,
    header: column.header,
    sortable: true,
    render: (row) => column.text(row, '—'),
    filterable: true,
    ...sheetColumnClass(column),
  }));
  const timerColumn: Column<AtmReplenishmentDto> = {
    key: 'timer',
    header: t('atm.common.takenTime'),
    render: (row) => <LiveTimerCell openedAt={row.openedAt} now={now} />,
  };
  const afterOpened = textColumns.findIndex((column) => column.key === 'opened') + 1;

  // Every view: close, edit, delete.
  // A checked row's buttons act on every checked row (`actionTargets`), and say so.
  const rowTitle = (
    row: { id: string },
    one: 'close' | 'edit' | 'delete',
    all: 'closeSelected' | 'editSelected' | 'deleteSelected',
  ): string =>
    selectedRows.length > 1 && selection.selectedIds.has(row.id)
      ? `atm.common.${all}`
      : `atm.common.${one}`;

  const actionsColumn: Column<AtmReplenishmentDto> = {
    key: 'actions',
    header: '',
    align: 'end',
    // Pinned to the row's end: on a laptop the board is wider than the screen, and the buttons
    // must stay in view without a sideways scroll.
    className: PINNED_ACTIONS.cell,
    headerClassName: PINNED_ACTIONS.head,
    render: (row) => (
      // Always painted: the row's buttons are the board's work, not a secondary action.
      <RowActions always>
        {can('atmReplenishment.complete') && (
          <Button
            size="icon"
            variant="ghost-brand"
            title={t(rowTitle(row, 'close', 'closeSelected'))}
            onClick={() => setClosing(actionTargets(row, selectedRows))}
          >
            <LockIcon className="h-4 w-4" />
          </Button>
        )}
        {can('atmReplenishment.edit') && (
          <Button
            size="icon"
            variant="ghost"
            title={t(rowTitle(row, 'edit', 'editSelected'))}
            onClick={() => setEditing(actionTargets(row, selectedRows))}
          >
            <EditIcon className="h-4 w-4" />
          </Button>
        )}
        {can('atmReplenishment.delete') && (
          <Button
            size="icon"
            variant="ghost-danger"
            title={t(rowTitle(row, 'delete', 'deleteSelected'))}
            onClick={() => setDeleting(actionTargets(row, selectedRows))}
          >
            <TrashIcon className="h-4 w-4" />
          </Button>
        )}
      </RowActions>
    ),
  };

  const columns: Column<AtmReplenishmentDto>[] = [
    ...textColumns.slice(0, afterOpened),
    ...(board.view === 'today' ? [timerColumn] : []),
    ...textColumns.slice(afterOpened),
    actionsColumn,
  ];

  return (
    <PageContainer fullHeight>
      {/* The board frame (`shared/ui/board-scroll.ts`, 2026-10-27 «تثبت الفورم والفلتر وتخلي الجدول
          بس هو اللى يعمل Scroll»): on a computer the title, the form, the filters and the day switch
          keep their place, and only the table's rows scroll, under a head that stays. */}
      <div className={BOARD_FRAME}>
        {/* Entry and narrowing share ONE row, on the title's line (2026-11-02, «عايز تطلع الصف
          بتاع الـ Form يبقي بجانب العنوان عشان نستفيد بالمساحة»): the form runs from the start of
          it, the filters sit at the far end — the LEFT in Arabic, and mirrored in English, because
          `ms-auto` follows the writing direction rather than picking a physical side. When the
          line runs short the row wraps inside itself, down to 24rem; below that it takes a line
          of its own under the title (`PageHeader`'s toolbar). */}
        <PageHeader
          title={t('atm.replenishments.title')}
          toolbar={
            <div className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
              {can('atmReplenishment.create') && <OpenReplenishmentsForm now={now} />}

              <div className="ms-auto flex flex-wrap items-end gap-2">
                <MultiSelect
                  label={t('atm.common.bank')}
                  options={filters.bankOptions}
                  value={filters.banks}
                  onChange={filters.setBanks}
                />
                <MultiSelect
                  label={t('atm.common.area')}
                  options={filters.areaOptions}
                  value={filters.areas}
                  onChange={filters.setAreas}
                  searching={filters.areasLoading}
                />
                {/* One reset for everything that narrows the board: the bank and area filters
                  and the column filters. */}
                <BoardResetButton
                  active={filters.filtered || columnFilters.active}
                  onReset={() => {
                    filters.reset();
                    columnFilters.clear();
                  }}
                />
              </div>
            </div>
          }
        />

        <div className="flex flex-wrap items-center gap-2">
          <BoardDayToggle value={board.view} counts={board.counts} onChange={board.setView} />
          {/* Only once the rows on screen ARE the answer — a statement made while the board loads,
            fails or settles a bank change would print «nothing» as if it were the truth. */}
          {boardReady && (
            <div className="ms-auto flex flex-wrap items-center gap-2">
              <StatementExportButtons
                kind="replenishment"
                name="atm-replenishments"
                sheetName={t('atm.replenishments.title')}
                range={board.range}
                rows={board.rows}
                columns={sheetColumns}
                filterLine={statementFilterLine(t, locale, {
                  banks: filters.banks,
                  areas: filters.areas,
                  columns: columnFilterEntries(sheetColumns, columnFilters.values, rows),
                })}
              />
            </div>
          )}
        </div>

        {/* The board's one read was cut at its cap — the table is not the whole board, and says so. */}
        <OpenBoardCutShort board={shown.board} />

        {/* Unselectable as a whole; the copy columns take a selection back
          (`lib/board-copy.ts`). */}
        <div
          ref={tableRef}
          className={cn(COPY_TABLE_CLASS, BOARD_TABLE_FILL)}
          data-board-view={board.view}
        >
          <DataTable
            steadyColumns
            filtered={filters.filtered}
            columns={columns}
            rows={board.rows}
            rowKey={(row) => row.id}
            loading={list.isLoading || filters.settling}
            error={list.error}
            onRetry={() => void list.refetch()}
            empty={
              columnFilters.active && board.beforeBoxes > 0
                ? t('atm.common.emptyColumnFiltered')
                : rows.length === 0 && filters.filtered
                  ? t('atm.common.emptyFiltered')
                  : t(`atm.replenishments.empty.${board.view}`)
            }
            selection={selection}
            selectAll={selectAllShown}
            sort={board.sorts}
            onSortChange={board.changeSort}
            columnFilters={{
              values: columnFilters.values,
              onChange: columnFilters.set,
              choices: board.choices,
              generation: columnFilters.generation,
              freshOnOpen: FRESH_ON_OPEN,
              label: (header) => t('atm.common.filterColumn', { column: header }),
              note: leaderNote,
            }}
            group={areaGroupLine(t, locale)}
            stickyHead
          />
        </div>
      </div>

      <ConfirmActionDialog
        open={closing !== null}
        title={t('atm.replenishments.closeTitle')}
        body={t('atm.replenishments.closeBody', { count: closing?.length ?? 0 })}
        confirmLabel={t('atm.common.close')}
        busy={close.isPending}
        onConfirm={() => void confirmClose()}
        onClose={() => setClosing(null)}
      />
      <ConfirmActionDialog
        open={deleting !== null}
        title={t('atm.common.deleteTitle')}
        body={t('atm.common.deleteBody', { count: deleting?.length ?? 0 })}
        confirmLabel={t('atm.common.delete')}
        danger
        busy={remove.isPending}
        onConfirm={() => void confirmDelete()}
        onClose={() => setDeleting(null)}
      />
      <EditReplenishmentDialog
        open={editing !== null}
        rows={editing ?? []}
        now={now}
        onClose={() => {
          setEditing(null);
          selection.clear();
        }}
      />
    </PageContainer>
  );
};
