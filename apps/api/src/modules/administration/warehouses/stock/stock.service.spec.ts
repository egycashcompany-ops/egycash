// What the stock's two lists, its two cards and their files say and hold back (P5 plan §4.1, §6.12, §7.13,
// §7.14, §8.3; OD-73 A), over mocked reads: whose scope each read is handed, when what is on order is asked
// for and what a reader who sees no order is told instead of nothing, which documents a movement opens, who
// sees what it cost, that a file's names are asked of the whole of it, once, and not before they are wanted;
// and that a card is asked by the key of its route, refuses a store out of its reach, and is folded whole
// before a page is cut. The reads themselves are `stock-reads.spec.ts`'s and `stock-cards.spec.ts`'s, and run
// on a real database in `administration-stock.spec.ts`.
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
  movementDocuments: vi.fn(),
  departments: vi.fn(),
  itemCardOpening: vi.fn(),
  itemCardRows: vi.fn(),
  listWarehouseCard: vi.fn(),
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
vi.mock('./movement-departments', () => ({ departmentsOfMovements: mocks.departments }));
// Its reads alone: the fold and the page are the real ones.
vi.mock('./stock-cards', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  itemCardOpening: mocks.itemCardOpening,
  itemCardRows: mocks.itemCardRows,
  listWarehouseCard: mocks.listWarehouseCard,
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
    departments: new Map([['d', 'd']]),
  };

  beforeEach(() => {
    mocks.movementRefs.mockResolvedValue(refs);
    mocks.movementDocuments.mockImplementation(async (kind: string) => [`a ${kind}`]);
    mocks.stockMovementsToExport.mockReturnValue({
      ...{ cursor, refs: mocks.movementRefs, documents: mocks.movementDocuments },
    });
    mocks.warehouseSnapsOf.mockResolvedValue(named.stores);
    mocks.itemSnapsOf.mockResolvedValue(named.items);
    mocks.people.mockResolvedValue(named.people);
    mocks.departments.mockResolvedValue(named.departments);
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
    const reads = [mocks.warehouseSnapsOf, mocks.itemSnapsOf, mocks.people, mocks.departments];
    for (const read of [cursor, mocks.movementRefs, mocks.movementDocuments, ...reads]) {
      expect(read).not.toHaveBeenCalled();
    }
    expect(await file.labels()).toEqual({ ...named, showsCosts: false });
    expect(reads.map((read) => read.mock.calls)).toEqual([
      [[refs.warehouseIds]],
      [[refs.itemIds]],
      [[refs.userIds]],
      [[{ stockIssue: ['a stockIssue'], stockReturn: ['a stockReturn'] }]],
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
    expect(keeper(from('stockReturn'))).toBe(false);
    // Whoever only approves an adjustment opens it all the same.
    const approver = await opens({ 'administrationStockAdjustment.approve': 'organization' });
    expect(approver(from('stockAdjustment', B))).toBe(true);
    expect(approver(from('openingBalance'))).toBe(false);
    const receiver = await opens({ 'administrationStockReturn.view': 'branch' });
    expect(receiver(from('stockReturn'))).toBe(true);
    expect(receiver(from('stockReturn', B))).toBe(false);
  });

  it('answers for every document that moves stock', () => {
    expect(Object.keys(STOCK_DOCUMENT_READ_KEYS).sort()).toEqual(
      [...ADMINISTRATION_STOCK_DOCUMENT_KINDS].sort(),
    );
    for (const keys of Object.values(STOCK_DOCUMENT_READ_KEYS))
      expect(keys.length).toBeGreaterThan(0);
  });
});

describe('the two cards (P5 plan §7.13)', () => {
  const days = { from: '2026-12-01', to: '2026-12-31' };
  const itemId = String(pen);
  const [ofA, ofB] = [String(cairo), String(giza)];
  const store = (warehouseId: Types.ObjectId, branchId: string) => ({
    ...{ warehouseId, branchId: new Types.ObjectId(branchId), isActive: true },
    snap: { code: 'S', name: { ar: 'م', en: 'S' }, branchName: null },
  });
  /** The two stores on file; no other id names one. */
  const onFile = new Map([
    [ofA, store(cairo, A)],
    [ofB, store(giza, B)],
  ]);
  const snap = { itemCode: 'ITM-1', itemName: { ar: 'قلم', en: 'Pen' }, unitName: null };
  /** Five movements of the pen, in both stores: the third leaves nothing. */
  const moved = (
    [
      [cairo, A, 'in', 10],
      [giza, B, 'out', 6],
      [cairo, A, 'out', 8],
      [cairo, A, 'in', 3],
      [cairo, A, 'out', 1],
    ] as const
  ).map(([warehouseId, branchId, direction, qty]) => ({
    ...{ warehouseId, branchId: new Types.ObjectId(branchId), direction, qty },
    source: { docType: 'goodsReceipt' },
  }));
  const kept = (n: number, categoryId: Types.ObjectId, unitId: Types.ObjectId) => ({
    ...{ itemId: oid(), openingQty: n, inQty: 0, outQty: 0, byKind: {}, closingQty: n },
    item: { code: `ITM-${String(n)}`, name: { ar: 'ص', en: 'I' }, unitId, categoryId },
  });

  beforeEach(() => {
    mocks.warehouseSnapsOf.mockImplementation(
      async (ids: string[]) =>
        new Map([...onFile].filter(([warehouseId]) => ids.includes(warehouseId))),
    );
    mocks.itemSnapsOf.mockImplementation(
      async (ids: string[]) =>
        new Map(ids.filter((one) => one === itemId).map((one) => [one, { snap }])),
    );
    mocks.itemCardOpening.mockResolvedValue(4);
    mocks.itemCardRows.mockResolvedValue(moved);
    mocks.listWarehouseCard.mockResolvedValue({
      rows: [kept(1, office, piece), kept(2, office, piece), kept(3, pen, paper)],
      totalItems: 7,
    });
    mocks.labels.mockResolvedValue(new Map([['c', 'c']]));
    mocks.unitNames.mockResolvedValue(new Map([['u', 'u']]));
  });
  const LEDGER = [mocks.itemCardOpening, mocks.itemCardRows, mocks.listWarehouseCard];

  /** Each card of the store it is asked of, by `key`. */
  const CARDS = [
    [
      'an item’s',
      (warehouseId: string, ctx: AuthContext, key: typeof VIEW | typeof EXPORT) =>
        service.itemCard({ itemId, warehouseId, ...days }, page, ctx, key),
    ],
    [
      'a store’s',
      (warehouseId: string, ctx: AuthContext, key: typeof VIEW | typeof EXPORT) =>
        service.warehouseCard({ warehouseId, ...days }, page, ctx, key),
    ],
  ] as const;

  describe.each(CARDS)('%s card', (_, cardOf) => {
    const notFound = { httpStatus: 404, code: 'NOT_FOUND', message: 'warehouse not found' };

    it('of a store that is not there, or that its key does not find, is one 404, and nothing is read', async () => {
      const refused: [string, AuthContext, typeof VIEW | typeof EXPORT][] = [
        [String(oid()), reader({ [VIEW]: 'organization' }), VIEW],
        [ofB, reader({ [VIEW]: 'branch' }), VIEW],
        // Whoever chose a branch in the top bar works in it, though the key is the whole company's.
        [ofA, { ...reader({ [VIEW]: 'organization' }), activeBranchId: B }, VIEW],
        // The other key finds it, and it is not the one that is asked.
        [ofB, reader({ [VIEW]: 'organization', [EXPORT]: 'branch' }), EXPORT],
        [ofB, reader({ [VIEW]: 'branch', [EXPORT]: 'organization' }), VIEW],
        [ofA, reader({ [VIEW]: 'own' }), VIEW],
        [ofA, reader({ [VIEW]: 'organization' }), EXPORT],
      ];
      for (const [at, [warehouseId, ctx, key]] of refused.entries()) {
        await expect(cardOf(warehouseId, ctx, key), String(at)).rejects.toMatchObject(notFound);
      }
      for (const read of [...LEDGER, mocks.itemSnapsOf]) expect(read).not.toHaveBeenCalled();
    });

    it('is of the store as it is called now, in the scope of the key it is asked by', async () => {
      const wide = reader({ [VIEW]: 'organization', [EXPORT]: 'branch' });
      for (const [key, scope] of [
        [VIEW, { scope: 'organization' }],
        [EXPORT, { scope: 'branch', branchId: A }],
      ] as const) {
        vi.clearAllMocks();
        expect((await cardOf(ofA, wide, key)).warehouse).toBe(onFile.get(ofA));
        const scopes = LEDGER.flatMap((read) => read.mock.calls.map((call) => call.at(-1)));
        expect(scopes.length).toBeGreaterThan(0);
        for (const one of scopes) expect(one, key).toMatchObject(scope);
      }
    });
  });

  it('an item that is not there is a 404 too, and nothing of the ledger is read', async () => {
    const card = service.itemCard(
      { itemId: String(oid()), warehouseId: ofA },
      page,
      reader({ [VIEW]: 'organization' }),
      VIEW,
    );
    await expect(card).rejects.toMatchObject({ httpStatus: 404, message: 'item not found' });
    for (const read of LEDGER) expect(read).not.toHaveBeenCalled();
  });

  it('an item’s card of every store asks for none, and is of those its key reaches', async () => {
    const card = await service.itemCard(
      { itemId, ...days },
      null,
      reader({ [VIEW]: 'branch' }),
      VIEW,
    );
    expect(card.warehouse).toBeNull();
    expect(mocks.itemCardOpening.mock.calls).toEqual([
      [{ itemId, ...days }, expect.objectContaining({ scope: 'branch', branchId: A })],
    ]);
    expect(mocks.itemCardRows.mock.calls).toEqual(mocks.itemCardOpening.mock.calls);
    // A branch chosen in the top bar narrows it as it does a list.
    const chosen = { ...reader({ [VIEW]: 'organization' }), activeBranchId: B };
    await service.itemCard({ itemId, ...days }, null, chosen, VIEW);
    for (const read of [mocks.itemCardOpening, mocks.itemCardRows]) {
      expect(read.mock.lastCall?.[1]).toMatchObject({ scope: 'branch', branchId: B });
    }
  });

  it('its balance is carried over the whole range, whichever page of it is asked for', async () => {
    const wide = reader({ [VIEW]: 'organization' });
    const cardAt = (at: number) =>
      service.itemCard({ itemId, ...days }, { page: at, pageSize: 2 }, wide, VIEW);
    const after = (card: { rows: readonly { after: number }[] }) =>
      card.rows.map((row) => row.after);
    expect(after(await service.itemCard({ itemId, ...days }, null, wide, VIEW))).toEqual([
      ...[14, 8, 0, 3, 2],
    ]);
    const pages = [await cardAt(1), await cardAt(2), await cardAt(3), await cardAt(4)];
    expect(pages.map(after)).toEqual([[14, 8], [0, 3], [2], []]);
    // The same two figures on each, one past the last among them.
    for (const { openingQty, closingQty, totalItems, item } of pages) {
      expect([openingQty, closingQty, totalItems]).toEqual([4, 2, 5]);
      expect(item).toEqual({ id: itemId, snap });
    }
  });

  it('names the stores of the rows it shows, each once, and opens a document as the list does', async () => {
    const ctx = reader({ [VIEW]: 'organization', 'administrationGoodsReceipt.view': 'branch' });
    const shown = await service.itemCard({ itemId, ...days }, { page: 2, pageSize: 2 }, ctx, VIEW);
    expect(mocks.warehouseSnapsOf.mock.calls).toEqual([[[ofA]]]);
    expect([...shown.stores.keys()]).toEqual([ofA]);
    expect(moved.map((row) => shown.opens(row as never))).toEqual([true, false, true, true, true]);
    mocks.warehouseSnapsOf.mockClear();
    await service.itemCard({ itemId, ...days }, null, ctx, VIEW);
    expect(mocks.warehouseSnapsOf.mock.calls).toEqual([[[ofA, ofB]]]);
  });

  it('a store’s card is of a category with what is under it, a page or whole, each name asked once', async () => {
    const wide = reader({ [VIEW]: 'organization' });
    const card = await service.warehouseCard(
      { warehouseId: ofA, ...days, categoryId: 'cat' },
      page,
      wide,
      VIEW,
    );
    await service.warehouseCard({ warehouseId: ofA, ...days }, null, wide, VIEW);
    const scope = expect.objectContaining({ scope: 'organization' }) as unknown;
    expect(mocks.listWarehouseCard.mock.calls).toEqual([
      [{ warehouseId: ofA, ...days, categoryIds: ['cat', 'child'] }, page, scope],
      [{ warehouseId: ofA, ...days }, null, scope],
    ]);
    expect(mocks.labels.mock.calls[0]).toEqual([[String(office), String(pen)]]);
    expect(mocks.unitNames.mock.calls[0]).toEqual([[String(piece), String(paper)]]);
    expect([card.rows.length, card.totalItems]).toEqual([3, 7]);
    expect([card.categories, card.units]).toEqual([new Map([['c', 'c']]), new Map([['u', 'u']])]);
  });
});
