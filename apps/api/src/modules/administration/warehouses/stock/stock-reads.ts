// What a person reads of the stock (P5 plan §4.1, §7.14, §8.3; design §2.4.3): what each store holds of
// each item, and the movements that made it so, a page at a time or whole, as a file. Each read here
// starts with the reader's scope over the store's branch, fail-closed, and a store or an item asked for
// only narrows it: one out of reach finds nothing, as if it had never moved.
//
// A balance names its item and its store as they are called now, so its list joins them by `_id`, and is
// filtered and ordered by what the join found: the search, the category, the minimum, the codes. The
// movements are a plain list of the ledger, and their service reads the names of its page.
//
// A FILE is read through the same stages and the same filter as its list, from a cursor. What its rows name
// is asked beside it, each once, for whoever names them before the first row is written.
import { Types, type PipelineStage, type QueryFilter } from 'mongoose';
import {
  addDaysYmd,
  cairoDayStart,
  type AdministrationStockBalanceLevel,
  type AdministrationStockMovementKind,
  type ListAdministrationStockBalancesQuery,
  type ListAdministrationStockMovementsQuery,
  type LocalizedString,
  type Paginated,
} from '@ecms/contracts';
import { branchScopeMatch } from '../../../../shared/base/branch-scope';
import { type ScopeSelector } from '../../../../shared/types';
import { type ClosableCursor } from '../../../../shared/utils/stream-rows';
import { escapeRegExp, masterSearchClause } from '../../shared/master-data';
import { WHOLE_READ } from '../../shared/whole-read';
import {
  AdministrationStockBalanceModel,
  type AdministrationStockBalanceDoc,
} from './stock-balance.model';
import { type AdministrationStockMovementDoc } from './stock-movement.model';
import {
  administrationStockMovementRepository as movements,
  type StockMovementsToExport,
} from './stock-movement.repository';

/** A balance that has moved, with what its list shows of its store and of its item. */
export interface StockBalanceRow extends Pick<
  AdministrationStockBalanceDoc,
  'warehouseId' | 'itemId' | 'branchId' | 'onHandQty'
> {
  lastMovementAt: Date;
  warehouse: { code: string; name: LocalizedString };
  item: {
    code: string;
    name: LocalizedString;
    unitId: Types.ObjectId;
    minQty: number | null;
  };
}

/** A row of the balances' file, which says what its item is filed under too. */
export interface StockBalanceFileRow extends StockBalanceRow {
  item: StockBalanceRow['item'] & { categoryId: Types.ObjectId };
}

/** What the rows of a whole file name, each once. */
export interface StockBalanceRefs {
  /** With its branch, by which the orders that deliver to it are found. */
  warehouses: { id: Types.ObjectId; branchId: Types.ObjectId }[];
  itemIds: Types.ObjectId[];
  unitIds: Types.ObjectId[];
  categoryIds: Types.ObjectId[];
}

export type StockBalanceFilters = Omit<
  ListAdministrationStockBalancesQuery,
  'page' | 'pageSize' | 'categoryId'
> & {
  /** The category asked for, with its subcategories. */
  categoryIds?: readonly string[];
};

const idsIn = (ids: readonly string[]): { $in: Types.ObjectId[] } => ({
  $in: ids.map((id) => new Types.ObjectId(id)),
});

/**
 * What each level lists (§7.14), of the items and the stores still in use: it is read for what to buy
 * again, and neither a retired item nor a retired store takes any more. An item with no minimum is
 * never low.
 */
const LEVEL: Readonly<Record<AdministrationStockBalanceLevel, Record<string, unknown>>> = {
  low: { 'item.minQty': { $ne: null }, $expr: { $lte: ['$onHandQty', '$item.minQty'] } },
  out: { onHandQty: 0 },
};

/** The one row of `from` that `localField` names, as `as`. */
const joined = (
  from: string,
  localField: string,
  as: string,
): [PipelineStage.Lookup, PipelineStage.Unwind] => [
  { $lookup: { from, localField, foreignField: '_id', as } },
  { $unwind: `$${as}` },
];

/** The codes are unique, and a pair has one row, so the order is whole. */
const BY_CODES: PipelineStage.Sort = { $sort: { 'item.code': 1, 'warehouse.code': 1 } };

/** What a row says, in the list and in the file. */
const ROW = {
  _id: 0,
  warehouseId: 1,
  itemId: 1,
  branchId: 1,
  onHandQty: 1,
  lastMovementAt: 1,
  'warehouse.code': 1,
  'warehouse.name': 1,
  'item.code': 1,
  'item.name': 1,
  'item.unitId': 1,
  'item.minQty': 1,
} as const;

/**
 * The balances that `filters` find within `scope`, named: the stages of the list and of its file, before
 * either's order. A row that never moved is no balance yet.
 */
const balanceStages = (
  { warehouseId, itemId, categoryIds, level, search }: StockBalanceFilters,
  scope: ScopeSelector,
): PipelineStage[] => {
  const words = masterSearchClause(search);
  const named: Record<string, unknown>[] = [
    ...(categoryIds === undefined ? [] : [{ 'item.categoryId': idsIn(categoryIds) }]),
    ...(level === undefined ? [] : [{ 'item.isActive': true }, LEVEL[level]]),
    ...(words === null
      ? []
      : [
          {
            $or: words.map((clause) =>
              Object.fromEntries(
                Object.entries(clause).map(([field, pattern]) => [`item.${field}`, pattern]),
              ),
            ),
          },
        ]),
  ];
  return [
    {
      $match: {
        $and: [
          branchScopeMatch(scope),
          { lastMovementAt: { $ne: null } },
          ...(warehouseId === undefined ? [] : [{ warehouseId: idsIn(warehouseId) }]),
          ...(itemId === undefined ? [] : [{ itemId: new Types.ObjectId(itemId) }]),
        ],
      },
    },
    ...joined('administration_items', 'itemId', 'item'),
    ...(named.length === 0 ? [] : [{ $match: { $and: named } }]),
    ...joined('administration_warehouses', 'warehouseId', 'warehouse'),
    ...(level === undefined ? [] : [{ $match: { 'warehouse.isActive': true } }]),
  ];
};

/** One page of what the stores within `scope` hold, by the item's code and then the store's. */
export const listStockBalances = async (
  filters: StockBalanceFilters,
  { page, pageSize }: { page: number; pageSize: number },
  scope: ScopeSelector,
): Promise<Paginated<StockBalanceRow>> => {
  const [found] = await AdministrationStockBalanceModel.aggregate<{
    items: StockBalanceRow[];
    total: { count: number }[];
  }>([
    ...balanceStages(filters, scope),
    BY_CODES,
    {
      $facet: {
        items: [{ $skip: (page - 1) * pageSize }, { $limit: pageSize }, { $project: ROW }],
        total: [{ $count: 'count' }],
      },
    },
  ]).exec();
  const totalItems = found?.total[0]?.count ?? 0;
  return {
    items: found?.items ?? [],
    meta: { page, pageSize, totalItems, totalPages: Math.max(1, Math.ceil(totalItems / pageSize)) },
  };
};

/** Every balance that the list's filters find within `scope`, in its order; and what they name. */
export const stockBalancesToExport = (
  filters: StockBalanceFilters,
  scope: ScopeSelector,
): { cursor: () => ClosableCursor<StockBalanceFileRow>; refs: () => Promise<StockBalanceRefs> } => {
  const found = balanceStages(filters, scope);
  return {
    cursor: () =>
      AdministrationStockBalanceModel.aggregate<StockBalanceFileRow>([
        ...found,
        BY_CODES,
        { $project: { ...ROW, 'item.categoryId': 1 } },
      ])
        .option(WHOLE_READ)
        .cursor() as ClosableCursor<StockBalanceFileRow>,
    refs: async () => {
      const [refs] = await AdministrationStockBalanceModel.aggregate<StockBalanceRefs>([
        ...found,
        {
          $group: {
            _id: null,
            warehouses: { $addToSet: { id: '$warehouseId', branchId: '$branchId' } },
            itemIds: { $addToSet: '$itemId' },
            unitIds: { $addToSet: '$item.unitId' },
            categoryIds: { $addToSet: '$item.categoryId' },
          },
        },
      ]).exec();
      return refs ?? { warehouses: [], itemIds: [], unitIds: [], categoryIds: [] };
    },
  };
};

export type StockMovementFilters = Omit<ListAdministrationStockMovementsQuery, 'page' | 'pageSize'>;

/** What the movements' filters ask of the ledger. */
const movementFilter = ({
  warehouseId,
  itemId,
  kinds,
  search,
  from,
  to,
}: StockMovementFilters): QueryFilter<AdministrationStockMovementDoc> => ({
  at: { $gte: cairoDayStart(from), $lt: cairoDayStart(addDaysYmd(to, 1)) },
  ...(warehouseId === undefined ? {} : { warehouseId: new Types.ObjectId(warehouseId) }),
  ...(itemId === undefined ? {} : { itemId: new Types.ObjectId(itemId) }),
  ...(kinds === undefined ? {} : { kind: { $in: kinds } }),
  // The start of a document's number, without regard to case.
  ...(search === undefined || search === ''
    ? {}
    : { 'source.docNumber': new RegExp(`^${escapeRegExp(search)}`, 'i') }),
});

/** One page of the movements within `scope`, newest first. */
export const listStockMovements = (
  filters: StockMovementFilters,
  { page, pageSize }: { page: number; pageSize: number },
  scope: ScopeSelector,
): Promise<Paginated<AdministrationStockMovementDoc>> =>
  movements.list({
    filter: movementFilter(filters),
    page,
    pageSize,
    sortBy: 'at',
    sortDir: 'desc',
    sortableFields: ['at'],
    scope,
  });

/** Every movement that the list's filters find within `scope`, in its order; and what they name. */
export const stockMovementsToExport = (
  filters: StockMovementFilters,
  scope: ScopeSelector,
): StockMovementsToExport => movements.toExport(movementFilter(filters), scope);

/** How much moved by each kind, over everything the filters find within `scope`. */
export const stockMovementTotals = (
  filters: StockMovementFilters,
  scope: ScopeSelector,
): Promise<Partial<Record<AdministrationStockMovementKind, number>>> =>
  movements.totalsByKind(movementFilter(filters), scope);
