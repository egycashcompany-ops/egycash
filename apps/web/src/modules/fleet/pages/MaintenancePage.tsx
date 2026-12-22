// Maintenance visits (FW-6, legacy /cars_maintenance): the workshop lifecycle exactly as FL-4
// enforces it — one open visit per vehicle (FR-4), check-out records the exit reading and the
// custody, reopen undoes a mistaken check-out, and the closed counting visit is what resets the
// alarm cycle (owner point 5).
//
// Filtering is server-side throughout, including the two questions the visit collection cannot
// answer by itself: vehicle CODES resolve against the registry, and a driver NAME is HR's fact
// resolved through HR's own endpoint first. Nothing is filtered out of a fetched page.
//
// «حالة الصيانة» is ONE filter, not two, because the visit has exactly one state: design §4.2 gives
// it `open` ↔ `closed` and §2.6 stores no status beside them. «داخل الورشة» and «خرج من الورشة» are
// the two halves of that field. The derived alarm level (FR-3) is a property of the VEHICLE, not a
// maintenance status, and is deliberately not offered here as one.
//
// NO ALARM COLUMNS — «عاوز اشيل منذ الخدمه والمتبقى من الجدول». The distance since the last
// service and the distance left are the alarms board's to show; this register lists visits.
//
// «حسن الui زى شاشة السيارات و السواقيين»: the drivers board's look — no page title, a bar with the
// count, the Excel pill and the check-in button, the dark filter bar with an icon on every filter,
// and the vehicles table. The screen has no figures of its own beyond that count, so there is no
// «الإحصائيات» panel to open.
import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import {
  type FleetCatalogItemDto,
  type FleetMaintenanceVisitDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Can, useCan } from '../../../platform/rbac/Can';
import { PageContainer } from '../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { BOARD_FRAME, BOARD_TABLE_FILL } from '../components/board-scroll';
import { fetchFilteredRows, filtersOnly, saveSheet } from '../lib/fleet-sheet';
import { fetchEmployeeNames } from '../lib/fleet-people';
import * as fleetApi from '../api/fleet-api';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { VehicleCodeFilter } from '../components/VehicleCodeFilter';
import { FleetPager } from '../components/FleetPager';
import { Button } from '../../../shared/ui/Button';
import { Badge } from '../../../shared/ui/Badge';
import { Dialog } from '../../../shared/ui/Dialog';
import { Input } from '../../../shared/ui/form';
import { Spinner } from '../../../shared/ui/Spinner';
import { toast } from '../../../shared/ui/toast/toast-store';
import { errorMessage } from '../../../shared/lib/errors';
import { cn } from '../../../shared/lib/cn';
import { CornerDownIcon, WrenchIcon } from '../../../shared/ui/icons';
import { ACTION_GROUP, actionTone } from '../components/row-actions-look';
import { SquarePenIcon, Trash2Icon } from '../components/row-action-icons';
import { localized } from '../../../shared/lib/format';
import { latinDate, latinNumber } from '../lib/fleet-figures';
import { DARK_FILTER_BAR, pickOne } from '../components/dark-filter-bar';
import { FILTER_ICON, FilterWithIcon } from '../components/FilterWithIcon';
import { BoardIcon, NUM, PATH, ymd } from '../components/FuelCardBoard';
import { DARK_TABLE, PLAIN_CELLS } from './VehiclesListPage';
import { ALARMS_CODE_TYPE, ALARMS_TYPE } from './MaintenanceAlarmsPage';
import {
  useDeleteMaintenance,
  useFleetCatalog,
  useMaintenanceVisits,
  useReopenMaintenance,
} from '../api/fleet-queries';
import { RegistryDriverPicker } from '../components/RegistryDriverPicker';
import { CatalogMultiSelect } from '../components/CatalogMultiSelect';
import { VehicleSetChip } from '../components/VehicleSetChip';
import { DriverCell } from '../components/DriverPerson';
import {
  CheckInDialog,
  CheckOutDialog,
  MaintenanceEditDialog,
} from '../components/MaintenanceDialogs';
import { chosenSorts, clickSort, readSorts, sortQuery, writeSorts } from '../lib/table-sort';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { BranchFilterSelect } from '../../hr/recruitment/shared/BranchFilterSelect';
import { useFleetBranchFilter } from '../lib/use-reader-branches';
import { useVehicleTypeOptions, vehicleSetReaders } from '../lib/vehicle-set-params';
import { useBranchNames } from '../../organization/shared/references';
import { VehicleHoverCode } from '../components/VehicleHoverCard';

/** Remembered across visits: this screen's filters and view preferences. `page` is derived, never kept. */
const REMEMBERED_FILTERS = [
  'branch',
  'drv',
  'from',
  'notes',
  'operation',
  'outFrom',
  'outTo',
  'parts',
  'state',
  'to',
  'type',
  'vehicleCodes',
  'workTypes',
  'workshops',
  'size',
  'sort',
] as const;

const DEFAULT_PAGE_SIZE = 25;

/** Every filter is `density="tight"`, as on the vehicles and drivers boards. */
const TIGHT = 'tight' as const;

/** The board's toolbar buttons, from the vehicles screen. */
const PILL_BUTTON =
  'inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-semibold text-slate-800 transition active:scale-95 disabled:opacity-50 sm:gap-1.5 sm:px-2.5 sm:py-1.5 sm:text-xs dark:text-slate-200';
const ADD_BUTTON =
  'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-gradient-to-r from-brand-700 to-brand-500 px-2 py-1.5 text-[11px] font-black text-white shadow-md shadow-brand-700/30 transition hover:from-brand-600 hover:to-brand-400 sm:gap-1.5 sm:px-3.5 sm:py-2 sm:text-xs active:scale-95';

/**
 * The closed visit's green, laid over the vehicles table. The table paints its own hover over
 * every row, so the row's tint is restated here, on the row's `data-closed`, with a hover of its
 * own — a closed visit stays green under the pointer too.
 */
const CLOSED_ROW =
  '[&_tbody_tr[data-closed=true]]:!bg-emerald-50 dark:[&_tbody_tr[data-closed=true]]:!bg-[#10241c] [&_tbody_tr[data-closed=true]:hover]:!bg-emerald-100 dark:[&_tbody_tr[data-closed=true]:hover]:!bg-[#143026]';

/**
 * A figure in the table — «120,000»: Latin digits and a thousands comma, as the vehicles and
 * drivers boards write one. The count above the table and the Excel file's dates are Latin too,
 * through `lib/fleet-figures` — every figure in Fleet, in Arabic as in English (owner,
 * 2026-11-23: «اى ارقام خليها بالانجلش حتى لو عربى»); the Excel reading stays a number.
 */
const LATIN = new Intl.NumberFormat('en-US');

/**
 * «حسن شكل البيانات فى جداول … الصيانه»: the vehicles board's figure — monospace, tabular,
 * left to right — for every date and reading on the row.
 */
const FIGURE = cn('whitespace-nowrap', NUM);

/**
 * The address bar, less an order by the EXIT driver. «ورينى سامبل الاتنين دول تحت بعض» took that
 * driver's column and its arrow with it, and the sort is one of the remembered filters: kept, it
 * would order the board by a column no header shows, with no arrow to turn it off. The rest of the
 * order stands.
 */
const withoutExitDriverOrder = (sp: URLSearchParams): URLSearchParams => {
  const sorts = chosenSorts(sp.get('sort'));
  if (!sorts.some((entry) => entry.by === 'driverOutName')) return sp;
  const next = new URLSearchParams(sp);
  const kept = writeSorts(sorts.filter((entry) => entry.by !== 'driverOutName'));
  if (kept === null) next.delete('sort');
  else next.set('sort', kept);
  return next;
};

/** A csv URL parameter as the list it stands for; an absent one is an empty list, never `['']`. */
const csv = (raw: string | null): string[] => (raw ?? '').split(',').filter((v) => v !== '');

/**
 * The order this screen opens in, before the reader has asked for one.
 *
 * Named, because it is used twice and the two must agree: the table is DRAWN in it, and a
 * first click REPLACES it rather than joining it — see `clickSort`.
 */
const DEFAULT_SORT = 'inDate:desc';

export const MaintenancePage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [urlSp, setSp] = useSearchParams();
  useRememberedFilters([urlSp, setSp], REMEMBERED_FILTERS);
  // Read through `withoutExitDriverOrder`; the next change the reader makes writes it back clean.
  const sp = useMemo(() => withoutExitDriverOrder(urlSp), [urlSp]);
  // The shared query cache, for the export's driver names — see `driverNames` below.
  const queryClient = useQueryClient();

  const from = sp.get('from') ?? '';
  const outFrom = sp.get('outFrom') ?? '';
  // The LAST day of each window, which a fleet-dashboard figure carries («زيارات الفترة»: checked
  // in from … to …). The screen's own question is one bound, so a `to` is shown on the bar only
  // while it narrows — never a filter in force with nothing saying so.
  const to = sp.get('to') ?? '';
  const outTo = sp.get('outTo') ?? '';
  const vehicleCodes = csv(sp.get('vehicleCodes'));
  // «النوع» — the car's type («الماركة» on the registry), several at once, under the `type`
  // parameter the vehicles screen carries; resolved by the server like the operation.
  const typeIds = csv(sp.get('type'));
  // The types list is its own endpoint's (TYPE_READERS), not this screen's guard.
  const sets = vehicleSetReaders(can);
  const typeOptions = useVehicleTypeOptions(sets.types);
  // «انا اقدر اعمل فلتر ب نوع التشغيل» — the car's «التشغيل», several at once, under the same
  // `operation` parameter the vehicles screen carries.
  const operationIds = csv(sp.get('operation'));
  // «وحطلى الفرع فى الفلاتر» — the car's branch, several at once, under the `branch` parameter
  // the vehicles screen carries.
  // «الفرع» offers the reader's own branches only and is not drawn for one; a pick outside them
  // (a remembered filter, an old link) is dropped, so the board reads the reach (fleet A7).
  const branchFilter = useFleetBranchFilter(csv(sp.get('branch')), 'fleetMaintenance.view');
  const branchIds = branchFilter.branchIds;
  // WHO, as ids picked off the drivers registry — the same `drv` parameter the drivers screen
  // and the odometer carry, so a filtered link reads the same on all three.
  const drivers = csv(sp.get('drv'));
  const workshopIds = csv(sp.get('workshops'));
  const workTypeIds = csv(sp.get('workTypes'));
  const sparePartIds = csv(sp.get('parts'));
  const notes = sp.get('notes') ?? '';
  const state = sp.get('state') ?? '';
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;
  /**
   * The columns this table is sorted by, in the order the reader clicked them —
   * «انا عاوز اقدر اعمل الاتنين مع بعض». One parameter carries the whole order; `inDate:desc`
   * is where the screen starts when the reader has not said otherwise.
   */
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
  const hasActiveFilters =
    from !== '' ||
    to !== '' ||
    outFrom !== '' ||
    outTo !== '' ||
    vehicleCodes.length > 0 ||
    typeIds.length > 0 ||
    operationIds.length > 0 ||
    branchIds.length > 0 ||
    drivers.length > 0 ||
    workshopIds.length > 0 ||
    workTypeIds.length > 0 ||
    sparePartIds.length > 0 ||
    notes !== '' ||
    state !== '';

  // NO HR SEARCH STEP ANY MORE — see the same note on `OdometerPage`. A text box routed through
  // HR's `search` brought three states the reader had to be warned about (still answering, more
  // matches than one page, refused) and searched the whole payroll, so a name that belonged to
  // nobody with a driving seat returned an empty grid under a bar insisting a driver was picked.
  // Ids picked off the registry need no resolving and can only name people this table can show.
  // The picker reads FLEET's roster now, so the grant that decides whether it can be offered
  // is Fleet's own — a dispatcher with no HR permission still filters by driver.
  const mayFilterByDriver = can('fleetDriver.view');

  /** WHAT THE READER IS LOOKING AT — the filters, and only the filters. */
  const filters = useMemo(
    () => ({
      from: from || undefined,
      to: to || undefined,
      outFrom: outFrom || undefined,
      outTo: outTo || undefined,
      vehicleCodes: vehicleCodes.length > 0 ? vehicleCodes : undefined,
      typeIds: typeIds.length > 0 ? typeIds : undefined,
      operationIds: operationIds.length > 0 ? operationIds : undefined,
      branchIds: branchIds.length > 0 ? branchIds : undefined,
      workshopIds: workshopIds.length > 0 ? workshopIds : undefined,
      workTypeIds: workTypeIds.length > 0 ? workTypeIds : undefined,
      sparePartIds: sparePartIds.length > 0 ? sparePartIds : undefined,
      notes: notes || undefined,
      open: state === '' ? undefined : state === 'open',
      // Matched against the entry driver OR the exit driver, server-side.
      driverEmployeeIds: drivers.length > 0 ? drivers : undefined,
    }),
    [paramsKey],
  );
  const params = useMemo(
    () => ({ ...filters, page, pageSize, ...sortQuery(sorts) }),
    [filters, page, pageSize, sorts],
  );
  const { data, isLoading, isError, error, refetch } = useMaintenanceVisits(params);
  const rows = data?.items ?? [];

  // The three catalogs the screen names — the same admin-owned lists the Fleet Catalogs screen
  // edits, read through the same per-kind cached hook one request at a time.
  const workshops = useFleetCatalog('workshop');
  const workTypes = useFleetCatalog('workType');
  const spareParts = useFleetCatalog('sparePart');
  // «التشغيل» — the car's operation, for the column and the filter.
  const operations = useFleetCatalog('operation');
  const optionsOf = (items: readonly FleetCatalogItemDto[] | undefined) =>
    (items ?? []).map((item) => ({ value: item.id, label: localized(item.name, locale) }));
  const workshopOptions = useMemo(() => optionsOf(workshops.data?.items), [workshops.data, locale]);
  const workTypeOptions = useMemo(() => optionsOf(workTypes.data?.items), [workTypes.data, locale]);
  const sparePartOptions = useMemo(
    () => optionsOf(spareParts.data?.items),
    [spareParts.data, locale],
  );
  const catalogName = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of [
      ...(workshops.data?.items ?? []),
      ...(workTypes.data?.items ?? []),
      ...(spareParts.data?.items ?? []),
      ...(operations.data?.items ?? []),
    ]) {
      map.set(item.id, localized(item.name, locale));
    }
    return map;
  }, [workshops.data, workTypes.data, spareParts.data, operations.data, locale]);
  // «الفرع» — the CAR's branch, by the id the server joins onto the visit. Named from the list
  // that also names INACTIVE branches: a car keeps the branch it was given after that branch is
  // closed, and the active list alone would print a dash for a car that has one.
  const branches = useBranchNames();
  const branchName = useMemo(() => {
    const map = new Map<string, string>();
    for (const branch of branches.data ?? []) map.set(branch.id, localized(branch.name, locale));
    return map;
  }, [branches.data, locale]);
  /** The car's branch by name, or `undefined` for a car with none (or an id no branch answers). */
  const carBranch = (visit: FleetMaintenanceVisitDto): string | undefined =>
    visit.branchId === null ? undefined : branchName.get(visit.branchId);

  const [checkInOpen, setCheckInOpen] = useState(false);
  const [checkingOut, setCheckingOut] = useState<FleetMaintenanceVisitDto | null>(null);
  const [editing, setEditing] = useState<FleetMaintenanceVisitDto | null>(null);
  const [reopening, setReopening] = useState<FleetMaintenanceVisitDto | null>(null);
  const [deleting, setDeleting] = useState<FleetMaintenanceVisitDto | null>(null);
  const reopen = useReopenMaintenance();
  const remove = useDeleteMaintenance();

  const confirmReopen = async (): Promise<void> => {
    if (reopening === null) return;
    await reopen.mutateAsync({ id: reopening.id, version: reopening.version });
    toast.success(t('fleet.maintenance.reopened'));
    setReopening(null);
  };
  const confirmDelete = async (): Promise<void> => {
    if (deleting === null) return;
    await remove.mutateAsync(deleting.id);
    toast.success(t('fleet.maintenance.deleted'));
    setDeleting(null);
  };

  const dash = <span className="text-slate-400">—</span>;
  /** A day on the row — «2026/09/01», year first, Latin digits. */
  const day = (iso: string): JSX.Element => (
    <span dir="ltr" className={FIGURE}>
      {ymd(iso)}
    </span>
  );

  /**
   * The drivers' NAMES for the export, out of the SAME cache the cells read.
   *
   * A driver cell resolves its person through `useEmployeeRecord`, which is a HOOK — the export
   * runs in a callback, over rows that were never rendered, so it cannot call it. It asks for the
   * same list by the SAME query key, fetcher and staleTime instead. That is not a second cache:
   * the roster a cell already fetched serves the file, and the file makes the next cell free.
   *
   * ONE request, whatever the filter matched — Fleet's people are one list. Without the roster
   * grant it comes back empty, which is the same degradation the cells make rather than a failed
   * export.
   */
  const driverNames = async (
    visits: readonly FleetMaintenanceVisitDto[],
  ): Promise<Map<string, string>> => {
    return fetchEmployeeNames(
      queryClient,
      visits
        .flatMap((visit) => [visit.driverInEmployeeId, visit.driverOutEmployeeId])
        .filter((id): id is string => id !== null),
    );
  };

  /** One driver cell, resolved as the column resolves it — see `DriverCell`. */
  const driverCell = (
    employeeId: string | null,
    legacyName: string | null,
    names: Map<string, string>,
  ): string =>
    employeeId === null ? (legacyName ?? '') : (names.get(employeeId) ?? employeeId.slice(-8));

  /**
   * «للشاشات دى اعملى اكسلات هتاخد اللى الفلتر عامله بس · ومفيش امضاءات».
   *
   * THE FILTER'S WHOLE ANSWER, not the page's. `params` carries the reader's filters, their sort
   * AND their page; `filtersOnly` drops the last of the three and `fetchFilteredRows` walks every
   * page, so a reader who narrows to three hundred visits gets three hundred rows rather than the
   * twenty-five in front of them. A file that is silently short is the worst kind of wrong,
   * because it looks complete. The sort rides along untouched: the file opens in the order the
   * reader is looking at, which is the order they will look for a row in.
   *
   * THE PARTS CELL IS SPLIT, because a spreadsheet cell cannot stack two records of one thing.
   * On screen the catalog parts and the words an older visit recorded as free text sit one above
   * the other under one heading; here each takes a column, so «مسجلة كنص» stays readable as what
   * it is instead of being run together with names the catalog knows. The two DRIVERS stay two
   * columns for the same reason, though the screen stacks them in one: a sheet filters and sorts
   * by the entry driver and by the exit driver separately.
   *
   * The exit column keeps its WORD. An open visit has no exit date and the table says «في الورشة»
   * rather than leaving the cell blank — that is a fact about the visit, not a missing value, and
   * a blank there would read as data nobody entered. The green row tint says the same thing twice
   * and carries nothing the word does not.
   *
   * Every genuine figure goes in as a NUMBER so the sheet stays summable — the counter. Nothing
   * here is money, so there are no money columns. The row's buttons are controls, not facts, so they are left out.
   */
  const exportSheet = async (): Promise<void> => {
    const all = await fetchFilteredRows((pageNo, size) =>
      fleetApi.listMaintenanceVisits({ ...filtersOnly(params), page: pageNo, pageSize: size }),
    );
    const names = await driverNames(all);
    saveSheet({
      name: t('fleet.nav.maintenance'),
      serialHeader: t('fleet.violations.report.serial'),
      header: [
        t('fleet.maintenance.fields.inDate'),
        t('fleet.maintenance.fields.outDate'),
        t('fleet.odometer.columns.vehicle'),
        t('fleet.maintenance.fields.operation'),
        t('fleet.vehicles.columns.branch'),
        t('fleet.maintenance.fields.driverIn'),
        t('fleet.maintenance.fields.driverOut'),
        t('fleet.maintenance.fields.workshop'),
        t('fleet.maintenance.fields.workType'),
        t('fleet.maintenance.fields.spareParts'),
        t('fleet.maintenance.legacyParts'),
        t('fleet.maintenance.fields.odometerAtService'),
        t('fleet.odometer.columns.notes'),
      ],
      rows: all.map((visit) => {
        return [
          latinDate(visit.inDate, locale),
          visit.outDate === null ? t('fleet.maintenance.open') : latinDate(visit.outDate, locale),
          visit.vehicleCode ?? '',
          visit.operationId === null ? '' : (catalogName.get(visit.operationId) ?? ''),
          carBranch(visit) ?? '',
          driverCell(visit.driverInEmployeeId, visit.driverInName, names),
          driverCell(visit.driverOutEmployeeId, visit.driverOutName, names),
          catalogName.get(visit.workshopId) ?? '',
          catalogName.get(visit.workTypeId) ?? '',
          // An id the catalog cannot name is printed as the id, exactly as the cell prints it —
          // a part that was deleted from the list is still what this visit had fitted.
          visit.sparePartIds.map((id) => catalogName.get(id) ?? id).join('، '),
          visit.spareParts.join('، '),
          visit.odometerAtService ?? '',
          visit.notes ?? '',
        ];
      }),
    });
  };
  /**
   * The Excel pill's press: one file at a time, a spinner while the rows are gathered, and a
   * failure NAMED rather than swallowed — what `ExportSheetButton` did for the icon it replaces.
   */
  const [exporting, setExporting] = useState(false);
  const runExport = async (): Promise<void> => {
    if (exporting) return;
    setExporting(true);
    try {
      await exportSheet();
    } catch (failure) {
      toast.error(errorMessage(failure, locale));
    } finally {
      setExporting(false);
    }
  };

  // «تحسين شكل البيانات فى جداول … الصيانه»: the drivers board's table — every value centred
  // under a centred header, dates year first and figures in Latin digits — with the row's
  // controls kept at the end.
  const columns: Column<FleetMaintenanceVisitDto>[] = [
    {
      key: 'inDate',
      align: 'center',
      header: t('fleet.maintenance.fields.inDate'),
      sortable: true,
      render: (visit) => day(visit.inDate),
    },
    {
      key: 'outDate',
      align: 'center',
      header: t('fleet.maintenance.fields.outDate'),
      sortable: true,
      render: (visit) =>
        visit.outDate === null ? (
          // The alarms board's pill size, so the state reads as large as the dates around it.
          <Badge tone="info" size="lg">
            {t('fleet.maintenance.open')}
          </Badge>
        ) : (
          day(visit.outDate)
        ),
    },
    {
      key: 'vehicle',
      align: 'center',
      header: t('fleet.odometer.columns.vehicle'),
      // The car's CODE, joined in by the server before the page is cut — see the odometer board.
      sortable: true,
      sortKey: 'vehicleCode',
      // A SERVER fact on the row. `null` only when the vehicle no longer exists at all — a
      // scrapped one keeps its code, so history stays readable.
      render: (visit) =>
        visit.vehicleCode === null ? (
          dash
        ) : (
          // A size over the row, as the alarms board writes the car's code. The same element is
          // the car card's trigger — «عاوز لما اماوس يقف على كود عربيه يجيب بيانات زى اما اقف على
          // اسم السواق»: the card is the car the row is LINKED to, so a visit from the old books
          // (`vehicleId` null) keeps its code and gets no card.
          <VehicleHoverCode
            vehicleId={visit.vehicleId}
            code={visit.vehicleCode}
            dir="ltr"
            className={cn('font-bold', FIGURE, ALARMS_CODE_TYPE)}
          />
        ),
    },
    // «ضيف عمود فى الجدول ب نوع التشغيل» — the CAR's operation, beside its code. The server reads
    // it off the registry for the page like the code; it is the car's operation today, and a car
    // with none on file (or one the registry never had) prints a dash.
    {
      key: 'operation',
      align: 'center',
      header: t('fleet.maintenance.fields.operation'),
      // In a span, as every other value on the row is; like them it is written in the normal
      // weight — `PLAIN_CELLS` sets every body cell and what it holds so.
      render: (visit) => {
        const name = visit.operationId === null ? undefined : catalogName.get(visit.operationId);
        return name === undefined ? dash : <span>{name}</span>;
      },
    },
    // «وشاشة الصيانات احط الفرع فى الجدول … عاوز الفرع اللى العربيه متعينه عليه مش الفرع اللى فيه
    // الصيانه» — the CAR's branch (`vehicle.branchId`, joined by the server like the operation),
    // never the branch of the workshop it went to. Right after the operation and drawn exactly as
    // that cell is; a dash for a car with no branch or a visit from the old books. No arrow: the
    // server would have to join the branch for the whole register before cutting the page.
    {
      key: 'branch',
      align: 'center',
      header: t('fleet.vehicles.columns.branch'),
      render: (visit) => {
        const name = carBranch(visit);
        return name === undefined ? dash : <span>{name}</span>;
      },
    },
    // ONE COLUMN, THE TWO LEGS ONE UNDER THE OTHER — «ورينى سامبل الاتنين دول تحت بعض». A reversal
    // of «تفصل الصباحى عن المسائى كل واحد فى عمود», which gave each leg its own column so each
    // could take an arrow. Stacked, the pair reads as one visit again and the row gives a column
    // back to a table that was already tight on a laptop.
    //
    // ONE ARROW, ON THE ENTRY DRIVER. The shared table puts one arrow on a header, so the column
    // orders the whole register by `driverInName` — the server's join, as before. The exit driver's
    // arrow went with its column: nothing on the screen asks for `driverOutName` any more, and an
    // order by it that was remembered or linked is let go (`withoutExitDriverOrder`) rather than
    // sorting the board by a column nobody can see.
    //
    // «امسح كلمه دخول وخروج»: no word before a leg — its TONE and its place say which it is, the
    // entry driver on top in the danger tone, the exit driver under it in the success tone.
    // Deliberately NOT `takenInByEmployeeId` / `takenOutByEmployeeId`: those are the custody
    // employees, they belong to the audit trail, and this grid never showed them. An open visit has
    // no exit driver yet, so the lower line is a dash.
    //
    // «عاوز الاسم بتاع السواق كامل وشيل الكود»: each leg's WHOLE name in the leg's tone, no code
    // (it is on hover) — through the one driver cell every Fleet board shares. A name from the old
    // books that the roster never had stays grey, as it was.
    {
      key: 'drivers',
      align: 'center',
      header: t('fleet.maintenance.fields.drivers'),
      sortable: true,
      sortKey: 'driverInName',
      render: (visit) => (
        <span className="inline-flex flex-col items-center gap-1.5">
          <DriverCell
            employeeId={visit.driverInEmployeeId}
            name={visit.driverInName}
            nameClassName="text-red-700 dark:text-red-300"
            look="name"
          />
          <DriverCell
            employeeId={visit.driverOutEmployeeId}
            name={visit.driverOutName}
            nameClassName="text-emerald-700 dark:text-emerald-300"
            look="name"
          />
        </span>
      ),
    },
    // «كبر الورشه ونوع العمل» gave these two a 15px of their own; the whole row is the alarms
    // board's 16px now (`ALARMS_TYPE`), so a size here would make them the SMALLER words. Bold
    // like the rest of the row, from the table's wrapper.
    {
      key: 'workshop',
      align: 'center',
      header: t('fleet.maintenance.fields.workshop'),
      render: (visit) => {
        const name = catalogName.get(visit.workshopId);
        return name === undefined ? dash : <span>{name}</span>;
      },
    },
    {
      key: 'workType',
      align: 'center',
      header: t('fleet.maintenance.fields.workType'),
      render: (visit) => {
        const name = catalogName.get(visit.workTypeId);
        return name === undefined ? dash : <span>{name}</span>;
      },
    },
    {
      key: 'spareParts',
      align: 'center',
      header: t('fleet.maintenance.fields.spareParts'),
      // Catalog parts first, then whatever an older visit recorded as free text. The old words
      // are the only record of what was fitted on those visits, so they are SHOWN rather than
      // migrated by name — a name match would have silently dropped everything it could not pair.
      render: (visit) => {
        const named = visit.sparePartIds.map((id) => catalogName.get(id) ?? id);
        const legacy = visit.spareParts;
        if (named.length === 0 && legacy.length === 0) return dash;
        return (
          <span className="flex flex-col items-center gap-0.5 text-center">
            {named.length > 0 && (
              <span className="block max-w-xs whitespace-normal break-words">
                {named.join('، ')}
              </span>
            )}
            {legacy.length > 0 && (
              // At the row's size like every column; told apart by its grey and its label.
              <span className="block max-w-xs whitespace-normal break-words text-slate-500 dark:text-slate-400">
                {t('fleet.maintenance.legacyParts')}: {legacy.join('، ')}
              </span>
            )}
          </span>
        );
      },
    },
    {
      key: 'odometerAtService',
      header: t('fleet.maintenance.fields.odometerAtService'),
      // A stored figure on the visit, so the whole register orders by it for free.
      sortable: true,
      align: 'center',
      render: (visit) =>
        visit.odometerAtService === null ? (
          dash
        ) : (
          <span dir="ltr" className={FIGURE}>
            {LATIN.format(visit.odometerAtService)}
          </span>
        ),
    },
    {
      key: 'notes',
      align: 'center',
      // LAST of the data columns, by request — «الملاحظات تكون اخر حاجه خالص». It is also where
      // it does least harm: the one free-text column, and a table column is sized by its content,
      // so an unbroken run of characters has no break point to wrap at and the column grows to fit
      // it. A bounded box allowed to break inside a word keeps the rest of the row honest, and at
      // the end there is nothing left for it to push off the screen anyway.
      //
      // `actions` still follows it: those are the row's CONTROLS, not a fact about the visit, and
      // they sit at the end of every other grid in the module.
      header: t('fleet.odometer.columns.notes'),
      render: (visit) =>
        visit.notes === null ? (
          dash
        ) : (
          // `whitespace-normal`: the vehicles table keeps its cells on one line, and a note that
          // could not wrap would be the one cell that widened the row anyway.
          <span className="mx-auto block max-w-xs whitespace-normal break-words">
            {visit.notes}
          </span>
        ),
    },
    {
      key: 'actions',
      header: t('fleet.vehicles.columns.actions'),
      align: 'center',
      // «اعملى الالوان دى»: the owner's picture — the pen, the check-out (violet) or the reopen
      // (indigo), the bin (`row-actions-look`).
      render: (visit) => (
        <span className={ACTION_GROUP} data-row-actions="maintenance">
          {can('fleetMaintenance.edit') && (
            <button
              type="button"
              className={actionTone('edit')}
              aria-label={t('fleet.maintenance.edit')}
              title={t('fleet.maintenance.edit')}
              onClick={() => setEditing(visit)}
            >
              <SquarePenIcon className="h-4 w-4" />
            </button>
          )}
          {can('fleetMaintenance.checkOut') && visit.outDate === null && (
            <button
              type="button"
              className={actionTone('status')}
              aria-label={t('fleet.maintenance.checkOut')}
              title={t('fleet.maintenance.checkOut')}
              onClick={() => setCheckingOut(visit)}
            >
              <WrenchIcon className="h-4 w-4" />
            </button>
          )}
          {can('fleetMaintenance.checkOut') && visit.outDate !== null && (
            <button
              type="button"
              className={actionTone('reopen')}
              aria-label={t('fleet.maintenance.reopen')}
              title={t('fleet.maintenance.reopen')}
              onClick={() => setReopening(visit)}
            >
              <CornerDownIcon className="h-4 w-4" />
            </button>
          )}
          {can('fleetMaintenance.delete') && (
            <button
              type="button"
              className={actionTone('delete')}
              aria-label={t('common.delete')}
              title={t('common.delete')}
              onClick={() => setDeleting(visit)}
            >
              <Trash2Icon className="h-4 w-4" />
            </button>
          )}
        </span>
      ),
    },
  ];

  /**
   * One date BOUND, in the board's calendar box. The width lives on the wrapper: `Input` is
   * `w-full` at its base and `cn` does not merge Tailwind classes, so a `w-*` passed to it would
   * only compete with that. `w-36` is the floor — Chromium refuses to paint `type="date"` narrower
   * than about 144px.
   *
   * «عاوز الفلاتر التواريخ تاريخ الدخول تكون مكتوبه على المكان اللى هسجل فيه التاريخ مش جمبها».
   * The caption is written INSIDE the field, where the date goes, not beside it. A date input has
   * no placeholder — Chromium paints «yyyy-mm-dd» there whatever it is given — so while the field
   * is empty and not being typed in, that mask is made invisible and the caption is drawn over it.
   * The moment the reader clicks in (or a date is set) the caption goes and the mask comes back,
   * so typing a date works exactly as before. The caption is decoration only: the field keeps its
   * `aria-label`, and clicks pass straight through the caption to the field underneath. It stops
   * short of both ends — the calendar icon at the box's start and the picker button beside it.
   */
  const dateBound = (labelKey: string, value: string, param: string): JSX.Element => (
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

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME}>
        <div className="flex items-center justify-between gap-2" data-maintenance-toolbar="true">
          {/* How many visits the filter matched, over the WHOLE set — never the page in hand. */}
          <span
            role="status"
            data-filtered-count
            title={t('fleet.filters.matchedRows')}
            className="text-sm font-bold text-slate-600 dark:text-slate-300"
          >
            {data === undefined
              ? ''
              : t('common.list.count', { count: latinNumber(data.meta.totalItems) })}
          </span>
          <span className="flex shrink-0 items-center gap-1 sm:gap-2">
            {/* NOT OFFERED WHEN THE LIST FAILED. A green button on a screen that has just told the
                reader it has no data reads as a way out of the failure, and the file behind it
                would be empty or short. Disabling is not enough — it still draws. */}
            {!isError && (
              <div className="inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-slate-300 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800/80">
                <button
                  type="button"
                  data-export="maintenance"
                  title={t('fleet.export.excel')}
                  disabled={exporting}
                  onClick={() => void runExport()}
                  className={cn(
                    PILL_BUTTON,
                    'hover:bg-emerald-50 hover:text-emerald-700 dark:hover:bg-emerald-950/60 dark:hover:text-emerald-300',
                  )}
                >
                  {exporting ? (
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
              </div>
            )}
            <Can permission="fleetMaintenance.checkIn">
              <button
                type="button"
                data-maintenance-check-in="true"
                onClick={() => setCheckInOpen(true)}
                className={ADD_BUTTON}
              >
                <BoardIcon d={PATH.plus} className="h-3.5 w-3.5" width={2.5} />
                {t('fleet.maintenance.checkIn')}
              </button>
            </Can>
          </span>
        </div>

        {/* The vehicles board's dark bar: every filter's name written in its box, an icon at its
            start, one row on a computer. Twelve filters, in the order the question is asked — the
            two dates are ONE caption apiece rather than a range (a dashboard link's last day adds
            its own box while it narrows). Below a computer's width the bar
            wraps, filling the screen left to right and flowing onto a second line only where the
            viewport actually runs out: no horizontal page scroll, nothing clipped. */}
        <div className={cn(DARK_FILTER_BAR, '[&_[role=listbox]]:animate-menu-in')}>
          <FilterBar
            hasActiveFilters={hasActiveFilters}
            onClear={() =>
              patch({
                from: null,
                to: null,
                outFrom: null,
                outTo: null,
                vehicleCodes: null,
                type: null,
                operation: null,
                branch: null,
                drv: null,
                workshops: null,
                workTypes: null,
                parts: null,
                notes: null,
                state: null,
              })
            }
          >
            {/* One bound, not a range: the screen asks "checked in from this date". The caption is
                inside the field — see `dateBound`. A `to` / `outTo` from a dashboard link gets a
                box of its own beside its bound, there only while it narrows, so it can be seen and
                cleared. */}
            {dateBound('fleet.maintenance.inRange', from, 'from')}
            {to !== '' && dateBound('fleet.maintenance.inTo', to, 'to')}
            {dateBound('fleet.maintenance.outRange', outFrom, 'outFrom')}
            {outTo !== '' && dateBound('fleet.maintenance.outTo', outTo, 'outTo')}
            <FilterWithIcon icon={FILTER_ICON.car} tone="text-emerald-600 dark:text-emerald-400">
              <VehicleCodeFilter
                fullWidth
                density={TIGHT}
                value={vehicleCodes}
                onChange={(next) =>
                  patch({ vehicleCodes: next.length === 0 ? null : next.join(',') })
                }
              />
            </FilterWithIcon>
            <FilterWithIcon icon={FILTER_ICON.operation} tone="text-slate-600 dark:text-slate-300">
              <CatalogMultiSelect
                kind="operation"
                className="w-full"
                fullWidth
                density={TIGHT}
                value={operationIds}
                onChange={(next) => patch({ operation: next.length === 0 ? null : next.join(',') })}
                label={t('fleet.vehicles.filters.operation')}
              />
            </FilterWithIcon>
            {/* «النوع» beside «التشغيل» — the registry's «الماركة» control, the same type list. */}
            {sets.types ? (
              <FilterWithIcon icon={FILTER_ICON.make} tone="text-slate-600 dark:text-slate-300">
                <MultiSelect
                  clearable
                  fullWidth
                  className="w-full"
                  density={TIGHT}
                  showSelectedValues
                  chips
                  label={t('fleet.vehicles.filters.make')}
                  options={typeOptions}
                  value={typeIds}
                  onChange={(next) => patch({ type: next.length === 0 ? null : next.join(',') })}
                />
              </FilterWithIcon>
            ) : (
              typeIds.length > 0 && (
                <VehicleSetChip kind="type" onClear={() => patch({ type: null })} />
              )
            )}
            {/* `BranchFilterSelect` takes no width of its own, so its trigger is sized from here. */}
            {branchFilter.visible && (
              <FilterWithIcon
                icon={FILTER_ICON.branch}
                tone="text-violet-600 dark:text-violet-300"
                className="[&>div>div:not([role=listbox])]:flex [&>div>div:not([role=listbox])]:w-full [&_button[aria-haspopup]]:w-full [&_button[aria-haspopup]]:justify-between"
              >
                <BranchFilterSelect
                  clearable
                  offered={branchFilter.offered}
                  value={branchIds}
                  onChange={(next) => patch({ branch: next.length === 0 ? null : next.join(',') })}
                />
              </FilterWithIcon>
            )}
            {/* Several drivers at once: a visit is matched on its ENTRY driver or its EXIT driver,
                so asking about a crew is one question, not two searches run in turn. */}
            {mayFilterByDriver && (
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
            <FilterWithIcon icon={FILTER_ICON.motor} tone="text-sky-600 dark:text-sky-400">
              <MultiSelect
                clearable
                fullWidth
                className="w-full"
                density={TIGHT}
                showSelectedValues
                label={t('fleet.maintenance.fields.workshop')}
                options={workshopOptions}
                value={workshopIds}
                onChange={(next) => patch({ workshops: next.length === 0 ? null : next.join(',') })}
              />
            </FilterWithIcon>
            <FilterWithIcon icon={FILTER_ICON.make} tone="text-slate-600 dark:text-slate-300">
              <MultiSelect
                clearable
                fullWidth
                className="w-full"
                density={TIGHT}
                showSelectedValues
                label={t('fleet.maintenance.fields.workType')}
                options={workTypeOptions}
                value={workTypeIds}
                onChange={(next) => patch({ workTypes: next.length === 0 ? null : next.join(',') })}
              />
            </FilterWithIcon>
            <FilterWithIcon icon={PATH.box} tone="text-slate-500 dark:text-slate-400">
              <MultiSelect
                clearable
                fullWidth
                className="w-full"
                density={TIGHT}
                showSelectedValues
                label={t('fleet.maintenance.fields.spareParts')}
                clearSearchOnPick
                options={sparePartOptions}
                value={sparePartIds}
                onChange={(next) => patch({ parts: next.length === 0 ? null : next.join(',') })}
              />
            </FilterWithIcon>
            <FilterWithIcon
              icon={PATH.edit}
              tone="text-slate-500 dark:text-slate-400"
              className="w-40"
            >
              <Input
                aria-label={t('fleet.odometer.columns.notes')}
                placeholder={t('fleet.maintenance.notesFilter')}
                density={TIGHT}
                value={notes}
                onChange={(e) => patch({ notes: e.target.value || null })}
              />
            </FilterWithIcon>
            {/* «حالة الصيانة» — the visit's one state, in the words the screen uses for it. TWO
                ANSWERS, so ticking one replaces the other: «داخل الورشة» and «خرج من الورشة»
                together are every visit, which is what an empty box already says. */}
            <FilterWithIcon icon={FILTER_ICON.status} tone="text-slate-600 dark:text-slate-300">
              <MultiSelect
                clearable
                fullWidth
                className="w-full"
                density={TIGHT}
                showSelectedValues
                label={t('fleet.maintenance.stateFilter')}
                options={[
                  { value: 'open', label: t('fleet.maintenance.stillIn') },
                  { value: 'closed', label: t('fleet.maintenance.leftWorkshop') },
                ]}
                value={state === '' ? [] : [state]}
                onChange={(next) => patch({ state: pickOne(state === '' ? [] : [state], next) })}
              />
            </FilterWithIcon>
          </FilterBar>
        </div>

        {/* The vehicles table — «زى السيارات». */}
        <div
          className={cn(
            DARK_TABLE,
            BOARD_TABLE_FILL,
            // Twelve columns on a laptop: the cells take less room between them so the whole row
            // stays on the screen. The table's floor grows with its columns (`minColumnWidth`), so
            // a phone scrolls the table inside its frame rather than squeezing it.
            'max-[1749px]:[&_tbody_td]:!px-[5px] max-[1749px]:[&_thead_th]:!px-[5px]',
            // «زى السيارات ما بين العواميد خط»: the vehicles table's faint line between the columns,
            // drawn by `DARK_TABLE` — nothing here takes it off any more.
            // «عاوز اشيل الخط الbold يكون عادى بس حجم الخط ميقلش»: every value in the normal
            // weight, at the size it had — see `PLAIN_CELLS`.
            "[&_td]:[font-family:'Cairo',ui-sans-serif,sans-serif]",
            PLAIN_CELLS,
            // «عاوز الخط بتاع شاشه الصيانه والعدادات زى شاشة انذار الصيانه فى كل العواميد فى
            // الشاشتين»: the alarms board's type on every column — see `ALARMS_TYPE`. Its sizes
            // only: the laptop's tighter room between the columns above still holds.
            ALARMS_TYPE,
            CLOSED_ROW,
          )}
        >
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(visit) => visit.id}
            loading={isLoading}
            error={isError ? error : undefined}
            onRetry={() => void refetch()}
            sort={sorts}
            onSortChange={changeSort}
            // A closed visit reads green across the whole row. The colour is a SECOND signal only:
            // the exit cell says «خرجت من الورشة» in words, so the state survives a reader who
            // cannot separate the two tints.
            rowClassName={(visit) =>
              visit.outDate === null ? undefined : 'bg-emerald-50/70 dark:bg-emerald-950/30'
            }
            // The same fact as a hook, so the board's table keeps the green under its own hover —
            // see `CLOSED_ROW`.
            rowProps={(visit) =>
              ({ 'data-closed': visit.outDate === null ? 'false' : 'true' }) as never
            }
            minColumnWidth={4}
            stickyHead
          />
        </div>
        {data !== undefined && data.meta.totalItems > 0 && (
          <FleetPager
            meta={data.meta}
            onPageChange={(p) => patch({ page: String(p) }, false)}
            onPageSizeChange={(size) => patch({ size: String(size), page: null }, false)}
          />
        )}
      </div>

      <CheckInDialog
        open={checkInOpen}
        onClose={() => setCheckInOpen(false)}
        // Carried over from the filter, but only when it names ONE car: with several selected
        // there is no single answer to preselect, and guessing one would be worse than asking.
        initialVehicleCode={vehicleCodes.length === 1 ? (vehicleCodes[0] ?? '') : ''}
      />
      <CheckOutDialog
        open={checkingOut !== null}
        onClose={() => setCheckingOut(null)}
        visit={checkingOut}
      />
      <MaintenanceEditDialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        visit={editing}
      />
      <Dialog
        open={reopening !== null}
        onClose={() => setReopening(null)}
        title={t('fleet.maintenance.reopenTitle')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setReopening(null)}>
              {t('common.cancel')}
            </Button>
            <Button loading={reopen.isPending} onClick={() => void confirmReopen()}>
              {t('fleet.maintenance.reopen')}
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {t('fleet.maintenance.reopenBody')}
        </p>
      </Dialog>
      <Dialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={t('fleet.maintenance.deleteTitle')}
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
          {t('fleet.maintenance.deleteBody')}
        </p>
      </Dialog>
    </PageContainer>
  );
};
