// «مخالفات يتحملها السائقين» — the left half of the violations screen.
//
// The bar COUNTS before it names. A clerk holding a stack of tickets for one car knows how many
// are speeding and how many are seatbelt long before they know whose each one is, so the bar is
// one counter per driver-side violation type and the naming happens after: each unit counted
// opens a card for its day, its driver and its money.
//
// The counters come from the CATALOG, never from a list in this file. A house that starts fining
// drivers for something new adds it once in the admin screen and gets a counter for it here.
//
// One save, one request: `POST /violations/driver/batch` is a transaction, so a stack of tickets
// is filed whole or not at all — five stored fines out of six is the outcome this shape exists to
// make impossible.
//
// NARROW (owner, 2026-12-21, R2 and R3): a reader whose view of the ledger is not organization-wide,
// or who only names drivers, gets this half alone. His rows are read-only and their status shows.
// He has the filters, and nothing else: no counting bar, no total, no print, no Excel, no ticks, no
// edit, delete or collect. His one act is «حدد السائق» on a «مجهول» fine (B5). The page decides
// the mode and what this reader may do (`may`); this half only draws it.
import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  MAX_PAGE_SIZE,
  compareFleetVehicleCodes,
  isUnknownFleetDriver,
  type FleetViolationDto,
  type FleetViolationsListMeta,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { Badge } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { Field, Input, Select } from '../../../shared/ui/form';
import { MoneyInput } from '../../../shared/ui/MoneyInput';
import { MissingFieldsBanner, useRequiredFields } from '../../../shared/ui/required-fields';
import { toast } from '../../../shared/ui/toast/toast-store';
import { CheckIcon, PrinterIcon, ResetIcon, DownloadIcon } from '../../../shared/ui/icons';
import { ACTION_GROUP, PRESSED, actionTone } from './row-actions-look';
import { SquarePenIcon, Trash2Icon } from './row-action-icons';
import { formatMoney, localized } from '../../../shared/lib/format';
import { latinNumber } from '../lib/fleet-figures';
import { violationsLoadState } from '../lib/violations-paging';
import { errorMessage } from '../../../shared/lib/errors';
import { useTableSelection } from '../../../shared/ui/useTableSelection';
import { VIOLATION_DRAG_TYPE, draggedIds } from '../lib/violation-drag';
import { saveBlob } from '../../../shared/lib/api-client';
import {
  useFleetCatalog,
  useRecordDriverViolations,
  useMoveViolations,
  useSetViolationCollected,
  useAllVehicles,
  useViolationsPages,
} from '../api/fleet-queries';
import { SideLayer } from '../../../shared/ui/SideLayer';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { offeredViolationYears } from '../lib/violation-years';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { sortQuery, writeSorts, type TableSort } from '../lib/table-sort';
import { FilterField } from '../../../shared/ui/FilterField';
import { RegistryDriverPicker } from './RegistryDriverPicker';
import { type VehicleSetQuery } from '../lib/vehicle-set-params';
import { splitDriverFilter } from '../lib/driver-filter-selection';
import { offersCompanyCars } from '../lib/company-cars';
import { DebouncedInput } from '../../../shared/ui/DebouncedInput';
import { violationTypeColour } from '../lib/violation-type-colour';
import { cn } from '../../../shared/lib/cn';
import { VehicleCodeFilter } from './VehicleCodeFilter';
import { VehicleCodeCombobox } from './VehicleCodeCombobox';
import { DriverName, useFleetPeopleMap } from './EmployeeName';
import { FromOldBookLegend, violationRowTone } from './ViolationRowTone';
import { DateBox } from './DateBox';
import { VehicleHoverCode } from './VehicleHoverCard';
import {
  amountComplete,
  cardLabel,
  entryCards,
  entryComplete,
  entryTotal,
  incompleteCards,
  toBatchPayload,
  type DriverEntryCard,
  type DriverEntryType,
} from '../lib/driver-violation-entry';
import { buildXlsxBook, xlsxFilename } from '../lib/fleet-xlsx';
import { useReportSignatories } from '../lib/use-report-signatories';
import {
  openFleetReport,
  printFleetReport,
  type PendingFleetReport,
} from '../lib/fleet-report-print';
import {
  driverReportBook,
  driverReportPages,
  type DriverReportContext,
} from '../lib/driver-violations-sheet';
import { pressDriverReport } from '../lib/driver-report-press';
import { listViolations } from '../api/fleet-api';
import { NameViolationDriverDialog } from './ViolationDialogs';

// The filter bar's rhythm, shared by all four fields — see `FilterField` for why the name sits
// above the control and why every control is the same width.
const TIGHT = 'tight' as const;
/** `flex-1 basis-0` = an EQUAL share of the row; `min-w` keeps a field from collapsing past its name. */
const CELL = 'flex-1 basis-0 min-w-[6rem]';
/** «السنة»'s share — the same equal share, with a floor wide enough for two chosen years. */
const YEAR_CELL = 'flex-1 basis-0 min-w-[10rem]';

/**
 * One ENTRY field's share of the counting bar, and every one of the five gets the same.
 *
 * The same idea as `CELL` above and for the same reason: a control's width should not depend on
 * what it happens to hold. The floor is lower because these are a code and four counts rather
 * than filter names — 4.5rem still holds «تليفون» above a three-digit box — and the bar wraps
 * below that rather than pushing anything off the panel.
 */
const ENTRY_CELL = 'flex-1 basis-0 min-w-[4.5rem]';

/**
 * What this reader may do on the drivers' half. The PAGE decides it: each write needs its key
 * organization-wide, because its route is company-wide (R4), and none of them in narrow mode.
 * `nameDriver` is «حدد السائق», the one act a branch user has (B1).
 */
export interface DriverViolationGrants {
  record: boolean;
  collect: boolean;
  edit: boolean;
  delete: boolean;
  nameDriver: boolean;
}

export const DriverViolationsPanel = ({
  vehicleCodes,
  companyVehicleCodes = [],
  driverEmployeeIds,
  vehicleSet = {},
  typeIds,
  amount,
  settled,
  years = [],
  onYearsChange,
  from = null,
  to = null,
  onPeriodClear,
  sorts,
  onSortChange,
  entryVehicleId,
  onEntryVehicleChange,
  movedAt,
  onVehicleCodesChange,
  onDriverChange,
  onTypeChange,
  onAmountChange,
  onSettledChange,
  onClear,
  onEdit,
  onDelete,
  narrow,
  may,
}: {
  vehicleCodes: string[];
  /** The cars the COMPANY half is narrowed to — what «نقل عربيات الشركة» copies over here. */
  companyVehicleCodes?: readonly string[];
  /** Several drivers at once — a supervisor asks about a crew, not about one person. */
  driverEmployeeIds: string[];
  /**
   * The vehicle set a dashboard link narrowed BOTH ledgers to (type, operation, branch) — the
   * page's, held above the two halves, so it is not one of this half's own filters.
   */
  vehicleSet?: VehicleSetQuery;
  typeIds: string[];
  /** «قيمة المخالفة» — an exact amount, as it is filed. '' = every amount. */
  amount: string;
  /** '' = both, 'true' = settled, 'false' = still outstanding. */
  settled: string;
  /**
   * «السنة» on this half (`dyear`) — SEVERAL years, ORed, like the company half's picker:
   * «عاوز فلتر السنه عند السواقيين كمان». This half's own narrowing, apart from the company half's
   * years. A dashboard figure's link («على السائقين» of the Cairo year) arrives as one year in it, so
   * its link lists the same rows. A fine counts in the year of its day, or the year whose statement
   * it was carried onto — the server's rule, the one the company groups are summed by. EMPTY =
   * every year.
   */
  years?: readonly string[];
  onYearsChange?: (next: string[]) => void;
  /**
   * The drivers' fines of a PERIOD by the fine's day (`dfrom` / `dto`, 'YYYY-MM-DD'): what a
   * dashboard figure counted («مخالفات السائقين في الفترة»), so its link lists the same rows — whole
   * days, the server's rule. This half's own narrowing like the year; shown as ONE chip beside the
   * year's and cleared with the others. `null` = no bound on that side.
   */
  from?: string | null;
  to?: string | null;
  onPeriodClear?: () => void;
  /**
   * THE CAR BOTH ENTRY BARS ARE FILING AGAINST — one pick, both halves. Held by the page; the
   * company's bar beside this one reads the same value. See `CompanyViolationsPanel` for why.
   */
  entryVehicleId: string;
  onEntryVehicleChange: (next: string) => void;
  /**
   * Bumped by the page when fines were carried onto a group on the other half. The ticks that
   * named them are this panel's, and `useTableSelection` never prunes its own set, so the clear
   * has to be explicit — otherwise the reader is left holding a selection they have finished with.
   */
  movedAt: number;
  /**
   * The columns the ledger is read in, and what a click on a header means.
   *
   * Held by the PAGE, in its address bar, like every other filter on this screen — the panel is
   * a view of a query, not the owner of one. The order travels to the SERVER: the board loads its
   * pages cumulatively, so ordering the fines already fetched would sort what has been scrolled
   * past and leave the rest in the old order.
   */
  sorts: readonly TableSort[];
  onSortChange: (key: string) => void;
  onVehicleCodesChange: (next: string[]) => void;
  onDriverChange: (next: string | null) => void;
  onTypeChange: (next: string[]) => void;
  onAmountChange: (next: string | null) => void;
  onSettledChange: (next: string | null) => void;
  /** Clear this half in ONE write — see the company panel for why it is not four setter calls. */
  onClear: () => void;
  onEdit: (row: FleetViolationDto) => void;
  onDelete: (row: FleetViolationDto) => void;
  /**
   * R2 and R3: this reader is not an organization-wide reader of the ledger. The half is read-only:
   * its rows, their status and the filters, and «حدد السائق» where `may.nameDriver` allows it.
   */
  narrow: boolean;
  /** What this reader may do here — decided by the page (see `DriverViolationGrants`). */
  may: DriverViolationGrants;
}): JSX.Element => {
  const t = useT();
  // «نقل عربيات الشركة» copies the company half's cars; the narrow screen has no company half (R3).
  const offerCompanyCars = !narrow && offersCompanyCars(companyVehicleCodes, vehicleCodes);
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const signatories = useReportSignatories();
  const mayRecord = may.record;
  const mayCollect = may.collect;
  const mayEdit = may.edit;
  const mayDelete = may.delete;
  /** The «مجهول» fine whose driver is being named — the dialog is open while it is set. */
  const [naming, setNaming] = useState<FleetViolationDto | null>(null);
  const hasActiveFilters =
    vehicleCodes.length > 0 ||
    driverEmployeeIds.length > 0 ||
    typeIds.length > 0 ||
    amount !== '' ||
    settled !== '' ||
    years.length > 0 ||
    from !== null ||
    to !== null;
  // The same years the company half offers, newest first.
  const thisYear = new Date().getFullYear();
  const offeredYears = useMemo(() => offeredViolationYears(thisYear), [thisYear]);
  // The period chip's words: its days as the dashboard writes them («2026/11/01»), Latin digits.
  const slashed = (ymd: string): string => ymd.replace(/-/gu, '/');
  const periodWords =
    from !== null && to !== null
      ? t('fleet.violations.periodChip', { from: slashed(from), to: slashed(to) })
      : from !== null
        ? t('fleet.violations.periodFrom', { from: slashed(from) })
        : to !== null
          ? t('fleet.violations.periodTo', { to: slashed(to) })
          : '';

  // The WHOLE registry: a car past the first hundred by code read as «—». Only for a reader of the
  // registry: a branch user who only names drivers may not read it, and the rows carry their code.
  const mayReadRegistry = can('fleetVehicle.view');
  const vehicles = useAllVehicles({ anyStatus: true }, mayReadRegistry);
  const codeOf = useMemo(() => {
    const map = new Map<string, string>();
    for (const v of vehicles.data?.items ?? []) map.set(v.id, v.code);
    return map;
  }, [vehicles.data]);

  // The driver-side vocabulary, live. Its ORDER is the catalog's, so the bar reads the way the
  // admin screen lists it rather than the way this file happened to type it.
  const catalog = useFleetCatalog('violationType', 'driver');
  // What the bar and the filter OFFER — the active types only: a retired type takes no new fine.
  const types: DriverEntryType[] = useMemo(
    () =>
      (catalog.data?.items ?? [])
        .filter((item) => item.isActive)
        .map((item) => ({ id: item.id, name: localized(item.name, locale) })),
    [catalog.data, locale],
  );
  // What a stored fine is CALLED — every type of the kind, archived ones too (D40). The catalog's
  // own rule: a screen offers only the active items but still says what the others are, so a fine
  // filed under a type since retired keeps its name on the chip, as the dashboard names it.
  const typeName = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of catalog.data?.items ?? []) map.set(item.id, localized(item.name, locale));
    return map;
  }, [catalog.data, locale]);
  /** Where each type sits in the catalog — what makes every colour on this board a different one. */
  const typeIndex = useMemo(() => {
    const map = new Map<string, number>();
    types.forEach((type, i) => map.set(type.id, i));
    return map;
  }, [types]);
  /** The filter's vocabulary IS the counters' vocabulary — one catalog, read once. */
  const typeOptions = useMemo(
    () => types.map((type) => ({ value: type.id, label: type.name })),
    [types],
  );

  // ── the counting bar ──────────────────────────────────────────────────────
  // The car is held as an ID, because it is PICKED. It used to be the typed code, resolved
  // through `idOf` on every render — which meant a code no car carries produced `undefined` and
  // a permanently disabled Save, with nothing on screen saying why.
  // Held by the PAGE: the company's bar files against the same car — see `entryVehicleId`.
  const formVehicleId = entryVehicleId;
  const setFormVehicleId = onEntryVehicleChange;
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [cards, setCards] = useState<DriverEntryCard[]>([]);
  const record = useRecordDriverViolations();

  const setCount = (id: string, raw: string): void => {
    const n = raw.trim() === '' ? 0 : Math.max(0, Math.trunc(Number(raw)));
    if (!Number.isFinite(n)) return;
    const next = { ...counts, [id]: n };
    setCounts(next);
    // Cards are derived from the counts, carrying over what has already been typed — raising a
    // counter must not blank the card beside it.
    setCards((held) => entryCards(types, next, held));
  };
  const patchCard = (key: string, patch: Partial<DriverEntryCard>): void =>
    setCards((held) => held.map((card) => (card.key === key ? { ...card, ...patch } : card)));

  const missing = incompleteCards(cards);
  // Save stays pressable: pressing it with the car or any card's day, person or money missing
  // names each one — «سرعة - 2 · السائق» — and turns its box red (`useRequiredFields`). The
  // layer's own open state resets the marks, so a stack counted after a save starts clean.
  const required = useRequiredFields(
    [
      { key: 'entryVehicle', label: t('fleet.odometer.columns.vehicle'), ok: formVehicleId !== '' },
      ...cards.flatMap((card) => [
        {
          key: `${card.key}:date`,
          label: `${cardLabel(card)} · ${t('fleet.violations.fields.date')}`,
          ok: card.date !== '',
        },
        {
          key: `${card.key}:driver`,
          label: `${cardLabel(card)} · ${t('fleet.violations.fields.driver')}`,
          ok: card.driverEmployeeId !== '',
        },
        {
          key: `${card.key}:amount`,
          label: `${cardLabel(card)} · ${t('fleet.violations.fields.amount')}`,
          // The lib's own money rule — the one the batch is refused by.
          ok: amountComplete(card.amount),
        },
      ]),
    ],
    cards.length > 0,
  );
  const canSave = mayRecord && formVehicleId !== '' && entryComplete(cards) && !record.isPending;

  const save = async (): Promise<void> => {
    if (!canSave) return;
    try {
      await record.mutateAsync(toBatchPayload(formVehicleId, cards));
      // Only on success: the batch is atomic, so a failure leaves the bar exactly as it was and
      // the reader re-tries the same stack rather than working out what got through.
      setCounts({});
      setCards([]);
      // The CAR stays. It is the sitting's subject and the company's bar is filing against it too,
      // so clearing it here would empty the other half of the screen as well — and a clerk filing
      // a car's fines is usually not finished with that car.

      toast.success(t('fleet.violations.batchSaved', { count: String(cards.length) }));
    } catch (error) {
      toast.error(errorMessage(error, locale));
    }
  };

  // ── the board ─────────────────────────────────────────────────────────────
  const driverFilter = splitDriverFilter(driverEmployeeIds);
  const params = useMemo(
    () => ({
      kind: 'driver' as const,
      // NO `page` — `useViolationsPages` owns the page number, and a pinned one here would refetch
      // the same page for every «تحميل المزيد».
      // HOW BIG A CHUNK, not how much of the answer. With «تحميل المزيد» under the board this is
      // an implementation detail — a reader reaches everything whatever it is — so it is a
      // constant here rather than a control. Kept at MAX_PAGE_SIZE so a fleet's whole year of
      // fines arrives in as few presses as the server allows.
      pageSize: MAX_PAGE_SIZE,
      // The reader's order, both shapes — see `sortQuery`. `date:desc` is where the ledger opens,
      // which is the order it has always arrived in.
      ...sortQuery(sorts),
      ...(vehicleCodes.length === 0 ? {} : { vehicleCodes: vehicleCodes.join(',') }),
      // `driverEmployeeId`, singular, is the parameter's NAME — it takes a comma-separated list.
      // It used to be sent as `driverEmployeeIds`, which the strict query schema rejected, so every
      // use of this filter answered 400 and emptied the board.
      ...(driverFilter.employeeIds.length === 0
        ? {}
        : { driverEmployeeId: driverFilter.employeeIds.join(',') }),
      // «مجهول» in the same box — ORed with the drivers on the server.
      ...(driverFilter.unknown ? { unknownDriver: 'true' } : {}),
      // A lone «.» is on its way to «.5»: it filters nothing until a digit follows, rather than
      // reaching the server as a number it cannot read.
      ...(amount.trim() === '' || !Number.isFinite(Number(amount.trim()))
        ? {}
        : { amount: amount.trim() }),
      ...(typeIds.length === 0 ? {} : { violationTypeId: typeIds.join(',') }),
      ...(settled === '' ? {} : { collected: settled === 'true' }),
      // Several years, comma-joined — what the server's list parses (a lone year still works).
      ...(years.length === 0 ? {} : { year: years.join(',') }),
      // The fine's day, whole days — the dashboard's period (the server reads the calendar days).
      ...(from === null ? {} : { from }),
      ...(to === null ? {} : { to }),
      // The page's vehicle set — only the lists that hold something, so an un-narrowed board
      // keeps exactly the key it always had.
      ...vehicleSet,
    }),
    // The ORDER as one string, not the array: a fresh array each render would rebuild
    // the params — and the query key — on every keystroke elsewhere on the screen.
    [
      vehicleCodes,
      driverEmployeeIds,
      typeIds,
      amount,
      settled,
      // The years as one string, not the array — a fresh array each render would rebuild the key.
      years.join(','),
      from,
      to,
      writeSorts(sorts),
      vehicleSet,
    ],
  );
  const list = useViolationsPages(params);
  // EVERY page fetched so far, in the order the server sorted them. This is what replaced the
  // pager: the board grows downward instead of swapping its contents, so the four-hundredth fine
  // is reachable without «السابق / التالي» ever coming back.
  const rows = (list.data?.pages ?? []).flatMap((p) => p.items);
  /**
   * The code filter's list for a NARROW reader who may not read the registry: the codes on his
   * board and the ones he picked. The registry would answer him 403. `undefined`: the registry.
   */
  const boardCodeOptions =
    narrow && !mayReadRegistry
      ? [...new Set([...vehicleCodes, ...rows.flatMap((row) => row.vehicleCode ?? [])])]
          .sort(compareFleetVehicleCodes)
          .map((code) => ({ value: code, label: code }))
      : undefined;
  // The counts come from the FIRST page's meta — `totalItems` is the size of the whole answer, not
  // of the chunk, and every page repeats it; so does `totalAmount`, the footer's figure.
  const meta: FleetViolationsListMeta | undefined = list.data?.pages[0]?.meta;
  // THE FILTER AS ONE STRING, kept current in a ref: a press of «طباعة» / «Excel» that has to
  // fetch the pages not loaded yet reads it at the press and again when they are in, and builds
  // nothing if the reader changed the filter in between (`driver-report-press`).
  const filterKey = JSON.stringify(params);
  const filterKeyRef = useRef(filterKey);
  useEffect(() => {
    filterKeyRef.current = filterKey;
  }, [filterKey]);
  const loadState = violationsLoadState(meta, rows.length);
  const collect = useSetViolationCollected();

  /*
   * TICKED, THEN DRAGGED — «ممكن أعمل مالتي تشيك على أكتر من سواق وأخدهم دراج».
   *
   * The selection is over the rows IN HAND, which on this board is every page loaded so far: the
   * hook derives what the caller sees as the intersection with the ids it is given, so «تحميل
   * المزيد» keeps a selection and a change of filter empties it — which is the honest behaviour,
   * because the rows it named are no longer on screen.
   *
   * It is cleared explicitly after a move: the hook's internal set is never pruned, so ids that
   * left the view come back selected if the same rows return.
   */
  const selection = useTableSelection(rows.map((row) => row.id));
  const mayMove = may.edit;
  const move = useMoveViolations();
  /**
   * Put one fine back where it came from — the way out of a drop, on the row it landed from.
   *
   * NO CAR IS SENT. The fine remembers the one it left («لو رجعتها هتكون 150 زى ما كانت») and the
   * server reads it off the row; passing the car it is sitting on now would be naming 151, which
   * is exactly the bug — the badge disappeared and the fine stayed on the wrong car.
   */
  const returnToOwnYear = async (row: FleetViolationDto): Promise<void> => {
    if (!mayMove) return;
    try {
      await move.mutateAsync({ ids: [row.id], filedYear: null });
      toast.success(t('fleet.violations.returnedToOwnYear'));
    } catch (error) {
      toast.error(errorMessage(error, locale));
    }
  };
  const clearSelection = selection.clear;
  useEffect(() => {
    if (movedAt > 0) clearSelection();
  }, [movedAt, clearSelection]);

  const toggleCollected = async (row: FleetViolationDto): Promise<void> => {
    try {
      await collect.mutateAsync({
        id: row.id,
        body: { collected: !row.collected, version: row.version },
      });
    } catch (error) {
      // No optimistic paint: the row turns green when the SERVER says it is collected, so a
      // refused write leaves the board telling the truth rather than a colour that lies.
      toast.error(errorMessage(error, locale));
    }
  };

  const columns: Column<FleetViolationDto>[] = [
    {
      key: 'date',
      header: t('fleet.violations.fields.date'),
      sortable: true,
      /** THE DAY IT HAPPENED, and nothing else — which statement it is carried on is its own column. */
      // `w-px` is the table trick for «as narrow as your content»: the column stops claiming a
      // share of the row and the width it gives up goes to the two that can use it.
      className: 'w-px whitespace-nowrap',
      headerClassName: 'w-px',
      // THE STORED DAY, Latin digits (D41) — what the filter, the Excel, the print and the
      // dashboard's row all read. Never re-read in the browser's zone: an old-book fine stored at
      // 22:30Z on the 31st is the 31st's, and a reader in Cairo was shown the 1st. Written
      // «2026/10/31», as the dashboard row it is opened from and the Fleet day columns write it.
      render: (row) => (
        <span dir="ltr" className="whitespace-nowrap tabular-nums" data-violation-day={row.id}>
          {row.date === null ? '—' : row.date.slice(0, 10).replace(/-/gu, '/')}
        </span>
      ),
    },
    {
      key: 'vehicle',
      header: t('fleet.odometer.columns.vehicle'),
      // The car's CODE, joined in by the SERVER before the page is cut — this board loads its
      // fines in chunks, so ordering the chunk in hand would order what has been scrolled past.
      sortable: true,
      sortKey: 'vehicleCode',
      align: 'center',
      className: 'w-px whitespace-nowrap',
      headerClassName: 'w-px',
      // The code carries the car card — the car the fine is on; a fine from the old book
      // (`vehicleId` null) has none.
      render: (row) => (
        <VehicleHoverCode
          vehicleId={row.vehicleId}
          code={row.vehicleCode}
          className="font-figures text-xs"
          dir="ltr"
        >
          {row.vehicleCode ?? (row.vehicleId === null ? '—' : (codeOf.get(row.vehicleId) ?? '—'))}
        </VehicleHoverCode>
      ),
    },
    {
      key: 'driver',
      header: t('fleet.violations.fields.driver'),
      // THE COLUMN THAT TAKES WHAT IS LEFT. Every other column asks for `w-px` and settles for its
      // own content, so `w-full` here claims the whole remainder — «الاسم صغير اوى بالنسبه للباقى»
      // was a 6.5rem cap folding names into three lines while the board sat half empty beside them.
      //
      // Wide is safe BECAUSE of `[overflow-wrap:anywhere]`: it lets the browser break inside a word,
      // which drops this cell's min-content width to a single character. A name kept from the old
      // book with the phone number joined onto it — «محمد الكحال ضياء عوني0910000», one unbreakable
      // token — therefore cannot set the width of the table, with or without a cap. `break-words`
      // would not do: it breaks only after layout, and min-content stays the whole token.
      className: 'w-full',
      // A fine that names nobody — no employee, and no name or «مجهول» however it was spaced —
      // reads «مجهول», muted (D43): the word the «مجهول» filter finds it by and the dashboard
      // prints, never a «—» that looks like a missing value.
      //
      // «حدد السائق» sits after «مجهول» for a reader who names drivers (B1, B5), on the rows the
      // server marks `canNameDriver`: a «مجهول» fine whose car is in his nameDriver reach. The
      // list can reach wider than that key (a full reader whose key is one branch's), and a fine
      // on no car belongs to no branch, so the server's mark is the test, never a 404 after the
      // press. A fine this reader named carries «حددته أنت», with the name the server sends for
      // it: he may not read the drivers.
      render: (row) => (
        <span className="block [overflow-wrap:anywhere]">
          {isUnknownFleetDriver(row) ? (
            <span data-driver-unknown={row.id} className="text-slate-500 dark:text-slate-400">
              {t('fleet.violations.unknownDriver')}
            </span>
          ) : row.namedByMe && row.namedDriver !== null ? (
            <span data-named-driver={row.id}>
              {row.namedDriver.fullNameAr}
              <span className="ms-2 font-figures text-xs text-slate-500">
                <bdi dir="ltr">{row.namedDriver.code}</bdi>
              </span>
            </span>
          ) : (
            <DriverName employeeId={row.driverEmployeeId} name={row.driverName} />
          )}
          {row.namedByMe && (
            <span data-named-by-me={row.id} className="ms-2 inline-block align-middle">
              <Badge tone="brand" size="sm">
                {t('fleet.violations.namedByYou')}
              </Badge>
            </span>
          )}
          {may.nameDriver && row.canNameDriver && (
            <button
              type="button"
              data-name-driver={row.id}
              onClick={() => setNaming(row)}
              // The look of the in-cell action beside it on this board («محمولة على»).
              className="ms-2 whitespace-nowrap rounded-md border border-brand-300 bg-brand-50 px-1.5 py-0.5 text-[11px] font-medium text-brand-700 hover:bg-brand-100 dark:border-brand-900 dark:bg-brand-950/60 dark:text-brand-300 dark:hover:bg-brand-900"
            >
              {t('fleet.violations.nameDriver.action')}
            </button>
          )}
        </span>
      ),
    },
    {
      key: 'type',
      header: t('fleet.violations.fields.type'),
      // A chip is as wide as its word; the width it does not need belongs to the name beside it.
      className: 'w-px whitespace-nowrap',
      headerClassName: 'w-px',
      // A CHIP, not text: four kinds of fine in one grey column mean reading every row to see the
      // shape of a day. The name is still written on it — the colour is a hint, never the identity.
      render: (row) => (
        <span
          data-violation-type-chip={row.violationTypeId}
          className={`inline-block rounded-full border px-2 py-0.5 text-xs font-medium ${violationTypeColour(row.violationTypeId, { index: typeIndex.get(row.violationTypeId) })}`}
        >
          {typeName.get(row.violationTypeId) ?? '—'}
        </span>
      ),
    },
    {
      /*
       * WHICH STATEMENT THIS FINE IS CARRIED ON — «مش عاوز يتكتب على 2025 ويسكت، عاوز كمان الكود».
       *
       * Its own column, not a badge tucked under the date: the fine is filed against a CAR and a
       * YEAR, and a year on its own does not say which car's statement it landed on. It is also
       * the way back — pressing it files the fine under its own date again.
       *
       * «—» for a fine nobody moved, which is almost all of them.
       */
      key: 'filedOn',
      header: t('fleet.violations.columns.carriedOnto'),
      align: 'center',
      className: 'w-px',
      headerClassName: 'w-px',
      render: (row) =>
        row.filedYear === null ? (
          <span className="text-slate-400">—</span>
        ) : (
          <button
            type="button"
            data-filed-year={row.id}
            disabled={!mayMove || move.isPending}
            title={
              !mayMove
                ? undefined
                : row.homeVehicleId === null
                  ? t('fleet.violations.returnToOwnYear')
                  : // NAME THE CAR. The badge says where the fine IS; the only thing a reader
                    // cannot see is where pressing it sends the fine back to.
                    t('fleet.violations.returnToCar', {
                      code: codeOf.get(row.homeVehicleId) ?? '—',
                    })
            }
            onClick={() => void returnToOwnYear(row)}
            className="whitespace-nowrap rounded-md border border-brand-300 bg-brand-50 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-brand-700 disabled:cursor-default dark:border-brand-900 dark:bg-brand-950/60 dark:text-brand-300"
            dir="ltr"
          >
            {t('fleet.violations.carriedOnto', {
              code:
                row.vehicleCode ??
                (row.vehicleId === null ? '—' : (codeOf.get(row.vehicleId) ?? '—')),
              year: String(row.filedYear),
            })}
          </button>
        ),
    },
    {
      key: 'amount',
      header: t('fleet.violations.fields.amount'),
      align: 'end',
      className: 'w-px whitespace-nowrap',
      headerClassName: 'w-px',
      render: (row) => (
        <span className="tabular-nums">{formatMoney(row.amount, 'EGP', locale)}</span>
      ),
    },
    // THE STATUS, read-only, for the narrow reader (B5): he has no tick to read it from, and the
    // row's tint alone does not say it. The words are the «الحالة» filter's own.
    ...(narrow
      ? [
          {
            key: 'settled',
            header: t('fleet.violations.columns.settledState'),
            align: 'center' as const,
            className: 'w-px whitespace-nowrap',
            headerClassName: 'w-px',
            render: (row: FleetViolationDto) => (
              <span data-settled-state={row.collected ? 'true' : 'false'}>
                <Badge tone={row.collected ? 'success' : 'neutral'} size="sm">
                  {t(row.collected ? 'fleet.violations.settled' : 'fleet.violations.outstanding')}
                </Badge>
              </span>
            ),
          },
        ]
      : []),
    ...(mayCollect || mayEdit || mayDelete
      ? [
          {
            key: 'actions',
            header: t('fleet.violations.columns.rowActions'),
            align: 'center' as const,
            className: 'w-px whitespace-nowrap',
            headerClassName: 'w-px',
            // «اعملى الالوان دى»: the pen, the tick (violet — a status), the bin, in the owner's
            // box (`row-actions-look`).
            render: (row: FleetViolationDto) => (
              <span className={ACTION_GROUP} data-row-actions="driver-violation">
                {mayEdit && (
                  <button
                    type="button"
                    data-edit={row.id}
                    aria-label={t('fleet.violations.edit')}
                    title={t('fleet.violations.edit')}
                    onClick={() => onEdit(row)}
                    className={actionTone('edit')}
                  >
                    <SquarePenIcon className="h-4 w-4" />
                  </button>
                )}
                {mayCollect && (
                  <button
                    type="button"
                    data-collect={row.id}
                    aria-pressed={row.collected}
                    aria-label={t(
                      row.collected ? 'fleet.violations.uncollect' : 'fleet.violations.collect',
                    )}
                    title={t(
                      row.collected ? 'fleet.violations.uncollect' : 'fleet.violations.collect',
                    )}
                    onClick={() => void toggleCollected(row)}
                    className={cn(actionTone('status'), row.collected && PRESSED)}
                  >
                    <CheckIcon className="h-4 w-4" />
                  </button>
                )}
                {mayDelete && (
                  <button
                    type="button"
                    data-delete={row.id}
                    aria-label={t('fleet.violations.delete')}
                    title={t('fleet.violations.delete')}
                    onClick={() => onDelete(row)}
                    className={actionTone('delete')}
                  >
                    <Trash2Icon className="h-4 w-4" />
                  </button>
                )}
              </span>
            ),
          },
        ]
      : []),
  ];

  /**
   * THE DRIVER'S NAME, not their id. The board draws it through `DriverName`, which resolves each
   * employee on its own; a document does not have that option, so the whole page is resolved at
   * once — from Fleet's WHOLE roster (`useFleetPeopleMap`), the one list those cells already read,
   * so this sends nothing extra and names the fines the report fetched as well as those on screen.
   *
   * A row kept from the old book has no employee and carries the name as the book wrote it; the
   * fallback order here is the one `DriverName` itself uses, so the sheet and the screen agree.
   */
  const people = useFleetPeopleMap();
  /**
   * THE REPORT — printed and exported alike, «الاكسيل يبقى زى الطباعه», composed in
   * `driver-violations-sheet` from EVERY fine the filter finds (`pressDriverReport`), not the pages
   * loaded. «مجهول» is on neither page — «في الإكسيل والطباعة بس»: the screen still lists it — and
   * the total is what the fines on it add up to, whatever «الحالة» says: «ما انا عاوز كل حاجه تظهر
   * على حسب الفلاتر اللى انا عاملها».
   */
  const context: DriverReportContext = {
    t,
    signatories,
    driverOf: (row) =>
      (row.driverEmployeeId === null ? undefined : people.get(row.driverEmployeeId)?.fullNameAr) ??
      row.driverName ??
      '',
    employeeCodeOf: (row) =>
      row.driverEmployeeId === null ? '' : (people.get(row.driverEmployeeId)?.code ?? ''),
    vehicleCodeOf: (row) =>
      row.vehicleCode ?? (row.vehicleId === null ? '' : (codeOf.get(row.vehicleId) ?? '')),
    typeOf: (row) => typeName.get(row.violationTypeId) ?? '',
  };

  /*
   * PREPARING — a press whose board is not whole fetches the rest first. Both buttons are busy
   * meanwhile and a second press does nothing; the ref is what a second click in the same tick
   * reads, the state what the buttons draw.
   */
  const [preparing, setPreparing] = useState(false);
  const preparingRef = useRef(false);
  /** The parts of a press that are the same for both buttons — see `driver-report-press`. */
  const pressOf = {
    pages: list.data?.pages ?? [],
    // The board's own question, page by page — the params its pages were asked with.
    fetchPage: (page: number) => listViolations({ ...params, page }),
    filterKey: () => filterKeyRef.current,
    busy: preparingRef,
    onBusy: setPreparing,
    onFailed: (error: unknown) => toast.error(errorMessage(error, locale)),
    onFilterChanged: () => toast.error(t('fleet.violations.report.filterChanged')),
  };

  const onExport = (): void => {
    void pressDriverReport({
      ...pressOf,
      deliver: (every) =>
        saveBlob(
          buildXlsxBook(driverReportBook(every, context)),
          xlsxFilename(
            t('fleet.violations.report.driverSheet'),
            new Date().toISOString().slice(0, 10),
          ),
        ),
    });
  };
  const onPrint = (): void => {
    void pressDriverReport<PendingFleetReport>({
      ...pressOf,
      // The tab first, inside the click, saying it is being prepared — only when there are pages
      // to fetch; a whole board prints in one step, as it always did.
      open: () => openFleetReport(t('fleet.violations.report.preparing')),
      deliver: (every, tab) => {
        if (tab !== undefined) {
          tab.fill(driverReportPages(every, context));
          return;
        }
        try {
          printFleetReport(driverReportPages(every, context));
        } catch {
          toast.error(t('fleet.violations.popupBlocked'));
        }
      },
      discard: (tab) => tab.close(),
      onBlocked: () => toast.error(t('fleet.violations.popupBlocked')),
    });
  };

  return (
    <section
      data-violations-panel="driver"
      className="flex min-h-0 min-w-0 flex-col rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
    >
      {/* JUST THE HEADING. This screen carries no page title, no «السابق / التالي» and no
          «لكل صفحة» — all three by the owner's instruction, and the last of them because the box
          only ever existed to work around a pager that is itself gone. Reaching the whole answer
          is «تحميل المزيد» under the board now, so a chunk size is an implementation detail and
          not a question to put to a reader. The other screens keep their page-size box exactly
          where it has always been; nothing in `Pagination` changed for them. */}
      <h2 className="mb-4 text-center text-lg font-semibold text-slate-800 dark:text-slate-100">
        {t('fleet.violations.driverTitle')}
      </h2>

      {/* NOT IN NARROW MODE (R3, B5): no print, no Excel, no counting bar. Its reader files nothing
          and takes no report away; the board and its filters are his. */}
      {!narrow && (
        <div className="mb-3 flex items-start gap-3">
          {/* Listed LAST so an RTL row draws it on the LEFT — see the company panel for the note. */}
          <div className="order-last flex shrink-0 flex-col gap-1">
            {/* BUSY WHILE A PRESS PREPARES — fetching the pages the board has not loaded. Both
              buttons, because either press would build from the same fetch. */}
            <button
              type="button"
              data-print="driver"
              aria-label={t('common.print')}
              title={t('common.print')}
              onClick={onPrint}
              disabled={preparing}
              aria-busy={preparing}
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:cursor-wait disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              <PrinterIcon className="h-6 w-6" />
            </button>
            <button
              type="button"
              data-export="driver"
              aria-label={t('fleet.violations.exportCsv')}
              title={t('fleet.violations.exportCsv')}
              onClick={onExport}
              disabled={preparing}
              aria-busy={preparing}
              className="rounded-md p-1.5 text-emerald-600 hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 disabled:cursor-wait disabled:opacity-50 dark:text-emerald-400 dark:hover:bg-emerald-950"
            >
              <DownloadIcon className="h-6 w-6" />
            </button>
          </div>

          {/* ── count the stack ─────────────────────────────────────────────── */}
          <div
            data-driver-bar="true"
            // IT WRAPS, IT DOES NOT SCROLL. This was `overflow-x-auto`, which had two problems. The
            // owner does not want a sideways scroll in a form — «ميكونش فيه اسكرول يمين وشمال» — and
            // an `overflow-x` ancestor computes `overflow-y` to `auto` as well, which would clip the
            // car box's own dropdown: the list of codes would open inside a scroll port instead of
            // over the bar. A native `<select>` popup escaped that; a typed combobox cannot.
            className="flex min-w-0 flex-1 flex-wrap items-end gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2 dark:border-slate-700 dark:bg-slate-800/50"
          >
            <Field
              label={t('fleet.odometer.columns.vehicle')}
              required
              missing={required.isMissing('entryVehicle')}
              className={ENTRY_CELL}
            >
              {/* TYPED OR PICKED, exactly as the company half now does it — the owner asked for
                both rows: «انه يقدر يكتب برضو وهتكون واحد بس». The typing is only ever a SEARCH:
                the control commits an option or nothing, so a code no car carries still cannot be
                stored, which is what this bar needs — it files a stack of fines against one car in
                one transaction, and a typo used to mean the whole batch refused. */}
              {/* AN EQUAL SHARE, not a fixed width. See the group below. */}
              <div className="w-full">
                <VehicleCodeCombobox
                  value={formVehicleId}
                  onChange={setFormVehicleId}
                  anyStatus
                  testId="driver-entry"
                  ariaLabel={t('fleet.odometer.columns.vehicle')}
                />
              </div>
            </Field>
            {/* THE COUNTERS ARE SHUT UNTIL A CAR IS CHOSEN. The batch is filed against ONE car, so
              counting before picking one leads somewhere that cannot be saved: a reader would fill
              a date, a driver and an amount in the layer, see «1 للتسجيل» and a live-looking
              button, and never learn that the one missing thing was behind the layer they were
              working in. Refusing the first keystroke is better than explaining the dead end
              afterwards — and the field that has to be filled first is the one right beside it. */}
            {/* THE COUNTERS ARE ONE GROUP, and they wrap as one. Each was a direct child of the
              wrapping bar, so a narrow-enough bar broke the four of them across two lines —
              «عكس» and «سرعة» on the first, «تليفون» and «حزام» underneath. They are four
              readings of the SAME stack and belong on one line beside each other; the group may
              drop below the car box, but it may not split. */}
            {/* THE FIVE OF THEM FILL THE BAR, AND ALL FIVE ARE THE SAME WIDTH — «انا عاوزهم يكونوا
              كلهم ب كود السياره ماليين المكان اللى هما فيه».
              
              They were a 112px car box beside four 80px counters, which left the far end of the
              panel empty and made the code box the odd one out. Now every field is
              `flex-1 basis-0` over the same floor, so they divide the bar equally and grow with
              it: what a control gets no longer depends on what it happens to hold.
              
              The group is `flex-[4_1_1.5rem]` — four of those shares, PLUS a 24px basis. The
              basis is the load-bearing part and it is arithmetic, not taste: the group holds its
              own three 8px gaps, so at a plain `flex-[4]` the four counters divided four shares
              MINUS 24px between them and each came out 6px narrower than the car box (measured:
              102 against 96). Giving the group those 24px up front leaves exactly four shares
              for four counters, so one counter equals one car box at every width.

              It stays `flex-nowrap` for the reason it always has: the four are one reading of one
              stack and may drop below the car box together, but may not split. */}
            <div className="flex flex-[4_1_1.5rem] flex-nowrap items-end gap-2">
              {types.map((type) => (
                // THE WIDTH LIVES ON THE FIELD. `Input` is `w-full` at its base and `cn` does not
                // merge Tailwind classes, so the `w-20` this used to pass to the control sat beside
                // that `w-full` and LOST on emission order: every counter rendered 200px wide, the
                // four of them needed 800px inside a 716px panel, and «حزام» was measured at
                // `left: -18` — off the edge of its own panel, which is exactly what the owner
                // photographed. Passed here it stands, because `Field`'s wrapper carries no width
                // of its own to lose to.
                <Field key={type.id} label={type.name} className={ENTRY_CELL}>
                  <Input
                    data-driver-count={type.id}
                    aria-label={type.name}
                    disabled={formVehicleId === ''}
                    title={
                      formVehicleId === '' ? t('fleet.violations.pickVehicleFirst') : type.name
                    }
                    value={String(counts[type.id] ?? 0)}
                    onChange={(e) => setCount(type.id, e.target.value)}
                    // Its own colour, the same one its rows and its cards carry, so counting «عكس»
                    // here and reading «عكس» on the board below are visibly the same subject.
                    // Through `tone`, NOT `className`: passed as a class it landed beside the
                    // control's own `bg-white` and lost, so every counter rendered plain white while
                    // the source said otherwise.
                    tone={violationTypeColour(type.id, { index: typeIndex.get(type.id) })}
                    rule="integer"
                  />
                </Field>
              ))}
            </div>
            {formVehicleId === '' && (
              <p
                data-driver-needs-vehicle
                role="status"
                // BOUNDED, and allowed to shrink. Unbounded it demanded the width of its own
                // sentence — 283px, measured — and that was what pushed the counters onto a second
                // line long before the panel had actually run out of room. Capped and shrinkable it
                // wraps to two or three short lines at the end of the row instead, which is where
                // the owner drew it.
                className="min-w-0 max-w-[11rem] shrink self-center text-xs text-amber-600 dark:text-amber-400"
              >
                {t('fleet.violations.pickVehicleFirst')}
              </p>
            )}
            {/* NO Save here any more. Counting opens the layer, and the layer is where each fine is
              named and filed — a Save on this bar could only ever be the disabled twin of the one
              beside the cards it depends on, which is precisely the button that told a reader
              nothing about why it would not work. */}
          </div>
        </div>
      )}

      {/* ── name what was counted ─────────────────────────────────────────── */}
      {!narrow && (
        <SideLayer
          open={cards.length > 0}
          onClose={() => {
            setCounts({});
            setCards([]);
          }}
          side="right"
          // As wide as the ledger it covers, because the card below needs a whole row for the three
          // things a fine is: the day, the person, and the money.
          width="half"
          // NON-MODAL, which is what makes «five عكس and two حزام» possible at all. This opens the
          // instant the first counter is typed into, and while it was a dialog it covered the very
          // counters the reader still had to use — so a stack of mixed fines could only be entered
          // one KIND at a time. The counters stay live behind it now.
          modal={false}
          // Cards being filled in are unsaved work: a stray click on the board behind used to wipe
          // the lot. Escape and the two buttons are the ways out.
          dismissOnOutsideClick={false}
          title={t('fleet.violations.enteredTitle')}
          description={t('fleet.violations.enteredHint')}
          footer={
            <>
              <Button
                variant="secondary"
                onClick={() => {
                  setCounts({});
                  setCards([]);
                }}
              >
                {t('common.cancel')}
              </Button>
              {/* Shut only for a reader who may not record — a permission is not something they
                could fill in. A missing car or card value is named on press instead. */}
              <Button
                data-driver-save="true"
                disabled={!mayRecord}
                loading={record.isPending}
                onClick={required.guard(save)}
              >
                {t('common.save')}
              </Button>
            </>
          }
        >
          <div data-entered-panel="true">
            {cards.length === 0 ? (
              <p data-entered-empty className="py-4 text-center text-xs text-slate-400">
                {t('fleet.violations.enteredEmpty')}
              </p>
            ) : (
              <>
                <MissingFieldsBanner
                  missing={required.missing}
                  attempt={required.attempt}
                  className="mb-2"
                />
                {/* NO scroll box of its own. This was `max-h-72 overflow-y-auto`, a 288px window
                  nested inside the drawer's own scroller — and an `overflow` ancestor CLIPS the
                  absolutely-positioned dropdown of the driver picker inside each card, so the
                  list of names opened into a sliver and the control was unusable for the one
                  thing it is there for. The drawer already scrolls; one scrollbar is also the
                  better read. */}
                <ul className="space-y-2">
                  {cards.map((card) => (
                    <li
                      key={card.key}
                      data-entry-card={card.key}
                      data-entry-incomplete={missing.includes(card.key) ? 'true' : undefined}
                      // THE CARD WEARS ITS TYPE'S COLOUR — «كل مخالفة بباك جراوند مختلف». A stack of
                      // seven cards of two kinds was seven identical grey boxes told apart only by
                      // reading each heading; the colour is the one its counter above and its row
                      // below already carry, so one fine is visibly one subject all the way through.
                      // An INCOMPLETE card keeps its amber ring on top: «this will not save» has to
                      // outrank «this is a speeding fine».
                      className={cn(
                        'rounded-lg border p-2',
                        violationTypeColour(card.typeId, { index: typeIndex.get(card.typeId) }),
                        missing.includes(card.key) && 'border-amber-500 ring-1 ring-amber-500/60',
                      )}
                    >
                      <div className="mb-1.5 text-xs font-semibold">{cardLabel(card)}</div>
                      {/* THE THREE THINGS A FINE IS, on one row: the day, the person, the money.
                        They used to wrap onto three lines because the layer was 512px wide and the
                        date alone asked for 160 of it. The layer is now the width of the ledger it
                        covers, so the row fits — `min-w-0` on the middle field is what lets the
                        driver's name truncate instead of pushing the money off the end.
                        Each is a `Field` with no label, so a press with it empty turns its box red
                        and writes «حقل مطلوب» under it; `items-start` keeps the other two boxes
                        where they were when that line appears under one of them. */}
                      <div className="flex flex-nowrap items-start gap-2">
                        {/* The width is on the WRAPPER. `Input` carries its own `w-full` and `cn`
                          is a plain joiner, so a `w-36` handed to it loses — measured, the date
                          rendered 750px and squeezed the driver beside it to 26. */}
                        <Field
                          className="w-36 shrink-0"
                          missing={required.isMissing(`${card.key}:date`)}
                        >
                          <DateBox
                            label={`${cardLabel(card)} · ${t('fleet.violations.fields.date')}`}
                          >
                            <Input
                              type="date"
                              data-entry-date={card.key}
                              aria-label={`${cardLabel(card)} · ${t('fleet.violations.fields.date')}`}
                              value={card.date}
                              onChange={(e) => patchCard(card.key, { date: e.target.value })}
                              dir="ltr"
                            />
                          </DateBox>
                        </Field>
                        <Field
                          className="min-w-0 flex-1"
                          missing={required.isMissing(`${card.key}:driver`)}
                        >
                          {/* The REGISTRY, not the payroll: the server files a fine only against a
                            person who HAS a driver profile, so offering anyone else was offering a
                            400 the reader could do nothing about — «بعض الحقول تحتاج إلى مراجعة»
                            about the one field they had filled correctly. */}
                          {/* ONE driver, never several: a fine belongs to a person. `multiple` is
                            off by default, and `fullWidth` is what makes the trigger fill the
                            share of the row it was given instead of shrinking to its own text. */}
                          <RegistryDriverPicker
                            withUnknown
                            value={card.driverEmployeeId === '' ? [] : [card.driverEmployeeId]}
                            onChange={(next) =>
                              patchCard(card.key, { driverEmployeeId: next[0] ?? '' })
                            }
                            fullWidth
                            className="w-full"
                          />
                        </Field>
                        <Field
                          className="w-28 shrink-0"
                          missing={required.isMissing(`${card.key}:amount`)}
                        >
                          <MoneyInput
                            data-entry-amount={card.key}
                            aria-label={`${cardLabel(card)} · ${t('fleet.violations.fields.amount')}`}
                            placeholder={t('fleet.violations.fields.amount')}
                            value={card.amount}
                            onChange={(amount) => patchCard(card.key, { amount })}
                          />
                        </Field>
                      </div>
                    </li>
                  ))}
                </ul>
                {/* WHAT STILL STANDS BETWEEN THE CARDS AND A SAVE, in words, before Save is pressed —
                  and the CAR comes first.
                  The counters are shut until a car is picked, so this cannot be how a batch STARTS
                  any more. It is still reachable the other way round: pick a car, count, then set
                  the car back to «اختر…» with the cards already open. Named first because it
                  blocks the whole batch, where an incomplete card blocks only itself. */}
                {formVehicleId === '' && (
                  <p
                    data-entry-blocked="vehicle"
                    role="status"
                    className="mt-2 rounded-md border border-amber-500/60 bg-amber-500/10 px-2 py-1.5 text-xs text-amber-200"
                  >
                    {t('fleet.violations.entryNeedsVehicle')}
                  </p>
                )}
                {missing.length > 0 && (
                  <p
                    data-entry-blocked="cards"
                    role="status"
                    className="mt-2 rounded-md border border-amber-500/60 bg-amber-500/10 px-2 py-1.5 text-xs text-amber-200"
                  >
                    {t('fleet.violations.entryIncomplete', { count: String(missing.length) })}
                  </p>
                )}
                <div className="mt-2 flex items-center justify-between text-xs text-slate-300">
                  <span data-entered-count>
                    {t('fleet.violations.enteredCount', { count: String(cards.length) })}
                  </span>
                  <span data-entered-total className="tabular-nums">
                    {formatMoney(entryTotal(cards), 'EGP', locale)}
                  </span>
                </div>
              </>
            )}
          </div>
        </SideLayer>
      )}

      {/* ── what the board is showing ────────────────────────────────────
          FOUR filters, each with its NAME above it and all four the same width — the same shape
          the drivers registry settled on (`FilterField`). What was here before was four controls
          that each sized themselves: a car picker that grew with the codes ticked into it, a
          driver picker pinned to 11rem, a `<select>` as wide as «مخالفة مرورية» happened to be,
          and a 6rem money box — four heights of question written INSIDE four different widths,
          with a bare number floating after them. Nothing said which of them was set.

          `flex-1 basis-0` is what makes them equal: the share of the row a control gets no longer
          depends on how long its own words are. And with the question written above, each control
          only has to hold an ANSWER — «الكل», a code, a name — which is short. */}
      {/* NOT `singleRow`: with «السنة» this half holds SIX filters, and once the two halves sit side
          by side (2xl) a half is ~550-740px — six 6rem floors do not fit before ~1860px, and
          `flex-nowrap` would push the row off the panel. Wrapping is free when they fit: every
          field is `flex-1 basis-0`, so a line breaks only where the floors no longer fit. In the
          narrow screen (a branch reader, R3) this half takes the whole width, so the row is one
          line at every desktop width. */}
      <FilterBar
        trailing={
          <>
            {/* CLEARS this half's filters — it called `refetch()` before, which changed nothing a
                reader could see. See the company panel for the full note. Rendered here rather
                than through `FilterBar`'s own `onClear` so the button keeps the hook the tests
                press it by. */}
            {hasActiveFilters && (
              <button
                type="button"
                data-driver-clear="true"
                aria-label={t('common.filters.clear')}
                title={t('common.filters.clear')}
                onClick={onClear}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-red-300 bg-red-50 text-red-700 transition-colors hover:bg-red-100 hover:text-red-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 dark:border-red-800 dark:bg-red-950 dark:text-red-300 dark:hover:bg-red-900"
              >
                <ResetIcon className="h-4 w-4" />
              </button>
            )}
            {/* HOW MANY the bar just matched — beside the question, not inside the table. */}
            <span
              data-driver-count-badge
              role="status"
              title={t('fleet.violations.matchedCount')}
              className="whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-sm font-medium tabular-nums text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              {latinNumber(meta?.totalItems ?? 0)}
            </span>
          </>
        }
      >
        {/* «السنة» — FIRST, as on the company half beside it: the two bars read the same way. Its
            floor holds two chosen years («2025، 2026») rather than «…25»: the picked years are the
            answer this box exists to show. */}
        <FilterField
          label={t('fleet.violations.fields.year')}
          active={years.length > 0}
          className={YEAR_CELL}
          density={TIGHT}
        >
          <div data-driver-years={years.join(',')} className="w-full">
            <MultiSelect
              clearable
              label={t('fleet.violations.fields.year')}
              placeholder={t('common.filters.all')}
              options={offeredYears.map((y) => ({ value: String(y), label: String(y) }))}
              value={[...years]}
              onChange={(next) => onYearsChange?.(next)}
              showSelectedValues
              chips
              searchThreshold={0}
              density={TIGHT}
              fullWidth
              className="w-full"
            />
          </div>
        </FilterField>
        {(from !== null || to !== null) && (
          <FilterField
            label={t('fleet.violations.fields.period')}
            active
            className="shrink-0"
            density={TIGHT}
          >
            <button
              type="button"
              data-driver-period={`${from ?? ''}..${to ?? ''}`}
              onClick={onPeriodClear}
              aria-label={`${t('common.remove')} ${t('fleet.violations.fields.period')} ${periodWords}`}
              className="inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-lg border border-brand-300 bg-brand-50 px-2 text-sm font-medium tabular-nums text-brand-700 hover:bg-brand-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 dark:border-brand-800 dark:bg-brand-950 dark:text-brand-300 dark:hover:bg-brand-900"
            >
              {periodWords}
              <span aria-hidden="true">×</span>
            </button>
          </FilterField>
        )}
        <FilterField
          label={t('fleet.vehicles.fields.code')}
          active={vehicleCodes.length > 0}
          className={CELL}
          density={TIGHT}
          action={
            // «لما ادوس على الزرار دا يجيب اللى ف مخالفات تتحملها الشركة وفلتر بيهم» — offered
            // while the company half is narrowed to cars this half is not, and gone once they
            // match; picking more cars over there brings it back.
            offerCompanyCars ? (
              <button
                type="button"
                data-use-company-cars
                onClick={() => onVehicleCodesChange([...companyVehicleCodes])}
                title={t('fleet.violations.useCompanyCarsHint')}
                className="whitespace-nowrap rounded bg-brand-50 px-1 text-[11px] font-semibold text-brand-700 dark:bg-brand-950 hover:bg-brand-50 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 dark:text-brand-300 dark:hover:bg-brand-950"
              >
                {t('fleet.violations.useCompanyCars', {
                  count: String(companyVehicleCodes.length),
                })}
              </button>
            ) : undefined
          }
        >
          <VehicleCodeFilter
            value={vehicleCodes}
            onChange={onVehicleCodesChange}
            {...(boardCodeOptions === undefined ? {} : { options: boardCodeOptions })}
            placeholder={t('common.filters.all')}
            density={TIGHT}
            fullWidth
            className="w-full"
          />
        </FilterField>
        {/* SEVERAL drivers, picked by name or code — the same control the drivers registry uses, so
            an operator who knows one knows this one. It replaced a single-value search box that
            was both narrower than the question and, sending the wrong parameter name, broken. */}
        <FilterField
          label={t('fleet.violations.fields.driver')}
          active={driverEmployeeIds.length > 0}
          className={CELL}
          density={TIGHT}
        >
          <RegistryDriverPicker
            withUnknown
            value={driverEmployeeIds}
            onChange={(next) => onDriverChange(next.length === 0 ? null : next.join(','))}
            multiple
            placeholder={t('common.filters.all')}
            density={TIGHT}
            fullWidth
            className="w-full"
          />
        </FilterField>
        {/* The NOUN. «اختر نوع المخالفة» is an instruction, and an instruction reads wrong as
            the name of a filter — a bar's labels say WHAT each column asks about, not what to do
            about it. The imperative still belongs inside the control, as its empty row. */}
        <FilterField
          label={t('fleet.violations.fields.type')}
          active={typeIds.length > 0}
          className={CELL}
          density={TIGHT}
        >
          {/* SEVERAL kinds at once. A clerk reconciling a stack asks «speeding and seatbelt», and
              a single-value dropdown made them ask twice and add the two answers up by hand. The
              options are the driver side of the live catalog — the same list the counters above
              are built from, so the bar filters by exactly what it can file. */}
          <MultiSelect
            clearable
            label={t('fleet.violations.fields.type')}
            placeholder={t('common.filters.all')}
            options={typeOptions}
            value={typeIds}
            onChange={onTypeChange}
            showSelectedValues
            chips
            searchThreshold={0}
            density={TIGHT}
            fullWidth
            className="w-full"
          />
        </FilterField>
        {/* «الحالة» — settled or still outstanding. The tick is the commonest thing a clerk
            changes on this board and «what is still open» the commonest question they ask of it,
            which was answerable only by reading every row's tick on every page. */}
        <FilterField
          label={t('fleet.violations.columns.settledState')}
          active={settled !== ''}
          className={CELL}
          density={TIGHT}
        >
          <Select
            aria-label={t('fleet.violations.columns.settledState')}
            data-driver-settled
            value={settled}
            onChange={(e) => onSettledChange(e.target.value || null)}
            density={TIGHT}
          >
            <option value="">{t('common.filters.all')}</option>
            <option value="true">{t('fleet.violations.settled')}</option>
            <option value="false">{t('fleet.violations.outstanding')}</option>
          </Select>
        </FilterField>
        <FilterField
          label={t('fleet.violations.fields.amount')}
          active={amount !== ''}
          className={CELL}
          density={TIGHT}
        >
          <DebouncedInput
            aria-label={t('fleet.violations.fields.amount')}
            title={t('fleet.violations.fields.amount')}
            value={amount}
            onValueChange={(next) => onAmountChange(next || null)}
            rule="decimal"
            density={TIGHT}
          />
        </FilterField>
      </FilterBar>

      {/* The BOARD scrolls, not the page — the filters above it and the totals below it stay put,
          which is what makes this half readable beside the other one.

          The scrolling is the TABLE's own (`stickyHead`), not this box's, so the head can stay in
          view while the rows move under it — «عاوز اثبت راس الجدول بتاع السواقيين». A wrapper that
          scrolled here instead would carry the head away with it, whatever the head was told to
          do: sticky sticks to the nearest scrolling ancestor, and that would be this div. */}
      {/* «امسح اللى اختارته كله»: the ticks are a multi-pick too. The header box cannot undo a
          partial pick — clicking it while some rows are ticked selects them ALL — so a ticked
          ledger says how many are ticked and offers to clear them in one press. */}
      {mayMove && selection.count > 0 && (
        <div
          data-ledger-selection="true"
          className="mb-2 flex items-center gap-2 rounded-lg border border-brand-200 bg-brand-50 px-3 py-1.5 text-sm dark:border-brand-900/60 dark:bg-brand-950/40"
        >
          <span className="font-medium text-brand-800 dark:text-brand-200">
            {t('bulk.selected', { n: selection.count })}
          </span>
          <button
            type="button"
            data-ledger-clear="true"
            onClick={selection.clear}
            className="ms-auto rounded-md px-2 py-0.5 font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
          >
            {t('common.filters.clearAll')}
          </button>
        </div>
      )}
      <div className="min-h-0 flex-1">
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(row) => row.id}
          loading={list.isLoading}
          error={list.isError ? list.error : undefined}
          onRetry={() => void list.refetch()}
          sort={sorts}
          onSortChange={onSortChange}
          dense
          stickyHead
          // A date, a three-digit code, a chip, a short badge and two icon buttons — none of them
          // is the 7.5rem the default floor reserves, and at that floor this board demanded more
          // width than half a screen has and scrolled sideways for columns that would have fitted.
          minColumnWidth={5}
          tightGutter
          // Ticking is what makes «several fines» a thing a reader can pick up at all.
          {...(mayMove ? { selection } : {})}
          // THE ROW IS THE DRAG SOURCE, and it carries the selection it belongs to. A row that is
          // not ticked drags only itself and leaves the ticks alone — see `violation-drag`.
          {...(mayMove
            ? {
                rowProps: (row: FleetViolationDto) => ({
                  draggable: true,
                  'data-violation-drag': row.id,
                  onDragStart: (e: DragEvent<HTMLTableRowElement>) => {
                    const ids = draggedIds(row.id, selection.selectedIds);
                    e.dataTransfer.setData(VIOLATION_DRAG_TYPE, JSON.stringify(ids));
                    e.dataTransfer.effectAllowed = 'move';
                  },
                  className: 'cursor-grab active:cursor-grabbing',
                }),
              }
            : {})}
          // Collected is a STATE OF THE ROW, so the row carries it — the tick is where you change
          // it, the tint is how the board reads at a glance. A fine from the old book is GREEN
          // instead, settled or not («ويكون الصف لونه اخضر») — `violationRowTone` says why the
          // two are different greens and why a row gets exactly one of them.
          rowClassName={violationRowTone}
        />
      </div>
      {meta !== undefined && meta.totalItems > 0 && (
        <>
          {/* No total in narrow mode (B5): his rows are the «مجهول» ones and his own, not a sum
              anyone reads the ledger by. */}
          {!narrow && (
            <table className="mt-2 w-full border-collapse text-sm">
              <tbody>
                <tr className="border-t border-slate-200 dark:border-slate-800">
                  <td className="px-3 py-2 text-sm text-slate-700 dark:text-slate-200">
                    {t('fleet.violations.lines.drivers')}
                  </td>
                  {/* WHAT THE FILTER FINDS, ADDED UP — every row, all pages, from the server
                    (`meta.totalAmount`), never a sum of the rows loaded so far: past a hundred
                    fines that sum was short of the dashboard's «قائمة على السائقين» (D03). It
                    follows the filter, «الحالة» included — «ما انا عاوز كل حاجه تظهر على حسب
                    الفلاتر اللى انا عاملها»: «الكل» is collected + owed, «غير محصّل» what is owed
                    (the dashboard's links ask that, so there it is still the dashboard's figure),
                    «محصّل» what was collected. «مجهول» fines are in it — they are on the board. */}
                  <td
                    data-driver-total
                    className="px-3 py-2 text-end text-sm font-semibold tabular-nums text-slate-700 dark:text-slate-200"
                  >
                    {formatMoney(meta.totalAmount, 'EGP', locale)}
                  </td>
                </tr>
              </tbody>
            </table>
          )}

          {/* HOW MUCH OF THE ANSWER IS ON SCREEN, and the way to the rest.
              This is what stands in for «السابق / التالي», which the owner asked to be gone: the
              board grows downward instead of swapping its contents, so nothing is ever a page
              away. The pair of numbers is the point — the count beside the filters used to say
              «440» over a hundred visible rows with no control anywhere to reach the others, and a
              count that is true and unreachable is worse than no count.

              It is the idiom the users screen's activity timeline already uses (`useUserTimeline`
              + «تحميل الأقدم»), not a new one invented here. */}
          <div className="mt-2 flex items-center justify-between gap-3 px-3 pb-1">
            <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
              <span
                data-driver-loaded
                role="status"
                className="text-xs text-slate-500 dark:text-slate-400"
              >
                {loadState.complete
                  ? t('fleet.violations.allLoaded', {
                      total: latinNumber(loadState.total),
                    })
                  : t('fleet.violations.loadedOf', {
                      shown: latinNumber(loadState.shown),
                      total: latinNumber(loadState.total),
                    })}
              </span>
              {/* WHAT THE GREEN MEANS, on the line that is already here — this board is read beside
                  the company's, and a line of its own would take a row of fines off both. Shown
                  only while a fine from the old book is actually on screen. */}
              {rows.some((row) => row.fromOldBook) && <FromOldBookLegend />}
            </div>
            {list.hasNextPage === true && (
              <Button
                size="sm"
                variant="secondary"
                data-driver-load-more="true"
                loading={list.isFetchingNextPage}
                onClick={() => void list.fetchNextPage()}
              >
                {t('fleet.violations.loadMore')}
              </Button>
            )}
          </div>

          {/* A page that fails AFTER rows are on screen must not wipe them — the board keeps what
              it has and reports the failure under it, the same way the activity timeline does. */}
          {list.isError && rows.length > 0 && (
            <p className="px-3 pb-2 text-xs text-red-600 dark:text-red-400">
              {t('fleet.violations.loadMoreFailed')}
            </p>
          )}
        </>
      )}
      {may.nameDriver && (
        <NameViolationDriverDialog violation={naming} onClose={() => setNaming(null)} />
      )}
    </section>
  );
};
