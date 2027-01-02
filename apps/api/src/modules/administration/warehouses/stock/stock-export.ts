// What the stores hold, and the movements that made it so, each as a CSV file (P5 plan §8.3): the rows its
// list's filters find within the caller's `.export` reach, streamed from a cursor with no cap on rows and
// audited once they have gone, in the shape and by the rules of the orders' file
// (`procurement/purchase-orders/purchase-order-export.ts`).
//
// THE NAMES ARE TODAY'S, as the lists have them, read once for the whole file before its first header. A
// row whose name was not among them, or is there no more, is kept with an empty cell: one posted after the
// names were read and before the cursor reached it is such a row.
//
// WHAT A READER MAY NOT SEE HAS NO COLUMN: a cost, for one who does not see the whole company's orders
// (§9.3), and what is on order, for one who sees no order or asked for no level (§7.14). The balances'
// file says no cost to anybody.
import { type Response } from 'express';
import {
  CAIRO_TIME_ZONE,
  isBelowMin,
  type ADMINISTRATION_STOCK_ADJUSTMENT_REASONS,
  type AdministrationStockAdjustmentKind,
  type AdministrationStockMovementKind,
  type AdministrationStockReturnReason,
  type AdministrationSupplierReturnReason,
  type DirectoryProfileDto,
  type ExportAdministrationStockBalancesQuery,
  type ExportAdministrationStockMovementsQuery,
  type Locale,
  type LocalizedString,
} from '@ecms/contracts';
import { auditService } from '../../../../platform/audit';
import { drainingWriter } from '../../../../shared/utils/draining-writer';
import {
  isHeadRequest,
  streamRows,
  type ClosableCursor,
  type StreamedRows,
} from '../../../../shared/utils/stream-rows';
import { cairoYmd } from '../../shared/cairo-day';
import { csvHeader, csvRow, pounds, type CsvColumn } from '../../shared/csv-cells';
// `import type`: a runtime import of these would load whole features, and their models, under two files'
// columns.
import type { ItemCategoryLabel } from '../../catalog/item-categories/index';
import type { AdministrationItemSnap } from '../../catalog/items/index';
import type { AdministrationWarehouseSnap } from '../warehouses/index';
import type { MovementDepartments } from './movement-departments';
import type { AdministrationStockMovementDoc } from './stock-movement.model';
import type { StockBalanceFileRow } from './stock-reads';

/** What a movement is called, by its kind. */
export const KIND_WORDS: Readonly<Record<AdministrationStockMovementKind, LocalizedString>> = {
  openingBalance: { ar: 'رصيد افتتاحي', en: 'Opening balance' },
  goodsReceipt: { ar: 'توريد', en: 'Receipt' },
  supplierReturn: { ar: 'مرتجع مشتريات', en: 'Supplier return' },
  issue: { ar: 'صرف', en: 'Issue' },
  issueReturn: { ar: 'مرتجع صرف', en: 'Stock return' },
  adjustmentIn: { ar: 'تسوية بالزيادة', en: 'Adjustment in' },
  adjustmentOut: { ar: 'تسوية بالنقص', en: 'Adjustment out' },
  writeOff: { ar: 'هالك', en: 'Write-off' },
};

const OTHER = { ar: 'أخرى', en: 'Other' } as const;

/**
 * What a reason is called, by the kind of its movement: a supplier's return and a write-off word `damaged`
 * and `expired` each in its own way. A receipt's movement, an issue's and an opening's carry no reason.
 */
export const REASON_WORDS: Readonly<{
  [kind in AdministrationStockMovementKind]: Readonly<
    Record<
      kind extends AdministrationStockAdjustmentKind
        ? (typeof ADMINISTRATION_STOCK_ADJUSTMENT_REASONS)[kind][number]
        : kind extends 'supplierReturn'
          ? AdministrationSupplierReturnReason
          : kind extends 'issueReturn'
            ? AdministrationStockReturnReason
            : never,
      LocalizedString
    >
  >;
}> = {
  openingBalance: {},
  goodsReceipt: {},
  supplierReturn: {
    damaged: { ar: 'تالف', en: 'Damaged' },
    offSpec: { ar: 'مخالف للمواصفات', en: 'Off specification' },
    expired: { ar: 'منتهي الصلاحية', en: 'Expired' },
    entryError: { ar: 'خطأ في إدخال الاستلام', en: 'Receipt typed wrong' },
    other: OTHER,
  },
  issue: {},
  issueReturn: {
    surplus: { ar: 'زائد عن الحاجة', en: 'Surplus' },
    issuedInError: { ar: 'صُرف خطأً', en: 'Issued in error' },
    defective: { ar: 'عيب في الصنف', en: 'Defective' },
    other: OTHER,
  },
  adjustmentIn: {
    samples: { ar: 'عينات أو تبرعات', en: 'Samples or gifts' },
    lateOpening: { ar: 'رصيد افتتاحي متأخر', en: 'Late opening balance' },
    replacement: { ar: 'بدل مرتجع', en: 'Replacement of returned goods' },
    entryCorrection: { ar: 'تصحيح إدخال', en: 'Entry correction' },
    other: OTHER,
  },
  adjustmentOut: {
    entryCorrection: { ar: 'تصحيح إدخال', en: 'Entry correction' },
    issuedOnPaper: { ar: 'صُرف على الورق', en: 'Issued on paper' },
    other: OTHER,
  },
  writeOff: {
    damaged: { ar: 'تلف', en: 'Damaged' },
    expired: { ar: 'انتهاء صلاحية', en: 'Expired' },
    lost: { ar: 'فقد', en: 'Lost' },
    other: OTHER,
  },
};

/** The ledger holds a reason as text, so one without words here is written as its code. */
export const reasonWord = (
  { kind, reasonCode }: Pick<AdministrationStockMovementDoc, 'kind' | 'reasonCode'>,
  locale: Locale,
): string => {
  if (reasonCode === null) return '';
  const words: Readonly<Record<string, LocalizedString>> = REASON_WORDS[kind];
  return words[reasonCode]?.[locale] ?? reasonCode;
};

/** The clock in Cairo, hours and minutes. `h23`, so that midnight reads 00 and never 24. */
const cairoClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: CAIRO_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

type Stores = ReadonlyMap<string, { snap: AdministrationWarehouseSnap }>;

// ── What the stores hold ────────────────────────────────────────────────────

/** What the balances' file is shown with, beside what each row names itself by. */
export interface StockBalanceFileLabels {
  /** For their branches' names. */
  stores: Stores;
  categories: ReadonlyMap<string, Pick<ItemCategoryLabel, 'name'>>;
  units: ReadonlyMap<string, LocalizedString>;
  /** What is still to come to a row, or null of one that was not asked about; null where no row says it. */
  onOrder: ((row: StockBalanceFileRow) => number | null) | null;
}

/** «نفد الرصيد» at nothing, with a minimum or without; else «بلغ الحد الأدنى» at the item's own or under. */
const levelWord = ({ onHandQty, item }: StockBalanceFileRow, locale: Locale): string => {
  if (onHandQty === 0) return { ar: 'نفد الرصيد', en: 'Out of stock' }[locale];
  return isBelowMin(onHandQty, item.minQty)
    ? { ar: 'بلغ الحد الأدنى', en: 'At or below minimum' }[locale]
    : '';
};

/** The balances' columns, in their order. */
export const stockBalanceExportColumns = ({
  stores,
  categories,
  units,
  onOrder,
}: StockBalanceFileLabels): readonly CsvColumn<StockBalanceFileRow>[] => [
  // Typed by a person, and it may be digits alone.
  { ar: 'كود المخزن', en: 'Warehouse code', typed: true, cell: ({ warehouse }) => warehouse.code },
  {
    ar: 'المخزن',
    en: 'Warehouse',
    typed: true,
    cell: ({ warehouse }, locale) => warehouse.name[locale],
  },
  {
    ar: 'الفرع',
    en: 'Branch',
    typed: true,
    cell: ({ warehouseId }, locale) =>
      stores.get(String(warehouseId))?.snap.branchName?.[locale] ?? '',
  },
  { ar: 'كود الصنف', en: 'Item code', cell: ({ item }) => item.code },
  { ar: 'الصنف', en: 'Item', typed: true, cell: ({ item }, locale) => item.name[locale] },
  {
    ar: 'التصنيف',
    en: 'Category',
    typed: true,
    cell: ({ item }, locale) => categories.get(String(item.categoryId))?.name[locale] ?? '',
  },
  {
    ar: 'الوحدة',
    en: 'Unit',
    typed: true,
    cell: ({ item }, locale) => units.get(String(item.unitId))?.[locale] ?? '',
  },
  { ar: 'الرصيد', en: 'On hand', cell: ({ onHandQty }) => String(onHandQty) },
  {
    ar: 'الحد الأدنى',
    en: 'Minimum',
    cell: ({ item }) => (item.minQty === null ? '' : String(item.minQty)),
  },
  { ar: 'المستوى', en: 'Level', cell: levelWord },
  { ar: 'آخر حركة', en: 'Last movement', cell: ({ lastMovementAt }) => cairoYmd(lastMovementAt) },
  ...(onOrder === null
    ? []
    : [
        {
          ar: 'قيد التوريد',
          en: 'On order',
          cell: (row: StockBalanceFileRow) => String(onOrder(row) ?? ''),
        },
      ]),
];

// ── What moved ──────────────────────────────────────────────────────────────

/** What the movements' file is shown with. */
export interface StockMovementFileLabels {
  stores: Stores;
  items: ReadonlyMap<string, { snap: AdministrationItemSnap }>;
  /** Whoever posted one. */
  people: ReadonlyMap<string, Pick<DirectoryProfileDto, 'displayName'>>;
  /** Whoever asked for the goods of an issue, and of a return, by the document. */
  departments: MovementDepartments;
  showsCosts: boolean;
}

/** What a unit cost as it came in: a movement that carries no cost has neither. */
const COSTS: readonly CsvColumn<AdministrationStockMovementDoc>[] = [
  {
    ar: 'تكلفة الوحدة قبل الضريبة',
    en: 'Unit cost before tax',
    cell: ({ unitCostMinor }) => (unitCostMinor === null ? '' : pounds(unitCostMinor)),
  },
  { ar: 'العملة', en: 'Currency', cell: ({ currency }) => currency ?? '' },
];

/** The movements' columns, in their order. */
export const stockMovementExportColumns = ({
  stores,
  items,
  people,
  departments,
  showsCosts,
}: StockMovementFileLabels): readonly CsvColumn<AdministrationStockMovementDoc>[] => {
  const store = ({ warehouseId }: AdministrationStockMovementDoc) =>
    stores.get(String(warehouseId))?.snap;
  const item = ({ itemId }: AdministrationStockMovementDoc) => items.get(String(itemId))?.snap;
  return [
    { ar: 'التاريخ', en: 'Date', cell: ({ at }) => cairoYmd(at) },
    { ar: 'الوقت', en: 'Time', cell: ({ at }) => cairoClock.format(at) },
    { ar: 'رقم المستند', en: 'Document number', cell: ({ source }) => source.docNumber },
    { ar: 'الحركة', en: 'Movement', cell: ({ kind }, locale) => KIND_WORDS[kind][locale] },
    { ar: 'كود المخزن', en: 'Warehouse code', typed: true, cell: (row) => store(row)?.code ?? '' },
    {
      ar: 'المخزن',
      en: 'Warehouse',
      typed: true,
      cell: (row, locale) => store(row)?.name[locale] ?? '',
    },
    {
      ar: 'الفرع',
      en: 'Branch',
      typed: true,
      cell: (row, locale) => store(row)?.branchName?.[locale] ?? '',
    },
    { ar: 'كود الصنف', en: 'Item code', cell: (row) => item(row)?.itemCode ?? '' },
    {
      ar: 'الصنف',
      en: 'Item',
      typed: true,
      cell: (row, locale) => item(row)?.itemName[locale] ?? '',
    },
    {
      ar: 'الوحدة',
      en: 'Unit',
      typed: true,
      cell: (row, locale) => item(row)?.unitName?.[locale] ?? '',
    },
    {
      // What went out is below nought, so that the column adds up to what the stores gained.
      ar: 'الكمية',
      en: 'Quantity',
      cell: ({ direction, qty }) => String(direction === 'in' ? qty : -qty),
    },
    { ar: 'السبب', en: 'Reason', cell: reasonWord },
    { ar: 'توضيح السبب', en: 'Reason in words', typed: true, cell: ({ reason }) => reason ?? '' },
    {
      // What was consumed is counted by it (OD-41 A). Empty of every kind but an issue's and a return's.
      ar: 'الإدارة الطالبة',
      en: 'Asking department',
      typed: true,
      cell: ({ source }, locale) => departments.get(String(source.docId))?.[locale] ?? '',
    },
    {
      ar: 'بواسطة',
      en: 'By',
      typed: true,
      cell: ({ byUserId }, locale) => people.get(String(byUserId))?.displayName[locale] ?? '',
    },
    ...(showsCosts ? COSTS : []),
  ];
};

// ── The files ───────────────────────────────────────────────────────────────

/** What a file is read from: its rows, and what they are shown with, asked once and before any of them. */
interface StockFound<Row, Labels> {
  cursor: () => ClosableCursor<Row>;
  labels: () => Promise<Labels>;
}

export type StockBalancesFound = StockFound<StockBalanceFileRow, StockBalanceFileLabels>;
export type StockMovementsFound = StockFound<
  AdministrationStockMovementDoc,
  StockMovementFileLabels
>;

const streamStockFile = async <Row, Labels>(
  res: Response,
  report: 'stock-balances' | 'stock-movements',
  found: StockFound<Row, Labels>,
  columnsOf: (labels: Labels) => readonly CsvColumn<Row>[],
  query: ExportAdministrationStockBalancesQuery | ExportAdministrationStockMovementsQuery,
  locale: Locale,
): Promise<void> => {
  // Read before a header is set, so that a read that fails is still answered as an error.
  const columns = isHeadRequest(res) ? [] : columnsOf(await found.labels());
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${report}-${cairoYmd(new Date())}.csv"`,
  );
  res.setHeader('Cache-Control', 'private, no-store');

  // A HEAD request gets the headers alone, and nothing is audited: see `isHeadRequest`.
  if (isHeadRequest(res)) {
    res.end();
    return;
  }

  // Made before the first write: see `drainingWriter`. A false from it means the client has gone.
  const write = drainingWriter(res);
  let outcome: StreamedRows = { rowCount: 0, completed: false };
  if (await write(csvHeader(columns, locale))) {
    const cursor = found.cursor();
    outcome = await streamRows(cursor, write, (row) => csvRow(columns, row, locale));
  }
  if (outcome.failure === undefined) res.end();

  // Whole, left part-way or broken: a download is audited with the rows it handed over (`streamRows`).
  await auditService.record({
    entityRef: { moduleId: 'administration', entityType: 'stock', entityId: 'export' },
    action: 'export',
    changes: [
      // The stock's files share one entity, so the row says which of them it was.
      { field: 'report', old: null, new: report },
      { field: 'rowCount', old: null, new: outcome.rowCount },
      { field: 'completed', old: null, new: outcome.completed },
      { field: 'filter', old: null, new: JSON.stringify(query) },
    ],
  });
  if (outcome.failure !== undefined) throw outcome.failure;
};

export const streamStockBalanceExport = (
  res: Response,
  found: StockBalancesFound,
  query: ExportAdministrationStockBalancesQuery,
  locale: Locale,
): Promise<void> =>
  streamStockFile(res, 'stock-balances', found, stockBalanceExportColumns, query, locale);

export const streamStockMovementExport = (
  res: Response,
  found: StockMovementsFound,
  query: ExportAdministrationStockMovementsQuery,
  locale: Locale,
): Promise<void> =>
  streamStockFile(res, 'stock-movements', found, stockMovementExportColumns, query, locale);
