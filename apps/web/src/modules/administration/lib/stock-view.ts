// How the stock's screens read a balance and a movement (P5 plan §4.1, §9.4): pure, so a spec proves
// each rule without a browser, after `lib/purchase-order-view.ts`.
//
//   • THE MOVEMENTS ARE ASKED FOR A RANGE, always: the server answers none without its two days. A visit
//     opens on the last thirty, and a range the server would refuse is refused here first, by its own
//     two rules, so the reader is told at once and in words.
//   • A BALANCE'S ROW OPENS ITS MOVEMENTS, and its button the item's card (P5.W6b), on the same days. An
//     item that last moved before those thirty brings days of its own, or its row would open on an empty list.
//   • A DOCUMENT IS A LINK only when the reader may open it and its kind has a page: the API says the
//     first (`opens`), which is true of a kind whose screens are not built yet.
import {
  ADMINISTRATION_STOCK_ADJUSTMENT_REASON_CODES,
  ADMINISTRATION_STOCK_BALANCE_LEVELS,
  ADMINISTRATION_STOCK_MOVEMENT_KINDS,
  ADMINISTRATION_STOCK_RANGE_MAX_DAYS,
  ADMINISTRATION_SUPPLIER_RETURN_REASONS,
  addDaysYmd,
  cairoYmd,
  daysBetweenYmd,
  isYmd,
  type AdministrationStockBalanceDto,
  type AdministrationStockBalanceLevel,
  type AdministrationStockDocumentKind,
  type AdministrationStockMovementDto,
  type AdministrationStockMovementKind,
  type AdministrationStockMovementsMeta,
} from '@ecms/contracts';
import { type Tone } from '../../../shared/ui/Badge';

// ── Words and tones ─────────────────────────────────────────────────────────

/** Each kind's pill, as IT's store reads them: in is green, out is blue, a return the brand's, a loss red. */
export const STOCK_MOVEMENT_TONE: Readonly<Record<AdministrationStockMovementKind, Tone>> = {
  openingBalance: 'neutral',
  goodsReceipt: 'success',
  supplierReturn: 'brand',
  issue: 'info',
  issueReturn: 'brand',
  adjustmentIn: 'success',
  adjustmentOut: 'info',
  writeOff: 'danger',
};

/** An address may hold any word: one that is no level, or no kind, is left out. */
export const isStockLevel = (value: string): value is AdministrationStockBalanceLevel =>
  (ADMINISTRATION_STOCK_BALANCE_LEVELS as readonly string[]).includes(value);

export const isMovementKind = (value: string): value is AdministrationStockMovementKind =>
  (ADMINISTRATION_STOCK_MOVEMENT_KINDS as readonly string[]).includes(value);

/** The reasons that one kind of document gives its lines, and the key of each one's words. */
interface LineReasons {
  codes: readonly string[];
  words: (code: string) => string;
}

const ADJUSTMENT_REASONS: LineReasons = {
  codes: ADMINISTRATION_STOCK_ADJUSTMENT_REASON_CODES,
  words: (code) => `administration.stockAdjustments.lineReasons.${code}`,
};

/**
 * An opening, a receipt and an issue give their lines no reason; a stock return's words join with its screens
 * (P6.W4a).
 */
const LINE_REASONS: Readonly<Partial<Record<AdministrationStockMovementKind, LineReasons>>> = {
  adjustmentIn: ADJUSTMENT_REASONS,
  adjustmentOut: ADJUSTMENT_REASONS,
  writeOff: ADJUSTMENT_REASONS,
  supplierReturn: {
    codes: ADMINISTRATION_SUPPLIER_RETURN_REASONS,
    words: (code) => `administration.supplierReturns.reasonCodes.${code}`,
  },
};

/**
 * The words of a line's reason, or null for a code that has none: a key must not be shown in their place.
 * The kind decides which: an adjustment and a return share three codes, `damaged` among them, and each
 * says them in its own words.
 */
export const stockReasonKey = (
  code: string | null,
  kind: AdministrationStockMovementKind,
): string | null => {
  const reasons = LINE_REASONS[kind];
  return code !== null && reasons?.codes.includes(code) === true ? reasons.words(code) : null;
};

// ── The balances ────────────────────────────────────────────────────────────

/** Which sentence an empty list says, under `administration.stock.empty`. */
export type StockEmpty = 'filtered' | 'low' | 'none';

/**
 * That no item is below its minimum stays true of one store, so a store chosen keeps that sentence;
 * once the items are narrowed too, all it can say is that nothing matches.
 */
export const stockEmptyKey = ({
  level,
  search,
  categoryId,
  itemId,
  warehouseId,
}: {
  level: AdministrationStockBalanceLevel | '';
  search: string;
  categoryId: string;
  itemId: string;
  warehouseId: string;
}): StockEmpty => {
  const ofItems = [search, categoryId, itemId].some((value) => value !== '');
  if (level === 'low' && !ofItems) return 'low';
  return ofItems || level !== '' || warehouseId !== '' ? 'filtered' : 'none';
};

// ── The movements' days ─────────────────────────────────────────────────────

/** Cairo days, both included, as the endpoint reads them. */
export interface StockRange {
  from: string;
  to: string;
}

/** How many days a visit opens on, today among them. */
export const STOCK_RANGE_DEFAULT_DAYS = 30;

export const defaultStockRange = (today: string): StockRange => ({
  from: addDaysYmd(today, 1 - STOCK_RANGE_DEFAULT_DAYS),
  to: today,
});

/**
 * One day that an address holds for a filter nobody has to set, or '' for what no calendar has: the server
 * would refuse the whole list for it.
 */
export const readDay = (value: string | null): string =>
  value !== null && isYmd(value) ? value : '';

/**
 * The range an address asks for, each day alone: whoever gave one has said half of what they want. A
 * value that is no real day reads as absent.
 */
export const readStockRange = (
  { from, to }: { from: string | null; to: string | null },
  today: string,
): StockRange => {
  const fallback = defaultStockRange(today);
  return {
    from: readDay(from) || fallback.from,
    to: readDay(to) || fallback.to,
  };
};

export type StockRangeProblem = 'order' | 'tooLong';

/** Why the server would refuse a range, by its own two rules, or null when it would not. */
export const stockRangeProblem = ({ from, to }: StockRange): StockRangeProblem | null => {
  if (from > to) return 'order';
  return daysBetweenYmd(from, to) + 1 > ADMINISTRATION_STOCK_RANGE_MAX_DAYS ? 'tooLong' : null;
};

/**
 * The days on which a balance's movements are opened, and none where the days a visit opens on hold the
 * last of them: an older one brings its own, from that movement on, for as long as one read takes.
 */
export const daysOfBalance = (
  { lastMovementAt }: Pick<AdministrationStockBalanceDto, 'lastMovementAt'>,
  today: string,
): Partial<StockRange> => {
  const from = cairoYmd(new Date(lastMovementAt));
  if (from >= defaultStockRange(today).from) return {};
  const to = addDaysYmd(from, ADMINISTRATION_STOCK_RANGE_MAX_DAYS - 1);
  return to < today ? { from, to } : { from };
};

/** The movements of a balance, by its item and its store. */
export const stockMovementsPath = (
  balance: Pick<AdministrationStockBalanceDto, 'itemId' | 'lastMovementAt' | 'warehouseId'>,
  today: string,
): string => {
  const { itemId, warehouseId } = balance;
  const asked = new URLSearchParams({
    item: itemId,
    warehouse: warehouseId,
    ...daysOfBalance(balance, today),
  });
  return `/administration/stock/movements?${asked.toString()}`;
};

// ── A movement ──────────────────────────────────────────────────────────────

/** Where each kind of document opens; a kind joins with its screens (P5.W1b, P5.W2, P5.W3a, P5.W4, P6.W3a). */
export const STOCK_DOCUMENT_PATHS: Readonly<
  Partial<Record<AdministrationStockDocumentKind, string>>
> = {
  goodsReceipt: '/administration/goods-receipts',
  openingBalance: '/administration/stock/opening-balances',
  stockAdjustment: '/administration/stock-adjustments',
  stockIssue: '/administration/stock-issues',
  supplierReturn: '/administration/supplier-returns',
};

/** The record of the document that moved the stock, or null where its number is only text. */
export const stockDocumentPath = ({
  kind,
  id,
  opens,
}: AdministrationStockMovementDto['document']): string | null => {
  const register = STOCK_DOCUMENT_PATHS[kind];
  return opens && register !== undefined ? `${register}/${id}` : null;
};

/**
 * One item's totals, always the eight kinds in one order, so the band keeps its cells while the filters
 * change. A kind the filters asked for and found none of is 0; one they left out is unknown, as every
 * kind is before the totals are read. No kind named asks for all.
 */
export const stockTotalCells = (
  totals: AdministrationStockMovementsMeta['totals'] | undefined,
  kinds: readonly AdministrationStockMovementKind[],
): { kind: AdministrationStockMovementKind; qty: number | undefined }[] =>
  ADMINISTRATION_STOCK_MOVEMENT_KINDS.map((kind) => ({
    kind,
    qty:
      totals == null || (kinds.length > 0 && !kinds.includes(kind))
        ? undefined
        : (totals[kind] ?? 0),
  }));
