// What a person reads of the stock (P5 plan §4.1, §7.14; design §2.4.3): what each store holds of each
// item, and the movements that made it so. Each read here starts with the reader's scope over the
// store's branch, fail-closed, and a store or an item asked for only narrows it: one out of reach finds
// nothing, as if it had never moved.
//
// A balance names its item and its store as they are called now, so its list joins them by `_id`, and is
// filtered and ordered by what the join found: the search, the category, the minimum, the codes. The
// movements are a plain list of the ledger, and their service reads the names of its page.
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
import { escapeRegExp, masterSearchClause } from '../../shared/master-data';
import {
  AdministrationStockBalanceModel,
  type AdministrationStockBalanceDoc,
} from './stock-balance.model';
import { type AdministrationStockMovementDoc } from './stock-movement.model';
import { administrationStockMovementRepository as movements } from './stock-movement.repository';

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

/**
 * The balances that `filters` find within `scope`, named, by the item's code and then the store's: the
 * list's stages before its page. A row that never moved is no balance yet.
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
    // The codes are unique, and a pair has one row, so the order is whole.
    { $sort: { 'item.code': 1, 'warehouse.code': 1 } },
  ];
};

/** One page of what the stores within `scope` hold. */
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
    {
      $facet: {
        items: [
          { $skip: (page - 1) * pageSize },
          { $limit: pageSize },
          {
            $project: {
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
            },
          },
        ],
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

/** How much moved by each kind, over everything the filters find within `scope`. */
export const stockMovementTotals = (
  filters: StockMovementFilters,
  scope: ScopeSelector,
): Promise<Partial<Record<AdministrationStockMovementKind, number>>> =>
  movements.totalsByKind(movementFilter(filters), scope);
