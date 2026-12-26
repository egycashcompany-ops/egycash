// How the stock's hooks read (P5 plan §4.1, §9.4): each list asked for as the page hands it, the
// movements with the totals their `meta` carries, and the two searches that name a filter's item and
// store, which find the retired too. What re-reads each is in `administration-keys.spec.ts`. The specs
// have no DOM, so each hook is called for the options it hands the query, and those are asked what they
// would do, over an api client that is watched.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as clientModule from '../../../shared/lib/api-client';
import { balanceRow, movementRow } from '../stock-fixtures';
import { pageOf } from '../screen-fixtures';
import { get, getPage, getWithMeta } from '../../../shared/lib/api-client';
import {
  itemListKey,
  stockBalanceListKey,
  stockMovementListKey,
  warehouseKey,
  warehouseListKey,
} from './administration-keys';
import { useStockedItemSearch } from './catalog-queries';
import { useStockBalances, useStockMovements } from './stock-queries';
import { useAdministrationWarehouse, useWarehouseFilterSearch } from './warehouses-queries';

vi.mock('@tanstack/react-query', async (original) => ({
  ...(await original<object>()),
  useQuery: (options: unknown) => options,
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
}
const optionsOf = (hook: unknown): ReadOptions => hook as ReadOptions;

beforeEach(() => {
  for (const call of [get, getPage, getWithMeta]) vi.mocked(call).mockReset();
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
