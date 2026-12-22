// خصم الإيصالات — the papers the driver brings back: fuel off the car's card or out of the custody
// fund, tyres, washing and maintenance («صيانة») out of the fund. Entry is a modal («الادخال يكون فى
// مودال»).
//
// «حسن الui زى شاشة السيارات و السواقيين»: no page title — a toolbar with the count, the
// «الإحصائيات» toggle, the Excel / PDF pill and «إيصال جديد»; the dark filter bar; the boards'
// table. The totals sit BETWEEN the filters and the table, as asked, behind «الإحصائيات».
//
// A receipt the custody fund paid may be a line of a custody memo («المذكرات»): the row names the
// memo under «العهدة», and its bin is locked — a receipt is taken off its memo before it is deleted,
// and never once that memo is replenished. The form locks what the memo holds (ReceiptDialog).
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  FLEET_RECEIPT_KINDS,
  type FleetReceiptDto,
  type FleetReceiptTotalsDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { PageContainer } from '../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { BOARD_FRAME, BOARD_TABLE_FILL } from '../components/board-scroll';
import { FleetPager } from '../components/FleetPager';
import { Button } from '../../../shared/ui/Button';
import { Badge } from '../../../shared/ui/Badge';
import { Dialog } from '../../../shared/ui/Dialog';
import { Input } from '../../../shared/ui/form';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { Spinner } from '../../../shared/ui/Spinner';
import { toast } from '../../../shared/ui/toast/toast-store';
import { ACTION_GROUP, actionTone } from '../components/row-actions-look';
import { SquarePenIcon, Trash2Icon } from '../components/row-action-icons';
import { formatMoneyParts } from '../../../shared/lib/format';
import { latinDate, latinNumber } from '../lib/fleet-figures';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { errorMessage } from '../../../shared/lib/errors';
import { cn } from '../../../shared/lib/cn';
import * as fleetApi from '../api/fleet-api';
import { useDeleteReceipt, useReceiptSummary, useReceipts } from '../api/fleet-queries';
import { DARK_FILTER_BAR, pickOne } from '../components/dark-filter-bar';
import { FILTER_ICON, FilterWithIcon } from '../components/FilterWithIcon';
import { FigureChip, moneyChip } from '../components/FleetFigures';
import { BoardIcon, NUM, PATH, ymd } from '../components/FuelCardBoard';
import { DARK_TABLE } from './VehiclesListPage';
import { VehicleCodeFilter } from '../components/VehicleCodeFilter';
import { DriverCell } from '../components/DriverPerson';
import { VehicleHoverCode } from '../components/VehicleHoverCard';
import { FuelCompanyLogo } from '../components/FuelCardTiles';
import { ReceiptDialog } from '../components/ReceiptDialog';
import { ReceiptImageCell, ReceiptImagePreviewDialog } from '../components/ReceiptImageCell';
import { receiptCardOwner } from '../lib/receipt-cards';
import { maskCardNumber } from '../lib/fuel-card-number';
import { fetchFilteredRows, filtersOnly, saveSheet } from '../lib/fleet-sheet';
import { printFleetReport, reportMoney } from '../lib/fleet-report-print';
import { useReportSignatories } from '../lib/use-report-signatories';
import { clickSort, readSorts, sortQuery, writeSorts } from '../lib/table-sort';
import { readList, writeList } from '../../../shared/lib/list-param';
import { CatalogMultiSelect } from '../components/CatalogMultiSelect';
import { VehicleSetChip } from '../components/VehicleSetChip';
import { BranchFilterSelect } from '../../hr/recruitment/shared/BranchFilterSelect';
import { useFleetBranchFilter } from '../lib/use-reader-branches';
import {
  CLEAR_VEHICLE_SET,
  hasVehicleSet,
  useVehicleTypeOptions,
  vehicleSetReaders,
  vehicleSetQuery,
} from '../lib/vehicle-set-params';
import { receiptMemoState } from '../lib/receipt-memo-lock';
import { writeRefusalOf } from '../lib/write-refusal';
import { LockedRowAction } from '../components/LockedRowAction';
import { ReceiptMemoChip } from '../components/ReceiptMemoChip';

const REMEMBERED_FILTERS = [
  'from',
  'to',
  'vehicleCodes',
  'kind',
  'source',
  'driver',
  'type',
  'operation',
  'branch',
  'size',
  'sort',
] as const;
const DEFAULT_PAGE_SIZE = 25;
const DEFAULT_SORT = 'date:desc';
const csv = (raw: string | null): string[] => (raw ?? '').split(',').filter((v) => v !== '');
const one = (value: string): string[] => (value === '' ? [] : [value]);
/** Litres, two decimals, Latin digits — beside the money, which prints the same way. */
const litresText = (value: number): string => value.toFixed(2);
/**
 * «تحسين شكل البيانات فى جداول … خصم الايصالات»: litres in the TABLE as the vehicles and drivers
 * boards write a figure — Latin digits, grouped with a comma, two decimals («1,037.10») — and in
 * the totals' note too. The printed sheet keeps `litresText`.
 */
const LITRES = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
/** «كم» — a whole number, grouped like every figure on the board («154,320»). */
const KM = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
/** The boards' figure: monospace, tabular, never broken over two lines. */
const FIGURE = cn('whitespace-nowrap', NUM);
/** An empty cell, as the boards draw one. */
const DASH = <span className="text-slate-400">—</span>;

/** Every filter is `density="tight"`, as on the vehicles board. */
const TIGHT = 'tight' as const;

/** The board's toolbar buttons, from the vehicles screen. */
const BRAND_BUTTON =
  'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-brand-500/50 bg-brand-500/15 px-2 py-1.5 text-[11px] font-bold text-brand-700 transition hover:bg-brand-500/25 active:scale-95 sm:gap-1.5 sm:px-3 sm:py-2 sm:text-xs dark:text-brand-200';
const PILL_BUTTON =
  'inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-semibold text-slate-800 transition active:scale-95 disabled:opacity-50 sm:gap-1.5 sm:px-2.5 sm:py-1.5 sm:text-xs dark:text-slate-200';
const ADD_BUTTON =
  'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-gradient-to-r from-brand-700 to-brand-500 px-2 py-1.5 text-[11px] font-black text-white shadow-md shadow-brand-700/30 transition hover:from-brand-600 hover:to-brand-400 sm:gap-1.5 sm:px-3.5 sm:py-2 sm:text-xs active:scale-95';

/** The vehicles board's table, as the drivers board wears it — no column lines, Cairo bold. */
const RECEIPTS_TABLE = cn(
  DARK_TABLE,
  BOARD_TABLE_FILL,
  // «شيل الخطوط اللى بين العواميد»: no line between the columns.
  '[&_td+td]:!border-s-0 [&_th+th]:!border-s-0',
  // «خلى الكلام bold»: every value heavy, the Arabic in Cairo's own bold.
  "[&_td]:[font-family:'Cairo',ui-sans-serif,sans-serif] [&_td_*]:!font-bold",
);

/**
 * «العهدة», or — a fuel receipt the fund paid that names «الشركة» — «العهدة (شل أوت)»: the same
 * words on the table and on both sheets. A receipt with no company stays plain «العهدة».
 */
export const custodySourceLabel = (
  row: Pick<FleetReceiptDto, 'company'>,
  t: (key: string, params?: Record<string, string | number>) => string,
): string =>
  row.company === null
    ? t('fleet.receipts.source.custody')
    : t('fleet.receipts.source.custodyCompany', {
        company: t(`fleet.fuelCards.company.${row.company}`),
      });

/**
 * «الكارت وطنية •••• 0003» or «العهدة» («العهدة (شل أوت)» with its company). A card that is not on
 * the receipt's own car — «كارت اخر» — says where it sits: «(كارت 160)», or its name on no car
 * «(سفر 1)».
 */
export const ReceiptSourceCell = ({ row }: { row: FleetReceiptDto }): JSX.Element => {
  const t = useT();
  if (row.source === 'card' && row.cardCompany !== null) {
    const owner = receiptCardOwner(row, (code) => t('fleet.receipts.cardOf', { code }));
    return (
      <span className="inline-flex items-center gap-2">
        <FuelCompanyLogo company={row.cardCompany} size="sm" />
        <span className={FIGURE} dir="ltr">
          {maskCardNumber(row.cardNumber ?? '')}
        </span>
        {owner !== null && (
          <span
            data-receipt-card-owner="true"
            className="whitespace-nowrap text-xs text-slate-500 dark:text-slate-400"
          >
            ({owner})
          </span>
        )}
      </span>
    );
  }
  // A source, not a state: the boards keep green, amber and red for states.
  return <Badge tone="neutral">{custodySourceLabel(row, t)}</Badge>;
};

/**
 * «الإجمالي» — every receipt of the filtered set, card and custody together, added in whole
 * piastres: the figure the dashboard's «مصروف التشغيل» shows for the same period and cars (R2
 * `opex.total` = card + custody), and so the figure its link opens on.
 */
export const receiptsGrandTotal = (totals: FleetReceiptTotalsDto): number =>
  (Math.round(totals.cardTotal * 100) + Math.round(totals.custodyTotal * 100)) / 100;

/**
 * The sums behind «الإحصائيات» — the server's, over the whole filtered set, never the page: the
 * total of them all, then the fund, the cards, fuel with its litres, and tyres, washing and
 * maintenance together — the three kinds the fund alone pays for.
 */
export const ReceiptFigures = ({ totals }: { totals: FleetReceiptTotalsDto }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  return (
    <section
      data-receipt-figures="true"
      // The total over a row of its own, the four parts under it — on one row from `lg` — and all
      // five on one row from `xl`, the sums a size down there (back to `text-2xl` from 1,800px).
      // Should a sum still not fit, «ج.م.» goes under it rather than off the tile.
      className="grid shrink-0 animate-drop-in grid-cols-2 gap-3 lg:grid-cols-4 xl:grid-cols-5 xl:[&_.text-2xl]:text-xl min-[1800px]:[&_.text-2xl]:text-2xl [&_.items-baseline]:flex-wrap"
    >
      <div className="col-span-2 lg:col-span-4 xl:col-span-1" data-receipt-figure="all">
        <FigureChip
          icon={PATH.trend}
          iconClass="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
          label={t('fleet.receipts.totals.all')}
          {...moneyChip(receiptsGrandTotal(totals), locale)}
        />
      </div>
      {/* A sum of money takes the whole row on a phone, so «ج.م.» stays on the tile. */}
      <div className="col-span-2 sm:col-span-1">
        <FigureChip
          icon={PATH.box}
          iconClass="bg-blue-500/10 text-blue-600 dark:text-blue-400"
          label={t('fleet.receipts.totals.custody')}
          {...moneyChip(totals.custodyTotal, locale)}
        />
      </div>
      <div className="col-span-2 sm:col-span-1">
        <FigureChip
          icon={PATH.card}
          iconClass="bg-cyan-500/10 text-cyan-600 dark:text-cyan-400"
          label={t('fleet.receipts.totals.card')}
          {...moneyChip(totals.cardTotal, locale)}
        />
      </div>
      <div className="col-span-2 sm:col-span-1">
        <FigureChip
          icon={FILTER_ICON.charge}
          iconClass="bg-amber-500/10 text-amber-600 dark:text-amber-400"
          label={t('fleet.receipts.totals.fuel')}
          {...moneyChip(totals.fuelTotal, locale)}
          note={t('fleet.receipts.fields.litres', { litres: LITRES.format(totals.fuelLitres) })}
        />
      </div>
      <div className="col-span-2 sm:col-span-1">
        <FigureChip
          icon={FILTER_ICON.motor}
          iconClass="bg-slate-500/10 text-slate-600 dark:text-slate-300"
          label={t('fleet.receipts.totals.tyresWash')}
          {...moneyChip(totals.tyresTotal + totals.washTotal + totals.maintenanceTotal, locale)}
        />
      </div>
    </section>
  );
};

export const ReceiptsPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);
  const signatories = useReportSignatories();

  const from = sp.get('from') ?? '';
  const to = sp.get('to') ?? '';
  const vehicleCodes = csv(sp.get('vehicleCodes'));
  const kinds = csv(sp.get('kind'));
  const source = sp.get('source') ?? '';
  const driver = sp.get('driver') ?? '';
  // The cars a dashboard figure was counted over — «النوع» · «التشغيل» · «الفرع» — resolved by the
  // server against the registry, so the rows here are the ones the figure counted.
  // «الفرع» offers the reader's own branches only and is not drawn for one; a pick outside them
  // (a remembered filter, an old link) is dropped, so the board reads the reach (fleet A7).
  const branchFilter = useFleetBranchFilter(readList(sp, 'branch'), 'fleetReceipt.view');
  const vehicleSet = {
    typeIds: readList(sp, 'type'),
    operationIds: readList(sp, 'operation'),
    branchIds: branchFilter.branchIds,
  };
  const narrowedToSet = hasVehicleSet(vehicleSet);
  // The types list and the operations catalog are their own endpoints' (TYPE_READERS /
  // OPERATION_READERS), not this screen's guard: never asked for without them.
  const sets = vehicleSetReaders(can);
  const typeOptions = useVehicleTypeOptions(narrowedToSet && sets.types);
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
  const changeSort = (by: string): void => {
    patch({ sort: writeSorts(clickSort(sortParam, DEFAULT_SORT, by)) }, false);
  };
  const hasActiveFilters =
    from !== '' ||
    to !== '' ||
    vehicleCodes.length > 0 ||
    kinds.length > 0 ||
    source !== '' ||
    driver !== '' ||
    narrowedToSet;

  const filters = useMemo(
    () => ({
      from: from || undefined,
      to: to || undefined,
      vehicleCodes: vehicleCodes.length > 0 ? vehicleCodes : undefined,
      kind: kinds.length > 0 ? kinds : undefined,
      source: source || undefined,
      driver: driver || undefined,
      ...vehicleSetQuery(vehicleSet),
    }),
    [paramsKey],
  );
  const params = useMemo(
    () => ({ ...filters, page, pageSize, ...sortQuery(sorts) }),
    [filters, page, pageSize, sorts],
  );
  const { data, isLoading, isError, error, refetch } = useReceipts(params);
  const summary = useReceiptSummary(filters);
  const rows = data?.items ?? [];

  const [editing, setEditing] = useState<FleetReceiptDto | null>(null);
  const [adding, setAdding] = useState(false);
  const [previewing, setPreviewing] = useState<FleetReceiptDto | null>(null);
  const [deleting, setDeleting] = useState<FleetReceiptDto | null>(null);
  // One file at a time; the pressed one spins while the rows are gathered.
  const [exporting, setExporting] = useState<'excel' | 'pdf' | null>(null);
  // The totals open from the toolbar, closed on the way in.
  const [statsOpen, setStatsOpen] = useState(false);
  const remove = useDeleteReceipt();
  const confirmDelete = async (): Promise<void> => {
    if (deleting === null) return;
    try {
      await remove.mutateAsync(deleting.id);
    } catch (failure) {
      // Put on a custody memo since the list was read: said in so many words, and the list read
      // again so the row shows its memo and its locked bin. Anything else keeps the usual toast.
      if (writeRefusalOf(failure) !== 'locked') throw failure;
      toast.error(t('fleet.receipts.memo.refusedDelete'));
      setDeleting(null);
      void refetch();
      return;
    }
    toast.success(t('fleet.receipts.deleted'));
    setDeleting(null);
  };
  // A save the memo refused (ReceiptDialog): the receipt is read again and the form opens on what
  // it is now — its memo, and what that memo locks — instead of on what it was.
  const reloadEditing = async (): Promise<void> => {
    const id = editing?.id;
    if (id === undefined) return;
    const fresh = await refetch();
    setEditing(fresh.data?.items.find((row) => row.id === id) ?? null);
  };

  const kindLabel = (row: FleetReceiptDto): string => t(`fleet.receipts.kind.${row.kind}`);
  const fuelLabel = (row: FleetReceiptDto): string =>
    row.fuelType === null ? '' : t(`fleet.receipts.fuelType.${row.fuelType}`);
  // The sheets' «الخصم من»: the card as the table names it, its owner too when it is another car's
  // or on no car — «وطنية 7045… (كارت 160)»; the fund with its company — «العهدة (شل أوت)».
  const sourceLabel = (row: FleetReceiptDto): string => {
    if (row.source !== 'card') return custodySourceLabel(row, t);
    const owner = receiptCardOwner(row, (code) => t('fleet.receipts.cardOf', { code }));
    const card = `${t(`fleet.fuelCards.company.${row.cardCompany ?? 'wataniya'}`)} ${row.cardNumber ?? ''}`;
    return owner === null ? card : `${card} (${owner})`;
  };
  /** «2026/10/01», «1,037.10»: one figure on the row, in the boards' figure — see `FIGURE`. */
  const figure = (text: string): JSX.Element => (
    <span dir="ltr" className={FIGURE}>
      {text}
    </span>
  );

  // «تحسين شكل البيانات»: the drivers board's table — every value and header CENTRED, a date year
  // first with slashes, every figure in Latin digits with a comma, the car's code bold, an empty
  // cell a grey dash, and the driver drawn as the drivers board draws one (badge, name, code). The
  // row's actions stay at its end.
  const columns: Column<FleetReceiptDto>[] = [
    {
      key: 'date',
      align: 'center',
      header: t('fleet.receipts.columns.date'),
      sortable: true,
      render: (row) => figure(ymd(row.date)),
    },
    {
      key: 'vehicleCode',
      align: 'center',
      header: t('fleet.odometer.columns.vehicle'),
      sortable: true,
      // The code's own element is the car card's trigger — the car the receipt is on.
      render: (row) =>
        row.vehicleCode === null ? (
          DASH
        ) : (
          <VehicleHoverCode
            vehicleId={row.vehicleId}
            code={row.vehicleCode}
            dir="ltr"
            className={cn('text-sm font-bold', FIGURE)}
          />
        ),
    },
    {
      key: 'driverName',
      align: 'center',
      header: t('fleet.receipts.columns.driver'),
      sortable: true,
      // The person Fleet knows (badge, name, code), or — a name typed for somebody the roster does
      // not carry — that name, grey; or a dash.
      render: (row) => <DriverCell employeeId={row.driverEmployeeId} name={row.driverName} />,
    },
    {
      key: 'kind',
      align: 'center',
      header: t('fleet.receipts.columns.kind'),
      sortable: true,
      render: (row) => (
        <span className="inline-flex items-center gap-2">
          <Badge tone={row.kind === 'fuel' ? 'info' : 'neutral'}>{kindLabel(row)}</Badge>
          {row.fuelType !== null && <span className="text-sm">{fuelLabel(row)}</span>}
        </span>
      ),
    },
    {
      key: 'source',
      align: 'center',
      header: t('fleet.receipts.columns.source'),
      sortable: true,
      // A receipt on a custody memo: «العهدة», and under it «مذكرة رقم 7».
      render: (row) =>
        row.memo == null ? (
          <ReceiptSourceCell row={row} />
        ) : (
          <span className="inline-flex flex-col items-center gap-1">
            <ReceiptSourceCell row={row} />
            <ReceiptMemoChip memo={row.memo} />
          </span>
        ),
    },
    {
      key: 'amount',
      header: t('fleet.receipts.columns.amount'),
      sortable: true,
      align: 'center',
      // Money keeps the money formatter — Latin digits, grouped, «ج.م.» — in the boards' figure,
      // read in the page's own direction so «ج.م.» stays where the sentence puts it.
      // The figure in the boards' monospace, «ج.م.» beside it in the page's type — a monospace
      // «ج.م.» sets its dots wide apart (see `formatMoneyParts`).
      render: (row) => {
        const { figure: amount, currency } = formatMoneyParts(row.amount, 'EGP', locale);
        return (
          <span className="inline-flex items-baseline gap-1">
            <span className={FIGURE}>{amount}</span>
            <span className="text-xs text-slate-500 dark:text-slate-400">{currency}</span>
          </span>
        );
      },
    },
    {
      key: 'litres',
      header: t('fleet.receipts.columns.litres'),
      sortable: true,
      align: 'center',
      render: (row) => (row.litres === null ? DASH : figure(LITRES.format(row.litres))),
    },
    {
      // «كم» — the odometer the paper wrote at the pump, a whole number in Latin digits.
      key: 'odometer',
      header: t('fleet.receipts.columns.odometer'),
      sortable: true,
      align: 'center',
      render: (row) => (row.odometer === null ? DASH : figure(KM.format(row.odometer))),
    },
    {
      key: 'image',
      align: 'center',
      header: t('fleet.receipts.columns.image'),
      // The cell's buttons sit in a block row of their own; an inline box lets the column centre it.
      render: (row) => (
        <span className="inline-flex">
          <ReceiptImageCell row={row} onPreview={setPreviewing} />
        </span>
      ),
    },
    {
      key: 'actions',
      header: t('fleet.vehicles.columns.actions'),
      align: 'center',
      // «اعملى الالوان دى»: the pen and the bin in the owner's box (`row-actions-look`). A receipt
      // on a custody memo keeps its pen (the form locks what the memo holds); its bin stays in its
      // place, faded, saying why.
      render: (row) => (
        <span className={ACTION_GROUP} data-row-actions="receipt">
          {can('fleetReceipt.edit') && (
            <button
              type="button"
              data-receipt-edit={row.id}
              className={actionTone('edit')}
              aria-label={t('fleet.receipts.edit')}
              title={t('fleet.receipts.edit')}
              onClick={() => setEditing(row)}
            >
              <SquarePenIcon className="h-4 w-4" />
            </button>
          )}
          {can('fleetReceipt.delete') &&
            (row.memo != null ? (
              <LockedRowAction
                kind="delete"
                reason={t(
                  {
                    none: 'fleet.receipts.memo.lockedDelete',
                    pending: 'fleet.receipts.memo.lockedDelete',
                    held: 'fleet.receipts.memo.lockedDeleteHeld',
                    replenished: 'fleet.receipts.memo.lockedDeleteReplenished',
                  }[receiptMemoState(row)],
                  { no: row.memo.no },
                )}
                mark="receipt-delete"
              >
                <Trash2Icon className="h-4 w-4" />
              </LockedRowAction>
            ) : (
              <button
                type="button"
                data-receipt-delete={row.id}
                className={actionTone('delete')}
                aria-label={t('common.delete')}
                title={t('common.delete')}
                onClick={() => setDeleting(row)}
              >
                <Trash2Icon className="h-4 w-4" />
              </button>
            ))}
        </span>
      ),
    },
  ];

  const header = [
    t('fleet.receipts.columns.date'),
    t('fleet.odometer.columns.vehicle'),
    t('fleet.receipts.columns.driver'),
    t('fleet.receipts.columns.kind'),
    t('fleet.receipts.columns.source'),
    t('fleet.receipts.columns.amount'),
    t('fleet.receipts.columns.litres'),
    t('fleet.receipts.columns.odometer'),
  ];
  const allRows = () =>
    fetchFilteredRows((pageNo, size) =>
      fleetApi.listReceipts({ ...filtersOnly(params), page: pageNo, pageSize: size }),
    );
  const writeSheet = async (): Promise<void> => {
    const all = await allRows();
    saveSheet({
      name: t('fleet.nav.receipts'),
      serialHeader: t('fleet.violations.report.serial'),
      header,
      rows: all.map((row) => [
        latinDate(row.date, locale),
        row.vehicleCode ?? '',
        row.driverName ?? '',
        `${kindLabel(row)} ${fuelLabel(row)}`.trim(),
        sourceLabel(row),
        row.amount,
        row.litres ?? '',
        row.odometer ?? '',
      ]),
      moneyColumns: [5],
    });
  };
  const exportSheet = async (): Promise<void> => {
    if (exporting !== null) return;
    setExporting('excel');
    try {
      await writeSheet();
    } catch (error) {
      // NAMED, not swallowed — as the Excel button always said it.
      toast.error(errorMessage(error, locale));
    } finally {
      setExporting(null);
    }
  };
  const printSheet = async (): Promise<void> => {
    const all = await allRows();
    try {
      printFleetReport({
        title: t('fleet.nav.receipts'),
        department: t('fleet.violations.report.department'),
        subtitle: '',
        header,
        rows: all.map((row) => [
          latinDate(row.date, locale),
          row.vehicleCode ?? '—',
          row.driverName ?? '—',
          `${kindLabel(row)} ${fuelLabel(row)}`.trim(),
          sourceLabel(row),
          reportMoney(row.amount),
          row.litres === null ? '—' : litresText(row.litres),
          row.odometer === null ? '—' : String(row.odometer),
        ]),
        totals:
          summary.data === undefined
            ? []
            : [
                {
                  label: t('fleet.receipts.totals.custody'),
                  value: reportMoney(summary.data.custodyTotal),
                },
                {
                  label: t('fleet.receipts.totals.card'),
                  value: reportMoney(summary.data.cardTotal),
                },
              ],
        signatories,
        serialHeader: t('fleet.violations.report.serial'),
        emptyLabel: t('fleet.violations.report.empty'),
      });
    } catch {
      toast.error(t('fleet.violations.popupBlocked'));
    }
  };

  const onPrint = async (): Promise<void> => {
    if (exporting !== null) return;
    setExporting('pdf');
    try {
      await printSheet();
    } finally {
      setExporting(null);
    }
  };
  // «من» / «إلى» written in the box while it is empty: the date's own digits hidden and the word
  // laid over them, gone the moment the box is focused.
  const dateBound = (labelKey: string, value: string, param: string): JSX.Element => (
    <FilterWithIcon
      icon={FILTER_ICON.calendar}
      tone="text-cyan-600 dark:text-cyan-400"
      className="w-36 shrink-0"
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
          className="pointer-events-none absolute inset-y-0 left-2 right-10 flex items-center justify-center truncate text-sm text-slate-500 peer-focus:hidden dark:text-slate-400"
        >
          {t(labelKey)}
        </span>
      )}
    </FilterWithIcon>
  );

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME}>
        {/* «زى شاشة السيارات و السواقيين»: no page title — the board opens on its toolbar. */}
        <div className="flex items-center justify-between gap-2" data-receipts-toolbar="true">
          {/* How many receipts the filters matched, over the whole set — nothing while the answer
              is on its way. */}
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
            <button
              type="button"
              data-receipt-stats-toggle="true"
              aria-expanded={statsOpen}
              onClick={() => setStatsOpen((open) => !open)}
              className={BRAND_BUTTON}
            >
              {statsOpen
                ? t('fleet.vehicles.board.breakdownHide')
                : t('fleet.vehicles.board.breakdown')}
              <svg
                viewBox="0 0 24 24"
                aria-hidden
                className={cn(
                  'h-3 w-3 transition-transform sm:h-3.5 sm:w-3.5',
                  statsOpen && 'rotate-180',
                )}
                fill="none"
                stroke="currentColor"
                strokeWidth={2.5}
              >
                <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            {/* Not offered when the list failed: the file behind it would be empty or short. */}
            {!isError && (
              <div className="inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-slate-300 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800/80">
                <button
                  type="button"
                  data-export="receipts"
                  title={t('fleet.export.excel')}
                  disabled={exporting !== null}
                  onClick={() => void exportSheet()}
                  className={cn(
                    PILL_BUTTON,
                    'hover:bg-emerald-50 hover:text-emerald-700 dark:hover:bg-emerald-950/60 dark:hover:text-emerald-300',
                  )}
                >
                  {exporting === 'excel' ? (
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
                <span className="h-4 w-px bg-slate-200 dark:bg-slate-700" />
                <button
                  type="button"
                  data-print="receipts"
                  title={t('common.print')}
                  disabled={exporting !== null}
                  onClick={() => void onPrint()}
                  className={cn(
                    PILL_BUTTON,
                    'hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400',
                  )}
                >
                  {exporting === 'pdf' ? (
                    <Spinner className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
                  ) : (
                    <BoardIcon
                      d={PATH.pdf}
                      className="h-3.5 w-3.5 text-red-600 dark:text-red-400"
                    />
                  )}
                  <span className="sm:hidden">PDF</span>
                  <span className="hidden sm:inline">{t('fleet.fuelCards.board.pdf')}</span>
                </button>
              </div>
            )}
            {can('fleetReceipt.create') && (
              <button
                type="button"
                data-receipt-new="true"
                onClick={() => setAdding(true)}
                className={ADD_BUTTON}
              >
                <BoardIcon d={PATH.plus} className="h-3.5 w-3.5" width={2.5} />
                {t('fleet.receipts.new')}
              </button>
            )}
          </span>
        </div>

        {/* The vehicles board's dark bar: every filter's name written in its box, an icon at its
            start, one row on a computer. */}
        <div className={cn(DARK_FILTER_BAR, '[&_[role=listbox]]:animate-menu-in')}>
          <FilterBar
            hasActiveFilters={hasActiveFilters}
            onClear={() =>
              patch({
                from: null,
                to: null,
                vehicleCodes: null,
                kind: null,
                source: null,
                driver: null,
                ...CLEAR_VEHICLE_SET,
              })
            }
          >
            {dateBound('fleet.receipts.filters.from', from, 'from')}
            {dateBound('fleet.receipts.filters.to', to, 'to')}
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
            {/* «اى حاله فيها اكتر من 3 اخيار اقدر اعمل مالتى سلكت» — four kinds, so several at once. */}
            <FilterWithIcon icon={FILTER_ICON.make} tone="text-slate-600 dark:text-slate-300">
              <MultiSelect
                clearable
                fullWidth
                density={TIGHT}
                showSelectedValues
                label={t('fleet.receipts.columns.kind')}
                options={FLEET_RECEIPT_KINDS.map((value) => ({
                  value,
                  label: t(`fleet.receipts.kind.${value}`),
                }))}
                value={kinds}
                onChange={(next) => patch({ kind: next.length === 0 ? null : next.join(',') })}
              />
            </FilterWithIcon>
            {/* The card or the fund — ONE answer: ticking one replaces the other, and clearing it
                is «all», as the boards' two-answer filters read. */}
            <FilterWithIcon icon={FILTER_ICON.card} tone="text-slate-600 dark:text-slate-300">
              <MultiSelect
                clearable
                fullWidth
                density={TIGHT}
                showSelectedValues
                label={t('fleet.receipts.columns.source')}
                options={[
                  { value: 'card', label: t('fleet.receipts.source.card') },
                  { value: 'custody', label: t('fleet.receipts.source.custody') },
                ]}
                value={one(source)}
                onChange={(next) => patch({ source: pickOne(one(source), next) })}
              />
            </FilterWithIcon>
            {/* A width on the WRAPPER: `Input` carries its own `w-full`, and a width passed as a
                class only joins it (`cn` does not merge). */}
            <FilterWithIcon
              icon={FILTER_ICON.person}
              tone="text-emerald-600 dark:text-emerald-400"
              className="w-44 shrink-0"
            >
              <Input
                aria-label={t('fleet.receipts.columns.driver')}
                title={t('fleet.receipts.columns.driver')}
                placeholder={t('fleet.receipts.filters.driver')}
                density={TIGHT}
                value={driver}
                onChange={(e) => patch({ driver: e.target.value || null })}
                rule="arabic"
              />
            </FilterWithIcon>
            {/* The vehicle set a dashboard link narrowed the receipts to — shown only while it does,
                so a remembered one is never a filter with nothing on the bar saying so. The same
                controls the registry (type) and the maintenance screen (operation, branch) use. */}
            {narrowedToSet && (
              <>
                {sets.types ? (
                  <FilterWithIcon icon={FILTER_ICON.make} tone="text-slate-600 dark:text-slate-300">
                    <MultiSelect
                      clearable
                      className="w-full"
                      fullWidth
                      density="tight"
                      showSelectedValues
                      chips
                      label={t('fleet.vehicles.filters.short.make')}
                      options={typeOptions}
                      value={vehicleSet.typeIds}
                      onChange={(ids) => patch({ type: writeList(ids) })}
                    />
                  </FilterWithIcon>
                ) : (
                  vehicleSet.typeIds.length > 0 && (
                    <VehicleSetChip kind="type" onClear={() => patch({ type: null })} />
                  )
                )}
                {sets.operations ? (
                  <FilterWithIcon
                    icon={FILTER_ICON.operation}
                    tone="text-slate-600 dark:text-slate-300"
                  >
                    <CatalogMultiSelect
                      kind="operation"
                      className="w-full"
                      fullWidth
                      density="tight"
                      value={vehicleSet.operationIds}
                      onChange={(ids) => patch({ operation: writeList(ids) })}
                      label={t('fleet.vehicles.filters.short.operation')}
                    />
                  </FilterWithIcon>
                ) : (
                  vehicleSet.operationIds.length > 0 && (
                    <VehicleSetChip kind="operation" onClear={() => patch({ operation: null })} />
                  )
                )}
                {/* `BranchFilterSelect` takes no width of its own, so its trigger is sized here. */}
                {branchFilter.visible && (
                  <FilterWithIcon
                    icon={FILTER_ICON.branch}
                    tone="text-violet-600 dark:text-violet-300"
                    className="[&>div>div:not([role=listbox])]:flex [&>div>div:not([role=listbox])]:w-full [&_button[aria-haspopup]]:w-full [&_button[aria-haspopup]]:justify-between"
                  >
                    <BranchFilterSelect
                      clearable
                      offered={branchFilter.offered}
                      value={vehicleSet.branchIds}
                      onChange={(ids) => patch({ branch: writeList(ids) })}
                    />
                  </FilterWithIcon>
                )}
              </>
            )}
          </FilterBar>
        </div>

        {/* «الاجماليات تكون بين الجدول والفلاتر» — behind «الإحصائيات», as on the boards. */}
        {statsOpen && summary.data !== undefined && <ReceiptFigures totals={summary.data} />}

        <div className={RECEIPTS_TABLE}>
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
            loading={isLoading}
            error={isError ? error : undefined}
            onRetry={() => void refetch()}
            sort={sorts}
            onSortChange={changeSort}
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

      <ReceiptDialog
        open={adding || editing !== null}
        onClose={() => {
          setAdding(false);
          setEditing(null);
        }}
        row={editing}
        onRefused={() => void reloadEditing()}
      />
      <ReceiptImagePreviewDialog
        open={previewing !== null}
        onClose={() => setPreviewing(null)}
        row={previewing}
      />
      <Dialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={t('fleet.receipts.deleteTitle')}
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
          {t('fleet.receipts.deleteBody')}
        </p>
      </Dialog>
    </PageContainer>
  );
};
