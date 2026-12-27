// The stock as its lists and their files show it (P5 plan §4.1, §6.12, §7.14, §8.3; OD-73 A). It reads, and
// writes nothing: what a store holds changes only as a document is posted (`stock-posting.ts`). So there is
// no act here, and two keys over the store's branch: `administrationStock.view` for the lists, and
// `administrationStock.export` for a file, whatever the first of them reaches.
//
// WHAT A ROW DOES NOT SAY is said by not saying it. A cost reaches only whoever sees the whole company's
// orders: judged by the store's branch, a movement would show a price that the order itself hides from
// the same reader (§9.3). What is on order is counted over the orders the reader may see.
import {
  type AdministrationStockDocumentKind,
  type AdministrationStockMovementsMeta,
  type ExportAdministrationStockBalancesQuery,
  type ExportAdministrationStockMovementsQuery,
  type ListAdministrationStockBalancesQuery,
  type ListAdministrationStockMovementsQuery,
  type LocalizedString,
  type Paginated,
} from '@ecms/contracts';
import { directoryProfileService } from '../../../../platform/directory';
import { scopeOf, scopeSelector, type AuthContext } from '../../../../shared/types';
import { administrationCatalogItemService } from '../../catalog/catalog-items/index';
import { administrationItemCategoryService } from '../../catalog/item-categories/index';
import { itemSnapsOf, type AdministrationItemSnap } from '../../catalog/items/index';
import { purchaseOrdersToCome } from '../../procurement/purchase-orders/index';
import { findsBranchOf } from '../../shared/branch-scope';
import { warehouseSnapsOf, type AdministrationWarehouseSnap } from '../warehouses/index';
import { pairKey } from './stock-balance.data';
import { type StockBalancesFound, type StockMovementsFound } from './stock-export';
import { type AdministrationStockMovementDoc } from './stock-movement.model';
import {
  listStockBalances,
  listStockMovements,
  stockBalancesToExport,
  stockMovementsToExport,
  stockMovementTotals,
  type StockBalanceFilters,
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
  opens: (row: AdministrationStockMovementDoc) => boolean;
  showsCosts: boolean;
}

class AdministrationStockService {
  /** What each store within the reader's `.view` holds of each item, by the item's code. */
  async balances(
    { page, pageSize, ...filters }: ListAdministrationStockBalancesQuery,
    ctx: AuthContext,
  ): Promise<{ page: Paginated<StockBalanceRow>; labels: StockBalanceLabels }> {
    const found = await listStockBalances(
      await this.balanceFilters(filters),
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
      await this.balanceFilters(query),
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

  /** The balances' filters as they are read: a category with its subcategories. */
  private async balanceFilters({
    categoryId,
    ...filters
  }: ExportAdministrationStockBalancesQuery): Promise<StockBalanceFilters> {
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
    const { cursor, refs } = stockMovementsToExport(filters, scopeSelector(ctx, EXPORT));
    return {
      cursor,
      labels: async () => {
        const { warehouseIds, itemIds, userIds } = await refs();
        const [stores, items, people] = await Promise.all([
          warehouseSnapsOf(warehouseIds),
          itemSnapsOf(itemIds),
          directoryProfileService.resolve(userIds),
        ]);
        return { stores, items, people, showsCosts: this.showsCosts(ctx) };
      },
    };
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
