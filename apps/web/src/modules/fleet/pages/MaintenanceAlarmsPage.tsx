// Maintenance alarms (FW-6, legacy /cars_alarm): the FR-3 projection exactly as the server
// derives it per request — remaining = interval − (latest reading − counter at last counting
// service) — nothing recomputed here. The projection takes no query at all and answers with the
// WHOLE board, so all three filters are client-side over live data; triage order is red first,
// most-overdue first.
//
// Every filter takes more than one answer, because every question usually has more than one:
// "which cars am I chasing?" is a shortlist, "which branch?" can be two, and "which alarms?" is
// «أحمر وأصفر, not the quiet ones». Within a filter the answers are OR'd; the filters AND together.
//
// «عاوز الفرع اللى العربيه متعينه عليه» (owner 2026-12-08): «الفرع» is the CAR's branch today, a
// column right after the car and a filter on the bar, as on «الصيانة» — so a dashboard link names
// the branch as `branch`, and ticking another level under it still shows the branch's cars.
//
// «حسن الui زى شاشة السيارات و السواقيين»: the drivers board's look — no page title, a bar with the
// count and the Excel pill, the dark filter bar with an icon on every filter, and the vehicles
// table. «الاحمر يكون الصف كله زى ما كان»: the red car's whole row stays red on that table, and
// the yellow one amber, at rest and under the pointer.
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  fleetVehicleCodeOrderKey,
  type FleetMaintenanceAlarmDto,
  type Locale,
  sameVehicleCode,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { PageContainer } from '../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { BOARD_FRAME, BOARD_TABLE_FILL } from '../components/board-scroll';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { MultiSelect, type MultiSelectOption } from '../../../shared/ui/MultiSelect';
import { Spinner } from '../../../shared/ui/Spinner';
import { toast } from '../../../shared/ui/toast/toast-store';
import { errorMessage } from '../../../shared/lib/errors';
import { cn } from '../../../shared/lib/cn';
import { localized } from '../../../shared/lib/format';
import { BranchFilterSelect } from '../../hr/recruitment/shared/BranchFilterSelect';
import { useFleetBranchFilter } from '../lib/use-reader-branches';
import { useBranchNames } from '../../organization/shared/references';
import { VehicleCodeFilter } from '../components/VehicleCodeFilter';
import { saveSheet } from '../lib/fleet-sheet';
import { latinDate, latinNumber } from '../lib/fleet-figures';
import { useMaintenanceAlarms } from '../api/fleet-queries';
import { boardVehicleOptions } from '../lib/board-vehicle-options';
import {
  ALARM_ROW_HOLD,
  AlarmBadge,
  RemainingKm,
  alarmRowAttrs,
  alarmRowTint,
  alarmText,
} from '../components/AlarmBadge';
import { DARK_FILTER_BAR } from '../components/dark-filter-bar';
import { FILTER_ICON, FilterWithIcon } from '../components/FilterWithIcon';
import { BoardIcon, NUM, PATH, ymd } from '../components/FuelCardBoard';
import { DARK_TABLE } from './VehiclesListPage';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { clickSort, readSorts, writeSorts } from '../lib/table-sort';
import { sortRows } from '../lib/sort-rows';
import { BoardRemaining, BoardSinceCell } from '../components/AlarmFigureCell';
import { useVehicleHoverCard } from '../components/VehicleHoverCard';

/**
 * Remembered across visits: this screen's filters. `page` is derived, never kept.
 *
 * `vehicleCodes` is READ, never kept (D4, owner 2026-12-08: «أيوه صلّحهم كلهم»): it is how the
 * dashboard's «فتح» and the odometer's reason card open the board on one car, and a car looked at
 * once is not a view to come back to. What that costs: `useRememberedFilters` records the declared
 * part of whatever address the reader ARRIVES on, so a one-car arrival records an empty view over
 * the levels, branches and order kept before it — the next visit from the sidebar opens on every
 * car. Keeping the earlier view instead would need a "do not record" option in the shared hook,
 * and that is the owner's call.
 */
const REMEMBERED_FILTERS = ['level', 'branch', 'sort'] as const;

/**
 * The keys the alarms are answered under — the server's `ODOMETER_OR_WORKSHOP_KEYS`: whichever door
 * they are read through, the rows are the union of the branches these keys reach.
 */
const ALARM_KEYS = ['fleetMaintenance.view', 'fleetOdometer.view'] as const;

const LEVEL_ORDER = { red: 0, yellow: 1, none: 2 } as const;

/**
 * The picked levels in TRIAGE order — «أحمر, أصفر» — whatever order they were ticked in.
 *
 * «أيوه افتحه وادمجه» (owner 2026-12-13), with the level button ALWAYS listing «أحمر, أصفر»: the
 * shared `MultiSelect` names its picks in the order they were chosen, which is right for an open
 * list and wrong for these three fixed words. So the board hands it the picks in this order, and
 * writes them to the address in it, rather than changing that rule for every other screen. A value
 * the board does not know keeps its place after the known ones.
 */
export const levelsInTriageOrder = (picked: readonly string[]): string[] => {
  const rank = (level: string): number =>
    Object.hasOwn(LEVEL_ORDER, level)
      ? LEVEL_ORDER[level as keyof typeof LEVEL_ORDER]
      : Object.keys(LEVEL_ORDER).length;
  return [...picked].sort((a, b) => rank(a) - rank(b));
};

/**
 * What one column of one alarm is worth, for the order the reader clicked.
 *
 * «المستوى» is ranked by TRIAGE, not by its name: red is more urgent than yellow, whatever the
 * two words do in an alphabet. The two distances are numbers, and a car the projection refused to
 * compute for answers `null` — which sorts last either way round, because «no figure» is not
 * «zero kilometres left».
 */
const alarmSortValue = (alarm: FleetMaintenanceAlarmDto, key: string): string | number | null => {
  // The fleet's own order, not the text of the code — see `fleetVehicleCodeOrderKey`.
  if (key === 'code') return fleetVehicleCodeOrderKey(alarm.code);
  if (key === 'level') return LEVEL_ORDER[alarm.level];
  if (key === 'sinceServiceKm') return alarm.sinceServiceKm;
  if (key === 'remainingKm') return alarm.remainingKm;
  // «أيام بدون قراءة» — its arrow sorts by the days, as it says (it used to sort by nothing).
  if (key === 'daysWithoutReading') return alarm.daysWithoutReading;
  if (key === 'lastServiceAt') {
    return alarm.lastServiceAt === null ? null : new Date(alarm.lastServiceAt).getTime();
  }
  return null;
};

/** A csv URL parameter as the list it stands for; an absent one is an empty list, never `['']`. */
const csv = (raw: string | null): string[] => (raw ?? '').split(',').filter((v) => v !== '');

/**
 * The order this screen opens in, before the reader has asked for one.
 *
 * Named, because it is used twice and the two must agree: the table is DRAWN in it, and a
 * first click REPLACES it rather than joining it — see `clickSort`.
 */
const DEFAULT_SORT = 'level:asc';

/** Every filter is `density="tight"`, as on the vehicles board. */
const TIGHT = 'tight' as const;

/** The board's toolbar buttons, from the drivers screen. */
const PILL =
  'inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-slate-300 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800/80';
const PILL_BUTTON =
  'inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-semibold text-slate-800 transition active:scale-95 disabled:opacity-50 sm:gap-1.5 sm:px-2.5 sm:py-1.5 sm:text-xs dark:text-slate-200';

/**
 * «تحسين شكل البيانات»: a figure in the table as the vehicles and drivers boards write one — Latin
 * digits grouped with a comma, «5,250», never the Arabic-Indic digits. The count over the table and
 * the Excel file's date are Latin too, through `lib/fleet-figures` — every figure in Fleet, in
 * Arabic as in English (owner, 2026-11-23: «اى ارقام خليها بالانجلش حتى لو عربى»).
 */
const LATIN = new Intl.NumberFormat('en-US');
const latin = (value: number): string => LATIN.format(value);

/** The boards' figure: monospace, tabular, left to right, never broken over two lines. */
const FIGURE = cn('whitespace-nowrap', NUM);

/** An empty cell, as the boards draw one. */
const DASH = <span className="text-slate-400">—</span>;

/**
 * «شاشه انذارات الصيانه كبر الخط»: this board's TYPE a clear size up from the shared board table —
 * values 16px (17px on a wide screen), headers 14px (15px) — from the table's own wrapper.
 *
 * Exported: «عاوز الخط بتاع شاشه الصيانه والعدادات زى شاشة انذار الصيانه فى كل العواميد فى
 * الشاشتين» — the maintenance and odometer tables put the same sizes on their own wrappers. The
 * TYPE only, the owner's «الخط»: this board's roomier row and darker headings stay in `BIG_TYPE`,
 * and the shared board table every other screen draws is not touched.
 *
 * Each selector names `tbody td` / `thead th` rather than the board's bare `td` / `th`, which is
 * one element more specific: the board table's own sizes (and their laptop and wide-screen
 * variants) are `!important` too, so specificity is what decides, not stylesheet order.
 */
export const ALARMS_TYPE = cn(
  '[&_tbody_td]:!text-base [&_thead_th]:!text-sm',
  'min-[1750px]:[&_tbody_td]:!text-[17px] min-[1750px]:[&_thead_th]:!text-[15px]',
);

/** The car's code on this board: the row's name, a size over the 16px around it. */
export const ALARMS_CODE_TYPE = 'text-lg min-[1750px]:text-[19px]';

/** This board's type (`ALARMS_TYPE`), and the room it gives a row and a heading. */
const BIG_TYPE = cn(
  ALARMS_TYPE,
  '[&_tbody_td]:!px-3 [&_tbody_td]:!py-3.5 [&_thead_th]:!px-3 [&_thead_th]:!py-3',
  'min-[1750px]:[&_tbody_td]:!py-4',
  // The headings a step darker, so the bigger words over the saturated rows still read first.
  '[&_thead_tr_th]:!text-slate-600 dark:[&_thead_tr_th]:!text-slate-300',
);

/**
 * The car's code, bold and a size up, on the code's own element — which is also the car card's
 * trigger («عاوز لما اماوس يقف على كود عربيه يجيب بيانات زى اما اقف على اسم السواق»).
 */
const AlarmCode = ({ alarm }: { alarm: FleetMaintenanceAlarmDto }): JSX.Element => {
  const { triggerProps, card } = useVehicleHoverCard({
    vehicleId: alarm.vehicleId,
    code: alarm.code,
  });
  return (
    <>
      <span
        dir="ltr"
        data-alarm-code="true"
        className={cn(FIGURE, ALARMS_CODE_TYPE)}
        {...triggerProps}
      >
        {alarm.code}
      </span>
      {card}
    </>
  );
};

/** Two arrows round a circle — «تحديث». */
const REFRESH_PATH = [
  'M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15',
] as const;

export const MaintenanceAlarmsPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  // `level` keeps its name and now reads as a LIST, so a bookmarked `?level=red` still means
  // exactly what it used to.
  const levels = csv(sp.get('level'));
  const vehicleCodes = csv(sp.get('vehicleCodes'));
  // «الفرع» — the CAR's branch ids, several at once, matched in the browser like the level. It
  // offers the reader's own branches only and is not drawn for one; a pick outside them (a
  // remembered filter, an old link) is dropped, so the board reads the reach (fleet A7) — the
  // reach the server answers the alarms over, whichever door they are read through: the UNION of
  // the workshop's and the odometer's keys the reader holds (`ODOMETER_OR_WORKSHOP_KEYS`).
  const branchFilter = useFleetBranchFilter(csv(sp.get('branch')), ALARM_KEYS);
  const branchIds = branchFilter.branchIds;
  /**
   * The columns the board is read in, in the order they were clicked.
   *
   * SORTED IN THE BROWSER, and that is the honest place for it: this board derives one row per
   * vehicle and holds every one of them — there is no second page for an arrow to be wrong about.
   * The default is the triage order the screen has always opened in, written in the same format
   * the address bar carries: level first, and `sortRows` is handed the remaining distance as the
   * tiebreak, which is exactly the comparator this board used before it had arrows.
   */
  const sortParam = sp.get('sort');
  const sorts = useMemo(() => readSorts(sortParam, DEFAULT_SORT), [sortParam]);

  const patch = (updates: Record<string, string | null>): void => {
    const next = new URLSearchParams(sp);
    for (const [key, val] of Object.entries(updates)) {
      if (val === null || val === '') next.delete(key);
      else next.set(key, val);
    }
    setSp(next);
  };

  const alarmsQuery = useMaintenanceAlarms();
  // «الفرع» — the CAR's branch, by the id the server reads with the car. Named from the list that
  // also names INACTIVE branches: a car keeps the branch it was given after that branch is closed,
  // and the active list alone would print a dash for a car that has one.
  const branches = useBranchNames();
  const branchName = useMemo(() => {
    const map = new Map<string, string>();
    for (const branch of branches.data ?? []) map.set(branch.id, localized(branch.name, locale));
    return map;
  }, [branches.data, locale]);
  /** The car's branch by name, or `undefined` for a car with none (or an id no branch answers). */
  const carBranch = (alarm: FleetMaintenanceAlarmDto): string | undefined =>
    alarm.branchId == null ? undefined : branchName.get(alarm.branchId);
  /** True while the file is being written — the pill shows a spinner and takes no second press. */
  const [exporting, setExporting] = useState(false);
  const rows = useMemo(() => {
    const all = alarmsQuery.data ?? [];
    // An empty filter is not a filter: it asks nothing and keeps every row. A non-empty one keeps
    // the rows matching ANY of its answers, and the three run in sequence, which is the AND.
    const shown = all
      .filter((alarm) => levels.length === 0 || levels.includes(alarm.level))
      // A car with no branch on file is in no branch, so it never matches one.
      .filter(
        (alarm) =>
          branchIds.length === 0 || (alarm.branchId != null && branchIds.includes(alarm.branchId)),
      )
      // Whitespace and Latin case aside — the comparison the server's code filter makes.
      .filter(
        (alarm) =>
          vehicleCodes.length === 0 ||
          vehicleCodes.some((code) => sameVehicleCode(code, alarm.code)),
      );
    // The remaining distance closes every tie, which is what keeps the default order identical to
    // the triage order this board opened in before it had arrows: reddest first, then nearest due.
    return sortRows(
      shown,
      sorts,
      alarmSortValue,
      (a, b) =>
        (a.remainingKm ?? Number.POSITIVE_INFINITY) - (b.remainingKm ?? Number.POSITIVE_INFINITY),
    );
  }, [alarmsQuery.data, levels.join(','), branchIds.join(','), vehicleCodes.join(','), sortParam]);

  // Ascending, then descending, then out of the order altogether — and a column the table
  // is NOT sorted by joins the end of it rather than replacing what is there.
  const changeSort = (by: string): void => {
    patch({ sort: writeSorts(clickSort(sortParam, DEFAULT_SORT, by)) });
  };

  // The cars the board is reporting on, as the picker's options — from the BOARD, never from a
  // second call to the registry: this screen already holds every active vehicle. The rule for
  // keeping a selected-but-unreported code lives beside its own test, because a closed dropdown
  // renders no options and an inline version could not be asserted.
  const vehicleOptions = useMemo(
    () => boardVehicleOptions(alarmsQuery.data ?? [], vehicleCodes),
    [alarmsQuery.data, vehicleCodes.join(',')],
  );

  // The alarm vocabulary, in TRIAGE order — the same three the board reports and the same order
  // the table sorts by. Nothing is added here: FR-3 derives these and only these.
  const levelOptions: MultiSelectOption[] = [
    { value: 'red', label: t('fleet.dashboard.level.red') },
    { value: 'yellow', label: t('fleet.dashboard.level.yellow') },
    { value: 'none', label: t('fleet.vehicle.alarmNone') },
  ];

  /**
   * «للشاشات دى اعملى اكسلات هتاخد اللى الفلتر عامله بس · ومفيش امضاءات».
   *
   * THE ROWS IN HAND ARE THE WHOLE ANSWER HERE, which is why this export does not fetch.
   * FR-3 takes no query and returns one row per vehicle for the entire fleet — there is no
   * `meta`, no page and no second request to walk. Every filter and the sort run in the browser
   * over every row the projection sent, so `rows` already IS «اللى الفلتر عامله»: the file and
   * the board hold the same set, in the same triage order the reader is looking at.
   *
   * THE LEVEL CELL IS SPLIT. On screen one badge says two different things depending on the car:
   * the alarm's level, or — when the projection could not compute one — the guard that stopped
   * it. Folding both into a single spreadsheet column would mix two vocabularies under one
   * heading and make «المستوى» unfilterable. So the level always carries its own word and the
   * reason gets a column of its own, empty on every car whose alarm actually ran.
   *
   * THE THREE FIGURES GO IN AS NUMBERS, not as the sentences the table draws. A formatted figure
   * («5,250», with its comma) and `RemainingKm`'s «متأخر … كم» around a negative distance would
   * both land in the sheet as text that Excel cannot sort or sum, which is the one thing a reader
   * opens this file to do. The unit is already in the heading, and the sign keeps its meaning —
   * a negative «المتبقي» is exactly the overdue distance.
   *
   * «الفرع» right after the car, as on the screen: the CAR's branch by name, and an empty cell for
   * a car with none on file, as on «الصيانة».
   */
  const exportSheet = async (): Promise<void> => {
    saveSheet({
      name: t('fleet.nav.maintenanceAlarms'),
      serialHeader: t('fleet.violations.report.serial'),
      header: [
        t('fleet.odometer.columns.vehicle'),
        t('fleet.vehicles.columns.branch'),
        t('fleet.alarms.columns.level'),
        t('fleet.vehicle.statusReason'),
        t('fleet.alarms.columns.sinceService'),
        t('fleet.alarms.columns.daysWithoutReading'),
        t('fleet.alarms.columns.remaining'),
        t('fleet.vehicle.lastService'),
      ],
      rows: rows.map((alarm) => [
        alarm.code,
        carBranch(alarm) ?? '',
        // The screen's OWN vocabulary, read from the very list the filter dropdown is built
        // from — one table of the three words, not a second copy that could drift from it.
        levelOptions.find((option) => option.value === alarm.level)?.label ?? '',
        // AND THE REASON IN THE BADGE'S OWN WORDS. No page writes this text: the server names
        // the guard that stopped the calculation and `AlarmBadge` is the one place that turns
        // it into a sentence, so the sheet and the cell beside it cannot say different things.
        alarm.noAlarmReason === null ? '' : alarmText(t, 'none', alarm.noAlarmReason),
        alarm.sinceServiceKm ?? '',
        alarm.daysWithoutReading,
        alarm.remainingKm ?? '',
        alarm.lastServiceAt === null ? '' : latinDate(alarm.lastServiceAt, locale),
      ]),
    });
  };
  // What the reader is told while the file is written, and when it fails — NAMED, not swallowed:
  // a button that silently does nothing is read as broken, and the next move is to press it again.
  const runExport = async (): Promise<void> => {
    if (exporting) return;
    setExporting(true);
    try {
      await exportSheet();
    } catch (error) {
      toast.error(errorMessage(error, locale));
    } finally {
      setExporting(false);
    }
  };

  // «تحسين شكل البيانات»: the drivers board's table — every value and header CENTRED, a date year
  // first with slashes, every figure in Latin digits with a comma, the car's code bold and a size
  // up, an empty cell a grey dash. «حسن تشبع الالوان»: the level a solid pill, and the distance
  // left in the colour of the car's level — see `AlarmBadge`, where both colours are defined.
  const columns: Column<FleetMaintenanceAlarmDto>[] = [
    {
      key: 'code',
      align: 'center',
      sortable: true,
      header: t('fleet.odometer.columns.vehicle'),
      render: (alarm) => <AlarmCode alarm={alarm} />,
    },
    // «عاوز الفرع اللى العربيه متعينه عليه» — the CAR's branch today, right after the car, drawn
    // exactly as «الصيانة» draws it: plain text, a dash for a car with none, and no arrow.
    {
      key: 'branch',
      align: 'center',
      header: t('fleet.vehicles.columns.branch'),
      render: (alarm) => {
        const name = carBranch(alarm);
        return name === undefined ? DASH : <span>{name}</span>;
      },
    },
    {
      key: 'level',
      align: 'center',
      sortable: true,
      header: t('fleet.alarms.columns.level'),
      render: (alarm) => (
        <AlarmBadge level={alarm.level} noAlarmReason={alarm.noAlarmReason} variant="solid" />
      ),
    },
    {
      key: 'sinceServiceKm',
      align: 'center',
      sortable: true,
      header: t('fleet.alarms.columns.sinceService'),
      // «كيف حُسب الفارق»: the figure opens the card the odometer register's figure opens — the
      // reading, the counted visit, the make's interval, what is left and the thresholds.
      render: (alarm) =>
        alarm.sinceServiceKm === null ? (
          DASH
        ) : (
          <BoardSinceCell alarm={alarm} figureClassName={FIGURE} />
        ),
    },
    {
      key: 'daysWithoutReading',
      align: 'center',
      sortable: true,
      header: t('fleet.alarms.columns.daysWithoutReading'),
      /*
       * «يدله انذار ان العربيه دى المفروض تدخل الرقم عشان احسب الصيانه».
       *
       * A day recorded with no counter is on no chain, so it moves NONE of the figures beside it
       * — and that is precisely why this column has to exist. `sinceServiceKm` is the distance
       * somebody measured; this is how many days of the cycle nobody did, which makes the real
       * distance at least what the row says and possibly more.
       *
       * Zero is the ordinary case and prints as a dash rather than a 0, so the eye lands only on
       * the cars that actually need a reading typed in.
       */
      render: (alarm) =>
        alarm.daysWithoutReading === 0 ? (
          DASH
        ) : (
          <span
            dir="ltr"
            className={cn(FIGURE, 'text-amber-700 dark:text-amber-400')}
            title={t('fleet.alarms.daysWithoutReadingHint')}
          >
            {latin(alarm.daysWithoutReading)}
          </span>
        ),
    },
    {
      key: 'remainingKm',
      align: 'center',
      sortable: true,
      header: t('fleet.alarms.columns.remaining'),
      // «1,993 من 7,500 كم»: what is left, in the car's level colour, beside the make's interval
      // — a long distance with no alarm explains itself. With no rule, or once the service is
      // missed, the shared cell as it was: it reads the sign and says «متأخر … كم».
      render: (alarm) => (
        <BoardRemaining
          alarm={alarm}
          figureClassName={FIGURE}
          fallback={
            <RemainingKm
              remainingKm={alarm.remainingKm}
              locale={locale}
              formatNumber={latin}
              level={alarm.level}
              figureClassName={FIGURE}
            />
          }
        />
      ),
    },
    {
      key: 'lastServiceAt',
      align: 'center',
      sortable: true,
      header: t('fleet.vehicle.lastService'),
      // A DATE column, so an absent date reads as one — the same dash the two figures beside it
      // use. It used to print a sentence, and that sentence was byte-identical to the reason the
      // LEVEL column prints for the very same car: «لا صيانة محسوبة بعد» appeared twice on one
      // row, in adjacent columns, which reads as two findings about a car that has one.
      //
      // The reason belongs to the level column and stays there (PR #383/#384); this column
      // answers only "when", and the honest answer to "when" is nothing.
      render: (alarm) =>
        alarm.lastServiceAt === null ? (
          DASH
        ) : (
          <span dir="ltr" className={FIGURE}>
            {ymd(alarm.lastServiceAt)}
          </span>
        ),
    },
  ];

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME}>
        <div
          className="flex shrink-0 items-center justify-between gap-2"
          data-alarms-toolbar="true"
        >
          {/* This board holds the WHOLE set — it has no paging at all and all its filters run in
              the browser over every row — so the rows in hand ARE the answer. One row is one car,
              so the count is said in cars. Nothing is drawn while the answer is in flight: a 0
              there would be a claim. */}
          <span
            role="status"
            title={t('fleet.filters.matchedRows')}
            className="text-sm font-bold text-slate-600 dark:text-slate-300"
          >
            {alarmsQuery.isPending
              ? ''
              : t('fleet.vehicles.count', { count: latinNumber(rows.length) })}
          </span>
          <span className="flex shrink-0 items-center gap-1 sm:gap-2">
            {/* NOT OFFERED WHEN THE LIST FAILED. A green button on a screen that has just
                told the reader it has no data reads as a way out of the failure, and the
                file behind it would be empty or short. Disabling is not enough — it still
                draws. */}
            {!alarmsQuery.isError && (
              <div className={PILL}>
                <button
                  type="button"
                  data-export="maintenance-alarms"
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
            <div className={PILL}>
              <button
                type="button"
                data-alarms-refresh="true"
                disabled={alarmsQuery.isFetching}
                aria-busy={alarmsQuery.isFetching}
                onClick={() => void alarmsQuery.refetch()}
                className={cn(
                  PILL_BUTTON,
                  'hover:bg-white hover:text-slate-900 dark:hover:bg-slate-700/60 dark:hover:text-white',
                )}
              >
                {alarmsQuery.isFetching ? (
                  <Spinner className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                ) : (
                  <BoardIcon
                    d={REFRESH_PATH}
                    className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400"
                  />
                )}
                {t('fleet.alarms.refresh')}
              </button>
            </div>
          </span>
        </div>

        {/* The vehicles board's dark bar: an icon at every filter's start, one row on a computer. */}
        <div className={cn(DARK_FILTER_BAR, '[&_[role=listbox]]:animate-menu-in')}>
          <FilterBar
            hasActiveFilters={levels.length > 0 || vehicleCodes.length > 0 || branchIds.length > 0}
            onClear={() => patch({ level: null, vehicleCodes: null, branch: null })}
          >
            {/* The same control as every other screen — but fed from the BOARD it already holds
                rather than a registry search, because this page is the whole fleet's alarms, not a
                page of them. That is also why its filtering stays client-side: there is no
                paginated list here to narrow server-side. */}
            <FilterWithIcon icon={FILTER_ICON.car} tone="text-emerald-600 dark:text-emerald-400">
              <VehicleCodeFilter
                fullWidth
                density={TIGHT}
                className="w-full"
                options={vehicleOptions}
                value={vehicleCodes}
                onChange={(next) =>
                  patch({ vehicleCodes: next.length === 0 ? null : next.join(',') })
                }
              />
            </FilterWithIcon>
            {/* «الفرع» — on the bar for a reader with branches to choose between, several at once,
                as on «الصيانة». `BranchFilterSelect` takes no width of its own, so its trigger is
                sized from here. */}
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
            {/* The picked levels by name — «أحمر, أصفر» — as on «العدادات», never a count that
                reads as «every alarm», and always in triage order, whatever order they were
                ticked in. Nothing picked still reads «كل الإنذارات». */}
            <FilterWithIcon icon={PATH.warn} tone="text-amber-700 dark:text-amber-300">
              <MultiSelect
                clearable
                fullWidth
                showSelectedValues
                density={TIGHT}
                className="w-full"
                label={t('fleet.alarms.allAlarms')}
                options={levelOptions}
                value={levelsInTriageOrder(levels)}
                onChange={(next) =>
                  patch({ level: next.length === 0 ? null : levelsInTriageOrder(next).join(',') })
                }
              />
            </FilterWithIcon>
          </FilterBar>
        </div>

        {/* The vehicles table — «زى السيارات» — as the drivers board draws it. */}
        <div
          className={cn(
            DARK_TABLE,
            BOARD_TABLE_FILL,
            // No line between the columns on this table, as on the drivers board.
            '[&_td+td]:!border-s-0 [&_th+th]:!border-s-0',
            // Every value heavy, the Arabic in Cairo's own bold.
            "[&_td]:[font-family:'Cairo',ui-sans-serif,sans-serif] [&_td_*]:!font-bold",
            // «كبر الخط»: this board's type a size up — see `BIG_TYPE`.
            BIG_TYPE,
            // The board table paints every row's hover grey from here; the alarm rows keep their
            // red and amber through it — see `ALARM_ROW_HOLD`.
            ALARM_ROW_HOLD,
          )}
        >
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(alarm) => alarm.vehicleId}
            // One row IS one vehicle here, so the level belongs to the whole row — this is the one
            // screen where that is true, and the triage sort already puts the red ones on top.
            rowClassName={(alarm) => alarmRowTint(alarm.level)}
            rowProps={(alarm) => alarmRowAttrs(alarm.level)}
            loading={alarmsQuery.isPending}
            error={alarmsQuery.isError ? alarmsQuery.error : undefined}
            onRetry={() => void alarmsQuery.refetch()}
            sort={sorts}
            onSortChange={changeSort}
            minColumnWidth={4}
            stickyHead
          />
        </div>
      </div>
    </PageContainer>
  );
};
