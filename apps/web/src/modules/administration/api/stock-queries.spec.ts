// How the stock's hooks read (P5 plan §4.1, §9.4): each list asked for as the page hands it, the
// movements with the totals their `meta` carries, and the two searches that name a filter's item and
// store, which find the retired too. Then what an adjustment's editor asks (P5.W1c): what is on hand of
// each item, and the stores its writer may choose. What re-reads each is in `administration-keys.spec.ts`.
// The specs have no DOM, so each hook is called for the options it hands the query, and those are asked
// what they would do, over an api client that is watched.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as clientModule from '../../../shared/lib/api-client';
import { type AdministrationWritableWarehouseDto } from '@ecms/contracts';
import { balanceRow, movementRow, writableStore } from '../stock-fixtures';
import { pageOf } from '../screen-fixtures';
import { get, getPage, getWithMeta } from '../../../shared/lib/api-client';
import {
  itemListKey,
  stockBalanceListKey,
  stockMovementListKey,
  warehouseKey,
  warehouseListKey,
  writableWarehousesKey,
} from './administration-keys';
import { useStockedItemSearch } from './catalog-queries';
import { useStockBalances, useStockMovements, useStockOnHand } from './stock-queries';
import {
  useAdministrationWarehouse,
  useWarehouseFilterSearch,
  useWritableStoreSearch,
  useWritableWarehouses,
} from './warehouses-queries';

const held = vi.hoisted(() => ({
  /** What each read of a list of them answered, in their order, and what they were asked by. */
  answers: [] as { data?: unknown }[],
  asked: [] as unknown[],
  /** What the read of the writable stores holds, null before it is answered, and what it was asked by. */
  stores: undefined as unknown,
  storesAsked: null as unknown,
}));
vi.mock('@tanstack/react-query', async (original) => ({
  ...(await original<object>()),
  useQuery: (options: object) => {
    if (held.stores === undefined) return options;
    held.storesAsked = options;
    return { isPending: held.stores === null, data: held.stores ?? undefined };
  },
  useQueries: ({ queries }: { queries: unknown[] }) => {
    held.asked = queries;
    return queries.map((_, i) => held.answers[i] ?? {});
  },
}));
vi.mock('../../../shared/lib/api-client', async (original) => ({
  ...(await original<typeof clientModule>()),
  get: vi.fn(),
  getPage: vi.fn(),
  getWithMeta: vi.fn(),
}));

interface ReadOptions {
  queryKey: readonly unknown[];
  queryFn: () => Promise<unknown>;
  enabled: boolean;
  placeholderData?: (prev: unknown) => unknown;
  retry?: boolean;
  meta?: { pageShows: () => boolean };
}
const optionsOf = (hook: unknown): ReadOptions => hook as ReadOptions;

beforeEach(() => {
  for (const call of [get, getPage, getWithMeta]) vi.mocked(call).mockReset();
  Object.assign(held, { answers: [], asked: [], stores: undefined });
});

describe('the stock’s two lists', () => {
  it('ask for the balances by what the page hands them, and keep the last page meanwhile', async () => {
    const params = { page: 2, pageSize: 25, warehouseId: 'w-1', level: 'low' };
    const read = optionsOf(useStockBalances(params));
    expect([read.queryKey, read.enabled]).toEqual([stockBalanceListKey(params), true]);
    expect(read.placeholderData?.('before')).toBe('before');
    vi.mocked(getPage).mockResolvedValue(pageOf([balanceRow()]));
    await expect(read.queryFn()).resolves.toEqual(pageOf([balanceRow()]));
    expect(getPage).toHaveBeenCalledExactlyOnceWith(
      '/administration/stock-balances?page=2&pageSize=25&warehouseId=w-1&level=low',
    );
    // A card that is not drawn asks nothing.
    expect(optionsOf(useStockBalances(params, false)).enabled).toBe(false);
  });

  it('ask for the movements by their days, and for none while the days are no range', () => {
    const params = {
      page: 1,
      from: '2026-11-26',
      to: '2026-12-25',
      kinds: 'writeOff,adjustmentIn',
    };
    const read = optionsOf(useStockMovements(params));
    expect([read.queryKey, read.enabled]).toEqual([stockMovementListKey(params), true]);
    expect(read.placeholderData?.('before')).toBe('before');
    vi.mocked(getWithMeta).mockResolvedValue({ data: [], meta: undefined });
    void read.queryFn();
    expect(decodeURIComponent(String(vi.mocked(getWithMeta).mock.lastCall?.[0]))).toBe(
      '/administration/stock-movements?page=1&from=2026-11-26&to=2026-12-25&kinds=writeOff,adjustmentIn',
    );
    expect(optionsOf(useStockMovements(params, false)).enabled).toBe(false);
  });

  it('keep the totals that the movements’ own `meta` carries, and say none where there is no `meta`', async () => {
    const { queryFn } = optionsOf(useStockMovements({ itemId: 'i-1' }));
    const rows = [movementRow()];
    const meta = { page: 1, pageSize: 25, totalItems: 1, totalPages: 1, totals: { writeOff: 2 } };
    vi.mocked(getWithMeta).mockResolvedValueOnce({ data: rows, meta });
    await expect(queryFn()).resolves.toEqual({ items: rows, meta });
    vi.mocked(getWithMeta).mockResolvedValueOnce({ data: rows, meta: undefined });
    await expect(queryFn()).resolves.toMatchObject({
      items: rows,
      meta: { totalItems: 1, totals: null },
    });
  });
});

describe('what names a filter’s item and store', () => {
  it('searches the stocked items alone, retired ones too, eight for what was typed', () => {
    const read = optionsOf(useStockedItemSearch('ورق', true));
    // Beside the picker's search, which asks for the active ones: neither takes the other's answer.
    expect(read.queryKey).toEqual(itemListKey({ picker: 'ورق', stockTracked: true }));
    void read.queryFn();
    expect(decodeURIComponent(String(vi.mocked(getPage).mock.lastCall?.[0]))).toBe(
      '/administration/items?search=ورق&stockTracked=true&page=1&pageSize=8',
    );
  });

  it('searches every warehouse, retired ones too, eight for what was typed', () => {
    const read = optionsOf(useWarehouseFilterSearch('القاهرة', true));
    expect(read.queryKey).toEqual(warehouseListKey({ picker: 'القاهرة', all: true }));
    void read.queryFn();
    expect(decodeURIComponent(String(vi.mocked(getPage).mock.lastCall?.[0]))).toBe(
      '/administration/warehouses?search=القاهرة&page=1&pageSize=8',
    );
  });

  it.each([
    { name: 'the items', search: useStockedItemSearch },
    { name: 'the warehouses', search: useWarehouseFilterSearch },
  ])('asks nothing of $name before something is typed, nor for whoever may not', ({ search }) => {
    const enabled = (typed: string, may: boolean): boolean => optionsOf(search(typed, may)).enabled;
    expect([enabled('و', true), enabled('  ', true), enabled('و', false)]).toEqual([
      true,
      false,
      false,
    ]);
  });

  it('reads one warehouse by its id, once, and none where the address holds none', () => {
    const read = optionsOf(useAdministrationWarehouse('w-1'));
    expect(read).toMatchObject({ queryKey: warehouseKey('w-1'), enabled: true, retry: false });
    void read.queryFn();
    expect(get).toHaveBeenCalledExactlyOnceWith('/administration/warehouses/w-1');
    expect(optionsOf(useAdministrationWarehouse('')).enabled).toBe(false);
  });
});

describe('what is on hand of the items of an adjustment (P5.W1c)', () => {
  const asked = (): ReadOptions[] => held.asked as ReadOptions[];

  it('asks each item’s balance in the store once, under the stock’s own key', () => {
    useStockOnHand('w-1', ['i-1', 'i-2', 'i-1'], true);
    const params = (itemId: string): object => ({
      warehouseId: 'w-1',
      itemId,
      page: 1,
      pageSize: 1,
    });
    expect(asked().map(({ queryKey, enabled }) => [queryKey, enabled])).toEqual([
      [stockBalanceListKey(params('i-1')), true],
      [stockBalanceListKey(params('i-2')), true],
    ]);
    void asked()[1]?.queryFn();
    expect(getPage).toHaveBeenCalledExactlyOnceWith(
      '/administration/stock-balances?warehouseId=w-1&itemId=i-2&page=1&pageSize=1',
    );
  });

  it('asks nothing of whoever may not read the stock, nor before a store is chosen', () => {
    useStockOnHand('w-1', ['i-1'], false);
    expect(asked().map(({ enabled }) => enabled)).toEqual([false]);
    useStockOnHand('', ['i-1'], true);
    expect(asked().map(({ enabled }) => enabled)).toEqual([false]);
    expect(useStockOnHand('w-1', [], true).size).toBe(0);
  });

  it('tells a figure, nought included, from a store that shows no stock of the item, and from no answer', () => {
    held.answers = [
      { data: pageOf([balanceRow({ onHandQty: 40 })]) },
      { data: pageOf([balanceRow({ itemId: 'i-2', onHandQty: 0 })]) },
      { data: pageOf([]) },
      // Not read yet, or failed.
      {},
    ];
    expect([...useStockOnHand('w-1', ['i-1', 'i-2', 'i-3', 'i-4'], true)]).toEqual([
      ['i-1', 40],
      ['i-2', 0],
      ['i-3', 'none'],
    ]);
    // A hint that could not be read is not worth a toast.
    expect(asked()[3]?.meta?.pageShows()).toBe(true);
  });
});

describe('the stores a document’s writer may choose (P5.W1c)', () => {
  it('are read whole by the document they are for', () => {
    const read = optionsOf(useWritableWarehouses('stockAdjustment'));
    expect([read.queryKey, read.enabled]).toEqual([writableWarehousesKey('stockAdjustment'), true]);
    void read.queryFn();
    expect(get).toHaveBeenCalledExactlyOnceWith(
      '/administration/warehouses/writable?for=stockAdjustment',
    );
    expect(optionsOf(useWritableWarehouses('stockAdjustment', false)).enabled).toBe(false);
  });

  it('are searched in what was read, by code and either name, with none cut', () => {
    const useSearched = (typed: string, stores: AdministrationWritableWarehouseDto[] | null) => {
      held.stores = stores;
      return useWritableStoreSearch('stockAdjustment', typed, true);
    };
    const many = Array.from({ length: 12 }, (_, i) =>
      writableStore({ warehouseId: `w-${String(i)}`, code: `CAI-${String(i + 10)}` }),
    );
    expect(useSearched('cai', many)).toEqual({ isPending: false, data: { items: many } });
    expect(useSearched('CAI-13', many).data?.items).toEqual([many[3]]);
    expect(useSearched('القاهره', many).data?.items).toHaveLength(12);
    expect(useSearched('Cairo main', [writableStore()]).data?.items).toEqual([writableStore()]);
    // The branch is said beside the name and is not searched, as the register's search has it.
    const elsewhere = writableStore({ branchName: { ar: 'أسوان', en: 'Aswan' } });
    expect(useSearched('Aswan', [elsewhere]).data?.items).toEqual([]);
    expect(useSearched('cai', null)).toEqual({ isPending: true, data: undefined });
  });

  it('are asked for once something is typed, by whoever may, and not again for each letter', () => {
    const useAsked = (typed: string, may = true): unknown[] => {
      held.stores = [];
      useWritableStoreSearch('stockAdjustment', typed, may);
      const { queryKey, enabled } = optionsOf(held.storesAsked);
      return [queryKey, enabled];
    };
    const key = writableWarehousesKey('stockAdjustment');
    expect([useAsked('  '), useAsked('ا'), useAsked('القاهرة'), useAsked('ا', false)]).toEqual([
      [key, false],
      [key, true],
      [key, true],
      [key, false],
    ]);
  });
});
