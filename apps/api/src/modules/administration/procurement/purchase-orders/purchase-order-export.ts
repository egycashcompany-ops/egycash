// The register as a CSV file (P4 plan §8.5): the orders the register's filters find within the
// caller's `.export` reach, one row per order line, streamed from a cursor with no cap on rows and
// audited once it has gone, in the shape of ATM's register export.
//
// AN ORDER'S OWN AMOUNTS stand on its first row alone, and their headings say so, so that a column
// summed in a spreadsheet counts each order once. A line's total is not one of them: it is the line's.
// A DRAFT WITH NO LINE YET has one row, its line's cells empty: the register shows it, and a file that
// left it out would not say so.
//
// IN THE READER'S LANGUAGE, their account's, as the comparison's file is: the headings, the names and
// the status. What a spreadsheet counts or sorts is written one way in both: a quantity in plain
// digits, an amount in pounds with two decimals, a day as YYYY-MM-DD. What nobody said is left empty.
import { type Response } from 'express';
import {
  type AdministrationPurchaseOrderStatus,
  type ExportAdministrationPurchaseOrdersQuery,
  type Locale,
  type LocalizedString,
} from '@ecms/contracts';
import { auditService } from '../../../../platform/audit';
import { directoryProfileService } from '../../../../platform/directory';
import { drainingWriter } from '../../../../shared/utils/draining-writer';
import {
  isHeadRequest,
  streamRows,
  type ClosableCursor,
  type StreamedRows,
} from '../../../../shared/utils/stream-rows';
import { cairoYmd } from '../../shared/cairo-day';
import { csvHeader, csvRow, pounds, type CsvColumn } from '../../shared/csv-cells';
import type {
  AdministrationPurchaseOrderDoc,
  AdministrationPurchaseOrderLineSub,
} from './purchase-order.model';

/** One line of an order, or the one row of an order that has none yet. */
interface OrderRow {
  order: AdministrationPurchaseOrderDoc;
  /** The line's number, as the paper prints it. */
  no: number;
  line: AdministrationPurchaseOrderLineSub | null;
  buyer: LocalizedString | null;
}

const STATUS_WORDS: Readonly<Record<AdministrationPurchaseOrderStatus, LocalizedString>> = {
  draft: { ar: 'مسودة', en: 'Draft' },
  pendingApproval: { ar: 'بانتظار الاعتماد', en: 'Awaiting approval' },
  approved: { ar: 'معتمد', en: 'Approved' },
  issued: { ar: 'صادر', en: 'Issued' },
  closed: { ar: 'مغلق', en: 'Closed' },
  rejected: { ar: 'مرفوض', en: 'Rejected' },
  cancelled: { ar: 'ملغى', en: 'Cancelled' },
};

const day = (at: Date | null): string => at?.toISOString().slice(0, 10) ?? '';

/** A cell of the order's line; empty on the row of an order that has none. */
const ofLine =
  (cell: (line: AdministrationPurchaseOrderLineSub, locale: Locale) => string) =>
  ({ line }: OrderRow, locale: Locale): string =>
    line === null ? '' : cell(line, locale);

/** One of the order's own amounts, on its first row alone. */
const onFirstRow =
  (amount: (order: AdministrationPurchaseOrderDoc) => number) =>
  ({ order, no }: OrderRow): string =>
    no === 1 ? pounds(amount(order)) : '';

/** The columns in their order: the order, its line, then the order's own amounts. */
export const PURCHASE_ORDER_EXPORT_COLUMNS: readonly CsvColumn<OrderRow>[] = [
  { ar: 'رقم أمر الشراء', en: 'Purchase order', cell: ({ order }) => order.number ?? '' },
  { ar: 'الحالة', en: 'Status', cell: ({ order }, locale) => STATUS_WORDS[order.status][locale] },
  { ar: 'التاريخ', en: 'Date', cell: ({ order }) => day(order.businessDate) },
  {
    ar: 'الفرع',
    en: 'Branch',
    typed: true,
    cell: ({ order }, locale) => order.branch.name[locale],
  },
  { ar: 'المشتري', en: 'Buyer', typed: true, cell: ({ buyer }, locale) => buyer?.[locale] ?? '' },
  { ar: 'كود المورد', en: 'Supplier code', cell: ({ order }) => order.supplier.code },
  {
    ar: 'المورد',
    en: 'Supplier',
    typed: true,
    cell: ({ order }, locale) => order.supplier.name[locale],
  },
  { ar: 'رقم طلب عروض الأسعار', en: 'RFQ', cell: ({ order }) => order.rfqNumber ?? '' },
  {
    ar: 'رقم العرض لدى المورد',
    en: 'Supplier’s reference',
    typed: true,
    cell: ({ order }) => order.supplierQuoteRef ?? '',
  },
  { ar: 'رقم البند', en: 'Line number', cell: ({ line, no }) => (line === null ? '' : String(no)) },
  { ar: 'كود الصنف', en: 'Item code', cell: ofLine(({ itemCode }) => itemCode) },
  {
    ar: 'الصنف',
    en: 'Item',
    typed: true,
    cell: ofLine(({ itemName }, locale) => itemName[locale]),
  },
  {
    ar: 'الوحدة',
    en: 'Unit',
    typed: true,
    cell: ofLine(({ unitName }, locale) => unitName?.[locale] ?? ''),
  },
  { ar: 'الكمية', en: 'Quantity', cell: ofLine(({ qty }) => String(qty)) },
  {
    // What its goods receipts accepted, less what their returns gave back to it (P5 plan §8.3).
    ar: 'الكمية المستلمة',
    en: 'Received quantity',
    cell: ofLine(({ receivedQty }) => String(receivedQty)),
  },
  {
    ar: 'الكمية الملغاة',
    en: 'Cancelled quantity',
    cell: ofLine(({ cancelledQty }) => String(cancelledQty)),
  },
  {
    ar: 'سعر الوحدة قبل الضريبة (بالجنيه)',
    en: 'Unit price before tax (EGP)',
    cell: ofLine(({ unitPriceMinor }) => pounds(unitPriceMinor)),
  },
  {
    // Of the quantity as approved: what was cancelled of it since is in its own column.
    ar: 'إجمالي البند قبل الضريبة (بالجنيه)',
    en: 'Line total before tax (EGP)',
    cell: ofLine(({ lineTotalMinor }) => pounds(lineTotalMinor)),
  },
  {
    ar: 'مخزن التسليم',
    en: 'Delivery warehouse',
    typed: true,
    cell: ofLine(({ deliveryWarehouse }, locale) => deliveryWarehouse?.name[locale] ?? ''),
  },
  {
    ar: 'موعد التسليم',
    en: 'Delivery date',
    cell: ({ order }) => day(order.expectedDeliveryAt),
  },
  {
    ar: 'أرقام طلبات الشراء',
    en: 'Purchase requests',
    cell: ofLine(({ sources }) =>
      [...new Set(sources.map(({ purchaseRequestNumber }) => purchaseRequestNumber ?? ''))]
        .filter((number) => number !== '')
        .join(' '),
    ),
  },
  {
    ar: 'صافي قيمة الأمر قبل الضريبة (بالجنيه)، على أول سطر من الأمر',
    en: 'Order net total before tax (EGP), on the order’s first row',
    cell: onFirstRow(({ totalMinor }) => totalMinor),
  },
  {
    ar: 'خصم أو إضافة على الأمر (بالجنيه)، على أول سطر من الأمر',
    en: 'Order adjustment (EGP), on the order’s first row',
    cell: onFirstRow(({ adjustmentMinor }) => adjustmentMinor),
  },
  {
    ar: 'ضريبة الأمر (بالجنيه)، على أول سطر من الأمر',
    en: 'Order tax (EGP), on the order’s first row',
    cell: onFirstRow(({ taxMinor }) => taxMinor),
  },
  {
    ar: 'إجمالي الأمر (بالجنيه)، على أول سطر من الأمر',
    en: 'Order total (EGP), on the order’s first row',
    cell: onFirstRow(({ finalTotalMinor }) => finalTotalMinor),
  },
];

/** The rows of one order. */
export const purchaseOrderRows = (
  order: AdministrationPurchaseOrderDoc,
  buyer: LocalizedString | null,
): OrderRow[] =>
  order.lines.length === 0
    ? [{ order, buyer, no: 1, line: null }]
    : order.lines.map((line, i) => ({ order, buyer, no: i + 1, line }));

/** A cursor over orders read as one over their rows, so the file is counted by the row. */
const rowsOf = (
  orders: ClosableCursor<AdministrationPurchaseOrderDoc>,
  buyers: ReadonlyMap<string, LocalizedString>,
): ClosableCursor<OrderRow> => ({
  async *[Symbol.asyncIterator]() {
    for await (const order of orders) {
      yield* purchaseOrderRows(order, buyers.get(String(order.createdBy)) ?? null);
    }
  },
  close: () => orders.close(),
});

/** What a file is read from: the orders, and whoever wrote one of them. */
export interface PurchaseOrdersFound {
  cursor: () => ClosableCursor<AdministrationPurchaseOrderDoc>;
  buyers: () => Promise<string[]>;
}

/** Each buyer's name by their id; one whose account is gone has none, and their cell stays empty. */
const buyerNames = async (ids: readonly string[]): Promise<Map<string, LocalizedString>> =>
  new Map(
    [...(await directoryProfileService.resolve(ids))].map(([id, { displayName }]) => [
      id,
      displayName,
    ]),
  );

export const streamPurchaseOrderExport = async (
  res: Response,
  found: PurchaseOrdersFound,
  query: ExportAdministrationPurchaseOrdersQuery,
  locale: Locale,
): Promise<void> => {
  // Read before a header is set, so that a read that fails is still answered as an error.
  const names = isHeadRequest(res)
    ? new Map<string, LocalizedString>()
    : await buyerNames(await found.buyers());
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="purchase-orders-${cairoYmd(new Date())}.csv"`,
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
  if (await write(csvHeader(PURCHASE_ORDER_EXPORT_COLUMNS, locale))) {
    const cursor = rowsOf(found.cursor(), names);
    outcome = await streamRows(cursor, write, (row) =>
      csvRow(PURCHASE_ORDER_EXPORT_COLUMNS, row, locale),
    );
  }
  if (outcome.failure === undefined) res.end();

  // Whole, left part-way or broken: a download is audited with the rows it handed over (`streamRows`).
  await auditService.record({
    entityRef: { moduleId: 'administration', entityType: 'purchaseOrder', entityId: 'export' },
    action: 'export',
    changes: [
      { field: 'rowCount', old: null, new: outcome.rowCount },
      { field: 'completed', old: null, new: outcome.completed },
      { field: 'filter', old: null, new: JSON.stringify(query) },
    ],
  });
  if (outcome.failure !== undefined) throw outcome.failure;
};
