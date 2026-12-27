// What the stock's two lists and their files say and hold back (P5 plan §4.1, §6.12, §7.14, §8.3; OD-73 A),
// over mocked reads: whose scope each read is handed, when what is on order is asked for and what a reader
// who sees no order is told instead of nothing, which documents a movement opens, who sees what it cost, and
// that a file's names are asked of the whole of it, once, and not before they are wanted. The reads
// themselves are `stock-reads.spec.ts`'s, and run on a real database in `administration-stock.spec.ts`.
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
  stockBalancesToExport: vi.fn(),
  stockMovementsToExport: vi.fn(),
  balanceRefs: vi.fn(),
  movementRefs: vi.fn(),
  labels: vi.fn(),
  people: vi.fn(),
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
  stockBalancesToExport: mocks.stockBalancesToExport,
  stockMovementsToExport: mocks.stockMovementsToExport,
}));
vi.mock('../../../../platform/directory', () => ({
  directoryProfileService: { resolve: mocks.people },
}));
vi.mock('../../catalog/catalog-items/index', () => ({
  administrationCatalogItemService: { unitNames: mocks.unitNames },
}));
vi.mock('../../catalog/item-categories/index', () => ({
  administrationItemCategoryService: {
    idsWithSubcategories: mocks.idsWithSubcategories,
    labels: mocks.labels,
  },
}));
vi.mock('../../catalog/items/index', () => ({ itemSnapsOf: mocks.itemSnapsOf }));
vi.mock('../warehouses/index', () => ({ warehouseSnapsOf: mocks.warehouseSnapsOf }));
vi.mock('../../procurement/purchase-orders/index', () => ({ purchaseOrdersToCome: mocks.toCome }));

const { administrationStockService: service, STOCK_DOCUMENT_READ_KEYS } =
  await import('./stock.service');

const A = '64a0000000000000000000a1';
const B = '64a0000000000000000000b1';
const oid = (): Types.ObjectId => new Types.ObjectId();
const [cairo, giza, pen, paper, piece, office] = [oid(), oid(), oid(), oid(), oid(), oid()];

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
const EXPORT = 'administrationStock.export';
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

  it('asks the orders of each store and each item of its page once, however many rows name it', async () => {
    mocks.listStockBalances.mockResolvedValue({
      items: [held(cairo, pen), held(giza, pen, B), held(cairo, paper), held(giza, paper, B)],
      meta,
    });
    await service.balances(
      { ...page, level: 'low' },
      reader({ [VIEW]: 'organization', [ORDERS]: 'organization' }),
    );
    expect(mocks.toCome.mock.calls.map(([of]) => of as unknown)).toEqual([
      {
        warehouses: [
          { id: cairo, branchId: new Types.ObjectId(A) },
          { id: giza, branchId: new Types.ObjectId(B) },
        ],
        itemIds: [pen, paper],
      },
    ]);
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

describe('what the stores hold, as a file (P5 plan §8.3)', () => {
  const cursor = vi.fn();
  /** Two stores, a pen and paper: four pairs, whichever of them the file finds. */
  const refs = {
    warehouses: [
      { id: cairo, branchId: new Types.ObjectId(A) },
      { id: giza, branchId: new Types.ObjectId(B) },
    ],
    itemIds: [pen, paper],
    unitIds: [piece],
    categoryIds: [office],
  };
  const named = {
    stores: new Map([['s', 's']]),
    categories: new Map([['c', 'c']]),
    units: new Map([['u', 'u']]),
  };

  beforeEach(() => {
    mocks.balanceRefs.mockResolvedValue(refs);
    mocks.stockBalancesToExport.mockReturnValue({ cursor, refs: mocks.balanceRefs });
    mocks.warehouseSnapsOf.mockResolvedValue(named.stores);
    mocks.labels.mockResolvedValue(named.categories);
    mocks.unitNames.mockResolvedValue(named.units);
  });

  it('is read in the scope of `.export`, whatever `.view` reaches, by the list’s own filters', async () => {
    const both = reader({ [VIEW]: 'organization', [EXPORT]: 'branch' });
    await service.balancesToExport(
      { categoryId: 'cat', search: 'x', level: 'low', warehouseId: ['w'], itemId: 'i' },
      both,
    );
    const [filters, scope] = mocks.stockBalancesToExport.mock.calls[0] as unknown[];
    expect(filters).toEqual({
      categoryIds: ['cat', 'child'],
      search: 'x',
      level: 'low',
      warehouseId: ['w'],
      itemId: 'i',
    });
    expect(scope).toMatchObject({ scope: 'branch', branchId: A });
    // The top bar narrows a file as it does a list.
    await service.balancesToExport(
      {},
      { ...reader({ [EXPORT]: 'organization' }), activeBranchId: B },
    );
    expect(mocks.stockBalancesToExport.mock.calls[1]).toEqual([
      {},
      expect.objectContaining({ scope: 'branch', branchId: B }),
    ]);
    // The other key opens no file, though the route let its holder by.
    await service.balancesToExport({}, reader({ [VIEW]: 'organization' }));
    expect(mocks.stockBalancesToExport.mock.calls[2]?.[1]).toMatchObject({ scope: 'own' });
  });

  it('asks nothing of what it names until it is asked, and then of all of it, each once', async () => {
    const file = await service.balancesToExport({}, reader({ [EXPORT]: 'organization' }));
    expect(file.cursor).toBe(cursor);
    const reads = [mocks.warehouseSnapsOf, mocks.labels, mocks.unitNames, mocks.toCome];
    for (const read of [cursor, mocks.balanceRefs, ...reads]) expect(read).not.toHaveBeenCalled();
    expect(await file.labels()).toEqual({ ...named, onOrder: null });
    expect(reads.map((read) => read.mock.calls)).toEqual([
      [[[String(cairo), String(giza)]]],
      [[[String(office)]]],
      [[[String(piece)]]],
      // With no level nobody asks what to buy.
      [],
    ]);
    expect(mocks.balanceRefs).toHaveBeenCalledTimes(1);
  });

  it('with a level, says what is on order for the whole filter: 0 where nothing is coming, and nothing of a pair that was not asked about', async () => {
    const both = reader({ [EXPORT]: 'organization', [ORDERS]: 'branch' });
    const { labels } = await service.balancesToExport({ level: 'low' }, both);
    const { onOrder } = await labels();
    expect(mocks.toCome.mock.calls).toEqual([
      [{ warehouses: refs.warehouses, itemIds: refs.itemIds }, both],
    ]);
    const told = (store: Types.ObjectId, item: Types.ObjectId) =>
      onOrder?.(held(store, item) as never);
    expect([told(cairo, pen), told(giza, paper)]).toEqual([7, 0]);
    // A store or an item that first moved after its names were read: a 0 would say that none is coming.
    expect([told(oid(), pen), told(cairo, oid())]).toEqual([null, null]);
  });

  it('…and holds no such column for whoever sees no order', async () => {
    mocks.toCome.mockResolvedValue(null);
    const { labels } = await service.balancesToExport(
      { level: 'out' },
      reader({ [EXPORT]: 'organization' }),
    );
    expect((await labels()).onOrder).toBeNull();
  });

  it('fails where a name, or what is on order, cannot be read', async () => {
    const { labels } = await service.balancesToExport(
      { level: 'low' },
      reader({ [EXPORT]: 'organization' }),
    );
    for (const read of [mocks.balanceRefs, mocks.labels, mocks.toCome]) {
      read.mockRejectedValueOnce(new Error('no primary'));
      await expect(labels()).rejects.toThrow('no primary');
    }
  });
});

describe('what moved, as a file (P5 plan §8.3)', () => {
  const days = { from: '2026-03-01', to: '2026-03-02' };
  const cursor = vi.fn();
  const refs = { warehouseIds: ['w1', 'w2'], itemIds: ['i1'], userIds: ['u1', 'u2'] };
  const named = {
    stores: new Map([['s', 's']]),
    items: new Map([['i', 'i']]),
    people: new Map([['p', 'p']]),
  };

  beforeEach(() => {
    mocks.movementRefs.mockResolvedValue(refs);
    mocks.stockMovementsToExport.mockReturnValue({ cursor, refs: mocks.movementRefs });
    mocks.warehouseSnapsOf.mockResolvedValue(named.stores);
    mocks.itemSnapsOf.mockResolvedValue(named.items);
    mocks.people.mockResolvedValue(named.people);
  });

  it('is read in the scope of `.export`, whatever `.view` reaches, by the list’s own filters', () => {
    const query = { ...days, itemId: 'i', kinds: ['writeOff' as const] };
    service.movementsToExport(query, reader({ [VIEW]: 'organization', [EXPORT]: 'branch' }));
    service.movementsToExport(days, {
      ...reader({ [EXPORT]: 'organization' }),
      activeBranchId: B,
    });
    expect(mocks.stockMovementsToExport.mock.calls).toEqual([
      [query, expect.objectContaining({ scope: 'branch', branchId: A })],
      [days, expect.objectContaining({ scope: 'branch', branchId: B })],
    ]);
  });

  it('asks nothing of what it names until it is asked, and then of all of it, each once', async () => {
    const file = service.movementsToExport(days, reader({ [EXPORT]: 'organization' }));
    expect(file.cursor).toBe(cursor);
    const reads = [mocks.warehouseSnapsOf, mocks.itemSnapsOf, mocks.people];
    for (const read of [cursor, mocks.movementRefs, ...reads]) expect(read).not.toHaveBeenCalled();
    expect(await file.labels()).toEqual({ ...named, showsCosts: false });
    expect(reads.map((read) => read.mock.calls)).toEqual([
      [[refs.warehouseIds]],
      [[refs.itemIds]],
      [[refs.userIds]],
    ]);
    expect(mocks.movementRefs).toHaveBeenCalledTimes(1);
  });

  it('shows its costs to whoever sees the whole company’s orders, as the list does', async () => {
    const shows = async (permissions: Record<string, DataScope>) =>
      (await service.movementsToExport(days, reader(permissions)).labels()).showsCosts;
    expect(await shows({ [EXPORT]: 'branch', [ORDERS]: 'organization' })).toBe(true);
    expect(await shows({ [EXPORT]: 'organization', [ORDERS]: 'branch' })).toBe(false);
    expect(await shows({ [EXPORT]: 'organization' })).toBe(false);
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
