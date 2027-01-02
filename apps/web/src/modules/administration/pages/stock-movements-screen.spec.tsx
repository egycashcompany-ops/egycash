// The movements of the stock, proven against what they render (P5 plan §9.4): a visit opens on the last
// thirty days, told to the server and shown in the boxes and not written into the address; the ten
// columns in order, and a unit's cost among them only where a row carries one; what went in and what
// went out each in its own column; a document's number a link only where it opens; a period the server
// would refuse said in words, with nothing asked and nothing kept from before; one item's totals, by
// kind, as the server counted them; each filter sent to the server and written into the address; the item's
// card, opened from here on the same item, store and days (P5.W6b); and the file, for who holds its key,
// under the filters and the period the list was asked with (P5.W6a).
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
import type * as MultiSelectModule from '../../../shared/ui/MultiSelect';
import type * as PaginationModule from '../../../shared/ui/Pagination';
import type * as SearchInputModule from '../../../shared/ui/SearchInput';
import type * as StatStripModule from '../../../shared/ui/StatStrip';
import type * as FormModule from '../../../shared/ui/form';
import type * as StockQueriesModule from '../api/stock-queries';
import type * as ReferencePickerModule from '../components/ReferencePicker';
import {
  ADMINISTRATION_STOCK_MOVEMENT_KINDS,
  ErrorCodes,
  type AdministrationStockMovementDto,
} from '@ecms/contracts';
import { directoryKey } from '../../../platform/directory';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatBusinessDateTime, formatMoney } from '../../../shared/lib/format';
import { Button } from '../../../shared/ui/Button';
import { DataTable, type DataTableProps } from '../../../shared/ui/DataTable';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { Pagination } from '../../../shared/ui/Pagination';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { StatStrip } from '../../../shared/ui/StatStrip';
import { Input } from '../../../shared/ui/form';
import { toast } from '../../../shared/ui/toast/toast-store';
import { itemKey, stockMovementListKey, warehouseKey } from '../api/administration-keys';
import { useStockedItemSearch } from '../api/catalog-queries';
import * as stockApi from '../api/stock-api';
import { useStockMovements } from '../api/stock-queries';
import { useWarehouseFilterSearch } from '../api/warehouses-queries';
import { ReferencePicker } from '../components/ReferencePicker';
import { expectOwnAnswerFirst, expectWayBack } from '../last-page-fixtures';
import { ar, headings, item, renderScreen, rowOf, text, warehouse } from '../screen-fixtures';
import { movementRow, movementsPage } from '../stock-fixtures';
import { StockMovementsPage } from './StockMovementsPage';

const goTo = vi.hoisted(() =>
  vi.fn<(sp: URLSearchParams, options?: { replace: boolean }) => void>(),
);
const navigate = vi.hoisted(() => vi.fn<(to: string) => void>());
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
/**
 * What is kept from one drawing to the next: the two picks, the store's and then the item's, what the
 * period's two boxes hold unfinished, the start's first, and whether the file is being written. `at` counts
 * the picks a drawing asked for.
 */
const held = vi.hoisted(() => ({
  at: 0,
  picks: [] as unknown[],
  typed: [] as (string | null)[],
  exporting: false as unknown,
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  let boxes = 0;
  return {
    ...actual,
    useState: (initial: unknown) => {
      if (/\n\s+at DayBox /u.test(new Error().stack ?? '')) {
        const box = boxes++ % 2;
        return [held.typed[box] ?? initial, (next: string | null) => void (held.typed[box] = next)];
      }
      if (initial === false && /\n\s+at StockMovementsPage /u.test(new Error().stack ?? ''))
        return [held.exporting, (next: unknown) => void (held.exporting = next)];
      // The picks are the two states of the page that start as an object.
      if (typeof initial !== 'object' || initial === null) return actual.useState(initial);
      const pick = held.at++;
      return [held.picks[pick] ?? initial, (next: unknown) => void (held.picks[pick] = next)];
    },
  };
});
vi.mock('../api/stock-api', async (importOriginal) => ({
  ...(await importOriginal<typeof stockApi>()),
  exportStockMovements: vi.fn(),
}));
vi.mock('../api/stock-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof StockQueriesModule>();
  return { ...actual, useStockMovements: vi.fn(actual.useStockMovements) };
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
vi.mock('../../../shared/ui/MultiSelect', async (importOriginal) => {
  const actual = await importOriginal<typeof MultiSelectModule>();
  return { ...actual, MultiSelect: vi.fn(actual.MultiSelect) };
});
vi.mock('../../../shared/ui/Pagination', async (importOriginal) => {
  const actual = await importOriginal<typeof PaginationModule>();
  return { ...actual, Pagination: vi.fn(actual.Pagination) };
});
vi.mock('../../../shared/ui/StatStrip', async (importOriginal) => {
  const actual = await importOriginal<typeof StatStripModule>();
  return { ...actual, StatStrip: vi.fn(actual.StatStrip) };
});
vi.mock('../../../shared/ui/form', async (importOriginal) => {
  const actual = await importOriginal<typeof FormModule>();
  const { createElement } = await vi.importActual<typeof ReactModule>('react');
  return {
    ...actual,
    Input: vi.fn((props: Parameters<typeof actual.Input>[0]) => createElement(actual.Input, props)),
  };
});
vi.mock('../components/ReferencePicker', async (importOriginal) => {
  const actual = await importOriginal<typeof ReferencePickerModule>();
  return { ...actual, ReferencePicker: vi.fn(actual.ReferencePicker) };
});

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'StockMovementsPage.tsx'), 'utf8');

const VIEW = 'administrationStock.view';
const ITEMS = 'administrationItem.view';
const WAREHOUSES = 'administrationWarehouse.view';
const P = 'administration.stock';
const M = `${P}.movements`;
const PATH = '/administration/stock/movements';

/** Past midnight in Cairo, and still the day before by the server's clock. */
const NOW = '2026-12-20T22:30:00.000Z';
const OPENS_ON = { from: '2026-11-22', to: '2026-12-21' };
const FIRST_PAGE = { page: 1, pageSize: 25 };

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterAll(() => void vi.useRealTimers());
beforeEach(() => {
  goTo.mockClear();
  navigate.mockClear();
  Object.assign(held, { picks: [], typed: [], exporting: false });
  for (const watched of [Input, MultiSelect, Pagination, ReferencePicker, SearchInput, StatStrip])
    vi.mocked<(props: never) => unknown>(watched).mockClear();
});

const IN = movementRow();
const OUT = movementRow({
  id: 'mv-2',
  kind: 'writeOff',
  direction: 'out',
  qty: 1200,
  document: { kind: 'stockAdjustment', id: 'adj-2', number: 'ADJ-2026-000002', opens: false },
  reasonCode: 'other',
  reason: 'كُسر عند النقل',
});
const RECEIPT = movementRow({
  id: 'mv-3',
  kind: 'goodsReceipt',
  document: { kind: 'goodsReceipt', id: 'gr-1', number: 'GRN-2026-000003', opens: true },
  reasonCode: null,
  unitCost: 120.5,
  currency: 'EGP',
});
const KEEPER = [
  directoryKey('u-keeper'),
  {
    userId: 'u-keeper',
    displayName: { ar: 'سامح منير', en: 'Sameh Mounir' },
    avatarFileId: null,
    jobTitle: null,
    department: null,
    branch: null,
    active: true,
    workEmail: null,
  },
] as const;

type Seed = readonly (readonly [readonly unknown[], unknown])[];
const listKey = (asked: object = {}): readonly unknown[] =>
  stockMovementListKey({ ...FIRST_PAGE, ...OPENS_ON, ...asked });

const render = (
  query = '',
  seed: Seed = [[listKey(), movementsPage([IN, OUT])], KEEPER],
  keys: string[] = [VIEW],
  failing: readonly (readonly unknown[])[] = [],
): string => {
  held.at = 0;
  return renderScreen({
    element: <StockMovementsPage />,
    route: PATH,
    path: `${PATH}${query}`,
    keys,
    seed,
    failing,
    failure: new ApiError(ErrorCodes.INTERNAL, 'x', 500),
  });
};
const table = (): DataTableProps<AdministrationStockMovementDto> =>
  vi.mocked(DataTable).mock.lastCall?.[0] as DataTableProps<AdministrationStockMovementDto>;

/** What the page keeps while the next answer is out, or while nothing may be asked. */
const kept = (data: stockApi.StockMovementsPage): void => {
  vi.mocked(useStockMovements).mockReturnValueOnce({
    data,
    isLoading: false,
    isPlaceholderData: true,
    isError: false,
    error: null,
    refetch: vi.fn(),
  } as unknown as ReturnType<typeof useStockMovements>);
};

const day = (name: 'from' | 'to') =>
  vi
    .mocked(Input)
    .mock.calls.map(([props]) => props)
    .findLast((props) => props['aria-label'] === ar(`${M}.filters.${name}`));
const picker = (column: 'item' | 'warehouse') =>
  vi
    .mocked(ReferencePicker)
    .mock.calls.map(([props]) => props)
    .findLast((props) => props.searchLabel === ar(`${P}.columns.${column}`));
const chip = (html: string, of: 'item' | 'warehouse'): string | null =>
  html.includes(`data-link-chip="${of}"`)
    ? text(`<${html.split(`data-link-chip="${of}"`)[1]?.split('<button')[0] ?? ''}`)
    : null;

const TEN = [
  `${M}.columns.at`,
  `${M}.columns.document`,
  `${M}.columns.kind`,
  `${P}.columns.itemCode`,
  `${P}.columns.item`,
  `${P}.columns.warehouse`,
  `${M}.columns.in`,
  `${M}.columns.out`,
  `${M}.columns.by`,
  `${M}.columns.reason`,
].map((key) => ar(key));

describe('the movements of the stock', () => {
  it('wear the module’s board frame, under the stock’s own crumb, and offer their reader no act', () => {
    const html = render();
    expect(html).toMatch(new RegExp(`<h1[^>]*>${ar(`${M}.title`)}</h1>`, 'u'));
    expect(html).toMatch(
      new RegExp(`href="/administration/stock"[^>]*>${ar('administration.nav.stock')}<`, 'u'),
    );
    expect(html).toContain('href="/administration"');
    expect(SOURCE).toContain('<PageContainer fullHeight>');
    expect(SOURCE).toContain('<div className={BOARD_FRAME}>');
    // The higher floor under one item's totals, which would leave the lower one a single row.
    expect(html).toContain('lg:min-h-[8rem]');
    expect(render('?item=i-1')).toContain('lg:min-h-[14rem]');
    expect(SOURCE).toContain('stickyHead');
    // Of the movements of every item the header has nothing for the key that opens the page.
    expect(html.split('</h1>')[1]?.split('<input')[0]).not.toContain('<button');
  });

  it('show the ten columns in order, and in each cell what it is, in its own direction', () => {
    const html = render();
    expect(headings(html)).toEqual(TEN);
    const cells = rowOf(html, 'ADJ-2026-000001');
    expect(text(cells[0] ?? '')).toBe(formatBusinessDateTime('2026-12-18T09:00:00.000Z', 'ar'));
    expect(cells[1]).toMatch(/^<a [^>]*dir="ltr"[^>]*>ADJ-2026-000001<\/a>$/u);
    expect(cells[1]).toContain('font-mono');
    expect(text(cells[2] ?? '')).toBe(ar(`${P}.kind.adjustmentIn`));
    // Each kind in its own colour: in is green, a loss red.
    expect(cells[2]).toContain('bg-emerald-100');
    expect(rowOf(html, 'ADJ-2026-000002')[2]).toContain('bg-red-100');
    expect(cells[3]).toMatch(/<span class="[^"]*font-mono[^"]*" dir="ltr">ITM-00001<\/span>/u);
    expect(cells[4]).toBe('ورق تصوير');
    expect(cells[5]).toContain('<span class="block min-w-36">مخزن القاهرة الرئيسي</span>');
    expect(cells[5]).toMatch(/<span dir="ltr" class="[^"]*font-mono[^"]*">CAI-01<\/span>/u);
    expect(cells[8]).toBe('<span dir="auto">سامح منير</span>');
    // The unit has no column: it is said with an item's totals.
    expect(html).not.toContain('رزمة');
  });

  it('put what went in and what went out each in its own column, and a dash in the other', () => {
    const html = render();
    const sides = (number: string): string[] =>
      rowOf(html, number)
        .slice(6, 8)
        .map((cell) => text(cell));
    expect(sides('ADJ-2026-000001')).toEqual(['5', '—']);
    expect(sides('ADJ-2026-000002')).toEqual(['—', '1,200']);
    expect(rowOf(html, 'ADJ-2026-000002')[7]).toContain('tabular-nums');
  });

  it('say an item or a store that is no longer there by a dash', () => {
    const gone = movementRow({
      warehouseCode: null,
      warehouseName: null,
      itemCode: null,
      itemName: null,
      unitName: null,
    });
    const cells = rowOf(render('', [[listKey(), movementsPage([gone])]]), 'ADJ-2026-000001');
    expect([3, 4, 5, 8].map((cell) => cells[cell])).toEqual(['—', '—', '—', '—']);
  });

  it('give the reason in words, what was written under it, and never a code that has no words', () => {
    const returned = movementRow({
      id: 'mv-4',
      kind: 'supplierReturn',
      direction: 'out',
      document: { kind: 'supplierReturn', id: 'sr-1', number: 'SRN-2026-000001', opens: true },
      reasonCode: 'wrongItem',
      reason: 'صنف غير المطلوب',
    });
    // Both an adjustment's word and a return's, and each says it as its own document does.
    const spoilt = [
      movementRow({
        id: 'mv-5',
        kind: 'supplierReturn',
        direction: 'out',
        document: { kind: 'supplierReturn', id: 'sr-2', number: 'SRN-2026-000002', opens: true },
        reasonCode: 'damaged',
      }),
      movementRow({
        id: 'mv-6',
        kind: 'writeOff',
        direction: 'out',
        document: { kind: 'stockAdjustment', id: 'a-6', number: 'ADJ-2026-000006', opens: true },
        reasonCode: 'damaged',
      }),
    ];
    const html = render('', [[listKey(), movementsPage([IN, OUT, RECEIPT, returned, ...spoilt])]]);
    const reason = (number: string): string => rowOf(html, number)[9] ?? '';
    const L = 'administration.stockAdjustments.lineReasons';
    expect(text(reason('ADJ-2026-000001'))).toBe(ar(`${L}.samples`));
    expect(reason('ADJ-2026-000002')).toContain(`<span>${ar(`${L}.other`)}</span>`);
    expect(reason('ADJ-2026-000002')).toContain('<span dir="auto">كُسر عند النقل</span>');
    expect(reason('GRN-2026-000003')).toBe('—');
    expect(text(reason('SRN-2026-000001'))).toBe('صنف غير المطلوب');
    const returns = ar('administration.supplierReturns.reasonCodes.damaged');
    expect(returns).not.toBe(ar(`${L}.damaged`));
    expect(text(reason('SRN-2026-000002'))).toBe(returns);
    expect(text(reason('ADJ-2026-000006'))).toBe(ar(`${L}.damaged`));
    expect(html).not.toContain('wrongItem');
  });

  it('keep no running balance, and open nothing by a row', () => {
    expect(headings(render())).not.toContain(ar(`${P}.columns.onHand`));
    expect(SOURCE).not.toContain('onRowClick');
    // The lines of one document are rows of their own.
    expect(table().rowKey(IN)).not.toBe(table().rowKey({ ...IN, id: 'mv-9' }));
    expect(SOURCE).not.toMatch(/sortable|onSortChange|sortBy/u);
  });
});

describe('a unit’s cost', () => {
  it('is a column of its own while some row carries one, in that row’s currency', () => {
    const html = render('', [[listKey(), movementsPage([RECEIPT, IN])]]);
    expect(headings(html)).toEqual([...TEN, ar(`${M}.columns.unitCost`)]);
    expect(text(rowOf(html, 'GRN-2026-000003')[10] ?? '')).toBe(formatMoney(120.5, 'EGP', 'ar'));
    expect(rowOf(html, 'ADJ-2026-000001')[10]).toBe('—');
  });

  it('is neither a heading nor a dash for whoever is sent none', () => {
    const unsaid = { ...RECEIPT, unitCost: null, currency: null };
    const html = render('', [[listKey(), movementsPage([unsaid])]]);
    expect(html).not.toContain(ar(`${M}.columns.unitCost`));
    expect(rowOf(html, 'GRN-2026-000003')).toHaveLength(10);
  });
});

describe('a document’s number', () => {
  it('is a link to its record where it opens and its kind has a page, else text', () => {
    const opening = movementRow({
      id: 'mv-4',
      kind: 'openingBalance',
      document: { kind: 'openingBalance', id: 'ob-1', number: 'OB-2026-000001', opens: true },
      reasonCode: null,
    });
    const sentBack = (id: string, number: string, opens: boolean) =>
      movementRow({
        id: `mv-${id}`,
        kind: 'supplierReturn',
        direction: 'out',
        document: { kind: 'supplierReturn', id, number, opens },
        reasonCode: 'expired',
      });
    const html = render('', [
      [
        listKey(),
        movementsPage([
          IN,
          OUT,
          RECEIPT,
          opening,
          sentBack('sr-1', 'SRN-2026-000001', true),
          sentBack('sr-2', 'SRN-2026-000002', false),
        ]),
      ],
    ]);
    const cell = (number: string): string => rowOf(html, number)[1] ?? '';
    expect(cell('OB-2026-000001')).toContain('href="/administration/stock/opening-balances/ob-1"');
    expect(cell('ADJ-2026-000001')).toContain('href="/administration/stock-adjustments/adj-1"');
    expect(cell('ADJ-2026-000001')).toContain('dir="ltr"');
    expect(cell('GRN-2026-000003')).toContain('href="/administration/goods-receipts/gr-1"');
    expect(cell('SRN-2026-000001')).toContain('href="/administration/supplier-returns/sr-1"');
    // The reader may not open these two.
    for (const number of ['ADJ-2026-000002', 'SRN-2026-000002'])
      expect(cell(number), number).not.toContain('href=');
  });
});

describe('the period', () => {
  it('opens on the last thirty days by Cairo’s calendar, asked and shown, and no filter by itself', () => {
    render();
    expect(vi.mocked(useStockMovements).mock.lastCall).toEqual([
      { ...FIRST_PAGE, ...OPENS_ON },
      true,
    ]);
    expect([day('from')?.value, day('to')?.value]).toEqual([OPENS_ON.from, OPENS_ON.to]);
    // Neither day passes the other.
    expect([day('from')?.max, day('to')?.min]).toEqual([OPENS_ON.to, OPENS_ON.from]);
    expect(vi.mocked(FilterBar).mock.lastCall?.[0].hasActiveFilters).toBe(false);
    expect(goTo).not.toHaveBeenCalled();
  });

  it('writes a day that is not its own into the address, and takes one off that is, or is left empty', () => {
    render('?q=ADJ&from=2026-12-01&to=2026-12-10&page=3');
    const after = (name: 'from' | 'to', act: 'onBlur' | 'onChange', value: string): string => {
      day(name)?.[act]?.({ target: { value, validity: { badInput: false } } } as never);
      return String(goTo.mock.lastCall?.[0]);
    };
    expect(after('from', 'onChange', '2026-12-05')).toBe('q=ADJ&from=2026-12-05&to=2026-12-10');
    expect(after('from', 'onBlur', '')).toBe('q=ADJ&to=2026-12-10');
    expect(after('from', 'onChange', OPENS_ON.from)).toBe('q=ADJ&to=2026-12-10');
    expect(after('to', 'onChange', '2026-12-12')).toBe('q=ADJ&from=2026-12-01&to=2026-12-12');
    expect(after('to', 'onBlur', '')).toBe('q=ADJ&from=2026-12-01');
    expect(after('to', 'onChange', OPENS_ON.to)).toBe('q=ADJ&from=2026-12-01');
  });

  it('keeps a date being typed in its box until its year is whole, and until the box is left', () => {
    render();
    // What a browser gives of 1 December 2025, key by key: nothing, then the years 2, 20 and 202.
    for (const unfinished of ['', '0002-12-01', '0020-12-01', '0202-12-01']) {
      day('from')?.onChange?.({ target: { value: unfinished } } as never);
      expect(held.typed[0], unfinished).toBe(unfinished);
    }
    expect(goTo).not.toHaveBeenCalled();
    day('from')?.onChange?.({ target: { value: '2025-12-01' } } as never);
    expect(String(goTo.mock.lastCall?.[0])).toBe('from=2025-12-01');
    // Drawn again meanwhile, the box holds what was typed, and the other its own day.
    held.typed = [''];
    render();
    expect([day('from')?.value, day('to')?.value]).toEqual(['', OPENS_ON.to]);
    // Left with a year unfinished, it goes back to the day the list is of, and the address stands.
    goTo.mockClear();
    day('from')?.onBlur?.({
      target: { value: '0202-12-01', validity: { badInput: false } },
    } as never);
    expect(held.typed[0]).toBeNull();
    expect(goTo).not.toHaveBeenCalled();
  });

  it('reads each day alone, one that is no day as its own', () => {
    render('?from=2026-12-01&to=yesterday');
    expect(vi.mocked(useStockMovements).mock.lastCall?.[0]).toMatchObject({
      from: '2026-12-01',
      to: OPENS_ON.to,
    });
    expect(vi.mocked(FilterBar).mock.lastCall?.[0].hasActiveFilters).toBe(true);
  });

  it('is refused in words where the server would, with nothing asked and nothing of the one before', () => {
    for (const [query, words] of [
      ['?item=i-1&from=2026-12-10&to=2026-12-01', ar(`${M}.rangeOrder`)],
      ['?item=i-1&from=2025-12-01&to=2026-12-02', ar(`${M}.rangeTooLong`, { max: '366' })],
    ] as const) {
      vi.mocked(Pagination).mockClear();
      kept(movementsPage([RECEIPT], { goodsReceipt: 5 }));
      const html = render(query, [], [VIEW, ITEMS]);
      expect(vi.mocked(useStockMovements).mock.lastCall?.[1], query).toBe(false);
      expect(html, query).toMatch(new RegExp(`<p role="alert"[^>]*>${words}</p>`, 'u'));
      expect(html, query).not.toContain('<table');
      expect(html, query).not.toContain('GRN-2026-000003');
      expect(html, query).not.toContain('data-stock-totals');
      expect(Pagination, query).not.toHaveBeenCalled();
      expect(html, query).not.toContain(ar(`${M}.empty`));
      // What the address holds keeps its name meanwhile.
      expect(picker('item')?.valueLabel, query).toBe('ورق تصوير');
    }
    // A whole leap year is still one read.
    render('?from=2025-12-01&to=2026-12-01', []);
    expect(vi.mocked(useStockMovements).mock.lastCall?.[1]).toBe(true);
  });
});

describe('one item’s totals', () => {
  const cells = () => vi.mocked(StatStrip).mock.lastCall?.[0].items ?? [];
  const OF_ITEM = listKey({ itemId: 'i-1' });
  const page = movementsPage([IN], { adjustmentIn: 1205, writeOff: 2 }, 40);

  it('stand between the filters and the rows, by kind and in its unit, as the server counted them', () => {
    const html = render('?item=i-1', [[OF_ITEM, page]]);
    expect(vi.mocked(StatStrip).mock.lastCall?.[0].columns).toBe(4);
    expect(cells().map(({ label }) => label)).toEqual(
      ADMINISTRATION_STOCK_MOVEMENT_KINDS.map((kind) => ar(`${P}.kind.${kind}`)),
    );
    // Of every page, not the one row on this one, and nothing found of a kind is 0.
    expect(cells().map(({ value }) => value)).toEqual([
      '0 رزمة',
      '0 رزمة',
      '0 رزمة',
      '0 رزمة',
      '0 رزمة',
      '1,205 رزمة',
      '0 رزمة',
      '2 رزمة',
    ]);
    expect(cells().some(({ loading }) => loading === true)).toBe(false);
    const band = html.indexOf('data-stock-totals');
    expect(band).toBeGreaterThan(html.indexOf(ar(`${M}.filters.to`)));
    expect(band).toBeLessThan(html.indexOf('<table'));
  });

  it('are not drawn without one: the quantities of two items do not add up', () => {
    expect(render()).not.toContain('data-stock-totals');
    render('?warehouse=w-1', [[listKey({ warehouseId: 'w-1' }), movementsPage([IN])]]);
    expect(StatStrip).not.toHaveBeenCalled();
  });

  it('keep the unit with no row to give it, from the item’s own record', () => {
    const none = [[OF_ITEM, movementsPage([], {}, 0)] as const];
    render('?item=i-1', [...none, [itemKey('i-1'), item()]], [VIEW, ITEMS]);
    expect(cells().map(({ value }) => value)).toEqual(Array(8).fill('0 قطعة'));
    render('?item=i-1', none);
    expect(cells().map(({ value }) => value)).toEqual(Array(8).fill('0'));
  });

  it('leave a kind the filter left out unsaid, which is not 0', () => {
    const asked = listKey({ itemId: 'i-1', kinds: 'writeOff' });
    render('?item=i-1&kind=writeOff', [[asked, movementsPage([OUT], { writeOff: 1200 })]]);
    expect(cells().map(({ value }) => value)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      '1,200 رزمة',
    ]);
  });

  it('wait for this item’s own, over the page kept of the one before it', () => {
    kept(page);
    render('?item=i-2');
    expect(cells().every(({ loading }) => loading === true)).toBe(true);
    // The first read of all, too.
    render('?item=i-2', []);
    expect(cells().every(({ loading }) => loading === true)).toBe(true);
  });
});

describe('its filters', () => {
  const ASKED = '?q=ADJ-2026&warehouse=w-1&item=i-1&kind=writeOff,nonsense,adjustmentIn';

  it('are sent by the server’s own names, a word that is no kind left out', () => {
    const asked = {
      search: 'ADJ-2026',
      warehouseId: 'w-1',
      itemId: 'i-1',
      kinds: 'writeOff,adjustmentIn',
    };
    const html = render(ASKED, [[listKey(asked), movementsPage([IN])]]);
    expect(html).toContain('ADJ-2026-000001');
    expect(html).toContain(`placeholder="${ar(`${M}.searchPlaceholder`)}"`);
    const kinds = vi.mocked(MultiSelect).mock.lastCall?.[0];
    expect(kinds?.options.map(({ value, label }) => [value, label])).toEqual(
      ADMINISTRATION_STOCK_MOVEMENT_KINDS.map((kind) => [kind, ar(`${P}.kind.${kind}`)]),
    );
    // Each control shows what the address holds, so no list is narrowed unsaid.
    expect(kinds?.value).toEqual(['writeOff', 'adjustmentIn']);
    expect(vi.mocked(SearchInput).mock.calls.map(([props]) => props.value)).toContain('ADJ-2026');
  });

  it('are kept across visits by one constant: never the item, the period nor the page', () => {
    expect(SOURCE).toContain(
      "const REMEMBERED_FILTERS = ['q', 'warehouse', 'kind', 'size'] as const;",
    );
    expect(SOURCE).toContain('useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);');
  });

  it('each change the address, from its first page again, and a page or its size alone', () => {
    const at = 'q=ADJ&warehouse=w-1&item=i-1&kind=writeOff&from=2026-12-01&to=2026-12-10';
    const asked = {
      page: 2,
      pageSize: 50,
      search: 'ADJ',
      warehouseId: 'w-1',
      itemId: 'i-1',
      kinds: 'writeOff',
      from: '2026-12-01',
      to: '2026-12-10',
    };
    render(
      `?${at}&page=2&size=50`,
      [[stockMovementListKey(asked), movementsPage([IN], null, 120)]],
      [VIEW, ITEMS, WAREHOUSES],
    );
    const search = vi
      .mocked(SearchInput)
      .mock.calls.map(([props]) => props)
      .findLast((props) => props.placeholder === ar(`${M}.searchPlaceholder`));
    const kinds = vi.mocked(MultiSelect).mock.lastCall?.[0];
    const pages = vi.mocked(Pagination).mock.lastCall?.[0];
    const without = (key: string): string =>
      at
        .split('&')
        .filter((one) => !one.startsWith(`${key}=`))
        .join('&');
    for (const [change, address] of [
      [() => search?.onChange('GRN'), `${at.replace('q=ADJ', 'q=GRN')}&size=50`],
      [() => search?.onChange(''), `${without('q')}&size=50`],
      [
        () => picker('warehouse')?.onChange('w-9', 'x', warehouse({ id: 'w-9' })),
        `${at.replace('w-1', 'w-9')}&size=50`,
      ],
      [() => picker('warehouse')?.onChange('', ''), `${without('warehouse')}&size=50`],
      [
        () => picker('item')?.onChange('i-9', 'x', item({ id: 'i-9' })),
        `${at.replace('i-1', 'i-9')}&size=50`,
      ],
      [() => picker('item')?.onChange('', ''), `${without('item')}&size=50`],
      [
        () => kinds?.onChange(['writeOff', 'adjustmentIn']),
        `${at.replace('=writeOff', '=writeOff,adjustmentIn')}&size=50`,
      ],
      [() => kinds?.onChange([]), `${without('kind')}&size=50`],
      [() => vi.mocked(FilterBar).mock.lastCall?.[0].onClear?.(), 'size=50'],
      [() => pages?.onPageChange(3), `${at}&page=3&size=50`],
      [() => pages?.onPageSizeChange?.(100), `${at}&size=100`],
    ] as const) {
      change();
      expect(decodeURIComponent(String(goTo.mock.lastCall?.[0]))).toBe(address);
    }
  });

  it('are each said to be on, so the list can be widened again', () => {
    for (const query of ['q=A', 'warehouse=w-1', 'item=i-1', 'kind=writeOff', 'to=2026-12-10']) {
      render(`?${query}`, []);
      expect(vi.mocked(FilterBar).mock.lastCall?.[0].hasActiveFilters, query).toBe(true);
    }
    // A word that is no kind narrows nothing.
    render('?kind=nonsense', []);
    expect(vi.mocked(FilterBar).mock.lastCall?.[0].hasActiveFilters).toBe(false);
  });
});

describe('the store’s and the item’s filters', () => {
  const BOTH = listKey({ warehouseId: 'w-1', itemId: 'i-1' });
  const at = '?warehouse=w-1&item=i-1';
  const MAY = [VIEW, ITEMS, WAREHOUSES];

  it('search the retired ones too, a retired item marked, on the bar’s one line', () => {
    render(at, [[BOTH, movementsPage([IN])]], MAY);
    expect(picker('warehouse')).toMatchObject({ value: 'w-1', allowed: true, inBar: true });
    expect(picker('warehouse')?.useSearch).toBe(useWarehouseFilterSearch);
    expect(picker('item')).toMatchObject({ value: 'i-1', allowed: true, inBar: true });
    expect(picker('item')?.useSearch).toBe(useStockedItemSearch);
    expect(picker('item')?.texts).toMatchObject({
      placeholder: `${P}.searchPlaceholder`,
      noResults: 'administration.items.picker.noStocked',
    });
    const row = (isActive: boolean): string =>
      renderScreen({
        element: <>{picker('item')?.renderRow(item({ isActive }))}</>,
        route: '/',
        path: '/',
        keys: [],
      });
    const mark = ar('administration.status.inactive');
    expect(text(row(false))).toBe(`حبر HP 85A${mark}ITM-00001`);
    expect(row(true)).not.toContain(mark);
  });

  it('are named by a row, else by their own records, asked for only without a row', () => {
    const labels = (): (string | undefined)[] => [
      picker('warehouse')?.valueLabel,
      picker('item')?.valueLabel,
    ];
    const records: Seed = [
      [warehouseKey('w-1'), warehouse({ name: { ar: 'مخزن بلا حركة', en: 'X' } })],
      [itemKey('i-1'), item({ name: { ar: 'صنف بلا حركة', en: 'X' } })],
    ];
    render(at, [[BOTH, movementsPage([IN])], ...records], MAY);
    expect(labels()).toEqual(['مخزن القاهرة الرئيسي', 'ورق تصوير']);
    render(at, [[BOTH, movementsPage([])], ...records], MAY);
    expect(labels()).toEqual(['مخزن بلا حركة', 'صنف بلا حركة']);
    // A list on its way may name them yet, so neither record is asked for beside it.
    render(at, records, MAY);
    expect(labels()).toEqual([ar(`${P}.filters.warehouse`), ar(`${P}.filters.item`)]);
    // So they are over an empty page kept from before, and while a refused period keeps any from being read.
    kept(movementsPage([]));
    render(at, records, MAY);
    expect(labels()).toEqual(['مخزن بلا حركة', 'صنف بلا حركة']);
    render(`${at}&from=2026-12-10&to=2026-12-01`, records, MAY);
    expect(labels()).toEqual(['مخزن بلا حركة', 'صنف بلا حركة']);
    // The rows of another address name nothing of this one, and a refused period keeps them for as long as
    // it stands: until something says it, no name is said, and the filter is said still.
    for (const query of ['', '&from=2026-12-10&to=2026-12-01']) {
      kept(movementsPage([IN]));
      render(`?warehouse=w-2&item=i-9${query}`, [], MAY);
      expect(labels(), query).toEqual([ar(`${P}.filters.warehouse`), ar(`${P}.filters.item`)]);
    }
  });

  it('are named by a pick before a row of it is read, and by the address again after going back', () => {
    const labels = (): (string | undefined)[] => [
      picker('warehouse')?.valueLabel,
      picker('item')?.valueLabel,
    ];
    render('', [], MAY);
    const store = { ar: 'مخزن الإسكندرية', en: 'Alexandria store' };
    picker('warehouse')?.onChange('w-9', 'x', warehouse({ id: 'w-9', name: store }));
    picker('item')?.onChange('i-9', 'x', item({ id: 'i-9' }));
    render('?warehouse=w-9&item=i-9', [], MAY);
    expect(labels()).toEqual(['مخزن الإسكندرية', 'حبر HP 85A']);
    render(at, [], MAY);
    expect(labels()).toEqual([ar(`${P}.filters.warehouse`), ar(`${P}.filters.item`)]);
  });

  it('are chips of their own for whoever may not search, each taken off alone', () => {
    const plain = render();
    expect(plain).toContain(ar(`${P}.filters.itemNoAccess`));
    expect(plain).toContain(ar('administration.warehouses.picker.noAccess'));
    expect(plain).not.toContain('data-link-chip');
    const html = render(at, [[BOTH, movementsPage([IN])]]);
    expect([chip(html, 'warehouse'), chip(html, 'item')]).toEqual([
      'مخزن القاهرة الرئيسي',
      'ورق تصوير',
    ]);
    expect(html).not.toContain(ar(`${P}.filters.itemNoAccess`));
    // No row to name it: narrowed all the same, and it says so.
    // Its record is there to be read, and is not asked for without the items' key.
    const none = render(at, [
      [BOTH, movementsPage([])],
      [itemKey('i-1'), item()],
    ]);
    expect(chip(none, 'item')).toBe(ar(`${P}.filters.item`));
    expect(html).toContain(`aria-label="${ar('administration.items.picker.clearPick')}"`);
    expect(html).toContain(`aria-label="${ar('administration.warehouses.picker.clearPick')}"`);
    expect(SOURCE).toContain('onClear={() => patch({ item: null })}');
    expect(SOURCE).toContain('onClear={() => patch({ warehouse: null })}');
    expect(render(at, [[BOTH, movementsPage([IN])]], MAY)).not.toContain('data-link-chip');
  });
});

describe('an empty list and a failed read', () => {
  it('says that the period holds none, or none that matches the filters, with no pager under it', () => {
    for (const [query, asked, sentence] of [
      ['', {}, 'empty'],
      ['?from=2026-12-01', { from: '2026-12-01' }, 'empty'],
      ['?q=ADJ', { search: 'ADJ' }, 'emptyFiltered'],
      ['?warehouse=w-1', { warehouseId: 'w-1' }, 'emptyFiltered'],
      ['?item=i-1', { itemId: 'i-1' }, 'emptyFiltered'],
      ['?kind=writeOff', { kinds: 'writeOff' }, 'emptyFiltered'],
    ] as const) {
      const html = text(render(query, [[listKey(asked), movementsPage([])]]));
      const said = ['empty', 'emptyFiltered'].filter((one) => html.includes(ar(`${M}.${one}`)));
      expect(said, query).toEqual([sentence]);
    }
    expect(Pagination).not.toHaveBeenCalled();
  });

  it('says neither over an empty page kept from before, while the next is read', () => {
    kept(movementsPage([]));
    const html = render('?q=ADJ', []);
    expect(html).toContain('animate-pulse');
    for (const one of ['empty', 'emptyFiltered'])
      expect(text(html), one).not.toContain(ar(`${M}.${one}`));
    // A page with rows stays on the screen.
    kept(movementsPage([IN]));
    expect(render('?q=ADJ', [])).toContain('ADJ-2026-000001');
  });

  it('goes back to the last page there is from one past it, replaced in the address', () => {
    expectWayBack({
      read: vi.mocked(useStockMovements),
      draw: (query) => render(query, []),
      kept: 'kind=writeOff',
      goTo,
    });
  });

  it('stays there, and calls the period empty, only once this page’s own answer is in', () => {
    expectOwnAnswerFirst({
      read: vi.mocked(useStockMovements),
      draw: (page) => render(`?page=${page}`, []),
      row: IN,
    });
  });

  it('says a failed read in the table, with a retry, and never that the period holds none', () => {
    const failed = render('?item=i-1', [], [VIEW], [listKey({ itemId: 'i-1' })]);
    expect(failed).toContain(ar('common.retry'));
    const refetch = vi.fn();
    vi.mocked(useStockMovements).mockReturnValueOnce({
      isError: true,
      error: new ApiError(ErrorCodes.INTERNAL, 'x', 500),
      refetch,
    } as unknown as ReturnType<typeof useStockMovements>);
    render();
    table().onRetry?.();
    expect(refetch).toHaveBeenCalledOnce();
    // A total that was not read is a dash, never 0.
    const totals = vi.mocked(StatStrip).mock.lastCall?.[0].items ?? [];
    expect(totals.map(({ value, loading }) => value ?? loading)).toEqual(Array(8).fill(false));
    // Nor while the first read is out.
    for (const html of [failed, render('', [])]) expect(text(html)).not.toContain(ar(`${M}.empty`));
  });
});

describe('the item’s card (P5.W6b)', () => {
  const card = '/administration/stock/item-card';
  const words = ar(`${P}.itemCard.title`);
  const button = (query: string) => {
    vi.mocked(Button).mockClear();
    render(query, []);
    return vi
      .mocked(Button)
      .mock.calls.map(([props]) => props)
      .findLast((props) => props.children === words);
  };

  it('opens on the item asked for, in the store and over the days that this page is on', () => {
    for (const [query, address] of [
      ['?item=i-1', 'item=i-1'],
      ['?item=i-1&warehouse=w-1&q=ADJ&kind=writeOff', 'item=i-1&warehouse=w-1'],
      ['?item=i-1&from=2026-10-01', 'item=i-1&from=2026-10-01'],
      [
        '?item=i-1&warehouse=w-1&from=2026-10-01&to=2026-11-01',
        'item=i-1&warehouse=w-1&from=2026-10-01&to=2026-11-01',
      ],
    ] as const) {
      const opens = button(query);
      expect(opens?.variant, query).toBe('secondary');
      opens?.onClick?.({} as never);
      expect(navigate, query).toHaveBeenLastCalledWith(`${card}?${address}`);
    }
  });

  it('is offered with one item asked for, and over days that the server takes', () => {
    for (const query of ['', '?warehouse=w-1', '?item=i-1&from=2026-12-10&to=2026-12-01'])
      expect(button(query), query).toBeUndefined();
    // Under this page's own key, before the file, which has another.
    const html = render('?item=i-1', [], [VIEW, 'administrationStock.export']);
    const at = html.indexOf(`${words}</button>`);
    expect(at).toBeGreaterThan(html.indexOf('</h1>'));
    expect(at).toBeLessThan(html.indexOf('data-movements-export'));
  });
});

describe('the file (P5.W6a)', () => {
  const EXPORT = 'administrationStock.export';
  const words = `${ar('administration.rfqs.comparison.export')}</`;
  const exportFile = vi.mocked(stockApi.exportStockMovements);
  const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
  const button = () =>
    vi
      .mocked(Button)
      .mock.calls.map(([props]) => props)
      .findLast((props) => 'data-movements-export' in props);
  const press = (): void => button()?.onClick?.({} as never);

  beforeEach(() => {
    exportFile.mockReset();
    failed.mockClear();
    vi.mocked(Button).mockClear();
  });

  it('is offered to who holds its key, and of a period that holds none too', () => {
    expect(render()).not.toContain(words);
    const html = render('', undefined, [VIEW, EXPORT]);
    expect(html).toContain(words);
    // What the file holds of prices is its reader's keys to say, and no words of this page's.
    expect(html).not.toMatch(/سعر|أسعار/u);
    expect(render('', [[listKey(), movementsPage([])]], [VIEW, EXPORT])).toContain(words);
    expect([button()?.disabled, button()?.title]).toEqual([false, undefined]);
  });

  it('is of every movement the list’s filters find in its period, and never its page', () => {
    exportFile.mockResolvedValue();
    render(
      '?q=ADJ-2026&warehouse=w-1&item=i-1&kind=writeOff,nonsense,adjustmentIn&from=2026-12-01&to=2026-12-10&page=2&size=50',
      [],
      [VIEW, EXPORT],
    );
    press();
    // The API refuses a page here: the query is strict.
    expect(exportFile).toHaveBeenCalledExactlyOnceWith({
      search: 'ADJ-2026',
      warehouseId: 'w-1',
      itemId: 'i-1',
      kinds: 'writeOff,adjustmentIn',
      from: '2026-12-01',
      to: '2026-12-10',
    });
    // The server has no days of its own: the thirty this page opens on go with a bare address too.
    render('', [], [VIEW, EXPORT]);
    press();
    expect(exportFile).toHaveBeenLastCalledWith(OPENS_ON);
  });

  it('is held on a period that the server would refuse, and says why in the page’s own sentence', () => {
    for (const [query, why] of [
      ['?from=2026-12-10&to=2026-12-01', ar(`${M}.rangeOrder`)],
      ['?from=2025-12-01&to=2026-12-02', ar(`${M}.rangeTooLong`, { max: '366' })],
    ] as const) {
      const html = render(query, [], [VIEW, EXPORT]);
      expect([button()?.disabled, button()?.title], query).toEqual([true, why]);
      expect(html, query).toMatch(new RegExp(`<p role="alert"[^>]*>${why}</p>`, 'u'));
    }
    render('?from=2025-12-01&to=2026-12-01', [], [VIEW, EXPORT]);
    expect(button()?.disabled).toBe(false);
  });

  it('is waited for, and says nothing once it came', async () => {
    let written: () => void = () => undefined;
    exportFile.mockImplementation(() => new Promise<void>((resolve) => (written = resolve)));
    const draw = (): string => render('', undefined, [VIEW, EXPORT]);
    draw();
    expect(button()?.loading).toBe(false);
    press();
    draw();
    expect(button()?.loading).toBe(true);
    written();
    await vi.waitFor(() => expect(held.exporting).toBe(false));
    expect(failed).not.toHaveBeenCalled();
  });

  it('says that none was written, and why, and may be asked for again', async () => {
    const refusal = new ApiError(ErrorCodes.FORBIDDEN, 'server english', 403);
    exportFile.mockRejectedValue(refusal);
    render('', undefined, [VIEW, EXPORT]);
    press();
    await vi.waitFor(() =>
      expect(failed).toHaveBeenCalledExactlyOnceWith(
        ar(`${M}.exportFailed`),
        errorMessage(refusal, 'ar'),
      ),
    );
    expect(held.exporting).toBe(false);
  });
});
