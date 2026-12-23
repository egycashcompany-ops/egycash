// Odometer log (FW-6, legacy /cars_log): the continuity chain as the server tells it.
//
// Every number in this table is a SERVER fact. The closing reading of a day IS the opening
// reading of the next — one physical reading stored on two rows (§4.3) — so `inReading` and `km`
// are derived backend-side and an unclosed day shows as the open period rather than a guess. The
// maintenance figure is derived too: distance since the last alarm-counting service, coloured by
// thresholds that live in Fleet Settings, never here.
//
// Filtering is server-side throughout, including the two questions the odometer collection cannot
// answer by itself: vehicle CODES resolve against the registry, and a driver NAME is HR's fact
// resolved through HR's own endpoint first (the same two-step join the drivers registry uses).
// Nothing is filtered out of a fetched page.
//
// «إضافة بيان الفرع فى شاشة العدادات + الفلتر» (owner 2026-12-08): «الفرع» is the CAR's branch
// today, joined onto every row by the server as on «الصيانة» — a column right after «السيارة»
// (plain text, no arrow), a filter on the bar right after the car filter (for a reader with more
// than one branch to choose between — fleet A7), and a column of the Excel file right after the
// car code. A car that moved shows its old readings under its new branch, the same branch the
// filter matches.
import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import {
  FLEET_ALARM_LEVELS,
  type FleetMaintenanceAlarmDto,
  type FleetOdometerLogDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Can, useCan } from '../../../platform/rbac/Can';
import { PageContainer } from '../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { BOARD_FRAME, BOARD_TABLE_FILL } from '../components/board-scroll';
import { fetchFilteredRows, filtersOnly, saveSheet } from '../lib/fleet-sheet';
import { fetchEmployeeNames, personCell } from '../lib/fleet-people';
import * as fleetApi from '../api/fleet-api';
import { EmptyState } from '../../../shared/ui/states/EmptyState';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { VehicleCodeFilter } from '../components/VehicleCodeFilter';
import { FleetPager } from '../components/FleetPager';
import { Button } from '../../../shared/ui/Button';
import { Badge } from '../../../shared/ui/Badge';
import { Input } from '../../../shared/ui/form';
import { ACTION_GROUP, actionTone } from '../components/row-actions-look';
import { SquarePenIcon, Trash2Icon } from '../components/row-action-icons';
import { Dialog } from '../../../shared/ui/Dialog';
import { Spinner } from '../../../shared/ui/Spinner';
import { toast } from '../../../shared/ui/toast/toast-store';
import { errorMessage } from '../../../shared/lib/errors';
import { pluralKey } from '../../../shared/lib/plural';
import { latinDate, latinNumber } from '../lib/fleet-figures';
import { useDeleteOdometer, useMaintenanceAlarms, useOdometerLogs } from '../api/fleet-queries';
import { cn } from '../../../shared/lib/cn';
import { DARK_FILTER_BAR } from '../components/dark-filter-bar';
import { FILTER_ICON, FilterWithIcon } from '../components/FilterWithIcon';
import { BoardIcon, NUM, PATH, ymd } from '../components/FuelCardBoard';
import { DARK_TABLE } from './VehiclesListPage';
import { ALARMS_CODE_TYPE, ALARMS_TYPE } from './MaintenanceAlarmsPage';
import { alarmCellTint } from '../components/AlarmBadge';
import { RegistryDriverPicker } from '../components/RegistryDriverPicker';
import { dateBoundPatch, odometerRange, widerRange } from '../lib/odometer-range';
import { DriverCell } from '../components/DriverPerson';
import { RecordOdometerDialog } from '../components/RecordOdometerDialog';
import { CorrectOdometerDialog } from '../components/CorrectOdometerDialog';
import { chosenSorts, clickSort, readSorts, sortQuery, writeSorts } from '../lib/table-sort';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { AlarmReasonCell, NotActiveCell } from '../components/AlarmReasonCell';
import { NewestGapCell, RowGapCell } from '../components/AlarmFigureCell';
import { VehicleHoverCode } from '../components/VehicleHoverCard';
import { newestRows, reasonRows, sheetGapOf } from '../lib/alarm-reason-rows';
import { readList, writeList } from '../../../shared/lib/list-param';
import { CatalogMultiSelect } from '../components/CatalogMultiSelect';
import { VehicleSetChip } from '../components/VehicleSetChip';
import { BranchFilterSelect } from '../../hr/recruitment/shared/BranchFilterSelect';
import { useFleetBranchFilter } from '../lib/use-reader-branches';
import { useBranchNames } from '../../organization/shared/references';
import { localized } from '../../../shared/lib/format';
import {
  CLEAR_VEHICLE_SET,
  hasVehicleSet,
  useVehicleTypeOptions,
  vehicleSetReaders,
  vehicleSetQuery,
} from '../lib/vehicle-set-params';
import { useOdometerSummary } from '../api/odometer-summary-queries';
import {
  listComputesAlarms,
  odometerRequests,
  summaryComputesAlarms,
} from '../lib/odometer-requests';

/**
 * Remembered across visits: this screen's filters and view preferences. `page` is derived, never kept.
 *
 * `period` is NOT kept, on purpose. It arrives on the vehicle profile's link (the car's whole
 * history, see `WHOLE_HISTORY`), and the link itself carries it every time it is followed. Kept, it
 * would reopen the next bare visit from the sidebar on the whole history — of the remembered car,
 * or of every car if the reader had cleared it — instead of this month: the profile's question
 * answered again on a screen nobody opened for it.
 */
const REMEMBERED_FILTERS = [
  'alerts',
  'branch',
  'drv',
  'from',
  'operation',
  'to',
  'type',
  'vehicleCodes',
  'notes',
  'size',
  'sort',
] as const;

const DEFAULT_PAGE_SIZE = 25;

/** Every filter is `density="tight"`, as on the vehicles and drivers boards. */
const TIGHT = 'tight' as const;

/** The boards' toolbar pill (Excel), from the drivers screen. */
const PILL_BUTTON =
  'inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-semibold text-slate-800 transition active:scale-95 disabled:opacity-50 sm:gap-1.5 sm:px-2.5 sm:py-1.5 sm:text-xs dark:text-slate-200';

/** The vehicles board's add button — the purple gradient, for the one thing this screen creates. */
const ADD_BUTTON =
  'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-gradient-to-r from-brand-700 to-brand-500 px-2 py-1.5 text-[11px] font-black text-white shadow-md shadow-brand-700/30 transition hover:from-brand-600 hover:to-brand-400 sm:gap-1.5 sm:px-3.5 sm:py-2 sm:text-xs active:scale-95';

/**
 * The order this screen opens in, before the reader has asked for one.
 *
 * Named, because it is used twice and the two must agree: the table is DRAWN in it, and a
 * first click REPLACES it rather than joining it — see `clickSort`.
 */
const DEFAULT_SORT = 'date:desc';

/**
 * «تحسين شكل البيانات فى جداول العدادات»: a figure in the table as the vehicles and drivers boards
 * write one — Latin digits grouped with a comma, «150,250», never the Arabic-Indic digits whose
 * light separator reads as one long number. A counter is read against the car's own dial, which
 * is written in Latin digits. The count over the table, the dialogs and the Excel dates are Latin
 * too, through `lib/fleet-figures` — every figure in Fleet, in Arabic as in English (owner,
 * 2026-11-23: «اى ارقام خليها بالانجلش حتى لو عربى»).
 */
const LATIN = new Intl.NumberFormat('en-US');

/** The boards' figure: monospace, tabular, left to right, never broken over two lines. */
const FIGURE = cn('whitespace-nowrap', NUM);

/** An empty cell, as the boards draw one. */
const DASH = <span className="text-slate-400">—</span>;

/**
 * The address bar, less an order by the EVENING driver. «شاشه عدادات السيارات خلى الاسامى زى
 * الصيانه» stacked the two shifts in one column, and that driver's arrow went with its own; the
 * sort is one of the remembered filters, so kept, it would order the board by a column no header
 * shows, with no arrow to turn it off. The rest of the order stands — the maintenance board's
 * `withoutExitDriverOrder`, for this board's second seat.
 */
const withoutEveningDriverOrder = (sp: URLSearchParams): URLSearchParams => {
  const sorts = chosenSorts(sp.get('sort'));
  if (!sorts.some((entry) => entry.by === 'driver2Name')) return sp;
  const next = new URLSearchParams(sp);
  const kept = writeSorts(sorts.filter((entry) => entry.by !== 'driver2Name'));
  if (kept === null) next.delete('sort');
  else next.set('sort', kept);
  return next;
};

export const OdometerPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [urlSp, setSp] = useSearchParams();
  // True on the arrival pass that is about to put the remembered view back: nothing is asked of the
  // server until it has (`odometerRequests`), so the first request is the view the reader sees.
  const restoring = useRememberedFilters([urlSp, setSp], REMEMBERED_FILTERS);
  // Read through `withoutEveningDriverOrder`; the next change the reader makes writes it back clean.
  const sp = useMemo(() => withoutEveningDriverOrder(urlSp), [urlSp]);
  // The shared query cache, for the export's driver names — see `driverNames` below.
  const queryClient = useQueryClient();

  const vehicleCodes = (sp.get('vehicleCodes') ?? '').split(',').filter((c) => c !== '');
  // What the URL asks for, and what is actually sent. They differ only on arrival: with neither
  // bound given the request is narrowed to the CURRENT MONTH rather than the whole history, and
  // the two date boxes show that month so the reader can see which days they are looking at.
  // The exception is `period=all` — the vehicle profile's «العدادات» row, «تاريخ العربيه كله»: no
  // bound is sent and both boxes stay EMPTY, because no date was chosen.
  // `now` is read once per mount — a value that changed every render would rebuild the request.
  const now = useMemo(() => new Date(), []);
  const range = odometerRange(
    { from: sp.get('from') ?? '', to: sp.get('to') ?? '', period: sp.get('period') ?? '' },
    now,
  );
  const from = range.from;
  const to = range.to;
  // WHO, as ids picked off the drivers registry — not as a string HR has to search for.
  // `drv` is the drivers screen's own parameter name, so a filtered link reads the same on both.
  const drivers = (sp.get('drv') ?? '').split(',').filter((id) => id !== '');
  const alerts = (sp.get('alerts') ?? '').split(',').filter((a) => a !== '');
  const notes = sp.get('notes') ?? '';
  // The cars a dashboard figure was counted over — «النوع» · «التشغيل» · «الفرع» — resolved by the
  // server against the registry (deleted cars included), so the readings here are the ones it counted.
  // «الفرع» offers the reader's own branches only and is not drawn for one; a pick outside them
  // (a remembered filter, an old link) is dropped, so the board reads the reach (fleet A7).
  const branchFilter = useFleetBranchFilter(readList(sp, 'branch'), 'fleetOdometer.view');
  const vehicleSet = {
    typeIds: readList(sp, 'type'),
    operationIds: readList(sp, 'operation'),
    branchIds: branchFilter.branchIds,
  };
  const narrowedToSet = hasVehicleSet(vehicleSet);
  // «الفرع» is on the bar for a reader with a choice; «النوع» and «التشغيل» only while a link
  // narrows by THEM — so picking a branch neither pops two empty controls nor asks for the types
  // list.
  const narrowedByKind = vehicleSet.typeIds.length > 0 || vehicleSet.operationIds.length > 0;
  // The types list and the operations catalog are their own endpoints' (TYPE_READERS /
  // OPERATION_READERS), not this screen's guard: never asked for without them.
  const sets = vehicleSetReaders(can);
  const typeOptions = useVehicleTypeOptions(narrowedByKind && sets.types);
  // «الفرع» — the CAR's branch, by the id the server joins onto the row. Named from the list that
  // also names INACTIVE branches: a car keeps the branch it was given after that branch is closed,
  // and the active list alone would print a dash for a car that has one.
  const branches = useBranchNames();
  const branchName = useMemo(() => {
    const map = new Map<string, string>();
    for (const branch of branches.data ?? []) map.set(branch.id, localized(branch.name, locale));
    return map;
  }, [branches.data, locale]);
  /** The car's branch by name; `undefined` for a car with none, an old-book row, an unknown id. */
  const carBranch = (log: FleetOdometerLogDto): string | undefined =>
    log.branchId == null ? undefined : branchName.get(log.branchId);
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;
  /**
   * The columns this table is sorted by, in the order the reader clicked them —
   * «انا عاوز اقدر اعمل الاتنين مع بعض». One parameter carries the whole order; `date:desc`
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
  // The defaulted month is not an "active filter": it is where the page starts, so the reset
  // affordance stays off until the reader has actually narrowed something. The whole history
  // (`period=all`) IS one — not the default — and the reset takes the page back to the month.
  const hasActiveFilters =
    vehicleCodes.length > 0 ||
    !range.defaulted ||
    drivers.length > 0 ||
    alerts.length > 0 ||
    notes !== '' ||
    narrowedToSet;

  // NO HR SEARCH STEP ANY MORE.
  //
  // The filter used to be a text box: whatever was typed went to HR as one `search`, and the ids
  // that came back narrowed this table. That is three failure modes the reader had to be told
  // about — HR still answering, HR matching more than one page, HR refusing — and each needed its
  // own banner above the grid. It also searched the WHOLE payroll, so a reader could type an
  // accountant's name and get an empty odometer with the bar insisting a driver was selected.
  //
  // Picking from the drivers REGISTRY removes all of it. The ids are already ids, so there is
  // nothing to resolve before the table can be asked; and everyone offered holds a seat that
  // requires a driving test, so every offer is a driver this table could actually show.
  // The picker reads FLEET's roster now — see the workshop register beside this one.
  const mayFilterByDriver = can('fleetDriver.view');

  /** WHAT THE READER IS LOOKING AT — the filters, and only the filters. */
  const filters = useMemo(
    () => ({
      vehicleCodes: vehicleCodes.length > 0 ? vehicleCodes : undefined,
      from: from || undefined,
      to: to || undefined,
      alerts: alerts.length > 0 ? alerts : undefined,
      driverEmployeeIds: drivers.length > 0 ? drivers : undefined,
      notes: notes || undefined,
      ...vehicleSetQuery(vehicleSet),
    }),
    [paramsKey],
  );
  const params = useMemo(
    () => ({ ...filters, page, pageSize, ...sortQuery(sorts) }),
    [filters, page, pageSize, sorts],
  );
  // ONE projection per view: which of the three requests are sent, and which one computes the
  // whole fleet's alarm projection — the list when the view orders or filters by the alarm (it then
  // hands back what this screen needs of it), `/alarms` otherwise. See `odometerRequests`.
  const view = { alerts, sorts };
  // Under an alarm filter the list also hands back the total — on the first page of the view, not
  // on every page after it (`asksForTotal`).
  const { data, isLoading, isError, error, refetch, isPlaceholderData } = useOdometerLogs(
    params,
    !restoring,
    summaryComputesAlarms(view) ? filters : undefined,
  );
  const answered =
    data === undefined || isPlaceholderData
      ? null
      : {
          alarms: data.alarms !== undefined,
          summary: data.summary !== undefined || !data.askedTotal,
        };
  const send = odometerRequests({ restoring, view, list: answered });
  const rows = data?.items ?? [];
  // «إجمالي الكيلومترات» over the SAME filters, every matching row — not the page (R-14). Under an
  // alarm filter the list hands it back with the first page of the view and files it under the
  // total's own key, so the key holds the newest one whichever page brought it.
  const summaryQuery = useOdometerSummary(filters, send.summary);
  const summaryData = summaryComputesAlarms(view)
    ? (summaryQuery.data ?? data?.summary)
    : summaryQuery.data;

  /**
   * THE MONTH IS THE REASON THE TABLE IS EMPTY — say so, and offer the way out.
   *
   * Opening the screen narrows the request to the current month (`odometerRange`), which is right:
   * the log grows one row per vehicle per day it runs, and "no date filter" would be a request for
   * the whole history. But on a fleet whose last reading was filed in a previous month it means
   * the reader lands on an empty grid under a bar that shows no active filter, and nothing on the
   * screen says the range is why. «خليه زى ما هو وضيف رسالة وزرار» — the default stays exactly as
   * it was, and the empty cell explains itself instead.
   *
   * Only when the month is ACTUALLY the reason: the range must be the defaulted one, and no other
   * filter may be narrowing the question. With a car or a driver or an alarm level picked, the
   * honest answer is the generic «no results» — widening the dates would not necessarily find
   * anything, and a button promising it would be a guess. On the whole history (`period=all`) the
   * range is never the defaulted one: there is nothing wider to offer, and the button's twelve
   * months would NARROW the question.
   */
  const monthIsTheReason =
    range.defaulted &&
    vehicleCodes.length === 0 &&
    drivers.length === 0 &&
    alerts.length === 0 &&
    !narrowedToSet;
  const wider = widerRange(now);
  const emptyMonth = (
    <EmptyState
      title={t('fleet.odometer.emptyMonth.title')}
      description={t('fleet.odometer.emptyMonth.description')}
      action={
        <Button
          size="sm"
          variant="secondary"
          onClick={() => patch({ from: wider.from, to: wider.to })}
        >
          {t('fleet.odometer.emptyMonth.action')}
        </Button>
      }
    />
  );

  // The vehicle CODE arrives on the row (`vehicleCode`), resolved server-side. It used to be
  // joined here from one page of the registry, which silently bounded the answer at
  // `MAX_PAGE_SIZE` vehicles: every car past that page printed a dash instead of its code.

  // The maintenance figure, per vehicle, from the SAME derived projection the alarms board reads.
  // One call for the whole page; the join here is display only — the level filter is server-side.
  // The whole row is kept: a car the projection refused carries its reason and its facts with it.
  // When the view orders or filters by the alarm, the list's own answer carries the rows of the
  // cars on its page; otherwise `/alarms` is asked once and kept while the reader pages.
  const alarmsQuery = useMaintenanceAlarms(send.alarms);
  const carriedAlarms = listComputesAlarms(view) ? data?.alarms : undefined;
  const alarmRows = carriedAlarms ?? alarmsQuery.data;
  const alarmsAnswered = carriedAlarms !== undefined || alarmsQuery.isSuccess;
  const alarmByVehicle = useMemo(() => {
    const map = new Map<string, FleetMaintenanceAlarmDto>();
    for (const alarm of alarmRows ?? []) map.set(alarm.vehicleId, alarm);
    return map;
  }, [alarmRows]);
  // «بدل «—» يظهر السبب في سطر آخر قراءة لكل عربية»: the ONE row per car that says why it has no
  // figure — the row of its latest reading, as the server names it (`reasonRows`). Only once the
  // projection has ANSWERED: while it loads, every car would read as absent from it.
  const reasons = useMemo(
    () => reasonRows(rows, alarmByVehicle, alarmsAnswered),
    [rows, alarmByVehicle, alarmsAnswered],
  );
  // «مش بيزود على فارق الصيانه»: what is about the car NOW — its figure today, its level, what is
  // left of the interval, «كيف حُسب الفارق» — is said once, on the car's NEWEST row on this page;
  // every other row shows the gap at its own reading (`serviceGapKm`), so the column grows day by
  // day as the car runs.
  const newestRowOf = useMemo(() => newestRows(rows), [rows]);

  const [recordOpen, setRecordOpen] = useState(false);
  // «تسجيل قراءة» from a reason's link opens the dialog on that car; let go when it closes.
  const [recordCode, setRecordCode] = useState<string | null>(null);
  const [correcting, setCorrecting] = useState<FleetOdometerLogDto | null>(null);
  // «عاوز اقدر امسح قراءه» — the reading asked about, until it is confirmed or let go.
  const [deleting, setDeleting] = useState<FleetOdometerLogDto | null>(null);
  const remove = useDeleteOdometer();
  const confirmDelete = async (): Promise<void> => {
    if (deleting === null) return;
    await remove.mutateAsync(deleting.id);
    toast.success(t('fleet.odometer.deleted'));
    setDeleting(null);
  };

  /**
   * THE DRIVERS' NAMES FOR A WHOLE EXPORT, through the very cache the table's cells fill.
   *
   * A driver column on screen is a `DriverCell`, and for an employee-backed row that is an HR
   * read: `driver1Name` is set only where HR has no employee for the spelling, so the register
   * itself carries an ID and nothing else for everyone still on the payroll. The export cannot
   * call the cell's hook — it runs in a callback, over rows that were never rendered — so it asks
   * for the same records by the SAME query key, fetcher and staleTime `useEmployeeRecord` uses.
   * That is not a second cache and not a second map: a name a cell already fetched is served from
   * the entry that cell filled, and a name fetched here makes the next cell free.
   *
   * ONE request, whatever the filter matched — Fleet's people are one list, and it is the very
   * list the cells read. Its own gate is inside `fetchEmployeeNames`: a reader who may not see the
   * roster gets an empty map, which is the same degradation the cells make rather than a failed
   * export.
   */
  const driverNames = async (logs: readonly FleetOdometerLogDto[]): Promise<Map<string, string>> =>
    fetchEmployeeNames(
      queryClient,
      logs
        .flatMap((log) => [log.driver1EmployeeId, log.driver2EmployeeId])
        .filter((id): id is string => id !== null),
    );

  /**
   * «للشاشات دى اعملى اكسلات هتاخد اللى الفلتر عامله بس · ومفيش امضاءات».
   *
   * THE FILTER'S WHOLE ANSWER, not the page's. `params` carries the reader's filters, their sort
   * AND their page; `filtersOnly` drops the last of the three and `fetchFilteredRows` walks every
   * page, so a reader who narrows to a month of three hundred readings gets three hundred rows
   * rather than the twenty-five in front of them. A file that is silently short is the worst kind
   * of wrong, because it looks complete. The sort rides along untouched: the file opens in the
   * order the reader is looking at, which is the order they will look for a row in.
   *
   * TWO CELLS ARE SPLIT, because a spreadsheet cell cannot stack a value and a badge. The
   * maintenance cell shows the distance since the last counting service AND the alarm level it
   * has reached; each takes a column — and each row says what the screen's row says
   * (`sheetGapOf`): the gap at its own reading, and the car's figure now with its level on the
   * car's newest row in the file only («مش بيزود على فارق الصيانه» must not come back in the file). The reading columns keep their WORDS — «بدون قراءة» and the
   * open period are facts about the day, not blanks, and the column says so exactly as the table
   * does. Every genuine number goes in as a number, so the sheet stays summable; nothing here is
   * money, so there are no money columns. The row's correct action is a control, so it is left out.
   */
  const exportSheet = async (): Promise<void> => {
    // The figures the file prints, by car: the screen's — and, in a view ordered or filtered by the
    // alarm, what each page of the walk hands back for its own cars, since the screen holds only
    // the cars of the page in front of it.
    const sheetAlarms = new Map(alarmByVehicle);
    const all = await fetchFilteredRows(async (pageNo, size) => {
      const answer = await fleetApi.listOdometerLogs({
        ...filtersOnly(params),
        page: pageNo,
        pageSize: size,
      });
      for (const alarm of answer.alarms ?? []) sheetAlarms.set(alarm.vehicleId, alarm);
      return answer;
    });
    const names = await driverNames(all);
    const newestOf = newestRows(all);
    saveSheet({
      name: t('fleet.nav.odometer'),
      serialHeader: t('fleet.violations.report.serial'),
      header: [
        t('fleet.odometer.fields.date'),
        t('fleet.odometer.columns.vehicle'),
        t('fleet.vehicles.columns.branch'),
        t('fleet.odometer.columns.driver1'),
        t('fleet.odometer.columns.driver2'),
        t('fleet.odometer.columns.outReading'),
        t('fleet.odometer.columns.inReading'),
        t('fleet.odometer.columns.km'),
        t('fleet.odometer.columns.notes'),
        t('fleet.odometer.columns.sinceService'),
        t('fleet.odometer.columns.alert'),
      ],
      rows: all.map((log) => {
        // The same split the maintenance column makes, and the same refusal: a car with no rule,
        // no service on file or no registry row prints nothing rather than a computed distance
        // the projection deliberately withheld.
        const gap = sheetGapOf(
          log,
          log.vehicleId === null ? undefined : sheetAlarms.get(log.vehicleId),
          newestOf,
        );
        return [
          latinDate(log.date, locale),
          log.vehicleCode ?? '',
          // The car's branch by name — an empty cell for an old-book row or a car with none.
          carBranch(log) ?? '',
          personCell(log.driver1EmployeeId, log.driver1Name, names),
          personCell(log.driver2EmployeeId, log.driver2Name, names),
          log.outReading ?? t('fleet.odometer.noReading'),
          // A day nobody wrote a counter down for closes nothing, so it is not the open period
          // either — the column is empty there, as the table's dash is.
          log.outReading === null ? '' : (log.inReading ?? t('fleet.odometer.openPeriod')),
          log.km ?? '',
          log.notes ?? '',
          gap.km ?? '',
          gap.level === null
            ? ''
            : gap.level === 'none'
              ? t('fleet.vehicle.alarmNone')
              : t(`fleet.dashboard.level.${gap.level}`),
        ];
      }),
    });
  };
  /**
   * The toolbar's «Excel», as `ExportSheetButton` ran it: one file at a time, a spinner while the
   * rows are gathered, and a failure NAMED rather than swallowed — a button that silently does
   * nothing is read as broken, and the reader's next move is to press it again.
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

  /**
   * «2026/09/01» or «150,250»: one figure on the row, in the boards' figure — see `FIGURE`. An
   * empty cell is `DASH`, and a reading that is a STATE («بدون قراءة», the open period) keeps its
   * badge; neither comes through here.
   */
  const figure = (text: string): JSX.Element => (
    <span dir="ltr" className={FIGURE}>
      {text}
    </span>
  );

  // «تحسين شكل البيانات»: the drivers board's table — every value and header CENTRED, a date year
  // first with slashes, every figure in Latin digits with a comma, the car's code bold, an empty
  // cell a grey dash, and the two shifts' drivers as the maintenance board draws its two legs.
  // The row's actions stay at its end.
  const columns: Column<FleetOdometerLogDto>[] = [
    {
      key: 'date',
      align: 'center',
      header: t('fleet.odometer.fields.date'),
      sortable: true,
      render: (log) => figure(ymd(log.date)),
    },
    {
      key: 'vehicle',
      align: 'center',
      header: t('fleet.odometer.columns.vehicle'),
      // Ordered by the car's CODE, which the server joins in from the registry before it cuts the
      // page — the register is paged, so ordering the rows in hand would sort twenty-five
      // readings out of thousands and call it the register's order.
      sortable: true,
      sortKey: 'vehicleCode',
      // A SERVER fact on the row, like every other number in this table. `null` only when the
      // vehicle no longer exists at all — a scrapped one keeps its code.
      render: (log) =>
        log.vehicleCode === null ? (
          DASH
        ) : (
          // A size over the row, as the alarms board writes the car's code. The same element is
          // the car card's trigger — the car the reading is LINKED to; a row from the old book
          // (`vehicleId` null) keeps its code and gets no card.
          <VehicleHoverCode
            vehicleId={log.vehicleId}
            code={log.vehicleCode}
            dir="ltr"
            className={cn('font-bold', FIGURE, ALARMS_CODE_TYPE)}
          />
        ),
    },
    // «إضافة بيان الفرع فى شاشة العدادات» — the CAR's branch today (`vehicle.branchId`, joined by
    // the server like the code), right after the car and drawn exactly as «الصيانة» draws it: plain
    // text, a dash for an old-book row or a car with none. No arrow: the server would have to join
    // the branch for the whole register before cutting the page.
    {
      key: 'branch',
      align: 'center',
      header: t('fleet.vehicles.columns.branch'),
      render: (log) => {
        const name = carBranch(log);
        return name === undefined ? DASH : <span>{name}</span>;
      },
    },
    // ONE COLUMN, THE TWO SHIFTS ONE UNDER THE OTHER — «شاشه عدادات السيارات خلى الاسامى زى
    // الصيانه». A reversal of «تفصل الصباحى عن المسائى كل واحد فى عمود», which gave each shift its
    // own column so each could take an arrow; the maintenance board stacked its two legs since,
    // and this board now reads the same: the morning driver on top, the evening driver under it.
    //
    // ONE ARROW, ON THE MORNING DRIVER. The shared table puts one arrow on a header, so the column
    // orders the whole register by `driver1Name` — the server's join, as before. The evening
    // driver's arrow went with its column, and an order by it that was remembered or linked is
    // let go (`withoutEveningDriverOrder`) rather than sorting the board by a column nobody sees.
    //
    // As on the maintenance board: no word before a name — the header names the order, and each
    // shift keeps its TONE (morning amber, evening indigo, as they always were); each driver by the
    // WHOLE name, wrapped rather than cut, no code on the row (it is on hover). An empty shift is a
    // dash; a name from the old books that the roster never had stays grey. The Excel file keeps
    // the two columns: a sheet filters and sorts each shift on its own.
    {
      key: 'drivers',
      align: 'center',
      header: t('fleet.odometer.columns.shiftDrivers'),
      sortable: true,
      sortKey: 'driver1Name',
      render: (log) => (
        <span className="inline-flex flex-col items-center gap-1.5">
          <DriverCell
            employeeId={log.driver1EmployeeId}
            name={log.driver1Name}
            nameClassName="text-amber-700 dark:text-amber-300"
            look="name"
          />
          <DriverCell
            employeeId={log.driver2EmployeeId}
            name={log.driver2Name}
            nameClassName="text-indigo-700 dark:text-indigo-300"
            look="name"
          />
        </span>
      ),
    },
    {
      key: 'outReading',
      header: t('fleet.odometer.columns.outReading'),
      sortable: true,
      align: 'center',
      // A DAY RECORDED WITH NO READING says so, in words. A dash would read as "nothing here" in
      // a column where every other row carries a number, and the reader would take the day for a
      // gap in the log rather than for what it is: a day somebody recorded, with a counter nobody
      // wrote down. It is also why the two reading columns cannot simply be blank — «بدون قراءة»
      // is the fact, and the alarm counts it.
      render: (log) =>
        log.outReading === null ? (
          // The alarms board's pill size, so the state reads as large as the figures around it.
          <Badge tone="neutral" size="lg">
            {t('fleet.odometer.noReading')}
          </Badge>
        ) : (
          figure(LATIN.format(log.outReading))
        ),
    },
    {
      key: 'inReading',
      header: t('fleet.odometer.columns.inReading'),
      align: 'center',
      // Such a row closes nothing, so it is NOT the open period either — the badge here means
      // "waiting for the next reading", and this row is not waiting for anything.
      render: (log) =>
        log.outReading === null ? (
          DASH
        ) : log.inReading === null ? (
          <Badge tone="info" size="lg">
            {t('fleet.odometer.openPeriod')}
          </Badge>
        ) : (
          figure(LATIN.format(log.inReading))
        ),
    },
    {
      key: 'km',
      header: t('fleet.odometer.columns.km'),
      align: 'center',
      render: (log) => (log.km === null ? DASH : figure(LATIN.format(log.km))),
    },
    {
      key: 'notes',
      align: 'center',
      // The one free-text column, and a table column is sized by its content: a note carrying an
      // unbroken run of characters — a pasted reference, a URL — has no break point to wrap at, so
      // the column grows to fit it and pushes the columns after it off the screen. A bounded box
      // that is allowed to break inside a word gives the run somewhere to wrap, and keeps the
      // maintenance figure and the row's actions where the reader left them.
      header: t('fleet.odometer.columns.notes'),
      // `whitespace-normal`: the boards' table keeps its cells on one line, and a note that may
      // not wrap would spill over the columns beside it however bounded its box. `mx-auto`: a
      // block ignores the cell's centring, so the box itself is centred.
      render: (log) =>
        log.notes === null ? (
          DASH
        ) : (
          <span className="mx-auto block max-w-xs whitespace-normal break-words">{log.notes}</span>
        ),
    },
    {
      key: 'maintenance',
      align: 'center',
      header: t('fleet.odometer.columns.sinceService'),
      // Ordered by the CAR's figure, computed for the fleet and handed to the query — see
      // `alarm-sort.ts`. A car the projection has no answer for sorts with the other blanks.
      sortable: true,
      sortKey: 'alarmSinceService',
      render: (log) => {
        // A car the projection refused (no rule, no service on file, numbers that do not
        // compare), or one it leaves out because it is not active: the reason, said ONCE per car
        // on its newest row here (`reasonRows`) — a fact about the VEHICLE, and rows here are
        // READINGS, so a sentence down all of them would read as several problems instead of one.
        const said = reasons.get(log.id);
        if (said?.kind === 'alarm') {
          return (
            <AlarmReasonCell
              alarm={said.alarm}
              reason={said.reason}
              onRecord={(code) => {
                setRecordCode(code);
                setRecordOpen(true);
              }}
            />
          );
        }
        if (said?.kind === 'notActive') {
          return <NotActiveCell vehicleId={said.vehicleId} code={said.code} />;
        }
        const alarm = log.vehicleId === null ? undefined : alarmByVehicle.get(log.vehicleId);
        if (
          alarm !== undefined &&
          alarm.sinceServiceKm !== null &&
          log.vehicleId !== null &&
          newestRowOf.get(log.vehicleId) === log.id
        ) {
          return (
            <NewestGapCell
              alarm={alarm}
              // The chip is on the figure, NOT on the row: a row here is one READING, and a car
              // has many — tinting them all would show five alarms for one car. It wears the
              // alarms board's level badge paint («عاوز التصميم دا», 2026-12-14): `alarmCellTint`.
              tint={alarmCellTint(alarm.level)}
            />
          );
        }
        // Every other reading: the gap AT THAT READING, as the server measured it — «—» before
        // any service and on a day without a reading. Never a distance the projection withheld:
        // the server leaves this null for a car it refuses or does not cover.
        return <RowGapCell km={log.serviceGapKm} />;
      },
    },
    ...(can('fleetOdometer.correct') || can('fleetOdometer.delete')
      ? [
          {
            key: 'actions',
            header: t('fleet.vehicles.columns.actions'),
            align: 'center',
            render: (log: FleetOdometerLogDto) => (
              // «اعملى الالوان دى»: the pen and the bin in the owner's box (`row-actions-look`).
              <span className={ACTION_GROUP} data-row-actions="odometer">
                {/* A row the old book kept for a car the registry does not have is on no car's
                    chain, and the server refuses to correct it — so it is not offered. */}
                {can('fleetOdometer.correct') && log.vehicleId !== null && (
                  <button
                    type="button"
                    className={actionTone('edit')}
                    aria-label={t('fleet.odometer.correct')}
                    title={t('fleet.odometer.correct')}
                    onClick={() => setCorrecting(log)}
                  >
                    <SquarePenIcon className="h-4 w-4" />
                  </button>
                )}
                {can('fleetOdometer.delete') && (
                  <button
                    type="button"
                    data-odometer-delete={log.id}
                    className={actionTone('delete')}
                    aria-label={t('common.delete')}
                    title={t('common.delete')}
                    onClick={() => setDeleting(log)}
                  >
                    <Trash2Icon className="h-4 w-4" />
                  </button>
                )}
              </span>
            ),
          } satisfies Column<FleetOdometerLogDto>,
        ]
      : []),
  ];

  /**
   * One date BOUND, in the boards' dark bar: the calendar icon inside the box, as every filter on
   * the vehicles board carries its icon.
   *
   * A date input ignores `placeholder` in every browser and paints its own `yyyy/mm/dd` hint
   * instead, and on this screen both bounds hold a date (the defaulted month) or, on the whole
   * history, are both empty — so the two are identical to look at and a caption is the only thing
   * that can tell them apart. It goes BESIDE the control, inside the `<label>` that owns it, never
   * stacked above it, which is what would put this bar out of step with the label-less filters
   * around it and cost the row its height.
   *
   * Picking a date lets go of `period=all` (`dateBoundPatch`): the reader has chosen days, and the
   * chosen days are the question now — clearing that date again goes back to the month, not to
   * the whole history.
   *
   * `dir="ltr"` keeps the date reading left-to-right on an Arabic page. The width lives on the
   * wrapper: `Input` is `w-full` at its base and `cn` does not merge Tailwind classes, so a `w-*`
   * passed to it would only compete with that. A date needs about ten characters and no more —
   * until the bar shares its row on a computer, where the box fills its share beside its caption.
   */
  const dateBound = (
    id: string,
    labelKey: string,
    value: string,
    param: 'from' | 'to',
  ): JSX.Element => (
    <label className="flex shrink-0 items-center gap-1.5 text-xs font-bold text-slate-500 dark:text-slate-400">
      <span className="whitespace-nowrap">{t(labelKey)}</span>
      <span className="w-36 lg:flex-1">
        <FilterWithIcon
          icon={FILTER_ICON.calendar}
          tone="text-cyan-600 dark:text-cyan-400"
          datePicker={{ label: t(labelKey) }}
        >
          <Input
            id={id}
            type="date"
            dir="ltr"
            density={TIGHT}
            aria-label={t(labelKey)}
            title={t(labelKey)}
            value={value}
            onChange={(e) => patch(dateBoundPatch(param, e.target.value))}
            className="dark:[color-scheme:dark]"
          />
        </FilterWithIcon>
      </span>
    </label>
  );

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME}>
        {/* «زى شاشة السيارات و السواقيين»: no page title — the boards open on their toolbar. */}
        <div className="flex items-center justify-between gap-2" data-odometer-toolbar="true">
          {/* How many readings the filter matched, over the WHOLE set — `totalItems`, not the
              page's length, so turning a page never moves it. Nothing is written while the answer
              is in flight: a 0 there would be a claim. Said in the vehicle profile's own words for
              its «العدادات» row — Arabic's five forms («قراءة واحدة · قراءتان · 3 قراءات ·
              11 قراءة»), Latin digits — so the two read the same number the same way. */}
          <span
            role="status"
            data-filtered-count
            title={t('fleet.filters.matchedRows')}
            className="text-sm font-bold text-slate-600 dark:text-slate-300"
          >
            {data?.meta.totalItems === undefined
              ? ''
              : t(pluralKey('fleet.vehicle.count.odometer', locale, data.meta.totalItems), {
                  count: latinNumber(data.meta.totalItems),
                })}
          </span>
          {/* The distance those rows record, and the closed rows left out of it — the server's
              figures over the same filters; nothing is added up from the page. */}
          {summaryData !== undefined && !isError && (
            <span className="me-auto flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-sm font-bold">
              <span
                data-odometer-total
                title={t('fleet.odometer.summary.totalHint')}
                className="text-slate-700 dark:text-slate-200"
              >
                {t('fleet.odometer.summary.total', { km: LATIN.format(summaryData.km) })}
              </span>
              {summaryData.invalidRows > 0 && (
                <span
                  data-odometer-review
                  title={t('fleet.odometer.summary.reviewHint')}
                  className="text-amber-700 dark:text-amber-300"
                >
                  {t('fleet.odometer.summary.review', {
                    count: LATIN.format(summaryData.invalidRows),
                  })}
                </span>
              )}
            </span>
          )}
          <span className="flex shrink-0 items-center gap-1 sm:gap-2">
            {/* NOT OFFERED WHEN THE LIST FAILED. A green button on a screen that has just told
                the reader it has no data reads as a way out of the failure, and the file behind
                it would be empty or short. Disabling is not enough — it still draws. */}
            {!isError && (
              <div className="inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-slate-300 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800/80">
                <button
                  type="button"
                  data-export="odometer"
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
            <Can permission="fleetOdometer.record">
              <button
                type="button"
                data-odometer-record="true"
                onClick={() => setRecordOpen(true)}
                className={ADD_BUTTON}
              >
                <BoardIcon d={PATH.plus} className="h-3.5 w-3.5" width={2.5} />
                {t('fleet.odometer.record')}
              </button>
            </Can>
          </span>
        </div>

        {/* The vehicles board's dark bar: every filter's name written in its box, an icon at its
            start, one row on a computer — the bar shares the row between its filters there. */}
        <div className={cn(DARK_FILTER_BAR, '[&_[role=listbox]]:animate-menu-in')}>
          <FilterBar
            hasActiveFilters={hasActiveFilters}
            onClear={() =>
              patch({
                vehicleCodes: null,
                from: null,
                to: null,
                period: null,
                drv: null,
                alerts: null,
                notes: null,
                ...CLEAR_VEHICLE_SET,
              })
            }
          >
            {/* In the order the question is asked: which cars, in which branch, over which days,
                driven by whom, in what state, saying what. Below a computer's width the bar wraps,
                each filter holding its own width and only the note box taking the leftover. */}

            {/* Several cars at once, picked by the code the registry calls them by — the same code
                the URL carries, so a filtered view is a link somebody else can read. */}
            <FilterWithIcon
              icon={FILTER_ICON.car}
              tone="text-emerald-600 dark:text-emerald-400"
              className="shrink-0"
            >
              <VehicleCodeFilter
                fullWidth
                density={TIGHT}
                value={vehicleCodes}
                onChange={(next) =>
                  patch({ vehicleCodes: next.length === 0 ? null : next.join(',') })
                }
              />
            </FilterWithIcon>
            {/* «الفرع» — on the bar for a reader with a choice, several at once, right after the
                cars, as on «الصيانة». Below a computer's width a fixed width and `shrink-0`, so the note box
                still takes the leftover. `BranchFilterSelect` takes no width of its own, so its
                trigger is sized from here. */}
            {branchFilter.visible && (
              <FilterWithIcon
                icon={FILTER_ICON.branch}
                tone="text-violet-600 dark:text-violet-300"
                className="w-40 shrink-0 [&>div>div:not([role=listbox])]:flex [&>div>div:not([role=listbox])]:w-full [&_button[aria-haspopup]]:w-full [&_button[aria-haspopup]]:justify-between"
              >
                <BranchFilterSelect
                  clearable
                  offered={branchFilter.offered}
                  value={vehicleSet.branchIds}
                  onChange={(ids) => patch({ branch: writeList(ids) })}
                />
              </FilterWithIcon>
            )}
            {/* Either bound alone is a valid question ("from the 1st", "up to the 18th"), and the
                same date in both is one day — the server's `to` covers the whole day it names. */}
            {dateBound('odometer-from', 'fleet.odometer.fromDate', from, 'from')}
            {dateBound('odometer-to', 'fleet.odometer.toDate', to, 'to')}
            {/* WHO, picked off the drivers registry rather than typed. Several at once, because a
                question about a shift is usually a question about more than one person — and the
                same `multiple` the maintenance board's filter takes. The picker is `fullWidth`
                inside a box this row owns, so a long Arabic name does not stretch the row. */}
            {mayFilterByDriver && (
              <FilterWithIcon
                icon={FILTER_ICON.person}
                tone="text-emerald-600 dark:text-emerald-400"
                className="w-56 shrink-0"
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
            <FilterWithIcon
              icon={FILTER_ICON.status}
              tone="text-amber-600 dark:text-amber-400"
              className="shrink-0"
            >
              <MultiSelect
                clearable
                fullWidth
                density={TIGHT}
                showSelectedValues
                label={t('fleet.odometer.columns.alert')}
                options={FLEET_ALARM_LEVELS.map((level) => ({
                  value: level,
                  label:
                    level === 'none'
                      ? t('fleet.vehicle.alarmNone')
                      : t(`fleet.dashboard.level.${level}`),
                }))}
                value={alerts}
                onChange={(next) => patch({ alerts: next.length === 0 ? null : next.join(',') })}
              />
            </FilterWithIcon>
            {/* THE NOTE, SEARCHED — «خلى في انبوت يسمح ان ابحث بالملاحظات». The register already
                SHOWS «ملاحظات» as a column, and a column a reader can see but not search is one
                they scroll past; this log runs to thousands of rows. Below a computer's width it
                takes a SHARE of whatever the row has left rather than a fixed width. */}
            <FilterWithIcon
              icon={PATH.edit}
              tone="text-slate-500 dark:text-slate-400"
              className="min-w-[8rem] flex-1"
            >
              <Input
                aria-label={t('fleet.odometer.columns.notes')}
                placeholder={t('fleet.maintenance.notesFilter')}
                density={TIGHT}
                value={notes}
                onChange={(e) => patch({ notes: e.target.value || null })}
              />
            </FilterWithIcon>
            {/* The type and operation a dashboard link narrowed the readings to — shown only while
                they do, so a remembered one is never a filter with nothing on the bar saying so.
                The same controls the registry (type) and the maintenance screen (operation) use.
                The branch has its own control above (for a reader with a choice). */}
            {narrowedByKind && (
              <>
                {sets.types ? (
                  <div className="min-w-[8rem] flex-1">
                    <MultiSelect
                      clearable
                      fullWidth
                      showSelectedValues
                      chips
                      density={TIGHT}
                      className="w-full"
                      label={t('fleet.vehicles.filters.short.make')}
                      options={typeOptions}
                      value={vehicleSet.typeIds}
                      onChange={(ids) => patch({ type: writeList(ids) })}
                    />
                  </div>
                ) : (
                  vehicleSet.typeIds.length > 0 && (
                    <VehicleSetChip kind="type" onClear={() => patch({ type: null })} />
                  )
                )}
                {sets.operations ? (
                  <div className="min-w-[8rem] flex-1">
                    <CatalogMultiSelect
                      kind="operation"
                      className="w-full"
                      fullWidth
                      value={vehicleSet.operationIds}
                      onChange={(ids) => patch({ operation: writeList(ids) })}
                      label={t('fleet.vehicles.filters.short.operation')}
                    />
                  </div>
                ) : (
                  vehicleSet.operationIds.length > 0 && (
                    <VehicleSetChip kind="operation" onClear={() => patch({ operation: null })} />
                  )
                )}
              </>
            )}
          </FilterBar>
        </div>

        {/* The drivers board's table — «زى السيارات و السواقيين». */}
        <div
          className={cn(
            DARK_TABLE,
            BOARD_TABLE_FILL,
            // «شيل الخطوط اللى بين العواميد»: no line between the columns, as on the drivers board.
            '[&_td+td]:!border-s-0 [&_th+th]:!border-s-0',
            // «خلى الكلام bold»: every value heavy, the Arabic in Cairo's own bold.
            "[&_td]:[font-family:'Cairo',ui-sans-serif,sans-serif] [&_td_*]:!font-bold",
            // «عاوز الخط بتاع شاشه الصيانه والعدادات زى شاشة انذار الصيانه فى كل العواميد فى
            // الشاشتين»: the alarms board's type on every column — see `ALARMS_TYPE`.
            ALARMS_TYPE,
          )}
        >
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(log) => log.id}
            // The arrival pass asks nothing (`restoring`): it is the remembered view loading, not
            // an empty month.
            loading={isLoading || restoring}
            error={isError ? error : undefined}
            onRetry={() => void refetch()}
            sort={sorts}
            onSortChange={changeSort}
            {...(monthIsTheReason ? { empty: emptyMonth } : {})}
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

      <RecordOdometerDialog
        open={recordOpen}
        onClose={() => {
          setRecordOpen(false);
          setRecordCode(null);
        }}
        // Carried over from the filter, as it always was — but only when the filter names ONE
        // car. With several selected there is no single answer to preselect, and guessing one
        // would be worse than asking.
        // The CODE, not an id: the page no longer holds the whole registry to look an id up in,
        // and resolving one against the current search shortlist would drop the carry-over for
        // exactly the cars this change is about — a filtered code the shortlist does not carry.
        // The dialog asks the registry for the code it is given. A reason's «تسجيل قراءة» names
        // its own car, which comes first.
        initialVehicleCode={
          recordCode ?? (vehicleCodes.length === 1 ? (vehicleCodes[0] ?? '') : '')
        }
      />
      <CorrectOdometerDialog
        open={correcting !== null}
        onClose={() => setCorrecting(null)}
        log={correcting}
      />
      <Dialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={t('fleet.odometer.deleteTitle')}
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
        {deleting !== null && (
          <div className="space-y-2 text-sm text-slate-600 dark:text-slate-300">
            <p className="font-medium text-slate-800 dark:text-slate-100">
              {t('fleet.odometer.deleteWhich', {
                code: deleting.vehicleCode ?? '—',
                date: latinDate(deleting.date, locale),
                reading: latinNumber(deleting.outReading),
              })}
            </p>
            <p>{t('fleet.odometer.deleteBody')}</p>
          </div>
        )}
      </Dialog>
    </PageContainer>
  );
};
