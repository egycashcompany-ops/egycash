// The register of the supplier returns, proven against what it renders (P5 plan §9.4; P5.W4a): the module's
// board frame under the sidebar row's title, with no «new» for anybody; its eight columns in order, and the
// branch among them for whoever reads more than one; a return without a number said in words, its reasons in
// words or a dash, and the receipt's number no link; each filter sent by the server's names and written into
// the address, a word that is no status left out, the days labelled as the posting's; the supplier searched
// among the retired ones; the receipt a link asked about on a chip, and never remembered; and a row, an
// empty register, an emptied page and a failed read. What the store's filter, the supplier's and the day
// boxes do by themselves is proven where each was first drawn.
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
import type * as QueriesModule from '../api/supplier-returns-queries';
import type * as LinkChipModule from '../components/LinkChip';
import type * as ReferencePickerModule from '../components/ReferencePicker';
import {
  ADMINISTRATION_POSTING_STATUSES,
  ErrorCodes,
  ListAdministrationSupplierReturnsQuerySchema,
  type AdministrationSupplierReturnDto,
  type Locale,
  type MeDto,
} from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { ApiError } from '../../../shared/lib/api-client';
import { formatDate, formatNumber } from '../../../shared/lib/format';
import { Button } from '../../../shared/ui/Button';
import { DataTable, type DataTableProps } from '../../../shared/ui/DataTable';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { Pagination } from '../../../shared/ui/Pagination';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { Input } from '../../../shared/ui/form';
import { goodsReceiptKey, supplierReturnListKey } from '../api/administration-keys';
import { useSupplierReturns } from '../api/supplier-returns-queries';
import { useSupplierFilterSearch } from '../api/suppliers-queries';
import { LinkChip } from '../components/LinkChip';
import { ReferencePicker } from '../components/ReferencePicker';
import { receiptPosted } from '../goods-receipt-fixtures';
import { expectOwnAnswerFirst, expectWayBack } from '../last-page-fixtures';
import {
  ar,
  headings,
  pageOf,
  renderScreen,
  rowOf,
  text,
  warehouse,
  withBranchChosen,
} from '../screen-fixtures';
import { STORE } from '../stock-fixtures';
import { supplier } from '../supplier-fixtures';
import { returnRow } from '../supplier-return-fixtures';
import { SupplierReturnsPage } from './SupplierReturnsPage';

const goTo = vi.hoisted(() =>
  vi.fn<(sp: URLSearchParams, options?: { replace: boolean }) => void>(),
);
const navigate = vi.hoisted(() => vi.fn<(to: string) => void>());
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
vi.mock('../api/supplier-returns-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof QueriesModule>();
  return {
    ...actual,
    useSupplierReturns: vi.fn((params: Parameters<typeof actual.useSupplierReturns>[0]) => ({
      ...actual.useSupplierReturns(params),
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
const SOURCE = readFileSync(join(HERE, 'SupplierReturnsPage.tsx'), 'utf8');

const VIEW = 'administrationSupplierReturn.view';
const CREATE = 'administrationSupplierReturn.create';
const STORES = 'administrationWarehouse.view';
const SUPPLIERS = 'administrationSupplier.view';
const RECEIPTS = 'administrationGoodsReceipt.view';
const P = 'administration.supplierReturns';
const STOCK = 'administration.stockAdjustments';
const ORDER = 'administration.purchaseOrders';
const DAYS = 'administration.openingBalances.filters';
const PATH = '/administration/supplier-returns';

const FIRST_PAGE = { page: 1, pageSize: 25 };
const POSTED = returnRow();
const DRAFT = returnRow({
  id: 'sr-2',
  number: null,
  status: 'draft',
  reasons: [],
  lineCount: 0,
  postedAt: null,
});
const CANCELLED = returnRow({
  id: 'sr-3',
  number: null,
  status: 'cancelled',
  reasons: ['entryError'],
  postedAt: null,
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
  rows: AdministrationSupplierReturnDto[],
): Seed[number] => [supplierReturnListKey({ ...FIRST_PAGE, ...asked }), pageOf(rows)];

const render = (
  path = PATH,
  seed: Seed = [listed({}, [POSTED, DRAFT, CANCELLED])],
  keys: string[] = [VIEW],
  {
    failing = [],
    me = {},
    locale = 'ar',
  }: {
    failing?: readonly (readonly unknown[])[];
    me?: Partial<MeDto>;
    locale?: Locale;
  } = {},
): string =>
  renderScreen({
    element: <SupplierReturnsPage />,
    route: PATH,
    path,
    keys,
    seed,
    failing,
    failure: new ApiError(ErrorCodes.INTERNAL, 'x', 500),
    me,
    locale,
  });

/** A reader whose returns' key reaches these branches. */
const reaching = (branchIds: string[]): Partial<MeDto> =>
  ({
    permissions: { [VIEW]: 'branch' },
    branchId: branchIds[0],
    branchIds,
  }) as Partial<MeDto>;

const lastAsked = (): unknown => vi.mocked(useSupplierReturns).mock.lastCall?.[0];
const table = (): DataTableProps<AdministrationSupplierReturnDto> =>
  vi.mocked(DataTable).mock.lastCall?.[0] as DataTableProps<AdministrationSupplierReturnDto>;
/** The bar's own search: each reference box holds another. */
const searchBox = () =>
  vi
    .mocked(SearchInput)
    .mock.calls.map(([props]) => props)
    .findLast((props) => props.placeholder === ar(`${P}.searchPlaceholder`));
const NAMES = {
  warehouse: `${STOCK}.columns.warehouse`,
  supplier: `${ORDER}.columns.supplier`,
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
  `${P}.fields.receipt`,
  `${ORDER}.columns.supplier`,
  `${STOCK}.columns.warehouse`,
  `${P}.columns.reasons`,
  `${STOCK}.columns.lines`,
  `${STOCK}.fields.postedAt`,
].map((key) => ar(key));

beforeEach(() => {
  list.over = {};
  vi.clearAllMocks();
});

describe('the register of supplier returns', () => {
  it('wears the module’s board frame, titled as its sidebar row', () => {
    const html = render();
    expect(html).toMatch(
      new RegExp(`<h1[^>]*>${ar('administration.nav.supplierReturns')}</h1>`, 'u'),
    );
    expect(html).toContain('href="/administration"');
    expect(SOURCE).toContain('<PageContainer fullHeight>');
    expect(SOURCE).toContain('<div className={BOARD_FRAME}>');
    expect(SOURCE).toContain('<div className={BOARD_TABLE_FILL_LOW}>');
    expect(table().stickyHead).toBe(true);
  });

  it('offers no «new» to anybody: a return starts from a posted receipt', () => {
    render(undefined, undefined, [VIEW, CREATE, RECEIPTS]);
    const inHeader = vi
      .mocked(Button)
      .mock.calls.map(([props]) => props)
      .filter((props) => props.size === 'sm');
    expect(inHeader).toEqual([]);
    expect(SOURCE).not.toMatch(/supplier-returns\/new|actions=/u);
  });

  it('says of one branch’s returns no branch, and names it to whoever reads several', () => {
    const head = (me: Partial<MeDto>): string[] =>
      headings(render(undefined, undefined, undefined, { me }));
    expect(head(reaching(['b-1']))).toEqual(EIGHT);
    const nine = [...EIGHT.slice(0, 5), ar(`${STOCK}.columns.branch`), ...EIGHT.slice(5)];
    expect(head(reaching(['b-1', 'b-2']))).toEqual(nine);
    // Everybody's, for the organization's reader, until one branch is chosen in the top bar.
    expect(headings(render())).toEqual(nine);
    expect(rowOf(render(), 'SRN-2026-000001')[5]).toBe('فرع القاهرة');
    expect(withBranchChosen(() => headings(render()))).toEqual(EIGHT);
  });

  it('shows in each cell what it is, in its own direction', () => {
    const long = returnRow({ lineCount: 1500 });
    // The receipts' key changes nothing here: the number of the receipt is text for everybody.
    const html = render(undefined, [listed({}, [long])], [VIEW, RECEIPTS], {
      me: reaching(['b-1']),
    });
    const cells = rowOf(html, 'SRN-2026-000001');
    expect(cells[0]).toBe(
      '<span class="whitespace-nowrap font-mono text-xs" dir="ltr">SRN-2026-000001</span>',
    );
    expect(text(cells[1] ?? '')).toBe(ar('administration.postingStatus.posted'));
    expect(cells[2]).toBe(
      '<span class="whitespace-nowrap font-mono text-xs" dir="ltr">GRN-2026-000001</span>',
    );
    expect(cells[3]).toBe('<span dir="auto">المتحدة للتوريدات</span>');
    // The store's code stands under its name: two may share one.
    expect(cells[4]).toMatch(
      /^<span class="block">مخزن القاهرة الرئيسي<\/span><span class="block [^"]*"><span dir="ltr" class="whitespace-nowrap font-mono">CAI-01<\/span><\/span>$/u,
    );
    expect(text(cells[5] ?? '')).toBe(
      `${ar(`${P}.reasonCodes.damaged`)} · ${ar(`${P}.reasonCodes.offSpec`)}`,
    );
    expect(cells[6]).toBe(
      `<span class="whitespace-nowrap tabular-nums">${formatNumber(1500, 'ar')}</span>`,
    );
    expect(cells[7]).toBe(
      `<span class="whitespace-nowrap">${formatDate(POSTED.postedAt ?? '', 'ar')}</span>`,
    );
    expect(html).not.toContain('href="/administration/goods-receipts');
  });

  it('names what it holds in the reader’s own language', () => {
    const html = render(undefined, undefined, undefined, { me: reaching(['b-1']), locale: 'en' });
    const cells = rowOf(html, 'SRN-2026-000001').map(text);
    expect(cells[1]).toBe(translate('en', 'administration.postingStatus.posted'));
    expect(cells[3]).toBe('United Supplies');
    expect(cells[4]).toBe(`${STORE.name.en}${STORE.code}`);
    expect(cells[5]).toBe(
      ['damaged', 'offSpec']
        .map((reason) => translate('en', `${P}.reasonCodes.${reason}`))
        .join(' · '),
    );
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
    // One with no line yet gives no reason.
    expect([5, 6, 7].map((cell) => text(draft[cell] ?? ''))).toEqual([
      '—',
      formatNumber(0, 'ar'),
      '—',
    ]);
    const cancelled = rowOf(html, 'مخزن الإسكندرية');
    expect(text(cancelled[0] ?? '')).toBe(ar(`${STOCK}.noNumber`));
    expect(text(cancelled[1] ?? '')).toBe(ar('administration.postingStatus.cancelled'));
    expect(text(cancelled[5] ?? '')).toBe(ar(`${P}.reasonCodes.entryError`));
  });
});

const ID = '6750f1c2a4b5c6d7e8f90a1b';
const ALL =
  'q=SRN&status=posted&warehouse=w-1&supplier=s-1&from=2026-12-01&to=2026-12-31&goodsReceiptId=gr-1';
const MAY = [VIEW, STORES, SUPPLIERS];

describe('its filters', () => {
  it('are sent by the server’s own names, a word that is no status left out', () => {
    const asked = {
      search: 'SRN-2026',
      status: 'posted,draft',
      warehouseId: ID,
      supplierId: ID,
      goodsReceiptId: ID,
      from: '2026-12-01',
      to: '2026-12-31',
    };
    const html = render(
      `${PATH}?q=SRN-2026&status=posted,rejected,draft&warehouse=${ID}&supplier=${ID}&goodsReceiptId=${ID}&from=2026-12-01&to=2026-12-31`,
      [listed(asked, [POSTED])],
    );
    expect(html).toContain('SRN-2026-000001');
    expect(lastAsked()).toEqual({ ...FIRST_PAGE, ...asked });
    // Its query is strict: a name it does not know is refused.
    expect(ListAdministrationSupplierReturnsQuerySchema.safeParse(lastAsked()).success).toBe(true);
    // Each control shows what the address holds, so no list is narrowed unsaid.
    const states = vi.mocked(MultiSelect).mock.lastCall?.[0];
    expect(states?.options).toEqual(
      ADMINISTRATION_POSTING_STATUSES.map((status) => ({
        value: status,
        label: ar(`administration.postingStatus.${status}`),
      })),
    );
    expect(states?.value).toEqual(['posted', 'draft']);
    expect(searchBox()?.value).toBe('SRN-2026');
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

  it('are kept across visits by one constant: never the page, nor the receipt a link asked about', () => {
    expect(/const REMEMBERED_FILTERS = \[([^\]]*)\] as const;/u.exec(SOURCE)?.[1]).toBe(
      "'q', 'status', 'warehouse', 'supplier', 'from', 'to', 'size'",
    );
    expect(SOURCE).toContain('useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);');
  });

  it('each change the address, from its first page again, and a page or its size alone', () => {
    const asked = {
      page: 2,
      pageSize: 50,
      search: 'SRN',
      status: 'posted',
      warehouseId: 'w-1',
      supplierId: 's-1',
      goodsReceiptId: 'gr-1',
      from: '2026-12-01',
      to: '2026-12-31',
    };
    render(
      `${PATH}?${ALL}&page=2&size=50`,
      [[supplierReturnListKey(asked), pageOf([POSTED], 120)]],
      MAY,
    );
    const states = vi.mocked(MultiSelect).mock.lastCall?.[0];
    const pages = vi.mocked(Pagination).mock.lastCall?.[0];
    const without = (key: string): string =>
      ALL.split('&')
        .filter((one) => !one.startsWith(`${key}=`))
        .join('&');
    for (const [press, address] of [
      [() => searchBox()?.onChange('SRN-2026'), `${ALL.replace('q=SRN', 'q=SRN-2026')}&size=50`],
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
        () => day('from')?.onChange?.({ target: { value: '2026-11-01' } } as never),
        `${ALL.replace('2026-12-01', '2026-11-01')}&size=50`,
      ],
      [
        () => day('to')?.onChange?.({ target: { value: '2026-12-30' } } as never),
        `${ALL.replace('2026-12-31', '2026-12-30')}&size=50`,
      ],
      [() => chip('receipt')?.onClear(), `${without('goodsReceiptId')}&size=50`],
      [() => vi.mocked(FilterBar).mock.lastCall?.[0].onClear?.(), 'size=50'],
      [() => pages?.onPageChange(3), `${ALL}&page=3&size=50`],
      [() => pages?.onPageSizeChange?.(100), `${ALL}&size=100`],
    ] as const) {
      expect(addressAfter(press)).toBe(address);
    }
  });

  it('offer no sort and no item: the list answers in one order, and is narrowed by no item', () => {
    expect(SOURCE).not.toMatch(/sortable|onSortChange|sortBy|itemId/u);
    // In the receipts' own order: the store before the supplier.
    render(undefined, undefined, MAY);
    const shown = vi.mocked(ReferencePicker).mock.calls.map(([props]) => props.searchLabel);
    expect([...new Set(shown)]).toEqual([ar(NAMES.warehouse), ar(NAMES.supplier)]);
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
    render(`${PATH}?warehouse=w-9&supplier=s-9&goodsReceiptId=gr-9`, [], MAY);
    expect(picker('warehouse')).toMatchObject({
      value: 'w-9',
      valueLabel: ar('administration.stock.filters.warehouse'),
    });
    expect(picker('supplier')).toMatchObject({
      value: 's-9',
      valueLabel: ar('administration.goodsReceipts.filters.supplier'),
    });
    expect(chip('receipt')?.number).toBeUndefined();
    // A pick is named before its rows come: each filter keeps the one it was given.
    expect(SOURCE).toContain('store.pick(id, row);');
    expect(SOURCE).toContain('supplier.pick(id, row);');
  });

  it('are chips for whoever may not search what they name, each taken off alone', () => {
    const plain = render();
    for (const sentence of [
      'administration.warehouses.picker.noAccess',
      `${ORDER}.filters.supplierNoAccess`,
    ])
      expect(plain, sentence).toContain(ar(sentence));
    const at = 'warehouse=w-1&supplier=s-1';
    render(`${PATH}?${at}`, [listed({ warehouseId: 'w-1', supplierId: 's-1' }, [POSTED])]);
    expect(['warehouse', 'supplier'].map((of) => chip(of)?.label)).toEqual([
      STORE.name.ar,
      'المتحدة للتوريدات',
    ]);
    for (const [of, left] of [
      ['warehouse', 'supplier=s-1'],
      ['supplier', 'warehouse=w-1'],
    ] as const)
      expect(addressAfter(() => chip(of)?.onClear())).toBe(left);
    // With nothing to name them, each is said in words still.
    render(`${PATH}?${at}`, []);
    expect(chip('supplier')?.label).toBe(ar('administration.goodsReceipts.filters.supplier'));
  });
});

describe('the receipt a link asked about', () => {
  const at = `${PATH}?goodsReceiptId=gr-1`;
  const asked = { goodsReceiptId: 'gr-1' };

  it('is a chip with its number by a row, and by its record over none', () => {
    // The first row is not of it: the name is taken by the receipt, never by the place in the list.
    const other = returnRow({ goodsReceiptId: 'gr-5', goodsReceiptNumber: 'GRN-2026-000005' });
    render(at, [listed(asked, [other, POSTED])]);
    expect(chip('receipt')).toMatchObject({
      label: ar(`${P}.filters.receiptIs`),
      number: 'GRN-2026-000001',
      clearLabel: ar(`${P}.filters.clearReceipt`),
    });
    render(
      at,
      [listed(asked, []), [goodsReceiptKey('gr-1'), receiptPosted({ number: 'GRN-2026-000009' })]],
      [VIEW, RECEIPTS],
    );
    expect(chip('receipt')?.number).toBe('GRN-2026-000009');
    // Whoever holds no key of receipts is told that one was asked about.
    render(at, [listed(asked, [])]);
    expect(chip('receipt')?.number).toBeUndefined();
    expect(chip('receipt')?.label).toBe(ar(`${P}.filters.receipt`));
  });
});

describe('a row, an empty register, an emptied page and a failed read', () => {
  it('opens the return’s record, and offers no act on the row', () => {
    render();
    table().onRowClick?.(DRAFT);
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/administration/supplier-returns/sr-2');
    expect(SOURCE).not.toMatch(/RowActions|Dialog/u);
  });

  it('says there is none yet, and where one starts to whoever may write it, or that nothing matches', () => {
    const said = (query = '', asked = {}, keys = [VIEW]): unknown => {
      render(`${PATH}${query}`, [listed(asked, [])], keys);
      return table().empty;
    };
    expect(said()).toBe(ar(`${P}.empty.none`));
    const writer = [VIEW, 'administrationSupplierReturn.create'];
    expect(said('', {}, writer)).toBe(ar(`${P}.empty.noneCreate`));
    expect(said('?status=draft', { status: 'draft' }, writer)).toBe(ar(`${P}.empty.filtered`));
    vi.mocked(Pagination).mockClear();
    said();
    expect(Pagination).not.toHaveBeenCalled();
    for (const [query, asked] of [
      ['q=SRN', { search: 'SRN' }],
      ['status=draft', { status: 'draft' }],
      ['warehouse=w-1', { warehouseId: 'w-1' }],
      ['supplier=s-1', { supplierId: 's-1' }],
      ['from=2026-12-01', { from: '2026-12-01' }],
      ['to=2026-12-31', { to: '2026-12-31' }],
      ['goodsReceiptId=gr-1', { goodsReceiptId: 'gr-1' }],
    ] as const) {
      expect(said(`?${query}`, asked), query).toBe(ar(`${P}.empty.filtered`));
      expect(vi.mocked(FilterBar).mock.lastCall?.[0].hasActiveFilters, query).toBe(true);
    }
  });

  it('goes back to the last page there is from one past it, as the top bar’s branch leaves it', () => {
    expectWayBack({
      read: vi.mocked(useSupplierReturns),
      draw: (query) => render(`${PATH}${query}`, []),
      kept: 'status=draft',
      goTo,
    });
  });

  it('stays, and calls no register empty, until this page’s own answer is in', () => {
    expectOwnAnswerFirst({
      read: vi.mocked(useSupplierReturns),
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
    const failed = render(PATH, [], [VIEW], { failing: [supplierReturnListKey(FIRST_PAGE)] });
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
