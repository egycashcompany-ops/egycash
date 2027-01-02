// The two cards of the stock as CSV files (P5 plan §7.13, §8.3): the same answer that the card gives on the
// screen, whole and under the reader's `.export` reach. Built in memory before the first header is sent, as
// the comparison's file is (`procurement/rfqs/rfq-export.ts`), since a card is folded whole and has no cursor
// to stream; sent and audited in the same shape.
//
// AN ITEM'S CARD OPENS AND CLOSES WITH A BALANCE, in the words of the screen. Those two lines are no
// movement, so `rowCount` does not count them.
//
// NO COST AND NO PRICE, for anybody (§9.3).
import { type Response } from 'express';
import {
  ADMINISTRATION_STOCK_MOVEMENT_KINDS,
  type ExportAdministrationItemCardQuery,
  type ExportAdministrationWarehouseCardQuery,
  type Locale,
  type LocalizedString,
} from '@ecms/contracts';
import { auditService } from '../../../platform/audit';
import { drainingWriter } from '../../../shared/utils/draining-writer';
import { isHeadRequest } from '../../../shared/utils/stream-rows';
import { cairoYmd } from '../shared/cairo-day';
import { csvHeader, csvRow, type CsvColumn } from '../shared/csv-cells';
import {
  KIND_WORDS,
  reasonWord,
  type ItemCardRow,
  type StockItemCard,
  type StockWarehouseCard,
  type WarehouseCardRow,
} from '../warehouses/stock/index';
import type { CardOtherSide } from './item-card';

// ── The item card ───────────────────────────────────────────────────────────

/** A line of the item card's file: a movement, or the balance that the card opens or closes with. */
export interface ItemCardLine {
  movement: ItemCardRow | null;
  /** What moved, or which of the two balances it is. */
  says: LocalizedString;
  balance: number;
}

const OPENING: LocalizedString = { ar: 'رصيد أول المدة', en: 'Balance at start of period' };
const CLOSING: LocalizedString = { ar: 'رصيد آخر المدة', en: 'Balance at end of period' };

/** A movement's own cell, empty on the two balances. */
const ofMovement =
  (cell: (movement: ItemCardRow, locale: Locale) => string): CsvColumn<ItemCardLine>['cell'] =>
  ({ movement }, locale) =>
    movement === null ? '' : cell(movement, locale);

/** The item card's columns, in their order. */
export const itemCardExportColumns = ({
  stores,
  suppliers,
  departments,
}: Pick<StockItemCard, 'stores'> & CardOtherSide): readonly CsvColumn<ItemCardLine>[] => [
  { ar: 'التاريخ', en: 'Date', cell: ofMovement(({ at }) => cairoYmd(at)) },
  {
    ar: 'رقم المستند',
    en: 'Document number',
    cell: ofMovement(({ source }) => source.docNumber),
  },
  { ar: 'الحركة', en: 'Movement', cell: ({ says }, locale) => says[locale] },
  {
    ar: 'الطرف الآخر',
    en: 'Other party',
    typed: true,
    cell: ofMovement((movement, locale) => {
      const document = String(movement.source.docId);
      const other = suppliers.get(document)?.supplier.name ?? departments.get(document);
      if (other !== undefined) return other[locale];
      // Why goods went back, or came back, is not whom they went to or came from.
      if (movement.kind === 'supplierReturn' || movement.kind === 'issueReturn') return '';
      return [reasonWord(movement, locale), movement.reason ?? '']
        .filter((words) => words !== '')
        .join(': ');
    }),
  },
  // Two stores of two branches may share a name, and on a card of every store they stand side by side.
  {
    ar: 'كود المخزن',
    en: 'Warehouse code',
    typed: true,
    cell: ofMovement(({ warehouseId }) => stores.get(String(warehouseId))?.snap.code ?? ''),
  },
  {
    ar: 'المخزن',
    en: 'Warehouse',
    typed: true,
    cell: ofMovement(
      ({ warehouseId }, locale) => stores.get(String(warehouseId))?.snap.name[locale] ?? '',
    ),
  },
  {
    ar: 'وارد',
    en: 'In',
    cell: ofMovement(({ direction, qty }) => (direction === 'in' ? String(qty) : '')),
  },
  {
    ar: 'صادر',
    en: 'Out',
    cell: ofMovement(({ direction, qty }) => (direction === 'out' ? String(qty) : '')),
  },
  { ar: 'الرصيد', en: 'Balance', cell: ({ balance }) => String(balance) },
];

// ── The warehouse card ──────────────────────────────────────────────────────

/** The warehouse card's columns, in their order: a kind that moved nothing is 0, as `in` and `out` are. */
export const warehouseCardExportColumns = ({
  categories,
  units,
}: Pick<StockWarehouseCard, 'categories' | 'units'>): readonly CsvColumn<WarehouseCardRow>[] => [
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
  { ar: 'أول المدة', en: 'Start of period', cell: ({ openingQty }) => String(openingQty) },
  ...ADMINISTRATION_STOCK_MOVEMENT_KINDS.map((kind) => ({
    ...KIND_WORDS[kind],
    cell: ({ byKind }: WarehouseCardRow) => String(byKind[kind] ?? 0),
  })),
  { ar: 'وارد', en: 'In', cell: ({ inQty }) => String(inQty) },
  { ar: 'صادر', en: 'Out', cell: ({ outQty }) => String(outQty) },
  { ar: 'آخر المدة', en: 'End of period', cell: ({ closingQty }) => String(closingQty) },
];

// ── The files ───────────────────────────────────────────────────────────────

/** A card's file: its rows, which are counted, and the lines about them, which are not. */
interface CardFile {
  report: 'item-card' | 'warehouse-card';
  /** Whose card it is, for the file's name: two cards of one day are told apart by it. */
  code: string;
  before: readonly string[];
  rows: readonly string[];
  after: readonly string[];
}

/**
 * Send the file, and audit it once it has gone. A download the client left part-way, or that broke,
 * is audited too, with the rows handed over before it ended.
 */
const sendCard = async (
  res: Response,
  { report, code, before, rows, after }: CardFile,
  query: ExportAdministrationItemCardQuery | ExportAdministrationWarehouseCardQuery,
): Promise<void> => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${report}-${code}-${cairoYmd(new Date())}.csv"`,
  );
  res.setHeader('Cache-Control', 'private, no-store');

  // A HEAD request gets the headers alone, and nothing is audited: see `isHeadRequest`.
  if (isHeadRequest(res)) {
    res.end();
    return;
  }

  // Made before the first write: see `drainingWriter`. A false from it means the client has gone.
  const write = drainingWriter(res);
  let rowCount = 0;
  let completed = false;
  try {
    let open = true;
    for (const line of before) open = open && (await write(line));
    for (const row of rows) {
      open = open && (await write(row));
      if (!open) break;
      rowCount += 1;
    }
    for (const line of after) open = open && (await write(line));
    completed = open;
    res.end();
  } finally {
    await auditService.record({
      entityRef: { moduleId: 'administration', entityType: 'stock', entityId: 'export' },
      action: 'export',
      changes: [
        // The stock's files share one entity, so the row says which of them it was.
        { field: 'report', old: null, new: report },
        { field: 'rowCount', old: null, new: rowCount },
        { field: 'completed', old: null, new: completed },
        { field: 'filter', old: null, new: JSON.stringify(query) },
      ],
    });
  }
};

export const sendItemCardExport = async (
  res: Response,
  { card, otherSide }: { card: StockItemCard; otherSide: CardOtherSide },
  query: ExportAdministrationItemCardQuery,
  locale: Locale,
): Promise<void> => {
  const columns = itemCardExportColumns({ stores: card.stores, ...otherSide });
  const line = (one: ItemCardLine): string => csvRow(columns, one, locale);
  await sendCard(
    res,
    {
      report: 'item-card',
      code: card.item.snap.itemCode,
      before: [
        csvHeader(columns, locale),
        line({ movement: null, says: OPENING, balance: card.openingQty }),
      ],
      rows: card.rows.map((row) =>
        line({ movement: row, says: KIND_WORDS[row.kind], balance: row.after }),
      ),
      after: [line({ movement: null, says: CLOSING, balance: card.closingQty })],
    },
    query,
  );
};

export const sendWarehouseCardExport = async (
  res: Response,
  card: StockWarehouseCard,
  query: ExportAdministrationWarehouseCardQuery,
  locale: Locale,
): Promise<void> => {
  const columns = warehouseCardExportColumns(card);
  await sendCard(
    res,
    {
      report: 'warehouse-card',
      code: card.warehouse.snap.code,
      before: [csvHeader(columns, locale)],
      rows: card.rows.map((row) => csvRow(columns, row, locale)),
      after: [],
    },
    query,
  );
};
