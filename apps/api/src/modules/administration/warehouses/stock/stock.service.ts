// The stock as its lists, its cards and their files show it (P5 plan §4.1, §6.12, §7.13, §7.14, §8.3; OD-73
// A). It reads, and writes nothing: what a store holds changes only as a document is posted
// (`stock-posting.ts`). So there is no act here, and two keys over the store's branch:
// `administrationStock.view` for the lists and the cards, and `administrationStock.export` for a file,
// whatever the first of them reaches. A card is one read for both, so its route says which key it asks by.
//
// WHAT A ROW DOES NOT SAY is said by not saying it. A cost reaches only whoever sees the whole company's
// orders: judged by the store's branch, a movement would show a price that the order itself hides from
// the same reader (§9.3). A card says no cost to anybody. What is on order is counted over the orders the
// reader may see.
import {
  type AdministrationStockDocumentKind,
  type AdministrationStockMovementsMeta,
  type ExportAdministrationItemCardQuery,
  type ExportAdministrationStockBalancesQuery,
  type ExportAdministrationStockMovementsQuery,
  type ExportAdministrationWarehouseCardQuery,
  type ListAdministrationStockBalancesQuery,
  type ListAdministrationStockMovementsQuery,
  type LocalizedString,
  type Paginated,
} from '@ecms/contracts';
import { directoryProfileService } from '../../../../platform/directory';
import { NotFoundError } from '../../../../shared/errors';
import { scopeOf, scopeSelector, type AuthContext } from '../../../../shared/types';
import { administrationCatalogItemService } from '../../catalog/catalog-items/index';
import {
  administrationItemCategoryService,
  type ItemCategoryLabel,
} from '../../catalog/item-categories/index';
import { itemSnapsOf, type AdministrationItemSnap } from '../../catalog/items/index';
import { purchaseOrdersToCome } from '../../procurement/purchase-orders/index';
import { findsBranchOf } from '../../shared/branch-scope';
import {
  warehouseSnapsOf,
  type AdministrationWarehouseSnap,
  type NamedWarehouse,
} from '../warehouses/index';
import { departmentsOfMovements } from './movement-departments';
import { pairKey } from './stock-balance.data';
import {
  cardRowsOn,
  foldItemCard,
  itemCardOpening,
  itemCardRows,
  listWarehouseCard,
  type ItemCardRow,
  type StockCardPage,
  type WarehouseCardRow,
} from './stock-cards';
import { type StockBalancesFound, type StockMovementsFound } from './stock-export';
import { type AdministrationStockMovementDoc } from './stock-movement.model';
import {
  listStockBalances,
  listStockMovements,
  stockBalancesToExport,
  stockMovementsToExport,
  stockMovementTotals,
  type StockBalanceRefs,
  type StockBalanceRow,
} from './stock-reads';

const VIEW = 'administrationStock.view';
const EXPORT = 'administrationStock.export';
const SEES_COSTS = 'administrationPurchaseOrder.view';

/** The keys that open each document a movement comes from: any of them, on the store's branch. */
export const STOCK_DOCUMENT_READ_KEYS: Readonly<
  Record<AdministrationStockDocumentKind, readonly string[]>
> = {
  goodsReceipt: ['administrationGoodsReceipt.view'],
  supplierReturn: ['administrationSupplierReturn.view'],
  openingBalance: [VIEW],
  stockAdjustment: ['administrationStockAdjustment.view', 'administrationStockAdjustment.approve'],
  stockIssue: ['administrationStockIssue.view'],
  stockReturn: ['administrationStockReturn.view'],
};

/** What a page of balances is shown with. */
export interface StockBalanceLabels {
  units: ReadonlyMap<string, LocalizedString>;
  /** What is still to come to the row's store of its item; null where the page does not say. */
  onOrder: (row: StockBalanceRow) => number | null;
}

/** What a page of movements is shown with. */
export interface StockMovementLabels {
  stores: ReadonlyMap<string, { snap: AdministrationWarehouseSnap }>;
  items: ReadonlyMap<string, { snap: AdministrationItemSnap }>;
  opens: (row: Pick<AdministrationStockMovementDoc, 'source' | 'branchId'>) => boolean;
  showsCosts: boolean;
}

/** An item's card, its figures the whole range's and its rows those of the page. */
export interface StockItemCard extends Pick<StockMovementLabels, 'stores' | 'opens'> {
  item: { id: string; snap: AdministrationItemSnap };
  /** Null on the card of every store within reach. */
  warehouse: NamedWarehouse | null;
  openingQty: number;
  closingQty: number;
  rows: readonly ItemCardRow[];
  /** How many movements the range has. */
  totalItems: number;
}

/** A store's card, a row an item, and what its rows are named with. */
export interface StockWarehouseCard {
  warehouse: NamedWarehouse;
  rows: readonly WarehouseCardRow[];
  totalItems: number;
  categories: ReadonlyMap<string, Pick<ItemCategoryLabel, 'name'>>;
  units: ReadonlyMap<string, LocalizedString>;
}

class AdministrationStockService {
  /** What each store within the reader's `.view` holds of each item, by the item's code. */
  async balances(
    { page, pageSize, ...filters }: ListAdministrationStockBalancesQuery,
    ctx: AuthContext,
  ): Promise<{ page: Paginated<StockBalanceRow>; labels: StockBalanceLabels }> {
    const found = await listStockBalances(
      await this.withSubcategories(filters),
      { page, pageSize },
      scopeSelector(ctx, VIEW),
    );
    const [units, onOrder] = await Promise.all([
      administrationCatalogItemService.unitNames([
        ...new Set(found.items.map(({ item }) => String(item.unitId))),
      ]),
      // Read where somebody is asking what to buy, so with a level alone.
      filters.level === undefined
        ? null
        : this.onOrder(
            {
              // Of a page, a store or an item repeats on many rows: each is asked of once.
              warehouses: [
                ...new Map(
                  found.items.map(({ warehouseId, branchId }) => [
                    String(warehouseId),
                    { id: warehouseId, branchId },
                  ]),
                ).values(),
              ],
              itemIds: [
                ...new Map(found.items.map(({ itemId }) => [String(itemId), itemId])).values(),
              ],
            },
            ctx,
          ),
    ]);
    return { page: found, labels: { units, onOrder: onOrder ?? (() => null) } };
  }

  /**
   * What the balances' file holds (P5 plan §8.3): every row the list's filters find within `.export`'s own
   * reach. Its names, and with a level what is on order, are read once for all of them.
   */
  async balancesToExport(
    query: ExportAdministrationStockBalancesQuery,
    ctx: AuthContext,
  ): Promise<StockBalancesFound> {
    const { cursor, refs } = stockBalancesToExport(
      await this.withSubcategories(query),
      scopeSelector(ctx, EXPORT),
    );
    return {
      cursor,
      labels: async () => {
        const named = await refs();
        const [stores, categories, units, onOrder] = await Promise.all([
          warehouseSnapsOf(named.warehouses.map(({ id }) => String(id))),
          administrationItemCategoryService.labels(named.categoryIds.map(String)),
          administrationCatalogItemService.unitNames(named.unitIds.map(String)),
          query.level === undefined ? null : this.onOrder(named, ctx),
        ]);
        return { stores, categories, units, onOrder };
      },
    };
  }

  /** Filters as they are read: a category with its subcategories. */
  private async withSubcategories<Filters extends { categoryId?: string | undefined }>({
    categoryId,
    ...filters
  }: Filters): Promise<Omit<Filters, 'categoryId'> & { categoryIds?: readonly string[] }> {
    if (categoryId === undefined) return filters;
    return {
      ...filters,
      categoryIds: await administrationItemCategoryService.idsWithSubcategories(categoryId),
    };
  }

  /** The movements within the reader's `.view`, newest first; of one item, their totals too. */
  async movements(
    { page, pageSize, ...filters }: ListAdministrationStockMovementsQuery,
    ctx: AuthContext,
  ): Promise<{
    rows: AdministrationStockMovementDoc[];
    meta: AdministrationStockMovementsMeta;
    labels: StockMovementLabels;
  }> {
    const scope = scopeSelector(ctx, VIEW);
    const [found, totals] = await Promise.all([
      listStockMovements(filters, { page, pageSize }, scope),
      // The quantities of two units do not add up, so the totals are one item's.
      filters.itemId === undefined ? null : stockMovementTotals(filters, scope),
    ]);
    const [stores, items] = await Promise.all([
      warehouseSnapsOf([...new Set(found.items.map((row) => String(row.warehouseId)))]),
      itemSnapsOf([...new Set(found.items.map((row) => String(row.itemId)))]),
    ]);
    return {
      rows: found.items,
      meta: { ...found.meta, totals },
      labels: {
        stores,
        items,
        opens: this.opens(ctx),
        showsCosts: this.showsCosts(ctx),
      },
    };
  }

  /** What the movements' file holds, as the balances' does: within `.export`, its names read once. */
  movementsToExport(
    filters: ExportAdministrationStockMovementsQuery,
    ctx: AuthContext,
  ): StockMovementsFound {
    const { cursor, refs, documents } = stockMovementsToExport(filters, scopeSelector(ctx, EXPORT));
    return {
      cursor,
      labels: async () => {
        const [{ warehouseIds, itemIds, userIds }, stockIssue, stockReturn] = await Promise.all([
          refs(),
          documents('stockIssue'),
          documents('stockReturn'),
        ]);
        const [stores, items, people, departments] = await Promise.all([
          warehouseSnapsOf(warehouseIds),
          itemSnapsOf(itemIds),
          directoryProfileService.resolve(userIds),
          departmentsOfMovements({ stockIssue, stockReturn }),
        ]);
        return { stores, items, people, departments, showsCosts: this.showsCosts(ctx) };
      },
    };
  }

  /**
   * «كارت صنف» (P5 plan §7.13): an item's movements over a range, in the store asked for or in all those
   * that `key` reaches. The balance is carried over the whole range before a page is cut out of it.
   */
  async itemCard(
    filters: ExportAdministrationItemCardQuery,
    page: StockCardPage,
    ctx: AuthContext,
    key: typeof VIEW | typeof EXPORT,
  ): Promise<StockItemCard> {
    const warehouse =
      filters.warehouseId === undefined
        ? null
        : await this.storeWithin(filters.warehouseId, ctx, key);
    const [item] = await itemSnapsOf([filters.itemId]);
    if (item === undefined) throw new NotFoundError('item not found');
    const [id, { snap }] = item;

    const scope = scopeSelector(ctx, key);
    // `at` parts the two, so a movement posted meanwhile is in one of them at the most.
    const [openingQty, moved] = await Promise.all([
      itemCardOpening(filters, scope),
      itemCardRows(filters, scope),
    ]);
    const card = foldItemCard(openingQty, moved);
    const rows = cardRowsOn(card.rows, page);
    return {
      item: { id, snap },
      warehouse,
      openingQty,
      closingQty: card.closingQty,
      rows,
      totalItems: card.rows.length,
      stores: await warehouseSnapsOf([
        ...new Set(rows.map(({ warehouseId }) => String(warehouseId))),
      ]),
      opens: this.opens(ctx),
    };
  }

  /** «كارت مخزن» (P5 plan §7.13): what each item of a store that `key` reaches did over a range. */
  async warehouseCard(
    filters: ExportAdministrationWarehouseCardQuery,
    page: StockCardPage,
    ctx: AuthContext,
    key: typeof VIEW | typeof EXPORT,
  ): Promise<StockWarehouseCard> {
    const warehouse = await this.storeWithin(filters.warehouseId, ctx, key);
    const { rows, totalItems } = await listWarehouseCard(
      await this.withSubcategories(filters),
      page,
      scopeSelector(ctx, key),
    );
    const named = (field: 'categoryId' | 'unitId'): string[] => [
      ...new Set(rows.map(({ item }) => String(item[field]))),
    ];
    const [categories, units] = await Promise.all([
      administrationItemCategoryService.labels(named('categoryId')),
      administrationCatalogItemService.unitNames(named('unitId')),
    ]);
    return { warehouse, rows, totalItems, categories, units };
  }

  /**
   * The store that a card is asked of, as `key` finds it, or a 404: a card of nothing would read as a store
   * where nothing ever moved. One out of reach is answered as one that is not there.
   */
  private async storeWithin(
    warehouseId: string,
    ctx: AuthContext,
    key: typeof VIEW | typeof EXPORT,
  ): Promise<NamedWarehouse> {
    const [store] = (await warehouseSnapsOf([warehouseId])).values();
    if (store === undefined || !findsBranchOf(ctx, key)(store.branchId)) {
      throw new NotFoundError('warehouse not found');
    }
    return store;
  }

  /** Whether a movement's cost is shown: to whoever sees the whole company's orders. */
  private showsCosts(ctx: AuthContext): boolean {
    return scopeOf(ctx, SEES_COSTS) === 'organization';
  }

  /**
   * What is on its way of `itemIds` to `warehouses`, or null for a reader who sees no order. Of a row that
   * nobody asked about it says null too: a 0 would say that nothing is coming.
   */
  private async onOrder(
    { warehouses, itemIds }: Pick<StockBalanceRefs, 'warehouses' | 'itemIds'>,
    ctx: AuthContext,
  ): Promise<StockBalanceLabels['onOrder'] | null> {
    const toCome = await purchaseOrdersToCome({ warehouses, itemIds }, ctx);
    if (toCome === null) return null;
    const qty = new Map(toCome.map((one) => [pairKey(one.warehouseId, one.itemId), one.qty]));
    const stores = new Set(warehouses.map(({ id }) => String(id)));
    const items = new Set(itemIds.map(String));
    return ({ warehouseId, itemId }) =>
      stores.has(String(warehouseId)) && items.has(String(itemId))
        ? (qty.get(pairKey(warehouseId, itemId)) ?? 0)
        : null;
  }

  /** Whether the reader may open the document a movement came from. */
  private opens(ctx: AuthContext): StockMovementLabels['opens'] {
    const finds = Object.fromEntries(
      Object.entries(STOCK_DOCUMENT_READ_KEYS).map(([kind, keys]) => [
        kind,
        keys.map((key) => findsBranchOf(ctx, key)),
      ]),
    );
    return ({ source, branchId }) =>
      (finds[source.docType] ?? []).some((finding) => finding(branchId));
  }
}

export const administrationStockService = new AdministrationStockService();
