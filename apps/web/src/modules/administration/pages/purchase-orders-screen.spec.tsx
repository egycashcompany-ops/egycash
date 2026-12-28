// The register of the purchase orders, proven against what it renders (P4 plan §9.4): the module's
// board frame under the sidebar row's title, with no «new»; the nine columns in order, and the branch
// among them for whoever reads more than one; an order without a number said in words, what has arrived
// of one that was sent, its total, its day, late once it passed, and its buyer by name; each filter sent
// to the server and written into the address; the RFQ and the purchase request a link asked about each a
// chip, named where its number can be read and taken off by its own button; a row, an empty register and
// a failed read; and the file, for who holds its key, under the filters the list was asked with (P4.W4).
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
import type * as MultiSelectModule from '../../../shared/ui/MultiSelect';
import type * as PaginationModule from '../../../shared/ui/Pagination';
import type * as SearchInputModule from '../../../shared/ui/SearchInput';
import type * as FormModule from '../../../shared/ui/form';
import type * as QueriesModule from '../api/purchase-orders-queries';
import type * as ReferencePickerModule from '../components/ReferencePicker';
import {
  ADMINISTRATION_PURCHASE_ORDER_RECEIPT_STATUSES,
  ADMINISTRATION_PURCHASE_ORDER_STATUSES,
  ErrorCodes,
  type AdministrationPurchaseOrderDto,
  type MeDto,
} from '@ecms/contracts';
import { directoryKey } from '../../../platform/directory';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatDate, formatMoney } from '../../../shared/lib/format';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { Pagination } from '../../../shared/ui/Pagination';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { Input } from '../../../shared/ui/form';
import { toast } from '../../../shared/ui/toast/toast-store';
import {
  purchaseOrderListKey,
  purchaseRequestKey,
  rfqKey,
  supplierKey,
} from '../api/administration-keys';
import * as ordersApi from '../api/purchase-orders-api';
import { usePurchaseOrders } from '../api/purchase-orders-queries';
import { useSupplierFilterSearch } from '../api/suppliers-queries';
import { ReferencePicker } from '../components/ReferencePicker';
import { expectOwnAnswerFirst, expectWayBack } from '../last-page-fixtures';
import { formatYmd } from '../lib/purchase-request-view';
import { orderRow } from '../purchase-order-fixtures';
import { purchaseRequestDetail } from '../purchase-request-fixtures';
import { rfqDetail } from '../rfq-fixtures';
import {
  ar,
  headings,
  pageOf,
  renderScreen,
  rowOf,
  text,
  withBranchChosen,
} from '../screen-fixtures';
import { PurchaseOrdersPage } from './PurchaseOrdersPage';

const goTo = vi.hoisted(() =>
  vi.fn<(sp: URLSearchParams, options?: { replace: boolean }) => void>(),
);
const page = vi.hoisted(() => ({
  /** Whether the file is being written, as the page keeps it between two drawings. */
  exporting: false as unknown,
  buttons: [] as Record<string, unknown>[],
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    // The page's one state that starts false: what was picked starts as a supplier's.
    useState: (initial: unknown) =>
      initial === false && /at PurchaseOrdersPage /u.test(new Error().stack ?? '')
        ? [page.exporting, (next: unknown) => (page.exporting = next)]
        : actual.useState(initial),
  };
});
vi.mock('../../../shared/ui/Button', async (importOriginal) => {
  const actual = await importOriginal<typeof ButtonModule>();
  return {
    ...actual,
    Button: (props: Parameters<typeof actual.Button>[0]) => {
      page.buttons.push({ ...props });
      return actual.Button(props);
    },
  };
});
vi.mock('../api/purchase-orders-api', async (importOriginal) => ({
  ...(await importOriginal<typeof ordersApi>()),
  exportPurchaseOrders: vi.fn(),
}));
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof RouterModule>();
  return { ...actual, useSearchParams: () => [actual.useSearchParams()[0], goTo] };
});
vi.mock('../../../shared/lib/useBackToLastPage', async (importOriginal) => {
  const actual = await importOriginal<typeof LastPageModule>();
  return { ...actual, useBackToLastPage: vi.fn(actual.useBackToLastPage) };
});
vi.mock('../api/purchase-orders-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof QueriesModule>();
  return { ...actual, usePurchaseOrders: vi.fn(actual.usePurchaseOrders) };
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
const SOURCE = readFileSync(join(HERE, 'PurchaseOrdersPage.tsx'), 'utf8');
const SUPPLIER_FILTER = readFileSync(join(HERE, '../components/SupplierFilter.tsx'), 'utf8');

const VIEW = 'administrationPurchaseOrder.view';
const APPROVE = 'administrationPurchaseOrder.approve';
const SUPPLIERS = 'administrationSupplier.view';
const RFQS = 'administrationRfq.view';
const REQUESTS = 'administrationPurchaseRequest.view';
const P = 'administration.purchaseOrders';
const PATH = '/administration/purchase-orders';

const FIRST_PAGE = { page: 1, pageSize: 25 };
const ISSUED = orderRow();
const DRAFT = orderRow({
  id: 'po-2',
  number: null,
  status: 'draft',
  rfqNumber: null,
  expectedDeliveryAt: null,
  createdByUserId: null,
  issuedAt: null,
});
const CANCELLED = orderRow({
  id: 'po-3',
  number: null,
  status: 'cancelled',
  supplier: { supplierId: 's-2', code: 'SUP-00002', name: { ar: 'المورد الثاني', en: 'Second' } },
  issuedAt: null,
});
const BUYER = [
  directoryKey('u-buyer'),
  {
    userId: 'u-buyer',
    displayName: { ar: 'هبة سالم', en: 'Heba Salem' },
    avatarFileId: null,
    jobTitle: null,
    department: null,
    branch: null,
    active: true,
    workEmail: null,
  },
] as const;

type Seed = readonly (readonly [readonly unknown[], unknown])[];
const render = (
  path = PATH,
  seed: Seed = [[purchaseOrderListKey(FIRST_PAGE), pageOf([ISSUED, DRAFT, CANCELLED])], BUYER],
  keys: string[] = [VIEW],
  {
    failing = [],
    failure = new Error('boom'),
    me = {},
  }: { failing?: readonly (readonly unknown[])[]; failure?: Error; me?: Partial<MeDto> } = {},
): string =>
  renderScreen({
    element: <PurchaseOrdersPage />,
    route: PATH,
    path,
    keys,
    seed,
    failing,
    failure,
    me,
  });

/** A reader of one branch, or of more. */
const reaching = (branchIds: string[]): Partial<MeDto> =>
  ({ permissions: { [VIEW]: 'branch' }, branchId: branchIds[0], branchIds }) as Partial<MeDto>;

/** The last drawing's list of several choices, by what it is of: there are two in the bar. */
const choices = (label: string) =>
  vi
    .mocked(MultiSelect)
    .mock.calls.map(([props]) => props)
    .findLast((props) => props.label === label);
const statuses = () => choices(ar('administration.status.filterAll'));
const supplies = () => choices(ar(`${P}.columns.supply`));

beforeEach(() => {
  // Before the fixtures' delivery day, whatever day it is here.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T09:00:00.000Z') });
});
afterEach(() => vi.useRealTimers());

const NINE = [
  'number',
  'status',
  'supply',
  'supplier',
  'rfq',
  'finalTotal',
  'delivery',
  'buyer',
  'created',
].map((column) => ar(`${P}.columns.${column}`));

describe('the register of purchase orders', () => {
  it('wears the module’s board frame, titled as its sidebar row, and offers no «new»', () => {
    const html = render();
    expect(html).toMatch(
      new RegExp(`<h1[^>]*>${ar('administration.nav.purchaseOrders')}</h1>`, 'u'),
    );
    expect(html).toContain('href="/administration"');
    expect(SOURCE).toContain('<PageContainer fullHeight>');
    expect(SOURCE).toContain('<div className={BOARD_FRAME}>');
    expect(SOURCE).toContain('<div className={BOARD_TABLE_FILL_LOW}>');
    expect(SOURCE).toContain('stickyHead');
    // An order starts from an award, on the RFQ's record.
    expect(SOURCE).not.toContain('purchase-orders/new');
  });

  it('opens what awaits a decision, for whoever may decide it (P4.W3)', () => {
    const words = `${ar('administration.purchaseRequests.awaiting.title')}</`;
    expect(render()).not.toContain(words);
    expect(render(undefined, undefined, [VIEW, APPROVE])).toContain(words);
    expect(SOURCE).toMatch(
      /<Can permission="administrationPurchaseOrder\.approve">\s*<Button[^]*?onClick=\{\(\) => navigate\('\/administration\/purchase-orders\/awaiting-decision'\)\}/u,
    );
  });

  it('says of one branch’s orders no branch, and names it to whoever reads several', () => {
    const head = (me: Partial<MeDto>): string[] =>
      headings(render(undefined, undefined, undefined, { me }));
    expect(head(reaching(['b-1']))).toEqual(NINE);
    const ten = [...NINE.slice(0, 4), ar(`${P}.columns.branch`), ...NINE.slice(4)];
    expect(head(reaching(['b-1', 'b-2']))).toEqual(ten);
    // Everybody's, for the organization's reader, until one branch is chosen in the top bar.
    expect(headings(render())).toEqual(ten);
    expect(text(rowOf(render(), 'PO-2026-000007')[4] ?? '')).toBe('فرع القاهرة');
    expect(withBranchChosen(() => headings(render()))).toEqual(NINE);
  });

  it('shows in each cell what it is, in its own direction', () => {
    const cells = rowOf(
      render(undefined, undefined, undefined, { me: reaching(['b-1']) }),
      'PO-2026-000007',
    );
    expect(cells[0]).toMatch(/<span class="[^"]*font-mono[^"]*" dir="ltr">PO-2026-000007<\/span>/u);
    expect(text(cells[1] ?? '')).toBe(ar(`${P}.status.issued`));
    // In words alone: the status keeps the row's one colour.
    expect(cells[2]).toBe(ar(`${P}.receiptStatus.notReceived`));
    expect(cells[3]).toBe('<span dir="auto">المورد الأول</span>');
    expect(cells[4]).toMatch(
      /<span class="[^"]*font-mono[^"]*" dir="ltr">RFQ-2026-000007<\/span>/u,
    );
    expect(cells[5]).toContain('tabular-nums');
    expect(text(cells[5] ?? '')).toBe(formatMoney(1482, 'EGP', 'ar'));
    expect(text(cells[6] ?? '')).toBe(formatYmd('2027-01-10', 'ar'));
    expect(cells[7]).toBe('<span dir="auto">هبة سالم</span>');
    expect(text(cells[8] ?? '')).toBe(formatDate('2026-12-18T09:00:00.000Z', 'ar'));
  });

  /** The cells of the one order in the register, for a reader of one branch. */
  const cellsOf = (over: Partial<AdministrationPurchaseOrderDto>): string[] =>
    rowOf(
      render(
        undefined,
        [[purchaseOrderListKey(FIRST_PAGE), pageOf([orderRow(over)])], BUYER],
        undefined,
        { me: reaching(['b-1']) },
      ),
      'PO-2026-000007',
    );

  it('says what has arrived of an order that was sent, and a dash for any other (P5.W5a)', () => {
    for (const status of ADMINISTRATION_PURCHASE_ORDER_STATUSES) {
      for (const receiptStatus of ADMINISTRATION_PURCHASE_ORDER_RECEIPT_STATUSES) {
        expect(cellsOf({ status, receiptStatus })[2], `${status} ${receiptStatus}`).toBe(
          status === 'issued' || status === 'closed'
            ? ar(`${P}.receiptStatus.${receiptStatus}`)
            : '—',
        );
      }
    }
  });

  it('marks as late, beside its day, an order still to come whose day has passed (P5.W5a)', () => {
    const late = ar('administration.goodsReceipts.receivable.late');
    const day = formatYmd('2027-01-10', 'ar');
    const said = (now: string, over: Partial<AdministrationPurchaseOrderDto> = {}): string => {
      vi.setSystemTime(new Date(now));
      return cellsOf(over)[6] ?? '';
    };
    expect(text(said('2027-01-10T12:00:00.000Z'))).toBe(day);
    // Cairo's next day has begun by 22:30 UTC.
    const marked = said('2027-01-10T22:30:00.000Z');
    expect(text(marked)).toBe(`${day}${late}`);
    // In red, to be found down the column, and never broken in two.
    const badge = new RegExp(`<span class="([^"]*)">${late}</`, 'u').exec(marked)?.[1] ?? '';
    expect(badge).toContain('bg-red-100');
    expect(badge).toContain('whitespace-nowrap');
    const after = '2027-02-01T09:00:00.000Z';
    expect(text(said(after, { receiptStatus: 'partiallyReceived' }))).toBe(`${day}${late}`);
    // One that closed waits for nothing, and one never sent was never on its way.
    for (const status of ADMINISTRATION_PURCHASE_ORDER_STATUSES.filter((one) => one !== 'issued'))
      expect(text(said(after, { status })), status).toBe(day);
  });

  it('says an order without a number in words, and a dash for what it does not say yet', () => {
    const html = render(undefined, undefined, undefined, { me: reaching(['b-1']) });
    const draft = rowOf(html, ar(`${P}.unnumbered`));
    expect(draft[0]).not.toContain('dir="ltr"');
    expect(text(draft[0] ?? '')).toBe(ar(`${P}.unnumbered`));
    // Its supply among them, though the server keeps one.
    expect(DRAFT.receiptStatus).toBe('notReceived');
    expect([2, 4, 6, 7].map((cell) => text(draft[cell] ?? ''))).toEqual(['—', '—', '—', '—']);
    const cancelled = rowOf(html, 'المورد الثاني');
    expect(text(cancelled[0] ?? '')).toBe(ar(`${P}.noNumber`));
    expect(text(cancelled[1] ?? '')).toBe(ar(`${P}.status.cancelled`));
  });
});

const FILTERED = `${PATH}?q=PO-2026&status=issued,nonsense,draft&supply=partiallyReceived,nonsense&supplier=s-1&from=2026-12-01&to=2026-12-31&rfqId=rfq-1&purchaseRequestId=pr-1`;
const ASKED = {
  search: 'PO-2026',
  status: 'issued,draft',
  receiptStatus: 'partiallyReceived',
  supplierId: 's-1',
  rfqId: 'rfq-1',
  purchaseRequestId: 'pr-1',
  from: '2026-12-01',
  to: '2026-12-31',
};

describe('its filters', () => {
  it('are sent by the server’s own names, a word that none of them has left out', () => {
    const html = render(FILTERED, [
      [purchaseOrderListKey({ ...FIRST_PAGE, ...ASKED }), pageOf([ISSUED])],
    ]);
    expect(html).toContain('PO-2026-000007');
    expect(html).toContain(`placeholder="${ar(`${P}.searchPlaceholder`)}"`);
    expect(statuses()?.options.map(({ value }) => value)).toEqual([
      ...ADMINISTRATION_PURCHASE_ORDER_STATUSES,
    ]);
    expect(supplies()?.options).toEqual(
      ADMINISTRATION_PURCHASE_ORDER_RECEIPT_STATUSES.map((value) => ({
        value,
        label: ar(`${P}.receiptStatus.${value}`),
      })),
    );
    // Each control shows what the address holds, so no list is narrowed unsaid.
    expect(statuses()?.value).toEqual(['issued', 'draft']);
    expect(supplies()?.value).toEqual(['partiallyReceived']);
    const search = vi
      .mocked(SearchInput)
      .mock.calls.map(([props]) => props)
      .findLast((props) => props.placeholder === ar(`${P}.searchPlaceholder`));
    expect(search?.value).toBe('PO-2026');
    expect(
      vi
        .mocked(Input)
        .mock.calls.slice(-2)
        .map(([props]) => props.value),
    ).toEqual(['2026-12-01', '2026-12-31']);
  });

  it('are kept across visits by one constant: never the page, nor what one link asked about', () => {
    expect(SOURCE).toContain(
      "const REMEMBERED_FILTERS = ['q', 'status', 'supply', 'supplier', 'from', 'to', 'size'] as const;",
    );
    expect(SOURCE).toContain('useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);');
    // One left out of what the question is made anew for would change the address, and not the list.
    expect(SOURCE).toContain(
      '[search, status, supply, supplierId, rfqId, purchaseRequestId, from, to],',
    );
  });

  it('each change the address, from its first page again, and a page or its size alone', () => {
    goTo.mockClear();
    vi.mocked(Input).mockClear();
    const at =
      'q=PO&status=issued&supply=notReceived&supplier=s-1&from=2026-12-01&to=2026-12-31&rfqId=rfq-1';
    render(
      `${PATH}?${at}&page=2&size=50`,
      [
        [
          purchaseOrderListKey({
            page: 2,
            pageSize: 50,
            search: 'PO',
            status: 'issued',
            receiptStatus: 'notReceived',
            supplierId: 's-1',
            rfqId: 'rfq-1',
            from: '2026-12-01',
            to: '2026-12-31',
          }),
          pageOf([ISSUED], 120),
        ],
      ],
      [VIEW, SUPPLIERS],
    );
    const [states, supply] = [statuses(), supplies()];
    // As the columns stand: the status, what has arrived, then the supplier.
    const last = (calls: readonly number[], back: number): number => calls.at(-back) ?? 0;
    const lists = vi.mocked(MultiSelect).mock;
    expect(lists.calls.slice(-2).map(([props]) => props.label)).toEqual([
      states?.label,
      supply?.label,
    ]);
    expect(last(lists.invocationCallOrder, 1)).toBeLessThan(
      last(vi.mocked(ReferencePicker).mock.invocationCallOrder, 1),
    );
    const search = vi
      .mocked(SearchInput)
      .mock.calls.map(([props]) => props)
      .findLast((props) => props.placeholder === ar(`${P}.searchPlaceholder`));
    const picker = vi.mocked(ReferencePicker).mock.lastCall?.[0];
    const chosen = { id: 's-9', name: { ar: 'مورد', en: 'Supplier' } };
    const pages = vi.mocked(Pagination).mock.lastCall?.[0];
    const day = (name: 'from' | 'to') =>
      vi
        .mocked(Input)
        .mock.calls.map(([props]) => props)
        .findLast(
          (props) => props['aria-label'] === ar(`${P}.filters.${name === 'to' ? 'toLabel' : name}`),
        );
    // Neither day passes the other.
    expect([day('from')?.max, day('to')?.min]).toEqual(['2026-12-31', '2026-12-01']);
    const type = (name: 'from' | 'to', value: string): void =>
      day(name)?.onChange?.({ target: { value } } as never);
    const leave = (name: 'from' | 'to'): void =>
      day(name)?.onBlur?.({ target: { value: '', validity: { badInput: false } } } as never);
    const without = (key: string): string =>
      at
        .split('&')
        .filter((one) => !one.startsWith(`${key}=`))
        .join('&');
    // A date being typed asks nothing until its year is whole.
    for (const value of ['', '0002-11-01', '0202-11-01']) type('from', value);
    expect(goTo).not.toHaveBeenCalled();
    for (const [change, address] of [
      [() => search?.onChange('ورق'), `${at.replace('q=PO', 'q=ورق')}&size=50`],
      [() => search?.onChange(''), `${without('q')}&size=50`],
      [
        () => states?.onChange(['draft', 'issued']),
        `${at.replace('=issued', '=draft,issued')}&size=50`,
      ],
      [() => states?.onChange([]), `${without('status')}&size=50`],
      [
        () => supply?.onChange(['notReceived', 'partiallyReceived']),
        `${at.replace('=notReceived', '=notReceived,partiallyReceived')}&size=50`,
      ],
      [() => supply?.onChange([]), `${without('supply')}&size=50`],
      [
        () => picker?.onChange('s-9', 'مورد', chosen as never),
        `${at.replace('s-1', 's-9')}&size=50`,
      ],
      [() => picker?.onChange('', '', undefined as never), `${without('supplier')}&size=50`],
      [() => type('from', '2026-11-01'), `${at.replace('2026-12-01', '2026-11-01')}&size=50`],
      [() => leave('to'), `${without('to')}&size=50`],
      [() => vi.mocked(FilterBar).mock.lastCall?.[0].onClear?.(), 'size=50'],
      [() => pages?.onPageChange(3), `${at}&page=3&size=50`],
      [() => pages?.onPageSizeChange?.(100), `${at}&size=100`],
    ] as const) {
      change();
      expect(decodeURIComponent(String(goTo.mock.lastCall?.[0]))).toBe(address);
    }
    expect(goTo).toHaveBeenCalledTimes(13);
    // What a link asked about goes with the rest.
    render(`${PATH}?purchaseRequestId=pr-1&size=50`, []);
    vi.mocked(FilterBar).mock.lastCall?.[0].onClear?.();
    expect(String(goTo.mock.lastCall?.[0])).toBe('size=50');
  });

  it('offer no sort: the list answers in one order, the newest first', () => {
    expect(SOURCE).not.toMatch(/sortable|onSortChange|sortBy/u);
  });
});

describe('the supplier’s filter', () => {
  const OF_ONE = purchaseOrderListKey({ ...FIRST_PAGE, supplierId: 's-1' });
  const at = `${PATH}?supplier=s-1`;
  const picker = () => vi.mocked(ReferencePicker).mock.lastCall?.[0];
  const label = (): string | undefined => picker()?.valueLabel;

  it('searches every supplier, a retired one too, for whoever may read them', () => {
    render(at, [[OF_ONE, pageOf([ISSUED])]], [VIEW, SUPPLIERS]);
    expect([picker()?.value, picker()?.allowed]).toEqual(['s-1', true]);
    expect(picker()?.useSearch).toBe(useSupplierFilterSearch);
    expect(picker()?.searchLabel).toBe(ar(`${P}.columns.supplier`));
    // On the bar's one line: the pick in the search's place, the results over the table.
    expect(picker()?.inBar).toBe(true);
    // A retired one says so, and no other does.
    const row = (isActive: boolean): string =>
      renderScreen({
        element: (
          <>
            {picker()?.renderRow({
              id: 's-9',
              code: 'SUP-00009',
              name: { ar: 'مورد', en: 'Supplier' },
              isActive,
            } as never)}
          </>
        ),
        route: '/',
        path: '/',
        keys: [],
      });
    expect(row(false)).toContain(ar('administration.status.inactive'));
    expect(row(true)).not.toContain(ar('administration.status.inactive'));
    expect(row(true)).toContain('SUP-00009');
  });

  it('is said to need the right to read suppliers, and one an address holds is a chip of its own', () => {
    expect(render()).toContain(ar(`${P}.filters.supplierNoAccess`));
    expect(render()).not.toContain('data-link-chip');
    const chip = (html: string): string =>
      text(`<${html.split('data-link-chip="supplier"')[1]?.split('<button')[0] ?? ''}`);
    const named = render(at, [[OF_ONE, pageOf([ISSUED])]]);
    expect(chip(named)).toBe('المورد الأول');
    expect(named).not.toContain(ar(`${P}.filters.supplierNoAccess`));
    // No row to name it: narrowed all the same, and it says so.
    expect(chip(render(at, [[OF_ONE, pageOf([])]]))).toBe(ar(`${P}.filters.supplier`));
    expect(SOURCE).toContain('onClear={() => patch({ supplier: null })}');
    expect(render(at, [[OF_ONE, pageOf([ISSUED])]], [VIEW, SUPPLIERS])).not.toContain(
      'data-link-chip',
    );
  });

  it('names one held by the address from its rows, else from its record', () => {
    render(at, [[OF_ONE, pageOf([ISSUED])]], [VIEW, SUPPLIERS]);
    expect(label()).toBe('المورد الأول');
    const none = [OF_ONE, pageOf([])] as const;
    const record = [
      supplierKey('s-1'),
      { id: 's-1', name: { ar: 'مورد بلا أوامر', en: 'X' } },
    ] as const;
    render(at, [none, record], [VIEW, SUPPLIERS]);
    expect(label()).toBe('مورد بلا أوامر');
    // Until one says it, no name is said, and the filter is said still.
    render(at, [none], [VIEW, SUPPLIERS]);
    expect(label()).toBe(ar(`${P}.filters.supplier`));
    // A pick is kept in both languages, with the id it was picked for: back to another supplier names it.
    expect(SOURCE).toContain('supplier.pick(id, row);');
    expect(SUPPLIER_FILTER).toContain('const pickedName = picked.id === id ? picked.name : null;');
    expect(SUPPLIER_FILTER).toContain('setPicked({ id: pickedId, name: row?.name ?? null })');
  });
});

describe('what one link asked about', () => {
  const chip = (html: string, of: 'request' | 'rfq'): string | null =>
    html.includes(`data-link-chip="${of}"`)
      ? text(`<${html.split(`data-link-chip="${of}"`)[1]?.split('<button')[0] ?? ''}`)
      : null;
  const BOTH = `${PATH}?rfqId=rfq-1&purchaseRequestId=pr-1`;
  const LIST = purchaseOrderListKey({ ...FIRST_PAGE, rfqId: 'rfq-1', purchaseRequestId: 'pr-1' });
  const RECORDS: Seed = [
    [rfqKey('rfq-1'), rfqDetail({ number: 'RFQ-2026-000031' })],
    [purchaseRequestKey('pr-1'), purchaseRequestDetail()],
  ];

  it('is a chip only when it was asked, by its number where that can be read', () => {
    const plain = render();
    expect([chip(plain, 'rfq'), chip(plain, 'request')]).toEqual([null, null]);
    // A row says its RFQ's number to whoever opened the register; a request's is its record's alone.
    const rows = render(BOTH, [[LIST, pageOf([ISSUED])], ...RECORDS]);
    expect(chip(rows, 'rfq')).toBe(`${ar(`${P}.filters.rfqIs`)} RFQ-2026-000007`);
    // The number is never broken, and the chip grows with its words, on a phone's width too.
    expect(rows).toContain('<span dir="ltr" class="whitespace-nowrap">RFQ-2026-000007</span>');
    expect(rows).toMatch(/data-link-chip="rfq" class="inline-flex min-h-9 max-w-full /u);
    expect(chip(rows, 'request')).toBe(ar(`${P}.filters.request`));
    // No row to say it: the RFQ's record is asked, by whoever may read one.
    const none = render(BOTH, [[LIST, pageOf([])], ...RECORDS], [VIEW, RFQS, REQUESTS]);
    expect(chip(none, 'rfq')).toBe(`${ar(`${P}.filters.rfqIs`)} RFQ-2026-000031`);
    expect(chip(none, 'request')).toBe(`${ar(`${P}.filters.requestIs`)} PR-2026-000014`);
    expect(chip(render(BOTH, [[LIST, pageOf([])], ...RECORDS]), 'rfq')).toBe(
      ar(`${P}.filters.rfq`),
    );
    // A request opens under the key of whoever approves it too.
    const approver = [VIEW, 'administrationPurchaseRequest.approve'];
    expect(chip(render(BOTH, [[LIST, pageOf([])], ...RECORDS], approver), 'request')).toContain(
      'PR-2026-000014',
    );
  });

  it('is taken off by its own button, and leaves the other', () => {
    const html = render(BOTH, [[LIST, pageOf([ISSUED])]]);
    for (const [name, key] of [
      ['clearRfq', 'rfqId'],
      ['clearRequest', 'purchaseRequestId'],
    ] as const) {
      expect(html).toContain(`aria-label="${ar(`${P}.filters.${name}`)}"`);
      expect(SOURCE).toMatch(
        new RegExp(
          `clearLabel=\\{t\\(\`\\$\\{P\\}\\.filters\\.${name}\`\\)\\}\\s+onClear=\\{\\(\\) => patch\\(\\{ ${key}: null \\}\\)\\}`,
          'u',
        ),
      );
    }
  });
});

describe('a row, an empty register and a failed read', () => {
  it('opens the order’s record', () => {
    expect(SOURCE).toContain(
      'onRowClick={(order) => navigate(`/administration/purchase-orders/${order.id}`)}',
    );
  });

  it('says there is none yet, or that nothing matches, a chip’s question included', () => {
    expect(text(render(PATH, [[purchaseOrderListKey(FIRST_PAGE), pageOf([])]]))).toContain(
      ar(`${P}.empty.none`),
    );
    for (const [at, param] of [
      ['q=PO', { search: 'PO' }],
      ['status=closed', { status: 'closed' }],
      ['supply=fullyReceived', { receiptStatus: 'fullyReceived' }],
      ['supplier=s-1', { supplierId: 's-1' }],
      ['rfqId=rfq-1', { rfqId: 'rfq-1' }],
      ['purchaseRequestId=pr-1', { purchaseRequestId: 'pr-1' }],
      ['from=2026-12-01', { from: '2026-12-01' }],
      ['to=2026-12-31', { to: '2026-12-31' }],
    ] as const) {
      const html = render(`${PATH}?${at}`, [
        [purchaseOrderListKey({ ...FIRST_PAGE, ...param }), pageOf([])],
      ]);
      expect(text(html), at).toContain(ar(`${P}.empty.filtered`));
      expect(vi.mocked(FilterBar).mock.lastCall?.[0].hasActiveFilters, at).toBe(true);
    }
  });

  it('tells who may write one where to start, when they may read the RFQs it starts from (P4.W2)', () => {
    const empty = [[purchaseOrderListKey(FIRST_PAGE), pageOf([])]] as const;
    const [create, rfqs] = ['administrationPurchaseOrder.create', 'administrationRfq.view'];
    const said = (keys: string[]): string => text(render(PATH, empty, [VIEW, ...keys]));
    expect(said([create, rfqs])).toContain(ar(`${P}.empty.noneCreate`));
    for (const keys of [[create], [rfqs]]) {
      expect(said(keys)).toContain(ar(`${P}.empty.none`));
      expect(said(keys)).not.toContain(ar(`${P}.empty.noneCreate`));
    }
    // What was asked matches nothing, whoever asked it.
    const none = render(
      `${PATH}?q=PO`,
      [[purchaseOrderListKey({ ...FIRST_PAGE, search: 'PO' }), pageOf([])]],
      [VIEW, create, rfqs],
    );
    expect(text(none)).toContain(ar(`${P}.empty.filtered`));
  });

  it('says a failed read in the table, with a retry, and never that the register is empty', () => {
    const failed = render(PATH, [], [VIEW], {
      failing: [purchaseOrderListKey(FIRST_PAGE)],
      failure: new ApiError(ErrorCodes.INTERNAL, 'x', 500),
    });
    expect(failed).toContain(ar('common.retry'));
    expect(SOURCE).toContain('onRetry={() => void refetch()}');
    // Nor while the first read is out.
    for (const html of [failed, render(PATH, [])])
      expect(text(html)).not.toContain(ar(`${P}.empty.none`));
  });

  it('goes back to the last page there is from one past it, replaced in the address', () => {
    expectWayBack({
      read: vi.mocked(usePurchaseOrders),
      draw: (query) => render(`${PATH}${query}`, []),
      kept: 'status=issued',
      goTo,
    });
  });

  it('stays there, and calls no register empty, only once this page’s own answer is in', () => {
    expectOwnAnswerFirst({
      read: vi.mocked(usePurchaseOrders),
      draw: (page) => render(`${PATH}?page=${page}`, []),
      row: ISSUED,
    });
  });
});

describe('the file (P4.W4)', () => {
  const EXPORT = 'administrationPurchaseOrder.export';
  const words = `${ar('administration.rfqs.comparison.export')}</`;
  const exportFile = vi.mocked(ordersApi.exportPurchaseOrders);
  const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
  const button = (): Record<string, unknown> | undefined =>
    page.buttons.findLast((props) => 'data-orders-export' in props);
  const press = (): void => (button()?.onClick as () => void)();

  beforeEach(() => {
    page.exporting = false;
    page.buttons = [];
    exportFile.mockReset();
    failed.mockClear();
  });

  it('is offered to who holds its key, after what awaits a decision, and of an empty register too', () => {
    expect(render()).not.toContain(words);
    const html = render(undefined, undefined, [VIEW, APPROVE, EXPORT]);
    const awaiting = html.indexOf(`${ar('administration.purchaseRequests.awaiting.title')}</`);
    expect(awaiting).toBeGreaterThan(-1);
    expect(html.indexOf(words)).toBeGreaterThan(awaiting);
    const empty = render(PATH, [[purchaseOrderListKey(FIRST_PAGE), pageOf([])]], [VIEW, EXPORT]);
    expect(empty).toContain(words);
    expect(button()?.disabled).toBeUndefined();
  });

  it('is of every order the list’s filters find: the eight of them, and never its page', () => {
    exportFile.mockResolvedValue();
    render(`${FILTERED}&page=2&size=50`, [], [VIEW, EXPORT]);
    press();
    // The API refuses a page here: the query is strict.
    expect(exportFile).toHaveBeenCalledExactlyOnceWith(ASKED);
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
    await vi.waitFor(() => expect(page.exporting).toBe(false));
    expect(failed).not.toHaveBeenCalled();
  });

  it('says that none was written, and why, in a title that fits one line', async () => {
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
    expect(page.exporting).toBe(false);
  });
});
