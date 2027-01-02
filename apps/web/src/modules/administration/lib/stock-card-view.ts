// How an item's card «كارت صنف» is asked for and drawn (P5 plan §7.13, §9.4): pure, so a spec proves each
// rule without a browser, after `lib/stock-view.ts`.
//
//   • THE DAYS open on the last thirty, as the movements'. In one store the start may be emptied, which reads
//     the item's whole history there; the address says so by a word, for a box left out of it means the
//     thirty days. Over every store the server takes no range without its two days, nor a longer one than
//     the movements', so the word means nothing there.
//   • THE LINES stand between two balances, which are the whole range's on every page and are the answer's:
//     nothing here is worked out from the rows of one page. The page and the paper draw the same lines.
import {
  type AdministrationItemCardDto,
  type AdministrationItemCardRowDto,
  type LocalizedString,
  type PageMeta,
} from '@ecms/contracts';
import {
  defaultStockRange,
  readStockRange,
  stockRangeProblem,
  stockReasonKey,
  type StockRange,
  type StockRangeProblem,
} from './stock-view';

// ── The days ────────────────────────────────────────────────────────────────

/** `from` is null for the item's whole history in one store, and is then not sent. */
export interface ItemCardDays {
  from: string | null;
  to: string;
}

/** What an address holds of a start that was emptied. */
export const WHOLE_HISTORY = 'start';

export const readItemCardDays = (
  { from, to, warehouseId }: { from: string | null; to: string | null; warehouseId: string },
  today: string,
): ItemCardDays => {
  const range = readStockRange({ from, to }, today);
  return from === WHOLE_HISTORY && warehouseId !== '' ? { ...range, from: null } : range;
};

/** Why the server would refuse the days, or null: in one store no length is too long. */
export const itemCardDaysProblem = (
  { from, to }: ItemCardDays,
  warehouseId: string,
): StockRangeProblem | null => {
  if (from === null) return null;
  const problem = stockRangeProblem({ from, to });
  return problem === 'tooLong' && warehouseId !== '' ? null : problem;
};

/**
 * The card of an item, in one store or over all of them ('' or none). A day that a visit opens on anyway is
 * not written, so that a link keeps moving with the calendar.
 */
export const stockItemCardPath = (
  {
    itemId,
    warehouseId = '',
    from,
    to,
  }: { itemId: string; warehouseId?: string } & Partial<StockRange>,
  today: string,
): string => {
  const opensOn = defaultStockRange(today);
  const asked = new URLSearchParams({ item: itemId });
  if (warehouseId !== '') asked.set('warehouse', warehouseId);
  if (from !== undefined && from !== opensOn.from) asked.set('from', from);
  if (to !== undefined && to !== opensOn.to) asked.set('to', to);
  return `/administration/stock/item-card?${asked.toString()}`;
};

// ── The lines ───────────────────────────────────────────────────────────────

/** How many movements of the range stand on the pages before this one, and on those after it. */
export interface MovementsAround {
  before: number;
  after: number;
}

/** By the answer's own page and never the address's, which may already hold the next one. */
export const movementsAround = (
  { page, pageSize, totalItems }: PageMeta,
  rows: number,
): MovementsAround => {
  // A page past the last is drawn once before the reader is taken back.
  const before = Math.min((page - 1) * pageSize, totalItems);
  return { before, after: Math.max(0, totalItems - before - rows) };
};

export type ItemCardLine =
  | { is: 'opening' | 'closing'; qty: number }
  | { is: 'before' | 'after'; count: number }
  | { is: 'notMoved' }
  | { is: 'movement'; movement: AdministrationItemCardRowDto };

/**
 * The card's lines, the oldest first: the opening, how many movements the earlier pages hold, this page's in
 * the server's order, that nothing moved where the whole range holds none, how many the later pages hold,
 * and the closing.
 */
export const itemCardLines = (
  { openingQty, closingQty, rows }: AdministrationItemCardDto,
  { before, after }: MovementsAround,
): ItemCardLine[] => [
  { is: 'opening', qty: openingQty },
  ...(before === 0 ? [] : [{ is: 'before' as const, count: before }]),
  ...rows.map((movement) => ({ is: 'movement' as const, movement })),
  ...(before + rows.length + after === 0 ? [{ is: 'notMoved' as const }] : []),
  ...(after === 0 ? [] : [{ is: 'after' as const, count: after }]),
  { is: 'closing', qty: closingQty },
];

/** One of each on a card, but the movements. */
export const itemCardLineKey = (line: ItemCardLine): string =>
  line.is === 'movement' ? line.movement.id : line.is;

/**
 * That nothing moved, under `administration.stock.itemCard`: over every store within reach, or in one during
 * the days asked for, or in one ever. The last is said only of a history read to today: the item may have
 * moved after an earlier end.
 */
export const itemCardNotMovedKey = (
  { warehouse, from, to }: Pick<AdministrationItemCardDto, 'from' | 'to' | 'warehouse'>,
  today: string,
): 'neverMoved' | 'notMoved' | 'notMovedAnywhere' => {
  if (warehouse === null) return 'notMovedAnywhere';
  return from === null && (to === null || to >= today) ? 'neverMoved' : 'notMoved';
};

/** What stands under «الطرف الآخر» of a movement, or null. */
export type ItemCardParty =
  | { supplier: LocalizedString }
  | { department: LocalizedString }
  | { reasonKey: string | null; reason: string | null };

/**
 * Whom the goods came from or went to: a supplier, or the department that had asked for what the store gave
 * out or took back; else why an adjustment or a write-off was made. Why goods went back, or came back, is not
 * whom they went to or came from, so a return's reason is not said, as in the card's file.
 */
export const itemCardParty = ({
  supplier,
  department,
  kind,
  reasonCode,
  reason,
}: Pick<
  AdministrationItemCardRowDto,
  'department' | 'kind' | 'reason' | 'reasonCode' | 'supplier'
>): ItemCardParty | null => {
  if (supplier !== null) return { supplier: supplier.name };
  if (department !== null) return { department };
  if (kind === 'supplierReturn' || kind === 'issueReturn') return null;
  const reasonKey = stockReasonKey(reasonCode, kind);
  return reasonKey === null && reason === null ? null : { reasonKey, reason };
};
