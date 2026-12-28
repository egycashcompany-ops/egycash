// The register of the goods receipts, proven against what it renders (P5 plan §9.4; P5.W3a): the module's
// board frame under the sidebar row's title, with the way to what is still to come for whoever may
// receive, and no «new»; its eight columns in order, and the branch among them for whoever reads more than
// one; a receipt without a number said in words, one with refused goods marked, and the order's number no
// link; each filter sent by the server's names and written into the address, the days labelled as the
// posting's; the supplier and the item searched among the retired ones and those no store keeps; the order
// a link asked about on a chip; a row, an empty register, an emptied page and a failed read; and the file, for
// who holds its key, under the filters the list was asked with (P5.W6a). What the store's filter, the
// supplier's and the day boxes do by themselves is proven where each was first drawn.
//
// The suite runs in node with no DOM, so nothing is pressed in a page: the controls are watched, and a
// case runs what a press on one would run and reads where it takes the address.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as RouterModule from 'react-router-dom';
import type * as LastPageModule from '../../../shared/lib/useBackToLastPage';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as DataTableModule from '../../../shared/ui/DataTable';
import type * as FilterBarModule from '../../../shared/ui/FilterBar';
import type * as MultiSelectModule from '../../../shared/ui/MultiSelect';
import type * as PaginationModule from '../../../shared/ui/Pagination';
import type * as SearchInputModule from '../../../shared/ui/SearchInput';
import type * as FormModule from '../../../shared/ui/form';
import type * as QueriesModule from '../api/goods-receipts-queries';
import type * as LinkChipModule from '../components/LinkChip';
import type * as ReferencePickerModule from '../components/ReferencePicker';
import {
  ADMINISTRATION_POSTING_STATUSES,
  ErrorCodes,
  ListAdministrationGoodsReceiptsQuerySchema,
  type AdministrationGoodsReceiptDto,
  type MeDto,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatDate, formatNumber } from '../../../shared/lib/format';
import { Button } from '../../../shared/ui/Button';
import { DataTable, type DataTableProps } from '../../../shared/ui/DataTable';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { Pagination } from '../../../shared/ui/Pagination';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { Input } from '../../../shared/ui/form';
import { toast } from '../../../shared/ui/toast/toast-store';
import { goodsReceiptListKey, itemKey, purchaseOrderKey } from '../api/administration-keys';
import { useItemFilterSearch } from '../api/catalog-queries';
import * as receiptsApi from '../api/goods-receipts-api';
import { useGoodsReceipts } from '../api/goods-receipts-queries';
import { useSupplierFilterSearch } from '../api/suppliers-queries';
import { LinkChip } from '../components/LinkChip';
import { ReferencePicker } from '../components/ReferencePicker';
import { receiptRow } from '../goods-receipt-fixtures';
import { expectOwnAnswerFirst, expectWayBack } from '../last-page-fixtures';
import { orderDetail } from '../purchase-order-fixtures';
import {
  ar,
  headings,
  item,
  pageOf,
  renderScreen,
  rowOf,
  text,
  warehouse,
  withBranchChosen,
} from '../screen-fixtures';
import { STORE } from '../stock-fixtures';
import { supplier } from '../supplier-fixtures';
import { GoodsReceiptsPage } from './GoodsReceiptsPage';

const goTo = vi.hoisted(() =>
  vi.fn<(sp: URLSearchParams, options?: { replace: boolean }) => void>(),
);
const navigate = vi.hoisted(() => vi.fn<(to: string) => void>());
/** What the list answers in place of what the cache holds: a page kept from before, a retry watched. */
const list = vi.hoisted(() => ({ over: {} as Record<string, unknown> }));
/** The item's pick, and whether the file is being written, as the page keeps them between two drawings. */
const kept = vi.hoisted(() => ({ picked: null as unknown, exporting: false as unknown }));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    // The page's two states of its own: the store's and the supplier's picks are their hooks'.
    useState: (initial: unknown) => {
      if (!/^\s*at GoodsReceiptsPage /u.test(new Error().stack?.split('\n')[2] ?? ''))
        return actual.useState(initial);
      return initial === false
        ? [kept.exporting, (next: unknown) => (kept.exporting = next)]
        : [kept.picked ?? initial, (next: unknown) => (kept.picked = next)];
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
vi.mock('../api/goods-receipts-api', async (importOriginal) => ({
  ...(await importOriginal<typeof receiptsApi>()),
  exportGoodsReceipts: vi.fn(),
}));
vi.mock('../api/goods-receipts-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof QueriesModule>();
  return {
    ...actual,
    useGoodsReceipts: vi.fn((params: Parameters<typeof actual.useGoodsReceipts>[0]) => ({
      ...actual.useGoodsReceipts(params),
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
vi.mock('../../../shared/ui/MultiSelect', async (importOriginal) => {
  const actual = await importOriginal<typeof MultiSelectModule>();
  return { ...actual, MultiSelect: vi.fn(actual.MultiSelect) };
});
vi.mock('../../../shared/ui/Pagination', async (importOriginal) => {
  const actual = await importOriginal<typeof PaginationModule>();
  return { ...actual, Pagination: vi.fn(actual.Pagination) };
});
vi.mock('../../../shared/ui/SearchInput', async (importOriginal) => {
  const actual = await importOriginal<typeof SearchInputModule>();
  return { ...actual, SearchInput: vi.fn(actual.SearchInput) };
});
vi.mock('../../../shared/ui/form', async (importOriginal) => {
  const actual = await importOriginal<typeof FormModule>();
  const { createElement } = await vi.importActual<typeof ReactModule>('react');
  return {
    ...actual,
    Input: vi.fn((props: Parameters<typeof actual.Input>[0]) => createElement(actual.Input, props)),
  };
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
const SOURCE = readFileSync(join(HERE, 'GoodsReceiptsPage.tsx'), 'utf8');

const VIEW = 'administrationGoodsReceipt.view';
const CREATE = 'administrationGoodsReceipt.create';
const STORES = 'administrationWarehouse.view';
const SUPPLIERS = 'administrationSupplier.view';
const ITEMS = 'administrationItem.view';
const ORDERS = 'administrationPurchaseOrder.view';
const P = 'administration.goodsReceipts';
const STOCK = 'administration.stockAdjustments';
const ORDER = 'administration.purchaseOrders';
const DAYS = 'administration.openingBalances.filters';
const PATH = '/administration/goods-receipts';

const FIRST_PAGE = { page: 1, pageSize: 25 };
const POSTED = receiptRow();
const DRAFT = receiptRow({
  id: 'gr-2',
  number: null,
  status: 'draft',
  deliveryNoteNo: null,
  lineCount: 0,
  hasRejected: false,
  postedAt: null,
});
const CANCELLED = receiptRow({
  id: 'gr-3',
  number: null,
  status: 'cancelled',
  postedAt: null,
  hasRejected: false,
  warehouse: {
    warehouseId: 'w-2',
    code: 'ALX-01',
    name: { ar: 'مخزن الإسكندرية', en: 'Alexandria store' },
    branchName: { ar: 'فرع الإسكندرية', en: 'Alexandria branch' },
  },
});

type Seed = readonly (readonly [readonly unknown[], unknown])[];
/** The first page of what was asked, holding `rows`. */
const listed = (
  asked: Record<string, unknown>,
  rows: AdministrationGoodsReceiptDto[],
): Seed[number] => [goodsReceiptListKey({ ...FIRST_PAGE, ...asked }), pageOf(rows)];

const render = (
  path = PATH,
  seed: Seed = [listed({}, [POSTED, DRAFT, CANCELLED])],
  keys: string[] = [VIEW],
  {
    failing = [],
    me = {},
  }: { failing?: readonly (readonly unknown[])[]; me?: Partial<MeDto> } = {},
): string =>
  renderScreen({
    element: <GoodsReceiptsPage />,
    route: PATH,
    path,
    keys,
    seed,
    failing,
    failure: new ApiError(ErrorCodes.INTERNAL, 'x', 500),
    me,
  });

/** A reader whose receipts' key reaches these branches. */
const reaching = (branchIds: string[]): Partial<MeDto> =>
  ({
    permissions: { [VIEW]: 'branch' },
    branchId: branchIds[0],
    branchIds,
  }) as Partial<MeDto>;

const lastAsked = (): unknown => vi.mocked(useGoodsReceipts).mock.lastCall?.[0];
const table = (): DataTableProps<AdministrationGoodsReceiptDto> =>
  vi.mocked(DataTable).mock.lastCall?.[0] as DataTableProps<AdministrationGoodsReceiptDto>;
/** The bar's own search: each reference box holds another. */
const searchBox = () =>
  vi
    .mocked(SearchInput)
    .mock.calls.map(([props]) => props)
    .findLast((props) => props.placeholder === ar(`${P}.searchPlaceholder`));
const NAMES = {
  warehouse: `${STOCK}.columns.warehouse`,
  supplier: `${ORDER}.columns.supplier`,
  item: `${STOCK}.lines.item`,
} as const;
const picker = (name: keyof typeof NAMES) =>
  vi
    .mocked(ReferencePicker)
    .mock.calls.map(([props]) => props)
    .findLast((props) => props.searchLabel === ar(NAMES[name]));
const chip = (of: string) =>
  vi
    .mocked(LinkChip)
    .mock.calls.map(([props]) => props)
    .findLast((props) => props.of === of);
const day = (name: 'from' | 'to') =>
  vi
    .mocked(Input)
    .mock.calls.map(([props]) => props)
    .findLast((props) => props['aria-label'] === ar(`${DAYS}.${name === 'to' ? 'toLabel' : name}`));
const addressAfter = (press: () => void): string => {
  press();
  return decodeURIComponent(String(goTo.mock.lastCall?.[0]));
};

const EIGHT = [
  `${STOCK}.columns.number`,
  `${STOCK}.columns.status`,
  `${ORDER}.sections.order`,
  `${ORDER}.columns.supplier`,
  `${STOCK}.columns.warehouse`,
  `${P}.fields.deliveryNoteNo`,
  `${STOCK}.columns.lines`,
  `${STOCK}.fields.postedAt`,
].map((key) => ar(key));

beforeEach(() => {
  list.over = {};
  Object.assign(kept, { picked: null, exporting: false });
  vi.clearAllMocks();
});

describe('the register of goods receipts', () => {
  it('wears the module’s board frame, titled as its sidebar row', () => {
    const html = render();
    expect(html).toMatch(
      new RegExp(`<h1[^>]*>${ar('administration.nav.goodsReceipts')}</h1>`, 'u'),
    );
    expect(html).toContain('href="/administration"');
    expect(SOURCE).toContain('<PageContainer fullHeight>');
    expect(SOURCE).toContain('<div className={BOARD_FRAME}>');
    expect(SOURCE).toContain('<div className={BOARD_TABLE_FILL_LOW}>');
    expect(table().stickyHead).toBe(true);
  });

  it('opens what is still to come for whoever may receive, and offers no «new» to anybody', () => {
    const inHeader = (...keys: string[]) => {
      vi.mocked(Button).mockClear();
      render(undefined, undefined, [VIEW, ...keys]);
      return vi
        .mocked(Button)
        .mock.calls.map(([props]) => props)
        .filter((props) => props.size === 'sm');
    };
    expect(inHeader()).toEqual([]);
    const [due, ...others] = inHeader(CREATE);
    expect(others).toEqual([]);
    expect(due?.children).toBe(ar(`${P}.receivable.title`));
    // It opens another list, and starts nothing.
    expect(due?.variant).toBe('secondary');
    due?.onClick?.({} as never);
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/administration/goods-receipts/receivable');
    // A receipt starts from an order and a store.
    expect(SOURCE).not.toContain('goods-receipts/new');
  });

  it('says of one branch’s receipts no branch, and names it to whoever reads several', () => {
    const head = (me: Partial<MeDto>): string[] =>
      headings(render(undefined, undefined, undefined, { me }));
    expect(head(reaching(['b-1']))).toEqual(EIGHT);
    const nine = [...EIGHT.slice(0, 5), ar(`${STOCK}.columns.branch`), ...EIGHT.slice(5)];
    expect(head(reaching(['b-1', 'b-2']))).toEqual(nine);
    // Everybody's, for the organization's reader, until one branch is chosen in the top bar.
    expect(headings(render())).toEqual(nine);
    expect(rowOf(render(), 'GRN-2026-000001')[5]).toBe('فرع القاهرة');
    expect(withBranchChosen(() => headings(render()))).toEqual(EIGHT);
  });

  it('shows in each cell what it is, in its own direction', () => {
    // The orders' key changes nothing here: the number of the order is text for everybody.
    const html = render(undefined, undefined, [VIEW, ORDERS], { me: reaching(['b-1']) });
    const cells = rowOf(html, 'GRN-2026-000001');
    expect(cells[0]).toBe(
      '<span class="whitespace-nowrap font-mono text-xs" dir="ltr">GRN-2026-000001</span>',
    );
    // What was refused stands beside where the receipt stands.
    expect(text(cells[1] ?? '')).toBe(
      `${ar('administration.postingStatus.posted')}${ar(`${P}.rejected`)}`,
    );
    expect(cells[2]).toBe(
      '<span class="whitespace-nowrap font-mono text-xs" dir="ltr">PO-2026-000001</span>',
    );
    expect(cells[3]).toBe('<span dir="auto">المتحدة للتوريدات</span>');
    // The store's code stands under its name: two may share one.
    expect(cells[4]).toMatch(
      /^<span class="block">مخزن القاهرة الرئيسي<\/span><span class="block [^"]*"><span dir="ltr" class="whitespace-nowrap font-mono">CAI-01<\/span><\/span>$/u,
    );
    // As the supplier wrote it, in whichever direction that runs.
    expect(cells[5]).toBe('<span dir="auto">DN-77/ب</span>');
    expect(cells[6]).toBe(
      `<span class="whitespace-nowrap tabular-nums">${formatNumber(2, 'ar')}</span>`,
    );
    expect(cells[7]).toBe(
      `<span class="whitespace-nowrap">${formatDate(POSTED.postedAt ?? '', 'ar')}</span>`,
    );
    expect(html).not.toContain('href="/administration/purchase-orders');
  });

  it('holds no price and no word that one is hidden, whoever reads it', () => {
    expect(SOURCE).not.toMatch(/formatMoney|unitPrice|lineValue|currency/u);
  });

  it('says one without a number in words, and a dash for what it does not say yet', () => {
    const html = render(undefined, undefined, undefined, { me: reaching(['b-1']) });
    const draft = rowOf(html, ar(`${STOCK}.unnumbered`));
    expect(text(draft[0] ?? '')).toBe(ar(`${STOCK}.unnumbered`));
    expect(draft[0]).not.toContain('dir="ltr"');
    expect(text(draft[1] ?? '')).toBe(ar('administration.postingStatus.draft'));
    expect([5, 6, 7].map((cell) => text(draft[cell] ?? ''))).toEqual([
      '—',
      formatNumber(0, 'ar'),
      '—',
    ]);
    const cancelled = rowOf(html, 'مخزن الإسكندرية');
    expect(text(cancelled[0] ?? '')).toBe(ar(`${STOCK}.noNumber`));
    expect(text(cancelled[1] ?? '')).toBe(ar('administration.postingStatus.cancelled'));
  });
});

const ID = '6750f1c2a4b5c6d7e8f90a1b';
const ALL =
  'q=GRN&status=posted&warehouse=w-1&supplier=s-1&item=i-1&from=2026-12-01&to=2026-12-31&purchaseOrderId=po-1';
const MAY = [VIEW, STORES, SUPPLIERS, ITEMS];

describe('its filters', () => {
  it('are sent by the server’s own names, a word that is no status left out', () => {
    const asked = {
      search: 'GRN-2026',
      status: 'posted,draft',
      warehouseId: ID,
      supplierId: ID,
      purchaseOrderId: ID,
      itemId: ID,
      from: '2026-12-01',
      to: '2026-12-31',
    };
    const html = render(
      `${PATH}?q=GRN-2026&status=posted,rejected,draft&warehouse=${ID}&supplier=${ID}&item=${ID}&purchaseOrderId=${ID}&from=2026-12-01&to=2026-12-31`,
      [listed(asked, [POSTED])],
    );
    expect(html).toContain('GRN-2026-000001');
    expect(lastAsked()).toEqual({ ...FIRST_PAGE, ...asked });
    // Its query is strict: a name it does not know is refused.
    expect(ListAdministrationGoodsReceiptsQuerySchema.safeParse(lastAsked()).success).toBe(true);
    // Each control shows what the address holds, so no list is narrowed unsaid.
    const states = vi.mocked(MultiSelect).mock.lastCall?.[0];
    expect(states?.options).toEqual(
      ADMINISTRATION_POSTING_STATUSES.map((status) => ({
        value: status,
        label: ar(`administration.postingStatus.${status}`),
      })),
    );
    expect(states?.value).toEqual(['posted', 'draft']);
    expect(searchBox()?.value).toBe('GRN-2026');
    expect([day('from')?.value, day('to')?.value]).toEqual(['2026-12-01', '2026-12-31']);
    // Neither day passes the other.
    expect([day('from')?.max, day('to')?.min]).toEqual(['2026-12-31', '2026-12-01']);
  });

  it('call their days the posting’s, for they leave every draft out', () => {
    const html = render();
    expect(text(html)).toContain(ar(`${DAYS}.from`));
    expect(ar(`${DAYS}.from`)).toContain('الترحيل');
    expect(ar(`${DAYS}.toLabel`)).toContain('الترحيل');
    expect([day('from'), day('to')]).not.toContain(undefined);
  });

  it('are none on a bare visit, and none that the address holds and no calendar has', () => {
    for (const path of [PATH, `${PATH}?from=yesterday&to=2026-02-30&status=nonsense`]) {
      render(path);
      expect(lastAsked(), path).toEqual(FIRST_PAGE);
      expect(vi.mocked(FilterBar).mock.lastCall?.[0].hasActiveFilters, path).toBe(false);
      expect([day('from')?.value, day('to')?.value], path).toEqual(['', '']);
    }
    expect(LinkChip).not.toHaveBeenCalled();
  });

  it('are kept across visits by one constant: never the page, nor the order a link asked about', () => {
    expect(/const REMEMBERED_FILTERS = \[([^\]]*)\] as const;/u.exec(SOURCE)?.[1]).toBe(
      "\n  'q',\n  'status',\n  'warehouse',\n  'supplier',\n  'item',\n  'from',\n  'to',\n  'size',\n",
    );
    expect(SOURCE).toContain('useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);');
  });

  it('each change the address, from its first page again, and a page or its size alone', () => {
    const asked = {
      page: 2,
      pageSize: 50,
      search: 'GRN',
      status: 'posted',
      warehouseId: 'w-1',
      supplierId: 's-1',
      purchaseOrderId: 'po-1',
      itemId: 'i-1',
      from: '2026-12-01',
      to: '2026-12-31',
    };
    render(
      `${PATH}?${ALL}&page=2&size=50`,
      [[goodsReceiptListKey(asked), pageOf([POSTED], 120)]],
      MAY,
    );
    const states = vi.mocked(MultiSelect).mock.lastCall?.[0];
    const pages = vi.mocked(Pagination).mock.lastCall?.[0];
    const without = (key: string): string =>
      ALL.split('&')
        .filter((one) => !one.startsWith(`${key}=`))
        .join('&');
    for (const [press, address] of [
      [() => searchBox()?.onChange('GRN-2026'), `${ALL.replace('q=GRN', 'q=GRN-2026')}&size=50`],
      [() => searchBox()?.onChange(''), `${without('q')}&size=50`],
      [
        () => states?.onChange(['draft', 'posted']),
        `${ALL.replace('=posted', '=draft,posted')}&size=50`,
      ],
      [() => states?.onChange([]), `${without('status')}&size=50`],
      [
        () => picker('warehouse')?.onChange('w-9', 'x', warehouse({ id: 'w-9' })),
        `${ALL.replace('w-1', 'w-9')}&size=50`,
      ],
      [() => picker('warehouse')?.onChange('', ''), `${without('warehouse')}&size=50`],
      [
        () => picker('supplier')?.onChange('s-9', 'x', supplier({ id: 's-9' })),
        `${ALL.replace('s-1', 's-9')}&size=50`,
      ],
      [() => picker('supplier')?.onChange('', ''), `${without('supplier')}&size=50`],
      [
        () => picker('item')?.onChange('i-9', 'x', item({ id: 'i-9' })),
        `${ALL.replace('i-1', 'i-9')}&size=50`,
      ],
      [() => picker('item')?.onChange('', ''), `${without('item')}&size=50`],
      [
        () => day('from')?.onChange?.({ target: { value: '2026-11-01' } } as never),
        `${ALL.replace('2026-12-01', '2026-11-01')}&size=50`,
      ],
      [
        () => day('to')?.onChange?.({ target: { value: '2026-12-30' } } as never),
        `${ALL.replace('2026-12-31', '2026-12-30')}&size=50`,
      ],
      [() => chip('order')?.onClear(), `${without('purchaseOrderId')}&size=50`],
      [() => vi.mocked(FilterBar).mock.lastCall?.[0].onClear?.(), 'size=50'],
      [() => pages?.onPageChange(3), `${ALL}&page=3&size=50`],
      [() => pages?.onPageSizeChange?.(100), `${ALL}&size=100`],
    ] as const) {
      expect(addressAfter(press)).toBe(address);
    }
  });

  it('offer no sort: the list answers in one order, the newest first', () => {
    expect(SOURCE).not.toMatch(/sortable|onSortChange|sortBy/u);
  });

  it('name the store and the supplier by a row, each in its box, the retired ones found too', () => {
    const seed = [listed({ warehouseId: 'w-1', supplierId: 's-1' }, [POSTED])];
    render(`${PATH}?warehouse=w-1&supplier=s-1`, seed, MAY);
    expect(picker('warehouse')).toMatchObject({ value: 'w-1', valueLabel: STORE.name.ar });
    expect(picker('supplier')).toMatchObject({ value: 's-1', valueLabel: 'المتحدة للتوريدات' });
    // The picker's own search asks for the active suppliers alone.
    expect(picker('supplier')?.useSearch).toBe(useSupplierFilterSearch);
    expect(LinkChip).not.toHaveBeenCalled();
  });

  it('are not named by a row kept from another address, and keep the pick they were given', () => {
    // After Back the rows shown are the address's before, until this one is answered.
    list.over = { data: pageOf([POSTED]), isLoading: false, isPlaceholderData: true };
    render(`${PATH}?warehouse=w-9&supplier=s-9&purchaseOrderId=po-9`, [], MAY);
    expect(picker('warehouse')).toMatchObject({
      value: 'w-9',
      valueLabel: ar('administration.stock.filters.warehouse'),
    });
    expect(picker('supplier')).toMatchObject({
      value: 's-9',
      valueLabel: ar(`${P}.filters.supplier`),
    });
    expect(chip('order')?.number).toBeUndefined();
    // A pick is named before its rows come: each filter keeps the one it was given.
    expect(SOURCE).toContain('store.pick(id, row);');
    expect(SOURCE).toContain('supplier.pick(id, row);');
  });

  it('are chips for whoever may not search what they name, each taken off alone', () => {
    const plain = render();
    for (const sentence of [
      'administration.warehouses.picker.noAccess',
      `${ORDER}.filters.supplierNoAccess`,
      'administration.stock.filters.itemNoAccess',
    ])
      expect(plain, sentence).toContain(ar(sentence));
    const at = 'warehouse=w-1&supplier=s-1&item=i-1';
    const asked = { warehouseId: 'w-1', supplierId: 's-1', itemId: 'i-1' };
    // The item's record is there to be read, and is not asked for without a key that reads the items.
    render(`${PATH}?${at}`, [listed(asked, [POSTED]), [itemKey('i-1'), item()]]);
    expect(['warehouse', 'supplier', 'item'].map((of) => chip(of)?.label)).toEqual([
      STORE.name.ar,
      'المتحدة للتوريدات',
      ar('administration.stock.filters.item'),
    ]);
    for (const [of, left] of [
      ['warehouse', 'supplier=s-1&item=i-1'],
      ['supplier', 'warehouse=w-1&item=i-1'],
      ['item', 'warehouse=w-1&supplier=s-1'],
    ] as const)
      expect(addressAfter(() => chip(of)?.onClear())).toBe(left);
    // With nothing to name them, each is said in words still.
    render(`${PATH}?${at}`, []);
    expect(chip('supplier')?.label).toBe(ar(`${P}.filters.supplier`));
  });
});

describe('the item’s filter', () => {
  const at = `${PATH}?item=i-1`;

  it('searches every item, one retired and one no store keeps too, and marks each', () => {
    render(at, [listed({ itemId: 'i-1' }, [POSTED])], MAY);
    // The stocked items' search would hide what a receipt may name (OD-14 C).
    expect(picker('item')?.useSearch).toBe(useItemFilterSearch);
    expect(picker('item')).toMatchObject({ value: 'i-1', allowed: true, inBar: true });
    const { noResults, placeholder } = picker('item')?.texts ?? { noResults: '', placeholder: '' };
    expect(noResults).toBe(`${P}.filters.itemNone`);
    expect(`${ar(noResults)} ${ar(placeholder)}`).not.toMatch(/نشط|مخزني/u);
    const row = (over: Parameters<typeof item>[0]): string =>
      text(
        renderScreen({
          element: <>{picker('item')?.renderRow(item(over))}</>,
          route: '/',
          path: '/',
          keys: [],
        }),
      );
    const unstocked = ar('administration.items.picker.nonStock');
    const retired = ar('administration.status.inactive');
    expect(row({ stockTracked: true, isActive: true })).toBe('حبر HP 85AITM-00001');
    expect(row({ stockTracked: false, isActive: true })).toBe(`حبر HP 85A${unstocked}ITM-00001`);
    expect(row({ stockTracked: true, isActive: false })).toBe(`حبر HP 85A${retired}ITM-00001`);
  });

  it('is named by its record, over rows and over none, for no row says an item', () => {
    const named = [itemKey('i-1'), item({ name: { ar: 'ورق مقوّى', en: 'Cardboard' } })] as const;
    for (const rows of [[POSTED], []]) {
      render(at, [listed({ itemId: 'i-1' }, rows), named], MAY);
      expect(picker('item')?.valueLabel, String(rows.length)).toBe('ورق مقوّى');
    }
    // Until it is read, no name is said, and the filter is said still.
    render(at, [], MAY);
    expect(picker('item')?.valueLabel).toBe(ar('administration.stock.filters.item'));
  });

  it('is named by a pick before its record is read, and by the address again after going back', () => {
    render(PATH, [], MAY);
    picker('item')?.onChange('i-9', 'x', item({ id: 'i-9' }));
    render(`${PATH}?item=i-9`, [], MAY);
    expect(picker('item')?.valueLabel).toBe('حبر HP 85A');
    render(at, [], MAY);
    expect(picker('item')?.valueLabel).toBe(ar('administration.stock.filters.item'));
  });
});

describe('the order a link asked about', () => {
  const at = `${PATH}?purchaseOrderId=po-1`;
  const asked = { purchaseOrderId: 'po-1' };

  it('is a chip with its number by a row, and by its record over none', () => {
    render(at, [listed(asked, [POSTED])]);
    expect(chip('order')).toMatchObject({
      label: ar(`${P}.filters.orderIs`),
      number: 'PO-2026-000001',
      clearLabel: ar(`${P}.filters.clearOrder`),
    });
    render(
      at,
      [listed(asked, []), [purchaseOrderKey('po-1'), orderDetail({ number: 'PO-2026-000009' })]],
      [VIEW, ORDERS],
    );
    expect(chip('order')?.number).toBe('PO-2026-000009');
    // Whoever holds no key of orders is told that one was asked about.
    render(at, [listed(asked, [])]);
    expect(chip('order')?.number).toBeUndefined();
    expect(chip('order')?.label).toBe(ar(`${P}.filters.order`));
  });
});

describe('a row, an empty register, an emptied page and a failed read', () => {
  it('opens the receipt’s record, and offers no act on the row', () => {
    render();
    table().onRowClick?.(DRAFT);
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/administration/goods-receipts/gr-2');
    expect(SOURCE).not.toMatch(/RowActions|Dialog/u);
  });

  it('says there is none yet, or that nothing matches what is asked', () => {
    const said = (query = '', asked = {}, keys = [VIEW]): unknown => {
      render(`${PATH}${query}`, [listed(asked, [])], keys);
      return table().empty;
    };
    expect(said()).toBe(ar(`${P}.empty.none`));
    // Whoever may write one is told where a receipt starts.
    expect(said('', {}, [VIEW, CREATE])).toBe(ar(`${P}.empty.noneCreate`));
    expect(said('?q=GRN', { search: 'GRN' }, [VIEW, CREATE])).toBe(ar(`${P}.empty.filtered`));
    expect(Pagination).not.toHaveBeenCalled();
    for (const [query, asked] of [
      ['q=GRN', { search: 'GRN' }],
      ['status=draft', { status: 'draft' }],
      ['warehouse=w-1', { warehouseId: 'w-1' }],
      ['supplier=s-1', { supplierId: 's-1' }],
      ['item=i-1', { itemId: 'i-1' }],
      ['from=2026-12-01', { from: '2026-12-01' }],
      ['to=2026-12-31', { to: '2026-12-31' }],
      ['purchaseOrderId=po-1', { purchaseOrderId: 'po-1' }],
    ] as const) {
      expect(said(`?${query}`, asked), query).toBe(ar(`${P}.empty.filtered`));
      expect(vi.mocked(FilterBar).mock.lastCall?.[0].hasActiveFilters, query).toBe(true);
    }
  });

  it('goes back to the last page there is from one past it, as the top bar’s branch leaves it', () => {
    expectWayBack({
      read: vi.mocked(useGoodsReceipts),
      draw: (query) => render(`${PATH}${query}`, []),
      kept: 'status=draft',
      goTo,
    });
  });

  it('stays, and calls no register empty, until this page’s own answer is in', () => {
    expectOwnAnswerFirst({
      read: vi.mocked(useGoodsReceipts),
      draw: (page) => render(`${PATH}?page=${page}`, []),
      row: DRAFT,
    });
  });

  it('says neither over an empty page kept from before, while the next is read', () => {
    list.over = { data: pageOf([]), isLoading: false, isPlaceholderData: true };
    render(`${PATH}?status=draft`, []);
    expect(table().loading).toBe(true);
    // A page with rows stays on the screen.
    list.over = { data: pageOf([DRAFT]), isLoading: false, isPlaceholderData: true };
    render(`${PATH}?status=draft`, []);
    expect(table().loading).toBe(false);
  });

  it('says a failed read in the table, with a retry, and never that the register is empty', () => {
    const refetch = vi.fn();
    list.over = { refetch };
    const failed = render(PATH, [], [VIEW], { failing: [goodsReceiptListKey(FIRST_PAGE)] });
    expect(failed).toContain(ar('common.retry'));
    table().onRetry?.();
    expect(refetch).toHaveBeenCalledOnce();
    // Nor while the first read is out.
    for (const html of [failed, render(PATH, [])])
      expect(text(html)).not.toContain(ar(`${P}.empty.none`));
    // And over rows already read, which would be shown as they were with nothing said.
    list.over = { data: pageOf([POSTED]), isLoading: false, isError: true, error: new Error('x') };
    expect(render(PATH, [])).toContain(ar('common.retry'));
  });
});

describe('the file (P5.W6a)', () => {
  const EXPORT = 'administrationGoodsReceipt.export';
  const words = `${ar('administration.rfqs.comparison.export')}</`;
  const exportFile = vi.mocked(receiptsApi.exportGoodsReceipts);
  const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
  const button = () =>
    vi
      .mocked(Button)
      .mock.calls.map(([props]) => props)
      .findLast((props) => 'data-receipts-export' in props);
  const press = (): void => button()?.onClick?.({} as never);

  beforeEach(() => void exportFile.mockReset());

  it('is offered to who holds its key, after what is still to come, and of an empty register too', () => {
    expect(render(undefined, undefined, [VIEW, CREATE])).not.toContain(words);
    const html = render(undefined, undefined, [VIEW, CREATE, EXPORT]);
    const receivable = html.indexOf(`${ar(`${P}.receivable.title`)}</`);
    expect(receivable).toBeGreaterThan(-1);
    expect(html.indexOf(words)).toBeGreaterThan(receivable);
    // What the file holds of prices is its reader's keys to say, and no words of this page's.
    expect(html).not.toMatch(/سعر|أسعار/u);
    // Its own key alone offers it: who writes it need not receive.
    expect(render(PATH, [listed({}, [])], [VIEW, EXPORT])).toContain(words);
    expect(button()?.disabled).toBeUndefined();
  });

  it('is of every receipt the list’s filters find: the eight of them, and never its page', () => {
    exportFile.mockResolvedValue();
    render(
      `${PATH}?q=GRN-2026&status=posted,rejected,draft&warehouse=w-1&supplier=s-1&item=i-1&purchaseOrderId=po-1&from=2026-12-01&to=2026-12-31&page=2&size=50`,
      [],
      [VIEW, EXPORT],
    );
    press();
    // The API refuses a page here: the query is strict.
    expect(exportFile).toHaveBeenCalledExactlyOnceWith({
      search: 'GRN-2026',
      status: 'posted,draft',
      warehouseId: 'w-1',
      supplierId: 's-1',
      // Which only a link brings, and which narrows the file as it does the list.
      purchaseOrderId: 'po-1',
      itemId: 'i-1',
      from: '2026-12-01',
      to: '2026-12-31',
    });
    // One the address does not hold is not sent at all.
    render(PATH, [], [VIEW, EXPORT]);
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
    await vi.waitFor(() => expect(kept.exporting).toBe(false));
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
    expect(kept.exporting).toBe(false);
  });
});
