// /atm/maintenance — the legacy /atm_maintenance page (atm_maintenance.ejs) by parity. The same
// board as replenishments, with the maintenance-only facts: service type, notes, reference number,
// and a CLOSE that requires assigning an employee (the modal). Rows can also arrive from an
// accepted mail ticket — the badge names that source. As on replenishments (2026-10-27): one day
// at a time, today's by default, with a switch to tomorrow or everything scheduled ahead — the day
// being the WORK day, 06:00 Cairo to 06:00, and a row whose work day has passed without a close
// shown on no view at all (the owner, 2026-12-09: «مش عايز "أيام سابقة لم تُغلق" … متظهرش خلاص» —
// hidden only, still open in the data); nothing is opened or moved onto such a day (the open
// form's time and the edit's, `lib/open-time-input.ts`), and a mail received on an earlier work day
// opens when it is accepted (the server's rule); the rows are grouped by area, the areas in order
// of the alphabet (2026-11-02, `lib/area-groups.ts`), and every column sorts inside each area;
// only the bank, the code, the name and the service type take a text selection; the head's «select
// all» appears on F8 only, and there is no bulk bar — a button on a checked row acts on every
// checked row (`actionTargets`); the leader edit carries the «الوردية» box; and the table leaves
// as Excel and PDF, «بيان صيانة ماكينات الصراف الآلي عن يوم …».
// The bank/area filters work the same way — an area on its own, a bank change dropping the areas
// it orphaned, every matching row read whole past one page (port doc D8) — and one reset clears
// them.
import { useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { type AtmMaintenanceDto } from '@ecms/contracts';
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
import { StatusBadge } from '../../../shared/ui/Badge';
import { EditIcon, LockIcon, TrashIcon } from '../../../shared/ui/icons';
import { toast } from '../../../shared/ui/toast/toast-store';
import { cn } from '../../../shared/lib/cn';
import { hasError } from '../../../shared/lib/errors';
import {
  useAtmMaintenanceFacets,
  useDeleteAtmMaintenances,
  useOpenAtmMaintenancesList,
  useRereadAtWorkDayTurn,
} from '../api/atm-queries';
import { COPY_TABLE_CLASS, useSelectBoardText } from '../lib/board-copy';
import { useSelectAllReveal } from '../lib/select-all-reveal';
import { useBoardView, useShownBoard } from '../lib/useBoardView';
import { areaGroupLine } from '../lib/area-groups';
import {
  columnFilterEntries,
  maintenanceColumns,
  sheetColumnClass,
  statementFilterLine,
} from '../lib/operation-sheet';
import { actionTargets } from '../lib/operation-view';
import { LiveTimerCell, useNowTick } from '../components/LiveTimer';
import { OpenMaintenancesForm } from '../components/OpenMaintenancesForm';
import { ConfirmActionDialog } from '../components/ReplenishmentDialogs';
import { CloseMaintenanceDialog, EditMaintenanceDialog } from '../components/MaintenanceDialogs';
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

export const MaintenancePage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state) => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const filters = useBoardFilters([sp, setSp], useAtmMaintenanceFacets);
  const list = useOpenAtmMaintenancesList(filters, !filters.settling);

  const now = useNowTick();
  // The board's rows less those whose work day has passed — once, here, so the views, the lists,
  // the empty message, the checked rows and the cut-short notice all read the same rows.
  const shown = useShownBoard(list.data, now);
  const rows = shown.rows;
  // The bank and area lists are the server's: read again when the work day turns, at 06:00.
  useRereadAtWorkDayTurn('maintenances', now);
  const sheetColumns = maintenanceColumns(t, locale, 'open');
  // The row of lists under the table's head, one per column (2026-11-02, «فلتر لكل عمود», as
  // multi-pick drop-downs): they narrow the rows the bank and area filters brought back, before
  // the day view and its counts.
  const columnFilters = useColumnFilters();
  // «القائد» is found by «اسم الشهرة» too (atm-crew-board.md §27).
  const leaderNote = useLeaderFilterNote();
  const board = useBoardView([sp, setSp], rows, sheetColumns, now, columnFilters.values);

  // Selection is over the rows of the view on screen — another day's rows are another table.
  const selection = useTableSelection(board.rows.map((row) => row.id));
  const remove = useDeleteAtmMaintenances();

  const [closing, setClosing] = useState<AtmMaintenanceDto[] | null>(null);
  const [deleting, setDeleting] = useState<AtmMaintenanceDto[] | null>(null);
  const [editing, setEditing] = useState<AtmMaintenanceDto[] | null>(null);
  const dialogUp = closing !== null || deleting !== null || editing !== null;
  const selectAllShown = useSelectAllReveal(!dialogUp);
  const tableRef = useRef<HTMLDivElement>(null);
  useSelectBoardText(tableRef, !dialogUp);

  const boardReady = !list.isLoading && !filters.settling && !hasError(list.error);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const selectedRows = selection.ids
    .map((id) => byId.get(id))
    .filter((row): row is AtmMaintenanceDto => row !== undefined);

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

  // The table is the sheet's columns, in its order — the service with its «mail» badge — with the
  // live timer after the open time on today's view and the row's buttons at the end.
  const textColumns: Column<AtmMaintenanceDto>[] = sheetColumns.map((column) => ({
    key: column.key,
    header: column.header,
    sortable: true,
    render:
      column.key === 'service'
        ? (row: AtmMaintenanceDto) => (
            <span className="inline-flex items-center gap-1.5">
              {column.text(row, '—')}
              {row.source === 'mail' && (
                <StatusBadge tone="info" label={t('atm.maintenance.fromMail')} />
              )}
            </span>
          )
        : (row: AtmMaintenanceDto) => column.text(row, '—'),
    filterable: true,
    ...sheetColumnClass(column),
  }));
  const timerColumn: Column<AtmMaintenanceDto> = {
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

  const actionsColumn: Column<AtmMaintenanceDto> = {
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
        {can('atmMaintenance.complete') && (
          <Button
            size="icon"
            variant="ghost-brand"
            title={t(rowTitle(row, 'close', 'closeSelected'))}
            onClick={() => setClosing(actionTargets(row, selectedRows))}
          >
            <LockIcon className="h-4 w-4" />
          </Button>
        )}
        {can('atmMaintenance.edit') && (
          <Button
            size="icon"
            variant="ghost"
            title={t(rowTitle(row, 'edit', 'editSelected'))}
            onClick={() => setEditing(actionTargets(row, selectedRows))}
          >
            <EditIcon className="h-4 w-4" />
          </Button>
        )}
        {can('atmMaintenance.delete') && (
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

  const columns: Column<AtmMaintenanceDto>[] = [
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
          title={t('atm.maintenance.title')}
          toolbar={
            <div className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
              {can('atmMaintenance.create') && <OpenMaintenancesForm now={now} />}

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
                kind="maintenance"
                name="atm-maintenance"
                sheetName={t('atm.maintenance.title')}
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
                  : t(`atm.maintenance.empty.${board.view}`)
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

      <CloseMaintenanceDialog
        open={closing !== null}
        rows={closing ?? []}
        onClose={() => {
          setClosing(null);
          selection.clear();
        }}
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
      <EditMaintenanceDialog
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
