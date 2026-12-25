// What the stock's two lists say and hold back (P5 plan §4.1, §6.12, §7.14; OD-73 A), over mocked reads:
// whose scope each read is handed, when what is on order is asked for and what a reader who sees no order
// is told instead of nothing, which documents a movement opens, and who sees what it cost. The reads
// themselves run on a real database in `administration-stock.spec.ts`.
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ADMINISTRATION_STOCK_DOCUMENT_KINDS,
  type AdministrationStockDocumentKind,
  type DataScope,
} from '@ecms/contracts';
import { type AuthContext } from '../../../../shared/types';

const mocks = vi.hoisted(() => ({
  listStockBalances: vi.fn(),
  listStockMovements: vi.fn(),
  stockMovementTotals: vi.fn(),
  toCome: vi.fn(),
  unitNames: vi.fn(),
  idsWithSubcategories: vi.fn(),
  itemSnapsOf: vi.fn(),
  warehouseSnapsOf: vi.fn(),
}));

vi.mock('./stock-reads', () => ({
  listStockBalances: mocks.listStockBalances,
  listStockMovements: mocks.listStockMovements,
  stockMovementTotals: mocks.stockMovementTotals,
}));
vi.mock('../../catalog/catalog-items/index', () => ({
  administrationCatalogItemService: { unitNames: mocks.unitNames },
}));
vi.mock('../../catalog/item-categories/index', () => ({
  administrationItemCategoryService: { idsWithSubcategories: mocks.idsWithSubcategories },
}));
vi.mock('../../catalog/items/index', () => ({ itemSnapsOf: mocks.itemSnapsOf }));
vi.mock('../warehouses/index', () => ({ warehouseSnapsOf: mocks.warehouseSnapsOf }));
vi.mock('../../procurement/purchase-orders/index', () => ({ purchaseOrdersToCome: mocks.toCome }));

const { administrationStockService: service, STOCK_DOCUMENT_READ_KEYS } =
  await import('./stock.service');

const A = '64a0000000000000000000a1';
const B = '64a0000000000000000000b1';
const oid = (): Types.ObjectId => new Types.ObjectId();
const [cairo, giza, pen, paper, piece] = [oid(), oid(), oid(), oid(), oid()];

const reader = (
  permissions: Record<string, DataScope>,
  branchId: string | null = A,
): AuthContext => ({
  userId: String(oid()),
  sessionId: 's',
  branchId,
  departmentId: null,
  sectionId: null,
  locale: 'ar',
  permissions,
  permissionVersion: 1,
  isPrivileged: false,
});
const VIEW = 'administrationStock.view';
const ORDERS = 'administrationPurchaseOrder.view';

const held = (warehouseId: Types.ObjectId, itemId: Types.ObjectId, branchId = A) => ({
  warehouseId,
  itemId,
  branchId: new Types.ObjectId(branchId),
  onHandQty: 2,
  lastMovementAt: new Date(),
  warehouse: { code: 'CAI', name: { ar: 'م', en: 'S' } },
  item: { code: 'ITM', name: { ar: 'ص', en: 'I' }, unitId: piece, minQty: 5 },
});
const meta = { page: 1, pageSize: 20, totalItems: 2, totalPages: 1 };
const page = { page: 1, pageSize: 20 };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.listStockBalances.mockResolvedValue({
    items: [held(cairo, pen), held(giza, paper, B)],
    meta,
  });
  mocks.listStockMovements.mockResolvedValue({ items: [], meta });
  mocks.stockMovementTotals.mockResolvedValue({ goodsReceipt: 4 });
  mocks.unitNames.mockResolvedValue(new Map());
  mocks.idsWithSubcategories.mockImplementation(async (id: string) => [id, 'child']);
  mocks.itemSnapsOf.mockResolvedValue(new Map());
  mocks.warehouseSnapsOf.mockResolvedValue(new Map());
  mocks.toCome.mockResolvedValue([{ warehouseId: cairo, itemId: pen, qty: 7 }]);
});

describe('what the stores hold', () => {
  it('is read in the scope of the reader’s own key, a category with what is under it', async () => {
    await service.balances(
      { ...page, categoryId: 'cat', search: 'x' },
      reader({ [VIEW]: 'branch' }),
    );
    const [filters, asked, scope] = mocks.listStockBalances.mock.calls[0] as unknown[];
    expect(filters).toEqual({ search: 'x', categoryIds: ['cat', 'child'] });
    expect(asked).toEqual(page);
    expect(scope).toMatchObject({ scope: 'branch', branchId: A });
    // One name of a unit, however many rows are counted in it.
    expect(mocks.unitNames).toHaveBeenCalledWith([String(piece)]);
  });

  it('says what is on order with a level alone, as the orders answer this reader', async () => {
    const both = reader({ [VIEW]: 'organization', [ORDERS]: 'branch' });
    const plain = await service.balances(page, both);
    expect(plain.page.items.map(plain.labels.onOrder)).toEqual([null, null]);
    expect(mocks.toCome).not.toHaveBeenCalled();

    const low = await service.balances({ ...page, level: 'low' }, both);
    // A row that no order names is told that nothing is coming.
    expect(low.page.items.map(low.labels.onOrder)).toEqual([7, 0]);
    const [of, asker] = mocks.toCome.mock.calls[0] as [
      { warehouses: { id: Types.ObjectId; branchId: Types.ObjectId }[]; itemIds: Types.ObjectId[] },
      unknown,
    ];
    expect(of.warehouses.map(({ id, branchId }) => [id, String(branchId)])).toEqual([
      [cairo, A],
      [giza, B],
    ]);
    expect(of.itemIds).toEqual([pen, paper]);
    expect(asker).toBe(both);
  });

  it('…and nothing of it to whoever sees no order: not a zero, which would say none is coming', async () => {
    mocks.toCome.mockResolvedValue(null);
    const { page: found, labels } = await service.balances(
      { ...page, level: 'out' },
      reader({ [VIEW]: 'organization' }),
    );
    expect(found.items.map(labels.onOrder)).toEqual([null, null]);
  });
});

describe('what moved', () => {
  const days = { from: '2026-03-01', to: '2026-03-02' };
  const from = (docType: AdministrationStockDocumentKind, branchId = A) =>
    ({ source: { docType }, branchId: new Types.ObjectId(branchId) }) as never;

  it('adds up for one item alone, in the same scope as its page', async () => {
    const ctx = reader({ [VIEW]: 'branch' });
    expect((await service.movements({ ...page, ...days }, ctx)).meta).toEqual({
      ...meta,
      totals: null,
    });
    expect(mocks.stockMovementTotals).not.toHaveBeenCalled();
    const { meta: one } = await service.movements({ ...page, ...days, itemId: 'i' }, ctx);
    expect(one.totals).toEqual({ goodsReceipt: 4 });
    const [filters, scope] = mocks.stockMovementTotals.mock.calls[0] as unknown[];
    expect(filters).toEqual({ ...days, itemId: 'i' });
    expect(scope).toEqual(mocks.listStockMovements.mock.calls[1]?.[2]);
    expect(scope).toMatchObject({ scope: 'branch', branchId: A });
  });

  it('shows a cost to whoever sees the whole company’s orders, and to nobody whose key is a branch’s', async () => {
    const shows = async (permissions: Record<string, DataScope>) =>
      (await service.movements({ ...page, ...days }, reader(permissions))).labels.showsCosts;
    expect(await shows({ [VIEW]: 'branch', [ORDERS]: 'organization' })).toBe(true);
    expect(await shows({ [VIEW]: 'organization', [ORDERS]: 'branch' })).toBe(false);
    expect(await shows({ [VIEW]: 'organization' })).toBe(false);
  });

  it('opens a document to whoever holds a key of that document on the store’s branch', async () => {
    const opens = async (permissions: Record<string, DataScope>) =>
      (await service.movements({ ...page, ...days }, reader(permissions))).labels.opens;
    const keeper = await opens({ [VIEW]: 'branch', 'administrationGoodsReceipt.view': 'branch' });
    expect(keeper(from('goodsReceipt'))).toBe(true);
    expect(keeper(from('goodsReceipt', B))).toBe(false);
    expect(keeper(from('openingBalance'))).toBe(true);
    expect(keeper(from('supplierReturn'))).toBe(false);
    expect(keeper(from('stockAdjustment'))).toBe(false);
    // Whoever only approves an adjustment opens it all the same.
    const approver = await opens({ 'administrationStockAdjustment.approve': 'organization' });
    expect(approver(from('stockAdjustment', B))).toBe(true);
    expect(approver(from('openingBalance'))).toBe(false);
  });

  it('answers for every document that moves stock', () => {
    expect(Object.keys(STOCK_DOCUMENT_READ_KEYS).sort()).toEqual(
      [...ADMINISTRATION_STOCK_DOCUMENT_KINDS].sort(),
    );
    for (const keys of Object.values(STOCK_DOCUMENT_READ_KEYS))
      expect(keys.length).toBeGreaterThan(0);
  });
});
