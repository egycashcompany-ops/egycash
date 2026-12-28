// How the stock's two cards are read (P5.W6b): each asked as the page hands it, under the stock's subtree;
// the page before kept from page to page of one card and never from card to card; and each card read whole
// for its paper, one page after another, or not at all. What re-reads them is in `administration-keys.spec.ts`.
// And how the integrity report is: by a press and nothing else, once a press, whatever the connection does.
// The specs have no DOM, so each hook is called for the options it hands the query, and those are given to an
// observer of the library's own, over an api client that is watched. The report's press is the app's own
// client's, whose way with a read that somebody waits on is what the press stands on.
import { QueryClient, QueryObserver, onlineManager, useQuery } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as clientModule from '../../../shared/lib/api-client';
import { ErrorCodes, MAX_PAGE_SIZE } from '@ecms/contracts';
import {
  ApiError,
  downloadExport,
  get,
  getPage,
  getWithMeta,
} from '../../../shared/lib/api-client';
import { queryClient } from '../../../shared/lib/query-client';
import { toast } from '../../../shared/ui/toast/toast-store';
import { category, pageOf } from '../screen-fixtures';
import {
  itemCard,
  itemCardRow,
  stockIntegrity,
  warehouseCard,
  warehouseCardRow,
} from '../stock-fixtures';
import { itemCardKey, stockIntegrityKey, warehouseCardKey } from './administration-keys';
import { MAX_WHOLE_PAGES, type AdministrationListParams } from './catalog-api';
import {
  CardChangedError,
  exportItemCard,
  exportWarehouseCard,
  getStockIntegrity,
  listBranchNames,
  readBranchName,
  readCategory,
  readWholeItemCard,
  readWholeWarehouseCard,
  type CardPage,
} from './reports-api';
import { useItemCard, useStockIntegrity, useWarehouseCard } from './reports-queries';

vi.mock('@tanstack/react-query', async (original) => ({
  ...(await original<object>()),
  useQuery: vi.fn((options: object) => options),
  useQueryClient: () => queryClient,
}));
vi.mock('../../../shared/lib/api-client', async (original) => ({
  ...(await original<typeof clientModule>()),
  get: vi.fn(),
  getPage: vi.fn(),
  getWithMeta: vi.fn(),
  downloadExport: vi.fn(),
}));

interface ReadOptions {
  queryKey: readonly unknown[];
  queryFn: () => Promise<unknown>;
  enabled: boolean;
}
const optionsOf = (hook: unknown): ReadOptions => hook as ReadOptions;
const asked = (): string[] =>
  vi.mocked(getWithMeta).mock.calls.map(([path]) => decodeURIComponent(path));

const DAYS = { from: '2026-11-19', to: '2026-12-18' };
const ITEM_CARD = { page: 1, pageSize: 25, itemId: 'i-1', warehouseId: 'w-1', ...DAYS };
const STORE_CARD = { page: 1, pageSize: 25, warehouseId: 'w-1', ...DAYS, categoryId: 'c-ink' };

const CARDS = [
  {
    of: 'an item’s card',
    cardOf: useItemCard,
    key: itemCardKey,
    params: ITEM_CARD,
    others: [
      { itemId: 'i-2' },
      { warehouseId: 'w-2' },
      { from: '2026-11-20' },
      { to: '2026-12-17' },
    ],
    path: '/administration/reports/item-card?page=1&pageSize=25&itemId=i-1&warehouseId=w-1&from=2026-11-19&to=2026-12-18',
  },
  {
    of: 'a store’s card',
    cardOf: useWarehouseCard,
    key: warehouseCardKey,
    params: STORE_CARD,
    others: [
      { warehouseId: 'w-2' },
      { categoryId: undefined },
      { from: '2026-11-20' },
      { to: '2026-12-17' },
    ],
    path: '/administration/reports/warehouse-card?page=1&pageSize=25&warehouseId=w-1&from=2026-11-19&to=2026-12-18&categoryId=c-ink',
  },
] as const;

beforeEach(() => {
  for (const call of [get, getPage, getWithMeta, downloadExport]) vi.mocked(call).mockReset();
});
afterEach(() => {
  vi.useRealTimers();
});

describe.each(CARDS)('$of', ({ cardOf, key, params, others, path }) => {
  it('is asked as the page hands it, and not before the page can ask', async () => {
    const read = optionsOf(cardOf(params, true));
    expect([read.queryKey, read.enabled]).toEqual([key(params), true]);
    const card = { rows: ['one'] };
    const meta = { page: 1, pageSize: 25, totalItems: 30, totalPages: 2 };
    vi.mocked(getWithMeta).mockResolvedValueOnce({ data: card, meta });
    await expect(read.queryFn()).resolves.toEqual({ card, meta });
    expect(asked()).toEqual([path]);
    expect(optionsOf(cardOf(params, false)).enabled).toBe(false);
  });

  it('is one page of its own rows where the answer carries no `meta`', async () => {
    vi.mocked(getWithMeta).mockResolvedValueOnce({ data: { rows: ['one'] }, meta: undefined });
    await expect(optionsOf(cardOf(params, true)).queryFn()).resolves.toMatchObject({
      meta: { page: 1, totalItems: 1, totalPages: 1 },
    });
  });

  /** An observer that has read page 1 of `params`; whatever is asked after it stays on its way. */
  const opened = async () => {
    const observer = new QueryObserver(
      new QueryClient({ defaultOptions: { queries: { retry: false } } }),
      optionsOf(cardOf(params, true)) as never,
    );
    vi.mocked(getWithMeta).mockResolvedValueOnce({ data: { rows: ['one'] }, meta: undefined });
    const stop = observer.subscribe(() => undefined);
    await vi.waitFor(() => expect(observer.getCurrentResult().isSuccess).toBe(true));
    vi.mocked(getWithMeta).mockReturnValue(new Promise(() => undefined));
    const turn = (over: AdministrationListParams) => {
      observer.setOptions(optionsOf(cardOf({ ...params, ...over }, true)) as never);
      const { data, isPlaceholderData } = observer.getCurrentResult();
      return {
        rows: (data as CardPage<{ rows: string[] }> | undefined)?.card.rows,
        isPlaceholderData,
      };
    };
    return { turn, stop };
  };

  it('keeps the page before while another page of it, or another size, is on its way', async () => {
    const { turn, stop } = await opened();
    for (const over of [{ page: 2 }, { page: 1, pageSize: 100 }]) {
      expect(turn(over), JSON.stringify(over)).toEqual({ rows: ['one'], isPlaceholderData: true });
    }
    stop();
  });

  it('keeps nothing of another card: its rows do not say whose they are', async () => {
    for (const over of others) {
      const { turn, stop } = await opened();
      expect(turn(over), JSON.stringify(over)).toEqual({
        rows: undefined,
        isPlaceholderData: false,
      });
      stop();
    }
  });

  it('lets go of a page already kept, where the card changes before the next page answers', async () => {
    const { turn, stop } = await opened();
    expect(turn({ page: 2 }).rows).toEqual(['one']);
    expect(turn({ page: 1, ...others[0] })).toEqual({ rows: undefined, isPlaceholderData: false });
    stop();
  });
});

describe('a card read whole, for its paper', () => {
  const QUESTION = { itemId: 'i-1', warehouseId: 'w-1', ...DAYS };
  const meta = (page: number, totalPages: number, totalItems: number) => ({
    page,
    pageSize: MAX_PAGE_SIZE,
    totalItems,
    totalPages,
  });

  it('takes its pages a hundred rows at a time, with no sort, each after the one before', async () => {
    let answer: (value: unknown) => void = () => undefined;
    vi.mocked(getWithMeta).mockImplementation(
      () => new Promise((resolve) => (answer = resolve as typeof answer)),
    );
    const whole = readWholeItemCard(QUESTION);
    const pages = [1, 2, 3].map((page) => itemCardRow({ id: `mv-${String(page)}` }));
    for (const [i, row] of pages.entries()) {
      // The one before has answered, and no other is out.
      await vi.waitFor(() => expect(getWithMeta).toHaveBeenCalledTimes(i + 1));
      await Promise.resolve();
      expect(getWithMeta).toHaveBeenCalledTimes(i + 1);
      answer({ data: itemCard({ rows: [row], closingQty: 100 + i }), meta: meta(i + 1, 3, 3) });
    }
    // Every page's rows in order, between balances that are said once: the closing by the last answer.
    await expect(whole).resolves.toEqual(itemCard({ rows: pages, closingQty: 102 }));
    expect(asked()).toEqual(
      [1, 2, 3].map(
        (page) =>
          `/administration/reports/item-card?itemId=i-1&warehouseId=w-1&from=2026-11-19&to=2026-12-18&page=${String(page)}&pageSize=100`,
      ),
    );
  });

  it('is asked once where it has one page, or no movement at all', async () => {
    for (const [card, pages] of [
      [itemCard(), 1],
      [itemCard({ rows: [] }), 0],
    ] as const) {
      vi.mocked(getWithMeta).mockReset();
      vi.mocked(getWithMeta).mockResolvedValue({
        data: card,
        meta: meta(1, pages, card.rows.length),
      });
      await expect(readWholeItemCard(QUESTION)).resolves.toEqual(card);
      expect(getWithMeta).toHaveBeenCalledOnce();
    }
  });

  it('is a store’s by the same walk', async () => {
    const [first, second] = [warehouseCardRow(), warehouseCardRow({ itemId: 'i-2' })];
    for (const [page, row] of [first, second].entries()) {
      vi.mocked(getWithMeta).mockResolvedValueOnce({
        data: warehouseCard({ rows: [row] }),
        meta: meta(page + 1, 2, 2),
      });
    }
    await expect(readWholeWarehouseCard({ warehouseId: 'w-1', ...DAYS })).resolves.toEqual(
      warehouseCard({ rows: [first, second] }),
    );
    expect(asked()[1]).toBe(
      '/administration/reports/warehouse-card?warehouseId=w-1&from=2026-11-19&to=2026-12-18&page=2&pageSize=100',
    );
  });

  it('fails where a movement was posted between two of its pages: a part is no card', async () => {
    vi.mocked(getWithMeta)
      .mockResolvedValueOnce({ data: itemCard(), meta: meta(1, 3, 201) })
      .mockResolvedValueOnce({ data: itemCard(), meta: meta(2, 3, 202) });
    await expect(readWholeItemCard(QUESTION)).rejects.toBeInstanceOf(CardChangedError);
    expect(getWithMeta).toHaveBeenCalledTimes(2);
  });

  it('fails where a page does, and past the pages that one read may cost, whose words narrow the days', async () => {
    const refused = new ApiError(ErrorCodes.INTERNAL, 'x', 500);
    vi.mocked(getWithMeta)
      .mockResolvedValueOnce({ data: itemCard(), meta: meta(1, 3, 201) })
      .mockRejectedValueOnce(refused);
    await expect(readWholeItemCard(QUESTION)).rejects.toBe(refused);

    vi.mocked(getWithMeta).mockReset();
    vi.mocked(getWithMeta).mockResolvedValue({
      data: itemCard(),
      meta: meta(1, MAX_WHOLE_PAGES + 1, MAX_WHOLE_PAGES * 100 + 1),
    });
    await expect(readWholeItemCard(QUESTION)).rejects.toMatchObject({
      code: ErrorCodes.QUERY_TIMEOUT,
    });
    expect(getWithMeta).toHaveBeenCalledOnce();
  });
});

describe('the integrity report', () => {
  const said = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
  beforeEach(() => {
    said.mockClear();
    queryClient.clear();
  });
  afterEach(() => void onlineManager.setOnline(true));

  const reportOf = useStockIntegrity;
  /** The page over one store or over all: what it would draw, and its press. */
  const opened = (warehouseId: string | null) => {
    let observer: QueryObserver | undefined;
    /**
     * As the page renders it: the hook is handed all that the library would, so a press by `refetch()` is one
     * here too, and its options are settled again over the answer held, on which the client's mode depends.
     */
    const rendered = () => {
      vi.mocked(useQuery).mockImplementationOnce((options): never => {
        if (observer === undefined) observer = new QueryObserver(queryClient, options as never);
        else observer.setOptions(options as never);
        return observer.getCurrentResult() as never;
      });
      return { ...reportOf(warehouseId), observer: observer! };
    };
    const { observer: page } = rendered();
    const run = (): void => rendered().run();
    const stop = page.subscribe(() => undefined);
    const drawn = () => {
      const { data, error, isFetching } = page.getCurrentResult();
      return { data, error, isFetching };
    };
    const settled = () => vi.waitFor(() => expect(drawn().isFetching).toBe(false));
    return { run, drawn, settled, stop, observer: page };
  };
  const at = (checkedAt: string) => stockIntegrity({ checkedAt });
  const [first, second] = [at('2026-12-18T09:00:00.000Z'), at('2026-12-18T10:00:00.000Z')];

  it('is read by its press alone: not on arrival, and not by a signal of anything', async () => {
    const page = opened(null);
    await queryClient.invalidateQueries();
    expect(get).not.toHaveBeenCalled();
    expect(page.drawn()).toEqual({ data: undefined, error: null, isFetching: false });
    vi.mocked(get).mockResolvedValue(first);
    page.run();
    expect(page.drawn().isFetching).toBe(true);
    await page.settled();
    expect(page.drawn().data).toEqual(first);
    await queryClient.invalidateQueries();
    expect(get).toHaveBeenCalledOnce();
    page.stop();
  });

  it('is read again by each press, and each store keeps its own last answer', async () => {
    const page = opened(null);
    vi.mocked(get).mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    for (const answer of [first, second]) {
      page.run();
      await page.settled();
      expect(page.drawn().data).toEqual(answer);
    }
    const one = opened('w-1');
    expect(one.drawn().data).toBeUndefined();
    vi.mocked(get).mockResolvedValueOnce(first);
    one.run();
    await one.settled();
    expect(vi.mocked(get).mock.calls.map(([path]) => path)).toEqual([
      '/administration/reports/stock-integrity',
      '/administration/reports/stock-integrity',
      '/administration/reports/stock-integrity?warehouseId=w-1',
    ]);
    expect(page.drawn().data).toEqual(second);
    page.stop();
    one.stop();
  });

  it('outlasts a look at another page longer than the client keeps an answer', () => {
    const { observer, stop } = opened(null);
    expect(observer.options.gcTime).toBe(600_000);
    expect(queryClient.getQueryCache().find({ queryKey: stockIntegrityKey(null) })?.gcTime).toBe(
      600_000,
    );
    stop();
  });

  it('that failed is tried no second time, and no toast says what the page says', async () => {
    const page = opened(null);
    const lost = new ApiError(ErrorCodes.INTERNAL, 'x', 500);
    vi.mocked(get).mockResolvedValueOnce(first).mockRejectedValue(lost);
    page.run();
    await page.settled();
    page.run();
    await page.settled();
    expect(get).toHaveBeenCalledTimes(2);
    // The answer before it is still held, so the page draws the failure before it.
    expect(page.drawn()).toEqual({ data: first, error: lost, isFetching: false });
    expect(said).not.toHaveBeenCalled();
    page.stop();
  });

  it('that failed leaves no refusal that nobody hears: the page has said it', async () => {
    const unheard = vi.fn();
    process.on('unhandledRejection', unheard);
    const page = opened('w-1');
    vi.mocked(get).mockRejectedValue(new ApiError(ErrorCodes.INTERNAL, 'x', 500));
    page.run();
    await page.settled();
    // Node tells of one only after the turn it was refused in.
    await new Promise((resolve) => setTimeout(resolve));
    process.off('unhandledRejection', unheard);
    expect(unheard).not.toHaveBeenCalled();
    page.stop();
  });

  it('pressed with no connection fails there and then, and nothing is read once there is one', async () => {
    const page = opened(null);
    vi.mocked(get).mockResolvedValueOnce(first);
    page.run();
    await page.settled();
    onlineManager.setOnline(false);
    vi.mocked(get).mockRejectedValue(new TypeError('Failed to fetch'));
    page.run();
    await page.settled();
    expect(get).toHaveBeenCalledTimes(2);
    expect(page.drawn().error).toBeInstanceOf(TypeError);
    onlineManager.setOnline(true);
    await Promise.resolve();
    expect(get).toHaveBeenCalledTimes(2);
    page.stop();
  });
});

describe('the name of what a paper was narrowed to', () => {
  it('is the branch’s or the category’s, by its id, from the list read whole', async () => {
    const name = { ar: 'الإسكندرية', en: 'Alexandria' };
    vi.mocked(get).mockResolvedValue([
      { id: 'b-cai', name: { ar: 'القاهرة', en: 'Cairo' } },
      { id: 'b-alex', name },
    ]);
    await expect(readBranchName('b-alex')).resolves.toEqual(name);
    const laser = category({ id: 'c-laser' });
    const page = (items: ReturnType<typeof category>[]) => ({
      ...pageOf(items),
      meta: { page: 1, pageSize: 100, totalItems: 101, totalPages: 2 },
    });
    vi.mocked(getPage)
      .mockResolvedValueOnce(page([category()]))
      .mockResolvedValueOnce(page([laser]));
    await expect(readCategory('c-laser')).resolves.toEqual(laser);
    expect(getPage).toHaveBeenCalledTimes(2);
  });

  it('that is not on the list is no name, and there is no paper without it', async () => {
    vi.mocked(get).mockResolvedValue([]);
    vi.mocked(getPage).mockResolvedValue(pageOf([category()]));
    for (const read of [readBranchName('b-gone'), readCategory('c-gone')])
      await expect(read).rejects.toMatchObject({ code: ErrorCodes.INTERNAL });
  });
});

describe('the rest of the reports’ calls', () => {
  it('write each card to a file by its question, named by whose card it is and by the day in Cairo', async () => {
    // Past midnight in Cairo, and the day before it in Greenwich.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-17T22:30:00.000Z') });
    await exportItemCard({ itemId: 'i-1', ...DAYS }, 'ITM-00001');
    await exportWarehouseCard({ warehouseId: 'w-1', ...DAYS, categoryId: 'c-ink' }, 'CAI-01');
    expect(vi.mocked(downloadExport).mock.calls).toEqual([
      [
        '/administration/reports/item-card/export?itemId=i-1&from=2026-11-19&to=2026-12-18',
        'item-card-ITM-00001-2026-12-18.csv',
      ],
      [
        '/administration/reports/warehouse-card/export?warehouseId=w-1&from=2026-11-19&to=2026-12-18&categoryId=c-ink',
        'warehouse-card-CAI-01-2026-12-18.csv',
      ],
    ]);
    // Before a card has come to say whose it is, by the day alone.
    await exportItemCard({ itemId: 'i-1', ...DAYS }, undefined);
    await exportWarehouseCard({ warehouseId: 'w-1', ...DAYS }, undefined);
    expect(
      vi
        .mocked(downloadExport)
        .mock.calls.slice(2)
        .map(([, name]) => name),
    ).toEqual(['item-card-2026-12-18.csv', 'warehouse-card-2026-12-18.csv']);
  });

  it('read the integrity report of one store or of all, and every branch’s name', async () => {
    vi.mocked(get).mockResolvedValue(stockIntegrity());
    await getStockIntegrity(null);
    await getStockIntegrity('w-1');
    await listBranchNames();
    expect(vi.mocked(get).mock.calls.map(([path]) => path)).toEqual([
      '/administration/reports/stock-integrity',
      '/administration/reports/stock-integrity?warehouseId=w-1',
      '/platform/branches/options?includeInactive=true',
    ]);
  });
});
