// An item's card, proven against what it renders (P5 plan §7.13, §9.4): the item asked for first, with
// nothing asked of the server before it; each column in order, and the store's only where the card is of
// every store; the two balances of the answer on every page, with how many movements stand on the others;
// the days, and the start that one store's card may leave open; each choice sent to the server and written
// into the address; what is said where nothing moved, where the days are refused and where the server found
// nothing; the names of the item and the store by whatever can say them; and the paper and the file.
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
import type * as DayBoxModule from '../components/DayBox';
import type * as LinkChipModule from '../components/LinkChip';
import type * as ReferencePickerModule from '../components/ReferencePicker';
import type * as ReportsQueriesModule from '../api/reports-queries';
import type * as ReportsApiModule from '../api/reports-api';
import {
  ErrorCodes,
  type AdministrationItemCardDto,
  type AdministrationItemCardRowDto,
  type MeDto,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatBusinessDateTime } from '../../../shared/lib/format';
import { openPrintWindow, writePrintWindow } from '../../../shared/lib/print-window';
import { Button } from '../../../shared/ui/Button';
import { DataTable, type DataTableProps } from '../../../shared/ui/DataTable';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { Pagination } from '../../../shared/ui/Pagination';
import { toast } from '../../../shared/ui/toast/toast-store';
import { itemCardKey, itemKey, warehouseKey } from '../api/administration-keys';
import {
  CardChangedError,
  exportItemCard,
  readBranchName,
  readWholeItemCard,
} from '../api/reports-api';
import { useItemCard } from '../api/reports-queries';
import { useStockedItemSearch } from '../api/catalog-queries';
import { useWarehouseFilterSearch } from '../api/warehouses-queries';
import { DayBox } from '../components/DayBox';
import { LinkChip } from '../components/LinkChip';
import { ReferencePicker } from '../components/ReferencePicker';
import { expectOwnAnswerFirst, expectWayBack } from '../last-page-fixtures';
import { type ItemCardLine } from '../lib/stock-card-view';
import {
  ar,
  headings,
  item,
  renderScreen,
  rowOf,
  storeOver,
  text,
  warehouse,
  withBranchChosen,
} from '../screen-fixtures';
import { cardPage, itemCard, itemCardRow } from '../stock-fixtures';
import { ItemCardPage } from './ItemCardPage';

const goTo = vi.hoisted(() =>
  vi.fn<(sp: URLSearchParams, options?: { replace: boolean }) => void>(),
);
/**
 * What is kept from one drawing to the next: the two picks, the store's and then the item's, and the page's
 * two buttons that wait, the file's and then the paper's. `at` counts those that a drawing asked for.
 */
const held = vi.hoisted(() => ({
  at: 0,
  picks: [] as unknown[],
  exporting: false,
  printing: false,
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      if (initial === false) {
        const { stack = '' } = new Error();
        if (/\n\s+at usePaperPrint /u.test(stack))
          return [held.printing, (next: boolean) => void (held.printing = next)];
        if (/\n\s+at ItemCardPage /u.test(stack))
          return [held.exporting, (next: boolean) => void (held.exporting = next)];
      }
      // The picks are the two states of the page that start as an object.
      if (typeof initial !== 'object' || initial === null) return actual.useState(initial);
      const pick = held.at++;
      return [held.picks[pick] ?? initial, (next: unknown) => void (held.picks[pick] = next)];
    },
  };
});
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof RouterModule>();
  return { ...actual, useSearchParams: () => [actual.useSearchParams()[0], goTo] };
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
  exportItemCard: vi.fn(),
  readBranchName: vi.fn(),
  readWholeItemCard: vi.fn(),
}));
vi.mock('../api/reports-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof ReportsQueriesModule>();
  return { ...actual, useItemCard: vi.fn(actual.useItemCard) };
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
const SOURCE = readFileSync(join(HERE, 'ItemCardPage.tsx'), 'utf8');

const VIEW = 'administrationStock.view';
const EXPORT = 'administrationStock.export';
const ITEMS = 'administrationItem.view';
const WAREHOUSES = 'administrationWarehouse.view';
const MAY = [VIEW, ITEMS, WAREHOUSES];
const P = 'administration.stock';
const M = `${P}.movements`;
const K = `${P}.itemCard`;
const PATH = '/administration/stock/item-card';

/** Past midnight in Cairo, and still the day before by the server's clock. */
const NOW = '2026-12-20T22:30:00.000Z';
const OPENS_ON = { from: '2026-11-22', to: '2026-12-21' };
const FIRST_PAGE = { page: 1, pageSize: 25 };
/** One item in one store, and over them all. */
const IN_ONE = '?item=i-1&warehouse=w-1';
const IN_ALL = '?item=i-1';

const said = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) });
});
afterAll(() => void vi.useRealTimers());
beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(held, { picks: [], exporting: false, printing: false });
});

type Seed = readonly (readonly [readonly unknown[], unknown])[];
const cardKey = (asked: object = {}): readonly unknown[] =>
  itemCardKey({ ...FIRST_PAGE, itemId: 'i-1', ...OPENS_ON, ...asked });
const oneKey = (asked: object = {}): readonly unknown[] =>
  cardKey({ warehouseId: 'w-1', ...asked });

const EVERY = itemCard({ warehouse: null });
const render = (
  query = IN_ONE,
  seed: Seed = [
    [oneKey(), cardPage(itemCard())],
    [cardKey(), cardPage(EVERY)],
  ],
  {
    keys = [VIEW],
    ...more
  }: Partial<Omit<Parameters<typeof renderScreen>[0], 'element' | 'path' | 'route' | 'seed'>> = {},
): string => {
  held.at = 0;
  return renderScreen({
    element: <ItemCardPage />,
    route: PATH,
    path: `${PATH}${query}`,
    keys,
    seed,
    failure: new ApiError(ErrorCodes.INTERNAL, 'x', 500),
    ...more,
  });
};
const lastAsked = () => vi.mocked(useItemCard).mock.lastCall;

const last = <Props,>(
  calls: readonly (readonly [Props, ...unknown[]])[],
  is: (props: Props) => boolean,
) => calls.map(([props]) => props).findLast(is);
/** React calls a component once more, with nothing, to name it in the first warning of a file. */
const table = (): DataTableProps<ItemCardLine> =>
  vi
    .mocked(DataTable)
    .mock.calls.map(([props]) => props as unknown as DataTableProps<ItemCardLine> | undefined)
    .findLast((props) => props !== undefined)!;
const day = (name: 'from' | 'to') =>
  last(vi.mocked(DayBox).mock.calls, (props) => props.label === ar(`${M}.filters.${name}`));
const picker = (column: 'item' | 'warehouse') =>
  last(
    vi.mocked(ReferencePicker).mock.calls,
    (props) => props.searchLabel === ar(`${P}.columns.${column}`),
  );
const chipOf = (of: 'item' | 'warehouse') =>
  last(vi.mocked(LinkChip).mock.calls, (props) => props.of === of);
const button = (of: 'export' | 'print') =>
  last(vi.mocked(Button).mock.calls, (props) => `data-item-card-${of}` in props);
const addressAfter = (press: () => void): string => {
  goTo.mockClear();
  press();
  expect(goTo).toHaveBeenCalledOnce();
  return decodeURIComponent(String(goTo.mock.lastCall?.[0]));
};
/** The words of the table's line that says `words`, cell by cell. */
const line = (html: string, words: string): string[] => rowOf(html, words).map(text);

const SEVEN = [
  `${M}.columns.at`,
  `${M}.columns.document`,
  `${M}.columns.kind`,
  `${K}.party`,
  `${M}.columns.in`,
  `${M}.columns.out`,
  `${K}.balance`,
].map((key) => ar(key));

describe('an item’s card', () => {
  it('wears the module’s board frame under the stock’s own crumb, and what its balances leave out', () => {
    const html = render();
    expect(html).toMatch(new RegExp(`<h1[^>]*>${ar(`${K}.title`)}</h1>`, 'u'));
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
    // No movement has a record of its own: its document's number is the link.
    expect(table().onRowClick).toBeUndefined();
  });

  it('asks for the item first, and nothing of the server before it, with no paper or file to offer', () => {
    for (const query of ['', '?warehouse=w-1', '?from=2026-12-10&to=2026-12-01']) {
      const html = render(query, [], { keys: [...MAY, EXPORT] });
      expect(text(html), query).toContain(ar(`${K}.pickFirst`));
      expect(lastAsked()?.[1], query).toBe(false);
      expect(DataTable, query).not.toHaveBeenCalled();
      expect([button('print'), button('export')], query).toEqual([undefined, undefined]);
      expect(html, query).not.toContain('role="alert"');
    }
    // The item's box stands before the store's.
    const boxes = vi.mocked(ReferencePicker).mock.calls.map(([props]) => props.searchLabel);
    expect(boxes.slice(0, 2)).toEqual([ar(`${P}.columns.item`), ar(`${P}.columns.warehouse`)]);
  });

  it('shows its columns in order, and in each cell of a movement what it is', () => {
    const html = render();
    expect(headings(html)).toEqual(SEVEN);
    const cells = rowOf(html, 'GRN-2026-000001');
    expect(text(cells[0] ?? '')).toBe(formatBusinessDateTime('2026-12-01T09:00:00.000Z', 'ar'));
    expect(cells[1]).toMatch(/^<a [^>]*href="\/administration\/goods-receipts\/gr-1"[^>]*>/u);
    expect(cells[2]).toContain('bg-');
    expect(text(cells[2] ?? '')).toBe(ar(`${P}.kind.goodsReceipt`));
    expect(cells[3]).toBe('<span dir="auto">المتحدة للتوريدات</span>');
    expect(cells.slice(4).map(text)).toEqual(['30', '—', '40']);
    expect(line(html, 'SRN-2026-000001').slice(4)).toEqual(['—', '5', '35']);
    // A document that this reader may not open is its number alone.
    expect(rowOf(html, 'ADJ-2026-000001')[1]).not.toContain('<a');
    for (const column of table().columns.slice(-3)) expect(column.align).toBe('end');
  });

  it('says whom a movement was with, else why it was made, and never why goods went back', () => {
    const html = render();
    expect(line(html, 'SRN-2026-000001')[3]).toBe('المتحدة للتوريدات');
    expect(html).not.toContain('وصلت مبتلة');
    const why = line(html, 'ADJ-2026-000001')[3];
    expect(why).toContain(ar('administration.stockAdjustments.lineReasons.expired'));
    expect(why).toContain('انتهت الصلاحية على الرف');
    const bare = itemCard({ rows: [itemCardRow({ kind: 'openingBalance', supplier: null })] });
    expect(line(render(IN_ONE, [[oneKey(), cardPage(bare)]]), 'GRN-2026-000001')[3]).toBe('—');
  });

  it('says the department that asked, of what the store gave out or took back, in the reader’s language (P6.W4a)', () => {
    const department = { ar: 'خدمة العملاء', en: 'Customer service' };
    const row = itemCardRow({
      kind: 'issueReturn',
      document: { kind: 'stockReturn', id: 'rt-1', number: 'RTN-2027-000001', opens: true },
      supplier: null,
      department,
      reasonCode: 'surplus',
    });
    const html = render(IN_ONE, [[oneKey(), cardPage(itemCard({ rows: [row] }))]]);
    const [, number, , party] = rowOf(html, 'RTN-2027-000001');
    expect(number).toContain('href="/administration/stock-returns/rt-1"');
    expect(text(party ?? '')).toBe('خدمة العملاء');
  });

  it('gains the store of each movement where it is of every store', () => {
    const html = render(IN_ALL);
    const eight = [...SEVEN.slice(0, 4), ar(`${P}.columns.warehouse`), ...SEVEN.slice(4)];
    expect(headings(html)).toEqual(eight);
    expect(line(html, 'GRN-2026-000001')[4]).toBe('مخزن القاهرة الرئيسيCAI-01');
    for (const balance of ['opening', 'closing'])
      expect(line(html, ar(`${K}.${balance}`))[4]).toBe(ar(`${K}.allWarehouses`));
    expect(html).not.toContain('data-card-warehouse');
  });

  it('says over the table which store it is of, by its code and its branch: two may share a name', () => {
    expect(storeOver(render())).toEqual(['مخزن القاهرة الرئيسي', 'CAI-01', '— القاهرة']);
    // By the answer alone, so while a card is on its way none is named.
    expect(render(IN_ONE, [])).not.toContain('data-card-warehouse');
  });

  it('says no cost, and has no column of dashes in the place of one', () => {
    for (const query of [IN_ONE, IN_ALL])
      expect(text(render(query)), query).not.toContain(ar(`${M}.columns.unitCost`));
  });
});

describe('its two balances', () => {
  it('are the first line and the last, by the answer’s own figures, in the item’s unit', () => {
    // Neither follows from the rows: a page of many holds a part of them.
    const card = itemCard({ openingQty: 1200, closingQty: 7 });
    const html = render(IN_ONE, [[oneKey(), cardPage(card)]]);
    expect(line(html, ar(`${K}.opening`))).toEqual([
      '',
      '',
      ar(`${K}.opening`),
      '',
      '',
      '',
      '1,200 رزمة',
    ]);
    expect(line(html, ar(`${K}.closing`)).at(-1)).toBe('7 رزمة');
    const lines = table().rows;
    expect([lines[0]?.is, lines.at(-1)?.is]).toEqual(['opening', 'closing']);
    // «رصيد افتتاحي» is a document, and not the balance that a period starts from.
    expect(text(html)).not.toContain(ar(`${P}.kind.openingBalance`));
  });

  it('are told from the movements by a tint, beside their words, and are lines of their own', () => {
    render();
    const { rows, rowClassName, rowKey } = table();
    const tint = 'bg-slate-50 font-semibold dark:bg-slate-800/60';
    expect(rows.map((one) => rowClassName?.(one))).toEqual([
      tint,
      ...itemCard().rows.map(() => undefined),
      tint,
    ]);
    expect(rows.map(rowKey)).toEqual(['opening', 'mv-1', 'mv-2', 'mv-3', 'closing']);
  });

  it('stand on every page, which says how many movements the others hold', () => {
    const rows = Array.from({ length: 25 }, (_, i) =>
      itemCardRow({ id: `mv-${String(i)}`, balanceAfter: 500 + i }),
    );
    const page = (number: number, of: AdministrationItemCardRowDto[]): string =>
      text(
        render(`${IN_ONE}&page=${String(number)}`, [
          [oneKey({ page: number }), cardPage(itemCard({ rows: of }), 60, number)],
        ]),
      );
    const said = (count: number, where: 'after' | 'before'): string =>
      ar(`${K}.${where}`, { count: String(count) });
    const first = page(1, rows);
    expect(first).toContain(said(35, 'after'));
    expect(first).not.toContain(ar(`${K}.before`).replace('{{count}}', ''));
    const middle = page(2, rows);
    expect(middle).toContain(said(25, 'before'));
    expect(middle).toContain(said(10, 'after'));
    const end = page(3, rows.slice(0, 10));
    expect(end).toContain(said(50, 'before'));
    expect(end).not.toContain(ar(`${K}.after`).replace('{{count}}', ''));
    for (const html of [first, middle, end])
      for (const balance of ['10 رزمة', '33 رزمة']) expect(html).toContain(balance);
    // The pager counts the movements, and not the lines.
    expect(vi.mocked(Pagination).mock.lastCall?.[0].meta).toMatchObject({
      page: 3,
      totalItems: 60,
    });
  });

  it('stand around the words that nothing moved, of the days, of ever, or within reach', () => {
    const none = { rows: [], closingQty: 10 };
    for (const [query, asked, card, words] of [
      [IN_ONE, { warehouseId: 'w-1' }, itemCard(none), 'notMoved'],
      [
        `${IN_ONE}&from=start`,
        { warehouseId: 'w-1', from: undefined },
        itemCard({ ...none, from: null, to: OPENS_ON.to }),
        'neverMoved',
      ],
      [IN_ALL, {}, itemCard({ ...none, warehouse: null }), 'notMovedAnywhere'],
    ] as const) {
      const html = render(query, [[cardKey(asked), cardPage(card)]]);
      expect(
        table().rows.map((one) => one.is),
        query,
      ).toEqual(['opening', 'notMoved', 'closing']);
      expect(line(html, ar(`${K}.${words}`))[2], query).toBe(ar(`${K}.${words}`));
    }
    expect(Pagination).not.toHaveBeenCalled();
    // A card that has movements says none of it.
    const some = text(render());
    for (const words of ['notMoved', 'neverMoved', 'notMovedAnywhere'])
      expect(some).not.toContain(ar(`${K}.${words}`));
  });
});

describe('its days', () => {
  it('open on the last thirty of Cairo, told to the server and shown in the boxes', () => {
    render();
    expect(lastAsked()).toEqual([
      { ...FIRST_PAGE, itemId: 'i-1', warehouseId: 'w-1', ...OPENS_ON },
      true,
    ]);
    expect([day('from')?.value, day('to')?.value]).toEqual([OPENS_ON.from, OPENS_ON.to]);
    expect([day('from')?.max, day('to')?.min]).toEqual([OPENS_ON.to, OPENS_ON.from]);
    expect(vi.mocked(FilterBar).mock.lastCall?.[0].hasActiveFilters).toBe(true);
    render(IN_ALL);
    expect(lastAsked()?.[0]).toEqual({ ...FIRST_PAGE, itemId: 'i-1', ...OPENS_ON });
    // The item is no filter of its own card.
    expect(vi.mocked(FilterBar).mock.lastCall?.[0].hasActiveFilters).toBe(false);
  });

  it('may have no start in one store, which is then not sent, and is said under them', () => {
    const open = { ...FIRST_PAGE, itemId: 'i-1', warehouseId: 'w-1', to: OPENS_ON.to };
    const html = render(`${IN_ONE}&from=start`, []);
    expect(lastAsked()).toEqual([open, true]);
    expect([day('from')?.value, day('to')?.min]).toEqual(['', undefined]);
    expect(vi.mocked(FilterBar).mock.lastCall?.[0].hasActiveFilters).toBe(true);
    expect(text(html)).toContain(ar(`${K}.fromStart`));
    // Over every store the word is no day, and nothing speaks of a start that may be left out.
    const every = render(`${IN_ALL}&from=start`, []);
    expect(lastAsked()?.[0]).toMatchObject(OPENS_ON);
    expect(text(every)).not.toContain(ar(`${K}.fromStart`));
  });

  it('are written into the address only where a visit would not open on them', () => {
    render(IN_ONE);
    const at = 'item=i-1&warehouse=w-1';
    for (const [press, address] of [
      [() => day('from')?.onPick('2026-10-01'), `${at}&from=2026-10-01`],
      [() => day('from')?.onPick(OPENS_ON.from), at],
      // Emptied, it reads the whole history of the store.
      [() => day('from')?.onPick(''), `${at}&from=start`],
      [() => day('to')?.onPick('2026-12-10'), `${at}&to=2026-12-10`],
      [() => day('to')?.onPick(OPENS_ON.to), at],
    ] as const)
      expect(addressAfter(press)).toBe(address);
    render(`${IN_ONE}&to=2026-12-10`, []);
    expect(addressAfter(() => day('to')?.onPick(''))).toBe(at);
    // Over every store an emptied start goes back to the day it opens on.
    render(`${IN_ALL}&from=2026-10-01`, []);
    expect(addressAfter(() => day('from')?.onPick(''))).toBe('item=i-1');
  });

  it('that the server would refuse are refused in words, with nothing asked and nothing to print or write', () => {
    const long = ar(`${M}.rangeTooLong`, { max: '366' });
    for (const [query, words] of [
      [`${IN_ONE}&from=2026-12-10&to=2026-12-01`, ar(`${M}.rangeOrder`)],
      [`${IN_ALL}&from=2026-12-10&to=2026-12-01`, ar(`${M}.rangeOrder`)],
      [`${IN_ALL}&from=2025-01-01`, long],
    ] as const) {
      const html = render(query, [], { keys: [...MAY, EXPORT] });
      expect(html, query).toMatch(/<p role="alert"[^>]*>/u);
      expect(text(html), query).toContain(words);
      expect(lastAsked()?.[1], query).toBe(false);
      expect(DataTable, query).not.toHaveBeenCalled();
      for (const of of ['print', 'export'] as const)
        expect(button(of), query).toMatchObject({ disabled: true, title: words });
    }
    // One store's card may be of any length.
    render(`${IN_ONE}&from=2020-01-01`, [], { keys: [...MAY, EXPORT] });
    expect(lastAsked()?.[1]).toBe(true);
    expect(button('print')?.disabled).toBeUndefined();
  });
});

describe('what it is asked for', () => {
  it('is kept across visits but for the item, the days and the page', () => {
    expect(SOURCE).toContain("const REMEMBERED_FILTERS = ['warehouse', 'size'] as const;");
    expect(SOURCE).toContain('useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);');
  });

  it('changes the address, from its first page again, and a page or its size alone', () => {
    const at = 'item=i-1&warehouse=w-1&from=start&to=2026-12-10';
    const asked = { from: undefined, to: '2026-12-10', page: 2, pageSize: 50 };
    render(`?${at}&page=2&size=50`, [[oneKey(asked), cardPage(itemCard(), 120, 2)]], { keys: MAY });
    const pages = vi.mocked(Pagination).mock.lastCall?.[0];
    for (const [press, address] of [
      [
        () => picker('item')?.onChange('i-9', 'x', item({ id: 'i-9' })),
        'item=i-9&warehouse=w-1&from=start&to=2026-12-10&size=50',
      ],
      [() => picker('item')?.onChange('', ''), 'warehouse=w-1&from=start&to=2026-12-10&size=50'],
      [
        () => picker('warehouse')?.onChange('w-9', 'x', warehouse({ id: 'w-9' })),
        'item=i-1&warehouse=w-9&from=start&to=2026-12-10&size=50',
      ],
      // Its whole history was the store's, and goes with it.
      [() => picker('warehouse')?.onChange('', ''), 'item=i-1&to=2026-12-10&size=50'],
      // The item stays: without it there is no card.
      [() => vi.mocked(FilterBar).mock.lastCall?.[0].onClear?.(), 'item=i-1&size=50'],
      [() => pages?.onPageChange(3), `${at}&page=3&size=50`],
      [() => pages?.onPageSizeChange?.(100), `${at}&size=100`],
    ] as const)
      expect(addressAfter(press)).toBe(address);
    // A day chosen by hand outlives the store it was chosen in.
    render(`${IN_ONE}&from=2026-12-01`, [], { keys: MAY });
    expect(addressAfter(() => picker('warehouse')?.onChange('', ''))).toBe(
      'item=i-1&from=2026-12-01',
    );
  });

  it('is searched for among the retired too, on the bar’s one line, or refused in words of its own', () => {
    render(IN_ONE, undefined, { keys: MAY });
    expect(picker('item')).toMatchObject({ value: 'i-1', allowed: true, inBar: true });
    expect(picker('item')?.useSearch).toBe(useStockedItemSearch);
    expect(picker('warehouse')).toMatchObject({ value: 'w-1', allowed: true, inBar: true });
    expect(picker('warehouse')?.useSearch).toBe(useWarehouseFilterSearch);
    // No filter is refused here but the whole page.
    const plain = text(render('', []));
    expect(plain).toContain(ar(`${K}.itemNoAccess`));
    expect(plain).not.toContain(ar(`${P}.filters.itemNoAccess`));
    expect(plain).toContain(ar('administration.warehouses.picker.noAccess'));
  });

  it('is a chip where the reader may not search it, named by the answer and taken off alone', () => {
    render();
    expect([chipOf('item')?.label, chipOf('warehouse')?.label]).toEqual([
      'ورق تصوير',
      'مخزن القاهرة الرئيسي',
    ]);
    expect(ReferencePicker).not.toHaveBeenCalled();
    expect(addressAfter(() => chipOf('item')?.onClear())).toBe('warehouse=w-1');
    render(`${IN_ONE}&from=start`, []);
    expect(addressAfter(() => chipOf('warehouse')?.onClear())).toBe('item=i-1');
  });

  it('is named by the pick, else by the answer, else by its record, which no card on its way needs', () => {
    const labels = (): unknown[] => [picker('item')?.valueLabel, picker('warehouse')?.valueLabel];
    const unnamed = [ar(`${P}.filters.item`), ar(`${P}.filters.warehouse`)];
    const records: Seed = [
      [itemKey('i-1'), item({ name: { ar: 'صنف بسجله', en: 'X' } })],
      [warehouseKey('w-1'), warehouse({ name: { ar: 'مخزن بسجله', en: 'X' } })],
    ];
    const named = ['صنف بسجله', 'مخزن بسجله'];
    render(IN_ONE, [[oneKey(), cardPage(itemCard())], ...records], { keys: MAY });
    expect(labels()).toEqual(['ورق تصوير', 'مخزن القاهرة الرئيسي']);
    render(IN_ONE, records, { keys: MAY });
    expect(labels()).toEqual(unnamed);
    // No card is to come: the days are refused, the read failed, or no item is asked for.
    render(`${IN_ONE}&from=2026-12-20&to=2026-12-01`, records, { keys: MAY });
    expect(labels()).toEqual(named);
    render(IN_ONE, records, { keys: MAY, failing: [oneKey()] });
    expect(labels()).toEqual(named);
    render('?warehouse=w-1', records, { keys: MAY });
    expect(labels()[1]).toBe('مخزن بسجله');
    // A pick says its name before any answer, and the address says its own after going back.
    picker('item')?.onChange('i-9', 'x', item({ id: 'i-9' }));
    picker('warehouse')?.onChange('w-9', 'x', warehouse({ id: 'w-9' }));
    render('?item=i-9&warehouse=w-9', [], { keys: MAY });
    expect(labels()).toEqual(['حبر HP 85A', 'مخزن القاهرة الرئيسي']);
    render(IN_ONE, [], { keys: MAY });
    expect(labels()).toEqual(unnamed);
  });
});

describe('a page past the last, and an answer still to come', () => {
  const answer = (rows: unknown[], totalItems?: number) =>
    cardPage(itemCard({ rows: rows as AdministrationItemCardRowDto[] }), totalItems);

  it('goes back to the last page there is, replaced in the address, by the movements and not the lines', () => {
    expectWayBack({
      read: vi.mocked(useItemCard),
      draw: (query) => render(query, []),
      kept: 'item=i-1',
      goTo,
      answer,
    });
  });

  it('says that nothing moved, and stays there, only once this page’s own answer is in', () => {
    expectOwnAnswerFirst({
      read: vi.mocked(useItemCard),
      draw: (page) => render(`${IN_ONE}&page=${String(page)}`, []),
      row: itemCardRow(),
      answer,
    });
  });

  it('tells what the other pages hold by the page that is drawn, while the next one is on its way', () => {
    vi.mocked(useItemCard).mockReturnValueOnce({
      data: answer([itemCardRow()], 60),
      isFetching: true,
      isPlaceholderData: true,
    } as never);
    const html = text(render(`${IN_ONE}&page=2`, []));
    expect(html).toContain(ar(`${K}.after`, { count: '59' }));
    expect(html).not.toContain(ar(`${K}.before`).replace('{{count}}', ''));
  });

  it('is read as a skeleton, with neither balance and no pager', () => {
    const html = render(IN_ONE, []);
    expect(table()).toMatchObject({ loading: true, rows: [] });
    expect(html).toContain('animate-pulse');
    expect(Pagination).not.toHaveBeenCalled();
  });
});

describe('a card that could not be read', () => {
  const missing = new ApiError(ErrorCodes.NOT_FOUND, 'x', 404, undefined, 'req-7');

  it('says so in the table, with a retry, and in the words of a read too long', () => {
    const html = text(render(IN_ONE, [], { failing: [oneKey()] }));
    expect(html).toContain(ar('common.error.title'));
    expect(html).toContain(ar('common.retry'));
    expect(table().rows).toEqual([]);
    const long = new ApiError(ErrorCodes.QUERY_TIMEOUT, 'x', 503);
    expect(text(render(IN_ONE, [], { failing: [oneKey()], failure: long }))).toContain(
      errorMessage(long, 'ar'),
    );
  });

  it('says that the item or the store was not found, and where another branch’s may be', () => {
    const other = ar('administration.refusals.otherBranch');
    const read = (query = IN_ONE, key = oneKey()): string =>
      text(render(query, [], { failing: [key], failure: missing }));
    const plain = read();
    expect(plain).toContain(ar(`${K}.notFound`));
    expect(plain).toContain(ar('common.retry'));
    expect(plain).not.toContain(other);
    expect(plain).not.toContain(errorMessage(missing, 'ar'));
    expect(DataTable).not.toHaveBeenCalled();
    expect(withBranchChosen(() => read())).toContain(`${ar(`${K}.notFound`)} ${other}`);
    // Over every store it is the item alone, which is of no branch.
    const every = withBranchChosen(() => read(IN_ALL, cardKey()));
    expect(every).toContain(ar(`${K}.itemNotFound`));
    expect(every).not.toContain(ar(`${K}.notFound`));
    expect(every).not.toContain(other);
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
    vi.mocked(exportItemCard).mockResolvedValue(undefined);
    for (const [query, question] of [
      [`${IN_ONE}&page=2&size=50`, { itemId: 'i-1', warehouseId: 'w-1', ...OPENS_ON }],
      [`${IN_ONE}&from=start`, { itemId: 'i-1', warehouseId: 'w-1', to: OPENS_ON.to }],
      [IN_ALL, { itemId: 'i-1', ...OPENS_ON }],
      [`${IN_ALL}&to=2026-12-10`, { itemId: 'i-1', from: OPENS_ON.from, to: '2026-12-10' }],
    ] as const) {
      render(query, [], { keys: [VIEW, EXPORT] });
      await run();
      expect(vi.mocked(exportItemCard).mock.lastCall, query).toEqual([question, undefined]);
    }
  });

  it('is named by the item whose card came, in one store or over them all, and never by another’s', async () => {
    vi.mocked(exportItemCard).mockResolvedValue(undefined);
    const PAPER = { itemId: 'i-1', ...OPENS_ON };
    for (const [query, question, code] of [
      [IN_ONE, { ...PAPER, warehouseId: 'w-1' }, 'ITM-00001'],
      [IN_ALL, PAPER, 'ITM-00001'],
      // Its own card is still on its way.
      ['?item=i-2', { ...PAPER, itemId: 'i-2' }, undefined],
    ] as const) {
      render(query, undefined, { keys: [VIEW, EXPORT] });
      await run();
      expect(vi.mocked(exportItemCard).mock.lastCall, query).toEqual([question, code]);
    }
  });

  it('is waited for alone, and says why none was written', async () => {
    const lost = new ApiError(ErrorCodes.QUERY_TIMEOUT, 'x', 503);
    vi.mocked(exportItemCard).mockRejectedValueOnce(lost);
    render(IN_ONE, undefined, { keys: [VIEW, EXPORT] });
    button('export')?.onClick?.({} as never);
    expect(held.exporting).toBe(true);
    render(IN_ONE, undefined, { keys: [VIEW, EXPORT] });
    expect([button('export')?.loading, button('print')?.loading]).toEqual([true, false]);
    await vi.waitFor(() => expect(held.exporting).toBe(false));
    expect(said).toHaveBeenCalledExactlyOnceWith(ar(`${K}.exportFailed`), errorMessage(lost, 'ar'));
  });
});

describe('its paper', () => {
  const whole = vi.mocked(readWholeItemCard);
  const tab = () => ({ close: vi.fn(), closed: false }) as unknown as Window;
  const written = (): string => text(vi.mocked(writePrintWindow).mock.lastCall?.[1] ?? '');
  /** Prints what the page holds now, and answers the tab. */
  const print = async (opened: Window | null = tab()): Promise<Window | null> => {
    vi.mocked(openPrintWindow).mockReturnValue(opened);
    button('print')?.onClick?.({} as never);
    // Inside the click, before anything is awaited.
    expect(openPrintWindow).toHaveBeenLastCalledWith(ar('common.loading'));
    await vi.waitFor(() => expect(held.printing).toBe(false));
    return opened;
  };
  const card = (over: Partial<AdministrationItemCardDto> = {}): void =>
    void whole.mockResolvedValue(itemCard(over));

  it('is read whole by the page’s question, whatever page of it is open', async () => {
    card();
    const open = itemCard({
      rows: [
        itemCardRow({
          document: { kind: 'goodsReceipt', id: 'gr-51', number: 'GRN-2026-000051', opens: true },
        }),
      ],
    });
    // Under a branch too, which one store's paper need not name.
    await withBranchChosen(() => {
      const html = render(`${IN_ONE}&page=2&size=50`, [
        [oneKey({ page: 2, pageSize: 50 }), cardPage(open, 51, 2)],
      ]);
      expect(html).toContain('GRN-2026-000051');
      return print();
    });
    expect(whole).toHaveBeenCalledExactlyOnceWith({
      itemId: 'i-1',
      warehouseId: 'w-1',
      ...OPENS_ON,
    });
    expect(written()).toContain('مخزن القاهرة الرئيسي (CAI-01)');
    // The lines are the whole card's, and not those that the page had drawn.
    expect(written()).toContain('GRN-2026-000001');
    expect(written()).not.toContain('GRN-2026-000051');
    expect(said).not.toHaveBeenCalled();
    expect(readBranchName).not.toHaveBeenCalled();
  });

  it('is waited for alone', async () => {
    let answer: (whole: AdministrationItemCardDto) => void = () => undefined;
    whole.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(IN_ONE, undefined, { keys: [VIEW, EXPORT] });
    vi.mocked(openPrintWindow).mockReturnValue(tab());
    button('print')?.onClick?.({} as never);
    expect(held.printing).toBe(true);
    render(IN_ONE, undefined, { keys: [VIEW, EXPORT] });
    expect([button('print')?.loading, button('export')?.loading]).toEqual([true, false]);
    answer(itemCard());
    await vi.waitFor(() => expect(held.printing).toBe(false));
  });

  it('is of the days that the page asks for, and not of those it opens on', async () => {
    card();
    const one = { itemId: 'i-1', warehouseId: 'w-1' };
    for (const [days, question] of [
      ['&from=2026-10-01&to=2026-12-10', { ...one, from: '2026-10-01', to: '2026-12-10' }],
      ['&from=start&to=2026-12-10', { ...one, to: '2026-12-10' }],
    ] as const) {
      render(`${IN_ONE}${days}`, []);
      await print();
      expect(whole.mock.lastCall, days).toEqual([question]);
    }
  });

  it('of every store says the reach of its reader, and the branch of the top bar by its name', async () => {
    card({ warehouse: null });
    vi.mocked(readBranchName).mockResolvedValue({ ar: 'الإسكندرية', en: 'Alexandria' });
    const branch = 'الفرع: الإسكندرية';
    const drawn = async (
      scope: 'branch' | 'organization',
      chosen: boolean,
      own: Pick<MeDto, 'branchId' | 'branchIds'> = { branchId: 'b-cai', branchIds: ['b-cai'] },
    ): Promise<string> => {
      const press = () => {
        render(IN_ALL, [], { me: { permissions: { [VIEW]: scope }, ...own } as never });
        return print();
      };
      await (chosen ? withBranchChosen(press) : press());
      return written();
    };
    const all = await drawn('organization', false);
    expect(all).toContain(`${ar(`${P}.allWarehouses`)} · `);
    expect(all).not.toContain(ar(`${K}.paperReach`));
    expect(all).not.toContain('الفرع');
    expect(readBranchName).not.toHaveBeenCalled();
    expect(await drawn('branch', false)).toContain(ar(`${K}.paperReach`));
    // One that another reader of the same computer left chosen narrows nothing of theirs.
    expect(await drawn('branch', true)).not.toContain('الفرع');
    expect(readBranchName).not.toHaveBeenCalled();
    expect(await drawn('organization', true)).toContain(`${ar(`${P}.allWarehouses`)} · ${branch}`);
    expect(readBranchName).toHaveBeenLastCalledWith('b-alex');
    const two = { branchId: 'b-cai', branchIds: ['b-cai', 'b-alex'] };
    expect(await drawn('branch', true, two)).toContain(`${ar(`${K}.paperReach`)} · ${branch}`);
  });

  it('that did not come says why, closes its tab, and has the page read again', async () => {
    const refused = new ApiError(ErrorCodes.FORBIDDEN, 'x', 403);
    const failed = ar('administration.rfqs.paper.failed');
    for (const [error, words] of [
      [refused, errorMessage(refused, 'ar')],
      [new CardChangedError(), ar(`${P}.cardChanged`)],
    ] as const) {
      whole.mockRejectedValueOnce(error);
      const refetch = vi.fn();
      vi.mocked(useItemCard).mockReturnValueOnce({ isLoading: true, refetch } as never);
      render();
      const opened = await print();
      expect(opened?.close).toHaveBeenCalledOnce();
      expect(said).toHaveBeenLastCalledWith(failed, words);
      // The page is behind what the server now says.
      expect(refetch).toHaveBeenCalledOnce();
    }
    // A paper that cannot name the branch it was narrowed to is none.
    card({ warehouse: null });
    vi.mocked(readBranchName).mockRejectedValueOnce(refused);
    render(IN_ALL, []);
    const opened = await withBranchChosen(() => print());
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
