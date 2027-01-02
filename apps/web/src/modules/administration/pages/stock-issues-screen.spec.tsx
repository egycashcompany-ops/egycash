// The register of the stock issues, proven against what it renders (P6 plan §9.4; P6.W3a): the module's board
// frame under the sidebar row's title, with the way to the requests that await issue for whoever may issue and
// read them, and no «new»; its columns in order, and the branch among them for whoever reads more than one; an
// issue without a number said in words, the department that asked and who takes the goods, and the request's
// number no link; each filter sent by the server's names and written into the address, the days labelled as
// the posting's and a department by every branch copy of it; the item searched among the retired ones; the
// request a link asked about on a chip; and a row, an empty register, an emptied page and a failed read, of
// the list or of the departments' names. What the store's filter, the department's and the day boxes do by
// themselves is proven where each was first drawn.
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
import type * as QueriesModule from '../api/stock-issues-queries';
import type * as WarehousesQueriesModule from '../api/warehouses-queries';
import type * as LinkChipModule from '../components/LinkChip';
import type * as ReferencePickerModule from '../components/ReferencePicker';
import {
  ADMINISTRATION_POSTING_STATUSES,
  ErrorCodes,
  ListAdministrationStockIssuesQuerySchema,
  type AdministrationStockIssueDto,
  type MeDto,
  type OrgUnitOptionDto,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { formatDate, formatNumber } from '../../../shared/lib/format';
import { Button } from '../../../shared/ui/Button';
import { DataTable, type DataTableProps } from '../../../shared/ui/DataTable';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { Pagination } from '../../../shared/ui/Pagination';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { Input, Select } from '../../../shared/ui/form';
import {
  departmentNamesKey,
  itemKey,
  materialRequestKey,
  stockIssueListKey,
} from '../api/administration-keys';
import { useStockedItemSearch } from '../api/catalog-queries';
import { useStockIssues } from '../api/stock-issues-queries';
import { useWarehouseFilterSearch } from '../api/warehouses-queries';
import { LinkChip } from '../components/LinkChip';
import { ReferencePicker } from '../components/ReferencePicker';
import { answerOnce, expectOwnAnswerFirst, expectWayBack, pageTold } from '../last-page-fixtures';
import { materialDetail } from '../material-request-fixtures';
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
import { issueRow } from '../stock-issue-fixtures';
import { StockIssuesPage } from './StockIssuesPage';

const goTo = vi.hoisted(() =>
  vi.fn<(sp: URLSearchParams, options?: { replace: boolean }) => void>(),
);
const navigate = vi.hoisted(() => vi.fn<(to: string) => void>());
/** What the list answers in place of what the cache holds: a page kept from before, a retry watched. */
const list = vi.hoisted(() => ({ over: {} as Record<string, unknown> }));
/** The item's pick, as its hook keeps it between two drawings. */
const kept = vi.hoisted(() => ({ picked: null as unknown }));
/** The reading of the departments' names again. */
const namesAgain = vi.hoisted(() => vi.fn());
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    // The one state a case follows from one drawing to the next. The store's pick is another hook's.
    useState: (initial: unknown) =>
      /^\s*at useStockedItemFilter /u.test(new Error().stack?.split('\n')[2] ?? '')
        ? [kept.picked ?? initial, (next: unknown) => (kept.picked = next)]
        : actual.useState(initial),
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
vi.mock('../api/stock-issues-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof QueriesModule>();
  return {
    ...actual,
    useStockIssues: vi.fn((...asked: Parameters<typeof actual.useStockIssues>) => ({
      ...actual.useStockIssues(...asked),
      ...list.over,
    })),
  };
});
vi.mock('../api/warehouses-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof WarehousesQueriesModule>();
  return {
    ...actual,
    useDepartmentNames: (...asked: Parameters<typeof actual.useDepartmentNames>) => ({
      ...actual.useDepartmentNames(...asked),
      refetch: namesAgain,
    }),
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
    Select: vi.fn((props: Parameters<typeof actual.Select>[0]) =>
      createElement(actual.Select, props),
    ),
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
const SOURCE = readFileSync(join(HERE, 'StockIssuesPage.tsx'), 'utf8');

const VIEW = 'administrationStockIssue.view';
const CREATE = 'administrationStockIssue.create';
const REQUESTS = 'administrationMaterialRequest.view';
const STORES = 'administrationWarehouse.view';
const ITEMS = 'administrationItem.view';
const P = 'administration.stockIssues';
const STOCK = 'administration.stockAdjustments';
/** What any request is called by. */
const ANY = 'administration.purchaseRequests';
const DAYS = 'administration.openingBalances.filters';
const PATH = '/administration/stock-issues';

const FIRST_PAGE = { page: 1, pageSize: 25 };
const POSTED = issueRow();
const DRAFT = issueRow({
  id: 'si-2',
  number: null,
  status: 'draft',
  departmentName: null,
  lineCount: 0,
  postedAt: null,
});
const CANCELLED = issueRow({
  id: 'si-3',
  number: null,
  status: 'cancelled',
  postedAt: null,
  warehouse: {
    warehouseId: 'w-2',
    code: 'ALX-01',
    name: { ar: 'مخزن الإسكندرية', en: 'Alexandria store' },
    branchName: { ar: 'فرع الإسكندرية', en: 'Alexandria branch' },
  },
});

const unit = (id: string, name: string, catalogId: string | null): OrgUnitOptionDto =>
  ({ id, code: id, name: { ar: name, en: name }, parentId: 'b', catalogId }) as OrgUnitOptionDto;
/** One company department in two branches, and another once. */
const DEPARTMENTS = [
  unit('6500000000000000000000d1', 'خدمة العملاء', 'cat-cs'),
  unit('6500000000000000000000d2', 'خدمة العملاء', 'cat-cs'),
  unit('6500000000000000000000d3', 'نظم المعلومات', null),
];
const BOTH = ['6500000000000000000000d1', '6500000000000000000000d2'];
/** What a department no copy carries is asked as: nobody. */
const NOBODY = ['000000000000000000000000'];

type Seed = readonly (readonly [readonly unknown[], unknown])[];
/** The first page of what was asked, holding `rows`. */
const listed = (
  asked: Record<string, unknown>,
  rows: AdministrationStockIssueDto[],
): Seed[number] => [stockIssueListKey({ ...FIRST_PAGE, ...asked }), pageOf(rows)];

const render = (
  path = PATH,
  seed: Seed = [listed({}, [POSTED, DRAFT, CANCELLED])],
  keys: string[] = [VIEW],
  {
    failing = [],
    me = {},
    departments = DEPARTMENTS,
  }: {
    failing?: readonly (readonly unknown[])[];
    me?: Partial<MeDto>;
    /** Null while their names were never read. */
    departments?: OrgUnitOptionDto[] | null;
  } = {},
): string =>
  renderScreen({
    element: <StockIssuesPage />,
    route: PATH,
    path,
    keys,
    seed: [
      ...(departments === null ? [] : [[departmentNamesKey(), departments] as const]),
      ...seed,
    ],
    failing,
    failure: new ApiError(ErrorCodes.INTERNAL, 'x', 500),
    me,
  });

/** A reader whose issues' key reaches these branches, and whose requests' key reaches every one. */
const reaching = (branchIds: string[]): Partial<MeDto> =>
  ({
    permissions: { [VIEW]: 'branch', [REQUESTS]: 'organization' },
    branchId: branchIds[0],
    branchIds,
  }) as Partial<MeDto>;

const lastAsked = (): unknown => vi.mocked(useStockIssues).mock.lastCall?.[0];
/** Whether the list was asked at all on the last drawing. */
const wasAsked = (): unknown => vi.mocked(useStockIssues).mock.lastCall?.[1];
const table = (): DataTableProps<AdministrationStockIssueDto> =>
  vi.mocked(DataTable).mock.lastCall?.[0] as DataTableProps<AdministrationStockIssueDto>;
/** The bar's own search: each reference box holds another. */
const searchBox = () =>
  vi
    .mocked(SearchInput)
    .mock.calls.map(([props]) => props)
    .findLast((props) => props.placeholder === ar(`${P}.searchPlaceholder`));
const NAMES = {
  warehouse: `${STOCK}.columns.warehouse`,
  item: `${STOCK}.lines.item`,
} as const;
const picker = (name: keyof typeof NAMES) =>
  vi
    .mocked(ReferencePicker)
    .mock.calls.map(([props]) => props)
    .findLast((props) => props.searchLabel === ar(NAMES[name]));
/** The department's box, by the column it narrows. */
const departmentBox = () =>
  vi
    .mocked(Select)
    .mock.calls.map(([props]) => props)
    .findLast((props) => props['aria-label'] === ar(`${ANY}.columns.department`));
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
  `${P}.fields.request`,
  `${P}.fields.department`,
  `${P}.fields.recipient`,
  `${STOCK}.columns.warehouse`,
  `${STOCK}.columns.lines`,
  `${STOCK}.fields.postedAt`,
].map((key) => ar(key));

beforeEach(() => {
  list.over = {};
  kept.picked = null;
  vi.clearAllMocks();
});

describe('the register of stock issues', () => {
  it('wears the module’s board frame, titled as its sidebar row', () => {
    const html = render();
    expect(html).toMatch(new RegExp(`<h1[^>]*>${ar('administration.nav.stockIssues')}</h1>`, 'u'));
    expect(html).toContain('href="/administration"');
    expect(SOURCE).toContain('<PageContainer fullHeight>');
    expect(SOURCE).toContain('<div className={BOARD_FRAME}>');
    expect(SOURCE).toContain('<div className={BOARD_TABLE_FILL_LOW}>');
    expect(table().stickyHead).toBe(true);
  });

  it('opens the requests that await issue for whoever may issue and read them, and no «new» for anybody', () => {
    const inHeader = (keys: string[], path = PATH) => {
      vi.mocked(Button).mockClear();
      render(path, undefined, [VIEW, ...keys]);
      return vi
        .mocked(Button)
        .mock.calls.map(([props]) => props)
        .filter((props) => props.size === 'sm');
    };
    // The page it opens asks the requests' own key: without it the button would lead to a refusal.
    for (const keys of [[], [CREATE], [REQUESTS]]) expect(inHeader(keys), String(keys)).toEqual([]);
    const [awaiting, ...others] = inHeader([CREATE, REQUESTS]);
    expect(others).toEqual([]);
    expect(awaiting?.children).toBe(ar('administration.materialRequests.awaitingIssue'));
    // It opens another list, and starts nothing.
    expect(awaiting?.variant).toBe('secondary');
    awaiting?.onClick?.({} as never);
    const open =
      '/administration/material-requests?status=approved&issue=notIssued,partiallyIssued';
    expect(decodeURIComponent(String(navigate.mock.lastCall?.[0]))).toBe(open);
    // Of the store this list is narrowed to, and of no other thing it is narrowed to.
    const [ofStore] = inHeader([CREATE, REQUESTS], `${PATH}?warehouse=w-1&status=draft&q=ISS`);
    ofStore?.onClick?.({} as never);
    expect(decodeURIComponent(String(navigate.mock.lastCall?.[0]))).toBe(`${open}&warehouse=w-1`);
    expect(SOURCE).not.toContain('stock-issues/new');
  });

  it('says of one branch’s issues no branch, and names it to whoever reads several', () => {
    const head = (me: Partial<MeDto>): string[] =>
      headings(render(undefined, undefined, undefined, { me }));
    // By the register's own key: what they may ask of other branches says nothing of this list.
    expect(head(reaching(['b-1']))).toEqual(EIGHT);
    const nine = [...EIGHT.slice(0, 6), ar(`${STOCK}.columns.branch`), ...EIGHT.slice(6)];
    expect(head(reaching(['b-1', 'b-2']))).toEqual(nine);
    // Everybody's, for the organization's reader, until one branch is chosen in the top bar.
    expect(headings(render())).toEqual(nine);
    expect(rowOf(render(), 'ISS-2027-000001')[6]).toBe('فرع القاهرة');
    expect(withBranchChosen(() => headings(render()))).toEqual(EIGHT);
  });

  it('shows in each cell what it is, in its own direction', () => {
    // The requests' key changes nothing here: the number of the request is text for everybody.
    const html = render(undefined, undefined, [VIEW, REQUESTS], { me: reaching(['b-1']) });
    const cells = rowOf(html, 'ISS-2027-000001');
    expect(cells[0]).toBe(
      '<span class="whitespace-nowrap font-mono text-xs" dir="ltr">ISS-2027-000001</span>',
    );
    expect(text(cells[1] ?? '')).toBe(ar('administration.postingStatus.posted'));
    expect(cells[2]).toBe(
      '<span class="whitespace-nowrap font-mono text-xs" dir="ltr">MR-2027-000001</span>',
    );
    expect(cells[3]).toBe('خدمة العملاء');
    // A name stored in Arabic is isolated inside its cell, never turned on the cell itself.
    expect(cells[4]).toBe('<span dir="auto">سمير عادل</span>');
    // The store's code stands under its name: two may share one.
    expect(cells[5]).toMatch(
      /^<span class="block">مخزن القاهرة الرئيسي<\/span><span class="block [^"]*"><span dir="ltr" class="whitespace-nowrap font-mono">CAI-01<\/span><\/span>$/u,
    );
    expect(cells[6]).toBe(
      `<span class="whitespace-nowrap tabular-nums">${formatNumber(2, 'ar')}</span>`,
    );
    expect(cells[7]).toBe(
      `<span class="whitespace-nowrap">${formatDate(POSTED.postedAt ?? '', 'ar')}</span>`,
    );
    expect(html).not.toContain('href="/administration/material-requests');
  });

  it('holds no cost and no word that one is hidden, whoever reads it', () => {
    expect(SOURCE).not.toMatch(/formatMoney|unitCost|totalCost|currency/u);
  });

  it('says one without a number in words, and a dash for what it does not say yet', () => {
    const html = render(undefined, undefined, undefined, { me: reaching(['b-1']) });
    const draft = rowOf(html, ar(`${STOCK}.unnumbered`));
    expect(text(draft[0] ?? '')).toBe(ar(`${STOCK}.unnumbered`));
    expect(draft[0]).not.toContain('dir="ltr"');
    expect(text(draft[1] ?? '')).toBe(ar('administration.postingStatus.draft'));
    // Its department left its branch since, or never had a name; and a draft was posted on no day.
    expect([3, 6, 7].map((cell) => text(draft[cell] ?? ''))).toEqual([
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
  'q=ISS&status=posted&dept=catalog:cat-cs&warehouse=w-1&item=i-1&from=2027-01-01&to=2027-01-31&materialRequestId=mr-1';
const MAY = [VIEW, STORES, ITEMS];

describe('its filters', () => {
  it('are sent by the server’s own names, a word that is no status left out', () => {
    const asked = {
      search: 'ISS-2027',
      status: 'posted,draft',
      departmentIds: BOTH,
      warehouseId: ID,
      materialRequestId: ID,
      itemId: ID,
      from: '2027-01-01',
      to: '2027-01-31',
    };
    const html = render(
      `${PATH}?q=ISS-2027&status=posted,approved,draft&dept=catalog%3Acat-cs&warehouse=${ID}&item=${ID}&materialRequestId=${ID}&from=2027-01-01&to=2027-01-31`,
      [listed(asked, [POSTED])],
    );
    expect(html).toContain('ISS-2027-000001');
    expect(lastAsked()).toEqual({ ...FIRST_PAGE, ...asked });
    // Its query is strict: a name it does not know is refused.
    const sent = { ...FIRST_PAGE, ...asked, departmentIds: BOTH.join(',') };
    expect(ListAdministrationStockIssuesQuerySchema.safeParse(sent).success).toBe(true);
    // Each control shows what the address holds, so no list is narrowed unsaid.
    const states = vi.mocked(MultiSelect).mock.lastCall?.[0];
    expect(states?.options).toEqual(
      ADMINISTRATION_POSTING_STATUSES.map((status) => ({
        value: status,
        label: ar(`administration.postingStatus.${status}`),
      })),
    );
    expect(states?.value).toEqual(['posted', 'draft']);
    expect(searchBox()?.value).toBe('ISS-2027');
    expect(departmentBox()?.value).toBe('catalog:cat-cs');
    expect([day('from')?.value, day('to')?.value]).toEqual(['2027-01-01', '2027-01-31']);
    // Neither day passes the other.
    expect([day('from')?.max, day('to')?.min]).toEqual(['2027-01-31', '2027-01-01']);
  });

  it('call their days the posting’s, for they leave every draft out', () => {
    expect(text(render())).toContain(ar(`${DAYS}.from`));
    expect(ar(`${DAYS}.from`)).toContain('الترحيل');
    expect(ar(`${DAYS}.toLabel`)).toContain('الترحيل');
    expect([day('from'), day('to')]).not.toContain(undefined);
  });

  it('are none on a bare visit, and none that the address holds and no calendar has', () => {
    for (const path of [PATH, `${PATH}?from=yesterday&to=2027-02-30&status=nonsense`]) {
      render(path);
      expect(lastAsked(), path).toEqual(FIRST_PAGE);
      expect(vi.mocked(FilterBar).mock.lastCall?.[0].hasActiveFilters, path).toBe(false);
      expect([day('from')?.value, day('to')?.value], path).toEqual(['', '']);
    }
    expect(LinkChip).not.toHaveBeenCalled();
  });

  it('are kept across visits by one constant: never the page, nor the request a link asked about', () => {
    expect(/const REMEMBERED_FILTERS = \[([^\]]*)\] as const;/u.exec(SOURCE)?.[1]).toBe(
      "\n  'q',\n  'status',\n  'dept',\n  'warehouse',\n  'item',\n  'from',\n  'to',\n  'size',\n",
    );
    expect(SOURCE).toContain('useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);');
  });

  it('each change the address, from its first page again, and a page or its size alone', () => {
    const asked = {
      page: 2,
      pageSize: 50,
      search: 'ISS',
      status: 'posted',
      departmentIds: BOTH,
      warehouseId: 'w-1',
      materialRequestId: 'mr-1',
      itemId: 'i-1',
      from: '2027-01-01',
      to: '2027-01-31',
    };
    render(
      `${PATH}?${ALL}&page=2&size=50`,
      [[stockIssueListKey(asked), pageOf([POSTED], 120)]],
      MAY,
    );
    const states = vi.mocked(MultiSelect).mock.lastCall?.[0];
    const pages = vi.mocked(Pagination).mock.lastCall?.[0];
    const choose = (value: string): void =>
      departmentBox()?.onChange?.({ target: { value } } as never);
    const without = (key: string): string =>
      ALL.split('&')
        .filter((one) => !one.startsWith(`${key}=`))
        .join('&');
    for (const [press, address] of [
      [() => searchBox()?.onChange('ISS-2027'), `${ALL.replace('q=ISS', 'q=ISS-2027')}&size=50`],
      [() => searchBox()?.onChange(''), `${without('q')}&size=50`],
      [
        () => states?.onChange(['draft', 'posted']),
        `${ALL.replace('=posted', '=draft,posted')}&size=50`,
      ],
      [() => states?.onChange([]), `${without('status')}&size=50`],
      [
        () => choose('unit:6500000000000000000000d3'),
        `${ALL.replace('catalog:cat-cs', 'unit:6500000000000000000000d3')}&size=50`,
      ],
      [() => choose(''), `${without('dept')}&size=50`],
      [
        () => picker('warehouse')?.onChange('w-9', 'x', warehouse({ id: 'w-9' })),
        `${ALL.replace('w-1', 'w-9')}&size=50`,
      ],
      [() => picker('warehouse')?.onChange('', ''), `${without('warehouse')}&size=50`],
      [
        () => picker('item')?.onChange('i-9', 'x', item({ id: 'i-9' })),
        `${ALL.replace('i-1', 'i-9')}&size=50`,
      ],
      [() => picker('item')?.onChange('', ''), `${without('item')}&size=50`],
      [
        () => day('from')?.onChange?.({ target: { value: '2026-12-01' } } as never),
        `${ALL.replace('2027-01-01', '2026-12-01')}&size=50`,
      ],
      [
        () => day('to')?.onChange?.({ target: { value: '2027-01-30' } } as never),
        `${ALL.replace('2027-01-31', '2027-01-30')}&size=50`,
      ],
      [() => chip('request')?.onClear(), `${without('materialRequestId')}&size=50`],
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

  it('name the store by a row in its box, the retired ones found too, and never by a row kept from before', () => {
    render(`${PATH}?warehouse=w-1`, [listed({ warehouseId: 'w-1' }, [POSTED])], MAY);
    expect(picker('warehouse')).toMatchObject({ value: 'w-1', valueLabel: STORE.name.ar });
    expect(picker('warehouse')?.useSearch).toBe(useWarehouseFilterSearch);
    expect(LinkChip).not.toHaveBeenCalled();
    // After Back the rows shown are the address's before, until this one is answered.
    list.over = { data: pageOf([POSTED]), isLoading: false, isPlaceholderData: true };
    render(`${PATH}?warehouse=w-9&materialRequestId=mr-9`, [], MAY);
    expect(picker('warehouse')).toMatchObject({
      value: 'w-9',
      valueLabel: ar('administration.stock.filters.warehouse'),
    });
    expect(chip('request')?.number).toBeUndefined();
    // A pick is named before its rows come: the filter keeps the one it was given.
    expect(SOURCE).toContain('store.pick(id, row);');
  });

  it('are chips for whoever may not search what they name, each taken off alone', () => {
    const plain = render();
    for (const sentence of [
      'administration.warehouses.picker.noAccess',
      'administration.stock.filters.itemNoAccess',
    ])
      expect(plain, sentence).toContain(ar(sentence));
    const at = 'warehouse=w-1&item=i-1';
    const asked = { warehouseId: 'w-1', itemId: 'i-1' };
    // The item's record is there to be read, and is not asked for without a key that reads the items.
    render(`${PATH}?${at}`, [listed(asked, [POSTED]), [itemKey('i-1'), item()]]);
    expect(['warehouse', 'item'].map((of) => chip(of)?.label)).toEqual([
      STORE.name.ar,
      ar('administration.stock.filters.item'),
    ]);
    expect(addressAfter(() => chip('warehouse')?.onClear())).toBe('item=i-1');
    expect(addressAfter(() => chip('item')?.onClear())).toBe('warehouse=w-1');
  });
});

describe('the department’s filter', () => {
  const at = `${PATH}?dept=catalog%3Acat-cs`;

  it('offers each company department once, and asks for every branch copy of the one chosen', () => {
    const html = render(at, [listed({ departmentIds: BOTH }, [POSTED])]);
    expect(html).toContain('ISS-2027-000001');
    expect(html.match(/<option value="catalog:cat-cs"[^>]*>خدمة العملاء<\/option>/gu)).toHaveLength(
      1,
    );
    // One no copy carries any more is asked as nobody's, never as everybody's.
    const gone = render(`${PATH}?dept=catalog%3Agone`, [
      listed({ departmentIds: NOBODY }, []),
      listed({}, [POSTED]),
    ]);
    expect(gone).not.toContain('ISS-2027-000001');
    expect(text(gone)).toContain(ar(`${P}.empty.filtered`));
  });

  it('waits for the names before it asks, and says that it is being read', () => {
    const both: Seed = [listed({}, [POSTED]), listed({ departmentIds: NOBODY }, [])];
    const html = render(at, both, [VIEW], { departments: null });
    expect(wasAsked()).toBe(false);
    expect(table()).toMatchObject({ loading: true, error: undefined });
    for (const one of ['none', 'filtered'])
      expect(text(html), one).not.toContain(ar(`${P}.empty.${one}`));
    // With none held, nothing waits for them.
    render(PATH, both, [VIEW], { departments: null });
    expect(wasAsked()).toBe(true);
    expect(table().loading).toBe(false);
  });

  it('says that the names could not be read, in place of the list, and reads them again', () => {
    const failing = [departmentNamesKey()];
    const both: Seed = [listed({}, [POSTED]), listed({ departmentIds: NOBODY }, [])];
    const refetch = vi.fn();
    list.over = { refetch };
    const html = render(at, both, [VIEW], { departments: null, failing });
    expect(wasAsked()).toBe(false);
    expect(table()).toMatchObject({ loading: false });
    expect(table().error).toBeDefined();
    expect(html).toContain(ar('common.retry'));
    expect(html).not.toContain('ISS-2027-000001');
    // Its retry is the names', and never the list's, which was not asked.
    table().onRetry?.();
    expect(namesAgain).toHaveBeenCalledOnce();
    expect(refetch).not.toHaveBeenCalled();
    // Nor does a page kept from before draw its pager under that.
    vi.mocked(Pagination).mockClear();
    list.over = { data: pageOf([POSTED], 60) };
    render(at, [], [VIEW], { departments: null, failing });
    expect(Pagination).not.toHaveBeenCalled();
    // With none held the list stands, and the box says it of itself.
    list.over = {};
    expect(render(PATH, both, [VIEW], { departments: null, failing })).toContain('ISS-2027-000001');
  });

  it('takes what is kept while the names are unread for no answer, on a later page too', () => {
    for (const [failing, waits] of [
      [[], true],
      [[departmentNamesKey()], false],
    ] as const) {
      answerOnce(vi.mocked(useStockIssues), pageOf([]));
      render(`${at}&page=2`, [], [VIEW], { departments: null, failing });
      expect(pageTold()).toMatchObject({ page: 2, settled: false });
      expect([table().loading, table().error === undefined]).toEqual([waits, waits]);
      // Nor is it waited for, kept from another question though it is: the retry stays in view.
      answerOnce(vi.mocked(useStockIssues), pageOf([]), { isPlaceholderData: true });
      render(`${at}&page=2`, [], [VIEW], { departments: null, failing });
      expect(table().loading).toBe(waits);
    }
  });
});

describe('the item’s filter', () => {
  const at = `${PATH}?item=i-1`;

  it('searches the stocked items, a retired one too, and marks it: what was issued of it stays', () => {
    render(at, [listed({ itemId: 'i-1' }, [POSTED])], MAY);
    expect(picker('item')?.useSearch).toBe(useStockedItemSearch);
    expect(picker('item')).toMatchObject({ value: 'i-1', allowed: true, inBar: true });
    const { noResults, placeholder } = picker('item')?.texts ?? { noResults: '', placeholder: '' };
    expect(`${ar(noResults)} ${ar(placeholder)}`).not.toMatch(/نشط/u);
    const row = (over: Parameters<typeof item>[0]): string =>
      text(
        renderScreen({
          element: <>{picker('item')?.renderRow(item(over))}</>,
          route: '/',
          path: '/',
          keys: [],
        }),
      );
    expect(row({ isActive: true })).toBe('حبر HP 85AITM-00001');
    const retired = ar('administration.status.inactive');
    expect(row({ isActive: false })).toBe(`حبر HP 85A${retired}ITM-00001`);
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

describe('the request a link asked about', () => {
  const at = `${PATH}?materialRequestId=mr-1`;
  const asked = { materialRequestId: 'mr-1' };

  it('is a chip with its number by a row, and by its record over none', () => {
    render(at, [listed(asked, [POSTED])]);
    expect(chip('request')).toMatchObject({
      label: ar(`${P}.filters.requestIs`),
      number: 'MR-2027-000001',
      clearLabel: ar(`${P}.filters.clearRequest`),
    });
    const record = [materialRequestKey('mr-1'), materialDetail({ number: 'MR-2027-000009' })];
    render(at, [listed(asked, []), record as unknown as Seed[number]], [VIEW, REQUESTS]);
    expect(chip('request')?.number).toBe('MR-2027-000009');
    // Whoever holds no key of requests is told that one was asked about.
    render(at, [listed(asked, [])]);
    expect(chip('request')?.number).toBeUndefined();
    expect(chip('request')?.label).toBe(ar(`${P}.filters.request`));
  });
});

describe('a row, an empty register, an emptied page and a failed read', () => {
  it('opens the issue’s record, and offers no act on the row', () => {
    render();
    table().onRowClick?.(DRAFT);
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/administration/stock-issues/si-2');
    expect(SOURCE).not.toMatch(/RowActions|Dialog/u);
  });

  it('says there is none yet, or that nothing matches what is asked', () => {
    const said = (query = '', asked = {}, keys = [VIEW]): unknown => {
      render(`${PATH}${query}`, [listed(asked, [])], keys);
      return table().empty;
    };
    // Whoever may write one, and read what it is written on, is told where an issue starts.
    for (const keys of [[VIEW], [VIEW, CREATE], [VIEW, REQUESTS]])
      expect(said('', {}, keys), String(keys)).toBe(ar(`${P}.empty.none`));
    const may = [VIEW, CREATE, REQUESTS];
    expect(said('', {}, may)).toBe(ar(`${P}.empty.noneCreate`));
    expect(ar(`${P}.empty.noneCreate`)).toContain(
      ar('administration.materialRequests.awaitingIssue'),
    );
    expect(said('?q=ISS', { search: 'ISS' }, may)).toBe(ar(`${P}.empty.filtered`));
    expect(Pagination).not.toHaveBeenCalled();
    for (const [query, asked] of [
      ['q=ISS', { search: 'ISS' }],
      ['status=draft', { status: 'draft' }],
      ['dept=catalog%3Acat-cs', { departmentIds: BOTH }],
      ['warehouse=w-1', { warehouseId: 'w-1' }],
      ['item=i-1', { itemId: 'i-1' }],
      ['from=2027-01-01', { from: '2027-01-01' }],
      ['to=2027-01-31', { to: '2027-01-31' }],
      ['materialRequestId=mr-1', { materialRequestId: 'mr-1' }],
    ] as const) {
      expect(said(`?${query}`, asked), query).toBe(ar(`${P}.empty.filtered`));
      expect(vi.mocked(FilterBar).mock.lastCall?.[0].hasActiveFilters, query).toBe(true);
    }
  });

  it('goes back to the last page there is from one past it, as the top bar’s branch leaves it', () => {
    expectWayBack({
      read: vi.mocked(useStockIssues),
      draw: (query) => render(`${PATH}${query}`, []),
      kept: 'status=draft',
      goTo,
    });
  });

  it('stays, and calls no register empty, until this page’s own answer is in', () => {
    expectOwnAnswerFirst({
      read: vi.mocked(useStockIssues),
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
    const failed = render(PATH, [], [VIEW], { failing: [stockIssueListKey(FIRST_PAGE)] });
    expect(failed).toContain(ar('common.retry'));
    table().onRetry?.();
    expect(refetch).toHaveBeenCalledOnce();
    expect(namesAgain).not.toHaveBeenCalled();
    // Nor while the first read is out.
    for (const html of [failed, render(PATH, [])])
      expect(text(html)).not.toContain(ar(`${P}.empty.none`));
    // And over rows already read, which would be shown as they were with nothing said.
    list.over = { data: pageOf([POSTED]), isLoading: false, isError: true, error: new Error('x') };
    expect(render(PATH, [])).toContain(ar('common.retry'));
  });
});
