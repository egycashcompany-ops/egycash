// What the ledger answers the features that cannot ask it (design §3.6; P5 plan §7.5, §7.6): a warehouse
// that retires, and an item whose unit or kind an edit changes. Each registers one checker as its file
// loads, and is asked here through what it registered; that a refusal comes of it holds in
// `administration-stock.spec.ts`.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  exists: vi.fn(),
  namesItem: vi.fn(),
  holds: [] as [string, (id: string) => Promise<boolean>][],
  locks: [] as ((id: string) => Promise<string | null>)[],
}));

vi.mock('./stock-balance.model', () => ({
  AdministrationStockBalanceModel: { exists: mocks.exists },
}));
vi.mock('./stock-movement.repository', () => ({
  administrationStockMovementRepository: { namesItem: mocks.namesItem },
}));
vi.mock('../warehouses/index', () => ({
  registerWarehouseHoldChecker: (...one: (typeof mocks.holds)[number]) => mocks.holds.push(one),
}));
vi.mock('../../catalog/items/index', () => ({
  registerItemReferenceChecker: (one: (typeof mocks.locks)[number]) => mocks.locks.push(one),
}));

await import('./stock-holds');
await import('./stock-item-lock');

const STORE = '64a0000000000000000000e1';
const ITEM = '64a0000000000000000000c1';

beforeEach(() => {
  mocks.exists.mockReset().mockReturnValue({ exec: async () => null });
  mocks.namesItem.mockReset().mockResolvedValue(false);
});

describe('what the ledger holds', () => {
  it('a store with more than none of anything, by the word that keeps it from retiring', async () => {
    expect(mocks.holds.map(([word]) => word)).toEqual(['holdsStock']);
    const holds = mocks.holds[0]?.[1];
    expect(await holds?.(STORE)).toBe(false);
    mocks.exists.mockReturnValue({ exec: async () => ({ _id: 'row' }) });
    expect(await holds?.(STORE)).toBe(true);
    const [filter] = mocks.exists.mock.lastCall as [Record<string, unknown>];
    expect(String(filter.warehouseId)).toBe(STORE);
    expect(filter.onHandQty).toEqual({ $gt: 0 });
  });

  it('an item that ever moved, in any store, whatever is left of it', async () => {
    expect(mocks.locks).toHaveLength(1);
    expect(await mocks.locks[0]?.(ITEM)).toBeNull();
    mocks.namesItem.mockResolvedValue(true);
    expect(await mocks.locks[0]?.(ITEM)).toBe('stockMovement');
    expect(mocks.namesItem).toHaveBeenLastCalledWith(ITEM);
  });
});
