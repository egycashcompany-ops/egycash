// The balances' two writes (stock-balance.data.ts), at the level that needs no database: a row is made
// before its first use and never by the write that moves it. What the unique index says to two first uses
// at once is `administration-stock.spec.ts`.
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  build: vi.fn(),
  find: vi.fn(),
  create: vi.fn(),
  storeFacts: vi.fn(),
  order: [] as string[],
}));

vi.mock('../warehouses/index', () => ({ warehousePostingFactsOf: mocks.storeFacts }));
vi.mock('./stock-balance.model', () => ({
  AdministrationStockBalanceModel: {
    createIndexes: mocks.build,
    find: mocks.find,
    create: mocks.create,
  },
}));

const STORE = String(new Types.ObjectId());
const OTHER = String(new Types.ObjectId());
const PEN = String(new Types.ObjectId());
const PAPER = String(new Types.ObjectId());
const CAIRO = new Types.ObjectId();
const GIZA = new Types.ObjectId();

/** The rows that stand, as the read answers them. */
let standing: { warehouseId: Types.ObjectId; itemId: Types.ObjectId }[] = [];
const row = (warehouseId: string, itemId: string) => ({
  warehouseId: new Types.ObjectId(warehouseId),
  itemId: new Types.ObjectId(itemId),
});

beforeEach(() => {
  // Each case meets the wait anew: it is once per process.
  vi.resetModules();
  vi.resetAllMocks();
  standing = [];
  mocks.order.length = 0;
  mocks.build.mockImplementation(async () => {
    mocks.order.push('index');
  });
  mocks.find.mockImplementation(() => ({
    select: () => ({
      lean: () => ({
        exec: async () => {
          mocks.order.push('read');
          return standing;
        },
      }),
    }),
  }));
  mocks.create.mockImplementation(async () => {
    mocks.order.push('insert');
  });
  mocks.storeFacts.mockImplementation(
    async () =>
      new Map([
        [STORE, { branchId: CAIRO, isActive: true }],
        [OTHER, { branchId: GIZA, isActive: false }],
      ]),
  );
});

const ensure = async (...pairs: { warehouseId: string; itemId: string }[]): Promise<void> => {
  const { ensureStockRows } = await import('./stock-balance.data');
  await ensureStockRows(pairs);
};
const pair = (warehouseId: string, itemId: string) => ({ warehouseId, itemId });

describe('ensureStockRows', () => {
  it('waits for the index, reads, and inserts what is missing, in its store’s branch', async () => {
    standing = [row(STORE, PEN)];
    await ensure(pair(STORE, PEN), pair(STORE, PAPER), pair(OTHER, PEN));
    expect(mocks.order).toEqual(['index', 'read', 'insert', 'insert']);
    expect(mocks.find).toHaveBeenCalledWith({
      warehouseId: { $in: [STORE, OTHER] },
      itemId: { $in: [PEN, PAPER] },
    });
    expect(mocks.create.mock.calls.map((call) => call[0] as object)).toEqual([
      { warehouseId: STORE, itemId: PAPER, branchId: CAIRO },
      // A retired store's too: the posting refuses it, with its own reason.
      { warehouseId: OTHER, itemId: PEN, branchId: GIZA },
    ]);
  });

  it('writes nothing, and asks no store, when every row stands', async () => {
    standing = [row(STORE, PEN), row(STORE, PAPER)];
    await ensure(pair(STORE, PEN), pair(STORE, PAPER));
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.storeFacts).not.toHaveBeenCalled();
  });

  it('makes a pair named twice once, whatever the case of its ids', async () => {
    await ensure(pair(STORE, PEN), pair(STORE.toUpperCase(), PEN));
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it('reads nothing for no pair, and still waits: the posting after it writes', async () => {
    await ensure();
    expect(mocks.order).toEqual(['index']);
  });

  it('takes a twin’s row for its own, and swallows no other error', async () => {
    mocks.create.mockRejectedValueOnce(Object.assign(new Error('E11000'), { code: 11000 }));
    await expect(ensure(pair(STORE, PEN), pair(STORE, PAPER))).resolves.toBeUndefined();
    expect(mocks.create).toHaveBeenCalledTimes(2);
    const down = new Error('the database is down');
    mocks.create.mockRejectedValueOnce(down);
    await expect(ensure(pair(STORE, PEN))).rejects.toBe(down);
  });

  it('answers 404 for a store that is not there, and a failed index stops it before it reads', async () => {
    mocks.storeFacts.mockResolvedValue(new Map());
    await expect(ensure(pair(STORE, PEN))).rejects.toMatchObject({ httpStatus: 404 });
    vi.resetModules();
    mocks.order.length = 0;
    mocks.build.mockRejectedValue(new Error('index build failed'));
    await expect(ensure(pair(STORE, PEN))).rejects.toThrow('index build failed');
    expect(mocks.order).toEqual([]);
  });
});
