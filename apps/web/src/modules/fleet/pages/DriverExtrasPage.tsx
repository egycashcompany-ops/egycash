// «إضافي السائقين»: the days a driver worked an extra shift, and its «التمام» (ATM, عمليات,
// احتياطي …). The owner's request, in order: pick the driver and the day and the duty; a table of
// what was recorded, filtered by the driver (his code or his name), the day and the duty; edit and
// delete; and, for a chosen period, the drivers' names each with HOW MANY extra shifts they had.
//
// The attendance screen's look and wiring — no page title, a bar with the count, the Excel pills
// and the add button, the dark filter bar with an icon on every filter, the vehicles table, and
// every filter in the address bar (remembered across visits).
//
// THE PERIOD SUMMARY IS THE SERVER'S. The list is paged and a period can hold thousands of rows,
// so the count per driver is asked of `/summary` — one row per driver, unpaged — rather than
// counted out of pages walked in the browser. It covers the period the date boxes name, or the
// current month while neither is set; a period the server would refuse turns the pill off and
// says why instead of failing after the press.
import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import {
  FLEET_DRIVER_EXTRA_MAX_PERIOD_DAYS,
  MAX_PAGE_SIZE,
  type FleetDriverExtraDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Can, useCan } from '../../../platform/rbac/Can';
import { PageContainer } from '../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { Button } from '../../../shared/ui/Button';
import { Dialog } from '../../../shared/ui/Dialog';
import { Input } from '../../../shared/ui/form';
import { Spinner } from '../../../shared/ui/Spinner';
import { toast } from '../../../shared/ui/toast/toast-store';
import { errorMessage } from '../../../shared/lib/errors';
import { saveBlob } from '../../../shared/lib/api-client';
import { localized } from '../../../shared/lib/format';
import { cn } from '../../../shared/lib/cn';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import * as fleetApi from '../api/fleet-api';
import { useDeleteDriverExtra, useDriverExtras, useFleetCatalog } from '../api/fleet-queries';
import { BOARD_FRAME, BOARD_TABLE_FILL } from '../components/board-scroll';
import { FleetPager } from '../components/FleetPager';
import { ACTION_GROUP, actionTone } from '../components/row-actions-look';
import { SquarePenIcon, Trash2Icon } from '../components/row-action-icons';
import { DARK_FILTER_BAR } from '../components/dark-filter-bar';
import { FILTER_ICON, FilterWithIcon } from '../components/FilterWithIcon';
import { BoardIcon, NUM, PATH, ymd } from '../components/FuelCardBoard';
import { DriverCell } from '../components/DriverPerson';
import { useFleetPeopleMap } from '../components/EmployeeName';
import { RegistryDriverPicker } from '../components/RegistryDriverPicker';
import { CatalogMultiSelect } from '../components/CatalogMultiSelect';
import { DriverExtraDialog } from '../components/DriverExtraDialog';
import { DARK_TABLE } from './VehiclesListPage';
import { latinNumber } from '../lib/fleet-figures';
import { fetchFilteredRows, filtersOnly, saveSheet } from '../lib/fleet-sheet';
import { fetchFleetPeople } from '../lib/fleet-people';
import { buildXlsx, xlsxFilename } from '../lib/fleet-xlsx';
import {
  driverExtraListRow,
  driverExtraSummarySheet,
  driverWho,
  dutyNameOf,
  summaryPeriod,
  ymdParam,
} from '../lib/driver-extras';
import { clickSort, readSorts, sortQuery, writeSorts } from '../lib/table-sort';

/** Remembered across visits: this screen's filters and view preferences. `page` is derived, never kept. */
const REMEMBERED_FILTERS = ['drv', 'duties', 'from', 'to', 'size', 'sort'] as const;

const DEFAULT_PAGE_SIZE = 25;

/**
 * The order this screen opens in, before the reader has asked for one — the latest day first.
 *
 * Named, because it is used twice and the two must agree: the table is DRAWN in it, and a
 * first click REPLACES it rather than joining it — see `clickSort`.
 */
const DEFAULT_SORT = 'date:desc';

/** Every filter is `density="tight"`, as on the vehicles board. */
const TIGHT = 'tight' as const;

/** An empty cell, as the boards draw one. */
const DASH = <span className="text-slate-400">—</span>;

/** «2026/12/08»: a day as the boards write one — year first, slashes, Latin digits. */
const Day = ({ iso }: { iso: string }): JSX.Element => (
  <span dir="ltr" className={cn('whitespace-nowrap', NUM)}>
    {ymd(iso)}
  </span>
);

/** A free text on the row, wrapped and centred in its cell. */
const PROSE = 'mx-auto block max-w-xs whitespace-normal break-words';

/** The board's toolbar buttons, from the vehicles screen. */
const PILL_BUTTON =
  'inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-semibold text-slate-800 transition active:scale-95 disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 sm:gap-1.5 sm:px-2.5 sm:py-1.5 sm:text-xs dark:text-slate-200';
const ADD_BUTTON =
  'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-gradient-to-r from-brand-700 to-brand-500 px-2 py-1.5 text-[11px] font-black text-white shadow-md shadow-brand-700/30 transition hover:from-brand-600 hover:to-brand-400 sm:gap-1.5 sm:px-3.5 sm:py-2 sm:text-xs active:scale-95';
const BANNER =
  'rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200';

/** A csv URL parameter as the list it stands for; an absent one is an empty list, never `['']`. */
const csv = (raw: string | null): string[] => (raw ?? '').split(',').filter((v) => v !== '');

export const DriverExtrasPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const queryClient = useQueryClient();
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  // WHO, as ids picked off Fleet's roster — searched by the driver's name or his code — under the
  // `drv` parameter the drivers, odometer and maintenance screens carry.
  const drivers = csv(sp.get('drv'));
  const dutyIds = csv(sp.get('duties'));
  const from = ymdParam(sp.get('from'));
  const to = ymdParam(sp.get('to'));
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;
  const sortParam = sp.get('sort');
  const sorts = useMemo(() => readSorts(sortParam, DEFAULT_SORT), [sortParam]);
  const paramsKey = sp.toString();

  const patch = (updates: Record<string, string | null>, resetPage = true): void => {
    const next = new URLSearchParams(sp);
    for (const [key, val] of Object.entries(updates)) {
      if (val === null || val === '') next.delete(key);
      else next.set(key, val);
    }
    if (resetPage && !('page' in updates)) next.delete('page');
    setSp(next);
  };
  // Ascending, then descending, then out of the order altogether — and a column the table
  // is NOT sorted by joins the end of it rather than replacing what is there.
  const changeSort = (by: string): void => {
    patch({ sort: writeSorts(clickSort(sortParam, DEFAULT_SORT, by)) }, false);
  };
  const hasActiveFilters = drivers.length > 0 || dutyIds.length > 0 || from !== '' || to !== '';

  // Two filters the server cannot answer truthfully, held back rather than sent: more drivers
  // than one `$in` carries (a truncated list is a filter that lies), and a period that ends
  // before it starts (a 400). The table says which, instead of showing the rows of a question
  // nobody asked.
  const tooManyDrivers = drivers.length > MAX_PAGE_SIZE;
  const backwards = from !== '' && to !== '' && to < from;
  const blocked = tooManyDrivers || backwards;

  /** WHAT THE READER IS LOOKING AT — the filters, and only the filters. */
  const filters = useMemo(
    () => ({
      driverEmployeeIds: drivers.length > 0 ? drivers : undefined,
      dutyIds: dutyIds.length > 0 ? dutyIds : undefined,
      from: from || undefined,
      to: to || undefined,
    }),
    [paramsKey],
  );
  const params = useMemo(
    () => ({ ...filters, page, pageSize, ...sortQuery(sorts) }),
    [filters, page, pageSize, sorts],
  );
  const { data, isLoading, isError, error, refetch } = useDriverExtras(params, !blocked);
  // Held back means SHOW NOTHING: the hook keeps the previous page as placeholder data, which
  // would read as the answer to the filter that is not being asked.
  const rows = blocked ? [] : (data?.items ?? []);

  // «التمام» by id, archived duties included: a record keeps the duty it was entered with.
  const duties = useFleetCatalog('extraShiftDuty');
  const dutyName = useMemo(
    () =>
      new Map((duties.data?.items ?? []).map((item) => [item.id, localized(item.name, locale)])),
    [duties.data, locale],
  );

  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<FleetDriverExtraDto | null>(null);
  const [deleting, setDeleting] = useState<FleetDriverExtraDto | null>(null);
  const remove = useDeleteDriverExtra();
  // The roster the rows' cells read, so the delete dialog names the driver as his row does.
  const roster = useFleetPeopleMap();
  /**
   * What the delete dialog says it will delete — the driver (his name and code, or the id's tail
   * where the row shows one), «التمام» and the day — so a clerk who pressed the wrong row's bin
   * reads that it is the wrong one before it is gone.
   */
  const deletingWhat =
    deleting === null
      ? ''
      : t('fleet.driverExtras.deleteWhat', {
          driver: driverWho(deleting.employeeId, roster),
          duty: dutyNameOf(deleting.dutyId, dutyName),
          date: ymd(deleting.date),
        });
  const confirmDelete = async (): Promise<void> => {
    if (deleting === null) return;
    try {
      await remove.mutateAsync(deleting.id);
      toast.success(t('fleet.driverExtras.deleted'));
      setDeleting(null);
    } catch {
      // Said by the global toast; the dialog stays open on the record that was not deleted.
    }
  };

  // ── The two workbooks ────────────────────────────────────────────────────────────────────────

  /**
   * The list, as the filter answers it — every page, not the one in front of the reader. Codes
   * and names from the roster the table's own cells read, so the file and the screen agree.
   */
  const exportList = async (): Promise<void> => {
    const all = await fetchFilteredRows((pageNo, size) =>
      fleetApi.listDriverExtras({ ...filtersOnly(params), page: pageNo, pageSize: size }),
    );
    const people = await fetchFleetPeople(queryClient);
    saveSheet({
      name: t('fleet.nav.driverExtras'),
      serialHeader: t('fleet.violations.report.serial'),
      header: [
        t('fleet.driverExtras.fields.date'),
        t('fleet.driverExtras.fields.code'),
        t('fleet.driverExtras.fields.driver'),
        t('fleet.driverExtras.fields.duty'),
        t('fleet.driverExtras.fields.notes'),
      ],
      rows: all.map((row) => driverExtraListRow(row, people, dutyName)),
    });
  };

  const period = summaryPeriod({ from, to }, new Date());
  /** Why «ملخص الفترة» is off, in words — or `undefined` while it can be pressed. */
  const summaryWhy = tooManyDrivers
    ? t('fleet.driverExtras.tooManyDrivers', {
        count: latinNumber(drivers.length),
        max: latinNumber(MAX_PAGE_SIZE),
      })
    : period.state === 'incomplete'
      ? t('fleet.driverExtras.summary.incomplete')
      : period.state === 'backwards'
        ? t('fleet.driverExtras.summary.backwards')
        : period.state === 'tooLong'
          ? t('fleet.driverExtras.summary.tooLong', {
              max: latinNumber(FLEET_DRIVER_EXTRA_MAX_PERIOD_DAYS),
            })
          : undefined;
  // The pill's hover text: WHY it is off whenever it is off — the period it would cover is no
  // answer while too many drivers are picked, however good that period is — and otherwise the
  // period it covers.
  const summaryHint =
    summaryWhy ??
    (period.state === 'ok'
      ? t(
          period.defaulted
            ? 'fleet.driverExtras.summary.monthHint'
            : 'fleet.driverExtras.summary.hint',
          { from: ymd(period.from), to: ymd(period.to) },
        )
      : undefined);

  /**
   * «ملخص الفترة» — each driver over the period and how many extra shifts he had, one column per
   * «التمام» the period holds and a totals line (`driverExtraSummarySheet`). The file is named
   * by the period the SERVER echoes, which is the period it actually counted.
   */
  const exportSummary = async (): Promise<void> => {
    if (period.state !== 'ok' || tooManyDrivers) return;
    const summary = await fleetApi.driverExtraSummary({
      driverEmployeeIds: filters.driverEmployeeIds,
      dutyIds: filters.dutyIds,
      from: period.from,
      to: period.to,
    });
    const people = await fetchFleetPeople(queryClient);
    const sheet = driverExtraSummarySheet({
      summary,
      duties: (duties.data?.items ?? []).map((item) => ({
        id: item.id,
        name: localized(item.name, locale),
      })),
      people,
      labels: {
        code: t('fleet.driverExtras.fields.code'),
        driver: t('fleet.driverExtras.fields.driver'),
        count: t('fleet.driverExtras.summary.count'),
        totals: t('fleet.driverExtras.summary.totals'),
      },
    });
    const name = t('fleet.driverExtras.summary.sheet');
    saveBlob(
      buildXlsx({ name, serialHeader: t('fleet.violations.report.serial'), ...sheet }),
      xlsxFilename(name, `${summary.from}_${summary.to}`),
    );
  };

  /** One file at a time, a spinner on the pill pressed, and a failure NAMED rather than swallowed. */
  const [exporting, setExporting] = useState<'list' | 'summary' | null>(null);
  const runExport = async (which: 'list' | 'summary'): Promise<void> => {
    if (exporting !== null) return;
    setExporting(which);
    try {
      await (which === 'list' ? exportList() : exportSummary());
    } catch (failure) {
      toast.error(errorMessage(failure, locale));
    } finally {
      setExporting(null);
    }
  };

  // ── The table ────────────────────────────────────────────────────────────────────────────────

  const mayEdit = can('fleetDriverExtra.edit');
  const mayDelete = can('fleetDriverExtra.delete');
  // The drivers' roster — the pickers, and the names in the rows — is `/fleet/people`, under
  // `fleetDriver.view`. This screen's own keys do not open it.
  const mayPickDriver = can('fleetDriver.view');
  const columns: Column<FleetDriverExtraDto>[] = [
    {
      key: 'driver',
      align: 'center',
      header: t('fleet.driverExtras.fields.driver'),
      render: (r) => <DriverCell employeeId={r.employeeId} />,
    },
    {
      key: 'date',
      align: 'center',
      header: t('fleet.driverExtras.fields.date'),
      sortable: true,
      render: (r) => <Day iso={r.date} />,
    },
    // The catalog's name, an archived duty's too; an id the catalog cannot name keeps its tail.
    {
      key: 'duty',
      align: 'center',
      header: t('fleet.driverExtras.fields.duty'),
      render: (r) => {
        const name = dutyName.get(r.dutyId);
        return name === undefined ? (
          <span className="font-figures text-xs text-slate-400" dir="ltr">
            {r.dutyId.slice(-8)}
          </span>
        ) : (
          <span className={PROSE}>{name}</span>
        );
      },
    },
    {
      key: 'notes',
      align: 'center',
      header: t('fleet.driverExtras.fields.notes'),
      render: (r) => (r.notes === null ? DASH : <span className={PROSE}>{r.notes}</span>),
    },
    ...(mayEdit || mayDelete
      ? [
          {
            key: 'actions',
            header: t('fleet.vehicles.columns.actions'),
            align: 'center',
            render: (r: FleetDriverExtraDto) => (
              <span className={ACTION_GROUP} data-row-actions="driver-extra">
                {mayEdit && (
                  <button
                    type="button"
                    className={actionTone('edit')}
                    aria-label={t('fleet.driverExtras.edit')}
                    title={t('fleet.driverExtras.edit')}
                    onClick={() => setEditing(r)}
                  >
                    <SquarePenIcon className="h-4 w-4" />
                  </button>
                )}
                {mayDelete && (
                  <button
                    type="button"
                    className={actionTone('delete')}
                    aria-label={t('fleet.driverExtras.delete')}
                    title={t('fleet.driverExtras.delete')}
                    onClick={() => setDeleting(r)}
                  >
                    <Trash2Icon className="h-4 w-4" />
                  </button>
                )}
              </span>
            ),
          } satisfies Column<FleetDriverExtraDto>,
        ]
      : []),
  ];

  /**
   * One date BOUND, its caption written inside the box while it is empty — the maintenance
   * board's `dateBound`. `w-36` is the floor: Chromium refuses to paint `type="date"` narrower.
   */
  const dateBound = (labelKey: string, value: string, param: 'from' | 'to'): JSX.Element => (
    <FilterWithIcon
      icon={FILTER_ICON.calendar}
      tone="text-cyan-600 dark:text-cyan-400"
      className="w-36"
      datePicker={{ label: t(labelKey) }}
    >
      <Input
        type="date"
        dir="ltr"
        density={TIGHT}
        aria-label={t(labelKey)}
        title={t(labelKey)}
        value={value}
        onChange={(e) => patch({ [param]: e.target.value || null })}
        className={cn(
          'dark:[color-scheme:dark]',
          value === '' && 'peer [&:not(:focus)::-webkit-datetime-edit]:opacity-0',
        )}
      />
      {value === '' && (
        <span
          aria-hidden="true"
          data-date-caption={param}
          className="pointer-events-none absolute inset-y-0 left-1.5 right-11 flex items-center justify-center truncate text-sm text-slate-500 peer-focus:hidden lg:max-xl:text-xs dark:text-slate-400"
        >
          {t(labelKey)}
        </span>
      )}
    </FilterWithIcon>
  );

  const summaryOff = summaryWhy !== undefined;

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME}>
        <div className="flex items-center justify-between gap-2" data-driver-extras-toolbar="true">
          {/* How many records the filter matched, over the WHOLE set — never the page in hand —
              and nothing while the answer is in flight or held back. */}
          <span
            role="status"
            data-filtered-count
            title={t('fleet.filters.matchedRows')}
            className="text-sm font-bold text-slate-600 dark:text-slate-300"
          >
            {data === undefined || blocked
              ? ''
              : t('common.list.count', { count: latinNumber(data.meta.totalItems) })}
          </span>
          <span className="flex shrink-0 items-center gap-1 sm:gap-2">
            {/* NOT OFFERED WHEN THE LIST FAILED: the file behind a green button on a screen that
                has just said it has no data would be empty or short. */}
            {!isError && (
              <div className="inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-slate-300 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800/80">
                <button
                  type="button"
                  data-export="driver-extras"
                  title={t('fleet.export.excel')}
                  disabled={exporting !== null || blocked}
                  onClick={() => void runExport('list')}
                  className={cn(
                    PILL_BUTTON,
                    'hover:bg-emerald-50 hover:text-emerald-700 dark:hover:bg-emerald-950/60 dark:hover:text-emerald-300',
                  )}
                >
                  {exporting === 'list' ? (
                    <Spinner className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <BoardIcon
                      d={PATH.excel}
                      className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400"
                    />
                  )}
                  <span className="sm:hidden">Excel</span>
                  <span className="hidden sm:inline">{t('fleet.fuelCards.board.excel')}</span>
                </button>
                {/* Off with its reason rather than failing after the press: `aria-disabled`, so
                    the keyboard and the screen reader still reach the words. */}
                <button
                  type="button"
                  data-export="driver-extras-summary"
                  title={summaryHint}
                  aria-label={
                    summaryOff
                      ? `${t('fleet.driverExtras.summary.button')} — ${summaryWhy}`
                      : undefined
                  }
                  aria-disabled={summaryOff ? true : undefined}
                  disabled={exporting !== null}
                  onClick={() => {
                    if (!summaryOff) void runExport('summary');
                  }}
                  className={cn(
                    PILL_BUTTON,
                    !summaryOff &&
                      'hover:bg-emerald-50 hover:text-emerald-700 dark:hover:bg-emerald-950/60 dark:hover:text-emerald-300',
                  )}
                >
                  {exporting === 'summary' ? (
                    <Spinner className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <BoardIcon
                      d={PATH.excel}
                      className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400"
                    />
                  )}
                  <span>{t('fleet.driverExtras.summary.button')}</span>
                </button>
              </div>
            )}
            {/* A new record is a driver picked off Fleet's roster, which answers under the
                drivers' view grant — not this screen's keys. Without it the button is off and
                names that grant, rather than open a form that can never be saved. */}
            <Can permission="fleetDriverExtra.create">
              <button
                type="button"
                data-driver-extras-add="true"
                title={mayPickDriver ? undefined : t('fleet.driverExtras.pickerNeedsRoster')}
                aria-label={
                  mayPickDriver
                    ? undefined
                    : `${t('fleet.driverExtras.add')} — ${t('fleet.driverExtras.pickerNeedsRoster')}`
                }
                aria-disabled={mayPickDriver ? undefined : true}
                onClick={() => {
                  if (mayPickDriver) setAdding(true);
                }}
                className={cn(ADD_BUTTON, !mayPickDriver && 'cursor-not-allowed opacity-50')}
              >
                <BoardIcon d={PATH.plus} className="h-3.5 w-3.5" width={2.5} />
                <span className="sm:hidden">{t('fleet.vehicles.board.addShort')}</span>
                <span className="hidden sm:inline">{t('fleet.driverExtras.add')}</span>
              </button>
            </Can>
          </span>
        </div>

        {/* The vehicles board's dark bar: the driver (by name or code), the period, the duty. */}
        <div className={cn(DARK_FILTER_BAR, '[&_[role=listbox]]:animate-menu-in')}>
          <FilterBar
            hasActiveFilters={hasActiveFilters}
            onClear={() => patch({ drv: null, duties: null, from: null, to: null })}
          >
            {/* Fleet's roster is read under the drivers' view grant; without it there is no list to
                pick from, so the filter is not drawn rather than drawn empty. */}
            {mayPickDriver && (
              <FilterWithIcon
                icon={FILTER_ICON.person}
                tone="text-emerald-600 dark:text-emerald-400"
                className="w-52"
              >
                <RegistryDriverPicker
                  multiple
                  fullWidth
                  density={TIGHT}
                  className="w-full"
                  value={drivers}
                  onChange={(next) => patch({ drv: next.length === 0 ? null : next.join(',') })}
                />
              </FilterWithIcon>
            )}
            {dateBound('fleet.driverExtras.filters.from', from, 'from')}
            {dateBound('fleet.driverExtras.filters.to', to, 'to')}
            {/* Archived duties too, marked: a record keeps the «التمام» it was saved under, and
                a filter that offered only the live ones could never find it. */}
            <FilterWithIcon icon={FILTER_ICON.status} tone="text-slate-600 dark:text-slate-300">
              <CatalogMultiSelect
                kind="extraShiftDuty"
                includeArchived
                className="w-full"
                fullWidth
                density={TIGHT}
                value={dutyIds}
                onChange={(next) => patch({ duties: next.length === 0 ? null : next.join(',') })}
                label={t('fleet.driverExtras.filters.duty')}
              />
            </FilterWithIcon>
          </FilterBar>
        </div>

        {tooManyDrivers && (
          <p role="status" className={BANNER} data-driver-extras-held="drivers">
            {t('fleet.driverExtras.tooManyDrivers', {
              count: latinNumber(drivers.length),
              max: latinNumber(MAX_PAGE_SIZE),
            })}
          </p>
        )}
        {backwards && (
          <p role="status" className={BANNER} data-driver-extras-held="period">
            {t('fleet.driverExtras.periodBackwards')}
          </p>
        )}

        {/* The vehicles table, as the attendance board draws it. */}
        <div
          className={cn(
            DARK_TABLE,
            BOARD_TABLE_FILL,
            // No line between the columns, as on the drivers board.
            '[&_td+td]:!border-s-0 [&_th+th]:!border-s-0',
            // Every value heavy, the Arabic in Cairo's own bold.
            "[&_td]:[font-family:'Cairo',ui-sans-serif,sans-serif] [&_td_*]:!font-bold",
          )}
        >
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(r) => r.id}
            loading={isLoading && !blocked}
            error={isError && !blocked ? error : undefined}
            onRetry={() => void refetch()}
            sort={sorts}
            onSortChange={changeSort}
            minColumnWidth={4}
            stickyHead
          />
        </div>
        {!blocked && data !== undefined && data.meta.totalItems > 0 && (
          <FleetPager
            meta={data.meta}
            onPageChange={(p) => patch({ page: String(p) }, false)}
            onPageSizeChange={(size) => patch({ size: String(size), page: null }, false)}
          />
        )}
      </div>

      <DriverExtraDialog open={adding} onClose={() => setAdding(false)} record={null} />
      <DriverExtraDialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        record={editing}
      />
      <Dialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={t('fleet.driverExtras.deleteTitle')}
        description={deletingWhat}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleting(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              loading={remove.isPending}
              onClick={() => void confirmDelete()}
            >
              {t('common.delete')}
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {t('fleet.driverExtras.deleteBody')}
        </p>
      </Dialog>
    </PageContainer>
  );
};
