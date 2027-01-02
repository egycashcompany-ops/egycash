// The register of the material requests, proven against what it renders (P6 plan §9.4; P6.W1a): the module's
// board frame under the sidebar row's title; its columns in order, and the branch among them for whoever
// reads more than one; how much of a request its store gave, said once it is approved and never before; a
// request without a number said in words; what awaits a decision opened by whoever may decide it; each
// filter sent by the server's names and written into the address, a department by every branch copy of it;
// the store named by whatever can say it, and a chip where the reader has no box for it; and a row, an
// empty register and a failed read, of the list or of the departments' names.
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
import type * as RequestsQueriesModule from '../api/material-requests-queries';
import type * as WarehousesQueriesModule from '../api/warehouses-queries';
import type * as LinkChipModule from '../components/LinkChip';
import type * as ReferencePickerModule from '../components/ReferencePicker';
import type * as WarehousePickerModule from '../components/WarehousePicker';
import {
  ADMINISTRATION_MATERIAL_REQUEST_ISSUE_STATUSES,
  ADMINISTRATION_MATERIAL_REQUEST_STATUSES,
  ErrorCodes,
  ListAdministrationMaterialRequestsQuerySchema,
  type AdministrationMaterialRequestDto,
  type MeDto,
  type OrgUnitOptionDto,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { formatDate } from '../../../shared/lib/format';
import { Button } from '../../../shared/ui/Button';
import { DataTable, type DataTableProps } from '../../../shared/ui/DataTable';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { Pagination } from '../../../shared/ui/Pagination';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { Input, Select } from '../../../shared/ui/form';
import {
  departmentNamesKey,
  materialRequestListKey,
  warehouseKey,
} from '../api/administration-keys';
import { useMaterialRequests } from '../api/material-requests-queries';
import { useWarehouseFilterSearch } from '../api/warehouses-queries';
import { LinkChip } from '../components/LinkChip';
import { ReferencePicker } from '../components/ReferencePicker';
import { answerOnce, expectOwnAnswerFirst, expectWayBack, pageTold } from '../last-page-fixtures';
import { materialRow } from '../material-request-fixtures';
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
import { MaterialRequestsPage } from './MaterialRequestsPage';

const goTo = vi.hoisted(() =>
  vi.fn<(sp: URLSearchParams, options?: { replace: boolean }) => void>(),
);
const navigate = vi.hoisted(() => vi.fn<(to: string) => void>());
/** What the list answers in place of what the cache holds: a page kept from before, a retry watched. */
const list = vi.hoisted(() => ({ over: {} as Record<string, unknown> }));
/** The store filter's own word of a pick, which names the box until a row does. */
const picked = vi.hoisted(() => vi.fn());
/** The reading of the departments' names again. */
const namesAgain = vi.hoisted(() => vi.fn());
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
vi.mock('../api/material-requests-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof RequestsQueriesModule>();
  return {
    ...actual,
    useMaterialRequests: vi.fn((...asked: Parameters<typeof actual.useMaterialRequests>) => ({
      ...actual.useMaterialRequests(...asked),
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
const SOURCE = readFileSync(join(HERE, 'MaterialRequestsPage.tsx'), 'utf8');

const VIEW = 'administrationMaterialRequest.view';
const APPROVE = 'administrationMaterialRequest.approve';
const CREATE = 'administrationMaterialRequest.create';
const ISSUE = 'administrationStockIssue.create';
const STORES = 'administrationWarehouse.view';
const P = 'administration.materialRequests';
/** What any request is called by. */
const ANY = 'administration.purchaseRequests';
const STOCK = 'administration.stockAdjustments';
const PATH = '/administration/material-requests';

const FIRST_PAGE = { page: 1, pageSize: 25 };
const APPROVED = materialRow();
const DRAFT = materialRow({
  id: 'mr-2',
  number: null,
  status: 'draft',
  issueStatus: 'notIssued',
  departmentName: null,
  lineCount: 0,
  submittedAt: null,
  version: 0,
});
const CANCELLED = materialRow({
  id: 'mr-3',
  number: null,
  status: 'cancelled',
  issueStatus: 'notIssued',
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
  rows: AdministrationMaterialRequestDto[],
): Seed[number] => [materialRequestListKey({ ...FIRST_PAGE, ...asked }), pageOf(rows)];

const render = (
  path = PATH,
  seed: Seed = [listed({}, [APPROVED, DRAFT, CANCELLED])],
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
    element: <MaterialRequestsPage />,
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

/** A reader whose `.view` reaches these branches, and who approves the whole company's. */
const reaching = (branchIds: string[]): Partial<MeDto> =>
  ({
    permissions: { [VIEW]: 'branch', [APPROVE]: 'organization' },
    branchId: branchIds[0],
    branchIds,
  }) as Partial<MeDto>;

const lastAsked = (): unknown => vi.mocked(useMaterialRequests).mock.lastCall?.[0];
/** Whether the list was asked at all on the last drawing. */
const wasAsked = (): unknown => vi.mocked(useMaterialRequests).mock.lastCall?.[1];
const table = (): DataTableProps<AdministrationMaterialRequestDto> =>
  vi.mocked(DataTable).mock.lastCall?.[0] as DataTableProps<AdministrationMaterialRequestDto>;
/** The bar's own search: the store's box holds another. */
const searchBox = () =>
  vi
    .mocked(SearchInput)
    .mock.calls.map(([props]) => props)
    .findLast((props) => props.placeholder === ar(`${ANY}.searchPlaceholder`));
const many = (label: string) =>
  vi
    .mocked(MultiSelect)
    .mock.calls.map(([props]) => props)
    .findLast((props) => props.label === label);
const states = () => many(ar('administration.status.filterAll'));
const issued = () => many(ar(`${P}.filters.issueStatus`));
/** A box of one choice, by the column it narrows. */
const choice = (column: 'department' | 'requester') =>
  vi
    .mocked(Select)
    .mock.calls.map(([props]) => props)
    .findLast((props) => props['aria-label'] === ar(`${ANY}.columns.${column}`));
const choose = (column: 'department' | 'requester', value: string): void =>
  choice(column)?.onChange?.({ target: { value } } as never);
const day = (name: 'from' | 'to') =>
  vi
    .mocked(Input)
    .mock.calls.map(([props]) => props)
    .findLast(
      (props) => props['aria-label'] === ar(`${ANY}.filters.${name === 'to' ? 'toLabel' : name}`),
    );
const addressAfter = (press: () => void): string => {
  press();
  return decodeURIComponent(String(goTo.mock.lastCall?.[0]));
};

const EIGHT = [
  ar(`${ANY}.columns.number`),
  ar(`${ANY}.columns.status`),
  ar(`${P}.fields.issueStatus`),
  ar(`${ANY}.columns.requester`),
  ar(`${ANY}.columns.department`),
  ar(`${STOCK}.columns.warehouse`),
  ar(`${ANY}.columns.lines`),
  ar(`${ANY}.columns.created`),
];

beforeEach(() => {
  list.over = {};
  vi.clearAllMocks();
});

describe('the register of material requests', () => {
  it('wears the module’s board frame, titled as its sidebar row', () => {
    const html = render();
    expect(html).toMatch(
      new RegExp(`<h1[^>]*>${ar('administration.nav.materialRequests')}</h1>`, 'u'),
    );
    expect(html).toContain('href="/administration"');
    expect(SOURCE).toContain('<PageContainer fullHeight>');
    expect(SOURCE).toContain('<div className={BOARD_FRAME}>');
    expect(SOURCE).toContain('<div className={BOARD_TABLE_FILL_LOW}>');
    expect(table().stickyHead).toBe(true);
  });

  it('opens a new request for whoever may begin one, and what awaits a decision for whoever may decide it', () => {
    const inHeader = (...keys: string[]): unknown[] => {
      vi.mocked(Button).mockClear();
      render(undefined, undefined, [VIEW, ...keys]);
      return vi
        .mocked(Button)
        .mock.calls.filter(([props]) => props.size === 'sm')
        .map(([props]) => props.children);
    };
    /** Each of the header's buttons, as last drawn. */
    const drawn = (): Parameters<typeof Button>[0][] =>
      vi
        .mocked(Button)
        .mock.calls.map(([props]) => props)
        .filter(({ size }) => size === 'sm');
    expect(inHeader()).toEqual([]);
    expect(inHeader(CREATE)).toEqual([ar(`${P}.create`)]);
    expect(inHeader(APPROVE)).toEqual([ar(`${ANY}.awaiting.title`)]);
    // The act the page is for stands last, the one primary button of the header.
    expect(inHeader(CREATE, APPROVE)).toEqual([ar(`${ANY}.awaiting.title`), ar(`${P}.create`)]);
    const [awaiting, begin] = drawn();
    expect([awaiting?.variant, begin?.variant ?? 'primary']).toEqual(['secondary', 'primary']);
    awaiting?.onClick?.({} as never);
    expect(navigate).toHaveBeenLastCalledWith(
      '/administration/material-requests/awaiting-decision',
    );
    begin?.onClick?.({} as never);
    expect(navigate).toHaveBeenLastCalledWith('/administration/material-requests/new');
    // Whoever issues goods opens those a store has something to give of, between the two (P6.W3a).
    expect(inHeader(ISSUE)).toEqual([ar(`${P}.awaitingIssue`)]);
    expect(inHeader(CREATE, APPROVE, ISSUE)).toEqual([
      ar(`${ANY}.awaiting.title`),
      ar(`${P}.awaitingIssue`),
      ar(`${P}.create`),
    ]);
    expect(drawn()[1]?.variant).toBe('secondary');
  });

  it('opens those awaiting issue on this register: the chosen store’s alone, and nothing else of the address (P6.W3a)', () => {
    /** The address it opens from the one given, and what that page then asks. */
    const opened = (from: string): { path: string; asks: unknown } => {
      vi.mocked(Button).mockClear();
      render(from, [], [VIEW, ISSUE]);
      const button = vi
        .mocked(Button)
        .mock.calls.map(([props]) => props)
        .find((props) => 'data-awaiting-issue' in props);
      button?.onClick?.({} as never);
      const path = String(navigate.mock.lastCall?.[0]);
      render(path, [], [VIEW, ISSUE]);
      return { path, asks: lastAsked() };
    };
    const BOTH_STATES = { status: 'approved', issueStatus: 'notIssued,partiallyIssued' };
    expect(opened(`${PATH}?status=draft&q=x&page=4`)).toEqual({
      path: `${PATH}?status=approved&issue=notIssued%2CpartiallyIssued`,
      asks: { ...FIRST_PAGE, ...BOTH_STATES },
    });
    expect(opened(`${PATH}?warehouse=w-1`).asks).toEqual({
      ...FIRST_PAGE,
      ...BOTH_STATES,
      warehouseId: 'w-1',
    });
  });

  it('says of one branch’s requests no branch, and names it to whoever reads several', () => {
    const head = (me: Partial<MeDto>): string[] =>
      headings(render(undefined, undefined, undefined, { me }));
    // By the register's own key: what they may approve further says nothing of this list.
    expect(head(reaching(['b-1']))).toEqual(EIGHT);
    const nine = [...EIGHT.slice(0, 6), ar(`${ANY}.columns.branch`), ...EIGHT.slice(6)];
    expect(head(reaching(['b-1', 'b-2']))).toEqual(nine);
    // Everybody's, for the organization's reader, until one branch is chosen in the top bar.
    expect(headings(render())).toEqual(nine);
    expect(rowOf(render(), 'MR-2027-000001')[6]).toBe('فرع القاهرة');
    expect(withBranchChosen(() => headings(render()))).toEqual(EIGHT);
  });

  it('shows in each cell what it is, in its own direction', () => {
    const html = render(undefined, undefined, undefined, { me: reaching(['b-1']) });
    const cells = rowOf(html, 'MR-2027-000001');
    expect(cells[0]).toBe(
      '<span class="whitespace-nowrap font-mono text-xs" dir="ltr">MR-2027-000001</span>',
    );
    expect(text(cells[1] ?? '')).toBe(ar(`${ANY}.status.approved`));
    expect(cells[2]).toBe(
      `<span class="whitespace-nowrap">${ar(`${P}.issueStatus.partiallyIssued`)}</span>`,
    );
    // A name stored in Arabic is isolated inside its cell, never turned on the cell itself.
    expect(cells[3]).toBe('<span dir="auto">سمير عادل</span>');
    expect(cells[4]).toBe('خدمة العملاء');
    // The store's code stands under its name: two may share one.
    expect(cells[5]).toMatch(
      /^<span class="block">مخزن القاهرة الرئيسي<\/span><span class="block [^"]*"><span dir="ltr" class="whitespace-nowrap font-mono">CAI-01<\/span><\/span>$/u,
    );
    expect(cells[6]).toBe('<span class="whitespace-nowrap tabular-nums">2</span>');
    expect(text(cells[7] ?? '')).toBe(formatDate('2027-01-02T08:00:00.000Z', 'ar'));
    expect(cells[7]).toContain('whitespace-nowrap');
  });

  it('says how much its store gave once it is approved or closed, and a dash of any other', () => {
    const said = ADMINISTRATION_MATERIAL_REQUEST_STATUSES.map((status) => {
      const row = materialRow({ status, issueStatus: 'fullyIssued' });
      const html = render(PATH, [listed({}, [row])]);
      return [status, text(rowOf(html, 'MR-2027-000001')[2] ?? '')];
    });
    const full = ar(`${P}.issueStatus.fullyIssued`);
    expect(said).toEqual([
      ['draft', '—'],
      ['pendingApproval', '—'],
      ['approved', full],
      ['rejected', '—'],
      ['cancelled', '—'],
      ['closed', full],
    ]);
  });

  it('says one without a number in words, and one returned for amendment by its number', () => {
    const returned = materialRow({ id: 'mr-4', number: 'MR-2027-000004', status: 'draft' });
    const html = render(PATH, [listed({}, [DRAFT, CANCELLED, returned])], [VIEW], {
      me: reaching(['b-1']),
    });
    const draft = rowOf(html, ar(`${ANY}.unnumbered`));
    expect(text(draft[0] ?? '')).toBe(ar(`${ANY}.unnumbered`));
    expect(draft[0]).not.toContain('dir="ltr"');
    // Its department left its branch since, or never had a name.
    expect([4, 6].map((cell) => text(draft[cell] ?? ''))).toEqual(['—', '0']);
    const cancelled = rowOf(html, 'مخزن الإسكندرية');
    expect(text(cancelled[0] ?? '')).toBe(ar(`${ANY}.noNumber`));
    expect(text(cancelled[1] ?? '')).toBe(ar(`${ANY}.status.cancelled`));
    expect(rowOf(html, 'MR-2027-000004').slice(0, 2).map(text)).toEqual([
      'MR-2027-000004',
      ar(`${ANY}.status.draft`),
    ]);
  });
});

describe('its filters', () => {
  it('are sent by the server’s own names, a word that is no state left out', () => {
    const id = '6750f1c2a4b5c6d7e8f90a1b';
    const asked = {
      search: 'MR-2027',
      status: 'approved,draft',
      issueStatus: 'notIssued,partiallyIssued',
      departmentIds: BOTH,
      warehouseId: id,
      mine: true,
      from: '2027-01-01',
      to: '2027-01-31',
    };
    const html = render(
      `${PATH}?q=MR-2027&status=approved,nonsense,draft&issue=notIssued,partiallyIssued,nonsense&dept=catalog%3Acat-cs&warehouse=${id}&mine=1&from=2027-01-01&to=2027-01-31`,
      [listed(asked, [APPROVED])],
    );
    expect(html).toContain('MR-2027-000001');
    expect(lastAsked()).toEqual({ ...FIRST_PAGE, ...asked });
    // Its query is strict: a name it does not know is refused. The list travels joined by commas.
    expect(
      ListAdministrationMaterialRequestsQuerySchema.safeParse({
        ...(lastAsked() as object),
        departmentIds: BOTH.join(','),
        mine: 'true',
      }).error,
    ).toBeUndefined();
    // Each control shows what the address holds, so no list is narrowed unsaid.
    expect(states()?.options).toEqual(
      ADMINISTRATION_MATERIAL_REQUEST_STATUSES.map((status) => ({
        value: status,
        label: ar(`${ANY}.status.${status}`),
      })),
    );
    expect(issued()?.options).toEqual(
      ADMINISTRATION_MATERIAL_REQUEST_ISSUE_STATUSES.map((status) => ({
        value: status,
        label: ar(`${P}.issueStatus.${status}`),
      })),
    );
    expect([states()?.value, issued()?.value]).toEqual([
      ['approved', 'draft'],
      ['notIssued', 'partiallyIssued'],
    ]);
    expect(searchBox()?.value).toBe('MR-2027');
    expect([choice('department')?.value, choice('requester')?.value]).toEqual([
      'catalog:cat-cs',
      '1',
    ]);
    expect([day('from')?.value, day('to')?.value]).toEqual(['2027-01-01', '2027-01-31']);
    // Neither day passes the other.
    expect([day('from')?.max, day('to')?.min]).toEqual(['2027-01-31', '2027-01-01']);
  });

  it('are none on a bare visit: every request, of anybody and any day', () => {
    const html = render();
    expect(lastAsked()).toEqual(FIRST_PAGE);
    expect(wasAsked()).toBe(true);
    expect(vi.mocked(FilterBar).mock.lastCall?.[0].hasActiveFilters).toBe(false);
    expect([day('from')?.value, day('from')?.max, day('to')?.min]).toEqual([
      '',
      undefined,
      undefined,
    ]);
    // «Mine» is a word of this page's alone: another is no filter.
    for (const word of ['yes', '0', 'true']) {
      render(`${PATH}?mine=${word}`);
      expect(lastAsked(), word).toEqual(FIRST_PAGE);
    }
    expect(html).toContain(`<option value="1">${ar(`${ANY}.filters.mine`)}</option>`);
    expect(html).toContain(
      `<option value="" selected="">${ar(`${ANY}.filters.everyone`)}</option>`,
    );
  });

  it('are kept across visits by one constant: never the page', () => {
    const kept = /const REMEMBERED_FILTERS = \[([^\]]*)\] as const;/u.exec(SOURCE)?.[1] ?? '';
    expect(kept.match(/\w+/gu)).toEqual([
      'q',
      'status',
      'issue',
      'dept',
      'warehouse',
      'mine',
      'from',
      'to',
      'size',
    ]);
    expect(SOURCE).toContain('useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);');
  });

  it('each change the address, from its first page again, and a page or its size alone', () => {
    const at =
      'q=MR&status=approved&issue=notIssued&dept=catalog:cat-cs&warehouse=w-1&mine=1&from=2027-01-01&to=2027-01-31';
    const asked = {
      page: 2,
      pageSize: 50,
      search: 'MR',
      status: 'approved',
      issueStatus: 'notIssued',
      departmentIds: BOTH,
      warehouseId: 'w-1',
      mine: true,
      from: '2027-01-01',
      to: '2027-01-31',
    };
    render(
      `${PATH}?${at}&page=2&size=50`,
      [[materialRequestListKey(asked), pageOf([APPROVED], 120)]],
      [VIEW, STORES],
    );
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
      [() => searchBox()?.onChange('MR-2027'), `${at.replace('q=MR', 'q=MR-2027')}&size=50`],
      [() => searchBox()?.onChange(''), `${without('q')}&size=50`],
      [
        () => states()?.onChange(['draft', 'approved']),
        `${at.replace('=approved', '=draft,approved')}&size=50`,
      ],
      [() => states()?.onChange([]), `${without('status')}&size=50`],
      [
        () => issued()?.onChange(['notIssued', 'fullyIssued']),
        `${at.replace('=notIssued', '=notIssued,fullyIssued')}&size=50`,
      ],
      [() => issued()?.onChange([]), `${without('issue')}&size=50`],
      [
        () => choose('department', 'unit:6500000000000000000000d3'),
        `${at.replace('catalog:cat-cs', 'unit:6500000000000000000000d3')}&size=50`,
      ],
      [() => choose('department', ''), `${without('dept')}&size=50`],
      [() => choose('requester', ''), `${without('mine')}&size=50`],
      [
        () => picker?.onChange('w-9', 'x', warehouse({ id: 'w-9' })),
        `${at.replace('w-1', 'w-9')}&size=50`,
      ],
      [() => picker?.onChange('', ''), `${without('warehouse')}&size=50`],
      [() => type('from', '2026-12-01'), `${at.replace('2027-01-01', '2026-12-01')}&size=50`],
      [() => leave('to', ''), `${without('to')}&size=50`],
      [() => vi.mocked(FilterBar).mock.lastCall?.[0].onClear?.(), 'size=50'],
      [() => pages?.onPageChange(3), `${at}&page=3&size=50`],
      [() => pages?.onPageSizeChange?.(100), `${at}&size=100`],
    ] as const) {
      expect(addressAfter(press)).toBe(address);
    }
  });

  it('take no day that the address holds and no calendar has', () => {
    render(`${PATH}?from=yesterday&to=2027-02-30`);
    expect(lastAsked()).toEqual(FIRST_PAGE);
    expect(vi.mocked(FilterBar).mock.lastCall?.[0].hasActiveFilters).toBe(false);
  });

  it('offer no sort: the list answers in one order, the newest first', () => {
    expect(SOURCE).not.toMatch(/sortable|onSortChange|sortBy/u);
  });
});

describe('the department’s filter', () => {
  const at = `${PATH}?dept=catalog%3Acat-cs`;

  it('offers each company department once, and asks for every branch copy of the one chosen', () => {
    const html = render(at, [listed({ departmentIds: BOTH }, [APPROVED])]);
    expect(html).toContain('MR-2027-000001');
    expect(html.match(/<option value="catalog:cat-cs"[^>]*>خدمة العملاء<\/option>/gu)).toHaveLength(
      1,
    );
  });

  it('asks for nobody’s of one no copy carries any more, never everybody’s', () => {
    const html = render(`${PATH}?dept=catalog%3Agone`, [
      listed({ departmentIds: NOBODY }, []),
      listed({}, [APPROVED]),
    ]);
    expect(html).not.toContain('MR-2027-000001');
    expect(text(html)).toContain(ar(`${P}.empty.filtered`));
    expect(html).toContain(
      `<option value="catalog:gone" selected="">${ar(`${ANY}.filters.unknownDepartment`)}</option>`,
    );
  });

  it('waits for the names before it asks, and says that it is being read', () => {
    const both: Seed = [listed({}, [APPROVED]), listed({ departmentIds: NOBODY }, [])];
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
    const both: Seed = [listed({}, [APPROVED]), listed({ departmentIds: NOBODY }, [])];
    const refetch = vi.fn();
    list.over = { refetch };
    const html = render(at, both, [VIEW], { departments: null, failing });
    expect(wasAsked()).toBe(false);
    expect(table().error).toBeDefined();
    expect(table().loading).toBe(false);
    expect(html).toContain(ar('common.retry'));
    expect(html).not.toContain('MR-2027-000001');
    // Its retry is the names', and never the list's, which was not asked.
    table().onRetry?.();
    expect(namesAgain).toHaveBeenCalledOnce();
    expect(refetch).not.toHaveBeenCalled();
    // Nor does a page kept from before draw its pager under that.
    vi.mocked(Pagination).mockClear();
    list.over = { data: pageOf([APPROVED], 60) };
    render(at, [], [VIEW], { departments: null, failing });
    expect(Pagination).not.toHaveBeenCalled();
    // With none held the list stands, and the box says it of itself.
    list.over = {};
    expect(render(PATH, both, [VIEW], { departments: null, failing })).toContain('MR-2027-000001');
  });

  it('takes what is kept while the names are unread for no answer, on a later page too', () => {
    for (const [failing, waits] of [
      [[], true],
      [[departmentNamesKey()], false],
    ] as const) {
      answerOnce(vi.mocked(useMaterialRequests), pageOf([]));
      render(`${at}&page=2`, [], [VIEW], { departments: null, failing });
      expect(pageTold()).toMatchObject({ page: 2, settled: false });
      expect([table().loading, table().error === undefined]).toEqual([waits, waits]);
      // Nor is it waited for, kept from another question though it is: the retry stays in view.
      answerOnce(vi.mocked(useMaterialRequests), pageOf([]), { isPlaceholderData: true });
      render(`${at}&page=2`, [], [VIEW], { departments: null, failing });
      expect(table().loading).toBe(waits);
    }
  });
});

describe('the store’s filter', () => {
  const at = `${PATH}?warehouse=w-1`;
  const picker = () => vi.mocked(ReferencePicker).mock.lastCall?.[0];

  it('searches every warehouse, a retired one too, on the bar’s one line', () => {
    render(at, [listed({ warehouseId: 'w-1' }, [APPROVED])], [VIEW, STORES]);
    expect(picker()).toMatchObject({
      value: 'w-1',
      valueLabel: STORE.name.ar,
      allowed: true,
      inBar: true,
      searchLabel: ar(`${STOCK}.columns.warehouse`),
    });
    expect(picker()?.useSearch).toBe(useWarehouseFilterSearch);
    expect(LinkChip).not.toHaveBeenCalled();
    // Named by the pick from the first moment: the page before stays while its own loads.
    const store = warehouse({ id: 'w-2' });
    picker()?.onChange('w-2', store.name.ar, store as never);
    expect(picked).toHaveBeenCalledExactlyOnceWith('w-2', store);
  });

  it('is named by a row of its own, else by its record', () => {
    const record = [
      warehouseKey('w-1'),
      warehouse({ name: { ar: 'مخزن بلا طلبات', en: 'X' } }),
    ] as const;
    const named = (rows: AdministrationMaterialRequestDto[]): string | undefined => {
      render(at, [listed({ warehouseId: 'w-1' }, rows), record], [VIEW, STORES]);
      return picker()?.valueLabel;
    };
    // Another store's row is not this one's name.
    expect(named([CANCELLED, APPROVED])).toBe('مخزن القاهرة الرئيسي');
    expect(named([])).toBe('مخزن بلا طلبات');
  });

  it('is nothing for whoever may not search the warehouses, and a chip once the address holds one', () => {
    const noAccess = ar('administration.warehouses.picker.noAccess');
    expect(render()).not.toContain(noAccess);
    expect(ReferencePicker).not.toHaveBeenCalled();
    expect(LinkChip).not.toHaveBeenCalled();
    const html = render(at, [listed({ warehouseId: 'w-1' }, [APPROVED])]);
    expect(html).not.toContain(noAccess);
    expect(ReferencePicker).not.toHaveBeenCalled();
    const chip = vi.mocked(LinkChip).mock.lastCall?.[0];
    expect(chip).toMatchObject({ of: 'warehouse', label: STORE.name.ar });
    expect(addressAfter(() => chip?.onClear())).toBe('');
  });
});

describe('a row, an empty register and a failed read', () => {
  it('opens the request’s record, and offers no act on the row', () => {
    render();
    table().onRowClick?.(DRAFT);
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/administration/material-requests/mr-2');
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
      ['q=MR', { search: 'MR' }],
      ['status=draft', { status: 'draft' }],
      ['issue=notIssued', { issueStatus: 'notIssued' }],
      ['dept=catalog%3Acat-cs', { departmentIds: BOTH }],
      ['warehouse=w-1', { warehouseId: 'w-1' }],
      ['mine=1', { mine: true }],
      ['from=2027-01-01', { from: '2027-01-01' }],
      ['to=2027-01-31', { to: '2027-01-31' }],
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
    for (const one of ['none', 'filtered'])
      expect(html, one).not.toContain(ar(`${P}.empty.${one}`));
    // A page with rows stays on the screen.
    list.over = { data: pageOf([DRAFT]), isLoading: false, isPlaceholderData: true };
    render(`${PATH}?status=draft`, []);
    expect(table().loading).toBe(false);
  });

  it('goes back to the last page there is from one past it, replaced in the address', () => {
    expectWayBack({
      read: vi.mocked(useMaterialRequests),
      draw: (query) => render(`${PATH}${query}`, []),
      kept: 'status=draft',
      goTo,
    });
  });

  it('stays there, and calls the register empty, only once this page’s own answer is in', () => {
    expectOwnAnswerFirst({
      read: vi.mocked(useMaterialRequests),
      draw: (page) => render(`${PATH}?page=${page}`, []),
      row: DRAFT,
    });
  });

  it('says a failed read in the table, with a retry, and never that the register is empty', () => {
    const refetch = vi.fn();
    list.over = { refetch };
    const failed = render(PATH, [], [VIEW], { failing: [materialRequestListKey(FIRST_PAGE)] });
    expect(failed).toContain(ar('common.retry'));
    table().onRetry?.();
    expect(refetch).toHaveBeenCalledOnce();
    // Nor while the first read is out.
    for (const html of [failed, render(PATH, [])])
      expect(text(html)).not.toContain(ar(`${P}.empty.none`));
  });
});
