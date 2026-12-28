// One item's record, proven against what it renders (design §13.6 B): the item's name as the
// title, under the module, the register and the item's code; its facts — the category under its
// parent's name, the unit, the levels in the reader's digits, a dash for what is not set; the edit
// offered to the edit key alone, as the register's own form; a plain page that grows down, loading
// through the shared panel, and a record outside reach or gone shown as the shared error panel. Under it
// what each store holds of a stock item, for whoever may read the stock and asked for nobody else
// (P5.W1a); that card waits and fails alone. The same reader opens its item card from the header (P5.W6b).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import { type AdministrationStockBalanceDto } from '@ecms/contracts';
import type * as LastPageModule from '../../../shared/lib/useBackToLastPage';
import type * as DataTableModule from '../../../shared/ui/DataTable';
import { type DataTableProps } from '../../../shared/ui/DataTable';
import type * as stockQueries from '../api/stock-queries';
import { itemKey, stockBalanceListKey } from '../api/administration-keys';
import { useStockBalances } from '../api/stock-queries';
import { answerOnce, expectOwnAnswerFirst, pageTold } from '../last-page-fixtures';
import { formatYmd } from '../lib/purchase-request-view';
import { ar, headings, item, pageOf, renderScreen, rowOf, text } from '../screen-fixtures';
import { balanceRow } from '../stock-fixtures';
import { withReaderDigits } from '../../../shared/lib/reader-digits-fixture';
import { ItemDetailPage } from './ItemDetailPage';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
const page = vi.hoisted(() => ({
  navigate: vi.fn(),
  /** What the last table drawn was handed. */
  table: undefined as unknown,
  /** The page the stock's card is on, and what turns it. */
  at: 1,
  turn: vi.fn(),
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    // The card's page is the one state here that starts at 1.
    useState: (initial: unknown) =>
      initial === 1 ? [page.at, page.turn] : actual.useState(initial),
  };
});
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useNavigate: () => page.navigate,
}));
vi.mock('../../../shared/lib/useBackToLastPage', async (importOriginal) => {
  const actual = await importOriginal<typeof LastPageModule>();
  return { ...actual, useBackToLastPage: vi.fn(actual.useBackToLastPage) };
});
vi.mock('../../../shared/ui/DataTable', async (importOriginal) => {
  const actual = await importOriginal<typeof DataTableModule>();
  return {
    ...actual,
    DataTable: (props: Parameters<typeof actual.DataTable>[0]) => {
      page.table = props;
      return actual.DataTable(props);
    },
  };
});
vi.mock('../api/stock-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof stockQueries>();
  return { ...actual, useStockBalances: vi.fn(actual.useStockBalances) };
});

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'ItemDetailPage.tsx'), 'utf8');

const TONER = item();

const render = (
  keys: string[] = ['administrationItem.view'],
  seed: readonly (readonly [readonly unknown[], unknown])[] = [[itemKey('i-1'), TONER]],
  failing: readonly (readonly unknown[])[] = [],
): string =>
  renderScreen({
    element: <ItemDetailPage />,
    route: '/administration/items/:id',
    path: '/administration/items/i-1',
    keys,
    seed,
    failing,
  });

/** The `<dd>` under the `<dt>` that says `label`. */
const fact = (html: string, label: string): string => {
  const at = html.indexOf(`>${label}</dt>`);
  expect(at, label).toBeGreaterThan(-1);
  const dd = /<dd\b[^>]*>([\s\S]*?)<\/dd>/u.exec(html.slice(at));
  return dd?.[0] ?? '';
};

describe('the item’s record', () => {
  it('is a plain page that grows down, titled with the item, under the module, the register and its code', () => {
    expect(SOURCE).toContain('<PageContainer>');
    expect(SOURCE).not.toContain('fullHeight');
    // One column that may shrink on a phone, or the stock's table would push every card off the screen.
    expect(SOURCE).toContain('"grid grid-cols-1 gap-4 lg:grid-cols-3"');
    const html = render();
    expect(html).toMatch(/<h1[^>]*>حبر HP 85A<\/h1>/u);
    expect(html).toContain('href="/administration"');
    expect(html).toContain('href="/administration/items"');
    expect(text(html)).toContain('ITM-00001');
  });

  it('shows the item’s facts — the category under its parent, the unit, the levels in the reader’s digits', () => {
    const html = render();
    // A code reads left to right inside its row, the row itself in the page's direction: only the
    // value is isolated, so in Arabic it sits under its right-aligned label, not across the cell.
    const code = fact(html, ar('administration.items.columns.code'));
    expect(code).toMatch(/^<dd class="[^"]*font-mono[^"]*">/u);
    expect(code).toContain('<span dir="ltr">ITM-00001</span>');
    expect(text(fact(html, ar('administration.items.fields.category')))).toBe('الأحبار — حبر ليزر');
    expect(text(fact(html, ar('administration.items.fields.unit')))).toBe('قطعة');
    expect(text(fact(html, ar('administration.items.fields.minQty')))).toBe('2');
    expect(text(fact(html, ar('administration.items.fields.reorderPointQty')))).toBe('5');
    expect(text(fact(html, ar('administration.items.fields.maxQty')))).toBe('20');
    // «الأرقام»: Latin by default (above), Arabic-Indic for a reader who chose them — the levels go
    // through the reader's formatter, never a raw figure.
    const arabic = withReaderDigits('arab', () => render());
    expect(text(fact(arabic, ar('administration.items.fields.minQty')))).toBe('٢');
    expect(text(fact(arabic, ar('administration.items.fields.reorderPointQty')))).toBe('٥');
    expect(text(fact(arabic, ar('administration.items.fields.maxQty')))).toBe('٢٠');
    expect(text(fact(html, ar('administration.items.fields.nameEn')))).toBe('HP 85A toner');
    expect(fact(html, ar('administration.items.fields.nameEn'))).toMatch(
      /^<dd class="[^"]*"><span dir="ltr">HP 85A toner<\/span><\/dd>$/u,
    );
    // The Arabic name keeps its order in the English screen too («حبر HP 85A»).
    expect(fact(html, ar('administration.items.fields.nameAr'))).toContain(
      '<span dir="rtl">حبر HP 85A</span>',
    );
    expect(fact(html, ar('administration.items.fields.barcode'))).not.toMatch(/^<dd[^>]*dir=/u);
    expect(text(fact(html, ar('administration.items.fields.description')))).toBe('—');
    expect(html).toContain(ar('administration.status.active'));
  });

  it('says «—» for a level not set, and a retired item says so', () => {
    const html = render(undefined, [
      [itemKey('i-1'), item({ minQty: null, maxQty: null, isActive: false })],
    ]);
    expect(text(fact(html, ar('administration.items.fields.minQty')))).toBe('—');
    expect(text(fact(html, ar('administration.items.fields.maxQty')))).toBe('—');
    expect(html).toContain(ar('administration.status.inactive'));
  });

  it('offers the edit to the edit key alone — the register’s own form, not a route', () => {
    expect(render()).not.toContain(`>${ar('administration.items.edit')}<`);
    expect(render(['administrationItem.view', 'administrationItem.edit'])).toContain(
      ar('administration.items.edit'),
    );
    expect(SOURCE).not.toMatch(/navigate\(['`]edit/u);
    // The form edits the item as it was when it opened, as the register's does: a re-read of the
    // record underneath never resets the typing; a stale save rebases the form itself.
    expect(SOURCE).toContain('onClick={() => setEditing(item)}');
    expect(SOURCE).toContain('<ItemFormDialog open={editing !== null}');
    expect(SOURCE).toContain('item={editing}');
  });

  it('opens the item’s card for whoever reads the stock, beside the edit and without it, of a stock item alone (P5.W6b)', () => {
    const button = ar('administration.stock.itemCard.title');
    const offers = (keys: string[], record = TONER): boolean =>
      render(['administrationItem.view', ...keys], [[itemKey('i-1'), record]]).includes(
        `${button}</button>`,
      );
    expect(offers(['administrationStock.view'])).toBe(true);
    expect(offers(['administrationStock.view', 'administrationItem.edit'])).toBe(true);
    expect(offers([])).toBe(false);
    expect(offers(['administrationItem.edit'])).toBe(false);
    // What never enters a store has no card to open.
    expect(offers(['administrationStock.view'], item({ stockTracked: false }))).toBe(false);
    // On its item alone: over every store, and on the days a visit opens on.
    expect(SOURCE).toContain(
      'onClick={() => navigate(`/administration/stock/item-card?item=${item.id}`)}',
    );
  });

  it('loads through the shared panel, and shows a record it cannot read as the shared error panel', () => {
    expect(SOURCE).toContain('<LoadingState />');
    expect(SOURCE).not.toContain('Skeleton');
    expect(render(undefined, [])).toContain(ar('common.loading'));
    const failed = render(undefined, [], [itemKey('i-1')]);
    expect(failed).toContain(ar('common.error.title'));
    expect(failed).toContain(ar('common.retry'));
  });

  it('asks for no list of units or categories: the references arrive named on the item', () => {
    expect(SOURCE).not.toMatch(/useWhole(?:Units|Categories)|useAdministrationCategories/u);
  });
});

describe('what the stores hold of the item (P5.W1a)', () => {
  const KEYS = ['administrationItem.view', 'administrationStock.view'];
  const TITLE = ar('administration.items.sections.stock');
  const ASKED = { itemId: 'i-1', page: 1, pageSize: 100 };
  const BALANCES = stockBalanceListKey(ASKED);
  const ALEX = balanceRow({
    warehouseId: 'w-2',
    warehouseCode: 'ALX-01',
    warehouseName: { ar: 'مخزن الإسكندرية', en: 'Alexandria store' },
    onHandQty: 2,
    belowMin: true,
    lastMovementAt: '2026-10-31T22:30:00.000Z',
  });
  const withStock = (
    rows: AdministrationStockBalanceDto[],
    totalPages = 1,
    keys: string[] = KEYS,
    subject = TONER,
  ): string => {
    const balances = pageOf(rows);
    return render(keys, [
      [itemKey('i-1'), subject],
      [BALANCES, { ...balances, meta: { ...balances.meta, pageSize: 100, totalPages } }],
    ]);
  };

  const table = () => page.table as DataTableProps<AdministrationStockBalanceDto>;

  afterEach(() => void vi.useRealTimers());
  beforeEach(() => {
    page.navigate.mockClear();
    page.at = 1;
    vi.mocked(useStockBalances).mockClear();
  });

  it('is drawn, and asked for, under the stock’s key alone and for a stock item alone', () => {
    expect(withStock([ALEX])).toContain(TITLE);
    expect(useStockBalances).toHaveBeenCalledExactlyOnceWith(ASKED);
    vi.mocked(useStockBalances).mockClear();
    expect(withStock([ALEX], 1, ['administrationItem.view'])).not.toContain(TITLE);
    const service = item({ stockTracked: false });
    expect(withStock([ALEX], 1, KEYS, service)).not.toContain(TITLE);
    expect(useStockBalances).not.toHaveBeenCalled();
  });

  it('gives each store a row: its name and code, what it holds, marked at the minimum in words, and the last day it moved', () => {
    const html = withStock([balanceRow(), ALEX]);
    expect(headings(html)).toEqual([
      ar('administration.stock.columns.warehouse'),
      ar('administration.stock.columns.onHand'),
      ar('administration.stock.columns.lastMovement'),
    ]);
    const low = rowOf(html, 'ALX-01');
    expect(text(low[0] ?? '')).toBe('مخزن الإسكندريةALX-01');
    expect(text(low[1] ?? '')).toBe(`2${ar('administration.stock.belowMin')}`);
    // Past midnight in Cairo, whose clock is the stock's.
    expect(text(low[2] ?? '')).toBe(formatYmd('2026-11-01', 'ar'));
    expect(text(rowOf(html, 'CAI-01')[1] ?? '')).toBe('40');
  });

  it('says what no balance takes off, as the stock’s page does, whatever the stores hold', () => {
    const said = `>${ar('administration.stock.issuedOnPaper')}</p>`;
    expect(withStock([ALEX])).toContain(said);
    expect(withStock([])).toContain(said);
    expect(withStock([ALEX], 1, ['administrationItem.view'])).not.toContain(said);
  });

  it('opens that store’s movements of the item from its row, on days that hold the last one', () => {
    // The 25th in Cairo, and still the 24th in Greenwich: thirty days start on the 26th of November.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T22:30:00.000Z') });
    withStock([ALEX]);
    table().onRowClick?.({ ...ALEX, lastMovementAt: '2026-11-25T10:00:00.000Z' });
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith(
      '/administration/stock/movements?item=i-1&warehouse=w-2&from=2026-11-25',
    );
    // One item is on a row for each store.
    expect(table().rowKey(ALEX)).not.toBe(table().rowKey(balanceRow()));
  });

  it('pages past the hundred stores one read gives, and shows no pager before', () => {
    expect(withStock([ALEX])).not.toContain(ar('common.pagination.next'));
    expect(withStock([ALEX], 2)).toContain(ar('common.pagination.next'));
  });

  it('goes back to the last page there is from one past it, once its own answer is in', () => {
    const read = vi.mocked(useStockBalances);
    page.at = 3;
    answerOnce(read, pageOf([], 30));
    render(KEYS);
    expect(pageTold()).toMatchObject({ page: 3, rows: 0, totalPages: 2, settled: true });
    pageTold()?.onPage(2);
    expect(page.turn).toHaveBeenCalledExactlyOnceWith(2);
    expectOwnAnswerFirst({
      read,
      draw: (at) => {
        page.at = at;
        return render(KEYS);
      },
      row: ALEX,
      waits: () => table().loading === true,
    });
  });

  it('says so when the item has moved nowhere, and fails alone, over the item it stands under', () => {
    expect(withStock([])).toContain(ar('administration.items.stock.empty'));
    const failed = render(KEYS, [[itemKey('i-1'), TONER]], [BALANCES]);
    expect(failed).toContain(ar('common.error.title'));
    expect(failed).toContain(ar('common.retry'));
    // Nor does it say so while its read is out.
    for (const html of [failed, render(KEYS)])
      expect(html).not.toContain(ar('administration.items.stock.empty'));
    expect(text(fact(failed, ar('administration.items.fields.minQty')))).toBe('2');
  });

  it('is another item’s own card, so the stores of the one before never stand under it', () => {
    expect(SOURCE).toContain('<ItemStock key={item.id} item={item} />');
  });
});
