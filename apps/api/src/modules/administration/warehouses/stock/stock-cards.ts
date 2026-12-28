// The two cards of the stock (P5 plan §7.13; design §14.6): «كارت صنف», an item's movements over a range,
// each with the balance just after it; and «كارت مخزن», what every item of one store did over one. Both add up
// the ledger alone, and ask no balance whether it agrees: that is the integrity report's to ask. As in
// `stock-reads.ts`, each read here starts with the reader's scope over the store's branch, fail-closed.
//
// THE OPENING is what the range found on hand, «رصيد أول المدة», and never the document of that name, whose
// movements count in the range like any other.
//
// CUT BY `at`, ORDERED BY `moveSeq` IN ONE STORE. Two servers' clocks may disagree, so on either side of a
// midnight an `out` can stand before the `in` it rests on, and one card then open, or pass, below nought. Its
// closing is still right, and nothing here corrects it (design §14.6).
//
// THE BALANCE IS WORKED OUT OVER THE WHOLE RANGE, and a page picks rows out of it: no `after` changes with the
// page it is read on, as in the fleet's custody ledger (`custody-ledger.ts`).
import { Types, type QueryFilter } from 'mongoose';
import {
  addDaysYmd,
  cairoDayStart,
  type AdministrationStockMovementKind,
  type ExportAdministrationItemCardQuery,
  type ExportAdministrationWarehouseCardQuery,
} from '@ecms/contracts';
import { type ScopeSelector } from '../../../../shared/types';
import { type AdministrationStockMovementDoc } from './stock-movement.model';
import {
  administrationStockMovementRepository as movements,
  type StockCardMovement,
  type StockItemSums,
} from './stock-movement.repository';

/** The page of a card that is asked for; null asks for all of it, for its file. */
export type StockCardPage = { page: number; pageSize: number } | null;

export type ItemCardFilters = ExportAdministrationItemCardQuery;

export type WarehouseCardFilters = Omit<ExportAdministrationWarehouseCardQuery, 'categoryId'> & {
  /** The category asked for, with its subcategories. */
  categoryIds?: readonly string[];
};

/** Up to and without the first instant of the day after `to`. */
const endOf = (to: string): Date => cairoDayStart(addDaysYmd(to, 1));

// ── The item card ───────────────────────────────────────────────────────────

const ofItem = ({
  itemId,
  warehouseId,
}: ItemCardFilters): QueryFilter<AdministrationStockMovementDoc> => ({
  itemId: new Types.ObjectId(itemId),
  ...(warehouseId === undefined ? {} : { warehouseId: new Types.ObjectId(warehouseId) }),
  bucket: 'onHand',
});

/** What was on hand before the range: nothing, where it begins with the item's first movement. */
export const itemCardOpening = async (
  filters: ItemCardFilters,
  scope: ScopeSelector,
): Promise<number> =>
  filters.from === undefined
    ? 0
    : movements.netQty({ ...ofItem(filters), at: { $lt: cairoDayStart(filters.from) } }, scope);

/** Every movement of the range, in one store in the order they happened to it, over several by their time. */
export const itemCardRows = (
  filters: ItemCardFilters,
  scope: ScopeSelector,
): Promise<StockCardMovement[]> => {
  const { warehouseId, from, to } = filters;
  const at = {
    ...(from === undefined ? {} : { $gte: cairoDayStart(from) }),
    ...(to === undefined ? {} : { $lt: endOf(to) }),
  };
  return movements.forCard(
    { ...ofItem(filters), ...(Object.keys(at).length === 0 ? {} : { at }) },
    // Two stores share no sequence.
    warehouseId === undefined ? { at: 1, createdAt: 1, _id: 1 } : { moveSeq: 1 },
    scope,
  );
};

/** A movement, and what was on hand just after it. */
export type Folded<Row> = Row & { after: number };
export type ItemCardRow = Folded<StockCardMovement>;

/** The balance carried from the opening over every row of a range, in the order they are given. */
export const foldItemCard = <Row extends Pick<AdministrationStockMovementDoc, 'direction' | 'qty'>>(
  openingQty: number,
  rows: readonly Row[],
): { openingQty: number; rows: Folded<Row>[]; closingQty: number } => {
  let onHand = openingQty;
  const folded = rows.map((row) => {
    onHand += row.direction === 'in' ? row.qty : -row.qty;
    return { ...row, after: onHand };
  });
  return { openingQty, rows: folded, closingQty: onHand };
};

/** The rows of a page, of a card that is folded already. */
export const cardRowsOn = <Row>(rows: readonly Row[], page: StockCardPage): readonly Row[] =>
  page === null ? rows : rows.slice((page.page - 1) * page.pageSize, page.page * page.pageSize);

// ── The warehouse card ──────────────────────────────────────────────────────

/** An item of the store: what the range found on hand, what it brought and took, and what it left. */
export interface WarehouseCardRow extends Omit<StockItemSums, 'byKind'> {
  /** A kind that moved nothing is left out. */
  byKind: Partial<Record<AdministrationStockMovementKind, number>>;
  closingQty: number;
}

/** The items that moved in a store by the range's end, before it or in it, by their codes. */
export const listWarehouseCard = async (
  { warehouseId, categoryIds, from, to }: WarehouseCardFilters,
  page: StockCardPage,
  scope: ScopeSelector,
): Promise<{ rows: WarehouseCardRow[]; totalItems: number }> => {
  const { items, totalItems } = await movements.sumsByItem(
    { warehouseId: new Types.ObjectId(warehouseId), bucket: 'onHand', at: { $lt: endOf(to) } },
    { start: cairoDayStart(from), categoryIds, page },
    scope,
  );
  return {
    rows: items.map(({ byKind, ...sums }) => ({
      ...sums,
      byKind: Object.fromEntries(Object.entries(byKind).filter(([, qty]) => qty > 0)),
      closingQty: sums.openingQty + sums.inQty - sums.outQty,
    })),
    totalItems,
  };
};
