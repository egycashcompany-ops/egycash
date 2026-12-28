// The stock, proven against what it renders (P5 plan §9.4): the module's board frame under the sidebar
// row's title, and what the balance leaves out said whatever the list holds; its seven columns, and what
// is on order only where the server says it; low by the server's own word, in colour and in words; each
// filter sent by the server's names and written into the address; a store and an item named by whatever
// can say them, each a chip where the reader has no box for it; a row that opens its movements, and its
// button the item's card (P5.W6b); its header, which opens what is read beside it, and the integrity report
// for whoever reads the whole company's stock (P5.W6b); the three empty lists, and a failed one; and the file,
// for who holds its key, under the filters the list was asked with (P5.W6a).
//
// The suite runs in node with no DOM, so nothing is pressed in a page: the controls are watched, and a
// case runs what a press on one would run and reads where it takes the address.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as RouterModule from 'react-router-dom';
import type * as LastPageModule from '../../../shared/lib/useBackToLastPage';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as DataTableModule from '../../../shared/ui/DataTable';
import type * as FilterBarModule from '../../../shared/ui/FilterBar';
import type * as PaginationModule from '../../../shared/ui/Pagination';
import type * as SearchInputModule from '../../../shared/ui/SearchInput';
import type * as FormModule from '../../../shared/ui/form';
import type * as StockQueriesModule from '../api/stock-queries';
import type * as CatalogSelectModule from '../components/CatalogSelect';
import type * as LinkChipModule from '../components/LinkChip';
import type * as ReferencePickerModule from '../components/ReferencePicker';
import {
  ErrorCodes,
  ListAdministrationStockBalancesQuerySchema,
  type AdministrationStockBalanceDto,
  type MeDto,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { Button } from '../../../shared/ui/Button';
import { DataTable, type DataTableProps } from '../../../shared/ui/DataTable';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { Pagination } from '../../../shared/ui/Pagination';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { Select } from '../../../shared/ui/form';
import { toast } from '../../../shared/ui/toast/toast-store';
import {
  itemKey,
  stockBalanceListKey,
  warehouseKey,
  wholeCatalogKey,
} from '../api/administration-keys';
import * as stockApi from '../api/stock-api';
import { useStockBalances } from '../api/stock-queries';
import { CatalogSelect } from '../components/CatalogSelect';
import { LinkChip } from '../components/LinkChip';
import { ReferencePicker } from '../components/ReferencePicker';
import { expectOwnAnswerFirst, expectWayBack } from '../last-page-fixtures';
import { formatYmd } from '../lib/purchase-request-view';
import {
  ar,
  category,
  headings,
  item,
  pageOf,
  renderScreen,
  rowOf,
  text,
  warehouse,
} from '../screen-fixtures';
import { balanceRow } from '../stock-fixtures';
import { StockPage } from './StockPage';

const goTo = vi.hoisted(() =>
  vi.fn<(sp: URLSearchParams, options?: { replace: boolean }) => void>(),
);
const navigate = vi.hoisted(() => vi.fn<(to: string) => void>());
/** What the list answers in place of what the cache holds: a page kept from before, a retry watched. */
const list = vi.hoisted(() => ({ over: {} as Record<string, unknown> }));
/** The store last picked, and whether the file is being written, kept from one drawing to the next. */
const state = vi.hoisted(() => ({ picked: null as unknown, exporting: false as unknown }));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    // The store's pick is the one state here that starts as an object, and the page's own starts false.
    useState: (initial: unknown) => {
      if (typeof initial === 'object' && initial !== null)
        return [state.picked ?? initial, (next: unknown) => (state.picked = next)];
      return initial === false && /at StockPage /u.test(new Error().stack ?? '')
        ? [state.exporting, (next: unknown) => (state.exporting = next)]
        : actual.useState(initial);
    },
  };
});
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof RouterModule>();
  return {
    ...actual,
    useNavigate: () => navigate,
    useSearchParams: () => [actual.useSearchParams()[0], goTo],
  };
});
vi.mock('../../../shared/lib/useBackToLastPage', async (importOriginal) => {
  const actual = await importOriginal<typeof LastPageModule>();
  return { ...actual, useBackToLastPage: vi.fn(actual.useBackToLastPage) };
});
vi.mock('../api/stock-api', async (importOriginal) => ({
  ...(await importOriginal<typeof stockApi>()),
  exportStockBalances: vi.fn(),
}));
vi.mock('../api/stock-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof StockQueriesModule>();
  return {
    ...actual,
    useStockBalances: vi.fn((params: Parameters<typeof actual.useStockBalances>[0]) => ({
      ...actual.useStockBalances(params),
      ...list.over,
    })),
  };
});
vi.mock('../../../shared/ui/Button', async (importOriginal) => {
  const actual = await importOriginal<typeof ButtonModule>();
  return { ...actual, Button: vi.fn(actual.Button) };
});
vi.mock('../../../shared/ui/DataTable', async (importOriginal) => {
  const actual = await importOriginal<typeof DataTableModule>();
  return { ...actual, DataTable: vi.fn(actual.DataTable) };
});
vi.mock('../../../shared/ui/FilterBar', async (importOriginal) => {
  const actual = await importOriginal<typeof FilterBarModule>();
  return { ...actual, FilterBar: vi.fn(actual.FilterBar) };
});
vi.mock('../../../shared/ui/SearchInput', async (importOriginal) => {
  const actual = await importOriginal<typeof SearchInputModule>();
  return { ...actual, SearchInput: vi.fn(actual.SearchInput) };
});
vi.mock('../../../shared/ui/Pagination', async (importOriginal) => {
  const actual = await importOriginal<typeof PaginationModule>();
  return { ...actual, Pagination: vi.fn(actual.Pagination) };
});
vi.mock('../../../shared/ui/form', async (importOriginal) => {
  const actual = await importOriginal<typeof FormModule>();
  const { createElement } = await vi.importActual<typeof ReactModule>('react');
  return {
    ...actual,
    Select: vi.fn((props: Parameters<typeof actual.Select>[0]) =>
      createElement(actual.Select, props),
    ),
  };
});
vi.mock('../components/CatalogSelect', async (importOriginal) => {
  const actual = await importOriginal<typeof CatalogSelectModule>();
  return { ...actual, CatalogSelect: vi.fn(actual.CatalogSelect) };
});
vi.mock('../components/LinkChip', async (importOriginal) => {
  const actual = await importOriginal<typeof LinkChipModule>();
  return { ...actual, LinkChip: vi.fn(actual.LinkChip) };
});
vi.mock('../components/ReferencePicker', async (importOriginal) => {
  const actual = await importOriginal<typeof ReferencePickerModule>();
  return { ...actual, ReferencePicker: vi.fn(actual.ReferencePicker) };
});

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'StockPage.tsx'), 'utf8');

const VIEW = 'administrationStock.view';
const STORES = 'administrationWarehouse.view';
const ITEMS = 'administrationItem.view';
const P = 'administration.stock';
const PATH = '/administration/stock';

const FIRST_PAGE = { page: 1, pageSize: 25 };
const PAPER = balanceRow();
/** At its minimum, and not under it. */
const TONER = balanceRow({
  itemId: 'i-2',
  itemCode: 'ITM-00002',
  itemName: { ar: 'حبر طابعة', en: 'Printer toner' },
  onHandQty: 2,
  minQty: 2,
  belowMin: true,
});
/** None left, and none set to be low by. */
const RIBBON = balanceRow({
  warehouseId: 'w-2',
  warehouseCode: 'ALX-01',
  warehouseName: { ar: 'مخزن الإسكندرية', en: 'Alexandria store' },
  itemId: 'i-3',
  itemCode: 'ITM-00003',
  itemName: { ar: 'شريط طابعة', en: 'Printer ribbon' },
  unitName: null,
  onHandQty: 0,
  minQty: null,
});

type Seed = readonly (readonly [readonly unknown[], unknown])[];
const render = (
  path = PATH,
  seed: Seed = [listed({}, [PAPER, TONER, RIBBON])],
  keys: string[] = [VIEW],
  failing: readonly (readonly unknown[])[] = [],
  me: Partial<MeDto> = {},
): string =>
  renderScreen({
    element: <StockPage />,
    route: PATH,
    path,
    keys,
    seed,
    failing,
    failure: new ApiError(ErrorCodes.INTERNAL, 'x', 500),
    me,
  });

/** The first page of what was asked, holding `rows`. */
const listed = (
  asked: Record<string, unknown>,
  rows: AdministrationStockBalanceDto[],
): Seed[number] => [stockBalanceListKey({ ...FIRST_PAGE, ...asked }), pageOf(rows)];
const lastAsked = (): unknown => vi.mocked(useStockBalances).mock.lastCall?.[0];
const table = (): DataTableProps<AdministrationStockBalanceDto> =>
  vi.mocked(DataTable).mock.lastCall?.[0] as DataTableProps<AdministrationStockBalanceDto>;
/** The bar's own search: the store's box holds another. */
const searchBox = () =>
  vi
    .mocked(SearchInput)
    .mock.calls.map(([props]) => props)
    .findLast((props) => props.placeholder === ar(`${P}.searchPlaceholder`));
const chipOf = (html: string, of: 'item' | 'warehouse'): string | null =>
  html.includes(`data-link-chip="${of}"`)
    ? text(`<${html.split(`data-link-chip="${of}"`)[1]?.split('<button')[0] ?? ''}`)
    : null;
const addressAfter = (press: () => void): string => {
  press();
  return decodeURIComponent(String(goTo.mock.lastCall?.[0]));
};

const SEVEN = ['itemCode', 'item', 'warehouse', 'unit', 'onHand', 'minQty', 'lastMovement'].map(
  (column) => ar(`${P}.columns.${column}`),
);
/** After them all: the row's own button (P5.W6b). */
const ACTIONS = ar(`${P}.columns.actions`);

beforeEach(() => {
  list.over = {};
  Object.assign(state, { picked: null, exporting: false });
  vi.clearAllMocks();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the stock', () => {
  it('wears the module’s board frame, titled as its sidebar row', () => {
    const html = render();
    expect(html).toMatch(new RegExp(`<h1[^>]*>${ar('administration.nav.stock')}</h1>`, 'u'));
    expect(html).toContain('href="/administration"');
    expect(SOURCE).toContain('<PageContainer fullHeight>');
    expect(SOURCE).toContain('<div className={BOARD_FRAME}>');
    expect(SOURCE).toContain('<div className={BOARD_TABLE_FILL_LOW}>');
    expect(table().stickyHead).toBe(true);
  });

  it('says what the balance leaves out, between its title and its filters, whatever the list holds', () => {
    const words = `>${ar(`${P}.issuedOnPaper`)}</p>`;
    const key = stockBalanceListKey(FIRST_PAGE);
    for (const [state, html] of [
      ['rows', render()],
      ['empty', render(PATH, [[key, pageOf([])]])],
      ['loading', render(PATH, [])],
      ['failed', render(PATH, [], [VIEW], [key])],
    ] as const) {
      const said = html.indexOf(words);
      expect(said, state).toBeGreaterThan(html.indexOf('</h1>'));
      expect(said, state).toBeLessThan(html.indexOf(ar(`${P}.searchPlaceholder`)));
      expect(html, state).toMatch(/<p role="note" data-stock-limit="" class="[^"]*bg-amber-50 /u);
    }
  });

  it('opens every movement from its header, for whoever reads it', () => {
    render();
    const words = ar(`${P}.movements.title`);
    const opens = vi.mocked(Button).mock.calls.find(([props]) => props.children === words)?.[0];
    expect(opens?.variant).toBe('secondary');
    opens?.onClick?.({} as never);
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/administration/stock/movements');
  });

  it('opens the balances the stores began with beside them, under this page’s own key (P5.W2)', () => {
    render();
    const words = ar('administration.openingBalances.title');
    const opens = vi.mocked(Button).mock.calls.find(([props]) => props.children === words)?.[0];
    expect(opens?.variant).toBe('secondary');
    opens?.onClick?.({} as never);
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/administration/stock/opening-balances');
  });

  /** The header's button that says `words`, as it was last drawn. */
  const opener = (words: string) =>
    vi
      .mocked(Button)
      .mock.calls.map(([props]) => props)
      .findLast((props) => props.children === words);

  it('opens a store’s card beside them, of the store the list is narrowed to (P5.W6b)', () => {
    const words = ar(`${P}.warehouseCard.title`);
    render();
    expect(opener(words)?.variant).toBe('secondary');
    opener(words)?.onClick?.({} as never);
    expect(navigate).toHaveBeenLastCalledWith('/administration/stock/warehouse-card');
    render(`${PATH}?warehouse=w-1&q=ورق`, []);
    opener(words)?.onClick?.({} as never);
    expect(navigate).toHaveBeenLastCalledWith('/administration/stock/warehouse-card?warehouse=w-1');
  });

  it('opens the integrity report for whoever reads the stock of the whole company, and for no other (P5.W6b)', () => {
    const words = ar(`${P}.integrity.title`);
    render();
    expect(opener(words)?.variant).toBe('secondary');
    opener(words)?.onClick?.({} as never);
    expect(navigate).toHaveBeenLastCalledWith('/administration/reports/stock-integrity');
    // The key at a branch's scope opens this page and both cards, and the server refuses the report.
    vi.mocked(Button).mockClear();
    const html = render(undefined, undefined, [VIEW], [], { permissions: { [VIEW]: 'branch' } });
    expect(text(html)).not.toContain(words);
    expect(opener(ar(`${P}.warehouseCard.title`))).toBeDefined();
  });
});

describe('its columns', () => {
  it('are seven and the row’s button, each cell in its own direction, and the last day is Cairo’s', () => {
    // Past midnight in Cairo, and the day before it in Greenwich.
    const moved = { ...PAPER, lastMovementAt: '2026-12-17T22:30:00.000Z' };
    const html = render(PATH, [listed({}, [moved, RIBBON])]);
    expect(headings(html)).toEqual([...SEVEN, ACTIONS]);
    const cells = rowOf(html, 'ITM-00001');
    expect(cells[0]).toBe(
      '<span class="whitespace-nowrap font-mono text-xs" dir="ltr">ITM-00001</span>',
    );
    expect(cells[1]).toBe('ورق تصوير');
    // Stores of two branches may share a name, so its code stands under it.
    expect(cells[2]).toContain('<span class="block">مخزن القاهرة الرئيسي</span>');
    expect(cells[2]).toMatch(
      /<span dir="ltr" class="whitespace-nowrap font-mono">CAI-01<\/span><\/span>$/u,
    );
    expect(cells[3]).toBe('رزمة');
    expect(cells[4]).toContain('<span class="whitespace-nowrap tabular-nums">40</span>');
    expect(cells[5]).toBe('<span class="whitespace-nowrap tabular-nums">10</span>');
    expect(cells[6]).toBe(
      `<span class="whitespace-nowrap">${formatYmd('2026-12-18', 'ar')}</span>`,
    );
    // No unit and no minimum are dashes; an empty shelf is a 0.
    const bare = rowOf(html, 'ITM-00003').map(text);
    expect([bare[3], bare[4], bare[5]]).toEqual(['—', '0', '—']);
  });

  it('gain what is on order only where the server says it: 0 as 0, and no column of dashes', () => {
    const under = (onOrderQty: number | null) =>
      render(`${PATH}?level=low`, [
        listed({ level: 'low' }, [
          { ...TONER, onOrderQty },
          { ...PAPER, onOrderQty: onOrderQty === null ? null : 12 },
        ]),
      ]);
    const html = under(0);
    expect(headings(html)).toEqual([...SEVEN, ar(`${P}.columns.onOrder`), ACTIONS]);
    expect(rowOf(html, 'ITM-00002')[7]).toBe(
      '<span class="whitespace-nowrap tabular-nums">0</span>',
    );
    expect(text(rowOf(html, 'ITM-00001')[7] ?? '')).toBe('12');
    // A reader who sees no order is sent null under a level too, and no level sends null to everybody.
    expect(headings(under(null))).toEqual([...SEVEN, ACTIONS]);
    // What is drawn, for the button's name joins its words and the item's by a dash.
    expect(text(under(null))).not.toContain('—');
    expect(headings(render())).toEqual([...SEVEN, ACTIONS]);
  });

  it('mark what is low by the server’s word, at the minimum too, in colour and in words', () => {
    const html = render();
    const words = ar(`${P}.belowMin`);
    const low = rowOf(html, 'ITM-00002')[4] ?? '';
    expect(low).toContain('data-below-min="true"');
    expect(low).toMatch(/<span class="[^"]*text-amber-700 dark:text-amber-400">2<\/span>/u);
    expect(text(low)).toBe(`2${words}`);
    // Above its minimum, and out with none set: neither is low.
    for (const code of ['ITM-00001', 'ITM-00003']) {
      const cell = rowOf(html, code)[4] ?? '';
      expect(cell, code).toContain('data-below-min="false"');
      expect(cell, code).not.toContain('amber');
      expect(cell, code).not.toContain(words);
    }
    // The page works nothing out of the two figures: the server's word stands against them.
    const [denied, said] = [
      { ...TONER, onHandQty: 1, belowMin: false },
      { ...PAPER, belowMin: true },
    ];
    const told = render(PATH, [listed({}, [denied, said])]);
    expect(rowOf(told, 'ITM-00002')[4]).not.toContain(words);
    expect(rowOf(told, 'ITM-00001')[4]).toContain(words);
  });
});

describe('its filters', () => {
  const [STORE_ID, CATEGORY_ID, ITEM_ID] = ['a', 'b', 'c'].map((one) => one.repeat(24)) as [
    string,
    string,
    string,
  ];
  const at = `q=ورق&warehouse=${STORE_ID}&category=${CATEGORY_ID}&item=${ITEM_ID}&level=low`;

  it('are sent by the server’s own names, a word that is no level left out', () => {
    render(`${PATH}?${at}`, [], [VIEW, STORES, ITEMS]);
    const asked = {
      ...FIRST_PAGE,
      search: 'ورق',
      warehouseId: STORE_ID,
      categoryId: CATEGORY_ID,
      itemId: ITEM_ID,
      level: 'low',
    };
    expect(lastAsked()).toEqual(asked);
    // The query is strict: one name it does not take is a 400.
    expect(ListAdministrationStockBalancesQuerySchema.safeParse(asked).success).toBe(true);
    // Each control shows what the address holds, so no list is narrowed unsaid.
    expect([
      searchBox()?.value,
      vi.mocked(ReferencePicker).mock.lastCall?.[0].value,
      vi.mocked(CatalogSelect).mock.lastCall?.[0].value,
      vi.mocked(Select).mock.lastCall?.[0].value,
    ]).toEqual(['ورق', STORE_ID, CATEGORY_ID, 'low']);

    // Nor a page or a size that is no number, which the server would refuse.
    render(`${PATH}?level=nonsense&page=0&size=x`, []);
    expect(lastAsked()).toEqual(FIRST_PAGE);
    expect(vi.mocked(Select).mock.lastCall?.[0].value).toBe('');
    expect(vi.mocked(FilterBar).mock.lastCall?.[0].hasActiveFilters).toBe(false);
  });

  it('offer one level at a time, all of them first', () => {
    // An empty list, so the pager's sizes are not among the options.
    const html = render(PATH, [listed({}, [])]);
    expect(html).toContain(`aria-label="${ar(`${P}.filters.level`)}"`);
    expect(
      [...html.matchAll(/<option value="([^"]*)"[^>]*>([^<]*)<\/option>/gu)].map((m) => [
        m[1],
        m[2],
      ]),
    ).toEqual([
      ['', ar(`${P}.level.all`)],
      ['low', ar(`${P}.level.low`)],
      ['out', ar(`${P}.level.out`)],
    ]);
  });

  it('show and send a category only to who may read the categories, a remembered one included', () => {
    const seed: Seed = [[wholeCatalogKey('category'), [category()]]];
    render(`${PATH}?category=c-ink`, seed);
    expect(CatalogSelect).not.toHaveBeenCalled();
    expect(lastAsked()).toEqual(FIRST_PAGE);
    render(`${PATH}?category=c-ink`, seed, [VIEW, ITEMS]);
    expect(lastAsked()).toEqual({ ...FIRST_PAGE, categoryId: 'c-ink' });
    // Both levels: a category finds its subcategories' items.
    expect(vi.mocked(CatalogSelect).mock.lastCall?.[0]).toMatchObject({
      kind: 'category',
      mode: 'filter',
      value: 'c-ink',
      placeholder: ar('administration.items.allCategories'),
    });
  });

  it('are kept across visits by one constant: never the page, nor the item one link asked about', () => {
    expect(SOURCE).toContain(
      "const REMEMBERED_FILTERS = ['q', 'warehouse', 'category', 'level', 'size'] as const;",
    );
    expect(SOURCE).toContain('useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);');
  });

  it('each change the address, from its first page again, and a page or its size alone', () => {
    const asked = {
      page: 3,
      pageSize: 50,
      search: 'ورق',
      warehouseId: 'w-1',
      categoryId: 'c-ink',
      itemId: 'i-1',
      level: 'low',
    };
    const held = 'q=ورق&warehouse=w-1&category=c-ink&item=i-1&level=low';
    const html = render(
      `${PATH}?${held}&page=3&size=50`,
      [[stockBalanceListKey(asked), pageOf([PAPER], 120)]],
      [VIEW, STORES, ITEMS],
    );
    expect(html).toContain('ITM-00001');
    const search = searchBox();
    const stores = vi.mocked(ReferencePicker).mock.lastCall?.[0];
    const categories = vi.mocked(CatalogSelect).mock.lastCall?.[0];
    const levels = vi.mocked(Select).mock.lastCall?.[0];
    const chip = vi.mocked(LinkChip).mock.lastCall?.[0];
    expect(chip?.clearLabel).toBe(ar('administration.items.picker.clearPick'));
    const pages = vi.mocked(Pagination).mock.lastCall?.[0];
    const without = (key: string): string =>
      held
        .split('&')
        .filter((one) => !one.startsWith(`${key}=`))
        .join('&');
    const pick = (value: string): void => levels?.onChange?.({ target: { value } } as never);
    for (const [change, address] of [
      [() => search?.onChange('حبر'), `${held.replace('ورق', 'حبر')}&size=50`],
      [() => search?.onChange(''), `${without('q')}&size=50`],
      [
        () => stores?.onChange('w-9', 'x', warehouse({ id: 'w-9' })),
        `${held.replace('w-1', 'w-9')}&size=50`,
      ],
      [() => stores?.onChange('', ''), `${without('warehouse')}&size=50`],
      [() => categories?.onChange('c-paper'), `${held.replace('c-ink', 'c-paper')}&size=50`],
      [() => categories?.onChange(''), `${without('category')}&size=50`],
      [() => pick('out'), `${held.replace('=low', '=out')}&size=50`],
      [() => pick(''), `${without('level')}&size=50`],
      [() => chip?.onClear(), `${without('item')}&size=50`],
      [() => vi.mocked(FilterBar).mock.lastCall?.[0].onClear?.(), 'size=50'],
      [() => pages?.onPageChange(4), `${held}&page=4&size=50`],
      [() => pages?.onPageSizeChange?.(100), `${held}&size=100`],
    ] as const) {
      expect(addressAfter(change)).toBe(address);
    }
    expect(goTo).toHaveBeenCalledTimes(12);
  });

  it('offer no sort: the list answers in one order', () => {
    expect(SOURCE).not.toMatch(/sortable|onSortChange|sortBy/u);
  });
});

describe('the store and the item an address holds', () => {
  const at = `${PATH}?warehouse=w-1&item=i-1`;
  const BOTH = { warehouseId: 'w-1', itemId: 'i-1' };
  const RECORDS: Seed = [
    [warehouseKey('w-1'), warehouse({ name: { ar: 'مخزن بلا أرصدة', en: 'Bare store' } })],
    [itemKey('i-1'), item({ code: 'ITM-00077' })],
  ];
  const label = (): string | undefined => vi.mocked(ReferencePicker).mock.lastCall?.[0].valueLabel;

  it('are named by a row of the list, the store in its box and the item on its chip', () => {
    const html = render(at, [listed(BOTH, [PAPER]), ...RECORDS], [VIEW, STORES, ITEMS]);
    expect(label()).toBe('مخزن القاهرة الرئيسي');
    expect(vi.mocked(ReferencePicker).mock.lastCall?.[0]).toMatchObject({
      inBar: true,
      allowed: true,
      searchLabel: ar(`${P}.columns.warehouse`),
    });
    expect(chipOf(html, 'warehouse')).toBeNull();
    expect(chipOf(html, 'item')).toBe(`${ar(`${P}.filters.itemIs`)} ITM-00001`);
    expect(chipOf(render(), 'item')).toBeNull();
    // A pick is told to the box before the address moves, so its name is there with no row to say it.
    const picked = warehouse({
      id: 'w-9',
      name: { ar: 'مخزن الإسكندرية', en: 'Alexandria store' },
    });
    vi.mocked(ReferencePicker).mock.lastCall?.[0].onChange('w-9', 'x', picked);
    render(`${PATH}?warehouse=w-9`, [], [VIEW, STORES, ITEMS]);
    expect(label()).toBe('مخزن الإسكندرية');
  });

  it('are named by their own records with no row to say it, each under its own key', () => {
    const none = [listed(BOTH, []), ...RECORDS];
    const html = render(at, none, [VIEW, STORES, ITEMS]);
    expect(label()).toBe('مخزن بلا أرصدة');
    expect(chipOf(html, 'item')).toBe(`${ar(`${P}.filters.itemIs`)} ITM-00077`);
    // Narrowed all the same for whoever may read neither, and it says so.
    const unread = render(at, none);
    expect(chipOf(unread, 'warehouse')).toBe(ar(`${P}.filters.warehouse`));
    expect(chipOf(unread, 'item')).toBe(ar(`${P}.filters.item`));
  });

  it('are not named by a row kept from another address, nor their records asked for beside one', () => {
    const other = `${PATH}?warehouse=w-2&item=i-9`;
    const seed: Seed = [
      [warehouseKey('w-2'), warehouse({ id: 'w-2' })],
      [itemKey('i-9'), item({ id: 'i-9' })],
    ];
    list.over = { data: pageOf([PAPER]), isPlaceholderData: true };
    const html = render(other, seed, [VIEW, STORES, ITEMS]);
    expect(label()).toBe(ar(`${P}.filters.warehouse`));
    expect(chipOf(html, 'item')).toBe(ar(`${P}.filters.item`));
    // An empty one leaves them to their records, so a name read once is not lost with each filter.
    list.over = { data: pageOf([]), isPlaceholderData: true };
    render(other, seed, [VIEW, STORES, ITEMS]);
    expect(label()).toBe('مخزن القاهرة الرئيسي');
    // The first read is out: no row of it is known to be missing yet.
    list.over = {};
    render(other, seed, [VIEW, STORES, ITEMS]);
    expect(label()).toBe(ar(`${P}.filters.warehouse`));
  });

  it('give a store a chip of its own where the reader may not search the warehouses', () => {
    const html = render(at, [listed(BOTH, [PAPER])]);
    expect(chipOf(html, 'warehouse')).toBe('مخزن القاهرة الرئيسي');
    expect(html).not.toContain(ar('administration.warehouses.picker.noAccess'));
    const chip = vi
      .mocked(LinkChip)
      .mock.calls.map(([props]) => props)
      .findLast((props) => props.of === 'warehouse');
    expect(chip?.clearLabel).toBe(ar('administration.warehouses.picker.clearPick'));
    expect(addressAfter(() => chip?.onClear())).toBe('item=i-1');
    // With no store held, the box says which right it needs.
    const plain = render();
    expect(plain).toContain(ar('administration.warehouses.picker.noAccess'));
    expect(chipOf(plain, 'warehouse')).toBeNull();
  });
});

describe('a row, an empty list and a failed read', () => {
  it('opens the item’s movements in that store, with days of their own where it last moved long ago', () => {
    // The 25th in Cairo, and still the 24th in Greenwich.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T22:30:00.000Z') });
    render();
    table().onRowClick?.(RIBBON);
    expect(navigate).toHaveBeenLastCalledWith(
      '/administration/stock/movements?item=i-3&warehouse=w-2',
    );
    // Thirty days from the 25th start on the 26th of November.
    table().onRowClick?.({ ...PAPER, lastMovementAt: '2026-11-25T10:00:00.000Z' });
    expect(navigate).toHaveBeenLastCalledWith(
      '/administration/stock/movements?item=i-1&warehouse=w-1&from=2026-11-25',
    );
    // One item stands on a row for each store that holds it.
    expect(table().rowKey(PAPER)).not.toBe(table().rowKey({ ...PAPER, warehouseId: 'w-2' }));
  });

  it('opens the item’s card there by its own button, on the same days, and not its movements too (P5.W6b)', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T22:30:00.000Z') });
    const old = { ...PAPER, lastMovementAt: '2024-05-31T22:30:00.000Z' };
    const html = render(PATH, [listed({}, [RIBBON, old])]);
    const words = ar(`${P}.itemCard.title`);
    const buttons = vi
      .mocked(Button)
      .mock.calls.map(([props]) => props)
      .filter((props) => props.title === words);
    // An icon alone says nothing, so each is named by what it opens and of which item.
    expect(buttons.map((props) => props['aria-label'])).toEqual([
      `${words} — شريط طابعة`,
      `${words} — ورق تصوير`,
    ]);
    expect(rowOf(html, 'ITM-00003')[7]).toContain('data-row-actions=');
    const card = '/administration/stock/item-card';
    buttons[0]?.onClick?.({} as never);
    expect(navigate).toHaveBeenLastCalledWith(`${card}?item=i-3&warehouse=w-2`);
    buttons[1]?.onClick?.({} as never);
    const days = 'from=2024-06-01&to=2025-06-01';
    expect(navigate).toHaveBeenLastCalledWith(`${card}?item=i-1&warehouse=w-1&${days}`);
    table().onRowClick?.(old);
    expect(navigate).toHaveBeenLastCalledWith(
      `/administration/stock/movements?item=i-1&warehouse=w-1&${days}`,
    );
    // The press stays with the button: the row around it opens something else.
    const cell = table()
      .columns.find((column) => column.key === 'actions')
      ?.render(PAPER, 0) as ReactModule.ReactElement<{ onClick: (e: unknown) => void }>;
    const stopPropagation = vi.fn();
    cell.props.onClick({ stopPropagation });
    expect(stopPropagation).toHaveBeenCalledOnce();
  });

  it('says there is none yet, that nothing matches, or that none is low', () => {
    const said = (query: string, asked: Record<string, unknown>): string[] => {
      const html = text(render(`${PATH}${query}`, [listed(asked, [])], [VIEW, STORES, ITEMS]));
      return ['none', 'filtered', 'low'].filter((one) => html.includes(ar(`${P}.empty.${one}`)));
    };
    expect(said('', {})).toEqual(['none']);
    for (const [query, asked, sentence] of [
      ['?q=x', { search: 'x' }, 'filtered'],
      ['?warehouse=w-1', { warehouseId: 'w-1' }, 'filtered'],
      ['?category=c-ink', { categoryId: 'c-ink' }, 'filtered'],
      ['?item=i-1', { itemId: 'i-1' }, 'filtered'],
      ['?level=out', { level: 'out' }, 'filtered'],
      ['?level=low', { level: 'low' }, 'low'],
      ['?level=low&warehouse=w-1', { level: 'low', warehouseId: 'w-1' }, 'low'],
      ['?level=low&q=x', { level: 'low', search: 'x' }, 'filtered'],
    ] as const) {
      expect(said(query, asked), query).toEqual([sentence]);
      expect(vi.mocked(FilterBar).mock.lastCall?.[0].hasActiveFilters, query).toBe(true);
    }
    // No pager under a list of none.
    expect(Pagination).not.toHaveBeenCalled();
  });

  it('says none of them over an empty page kept from before, while the next is read', () => {
    list.over = { data: pageOf([]), isLoading: false, isPlaceholderData: true };
    const html = render(`${PATH}?level=low`, []);
    expect(table().loading).toBe(true);
    for (const one of ['none', 'filtered', 'low'])
      expect(text(html), one).not.toContain(ar(`${P}.empty.${one}`));
    // A page with rows stays on the screen.
    list.over = { data: pageOf([PAPER]), isLoading: false, isPlaceholderData: true };
    render(`${PATH}?level=low`, []);
    expect(table().loading).toBe(false);
  });

  it('goes back to the last page there is from one past it, replaced in the address', () => {
    expectWayBack({
      read: vi.mocked(useStockBalances),
      draw: (query) => render(`${PATH}${query}`, []),
      kept: 'level=low',
      goTo,
    });
  });

  it('stays there, and calls the stock empty, only once this page’s own answer is in', () => {
    expectOwnAnswerFirst({
      read: vi.mocked(useStockBalances),
      draw: (page) => render(`${PATH}?page=${page}`, []),
      row: PAPER,
    });
  });

  it('says a failed read in the table, with a retry, and never that the stock is empty', () => {
    const refetch = vi.fn();
    list.over = { refetch };
    const failed = render(PATH, [], [VIEW], [stockBalanceListKey(FIRST_PAGE)]);
    expect(failed).toContain(ar('common.retry'));
    table().onRetry?.();
    expect(refetch).toHaveBeenCalledOnce();
    // Nor while the first read is out.
    for (const html of [failed, render(PATH, [])])
      expect(text(html)).not.toContain(ar(`${P}.empty.none`));
  });
});

describe('the file (P5.W6a)', () => {
  const EXPORT = 'administrationStock.export';
  const words = `${ar('administration.rfqs.comparison.export')}</`;
  const exportFile = vi.mocked(stockApi.exportStockBalances);
  const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
  const button = () =>
    vi
      .mocked(Button)
      .mock.calls.map(([props]) => props)
      .findLast((props) => 'data-stock-export' in props);
  const press = (): void => button()?.onClick?.({} as never);

  beforeEach(() => void exportFile.mockReset());

  it('is offered to who holds its key, after all that opens beside this list, and of an empty one too', () => {
    expect(render()).not.toContain(words);
    const html = render(undefined, undefined, [VIEW, EXPORT]);
    const inOrder = [
      ar(`${P}.movements.title`),
      ar('administration.openingBalances.title'),
      ar(`${P}.warehouseCard.title`),
      ar(`${P}.integrity.title`),
    ].map((opens) => html.indexOf(`${opens}</`));
    expect(inOrder).not.toContain(-1);
    expect([...inOrder, html.indexOf(words)]).toEqual(
      [...inOrder, html.indexOf(words)].sort((a, b) => a - b),
    );
    // What the file holds of prices is its reader's keys to say, and no words of this page's.
    expect(html).not.toMatch(/سعر|أسعار/u);
    expect(render(PATH, [listed({}, [])], [VIEW, EXPORT])).toContain(words);
    expect(button()?.disabled).toBeUndefined();
  });

  it('is of every balance the list’s filters find: the five of them, and never its page', () => {
    exportFile.mockResolvedValue();
    render(
      `${PATH}?q=ورق&warehouse=w-1&category=c-1&item=i-1&level=low&page=2&size=50`,
      [],
      [VIEW, EXPORT, STORES, ITEMS],
    );
    press();
    // The API refuses a page here: the query is strict.
    expect(exportFile).toHaveBeenCalledExactlyOnceWith({
      search: 'ورق',
      warehouseId: 'w-1',
      categoryId: 'c-1',
      itemId: 'i-1',
      level: 'low',
    });
    // A category the reader may not see is narrowed by in neither, and what the address has not is not sent.
    render(`${PATH}?category=c-1`, [], [VIEW, EXPORT]);
    press();
    expect(exportFile).toHaveBeenLastCalledWith({});
  });

  it('is waited for, and says nothing once it came', async () => {
    let written: () => void = () => undefined;
    exportFile.mockImplementation(() => new Promise<void>((resolve) => (written = resolve)));
    const draw = (): string => render(undefined, undefined, [VIEW, EXPORT]);
    draw();
    expect(button()?.loading).toBe(false);
    press();
    draw();
    expect(button()?.loading).toBe(true);
    written();
    await vi.waitFor(() => expect(state.exporting).toBe(false));
    expect(failed).not.toHaveBeenCalled();
  });

  it('says that none was written, and why, and may be asked for again', async () => {
    const refusal = new ApiError(ErrorCodes.FORBIDDEN, 'server english', 403);
    exportFile.mockRejectedValue(refusal);
    render(undefined, undefined, [VIEW, EXPORT]);
    press();
    await vi.waitFor(() =>
      expect(failed).toHaveBeenCalledExactlyOnceWith(
        ar(`${P}.exportFailed`),
        errorMessage(refusal, 'ar'),
      ),
    );
    expect(state.exporting).toBe(false);
  });
});
