// The stock as its lists show it (P5 plan §4.1, §6.12, §7.14; OD-73 A). It reads, and writes nothing:
// what a store holds changes only as a document is posted (`stock-posting.ts`). So there is no act here,
// and one key, `administrationStock.view`, over the store's branch.
//
// WHAT A ROW DOES NOT SAY is said by not saying it. A cost reaches only whoever sees the whole company's
// orders: judged by the store's branch, a movement would show a price that the order itself hides from
// the same reader (§9.3). What is on order is counted over the orders the reader may see.
import {
  type AdministrationStockDocumentKind,
  type AdministrationStockMovementsMeta,
  type ListAdministrationStockBalancesQuery,
  type ListAdministrationStockMovementsQuery,
  type LocalizedString,
  type Paginated,
} from '@ecms/contracts';
import { scopeOf, scopeSelector, type AuthContext } from '../../../../shared/types';
import { administrationCatalogItemService } from '../../catalog/catalog-items/index';
import { administrationItemCategoryService } from '../../catalog/item-categories/index';
import { itemSnapsOf, type AdministrationItemSnap } from '../../catalog/items/index';
import { purchaseOrdersToCome } from '../../procurement/purchase-orders/index';
import { findsBranchOf } from '../../shared/branch-scope';
import { warehouseSnapsOf, type AdministrationWarehouseSnap } from '../warehouses/index';
import { pairKey } from './stock-balance.data';
import { type AdministrationStockMovementDoc } from './stock-movement.model';
import {
  listStockBalances,
  listStockMovements,
  stockMovementTotals,
  type StockBalanceRow,
} from './stock-reads';

const VIEW = 'administrationStock.view';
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
    { page, pageSize, categoryId, ...filters }: ListAdministrationStockBalancesQuery,
    ctx: AuthContext,
  ): Promise<{ page: Paginated<StockBalanceRow>; labels: StockBalanceLabels }> {
    const found = await listStockBalances(
      {
        ...filters,
        ...(categoryId === undefined
          ? {}
          : {
              categoryIds: await administrationItemCategoryService.idsWithSubcategories(categoryId),
            }),
      },
      { page, pageSize },
      scopeSelector(ctx, VIEW),
    );
    const [units, onOrder] = await Promise.all([
      administrationCatalogItemService.unitNames([
        ...new Set(found.items.map(({ item }) => String(item.unitId))),
      ]),
      // Read where somebody is asking what to buy, so with a level alone.
      filters.level === undefined ? null : this.onOrder(found.items, ctx),
    ]);
    return { page: found, labels: { units, onOrder: onOrder ?? (() => null) } };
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
        showsCosts: scopeOf(ctx, SEES_COSTS) === 'organization',
      },
    };
  }

  /** What is on its way of the page's items to its stores, or null for a reader who sees no order. */
  private async onOrder(
    rows: readonly StockBalanceRow[],
    ctx: AuthContext,
  ): Promise<StockBalanceLabels['onOrder'] | null> {
    const toCome = await purchaseOrdersToCome(
      {
        warehouses: rows.map(({ warehouseId, branchId }) => ({ id: warehouseId, branchId })),
        itemIds: rows.map(({ itemId }) => itemId),
      },
      ctx,
    );
    if (toCome === null) return null;
    const qty = new Map(toCome.map((one) => [pairKey(one.warehouseId, one.itemId), one.qty]));
    return (row) => qty.get(pairKey(row.warehouseId, row.itemId)) ?? 0;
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
