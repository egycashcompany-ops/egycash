// The register of the stock adjustments, proven against what it renders (P5 plan §9.4): the module's
// board frame under the sidebar row's title; its six columns in order, and the branch among them for
// whoever reads more than one; an adjustment without a number said in words, and one returned for
// amendment by its number beside its badge; what awaits a decision opened by whoever may decide it, and
// a new one by whoever may write it; each filter sent by the server's names and written into the
// address; the store named by whatever can say it, and a chip where the reader has no box for it; and a
// row, an empty register and a failed read.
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
import type * as AdjustmentsQueriesModule from '../api/stock-adjustments-queries';
import type * as LinkChipModule from '../components/LinkChip';
import type * as ReferencePickerModule from '../components/ReferencePicker';
import type * as WarehousePickerModule from '../components/WarehousePicker';
import {
  ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES,
  ErrorCodes,
  ListAdministrationStockAdjustmentsQuerySchema,
  type AdministrationStockAdjustmentDto,
  type MeDto,
} from '@ecms/contracts';
import { directoryKey } from '../../../platform/directory';
import { ApiError } from '../../../shared/lib/api-client';
import { formatDate } from '../../../shared/lib/format';
import { Button } from '../../../shared/ui/Button';
import { DataTable, type DataTableProps } from '../../../shared/ui/DataTable';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { Pagination } from '../../../shared/ui/Pagination';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { Input } from '../../../shared/ui/form';
import { stockAdjustmentListKey, warehouseKey } from '../api/administration-keys';
import { useStockAdjustments } from '../api/stock-adjustments-queries';
import { useWarehouseFilterSearch } from '../api/warehouses-queries';
import { LinkChip } from '../components/LinkChip';
import { ReferencePicker } from '../components/ReferencePicker';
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
import { STORE, adjustmentRow } from '../stock-fixtures';
import { StockAdjustmentsPage } from './StockAdjustmentsPage';

const goTo = vi.hoisted(() =>
  vi.fn<(sp: URLSearchParams, options?: { replace: boolean }) => void>(),
);
const navigate = vi.hoisted(() => vi.fn<(to: string) => void>());
/** What the list answers in place of what the cache holds: a page kept from before, a retry watched. */
const list = vi.hoisted(() => ({ over: {} as Record<string, unknown> }));
/** The store filter's own word of a pick, which names the box until a row does. */
const picked = vi.hoisted(() => vi.fn());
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
vi.mock('../api/stock-adjustments-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof AdjustmentsQueriesModule>();
  return {
    ...actual,
    useStockAdjustments: vi.fn((params: Parameters<typeof actual.useStockAdjustments>[0]) => ({
      ...actual.useStockAdjustments(params),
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
vi.mock('../components/WarehousePicker', async (importOriginal) => {
  const actual = await importOriginal<typeof WarehousePickerModule>();
  return {
    ...actual,
    useWarehouseFilter: (of: Parameters<typeof actual.useWarehouseFilter>[0]) => ({
      ...actual.useWarehouseFilter(of),
      pick: picked,
    }),
  };
});

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'StockAdjustmentsPage.tsx'), 'utf8');

const VIEW = 'administrationStockAdjustment.view';
const APPROVE = 'administrationStockAdjustment.approve';
const CREATE = 'administrationStockAdjustment.create';
const STORES = 'administrationWarehouse.view';
const P = 'administration.stockAdjustments';
const PATH = '/administration/stock-adjustments';

const FIRST_PAGE = { page: 1, pageSize: 25 };
const POSTED = adjustmentRow();
const DRAFT = adjustmentRow({
  id: 'adj-2',
  number: null,
  status: 'draft',
  lineCount: 0,
  createdByUserId: null,
  version: 0,
});
const CANCELLED = adjustmentRow({
  id: 'adj-3',
  number: null,
  status: 'cancelled',
  warehouse: {
    warehouseId: 'w-2',
    code: 'ALX-01',
    name: { ar: 'مخزن الإسكندرية', en: 'Alexandria store' },
    branchName: { ar: 'فرع الإسكندرية', en: 'Alexandria branch' },
  },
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
/** The first page of what was asked, holding `rows`. */
const listed = (
  asked: Record<string, unknown>,
  rows: AdministrationStockAdjustmentDto[],
): Seed[number] => [stockAdjustmentListKey({ ...FIRST_PAGE, ...asked }), pageOf(rows)];

const render = (
  path = PATH,
  seed: Seed = [listed({}, [POSTED, DRAFT, CANCELLED]), KEEPER],
  keys: string[] = [VIEW],
  {
    failing = [],
    me = {},
  }: { failing?: readonly (readonly unknown[])[]; me?: Partial<MeDto> } = {},
): string =>
  renderScreen({
    element: <StockAdjustmentsPage />,
    route: PATH,
    path,
    keys,
    seed,
    failing,
    failure: new ApiError(ErrorCodes.INTERNAL, 'x', 500),
    me,
  });

/** A reader whose `.view` reaches these branches, and who approves the whole company's. */
const reaching = (branchIds: string[]): Partial<MeDto> =>
  ({
    permissions: { [VIEW]: 'branch', [APPROVE]: 'organization' },
    branchId: branchIds[0],
    branchIds,
  }) as Partial<MeDto>;

const lastAsked = (): unknown => vi.mocked(useStockAdjustments).mock.lastCall?.[0];
const table = (): DataTableProps<AdministrationStockAdjustmentDto> =>
  vi.mocked(DataTable).mock.lastCall?.[0] as DataTableProps<AdministrationStockAdjustmentDto>;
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

const SIX = ['number', 'status', 'warehouse', 'lines', 'writtenBy', 'created'].map((column) =>
  ar(`${P}.columns.${column}`),
);

beforeEach(() => {
  list.over = {};
  vi.clearAllMocks();
});

describe('the register of stock adjustments', () => {
  it('wears the module’s board frame, titled as its sidebar row', () => {
    const html = render();
    expect(html).toMatch(
      new RegExp(`<h1[^>]*>${ar('administration.nav.stockAdjustments')}</h1>`, 'u'),
    );
    expect(html).toContain('href="/administration"');
    expect(SOURCE).toContain('<PageContainer fullHeight>');
    expect(SOURCE).toContain('<div className={BOARD_FRAME}>');
    expect(SOURCE).toContain('<div className={BOARD_TABLE_FILL_LOW}>');
    expect(table().stickyHead).toBe(true);
  });

  it('opens what awaits a decision, for whoever may decide it, and a new one, for whoever may write it', () => {
    const awaiting = ar('administration.purchaseRequests.awaiting.title');
    const fresh = ar(`${P}.create`);
    const inHeader = (...keys: string[]): unknown[] => {
      vi.mocked(Button).mockClear();
      render(undefined, undefined, [VIEW, ...keys]);
      return vi
        .mocked(Button)
        .mock.calls.filter(([props]) => props.size === 'sm')
        .map(([props]) => props.children);
    };
    expect(inHeader()).toEqual([]);
    expect(inHeader(CREATE)).toEqual([fresh]);
    expect(inHeader(APPROVE)).toEqual([awaiting]);
    expect(inHeader(CREATE, APPROVE)).toEqual([awaiting, fresh]);
    const drawn = (words: string) =>
      vi.mocked(Button).mock.calls.find(([props]) => props.children === words)?.[0];
    // The register's one coloured button is «new», as on the module's others.
    expect([drawn(awaiting)?.variant, drawn(fresh)?.variant]).toEqual(['secondary', undefined]);
    drawn(awaiting)?.onClick?.({} as never);
    expect(navigate).toHaveBeenLastCalledWith(
      '/administration/stock-adjustments/awaiting-decision',
    );
    drawn(fresh)?.onClick?.({} as never);
    expect(navigate).toHaveBeenLastCalledWith('/administration/stock-adjustments/new');
  });

  it('says of one branch’s adjustments no branch, and names it to whoever reads several', () => {
    const head = (me: Partial<MeDto>): string[] =>
      headings(render(undefined, undefined, undefined, { me }));
    // By the register's own key: what they may approve further says nothing of this list.
    expect(head(reaching(['b-1']))).toEqual(SIX);
    const seven = [...SIX.slice(0, 3), ar(`${P}.columns.branch`), ...SIX.slice(3)];
    expect(head(reaching(['b-1', 'b-2']))).toEqual(seven);
    // Everybody's, for the organization's reader, until one branch is chosen in the top bar.
    expect(headings(render())).toEqual(seven);
    expect(rowOf(render(), 'ADJ-2026-000001')[3]).toBe('فرع القاهرة');
    expect(withBranchChosen(() => headings(render()))).toEqual(SIX);
  });

  it('shows in each cell what it is, in its own direction', () => {
    const html = render(undefined, undefined, undefined, { me: reaching(['b-1']) });
    const cells = rowOf(html, 'ADJ-2026-000001');
    expect(cells[0]).toBe(
      '<span class="whitespace-nowrap font-mono text-xs" dir="ltr">ADJ-2026-000001</span>',
    );
    expect(text(cells[1] ?? '')).toBe(ar(`${P}.status.posted`));
    // The store's code stands under its name: two may share one.
    expect(cells[2]).toMatch(
      /^<span class="block">مخزن القاهرة الرئيسي<\/span><span class="block [^"]*"><span dir="ltr" class="whitespace-nowrap font-mono">CAI-01<\/span><\/span>$/u,
    );
    expect(cells[3]).toBe('<span class="whitespace-nowrap tabular-nums">3</span>');
    expect(cells[4]).toBe('<span dir="auto">سامح منير</span>');
    expect(text(cells[5] ?? '')).toBe(formatDate('2026-12-17T08:00:00.000Z', 'ar'));
    expect(cells[5]).toContain('whitespace-nowrap');
  });

  it('says one without a number in words, and one returned for amendment by its number', () => {
    const returned = adjustmentRow({ id: 'adj-4', number: 'ADJ-2026-000004', status: 'draft' });
    const html = render(PATH, [listed({}, [DRAFT, CANCELLED, returned]), KEEPER], [VIEW], {
      me: reaching(['b-1']),
    });
    const draft = rowOf(html, ar(`${P}.unnumbered`));
    expect(text(draft[0] ?? '')).toBe(ar(`${P}.unnumbered`));
    expect(draft[0]).not.toContain('dir="ltr"');
    expect([3, 4].map((cell) => text(draft[cell] ?? ''))).toEqual(['0', '—']);
    const cancelled = rowOf(html, 'مخزن الإسكندرية');
    expect(text(cancelled[0] ?? '')).toBe(ar(`${P}.noNumber`));
    expect(text(cancelled[1] ?? '')).toBe(ar(`${P}.status.cancelled`));
    expect(rowOf(html, 'ADJ-2026-000004').slice(0, 2).map(text)).toEqual([
      'ADJ-2026-000004',
      ar(`${P}.status.draft`),
    ]);
  });
});

describe('its filters', () => {
  it('are sent by the server’s own names, a word that is no status left out', () => {
    const id = '6750f1c2a4b5c6d7e8f90a1b';
    const asked = {
      search: 'ADJ-2026',
      status: 'posted,draft',
      warehouseId: id,
      from: '2026-12-01',
      to: '2026-12-31',
    };
    const html = render(
      `${PATH}?q=ADJ-2026&status=posted,nonsense,draft&warehouse=${id}&from=2026-12-01&to=2026-12-31`,
      [listed(asked, [POSTED])],
    );
    expect(html).toContain('ADJ-2026-000001');
    expect(lastAsked()).toEqual({ ...FIRST_PAGE, ...asked });
    // Its query is strict: a name it does not know is refused.
    expect(ListAdministrationStockAdjustmentsQuerySchema.safeParse(lastAsked()).success).toBe(true);
    // Each control shows what the address holds, so no list is narrowed unsaid.
    const states = vi.mocked(MultiSelect).mock.lastCall?.[0];
    expect(states?.options).toEqual(
      ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES.map((status) => ({
        value: status,
        label: ar(`${P}.status.${status}`),
      })),
    );
    expect(states?.value).toEqual(['posted', 'draft']);
    expect(searchBox()?.value).toBe('ADJ-2026');
    expect([day('from')?.value, day('to')?.value]).toEqual(['2026-12-01', '2026-12-31']);
    // Neither day passes the other.
    expect([day('from')?.max, day('to')?.min]).toEqual(['2026-12-31', '2026-12-01']);
  });

  it('are none on a bare visit: every adjustment, of any day', () => {
    render();
    expect(lastAsked()).toEqual(FIRST_PAGE);
    expect(vi.mocked(FilterBar).mock.lastCall?.[0].hasActiveFilters).toBe(false);
    expect([day('from')?.value, day('from')?.max, day('to')?.min]).toEqual([
      '',
      undefined,
      undefined,
    ]);
  });

  it('are kept across visits by one constant: never the page', () => {
    expect(SOURCE).toContain(
      "const REMEMBERED_FILTERS = ['q', 'status', 'warehouse', 'from', 'to', 'size'] as const;",
    );
    expect(SOURCE).toContain('useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);');
  });

  it('each change the address, from its first page again, and a page or its size alone', () => {
    const at = 'q=ADJ&status=posted&warehouse=w-1&from=2026-12-01&to=2026-12-31';
    const asked = {
      page: 2,
      pageSize: 50,
      search: 'ADJ',
      status: 'posted',
      warehouseId: 'w-1',
      from: '2026-12-01',
      to: '2026-12-31',
    };
    render(
      `${PATH}?${at}&page=2&size=50`,
      [[stockAdjustmentListKey(asked), pageOf([POSTED], 120)]],
      [VIEW, STORES],
    );
    const states = vi.mocked(MultiSelect).mock.lastCall?.[0];
    const picker = vi.mocked(ReferencePicker).mock.lastCall?.[0];
    const pages = vi.mocked(Pagination).mock.lastCall?.[0];
    const type = (name: 'from' | 'to', value: string): void =>
      day(name)?.onChange?.({ target: { value } } as never);
    const leave = (name: 'from' | 'to', value: string): void =>
      day(name)?.onBlur?.({ target: { value, validity: { badInput: false } } } as never);
    const without = (key: string): string =>
      at
        .split('&')
        .filter((one) => !one.startsWith(`${key}=`))
        .join('&');
    for (const [press, address] of [
      [() => searchBox()?.onChange('ADJ-2026'), `${at.replace('q=ADJ', 'q=ADJ-2026')}&size=50`],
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
      [() => type('from', '2026-11-01'), `${at.replace('2026-12-01', '2026-11-01')}&size=50`],
      [() => leave('to', ''), `${without('to')}&size=50`],
      [() => vi.mocked(FilterBar).mock.lastCall?.[0].onClear?.(), 'size=50'],
      [() => pages?.onPageChange(3), `${at}&page=3&size=50`],
      [() => pages?.onPageSizeChange?.(100), `${at}&size=100`],
    ] as const) {
      expect(addressAfter(press)).toBe(address);
    }
  });

  it('take a day once its year is whole, and no day that the address holds and no calendar has', () => {
    render();
    // What a browser gives of 1 December 2025, key by key: nothing, then the years 2, 20 and 202.
    for (const value of ['', '0002-12-01', '0020-12-01', '0202-12-01'])
      day('from')?.onChange?.({ target: { value } } as never);
    expect(goTo).not.toHaveBeenCalled();
    render(`${PATH}?from=yesterday&to=2026-02-30`);
    expect(lastAsked()).toEqual(FIRST_PAGE);
    expect(vi.mocked(FilterBar).mock.lastCall?.[0].hasActiveFilters).toBe(false);
    expect([day('from')?.value, day('to')?.value]).toEqual(['', '']);
  });

  it('are left as they were by a day box passed through empty, or left half typed', () => {
    const left = (name: 'from' | 'to', badInput: boolean): { value: string } => {
      const target = { value: '', validity: { badInput } };
      day(name)?.onBlur?.({ target } as never);
      return target;
    };
    // The page and the way back are the reader's: nothing was changed.
    render(`${PATH}?page=3`);
    left('from', false);
    left('to', false);
    left('to', true);
    // Half of it erased to be typed again: the day in force stands.
    render(`${PATH}?from=2026-12-01`);
    left('from', true);
    expect(goTo).not.toHaveBeenCalled();
    // What a browser draws of a half-typed date goes only when the box is emptied outright.
    const box = { value: '12', validity: { badInput: true } };
    day('from')?.onBlur?.({ target: box } as never);
    expect(box.value).toBe('');
  });

  it('offer no sort: the list answers in one order, the newest first', () => {
    expect(SOURCE).not.toMatch(/sortable|onSortChange|sortBy/u);
  });
});

describe('the store’s filter', () => {
  const at = `${PATH}?warehouse=w-1`;
  const picker = () => vi.mocked(ReferencePicker).mock.lastCall?.[0];

  it('searches every warehouse, a retired one too, on the bar’s one line', () => {
    render(at, [listed({ warehouseId: 'w-1' }, [POSTED])], [VIEW, STORES]);
    expect(picker()).toMatchObject({
      value: 'w-1',
      valueLabel: STORE.name.ar,
      allowed: true,
      inBar: true,
      searchLabel: ar(`${P}.columns.warehouse`),
    });
    expect(picker()?.useSearch).toBe(useWarehouseFilterSearch);
    expect(LinkChip).not.toHaveBeenCalled();
    // Named by the pick from the first moment: the page before stays while its own loads.
    const store = warehouse({ id: 'w-2' });
    picker()?.onChange('w-2', store.name.ar, store as never);
    expect(picked).toHaveBeenCalledExactlyOnceWith('w-2', store);
  });

  it('is named by a row, else by its own record, asked for only without a row', () => {
    const record = [
      warehouseKey('w-1'),
      warehouse({ name: { ar: 'مخزن بلا تسويات', en: 'X' } }),
    ] as const;
    const named = (rows: AdministrationStockAdjustmentDto[]): string | undefined => {
      render(at, [listed({ warehouseId: 'w-1' }, rows), record], [VIEW, STORES]);
      return picker()?.valueLabel;
    };
    // Another store's row is not this one's name.
    expect(named([CANCELLED, POSTED])).toBe('مخزن القاهرة الرئيسي');
    expect(named([])).toBe('مخزن بلا تسويات');
    // So it is over an empty page kept from before; the rows of one name another store.
    list.over = { data: pageOf([]), isPlaceholderData: true };
    expect(named([])).toBe('مخزن بلا تسويات');
    list.over = { data: pageOf([CANCELLED]), isPlaceholderData: true };
    expect(named([])).toBe(ar('administration.stock.filters.warehouse'));
  });

  it('is a chip for whoever may not search the warehouses, taken off by its own button', () => {
    const noAccess = ar('administration.warehouses.picker.noAccess');
    expect(render()).toContain(noAccess);
    expect(LinkChip).not.toHaveBeenCalled();
    const html = render(at, [listed({ warehouseId: 'w-1' }, [POSTED])]);
    expect(html).not.toContain(noAccess);
    const chip = vi.mocked(LinkChip).mock.lastCall?.[0];
    expect(chip).toMatchObject({ of: 'warehouse', label: STORE.name.ar });
    expect(addressAfter(() => chip?.onClear())).toBe('');
    // No row to name it: narrowed all the same, and it says so.
    render(at, [listed({ warehouseId: 'w-1' }, [])]);
    expect(vi.mocked(LinkChip).mock.lastCall?.[0].label).toBe(
      ar('administration.stock.filters.warehouse'),
    );
  });
});

describe('a row, an empty register and a failed read', () => {
  it('opens the adjustment’s record, and offers no act on the row', () => {
    render();
    table().onRowClick?.(DRAFT);
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/administration/stock-adjustments/adj-2');
    expect(SOURCE).not.toMatch(/RowActions|Dialog/u);
  });

  it('says there is none yet, and to whoever may write one how, or that nothing matches', () => {
    const said = (keys: string[], query = '', asked = {}): unknown => {
      render(`${PATH}${query}`, [listed(asked, [])], keys);
      return table().empty;
    };
    expect(said([VIEW])).toBe(ar(`${P}.empty.none`));
    expect(said([VIEW, CREATE])).toBe(ar(`${P}.empty.noneCreate`));
    expect(said([VIEW, CREATE], '?status=draft', { status: 'draft' })).toBe(
      ar(`${P}.empty.filtered`),
    );
    expect(Pagination).not.toHaveBeenCalled();
    for (const [query, asked] of [
      ['q=ADJ', { search: 'ADJ' }],
      ['status=draft', { status: 'draft' }],
      ['warehouse=w-1', { warehouseId: 'w-1' }],
      ['from=2026-12-01', { from: '2026-12-01' }],
      ['to=2026-12-31', { to: '2026-12-31' }],
    ] as const) {
      const html = render(`${PATH}?${query}`, [listed(asked, [])]);
      expect(text(html), query).toContain(ar(`${P}.empty.filtered`));
      expect(vi.mocked(FilterBar).mock.lastCall?.[0].hasActiveFilters, query).toBe(true);
    }
  });

  it('says neither over an empty page kept from before, while the next is read', () => {
    list.over = { data: pageOf([]), isLoading: false, isPlaceholderData: true };
    const html = text(render(`${PATH}?status=draft`, []));
    expect(table().loading).toBe(true);
    for (const one of ['none', 'noneCreate', 'filtered'])
      expect(html, one).not.toContain(ar(`${P}.empty.${one}`));
    // A page with rows stays on the screen.
    list.over = { data: pageOf([DRAFT]), isLoading: false, isPlaceholderData: true };
    render(`${PATH}?status=draft`, []);
    expect(table().loading).toBe(false);
  });

  it('goes back to the last page there is from one past it, replaced in the address', () => {
    expectWayBack({
      read: vi.mocked(useStockAdjustments),
      draw: (query) => render(`${PATH}${query}`, []),
      kept: 'status=draft',
      goTo,
    });
  });

  it('stays there, and calls the register empty, only once this page’s own answer is in', () => {
    expectOwnAnswerFirst({
      read: vi.mocked(useStockAdjustments),
      draw: (page) => render(`${PATH}?page=${page}`, []),
      row: DRAFT,
    });
  });

  it('says a failed read in the table, with a retry, and never that the register is empty', () => {
    const refetch = vi.fn();
    list.over = { refetch };
    const failed = render(PATH, [], [VIEW], { failing: [stockAdjustmentListKey(FIRST_PAGE)] });
    expect(failed).toContain(ar('common.retry'));
    table().onRetry?.();
    expect(refetch).toHaveBeenCalledOnce();
    // Nor while the first read is out.
    for (const html of [failed, render(PATH, [])])
      expect(text(html)).not.toContain(ar(`${P}.empty.none`));
  });
});
