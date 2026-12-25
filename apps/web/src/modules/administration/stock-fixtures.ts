// The stock the specs read (P5.W1a), as the API answers it: a store, what it holds of an item, and the
// movements that made it so. Imported by specs only. The names and numbers are invented: the repository
// is public.
import {
  type AdministrationStockBalanceDto,
  type AdministrationStockMovementDto,
  type AdministrationStockMovementsMeta,
} from '@ecms/contracts';
import { type StockMovementsPage } from './api/stock-api';
import { type OrderStore } from './lib/purchase-order-form';

const STAMP = '2026-12-18T09:00:00.000Z';

export const STORE: OrderStore = {
  warehouseId: 'w-1',
  code: 'CAI-01',
  name: { ar: 'مخزن القاهرة الرئيسي', en: 'Cairo main store' },
  branchName: { ar: 'القاهرة', en: 'Cairo' },
};

const ITEM = {
  itemId: 'i-1',
  itemCode: 'ITM-00001',
  itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
  unitName: { ar: 'رزمة', en: 'Ream' },
};

/** Above its minimum, and asked with no level, which leaves what is on order unsaid. */
export const balanceRow = (
  over: Partial<AdministrationStockBalanceDto> = {},
): AdministrationStockBalanceDto => ({
  warehouseId: STORE.warehouseId,
  warehouseCode: STORE.code,
  warehouseName: STORE.name,
  ...ITEM,
  onHandQty: 40,
  minQty: 10,
  belowMin: false,
  lastMovementAt: STAMP,
  onOrderQty: null,
  ...over,
});

/** Put in by an adjustment the reader may open, with no cost, as an adjustment carries none. */
export const movementRow = (
  over: Partial<AdministrationStockMovementDto> = {},
): AdministrationStockMovementDto => ({
  id: 'mv-1',
  at: STAMP,
  warehouseId: STORE.warehouseId,
  warehouseCode: STORE.code,
  warehouseName: STORE.name,
  ...ITEM,
  kind: 'adjustmentIn',
  direction: 'in',
  qty: 5,
  document: { kind: 'stockAdjustment', id: 'adj-1', number: 'ADJ-2026-000001', opens: true },
  byUserId: 'u-keeper',
  reasonCode: 'samples',
  reason: null,
  unitCost: null,
  currency: null,
  ...over,
});

/** One page of movements; `totals` only where the filters name one item. */
export const movementsPage = (
  items: AdministrationStockMovementDto[],
  totals: AdministrationStockMovementsMeta['totals'] = null,
  totalItems = items.length,
): StockMovementsPage => ({
  items,
  meta: {
    page: 1,
    pageSize: 25,
    totalItems,
    totalPages: Math.max(1, Math.ceil(totalItems / 25)),
    totals,
  },
});
