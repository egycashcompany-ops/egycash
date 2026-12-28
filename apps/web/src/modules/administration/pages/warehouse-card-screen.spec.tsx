// A store's card, proven against what it renders (P5 plan §7.13, §9.4): the store asked for first, with
// nothing asked of the server before it; its seven columns, where nothing is a 0 and no cost is said; the
// days, both of them always, and as many as one read takes; the category for whoever may read the catalog;
// each choice sent to the server and written into the address; an item's row, which opens that item's card
// on the same store and days; what is said where nothing moved, where the days are refused and where the
// server found nothing; the store's name by whatever can say it; and the paper and the file.
//
// The suite runs in node with no DOM, so nothing is pressed in a page: the controls are watched, and a
// case runs what a press on one would run and reads where it takes the address.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as RouterModule from 'react-router-dom';
import type * as LastPageModule from '../../../shared/lib/useBackToLastPage';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as DataTableModule from '../../../shared/ui/DataTable';
import type * as FilterBarModule from '../../../shared/ui/FilterBar';
import type * as PaginationModule from '../../../shared/ui/Pagination';
import type * as CatalogSelectModule from '../components/CatalogSelect';
import type * as DayBoxModule from '../components/DayBox';
import type * as LinkChipModule from '../components/LinkChip';
import type * as ReferencePickerModule from '../components/ReferencePicker';
import type * as ReportsQueriesModule from '../api/reports-queries';
import type * as ReportsApiModule from '../api/reports-api';
import {
  ErrorCodes,
  type AdministrationWarehouseCardDto,
  type AdministrationWarehouseCardRowDto,
  type Locale,
} from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { openPrintWindow, writePrintWindow } from '../../../shared/lib/print-window';
import { Button } from '../../../shared/ui/Button';
import { DataTable, type DataTableProps } from '../../../shared/ui/DataTable';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { Pagination } from '../../../shared/ui/Pagination';
import { toast } from '../../../shared/ui/toast/toast-store';
import { warehouseCardKey, warehouseKey } from '../api/administration-keys';
import {
  CardChangedError,
  exportWarehouseCard,
  readCategory,
  readWholeWarehouseCard,
} from '../api/reports-api';
import { useWarehouseCard } from '../api/reports-queries';
import { useWarehouseFilterSearch } from '../api/warehouses-queries';
import { CATEGORY_READ_KEYS, CatalogSelect } from '../components/CatalogSelect';
import { DayBox } from '../components/DayBox';
import { LinkChip } from '../components/LinkChip';
import { ReferencePicker } from '../components/ReferencePicker';
import { expectOwnAnswerFirst, expectWayBack } from '../last-page-fixtures';
import {
  ar,
  category,
  headings,
  renderScreen,
  rowOf,
  storeOver,
  text,
  warehouse,
  withBranchChosen,
} from '../screen-fixtures';
import { cardPage, warehouseCard, warehouseCardRow } from '../stock-fixtures';
import { WarehouseCardPage } from './WarehouseCardPage';

const goTo = vi.hoisted(() =>
  vi.fn<(sp: URLSearchParams, options?: { replace: boolean }) => void>(),
);
const navigate = vi.hoisted(() => vi.fn<(to: string) => void>());
/** What is kept from one drawing to the next: the store's pick, and the two buttons that wait. */
const held = vi.hoisted(() => ({ pick: undefined as unknown, exporting: false, printing: false }));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      if (initial === false) {
        const { stack = '' } = new Error();
        if (/\n\s+at usePaperPrint /u.test(stack))
          return [held.printing, (next: boolean) => void (held.printing = next)];
        if (/\n\s+at WarehouseCardPage /u.test(stack))
          return [held.exporting, (next: boolean) => void (held.exporting = next)];
      }
      // The pick is the one state of the page that starts as an object.
      return typeof initial === 'object' && initial !== null
        ? [held.pick ?? initial, (next: unknown) => void (held.pick = next)]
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
vi.mock('../../../shared/lib/print-window', () => ({
  openPrintWindow: vi.fn(),
  writePrintWindow: vi.fn(),
}));
vi.mock('../../../shared/lib/useBackToLastPage', async (importOriginal) => {
  const actual = await importOriginal<typeof LastPageModule>();
  return { ...actual, useBackToLastPage: vi.fn(actual.useBackToLastPage) };
});
vi.mock('../api/reports-api', async (importOriginal) => ({
  ...(await importOriginal<typeof ReportsApiModule>()),
  exportWarehouseCard: vi.fn(),
  readCategory: vi.fn(),
  readWholeWarehouseCard: vi.fn(),
}));
vi.mock('../api/reports-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof ReportsQueriesModule>();
  return { ...actual, useWarehouseCard: vi.fn(actual.useWarehouseCard) };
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
vi.mock('../../../shared/ui/Pagination', async (importOriginal) => {
  const actual = await importOriginal<typeof PaginationModule>();
  return { ...actual, Pagination: vi.fn(actual.Pagination) };
});
vi.mock('../components/CatalogSelect', async (importOriginal) => {
  const actual = await importOriginal<typeof CatalogSelectModule>();
  return { ...actual, CatalogSelect: vi.fn(actual.CatalogSelect) };
});
vi.mock('../components/DayBox', async (importOriginal) => {
  const actual = await importOriginal<typeof DayBoxModule>();
  return { ...actual, DayBox: vi.fn(actual.DayBox) };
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
const SOURCE = readFileSync(join(HERE, 'WarehouseCardPage.tsx'), 'utf8');

const VIEW = 'administrationStock.view';
const EXPORT = 'administrationStock.export';
const WAREHOUSES = 'administrationWarehouse.view';
const CATEGORIES = 'administrationItem.view';
const MAY = [VIEW, WAREHOUSES, CATEGORIES];
const P = 'administration.stock';
const M = `${P}.movements`;
const C = `${P}.warehouseCard`;
const PATH = '/administration/stock/warehouse-card';

/** Past midnight in Cairo, and still the day before by the server's clock. */
const NOW = '2026-12-20T22:30:00.000Z';
const OPENS_ON = { from: '2026-11-22', to: '2026-12-21' };
const FIRST_PAGE = { page: 1, pageSize: 25 };
const STORE = '?warehouse=w-1';

const said = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) });
});
afterAll(() => void vi.useRealTimers());
beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(held, { pick: undefined, exporting: false, printing: false });
});

type Seed = readonly (readonly [readonly unknown[], unknown])[];
const cardKey = (asked: object = {}): readonly unknown[] =>
  warehouseCardKey({ ...FIRST_PAGE, warehouseId: 'w-1', ...OPENS_ON, ...asked });

const render = (
  query = STORE,
  seed: Seed = [[cardKey(), cardPage(warehouseCard())]],
  {
    keys = [VIEW],
    ...more
  }: Partial<Omit<Parameters<typeof renderScreen>[0], 'element' | 'path' | 'route' | 'seed'>> = {},
): string =>
  renderScreen({
    element: <WarehouseCardPage />,
    route: PATH,
    path: `${PATH}${query}`,
    keys,
    seed,
    failure: new ApiError(ErrorCodes.INTERNAL, 'x', 500),
    ...more,
  });
const lastAsked = () => vi.mocked(useWarehouseCard).mock.lastCall;

const last = <Props,>(
  calls: readonly (readonly [Props, ...unknown[]])[],
  is: (props: Props) => boolean = () => true,
) => calls.map(([props]) => props).findLast(is);
/** React calls a component once more, with nothing, to name it in the first warning of a file. */
const table = (): DataTableProps<AdministrationWarehouseCardRowDto> =>
  last(
    vi.mocked(DataTable).mock.calls,
    (props) => (props as unknown) !== undefined,
  ) as unknown as DataTableProps<AdministrationWarehouseCardRowDto>;
const day = (name: 'from' | 'to') =>
  last(vi.mocked(DayBox).mock.calls, (props) => props.label === ar(`${M}.filters.${name}`));
const picker = () => last(vi.mocked(ReferencePicker).mock.calls);
const chip = () => last(vi.mocked(LinkChip).mock.calls);
const button = (of: 'export' | 'print') =>
  last(vi.mocked(Button).mock.calls, (props) => `data-warehouse-card-${of}` in props);
const addressAfter = (press: () => void): string => {
  goTo.mockClear();
  press();
  expect(goTo).toHaveBeenCalledOnce();
  return decodeURIComponent(String(goTo.mock.lastCall?.[0]));
};

const SEVEN = [
  `${P}.columns.itemCode`,
  `${P}.columns.item`,
  `${P}.columns.unit`,
  `${C}.opening`,
  `${M}.columns.in`,
  `${M}.columns.out`,
  `${C}.closing`,
].map((key) => ar(key));

describe('a store’s card', () => {
  it('wears the module’s board frame under the stock’s own crumb, and what its balances leave out', () => {
    const html = render();
    expect(html).toMatch(new RegExp(`<h1[^>]*>${ar(`${C}.title`)}</h1>`, 'u'));
    expect(html).toContain('href="/administration"');
    expect(html).toMatch(
      new RegExp(`href="/administration/stock"[^>]*>${ar('administration.nav.stock')}<`, 'u'),
    );
    const note = html.indexOf(`>${ar(`${P}.issuedOnPaper`)}</p>`);
    expect(note).toBeGreaterThan(html.indexOf('</h1>'));
    expect(note).toBeLessThan(html.indexOf('data-link-chip'));
    for (const part of [
      '<PageContainer fullHeight>',
      '<div className={BOARD_FRAME}>',
      '<div className={BOARD_TABLE_FILL_LOW}>',
    ])
      expect(SOURCE).toContain(part);
    expect(table().stickyHead).toBe(true);
  });

  it('asks for the store first, and nothing of the server before it, with no paper or file to offer', () => {
    for (const query of ['', '?category=c-ink', '?from=2026-12-10&to=2026-12-01']) {
      const html = render(query, [], { keys: [...MAY, EXPORT] });
      expect(text(html), query).toContain(ar(`${C}.pickFirst`));
      expect(lastAsked()?.[1], query).toBe(false);
      expect(DataTable, query).not.toHaveBeenCalled();
      expect([button('print'), button('export')], query).toEqual([undefined, undefined]);
      expect(html, query).not.toContain('role="alert"');
    }
  });

  it('shows its seven columns in order, a 0 where nothing moved, and a dash for a unit that is not there', () => {
    const unnamed = warehouseCardRow({ itemId: 'i-3', itemCode: 'ITM-00003', unitName: null });
    const card = warehouseCard({
      rows: [
        warehouseCardRow({ openingQty: 1200, closingQty: 1223 }),
        ...warehouseCard().rows.slice(1),
        unnamed,
      ],
    });
    const html = render(STORE, [[cardKey(), cardPage(card)]]);
    expect(headings(html)).toEqual(SEVEN);
    const cells = rowOf(html, 'ITM-00001');
    expect(cells[0]).toMatch(/^<span class="[^"]*font-mono[^"]*" dir="ltr">ITM-00001<\/span>$/u);
    expect(cells.map(text)).toEqual([
      'ITM-00001',
      'ورق تصوير',
      'رزمة',
      '1,200',
      '30',
      '7',
      '1,223',
    ]);
    // One that moved before these days alone keeps what it held, with nothing in and nothing out.
    expect(rowOf(html, 'ITM-00002').map(text).slice(3)).toEqual(['6', '0', '0', '6']);
    expect(rowOf(html, 'ITM-00003').map(text)[2]).toBe('—');
    for (const column of table().columns.slice(-4)) expect(column.align).toBe('end');
    // The file has the category and the kinds; no reader is told a cost.
    for (const absent of [
      ar(`${M}.columns.unitCost`),
      ar('administration.items.columns.category'),
      'أدوات مكتبية',
      ar(`${P}.kind.writeOff`),
    ])
      expect(text(html)).not.toContain(absent);
  });

  it('says over the table which store it is of, by its code and its branch: two may share a name', () => {
    expect(storeOver(render())).toEqual(['مخزن القاهرة الرئيسي', 'CAI-01', '— القاهرة']);
    const { warehouse: store } = warehouseCard();
    const unnamed = warehouseCard({ rows: [], warehouse: { ...store, branchName: null } });
    const html = render(STORE, [[cardKey(), cardPage(unnamed)]]);
    expect(storeOver(html)).toEqual(['مخزن القاهرة الرئيسي', 'CAI-01']);
    // By the answer alone, so while a card is on its way none is named.
    expect(render(STORE, [])).not.toContain('data-card-warehouse');
  });

  it('opens the card of a row’s item, on the same store and the same days', () => {
    render();
    table().onRowClick?.(warehouseCardRow());
    expect(navigate).toHaveBeenLastCalledWith(
      '/administration/stock/item-card?item=i-1&warehouse=w-1',
    );
    render(`${STORE}&from=2026-10-01&to=2026-12-10`, []);
    table().onRowClick?.(warehouseCardRow({ itemId: 'i-2' }));
    expect(navigate).toHaveBeenLastCalledWith(
      '/administration/stock/item-card?item=i-2&warehouse=w-1&from=2026-10-01&to=2026-12-10',
    );
    expect(table().rowKey(warehouseCardRow())).toBe('i-1');
  });

  it('says of an empty card that nothing had moved by the end of the days, or nothing of the category', () => {
    const none = cardPage(warehouseCard({ rows: [] }));
    expect(text(render(STORE, [[cardKey(), none]]))).toContain(ar(`${C}.empty`));
    const narrowed = text(
      render(`${STORE}&category=c-ink`, [[cardKey({ categoryId: 'c-ink' }), none]], { keys: MAY }),
    );
    expect(narrowed).toContain(ar(`${C}.emptyCategory`));
    expect(narrowed).not.toContain(ar(`${C}.empty`));
    expect(Pagination).not.toHaveBeenCalled();
  });
});

describe('its days', () => {
  it('open on the last thirty of Cairo, both told to the server and shown in the boxes', () => {
    render();
    expect(lastAsked()).toEqual([{ ...FIRST_PAGE, warehouseId: 'w-1', ...OPENS_ON }, true]);
    expect([day('from')?.value, day('to')?.value]).toEqual([OPENS_ON.from, OPENS_ON.to]);
    expect([day('from')?.max, day('to')?.min]).toEqual([OPENS_ON.to, OPENS_ON.from]);
    // The store is no filter of its own card.
    expect(vi.mocked(FilterBar).mock.lastCall?.[0].hasActiveFilters).toBe(false);
    // Neither may be left out: the item card's open start is no day here.
    render(`${STORE}&from=start`, []);
    expect(lastAsked()?.[0]).toMatchObject(OPENS_ON);
    render(`${STORE}&from=2026-12-01`, []);
    expect(vi.mocked(FilterBar).mock.lastCall?.[0].hasActiveFilters).toBe(true);
  });

  it('are written into the address only where a visit would not open on them', () => {
    render();
    const at = 'warehouse=w-1';
    for (const [press, address] of [
      [() => day('from')?.onPick('2026-10-01'), `${at}&from=2026-10-01`],
      [() => day('from')?.onPick(OPENS_ON.from), at],
      [() => day('to')?.onPick('2026-12-10'), `${at}&to=2026-12-10`],
      [() => day('to')?.onPick(OPENS_ON.to), at],
    ] as const)
      expect(addressAfter(press)).toBe(address);
    render(`${STORE}&from=2026-10-01&to=2026-12-10`, []);
    expect(addressAfter(() => day('from')?.onPick(''))).toBe(`${at}&to=2026-12-10`);
    expect(addressAfter(() => day('to')?.onPick(''))).toBe(`${at}&from=2026-10-01`);
  });

  it('that the server would refuse are refused in words, with nothing asked and nothing to print or write', () => {
    for (const [query, words] of [
      [`${STORE}&from=2026-12-10&to=2026-12-01`, ar(`${M}.rangeOrder`)],
      // One day more than a read takes, though one store's card of an item may be of any length.
      [`${STORE}&from=2025-12-20`, ar(`${M}.rangeTooLong`, { max: '366' })],
    ] as const) {
      const html = render(query, [], { keys: [...MAY, EXPORT] });
      expect(html, query).toMatch(/<p role="alert"[^>]*>/u);
      expect(text(html), query).toContain(words);
      expect(lastAsked()?.[1], query).toBe(false);
      expect(DataTable, query).not.toHaveBeenCalled();
      for (const of of ['print', 'export'] as const)
        expect(button(of), query).toMatchObject({ disabled: true, title: words });
    }
    render(`${STORE}&from=2025-12-21`, [], { keys: [...MAY, EXPORT] });
    expect(lastAsked()?.[1]).toBe(true);
    expect(button('print')?.disabled).toBeUndefined();
  });
});

describe('what it is asked for', () => {
  it('is kept across visits but for the days and the page', () => {
    expect(SOURCE).toContain(
      "const REMEMBERED_FILTERS = ['warehouse', 'category', 'size'] as const;",
    );
    expect(SOURCE).toContain('useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);');
  });

  it('changes the address, from its first page again, and a page or its size alone', () => {
    const at = 'warehouse=w-1&category=c-ink&from=2026-12-01&to=2026-12-10';
    const days = 'from=2026-12-01&to=2026-12-10&size=50';
    const asked = {
      categoryId: 'c-ink',
      from: '2026-12-01',
      to: '2026-12-10',
      page: 2,
      pageSize: 50,
    };
    render(`?${at}&page=2&size=50`, [[cardKey(asked), cardPage(warehouseCard(), 120, 2)]], {
      keys: MAY,
    });
    expect(lastAsked()).toEqual([{ warehouseId: 'w-1', ...asked }, true]);
    const pages = vi.mocked(Pagination).mock.lastCall?.[0];
    const box = last(vi.mocked(CatalogSelect).mock.calls);
    expect(box).toMatchObject({ kind: 'category', mode: 'filter', value: 'c-ink' });
    for (const [press, address] of [
      [
        () => picker()?.onChange('w-9', 'x', warehouse({ id: 'w-9' })),
        `warehouse=w-9&category=c-ink&${days}`,
      ],
      [() => picker()?.onChange('', ''), `category=c-ink&${days}`],
      [() => box?.onChange('c-paper'), `warehouse=w-1&category=c-paper&${days}`],
      [() => box?.onChange(''), `warehouse=w-1&${days}`],
      // The store stays: without it there is no card.
      [() => vi.mocked(FilterBar).mock.lastCall?.[0].onClear?.(), 'warehouse=w-1&size=50'],
      [() => pages?.onPageChange(3), `${at}&page=3&size=50`],
      [() => pages?.onPageSizeChange?.(100), `${at}&size=100`],
    ] as const)
      expect(addressAfter(press)).toBe(address);
  });

  it('is narrowed by a category for a reader of the catalog, by whichever key, and for no other', () => {
    for (const key of CATEGORY_READ_KEYS) {
      vi.mocked(CatalogSelect).mockClear();
      render(`${STORE}&category=c-ink`, [], { keys: [VIEW, key] });
      expect(CatalogSelect, key).toHaveBeenCalled();
      expect(lastAsked()?.[0], key).toHaveProperty('categoryId', 'c-ink');
      expect(vi.mocked(FilterBar).mock.lastCall?.[0].hasActiveFilters, key).toBe(true);
    }
    vi.mocked(CatalogSelect).mockClear();
    // One that an address holds is not sent: nothing on the page would say it.
    render(`${STORE}&category=c-ink`, [], { keys: [VIEW, WAREHOUSES] });
    expect(CatalogSelect).not.toHaveBeenCalled();
    expect(lastAsked()?.[0]).not.toHaveProperty('categoryId');
    expect(vi.mocked(FilterBar).mock.lastCall?.[0].hasActiveFilters).toBe(false);
  });

  it('is of a store searched for among the retired too, or refused in words, or a chip taken off alone', () => {
    render(STORE, undefined, { keys: MAY });
    expect(picker()).toMatchObject({ value: 'w-1', allowed: true, inBar: true });
    expect(picker()?.useSearch).toBe(useWarehouseFilterSearch);
    expect(picker()?.searchLabel).toBe(ar(`${P}.columns.warehouse`));
    expect(LinkChip).not.toHaveBeenCalled();
    vi.mocked(ReferencePicker).mockClear();
    render(`${STORE}&from=2026-12-01`, [
      [cardKey({ from: '2026-12-01' }), cardPage(warehouseCard())],
    ]);
    expect(ReferencePicker).not.toHaveBeenCalled();
    expect(chip()).toMatchObject({ of: 'warehouse', label: 'مخزن القاهرة الرئيسي' });
    expect(addressAfter(() => chip()?.onClear())).toBe('from=2026-12-01');
    expect(text(render('', []))).toContain(ar('administration.warehouses.picker.noAccess'));
  });

  it('is named by the pick, else by the answer, else by its record, which no card on its way needs', () => {
    const unnamed = ar(`${P}.filters.warehouse`);
    const record: Seed = [
      [warehouseKey('w-1'), warehouse({ name: { ar: 'مخزن بسجله', en: 'X' } })],
    ];
    render(STORE, [[cardKey(), cardPage(warehouseCard())], ...record], { keys: MAY });
    expect(picker()?.valueLabel).toBe('مخزن القاهرة الرئيسي');
    render(STORE, record, { keys: MAY });
    expect(picker()?.valueLabel).toBe(unnamed);
    // No card is to come: the days are refused, or the read failed.
    render(`${STORE}&from=2026-12-20&to=2026-12-01`, record, { keys: MAY });
    expect(picker()?.valueLabel).toBe('مخزن بسجله');
    render(STORE, record, { keys: MAY, failing: [cardKey()] });
    expect(picker()?.valueLabel).toBe('مخزن بسجله');
    // A pick says its name before any answer, and the address says its own after going back.
    picker()?.onChange('w-9', 'x', warehouse({ id: 'w-9', name: { ar: 'مخزن طنطا', en: 'X' } }));
    render('?warehouse=w-9', [], { keys: MAY });
    expect(picker()?.valueLabel).toBe('مخزن طنطا');
    render(STORE, [], { keys: MAY });
    expect(picker()?.valueLabel).toBe(unnamed);
  });
});

describe('a page past the last, and an answer still to come', () => {
  const answer = (rows: unknown[], totalItems?: number) =>
    cardPage(warehouseCard({ rows: rows as AdministrationWarehouseCardRowDto[] }), totalItems);

  it('goes back to the last page there is, replaced in the address', () => {
    expectWayBack({
      read: vi.mocked(useWarehouseCard),
      draw: (query) => render(query, []),
      kept: 'warehouse=w-1',
      goTo,
      answer,
    });
  });

  it('says that nothing moved, and stays there, only once this page’s own answer is in', () => {
    expectOwnAnswerFirst({
      read: vi.mocked(useWarehouseCard),
      draw: (page) => render(`${STORE}&page=${String(page)}`, []),
      row: warehouseCardRow(),
      answer,
    });
  });

  it('is read as a skeleton, with no pager', () => {
    const html = render(STORE, []);
    expect(table()).toMatchObject({ loading: true, rows: [] });
    expect(html).toContain('animate-pulse');
    expect(Pagination).not.toHaveBeenCalled();
  });
});

describe('a card that could not be read', () => {
  it('says so in the table, with a retry, and in the words of a read too long', () => {
    const html = text(render(STORE, [], { failing: [cardKey()] }));
    expect(html).toContain(ar('common.error.title'));
    expect(html).toContain(ar('common.retry'));
    expect(table().rows).toEqual([]);
    const long = new ApiError(ErrorCodes.QUERY_TIMEOUT, 'x', 503);
    expect(text(render(STORE, [], { failing: [cardKey()], failure: long }))).toContain(
      errorMessage(long, 'ar'),
    );
  });

  it('says that the store was not found, and where another branch’s may be', () => {
    const missing = new ApiError(ErrorCodes.NOT_FOUND, 'x', 404, undefined, 'req-7');
    const other = ar('administration.refusals.otherBranch');
    const read = (): string => text(render(STORE, [], { failing: [cardKey()], failure: missing }));
    const plain = read();
    expect(plain).toContain(ar(`${C}.notFound`));
    expect(plain).toContain(ar('common.retry'));
    expect(plain).not.toContain(other);
    expect(plain).not.toContain(errorMessage(missing, 'ar'));
    expect(DataTable).not.toHaveBeenCalled();
    expect(withBranchChosen(read)).toContain(`${ar(`${C}.notFound`)} ${other}`);
  });
});

describe('its file', () => {
  const run = async (): Promise<void> => {
    button('export')?.onClick?.({} as never);
    await vi.waitFor(() => expect(held.exporting).toBe(false));
  };

  it('is offered to who holds its key alone, and asks for the card without its page, named by no card yet', async () => {
    render();
    expect(button('export')).toBeUndefined();
    expect(button('print')).toBeDefined();
    vi.mocked(exportWarehouseCard).mockResolvedValue(undefined);
    for (const [query, question] of [
      [`${STORE}&page=2&size=50`, { warehouseId: 'w-1', ...OPENS_ON }],
      [
        `${STORE}&category=c-ink&from=2026-12-01`,
        { warehouseId: 'w-1', categoryId: 'c-ink', from: '2026-12-01', to: OPENS_ON.to },
      ],
      [`${STORE}&to=2026-12-10`, { warehouseId: 'w-1', from: OPENS_ON.from, to: '2026-12-10' }],
    ] as const) {
      render(query, [], { keys: [...MAY, EXPORT] });
      await run();
      expect(vi.mocked(exportWarehouseCard).mock.lastCall, query).toEqual([question, undefined]);
    }
  });

  it('is named by the store whose card came, and never by another’s', async () => {
    vi.mocked(exportWarehouseCard).mockResolvedValue(undefined);
    for (const [warehouseId, code] of [
      ['w-1', 'CAI-01'],
      // Its own card is still on its way.
      ['w-2', undefined],
    ] as const) {
      render(`?warehouse=${warehouseId}`, undefined, { keys: [VIEW, EXPORT] });
      await run();
      expect(vi.mocked(exportWarehouseCard).mock.lastCall).toEqual([
        { warehouseId, ...OPENS_ON },
        code,
      ]);
    }
  });

  it('is waited for alone, and says why none was written', async () => {
    const lost = new ApiError(ErrorCodes.QUERY_TIMEOUT, 'x', 503);
    vi.mocked(exportWarehouseCard).mockRejectedValueOnce(lost);
    render(STORE, undefined, { keys: [VIEW, EXPORT] });
    button('export')?.onClick?.({} as never);
    expect(held.exporting).toBe(true);
    render(STORE, undefined, { keys: [VIEW, EXPORT] });
    expect([button('export')?.loading, button('print')?.loading]).toEqual([true, false]);
    await vi.waitFor(() => expect(held.exporting).toBe(false));
    expect(said).toHaveBeenCalledExactlyOnceWith(ar(`${C}.exportFailed`), errorMessage(lost, 'ar'));
  });
});

describe('its paper', () => {
  const whole = vi.mocked(readWholeWarehouseCard);
  const tab = () => ({ close: vi.fn(), closed: false }) as unknown as Window;
  const written = (): string => vi.mocked(writePrintWindow).mock.lastCall?.[1] ?? '';
  /** Prints what the page holds now, in the language it is read in, and answers the tab. */
  const print = async (
    opened: Window | null = tab(),
    locale: Locale = 'ar',
  ): Promise<Window | null> => {
    vi.mocked(openPrintWindow).mockReturnValue(opened);
    button('print')?.onClick?.({} as never);
    // Inside the click, before anything is awaited.
    expect(openPrintWindow).toHaveBeenLastCalledWith(translate(locale, 'common.loading'));
    await vi.waitFor(() => expect(held.printing).toBe(false));
    return opened;
  };

  it('is read whole by the page’s question, whatever page of it is open, and names its own branch', async () => {
    whole.mockResolvedValue(warehouseCard());
    const open = warehouseCard({ rows: [warehouseCardRow({ itemCode: 'ITM-00051' })] });
    const html = render(`${STORE}&page=2&size=50`, [
      [cardKey({ page: 2, pageSize: 50 }), cardPage(open, 51, 2)],
    ]);
    expect(html).toContain('ITM-00051');
    await print();
    expect(whole).toHaveBeenCalledExactlyOnceWith({ warehouseId: 'w-1', ...OPENS_ON });
    expect(text(written())).toContain('مخزن القاهرة الرئيسي (CAI-01) · الفرع: القاهرة · من تاريخ');
    expect(written()).toContain('size: A4 landscape');
    // The rows are the whole card's, and not those that the page had drawn.
    expect(written()).toContain('ITM-00002');
    expect(written()).not.toContain('ITM-00051');
    expect(readCategory).not.toHaveBeenCalled();
    expect(said).not.toHaveBeenCalled();
  });

  it('is of the days that the page asks for, and not of those it opens on', async () => {
    whole.mockResolvedValue(warehouseCard());
    render(`${STORE}&from=2026-10-01&to=2026-12-10`, []);
    await print();
    expect(whole).toHaveBeenCalledExactlyOnceWith({
      warehouseId: 'w-1',
      from: '2026-10-01',
      to: '2026-12-10',
    });
  });

  it('says the category it was narrowed to by the catalog’s name, which no row says for sure', async () => {
    whole.mockResolvedValue(warehouseCard());
    vi.mocked(readCategory).mockResolvedValue(
      category({
        id: 'c-laser',
        name: { ar: 'حبر ليزر', en: 'Laser toner' },
        parentId: 'c-ink',
        parentName: { ar: 'الأحبار', en: 'Inks' },
      }),
    );
    // In Arabic from a page read in English too, as the rest of the paper.
    render(`${STORE}&category=c-laser`, [], { keys: MAY, locale: 'en' });
    await print(tab(), 'en');
    expect(readCategory).toHaveBeenCalledExactlyOnceWith('c-laser');
    expect(whole).toHaveBeenCalledExactlyOnceWith({
      warehouseId: 'w-1',
      categoryId: 'c-laser',
      ...OPENS_ON,
    });
    expect(text(written())).toContain(' · التصنيف: الأحبار — حبر ليزر · ');
  });

  it('is waited for alone', async () => {
    let answer: (card: AdministrationWarehouseCardDto) => void = () => undefined;
    whole.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(STORE, undefined, { keys: [VIEW, EXPORT] });
    vi.mocked(openPrintWindow).mockReturnValue(tab());
    button('print')?.onClick?.({} as never);
    expect(held.printing).toBe(true);
    render(STORE, undefined, { keys: [VIEW, EXPORT] });
    expect([button('print')?.loading, button('export')?.loading]).toEqual([true, false]);
    answer(warehouseCard());
    await vi.waitFor(() => expect(held.printing).toBe(false));
  });

  it('that could not be read whole closes its tab and says why, and the page is read again', async () => {
    const refused = new ApiError(ErrorCodes.FORBIDDEN, 'x', 403);
    const failed = ar('administration.rfqs.paper.failed');
    for (const [error, words] of [
      [refused, errorMessage(refused, 'ar')],
      [new CardChangedError(), ar(`${P}.cardChanged`)],
    ] as const) {
      whole.mockRejectedValueOnce(error);
      const refetch = vi.fn();
      vi.mocked(useWarehouseCard).mockReturnValueOnce({ isLoading: true, refetch } as never);
      render();
      const opened = await print();
      expect(opened?.close).toHaveBeenCalledOnce();
      expect(said).toHaveBeenLastCalledWith(failed, words);
      expect(refetch).toHaveBeenCalledOnce();
    }
    // A paper that cannot name the category it was narrowed to is none.
    whole.mockResolvedValue(warehouseCard());
    vi.mocked(readCategory).mockRejectedValueOnce(refused);
    render(`${STORE}&category=c-ink`, [], { keys: MAY });
    const opened = await print();
    expect(opened?.close).toHaveBeenCalledOnce();
    expect(said).toHaveBeenLastCalledWith(failed, errorMessage(refused, 'ar'));
    expect(writePrintWindow).not.toHaveBeenCalled();
  });

  it('that the browser blocked is said so, and nothing is read for it', async () => {
    render();
    await print(null);
    expect(whole).not.toHaveBeenCalled();
    expect(said).toHaveBeenCalledExactlyOnceWith(
      ar('administration.rfqs.paper.failed'),
      ar('administration.rfqs.paper.popupBlocked'),
    );
  });
});
