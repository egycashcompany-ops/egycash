// The register of the opening balances, proven against what it renders (P5 plan §9.4; P5.W2): the module's
// board frame under the stock it opens from; its six columns in order, and the branch among them for
// whoever reads more than one; an opening without a number said in words; a new one opened by whoever may
// write it, and by no one else; each filter sent by the server's names and written into the address, the
// days labelled as the posting's; the store named by a row, and a chip where the reader has no box for it;
// and a row, an empty register and a failed read. What the store's filter and the day boxes do by themselves
// is proven on the adjustments' register, whose components these are.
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
import type * as QueriesModule from '../api/opening-balances-queries';
import type * as LinkChipModule from '../components/LinkChip';
import type * as ReferencePickerModule from '../components/ReferencePicker';
import {
  ADMINISTRATION_POSTING_STATUSES,
  ErrorCodes,
  ListAdministrationOpeningBalancesQuerySchema,
  type AdministrationOpeningBalanceDto,
  type MeDto,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { formatDate, formatNumber } from '../../../shared/lib/format';
import { Button } from '../../../shared/ui/Button';
import { DataTable, type DataTableProps } from '../../../shared/ui/DataTable';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { Pagination } from '../../../shared/ui/Pagination';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { Input } from '../../../shared/ui/form';
import { openingBalanceListKey } from '../api/administration-keys';
import { useOpeningBalances } from '../api/opening-balances-queries';
import { LinkChip } from '../components/LinkChip';
import { ReferencePicker } from '../components/ReferencePicker';
import { expectOwnAnswerFirst, expectWayBack } from '../last-page-fixtures';
import { formatYmd } from '../lib/purchase-request-view';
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
import { STORE, openingRow } from '../stock-fixtures';
import { OpeningBalancesPage } from './OpeningBalancesPage';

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
vi.mock('../api/opening-balances-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof QueriesModule>();
  return {
    ...actual,
    useOpeningBalances: vi.fn((params: Parameters<typeof actual.useOpeningBalances>[0]) => ({
      ...actual.useOpeningBalances(params),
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
const SOURCE = readFileSync(join(HERE, 'OpeningBalancesPage.tsx'), 'utf8');

const VIEW = 'administrationStock.view';
const OPEN = 'administrationStock.openBalance';
const STORES = 'administrationWarehouse.view';
const P = 'administration.openingBalances';
const STOCK = 'administration.stockAdjustments';
const PATH = '/administration/stock/opening-balances';

const FIRST_PAGE = { page: 1, pageSize: 25 };
const POSTED = openingRow();
const DRAFT = openingRow({
  id: 'ob-2',
  number: null,
  status: 'draft',
  lineCount: 0,
  postedAt: null,
  version: 0,
});
const CANCELLED = openingRow({
  id: 'ob-3',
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

type Seed = readonly (readonly [readonly unknown[], unknown])[];
/** The first page of what was asked, holding `rows`. */
const listed = (
  asked: Record<string, unknown>,
  rows: AdministrationOpeningBalanceDto[],
): Seed[number] => [openingBalanceListKey({ ...FIRST_PAGE, ...asked }), pageOf(rows)];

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
    element: <OpeningBalancesPage />,
    route: PATH,
    path,
    keys,
    seed,
    failing,
    failure: new ApiError(ErrorCodes.INTERNAL, 'x', 500),
    me,
  });

/** A reader whose stock key reaches these branches. */
const reaching = (branchIds: string[]): Partial<MeDto> =>
  ({
    permissions: { [VIEW]: 'branch' },
    branchId: branchIds[0],
    branchIds,
  }) as Partial<MeDto>;

const lastAsked = (): unknown => vi.mocked(useOpeningBalances).mock.lastCall?.[0];
const table = (): DataTableProps<AdministrationOpeningBalanceDto> =>
  vi.mocked(DataTable).mock.lastCall?.[0] as DataTableProps<AdministrationOpeningBalanceDto>;
/** The bar's own search: the store's box holds another. */
const searchBox = () =>
  vi
    .mocked(SearchInput)
    .mock.calls.map(([props]) => props)
    .findLast((props) => props.placeholder === ar(`${P}.searchPlaceholder`));
const day = (name: 'from' | 'to') =>
  vi
    .mocked(Input)
    .mock.calls.map(([props]) => props)
    .findLast(
      (props) => props['aria-label'] === ar(`${P}.filters.${name === 'to' ? 'toLabel' : name}`),
    );
const addressAfter = (press: () => void): string => {
  press();
  return decodeURIComponent(String(goTo.mock.lastCall?.[0]));
};

const SIX = [
  `${STOCK}.columns.number`,
  `${STOCK}.columns.status`,
  `${STOCK}.columns.warehouse`,
  `${P}.fields.asOfDate`,
  `${STOCK}.columns.lines`,
  `${STOCK}.fields.postedAt`,
].map((key) => ar(key));

beforeEach(() => {
  list.over = {};
  vi.clearAllMocks();
});

describe('the register of opening balances', () => {
  it('wears the module’s board frame, under the stock it opens from', () => {
    const html = render();
    expect(html).toMatch(new RegExp(`<h1[^>]*>${ar(`${P}.title`)}</h1>`, 'u'));
    expect(html).toContain('href="/administration"');
    expect(html).toContain('href="/administration/stock"');
    expect(SOURCE).toContain('<PageContainer fullHeight>');
    expect(SOURCE).toContain('<div className={BOARD_FRAME}>');
    expect(SOURCE).toContain('<div className={BOARD_TABLE_FILL_LOW}>');
    expect(table().stickyHead).toBe(true);
  });

  it('opens a new one for whoever may write it, and offers it to no one else', () => {
    const inHeader = (...keys: string[]) => {
      vi.mocked(Button).mockClear();
      render(undefined, undefined, [VIEW, ...keys]);
      return vi
        .mocked(Button)
        .mock.calls.map(([props]) => props)
        .filter((props) => props.size === 'sm');
    };
    expect(inHeader()).toEqual([]);
    const [fresh, ...others] = inHeader(OPEN);
    expect(others).toEqual([]);
    expect(fresh?.children).toBe(ar(`${P}.create`));
    // The register's one coloured button is «new», as on the module's others.
    expect(fresh?.variant).toBeUndefined();
    fresh?.onClick?.({} as never);
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/administration/stock/opening-balances/new');
  });

  it('says of one branch’s openings no branch, and names it to whoever reads several', () => {
    const head = (me: Partial<MeDto>): string[] =>
      headings(render(undefined, undefined, undefined, { me }));
    expect(head(reaching(['b-1']))).toEqual(SIX);
    const seven = [...SIX.slice(0, 3), ar(`${STOCK}.columns.branch`), ...SIX.slice(3)];
    expect(head(reaching(['b-1', 'b-2']))).toEqual(seven);
    // Everybody's, for the organization's reader, until one branch is chosen in the top bar.
    expect(headings(render())).toEqual(seven);
    expect(rowOf(render(), 'OB-2026-000001')[3]).toBe('فرع القاهرة');
    expect(withBranchChosen(() => headings(render()))).toEqual(SIX);
  });

  it('shows in each cell what it is, in its own direction', () => {
    const html = render(undefined, undefined, undefined, { me: reaching(['b-1']) });
    const cells = rowOf(html, 'OB-2026-000001');
    expect(cells[0]).toBe(
      '<span class="whitespace-nowrap font-mono text-xs" dir="ltr">OB-2026-000001</span>',
    );
    expect(text(cells[1] ?? '')).toBe(ar('administration.postingStatus.posted'));
    // The store's code stands under its name: two may share one.
    expect(cells[2]).toMatch(
      /^<span class="block">مخزن القاهرة الرئيسي<\/span><span class="block [^"]*"><span dir="ltr" class="whitespace-nowrap font-mono">CAI-01<\/span><\/span>$/u,
    );
    // The day counted is a calendar day; the posting's is a moment, said by its day here.
    expect(text(cells[3] ?? '')).toBe(formatYmd(POSTED.asOfDate, 'ar'));
    expect(cells[4]).toBe(
      `<span class="whitespace-nowrap tabular-nums">${formatNumber(2, 'ar')}</span>`,
    );
    expect(text(cells[5] ?? '')).toBe(formatDate(POSTED.postedAt ?? '', 'ar'));
  });

  it('says one without a number in words, and that a draft was posted on no day', () => {
    const html = render(undefined, undefined, undefined, { me: reaching(['b-1']) });
    const draft = rowOf(html, ar(`${STOCK}.unnumbered`));
    expect(text(draft[0] ?? '')).toBe(ar(`${STOCK}.unnumbered`));
    expect(draft[0]).not.toContain('dir="ltr"');
    expect([4, 5].map((cell) => text(draft[cell] ?? ''))).toEqual([formatNumber(0, 'ar'), '—']);
    const cancelled = rowOf(html, 'مخزن الإسكندرية');
    expect(text(cancelled[0] ?? '')).toBe(ar(`${STOCK}.noNumber`));
    expect(text(cancelled[1] ?? '')).toBe(ar('administration.postingStatus.cancelled'));
  });
});

describe('its filters', () => {
  it('are sent by the server’s own names, a word that is no status left out', () => {
    const id = '6750f1c2a4b5c6d7e8f90a1b';
    const asked = {
      search: 'OB-2026',
      status: 'posted,draft',
      warehouseId: id,
      from: '2026-12-01',
      to: '2026-12-31',
    };
    const html = render(
      `${PATH}?q=OB-2026&status=posted,rejected,draft&warehouse=${id}&from=2026-12-01&to=2026-12-31`,
      [listed(asked, [POSTED])],
    );
    expect(html).toContain('OB-2026-000001');
    expect(lastAsked()).toEqual({ ...FIRST_PAGE, ...asked });
    // Its query is strict: a name it does not know is refused.
    expect(ListAdministrationOpeningBalancesQuerySchema.safeParse(lastAsked()).success).toBe(true);
    // Each control shows what the address holds, so no list is narrowed unsaid.
    const states = vi.mocked(MultiSelect).mock.lastCall?.[0];
    expect(states?.options).toEqual(
      ADMINISTRATION_POSTING_STATUSES.map((status) => ({
        value: status,
        label: ar(`administration.postingStatus.${status}`),
      })),
    );
    expect(states?.value).toEqual(['posted', 'draft']);
    expect(searchBox()?.value).toBe('OB-2026');
    expect([day('from')?.value, day('to')?.value]).toEqual(['2026-12-01', '2026-12-31']);
    // Neither day passes the other.
    expect([day('from')?.max, day('to')?.min]).toEqual(['2026-12-31', '2026-12-01']);
  });

  it('call their days the posting’s, for they leave every draft out', () => {
    const html = render();
    expect(text(html)).toContain(ar(`${P}.filters.from`));
    expect(ar(`${P}.filters.from`)).toContain('الترحيل');
    expect(ar(`${P}.filters.toLabel`)).toContain('الترحيل');
    expect([day('from'), day('to')]).not.toContain(undefined);
  });

  it('are none on a bare visit, and none that the address holds and no calendar has', () => {
    for (const path of [PATH, `${PATH}?from=yesterday&to=2026-02-30`]) {
      render(path);
      expect(lastAsked(), path).toEqual(FIRST_PAGE);
      expect(vi.mocked(FilterBar).mock.lastCall?.[0].hasActiveFilters, path).toBe(false);
      expect([day('from')?.value, day('to')?.value], path).toEqual(['', '']);
    }
  });

  it('are kept across visits by one constant: never the page', () => {
    expect(SOURCE).toContain(
      "const REMEMBERED_FILTERS = ['q', 'status', 'warehouse', 'from', 'to', 'size'] as const;",
    );
    expect(SOURCE).toContain('useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);');
  });

  it('each change the address, from its first page again, and a page or its size alone', () => {
    const at = 'q=OB&status=posted&warehouse=w-1&from=2026-12-01&to=2026-12-31';
    const asked = {
      page: 2,
      pageSize: 50,
      search: 'OB',
      status: 'posted',
      warehouseId: 'w-1',
      from: '2026-12-01',
      to: '2026-12-31',
    };
    render(
      `${PATH}?${at}&page=2&size=50`,
      [[openingBalanceListKey(asked), pageOf([POSTED], 120)]],
      [VIEW, STORES],
    );
    const states = vi.mocked(MultiSelect).mock.lastCall?.[0];
    const picker = vi.mocked(ReferencePicker).mock.lastCall?.[0];
    const pages = vi.mocked(Pagination).mock.lastCall?.[0];
    const without = (key: string): string =>
      at
        .split('&')
        .filter((one) => !one.startsWith(`${key}=`))
        .join('&');
    for (const [press, address] of [
      [() => searchBox()?.onChange('OB-2026'), `${at.replace('q=OB', 'q=OB-2026')}&size=50`],
      [() => searchBox()?.onChange(''), `${without('q')}&size=50`],
      [
        () => states?.onChange(['draft', 'posted']),
        `${at.replace('=posted', '=draft,posted')}&size=50`,
      ],
      [() => states?.onChange([]), `${without('status')}&size=50`],
      [
        () => picker?.onChange('w-9', 'x', warehouse({ id: 'w-9' })),
        `${at.replace('w-1', 'w-9')}&size=50`,
      ],
      [() => picker?.onChange('', ''), `${without('warehouse')}&size=50`],
      [
        () => day('from')?.onChange?.({ target: { value: '2026-11-01' } } as never),
        `${at.replace('2026-12-01', '2026-11-01')}&size=50`,
      ],
      [
        () => day('to')?.onChange?.({ target: { value: '2026-12-30' } } as never),
        `${at.replace('2026-12-31', '2026-12-30')}&size=50`,
      ],
      [() => vi.mocked(FilterBar).mock.lastCall?.[0].onClear?.(), 'size=50'],
      [() => pages?.onPageChange(3), `${at}&page=3&size=50`],
      [() => pages?.onPageSizeChange?.(100), `${at}&size=100`],
    ] as const) {
      expect(addressAfter(press)).toBe(address);
    }
  });

  it('offer no sort: the list answers in one order, the newest first', () => {
    expect(SOURCE).not.toMatch(/sortable|onSortChange|sortBy/u);
  });

  it('name the store by a row, in its box, or on a chip for whoever may not search the warehouses', () => {
    const at = `${PATH}?warehouse=w-1`;
    const seed = [listed({ warehouseId: 'w-1' }, [POSTED])];
    render(at, seed, [VIEW, STORES]);
    expect(vi.mocked(ReferencePicker).mock.lastCall?.[0]).toMatchObject({
      value: 'w-1',
      valueLabel: STORE.name.ar,
      searchLabel: ar(`${STOCK}.columns.warehouse`),
    });
    expect(LinkChip).not.toHaveBeenCalled();
    render(at, seed);
    const chip = vi.mocked(LinkChip).mock.lastCall?.[0];
    expect(chip).toMatchObject({ of: 'warehouse', label: STORE.name.ar });
    expect(addressAfter(() => chip?.onClear())).toBe('');
  });
});

describe('a row, an empty register and a failed read', () => {
  it('opens the opening’s record, and offers no act on the row', () => {
    render();
    table().onRowClick?.(DRAFT);
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/administration/stock/opening-balances/ob-2');
    expect(SOURCE).not.toMatch(/RowActions|Dialog/u);
  });

  it('says there is none yet, and to whoever may write one how, or that nothing matches', () => {
    const said = (keys: string[], query = '', asked = {}): unknown => {
      render(`${PATH}${query}`, [listed(asked, [])], keys);
      return table().empty;
    };
    expect(said([VIEW])).toBe(ar(`${P}.empty.none`));
    expect(said([VIEW, OPEN])).toBe(ar(`${P}.empty.noneCreate`));
    expect(Pagination).not.toHaveBeenCalled();
    for (const [query, asked] of [
      ['q=OB', { search: 'OB' }],
      ['status=draft', { status: 'draft' }],
      ['warehouse=w-1', { warehouseId: 'w-1' }],
      ['from=2026-12-01', { from: '2026-12-01' }],
      ['to=2026-12-31', { to: '2026-12-31' }],
    ] as const) {
      expect(said([VIEW, OPEN], `?${query}`, asked), query).toBe(ar(`${P}.empty.filtered`));
      expect(vi.mocked(FilterBar).mock.lastCall?.[0].hasActiveFilters, query).toBe(true);
    }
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

  it('goes back to the last page there is from one past it, replaced in the address', () => {
    expectWayBack({
      read: vi.mocked(useOpeningBalances),
      draw: (query) => render(`${PATH}${query}`, []),
      kept: 'status=draft',
      goTo,
    });
  });

  it('stays there, and calls the register empty, only once this page’s own answer is in', () => {
    expectOwnAnswerFirst({
      read: vi.mocked(useOpeningBalances),
      draw: (page) => render(`${PATH}?page=${page}`, []),
      row: DRAFT,
    });
  });

  it('says a failed read in the table, with a retry, and never that the register is empty', () => {
    const refetch = vi.fn();
    list.over = { refetch };
    const failed = render(PATH, [], [VIEW], { failing: [openingBalanceListKey(FIRST_PAGE)] });
    expect(failed).toContain(ar('common.retry'));
    table().onRetry?.();
    expect(refetch).toHaveBeenCalledOnce();
    // Nor while the first read is out.
    for (const html of [failed, render(PATH, [])])
      expect(text(html)).not.toContain(ar(`${P}.empty.none`));
  });
});
