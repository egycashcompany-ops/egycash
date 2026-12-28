// What is still to come to the reader's stores «بانتظار التوريد», proven against what it renders (P5 plan
// §4.1, §9.4; P5.W3a): the module's board frame, and a crumb to the register for whoever may read it; one
// row per line under the order AND the store it is of, in the server's order; the order's number as text,
// the supplier, the store, the day and the server's own word on a late one; the way to record what came of
// it, for whoever may open the form (P5.W3b); the drafts already written there; the three figures, with what
// was cancelled said; each filter sent by the server's names and written into the address; the order a link
// asked about; and what an empty list, an emptied page and a failed read each say.
//
// The suite runs in node with no DOM, so nothing is pressed in a page: the controls are watched, and a
// case runs what a press on one would run and reads where it takes the address.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as RouterModule from 'react-router-dom';
import type * as LastPageModule from '../../../shared/lib/useBackToLastPage';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as DataTableModule from '../../../shared/ui/DataTable';
import type * as FilterBarModule from '../../../shared/ui/FilterBar';
import type * as PaginationModule from '../../../shared/ui/Pagination';
import type * as SearchInputModule from '../../../shared/ui/SearchInput';
import type * as QueriesModule from '../api/goods-receipts-queries';
import type * as LinkChipModule from '../components/LinkChip';
import type * as ReferencePickerModule from '../components/ReferencePicker';
import {
  ErrorCodes,
  ListAdministrationReceivableQuerySchema,
  type AdministrationReceivableOrderDto,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { formatNumber } from '../../../shared/lib/format';
import { useBackToLastPage } from '../../../shared/lib/useBackToLastPage';
import { Button } from '../../../shared/ui/Button';
import { DataTable } from '../../../shared/ui/DataTable';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { Pagination } from '../../../shared/ui/Pagination';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { purchaseOrderKey, receivableKey } from '../api/administration-keys';
import { useReceivable } from '../api/goods-receipts-queries';
import { useSupplierFilterSearch } from '../api/suppliers-queries';
import { useWarehouseFilterSearch } from '../api/warehouses-queries';
import { isolatedLabel } from '../components/DocumentAttachments';
import { LinkChip } from '../components/LinkChip';
import { ReferencePicker } from '../components/ReferencePicker';
import { receivableLine, receivableOrder } from '../goods-receipt-fixtures';
import { formatYmd } from '../lib/purchase-request-view';
import { orderDetail } from '../purchase-order-fixtures';
import { ar, headings, pageOf, renderScreen, rowOf, text, warehouse } from '../screen-fixtures';
import { STORE } from '../stock-fixtures';
import { supplier } from '../supplier-fixtures';
import { ReceivableLinesPage } from './ReceivableLinesPage';

const goTo = vi.hoisted(() =>
  vi.fn<(sp: URLSearchParams, options?: { replace: boolean }) => void>(),
);
const navigate = vi.hoisted(() => vi.fn());
/** What the list answers in place of what the cache holds: a page kept from before, a retry watched. */
const list = vi.hoisted(() => ({ over: {} as Record<string, unknown> }));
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
vi.mock('../api/goods-receipts-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof QueriesModule>();
  return {
    ...actual,
    useReceivable: vi.fn((params: Parameters<typeof actual.useReceivable>[0]) => ({
      ...actual.useReceivable(params),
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
vi.mock('../../../shared/ui/Pagination', async (importOriginal) => {
  const actual = await importOriginal<typeof PaginationModule>();
  return { ...actual, Pagination: vi.fn(actual.Pagination) };
});
vi.mock('../../../shared/ui/SearchInput', async (importOriginal) => {
  const actual = await importOriginal<typeof SearchInputModule>();
  return { ...actual, SearchInput: vi.fn(actual.SearchInput) };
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
const SOURCE = readFileSync(join(HERE, 'ReceivableLinesPage.tsx'), 'utf8');

const VIEW = 'administrationGoodsReceipt.view';
const CREATE = 'administrationGoodsReceipt.create';
const STORES = 'administrationWarehouse.view';
const SUPPLIERS = 'administrationSupplier.view';
const ORDERS = 'administrationPurchaseOrder.view';
const P = 'administration.goodsReceipts';
const STOCK = 'administration.stockAdjustments';
const ORDER = 'administration.purchaseOrders';
const PATH = '/administration/goods-receipts/receivable';

const FIRST_PAGE = { page: 1, pageSize: 25 };
const ALEX = {
  warehouseId: 'w-2',
  code: 'ALX-01',
  name: { ar: 'مخزن الإسكندرية', en: 'Alexandria store' },
  branchName: { ar: 'فرع الإسكندرية', en: 'Alexandria branch' },
};
/** One order that brings goods to two stores, the later number first: an order no column gives. */
const LATER = receivableOrder({
  purchaseOrderId: 'po-9',
  purchaseOrderNumber: 'PO-2026-000009',
  supplier: { supplierId: 's-2', code: 'SUP-00002', name: { ar: 'المورد الثاني', en: 'Second' } },
  expectedDeliveryAt: '2026-12-21',
  isLate: true,
  lines: [
    receivableLine({
      poLineId: 'pl-9',
      itemCode: 'ITM-00050',
      itemName: { ar: 'حبر طابعة', en: 'Printer ink' },
      unitName: null,
      orderedQty: 1250,
      receivedQty: 0,
      cancelledQty: 50,
      toComeQty: 1200,
    }),
  ],
});
const AT_CAIRO = receivableOrder();
const AT_ALEX = receivableOrder({
  warehouse: ALEX,
  expectedDeliveryAt: null,
  lines: [
    receivableLine({ poLineId: 'pl-2', itemCode: 'ITM-00002' }),
    receivableLine({ poLineId: 'pl-3', itemCode: 'ITM-00003' }),
  ],
});
const DUE = [LATER, AT_CAIRO, AT_ALEX];

type Seed = readonly (readonly [readonly unknown[], unknown])[];
/** The first page of what was asked, holding `orders`. */
const due = (
  orders: AdministrationReceivableOrderDto[],
  asked: Record<string, unknown> = {},
): Seed[number] => [receivableKey({ ...FIRST_PAGE, ...asked }), pageOf(orders)];

const render = (
  keys: string[] = [CREATE],
  query = '',
  seed: Seed = [due(DUE)],
  failing: readonly (readonly unknown[])[] = [],
): string =>
  renderScreen({
    element: <ReceivableLinesPage />,
    route: PATH,
    path: `${PATH}${query}`,
    keys,
    seed,
    failing,
    failure: new ApiError(ErrorCodes.INTERNAL, 'x', 500),
  });

/** Each group's line: its id, and its markup. */
const groups = (html: string): [string, string][] =>
  [...html.matchAll(/<tr[^>]*data-row-group="([^"]+)"[^>]*>([\s\S]*?)<\/tr>/gu)].map((group) => [
    group[1] ?? '',
    group[2] ?? '',
  ]);
const groupOf = (html: string, id: string): string =>
  groups(html).find(([one]) => one === id)?.[1] ?? '';

const lastAsked = (): unknown => vi.mocked(useReceivable).mock.lastCall?.[0];
const table = () => vi.mocked(DataTable).mock.lastCall?.[0];
const searchBox = () =>
  vi
    .mocked(SearchInput)
    .mock.calls.map(([props]) => props)
    .findLast((props) => props.placeholder === ar(`${P}.receivable.searchPlaceholder`));
const picker = (key: string) =>
  vi
    .mocked(ReferencePicker)
    .mock.calls.map(([props]) => props)
    .findLast((props) => props.searchLabel === ar(key));
const store = () => picker(`${STOCK}.columns.warehouse`);
const supplierBox = () => picker(`${ORDER}.columns.supplier`);
const chip = (of: string) =>
  vi
    .mocked(LinkChip)
    .mock.calls.map(([props]) => props)
    .findLast((props) => props.of === of);
const addressAfter = (press: () => void): string => {
  press();
  return decodeURIComponent(String(goTo.mock.lastCall?.[0]));
};

beforeEach(() => {
  list.over = {};
  vi.clearAllMocks();
});
afterEach(() => vi.useRealTimers());

describe('what is still to come', () => {
  it('wears the module’s board frame, under the register for whoever may read it', () => {
    const html = render([CREATE, VIEW]);
    expect(html).toMatch(new RegExp(`<h1[^>]*>${ar(`${P}.receivable.title`)}</h1>`, 'u'));
    expect(html).toContain('href="/administration"');
    expect(html).toContain('href="/administration/goods-receipts"');
    // The page opens under `.create` alone, and the register under `.view`.
    const closed = render();
    expect(closed).not.toContain('href="/administration/goods-receipts"');
    expect(text(closed)).toContain(ar('administration.nav.goodsReceipts'));
    expect(SOURCE).toContain('<PageContainer fullHeight>');
    expect(SOURCE).toContain('<div className={BOARD_FRAME}>');
    expect(SOURCE).toContain('<div className={BOARD_TABLE_FILL_LOW}>');
    expect(table()?.stickyHead).toBe(true);
  });

  it('shows the six columns, each line as its order wrote it, and no price', () => {
    const html = render();
    expect(headings(html)).toEqual(
      [
        `${STOCK}.lines.itemCode`,
        `${STOCK}.lines.item`,
        `${STOCK}.lines.unit`,
        `${P}.receivable.ordered`,
        `${P}.receivable.received`,
        `${P}.lines.toCome`,
      ].map((key) => ar(key)),
    );
    const paper = rowOf(html, 'ITM-00001');
    expect(paper[0]).toBe(
      '<span class="whitespace-nowrap font-mono text-xs" dir="ltr">ITM-00001</span>',
    );
    expect(paper.slice(1, 3)).toEqual(['ورق تصوير', 'رزمة']);
    const figure = (qty: number): string =>
      `<span class="whitespace-nowrap tabular-nums">${formatNumber(qty, 'ar')}</span>`;
    expect(paper.slice(3)).toEqual([figure(100), figure(40), figure(60)]);
    expect(text(rowOf(html, 'ITM-00050')[2] ?? '')).toBe('—');
    expect(SOURCE).not.toMatch(/formatMoney|unitPrice|lineValue|currency/u);
  });

  it('says what was cancelled of a line, or its three figures would not add up', () => {
    const html = render();
    const said = ar(`${ORDER}.lines.cancelled`, { qty: formatNumber(50, 'ar') });
    const ink = rowOf(html, 'ITM-00050');
    expect(text(ink[3] ?? '')).toBe(`${formatNumber(1250, 'ar')}${said}`);
    expect(ink.slice(4).map(text)).toEqual([formatNumber(0, 'ar'), formatNumber(1200, 'ar')]);
    // Nothing is said of a line none of which was.
    expect(html.split(said.slice(0, said.indexOf(':'))).length - 1).toBe(1);
  });

  it('opens nothing from a row', () => {
    render([CREATE, VIEW]);
    expect(table()?.onRowClick).toBeUndefined();
  });
});

describe('«تسجيل الاستلام»', () => {
  it('opens the form on the order and the store of its own group, and says which in its name', () => {
    const html = render([CREATE, VIEW]);
    const buttons = vi.mocked(Button).mock.calls.map(([props]) => props);
    // One order due at two stores has two of them, each to its own store.
    expect(buttons.map((props) => props['aria-label'])).toEqual(
      DUE.map(({ purchaseOrderNumber, warehouse: { name } }) =>
        ar(`${P}.receivable.recordOf`, {
          number: isolatedLabel(purchaseOrderNumber),
          store: isolatedLabel(name.ar),
        }),
      ),
    );
    for (const { onClick } of buttons) (onClick as () => void)();
    expect(navigate.mock.calls.map(([to]) => to as string)).toEqual(
      ['po-9&warehouseId=w-1', 'po-1&warehouseId=w-1', 'po-1&warehouseId=w-2'].map(
        (of) => `/administration/goods-receipts/new?purchaseOrderId=${of}`,
      ),
    );
    for (const id of ['po-9:w-1', 'po-1:w-1', 'po-1:w-2']) {
      const said = [...groupOf(html, id).matchAll(/<button\b[^>]*>([^<]*)<\/button>/gu)];
      expect(said.map((m) => m[1])).toEqual(['تسجيل الاستلام']);
    }
  });

  it('stays beside a draft already written there, which only warns', () => {
    const drafted = receivableOrder({
      drafts: [{ id: 'gr-7', writtenBy: null, day: '2026-12-18' }],
    });
    const html = render([CREATE, VIEW], '', [due([drafted])]);
    expect(html).toContain('data-due-draft');
    expect(Button).toHaveBeenCalledOnce();
  });

  it('is for whoever may read the receipts too: the form asks for that first', () => {
    // `.create` alone opens this page and not the form. The other alone never stands here: the guard asks it.
    for (const keys of [[CREATE], [VIEW]]) {
      expect(render(keys), keys.join()).not.toContain('تسجيل الاستلام');
      expect(Button, keys.join()).not.toHaveBeenCalled();
    }
  });
});

describe('the line over an order at a store', () => {
  it('heads each store’s lines apart, in the server’s own order, with how many there are', () => {
    const html = render();
    // One order due at two stores is two groups, and the later number stays first.
    expect(groups(html).map(([id]) => id)).toEqual(['po-9:w-1', 'po-1:w-1', 'po-1:w-2']);
    expect(groupOf(html, 'po-1:w-1')).toContain('CAI-01');
    expect(groupOf(html, 'po-1:w-2')).toContain('ALX-01');
    expect(text(groupOf(html, 'po-1:w-2'))).toMatch(new RegExp(`${formatNumber(2, 'ar')}$`, 'u'));
    const at = ['ITM-00050', 'ITM-00001', 'ITM-00002', 'ITM-00003'].map((one) => html.indexOf(one));
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(SOURCE).not.toMatch(/\.(sort|toSorted)\(|sortable|onSortChange/u);
  });

  it('names the order, who brings it, the store and the day, each in its own direction', () => {
    // The orders' key changes nothing here: the number of the order is text for everybody.
    const html = render([CREATE, VIEW, ORDERS]);
    const cairo = groupOf(html, 'po-1:w-1');
    expect(cairo).toContain(
      '<span dir="ltr" class="whitespace-nowrap font-mono text-xs">PO-2026-000001</span>',
    );
    expect(cairo).toContain('<span dir="auto">المتحدة للتوريدات</span>');
    expect(cairo).toContain(
      '<span>مخزن القاهرة الرئيسي <span dir="ltr" class="whitespace-nowrap font-mono text-xs">CAI-01</span></span>',
    );
    const delivery = `${ar(`${ORDER}.columns.delivery`)}: `;
    expect(cairo).toContain(
      `<span class="whitespace-nowrap">${delivery}${formatYmd('2026-12-28', 'ar')}</span>`,
    );
    expect(cairo).not.toContain('<a ');
    expect(html).not.toContain('href="/administration/purchase-orders');
    // With no day on it, neither the word nor a dash stands for one.
    const alex = text(groupOf(html, 'po-1:w-2'));
    expect(alex).not.toContain(delivery.trim());
    expect(alex).not.toContain('—');
    // Kept within a phone's screen: the table pins it to the start edge.
    expect(cairo).toContain('max-w-[calc(100vw-8rem)]');
  });

  it('calls one late on the server’s word, whatever the day here', () => {
    const late = ar(`${P}.receivable.late`);
    // Long after both days: a browser's own clock would call both late.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-06-01T10:00:00Z') });
    const html = render();
    expect(text(groupOf(html, 'po-9:w-1'))).toContain(late);
    expect(text(groupOf(html, 'po-1:w-1'))).not.toContain(late);
    // And long before: the server's word stands.
    vi.setSystemTime(new Date('2026-01-01T10:00:00Z'));
    expect(text(groupOf(render(), 'po-9:w-1'))).toContain(late);
  });

  it('says each draft already written there, its record opened for whoever may read it', () => {
    const drafts = [
      { id: 'gr-7', writtenBy: { ar: 'سامي فؤاد', en: 'Samy Fouad' }, day: '2026-12-24' },
      { id: 'gr-8', writtenBy: null, day: '2026-12-26' },
    ];
    const seed = [due([receivableOrder({ drafts }), AT_ALEX])];
    const by = ar(`${P}.receivable.draftBy`, {
      name: isolatedLabel('سامي فؤاد'),
      day: formatYmd('2026-12-24', 'ar'),
    });
    // The account is gone: the draft is still told, by its day.
    const of = ar(`${P}.receivable.draftOf`, { day: formatYmd('2026-12-26', 'ar') });
    const said = (html: string): string[] =>
      [...html.matchAll(/<span data-due-draft=""[^>]*>([\s\S]*?)<\/span>/gu)].map(
        (one) => one[1] ?? '',
      );
    const reader = said(groupOf(render([CREATE, VIEW], '', seed), 'po-1:w-1'));
    expect(reader.map(text)).toEqual([by, of]);
    expect(reader[0]).toContain('href="/administration/goods-receipts/gr-7"');
    expect(reader[1]).toContain('href="/administration/goods-receipts/gr-8"');
    const html = render([CREATE], '', seed);
    // Without the key that reads a receipt: the same words, and nothing to press.
    expect(said(groupOf(html, 'po-1:w-1'))).toEqual([by, of]);
    expect(said(groupOf(html, 'po-1:w-2'))).toEqual([]);
  });
});

const ID = '6750f1c2a4b5c6d7e8f90a1b';
const ALL = 'q=PO&warehouse=w-1&supplier=s-1&purchaseOrderId=po-1';
const ASKED = {
  search: 'PO',
  warehouseId: 'w-1',
  supplierId: 's-1',
  purchaseOrderId: 'po-1',
};
const MAY = [CREATE, STORES, SUPPLIERS];

describe('its filters', () => {
  it('are sent by the server’s own names, and none on a bare visit', () => {
    render();
    expect(lastAsked()).toEqual(FIRST_PAGE);
    expect(vi.mocked(FilterBar).mock.lastCall?.[0].hasActiveFilters).toBe(false);
    expect(LinkChip).not.toHaveBeenCalled();
    const asked = { search: 'PO', warehouseId: ID, supplierId: ID, purchaseOrderId: ID };
    render([CREATE], `?q=PO&warehouse=${ID}&supplier=${ID}&purchaseOrderId=${ID}`, []);
    expect(lastAsked()).toEqual({ ...FIRST_PAGE, ...asked });
    // Its query is strict: a name it does not know is refused.
    expect(ListAdministrationReceivableQuerySchema.safeParse(lastAsked()).success).toBe(true);
    expect(searchBox()?.value).toBe('PO');
  });

  it('are kept across visits by one constant: never the page, nor the order a link asked about', () => {
    expect(SOURCE).toContain(
      "const REMEMBERED_FILTERS = ['q', 'warehouse', 'supplier', 'size'] as const;",
    );
    expect(SOURCE).toContain('useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);');
  });

  it('each change the address, from its first page again, and a page or its size alone', () => {
    render(MAY, `?${ALL}&page=2&size=50`, [
      [receivableKey({ page: 2, pageSize: 50, ...ASKED }), pageOf([AT_CAIRO], 120)],
    ]);
    const pages = vi.mocked(Pagination).mock.lastCall?.[0];
    const without = (key: string): string =>
      ALL.split('&')
        .filter((one) => !one.startsWith(`${key}=`))
        .join('&');
    for (const [press, address] of [
      [() => searchBox()?.onChange('PO-2026'), `${ALL.replace('q=PO', 'q=PO-2026')}&size=50`],
      [() => searchBox()?.onChange(''), `${without('q')}&size=50`],
      [
        () => store()?.onChange('w-9', 'x', warehouse({ id: 'w-9' })),
        `${ALL.replace('w-1', 'w-9')}&size=50`,
      ],
      [() => store()?.onChange('', ''), `${without('warehouse')}&size=50`],
      [
        () => supplierBox()?.onChange('s-9', 'x', supplier({ id: 's-9' })),
        `${ALL.replace('s-1', 's-9')}&size=50`,
      ],
      [() => supplierBox()?.onChange('', ''), `${without('supplier')}&size=50`],
      [() => chip('order')?.onClear(), `${without('purchaseOrderId')}&size=50`],
      [() => vi.mocked(FilterBar).mock.lastCall?.[0].onClear?.(), 'size=50'],
      [() => pages?.onPageChange(3), `${ALL}&page=3&size=50`],
      [() => pages?.onPageSizeChange?.(100), `${ALL}&size=100`],
    ] as const) {
      expect(addressAfter(press)).toBe(address);
      // Pushed, so that Back undoes it.
      expect(goTo.mock.lastCall?.[1]).toBeUndefined();
    }
  });

  it('name the store and the supplier by a group, in a box that finds the retired ones too', () => {
    const at = '?warehouse=w-1&supplier=s-1';
    const seed = [due([AT_CAIRO], { warehouseId: 'w-1', supplierId: 's-1' })];
    render(MAY, at, seed);
    expect(store()).toMatchObject({ value: 'w-1', valueLabel: STORE.name.ar });
    expect(store()?.useSearch).toBe(useWarehouseFilterSearch);
    expect(supplierBox()).toMatchObject({ value: 's-1', valueLabel: 'المتحدة للتوريدات' });
    expect(supplierBox()?.useSearch).toBe(useSupplierFilterSearch);
    expect(LinkChip).not.toHaveBeenCalled();
    // For whoever may not search them, each is a chip, taken off alone.
    render([CREATE], at, seed);
    expect(['warehouse', 'supplier'].map((of) => chip(of)?.label)).toEqual([
      STORE.name.ar,
      'المتحدة للتوريدات',
    ]);
    expect(addressAfter(() => chip('warehouse')?.onClear())).toBe('supplier=s-1');
    expect(addressAfter(() => chip('supplier')?.onClear())).toBe('warehouse=w-1');
    render([CREATE], at, []);
    expect(chip('supplier')?.label).toBe(ar(`${P}.filters.supplier`));
  });

  it('are not named by a group kept from another address, and keep the pick they were given', () => {
    // After Back the groups shown are the address's before, until this one is answered.
    list.over = { data: pageOf(DUE), isLoading: false, isPlaceholderData: true };
    render(MAY, '?warehouse=w-9&supplier=s-9&purchaseOrderId=po-0', []);
    expect(store()).toMatchObject({
      value: 'w-9',
      valueLabel: ar('administration.stock.filters.warehouse'),
    });
    expect(supplierBox()).toMatchObject({
      value: 's-9',
      valueLabel: ar(`${P}.filters.supplier`),
    });
    expect(chip('order')?.number).toBeUndefined();
    // A pick is named before its groups come: each filter keeps the one it was given.
    expect(SOURCE).toContain('store.pick(id, row);');
    expect(SOURCE).toContain('supplier.pick(id, row);');
  });

  it('say the order a link asked about by its number, and that it is one where none can be read', () => {
    const at = '?purchaseOrderId=po-1';
    const asked = { purchaseOrderId: 'po-1' };
    render([CREATE], at, [due([AT_CAIRO], asked)]);
    expect(chip('order')).toMatchObject({
      label: ar(`${P}.filters.orderIs`),
      number: 'PO-2026-000001',
      clearLabel: ar(`${P}.filters.clearOrder`),
    });
    const record = [purchaseOrderKey('po-1'), orderDetail({ number: 'PO-2026-000001' })] as const;
    render([CREATE, ORDERS], at, [due([], asked), record]);
    expect(chip('order')?.number).toBe('PO-2026-000001');
    render([CREATE], at, [due([], asked), record]);
    expect(chip('order')?.number).toBeUndefined();
    expect(chip('order')?.label).toBe(ar(`${P}.filters.order`));
  });
});

describe('an empty list, an emptied page and a failed read', () => {
  it('says that nothing is still to come in the branch chosen, or on the order a link asked about there, or that nothing matches', () => {
    for (const [query, asked, sentence] of [
      ['', {}, 'empty'],
      ['?purchaseOrderId=po-1', { purchaseOrderId: 'po-1' }, 'emptyOrder'],
      ['?q=PO', { search: 'PO' }, 'emptyFiltered'],
      ['?warehouse=w-1', { warehouseId: 'w-1' }, 'emptyFiltered'],
      ['?supplier=s-1', { supplierId: 's-1' }, 'emptyFiltered'],
      // The order may still bring goods that this search does not find.
      ['?purchaseOrderId=po-1&q=x', { purchaseOrderId: 'po-1', search: 'x' }, 'emptyFiltered'],
      [
        '?purchaseOrderId=po-1&warehouse=w-1',
        { purchaseOrderId: 'po-1', warehouseId: 'w-1' },
        'emptyFiltered',
      ],
    ] as const) {
      const html = render([CREATE], query, [due([], asked)]);
      expect(table()?.empty, query).toBe(ar(`${P}.receivable.${sentence}`));
      expect(text(html), query).toContain(ar(`${P}.receivable.${sentence}`));
      expect(vi.mocked(FilterBar).mock.lastCall?.[0].hasActiveFilters, query).toBe(query !== '');
    }
    expect(Pagination).not.toHaveBeenCalled();
  });

  it('goes back to the last page there is once everything on it came', () => {
    render([CREATE], '?page=2', [[receivableKey({ page: 2, pageSize: 25 }), pageOf([], 25)]]);
    const emptied = vi.mocked(useBackToLastPage).mock.lastCall?.[0];
    expect(emptied).toMatchObject({ page: 2, rows: 0, totalPages: 1, settled: true });
    // Replaced, or Back would lead to the emptied page again.
    emptied?.onPage(1);
    expect(goTo.mock.lastCall?.[0].toString()).toBe('');
    expect(goTo.mock.lastCall?.[1]).toEqual({ replace: true });
    emptied?.onPage(3);
    expect(goTo.mock.lastCall?.[0].toString()).toBe('page=3');
    // To the last one there is, which need not be the first.
    render([CREATE], '?page=4', [[receivableKey({ page: 4, pageSize: 25 }), pageOf([], 30)]]);
    expect(vi.mocked(useBackToLastPage).mock.lastCall?.[0]).toMatchObject({
      page: 4,
      totalPages: 2,
    });
    // It counts orders at a store, as the server pages them, and not their lines.
    render([CREATE], '?page=2', [
      [receivableKey({ page: 2, pageSize: 25 }), pageOf([AT_ALEX], 26)],
    ]);
    expect(vi.mocked(useBackToLastPage).mock.lastCall?.[0]).toMatchObject({ page: 2, rows: 1 });
  });

  it('stays, and says nothing is due, only once this page’s own answer is in', () => {
    const none = pageOf([]);
    for (const [over, loading] of [
      [{ data: none, isPlaceholderData: true }, true],
      // An empty answer kept from before, read again now: more may be due there since.
      [{ data: none, isFetching: true }, true],
      [{ data: undefined, isLoading: true }, true],
      [{ data: none, isError: true }, false],
    ] as const) {
      list.over = over;
      render([CREATE], '?page=2', [[receivableKey({ page: 2, pageSize: 25 }), none]]);
      expect(vi.mocked(useBackToLastPage).mock.lastCall?.[0].settled).toBe(false);
      expect(table()?.loading, JSON.stringify(over)).toBe(loading);
    }
    // Lines stay on the screen while the next page loads.
    list.over = {
      data: pageOf(DUE),
      isLoading: false,
      isPlaceholderData: true,
      isFetching: true,
    };
    expect(render([CREATE], '?page=2', [])).toContain('ITM-00001');
  });

  it('says a failed read in the table, with a retry, and never that nothing is due', () => {
    const refetch = vi.fn();
    list.over = { refetch };
    const failed = render([CREATE], '', [], [receivableKey(FIRST_PAGE)]);
    expect(failed).toContain(ar('common.retry'));
    table()?.onRetry?.();
    expect(refetch).toHaveBeenCalledOnce();
    // Nor while the first read is out.
    for (const html of [failed, render([CREATE], '', [])])
      expect(text(html)).not.toContain(ar(`${P}.receivable.empty`));
    // And over lines already read: whoever hears no signal is served by the read on coming back, so one
    // that fails would leave the figures as they were with nothing said.
    list.over = { data: pageOf(DUE), isLoading: false, isError: true, error: new Error('x') };
    expect(render([CREATE], '', [])).toContain(ar('common.retry'));
  });
});
