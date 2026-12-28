// The register as a CSV file (P5 plan §8.3): the receipts its filters find within the caller's `.export`
// reach, one row per line, streamed from a cursor with no cap on rows and audited once it has gone, in the
// shape and by the rules of the orders' file (`procurement/purchase-orders/purchase-order-export.ts`).
//
// EVERY STATUS IS IN IT, as in the register: a draft with no line yet has one row, its line's cells empty.
// Its names are those the receipt holds, so no name is read beside it.
//
// PRICES (§9.3) stand in the last three columns, for a holder of the orders' `.view` alone. A cell of them
// is empty where that key does not reach the branch that bought, and on a receipt that is not posted, whose
// record says no price to anybody.
import { type Response } from 'express';
import {
  POSTING_IS_POSTED,
  scaleMinorUnits,
  type AdministrationPostingStatus,
  type AdministrationRejectionReason,
  type ExportAdministrationGoodsReceiptsQuery,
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
import type {
  AdministrationGoodsReceiptDoc,
  AdministrationGoodsReceiptLineSub,
} from './goods-receipt.model';

/** One line of a receipt, or the one row of a draft that has none yet. */
interface ReceiptRow {
  receipt: AdministrationGoodsReceiptDoc;
  /** The line's number, as the receipt lists it. */
  no: number;
  line: AdministrationGoodsReceiptLineSub | null;
}

/** What a file is read from. */
export interface GoodsReceiptsFound {
  cursor: () => ClosableCursor<AdministrationGoodsReceiptDoc>;
  /** Whether the reader sees what an order of a branch bought at; null for one who reads no order. */
  seesPricesOf: ((orderBranchId: unknown) => boolean) | null;
}

const STATUS_WORDS: Readonly<Record<AdministrationPostingStatus, LocalizedString>> = {
  draft: { ar: 'مسودة', en: 'Draft' },
  posted: { ar: 'مُرحَّل', en: 'Posted' },
  cancelled: { ar: 'ملغى', en: 'Cancelled' },
};

const REASON_WORDS: Readonly<Record<AdministrationRejectionReason, LocalizedString>> = {
  damaged: { ar: 'تالف', en: 'Damaged' },
  offSpec: { ar: 'مخالف للمواصفات', en: 'Off specification' },
  expired: { ar: 'منتهي الصلاحية', en: 'Expired' },
  surplus: { ar: 'زائد عن المطلوب', en: 'Surplus' },
  other: { ar: 'أخرى', en: 'Other' },
};

/** A cell of the receipt's line; empty on the row of a draft that has none. */
const ofLine =
  (cell: (line: AdministrationGoodsReceiptLineSub, locale: Locale) => string) =>
  ({ line }: ReceiptRow, locale: Locale): string =>
    line === null ? '' : cell(line, locale);

/** The columns that everybody's file has, in their order: the receipt, its line, then who posted it. */
const COLUMNS: readonly CsvColumn<ReceiptRow>[] = [
  { ar: 'رقم إذن الاستلام', en: 'Goods receipt', cell: ({ receipt }) => receipt.number ?? '' },
  {
    ar: 'الحالة',
    en: 'Status',
    cell: ({ receipt }, locale) => STATUS_WORDS[receipt.status][locale],
  },
  {
    // The day it was posted: a draft has none.
    ar: 'التاريخ',
    en: 'Date',
    cell: ({ receipt }) => receipt.businessDate?.toISOString().slice(0, 10) ?? '',
  },
  {
    ar: 'الفرع',
    en: 'Branch',
    typed: true,
    cell: ({ receipt }, locale) => receipt.branch.name[locale],
  },
  {
    // Typed by a person, and it may be digits alone.
    ar: 'كود المخزن',
    en: 'Warehouse code',
    typed: true,
    cell: ({ receipt }) => receipt.warehouse.code,
  },
  {
    ar: 'المخزن',
    en: 'Warehouse',
    typed: true,
    cell: ({ receipt }, locale) => receipt.warehouse.name[locale],
  },
  {
    ar: 'رقم أمر الشراء',
    en: 'Purchase order',
    cell: ({ receipt }) => receipt.purchaseOrderNumber,
  },
  { ar: 'كود المورد', en: 'Supplier code', cell: ({ receipt }) => receipt.supplier.code },
  {
    ar: 'المورد',
    en: 'Supplier',
    typed: true,
    cell: ({ receipt }, locale) => receipt.supplier.name[locale],
  },
  {
    ar: 'رقم إذن تسليم المورد',
    en: 'Supplier’s delivery-note number',
    typed: true,
    cell: ({ receipt }) => receipt.deliveryNoteNo ?? '',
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
  {
    // Accepted and refused together. What an order calls received is what was accepted of it.
    ar: 'المُسلَّم من المورد',
    en: 'Delivered by the supplier',
    cell: ofLine(({ qty }) => String(qty)),
  },
  {
    ar: 'الكمية المقبولة',
    en: 'Accepted quantity',
    cell: ofLine(({ acceptedQty }) => String(acceptedQty)),
  },
  {
    ar: 'الكمية المرفوضة',
    en: 'Refused quantity',
    cell: ofLine(({ rejectedQty }) => String(rejectedQty)),
  },
  {
    ar: 'سبب الرفض',
    en: 'Reason for refusal',
    cell: ofLine(({ reasonCode }, locale) =>
      reasonCode === null ? '' : REASON_WORDS[reasonCode][locale],
    ),
  },
  {
    ar: 'توضيح السبب',
    en: 'Reason in words',
    typed: true,
    cell: ofLine(({ reason }) => reason ?? ''),
  },
  {
    ar: 'الكمية المرتجعة',
    en: 'Returned quantity',
    cell: ofLine(({ returnedQty }) => String(returnedQty)),
  },
  { ar: 'رحَّله', en: 'Posted by', typed: true, cell: ({ receipt }) => receipt.postedByName ?? '' },
];

/** The last three, for a reader of orders: each cell where `seesPricesOf` says yes of the order's branch. */
const priceColumns = (
  seesPricesOf: (orderBranchId: unknown) => boolean,
): readonly CsvColumn<ReceiptRow>[] => {
  const priced =
    (cell: (line: AdministrationGoodsReceiptLineSub, currency: string) => string) =>
    ({ receipt, line }: ReceiptRow): string =>
      line !== null &&
      POSTING_IS_POSTED[receipt.status] &&
      seesPricesOf(receipt.purchaseOrderBranchId)
        ? cell(line, receipt.currency)
        : '';
  return [
    {
      ar: 'سعر الوحدة قبل الضريبة',
      en: 'Unit price before tax',
      cell: priced(({ unitPriceMinor }) => pounds(unitPriceMinor)),
    },
    {
      // Of what was accepted: what was refused went back with the supplier.
      ar: 'قيمة الكمية المقبولة قبل الضريبة',
      en: 'Value of the accepted quantity before tax',
      cell: priced(({ unitPriceMinor, acceptedQty }) =>
        pounds(scaleMinorUnits(unitPriceMinor, acceptedQty)),
      ),
    },
    { ar: 'العملة', en: 'Currency', cell: priced((_line, currency) => currency) },
  ];
};

/** The columns of one reader's file: a reader of no order has none of a price, not an empty one. */
export const goodsReceiptExportColumns = (
  seesPricesOf: GoodsReceiptsFound['seesPricesOf'],
): readonly CsvColumn<ReceiptRow>[] =>
  seesPricesOf === null ? COLUMNS : [...COLUMNS, ...priceColumns(seesPricesOf)];

/** The rows of one receipt. */
export const goodsReceiptRows = (receipt: AdministrationGoodsReceiptDoc): ReceiptRow[] =>
  receipt.lines.length === 0
    ? [{ receipt, no: 1, line: null }]
    : receipt.lines.map((line, i) => ({ receipt, no: i + 1, line }));

/** A cursor over receipts read as one over their rows, so the file is counted by the row. */
const rowsOf = (
  receipts: ClosableCursor<AdministrationGoodsReceiptDoc>,
): ClosableCursor<ReceiptRow> => ({
  async *[Symbol.asyncIterator]() {
    for await (const receipt of receipts) yield* goodsReceiptRows(receipt);
  },
  close: () => receipts.close(),
});

export const streamGoodsReceiptExport = async (
  res: Response,
  found: GoodsReceiptsFound,
  query: ExportAdministrationGoodsReceiptsQuery,
  locale: Locale,
): Promise<void> => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="goods-receipts-${cairoYmd(new Date())}.csv"`,
  );
  res.setHeader('Cache-Control', 'private, no-store');

  // A HEAD request gets the headers alone, and nothing is audited: see `isHeadRequest`.
  if (isHeadRequest(res)) {
    res.end();
    return;
  }

  // Made before the first write: see `drainingWriter`. A false from it means the client has gone.
  const write = drainingWriter(res);
  const columns = goodsReceiptExportColumns(found.seesPricesOf);
  let outcome: StreamedRows = { rowCount: 0, completed: false };
  if (await write(csvHeader(columns, locale))) {
    const cursor = rowsOf(found.cursor());
    outcome = await streamRows(cursor, write, (row) => csvRow(columns, row, locale));
  }
  if (outcome.failure === undefined) res.end();

  // Whole, left part-way or broken: a download is audited with the rows it handed over (`streamRows`).
  await auditService.record({
    entityRef: { moduleId: 'administration', entityType: 'goodsReceipt', entityId: 'export' },
    action: 'export',
    changes: [
      { field: 'rowCount', old: null, new: outcome.rowCount },
      { field: 'completed', old: null, new: outcome.completed },
      { field: 'filter', old: null, new: JSON.stringify(query) },
    ],
  });
  if (outcome.failure !== undefined) throw outcome.failure;
};
