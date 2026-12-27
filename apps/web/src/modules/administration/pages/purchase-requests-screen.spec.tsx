// The purchase-request register «طلبات الشراء», proven against what it renders (P2 plan §9.4,
// §9.5): the board frame and its header, the create offered to `.create` alone; the columns in
// order and what each cell says — a number left to right, an unnumbered draft «مسودة» on the page's
// side, the requester's name in its own direction, a day as itself; each status's pill; every
// filter narrowing the server's answer — several statuses, a company department sending every copy
// behind it, «Mine» sending the reader's own login, the Cairo days — and the list waiting, not
// guessing, while the department names load; the three empty sentences; a failed read; a row
// opening its record, never an act. From P2.W2: the awaiting-decision action for an approve-key
// holder, and the grouped counts — the total and each status above the rows under the same
// filters, each status a view of the list, and the figures by company department and by month —
// none of them asked while the rows are not.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import type * as RouterModule from 'react-router-dom';
import type * as LastPageModule from '../../../shared/lib/useBackToLastPage';
import type * as DataTableModule from '../../../shared/ui/DataTable';
import type * as MultiSelectModule from '../../../shared/ui/MultiSelect';
import type * as PaginationModule from '../../../shared/ui/Pagination';
import type * as QueriesModule from '../api/purchase-requests-queries';
import {
  ADMINISTRATION_PURCHASE_REQUEST_ORDER_STATUSES,
  type AdministrationPurchaseRequestSummaryDto,
  type OrgUnitOptionDto,
} from '@ecms/contracts';
import {
  departmentNamesKey,
  purchaseRequestListKey,
  purchaseRequestSummaryKey,
} from '../api/administration-keys';
import { usePurchaseRequests } from '../api/purchase-requests-queries';
import { errorMessage } from '../../../shared/lib/errors';
import { BOARD_TABLE_FILL_LOW } from '../../../shared/ui/board-scroll';
import { DataTable } from '../../../shared/ui/DataTable';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { PurchaseRequestSummary } from '../components/PurchaseRequestSummary';
import { answerOnce, expectOwnAnswerFirst, expectWayBack, pageTold } from '../last-page-fixtures';
import { ar, headings, pageOf, renderScreen, rowOf, text } from '../screen-fixtures';
import { requestRow } from '../purchase-request-fixtures';
import { withReaderDigits } from '../../../shared/lib/reader-digits-fixture';
import { PurchaseRequestsPage } from './PurchaseRequestsPage';

const goTo = vi.hoisted(() =>
  vi.fn<(sp: URLSearchParams, options?: { replace: boolean }) => void>(),
);
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof RouterModule>();
  return { ...actual, useSearchParams: () => [actual.useSearchParams()[0], goTo] };
});
vi.mock('../../../shared/lib/useBackToLastPage', async (importOriginal) => {
  const actual = await importOriginal<typeof LastPageModule>();
  return { ...actual, useBackToLastPage: vi.fn(actual.useBackToLastPage) };
});
vi.mock('../api/purchase-requests-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof QueriesModule>();
  return { ...actual, usePurchaseRequests: vi.fn(actual.usePurchaseRequests) };
});
vi.mock('../../../shared/ui/DataTable', async (importOriginal) => {
  const actual = await importOriginal<typeof DataTableModule>();
  return { ...actual, DataTable: vi.fn(actual.DataTable) };
});
vi.mock('../../../shared/ui/Pagination', async (importOriginal) => {
  const actual = await importOriginal<typeof PaginationModule>();
  return { ...actual, Pagination: vi.fn(actual.Pagination) };
});
vi.mock('../../../shared/ui/MultiSelect', async (importOriginal) => {
  const actual = await importOriginal<typeof MultiSelectModule>();
  return { ...actual, MultiSelect: vi.fn(actual.MultiSelect) };
});

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'PurchaseRequestsPage.tsx'), 'utf8');
const SUMMARY_SOURCE = readFileSync(join(HERE, '../components/PurchaseRequestSummary.tsx'), 'utf8');

const VIEW = 'administrationPurchaseRequest.view';
const CREATE = 'administrationPurchaseRequest.create';
const APPROVE = 'administrationPurchaseRequest.approve';

/** The list's first page with no filter set, as the screen asks for it. */
const FIRST_PAGE = { page: 1, pageSize: 25, status: [], orderStatus: [], departmentIds: [] };
const WAITING = requestRow();
const DRAFT = requestRow({
  id: 'pr-2',
  number: null,
  status: 'draft',
  departmentName: null,
  neededBy: null,
  submittedAt: null,
  lineCount: 0,
});

const unit = (id: string, arName: string, catalogId: string | null): OrgUnitOptionDto =>
  ({
    id,
    code: id,
    name: { ar: arName, en: arName },
    parentId: 'b',
    catalogId,
  }) as OrgUnitOptionDto;
/** The administration department in two branches, linked to one company department, and IT once. */
const DEPARTMENTS = [
  unit('6500000000000000000000d1', 'الشئون الإدارية', 'cat-adm'),
  unit('6500000000000000000000d2', 'الشئون الإدارية', 'cat-adm'),
  unit('6500000000000000000000d3', 'نظم المعلومات', null),
];

const render = (
  keys: string[] = [VIEW],
  path = '/administration/purchase-requests',
  seed: readonly (readonly [readonly unknown[], unknown])[] = [
    [purchaseRequestListKey(FIRST_PAGE), pageOf([WAITING, DRAFT])],
  ],
  failing: readonly (readonly unknown[])[] = [],
  departments: OrgUnitOptionDto[] | null = DEPARTMENTS,
): string =>
  renderScreen({
    element: <PurchaseRequestsPage />,
    route: '/administration/purchase-requests',
    path,
    keys,
    seed: [
      ...(departments === null ? [] : [[departmentNamesKey(), departments] as const]),
      ...seed,
    ],
    failing,
  });

describe('the purchase-request register', () => {
  it('wears the board frame, its table filling the rest down to the lower floor', () => {
    expect(SOURCE).toContain('<PageContainer fullHeight>');
    expect(SOURCE).toContain('<div className={BOARD_FRAME}>');
    // Not the module's 14rem: under the band and a filter bar that takes two lines in English at
    // 1280 by 720, that floor made the whole frame scroll, the title and the filters with the rows
    // (measured live, P2.W2's recheck). The rows shrink first, to 8rem, as IT's boards do.
    expect(SOURCE).toContain('<div className={BOARD_TABLE_FILL_LOW}>');
    expect(SOURCE).not.toContain('<div className={BOARD_TABLE_FILL}>');
    expect(BOARD_TABLE_FILL_LOW).toContain('lg:min-h-[8rem]');
    expect(SOURCE).toContain('stickyHead');
  });

  it('is titled as its sidebar row, under the module’s breadcrumb, with no subtitle', () => {
    const html = render();
    expect(html).toMatch(
      new RegExp(`<h1[^>]*>${ar('administration.nav.purchaseRequests')}</h1>`, 'u'),
    );
    expect(html).toContain('href="/administration"');
    expect(SOURCE).not.toContain('subtitle');
  });

  it('offers a new request to a holder of the create key alone, as a route to the editor', () => {
    expect(render()).not.toContain(ar('administration.purchaseRequests.create'));
    expect(render([VIEW, CREATE])).toContain(ar('administration.purchaseRequests.create'));
    expect(SOURCE).toContain('<Can permission="administrationPurchaseRequest.create">');
    expect(SOURCE).toContain("navigate('/administration/purchase-requests/new')");
  });

  it('offers what awaits a decision to a reader who also holds the approve key (P2.W2)', () => {
    const awaiting = ar('administration.purchaseRequests.awaiting.title');
    expect(render()).not.toContain(awaiting);
    expect(render([VIEW, APPROVE])).toContain(awaiting);
    expect(SOURCE).toContain('<Can permission="administrationPurchaseRequest.approve">');
    expect(SOURCE).toContain("navigate('/administration/purchase-requests/awaiting-decision')");
  });

  it('opens what is still to be bought for every reader: the queue is read under this page’s key (P3.W1)', () => {
    const queue = ar('administration.purchaseRequests.sourcing.title');
    const html = render([VIEW, CREATE, APPROVE]);
    expect(html).toContain(queue);
    expect(render()).toContain(queue);
    // Among the work lists, before the one main action.
    expect(html.indexOf(ar('administration.purchaseRequests.awaiting.title'))).toBeLessThan(
      html.indexOf(queue),
    );
    expect(html.indexOf(queue)).toBeLessThan(
      html.indexOf(ar('administration.purchaseRequests.create')),
    );
    expect(SOURCE).toContain("navigate('/administration/purchase-requests/awaiting-sourcing')");
  });

  it('shows the columns in order, and what each cell says', () => {
    const html = render();
    expect(headings(html)).toEqual(
      [
        'number',
        'status',
        'requester',
        'department',
        'branch',
        'neededBy',
        'lines',
        'submitted',
        'created',
      ].map((column) => ar(`administration.purchaseRequests.columns.${column}`)),
    );
    const waiting = rowOf(html, 'PR-2026-000014');
    expect(waiting[0]).toMatch(
      /<span class="[^"]*font-mono[^"]*" dir="ltr">PR-2026-000014<\/span>/u,
    );
    expect(text(waiting[1] ?? '')).toBe(
      ar('administration.purchaseRequests.status.pendingApproval'),
    );
    // A name stored in Arabic is isolated inside its cell, never turned on the cell itself.
    expect(waiting[2]).toBe('<span dir="auto">سمير عادل</span>');
    expect(text(waiting[3] ?? '')).toBe('الشئون الإدارية');
    expect(text(waiting[4] ?? '')).toBe('فرع القاهرة');
    expect(waiting[5]).toContain('whitespace-nowrap');
    expect(text(waiting[6] ?? '')).toBe('2');
    // An unnumbered draft says so on the page's side; a dash where nothing is set.
    const draft = rowOf(html, ar('administration.purchaseRequests.unnumbered'));
    expect(draft[0]).not.toContain('dir="ltr"');
    expect(text(draft[1] ?? '')).toBe(ar('administration.purchaseRequests.status.draft'));
    expect(text(draft[3] ?? '')).toBe('—');
    expect(text(draft[5] ?? '')).toBe('—');
    expect(text(draft[7] ?? '')).toBe('—');
  });

  it('calls a request that ended without a number «بلا رقم», never «مسودة» beside «ملغى»', () => {
    const withdrawn = requestRow({ id: 'pr-3', number: null, status: 'cancelled' });
    const html = render([VIEW], undefined, [
      [purchaseRequestListKey(FIRST_PAGE), pageOf([withdrawn])],
    ]);
    const row = rowOf(html, ar('administration.purchaseRequests.noNumber'));
    expect(text(row[1] ?? '')).toBe(ar('administration.purchaseRequests.status.cancelled'));
    expect(html).not.toContain(`>${ar('administration.purchaseRequests.unnumbered')}<`);
  });

  it('opens a row’s record, and draws no act on a row', () => {
    expect(SOURCE).toContain(
      'onRowClick={(request) => navigate(`/administration/purchase-requests/${request.id}`)}',
    );
    expect(SOURCE).not.toContain('RowActions');
  });

  it('sorts on the server’s four columns, its own order when none is chosen', () => {
    // No sort sent is the server's newest-created-first.
    expect(render()).toContain('PR-2026-000014');
    const sorted = render([VIEW], '/administration/purchase-requests?sort=number:asc', [
      [
        purchaseRequestListKey({ ...FIRST_PAGE, sortBy: 'number', sortDir: 'asc' }),
        pageOf([WAITING]),
      ],
    ]);
    expect(sorted).toContain('PR-2026-000014');
    // A remembered sort the list does not take is dropped, not sent.
    expect(render([VIEW], '/administration/purchase-requests?sort=requesterName:asc')).toContain(
      'PR-2026-000014',
    );
  });
});

describe('the register’s filters — each narrows the server’s answer', () => {
  it('sends several statuses at once, as the address bar holds them', () => {
    const html = render([VIEW], '/administration/purchase-requests?status=draft,approved,bogus', [
      [purchaseRequestListKey({ ...FIRST_PAGE, status: ['draft', 'approved'] }), pageOf([DRAFT])],
    ]);
    expect(html).toContain(ar('administration.purchaseRequests.unnumbered'));
    expect(html).not.toContain('PR-2026-000014');
  });

  it('sends how far a request is bought, several at once, apart from its status (P4.W1)', () => {
    const html = render(
      [VIEW],
      '/administration/purchase-requests?ordering=notOrdered,partiallyOrdered,bogus',
      [
        [
          purchaseRequestListKey({
            ...FIRST_PAGE,
            orderStatus: ['notOrdered', 'partiallyOrdered'],
          }),
          pageOf([WAITING]),
        ],
      ],
    );
    expect(html).toContain('PR-2026-000014');
    // Nothing matching it is said as nothing matching, never as an empty register.
    const none = render([VIEW], '/administration/purchase-requests?ordering=fullyOrdered', [
      [purchaseRequestListKey({ ...FIRST_PAGE, orderStatus: ['fullyOrdered'] }), pageOf([])],
    ]);
    expect(text(none)).toContain(ar('administration.purchaseRequests.empty.filtered'));
    // Taken off with the rest.
    expect(SOURCE.slice(SOURCE.indexOf('onClear={'), SOURCE.indexOf('<SearchInput'))).toContain(
      'ordering: null,',
    );
  });

  it('offers how far a request is bought by one control, which shows it and writes it (P4.W1)', () => {
    goTo.mockClear();
    render([VIEW], '/administration/purchase-requests?ordering=notOrdered', []);
    const filter = vi
      .mocked(MultiSelect)
      .mock.calls.map(([props]) => props)
      .findLast(({ label }) => label === ar('administration.purchaseRequests.filters.orderStatus'));
    expect(filter?.value).toEqual(['notOrdered']);
    expect(filter?.options).toEqual(
      ADMINISTRATION_PURCHASE_REQUEST_ORDER_STATUSES.map((value) => ({
        value,
        label: ar(`administration.purchaseRequests.orderStatus.${value}`),
      })),
    );
    filter?.onChange(['notOrdered', 'fullyOrdered']);
    expect(decodeURIComponent(String(goTo.mock.lastCall?.[0]))).toBe(
      'ordering=notOrdered,fullyOrdered',
    );
    filter?.onChange([]);
    expect(String(goTo.mock.lastCall?.[0])).toBe('');
  });

  it('offers each company department once and sends every copy of the one chosen', () => {
    const html = render([VIEW], '/administration/purchase-requests?dept=catalog%3Acat-adm', [
      [
        purchaseRequestListKey({
          ...FIRST_PAGE,
          departmentIds: ['6500000000000000000000d1', '6500000000000000000000d2'],
        }),
        pageOf([WAITING]),
      ],
    ]);
    expect(html).toContain('PR-2026-000014');
    expect(
      html.match(/<option value="catalog:cat-adm"[^>]*>الشئون الإدارية<\/option>/gu),
    ).toHaveLength(1);
    expect(html).toContain(
      `<option value="">${ar('administration.purchaseRequests.filters.allDepartments')}</option>`,
    );
  });

  it('sends nobody for a department no copy carries any more — never everybody', () => {
    const html = render([VIEW], '/administration/purchase-requests?dept=catalog%3Agone', [
      [
        purchaseRequestListKey({ ...FIRST_PAGE, departmentIds: ['000000000000000000000000'] }),
        pageOf([]),
      ],
      [purchaseRequestListKey(FIRST_PAGE), pageOf([WAITING, DRAFT])],
    ]);
    expect(html).not.toContain('PR-2026-000014');
    expect(html).toContain(ar('administration.purchaseRequests.empty.filtered'));
    // The select holds the key it narrows by, said as no longer listed — never «All departments».
    expect(html).toContain(
      `<option value="catalog:gone" selected="">${ar('administration.purchaseRequests.filters.unknownDepartment')}</option>`,
    );
    expect(html).not.toContain(
      `<option value="" selected="">${ar('administration.purchaseRequests.filters.allDepartments')}</option>`,
    );
  });

  it('waits for the department names before asking, rather than guessing a remembered one', () => {
    // Unread names would resolve the remembered department to nobody; the list waits instead.
    const html = render(
      [VIEW],
      '/administration/purchase-requests?dept=catalog%3Acat-adm',
      [
        [purchaseRequestListKey(FIRST_PAGE), pageOf([WAITING, DRAFT])],
        [
          purchaseRequestListKey({ ...FIRST_PAGE, departmentIds: ['000000000000000000000000'] }),
          pageOf([]),
        ],
      ],
      [],
      null,
    );
    expect(html).not.toContain('PR-2026-000014');
    expect(html).not.toContain(ar('administration.purchaseRequests.empty.filtered'));
    expect(vi.mocked(DataTable).mock.lastCall?.[0].loading).toBe(true);
    // Nor does the select guess: it holds the key, said as loading.
    expect(html).toContain(
      `<option value="catalog:cat-adm" selected="">${ar('common.loading')}</option>`,
    );
  });

  it('says the department names could not be loaded — never «no longer listed», never an empty list', () => {
    // Were the unread names taken for an empty list, the held key would answer nobody and the
    // table would say no request matches; both answers are seeded, so a guess would show.
    const failed = render(
      [VIEW],
      '/administration/purchase-requests?dept=catalog%3Acat-adm',
      [
        [purchaseRequestListKey(FIRST_PAGE), pageOf([WAITING, DRAFT])],
        [
          purchaseRequestListKey({ ...FIRST_PAGE, departmentIds: ['000000000000000000000000'] }),
          pageOf([]),
        ],
      ],
      [departmentNamesKey()],
      null,
    );
    expect(failed).not.toContain(ar('administration.purchaseRequests.filters.unknownDepartment'));
    expect(failed).not.toContain(ar('administration.purchaseRequests.empty.filtered'));
    expect(failed).not.toContain('PR-2026-000014');
    // The held key's option says so, in a red box, «All departments» still a choice beneath it…
    expect(failed).toContain(
      `<option value="catalog:cat-adm" selected="">${ar('common.error.title')}</option>`,
    );
    expect(failed).toMatch(
      new RegExp(
        `<select class="[^"]*border-red-400[^"]*" aria-label="${ar('administration.purchaseRequests.columns.department')}"`,
        'u',
      ),
    );
    expect(failed).toContain(
      `<option value="">${ar('administration.purchaseRequests.filters.allDepartments')}</option>`,
    );
    // …and the table is the shared error panel, whose retry reads the names again.
    expect(failed).toContain(ar('common.retry'));
    expect(SOURCE).toContain(
      'onRetry={() => void (departmentUnread ? departments.refetch() : refetch())}',
    );

    // With no department held, the list is asked as it stands; the box's face says the names
    // could not be loaded, as the module's catalog selects say theirs.
    const unfiltered = render([VIEW], undefined, undefined, [departmentNamesKey()], null);
    expect(unfiltered).toContain('PR-2026-000014');
    expect(unfiltered).toContain(
      `<option value="" selected="">${ar('common.error.title')}</option>`,
    );
  });

  it('sends the reader’s own login for «Mine», and no person picker', () => {
    const html = render([VIEW], '/administration/purchase-requests?mine=1', [
      [purchaseRequestListKey({ ...FIRST_PAGE, requesterUserId: 'u-1' }), pageOf([DRAFT])],
    ]);
    expect(html).toContain(ar('administration.purchaseRequests.unnumbered'));
    expect(html).not.toContain('PR-2026-000014');
    expect(html).toContain(
      `<option value="1" selected="">${ar('administration.purchaseRequests.filters.mine')}</option>`,
    );
    // Named by the column it narrows, never by one of its own options.
    expect(html).toMatch(
      new RegExp(
        `<select [^>]*aria-label="${ar('administration.purchaseRequests.columns.requester')}"><option value="">${ar('administration.purchaseRequests.filters.everyone')}`,
        'u',
      ),
    );
    expect(SOURCE).toContain('requesterUserId: mine ? me?.id : undefined');
  });

  it('sends the created days as typed, each box bounding the other, left to right', () => {
    const html = render([VIEW], '/administration/purchase-requests?from=2026-11-01&to=2026-11-30', [
      [
        purchaseRequestListKey({ ...FIRST_PAGE, from: '2026-11-01', to: '2026-11-30' }),
        pageOf([WAITING]),
      ],
    ]);
    expect(html).toContain('PR-2026-000014');
    expect(html).toContain(
      `type="date" dir="ltr" aria-label="${ar('administration.purchaseRequests.filters.from')}" max="2026-11-30" value="2026-11-01"`,
    );
    expect(html).toContain(
      `type="date" dir="ltr" aria-label="${ar('administration.purchaseRequests.filters.toLabel')}" min="2026-11-01" value="2026-11-30"`,
    );
    // Each box in a label that names it on screen from `sm`, as HR's registers write theirs, so
    // it sizes to the box instead of the box taking the bar's width.
    for (const bound of ['from', 'to']) {
      expect(html).toMatch(
        new RegExp(
          `<label class="flex items-center gap-1.5 text-sm text-slate-500"><span class="hidden whitespace-nowrap sm:inline">${ar(`administration.purchaseRequests.filters.${bound}`)}</span><input [^>]*type="date"`,
          'u',
        ),
      );
    }
  });

  it('remembers every filter it reads across visits — `page` derived, never kept', () => {
    const kept = /const REMEMBERED_FILTERS = \[([^\]]*)\] as const;/u.exec(SOURCE)?.[1] ?? '';
    expect(kept.match(/\w+/gu)).toEqual([
      'q',
      'status',
      'ordering',
      'dept',
      'mine',
      'from',
      'to',
      'size',
      'sort',
    ]);
    expect(SOURCE).toContain('useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);');
  });
});

describe('the register’s empty and failed lists', () => {
  it('says there are none yet — naming the create for its holder — and none matching filters', () => {
    const none = [[purchaseRequestListKey(FIRST_PAGE), pageOf([])]] as const;
    expect(render([VIEW], undefined, none)).toContain(
      ar('administration.purchaseRequests.empty.none'),
    );
    expect(render([VIEW, CREATE], undefined, none)).toContain(
      ar('administration.purchaseRequests.empty.noneCreate'),
    );
    const filtered = render([VIEW], '/administration/purchase-requests?q=PR-2025', [
      [purchaseRequestListKey({ ...FIRST_PAGE, search: 'PR-2025' }), pageOf([])],
    ]);
    expect(filtered).toContain(ar('administration.purchaseRequests.empty.filtered'));
    // A plain sentence in the table, never the centred panel that leaves it off a phone's screen.
    expect(SOURCE).not.toContain('EmptyState');
  });

  it('shows a failed read as the shared error panel with its retry', () => {
    const html = render([VIEW], undefined, [], [purchaseRequestListKey(FIRST_PAGE)]);
    expect(html).not.toContain('PR-2026-000014');
    expect(SOURCE).toContain(': refetch())}');
    expect(html).toContain(ar('common.error.title'));
    expect(html).toContain(ar('common.retry'));
  });

  it('goes back to the last page there is from one past it, replaced in the address', () => {
    expectWayBack({
      read: vi.mocked(usePurchaseRequests),
      draw: (query) => render([VIEW], `/administration/purchase-requests${query}`, []),
      kept: 'status=draft',
      goTo,
    });
  });

  it('stays there, and calls no register empty, only once this page’s own answer is in', () => {
    expectOwnAnswerFirst({
      read: vi.mocked(usePurchaseRequests),
      draw: (page) => render([VIEW], `/administration/purchase-requests?page=${page}`, []),
      row: DRAFT,
    });
  });

  it('takes what is kept while the departments are unread for no answer, and shows their own error', () => {
    for (const [failing, waits] of [
      [[], true],
      [[departmentNamesKey()], false],
    ] as const) {
      answerOnce(vi.mocked(usePurchaseRequests), pageOf([]));
      render([VIEW], '/administration/purchase-requests?dept=gone&page=2', [], failing, null);
      expect(pageTold()).toMatchObject({ page: 2, settled: false });
      const table = vi.mocked(DataTable).mock.lastCall?.[0];
      expect([table?.loading, table?.error === undefined]).toEqual([waits, waits]);
      // Nor is it waited for, kept from another question though it is: the retry stays in view.
      answerOnce(vi.mocked(usePurchaseRequests), pageOf([]), { isPlaceholderData: true });
      render([VIEW], '/administration/purchase-requests?dept=gone&page=2', [], failing, null);
      expect(vi.mocked(DataTable).mock.lastCall?.[0].loading).toBe(waits);
    }
  });
});

// P2.W2: the register's grouped counts, from `GET /summary` under the register's own filters.
describe('the register’s grouped counts', () => {
  /** The summary as the register asks it with no filter set: its filters, no page, no order. */
  const NO_FILTER = { status: [], orderStatus: [], departmentIds: [] };
  const SUMMARY: AdministrationPurchaseRequestSummaryDto = {
    total: 12,
    byStatus: [
      { status: 'draft', count: 3 },
      { status: 'pendingApproval', count: 7 },
      { status: 'approved', count: 2 },
    ],
    byDepartment: [
      { departmentId: '6500000000000000000000d1', name: { ar: 'الإدارية', en: 'Adm' }, count: 5 },
      {
        departmentId: '6500000000000000000000d3',
        name: { ar: 'نظم المعلومات', en: 'IT' },
        count: 4,
      },
      {
        departmentId: '6500000000000000000000d2',
        name: { ar: 'الإدارية ٢', en: 'Adm 2' },
        count: 3,
      },
    ],
    byMonth: [
      { month: '2026-10', count: 4 },
      { month: '2026-11', count: 8 },
    ],
  };
  /** The band's cells, in order, as `label:value` — a pressed one marked `*`. */
  const band = (html: string): string[] => {
    const at = html.indexOf('data-request-summary=""');
    expect(at, 'the band').toBeGreaterThan(-1);
    // The band ends where the filters begin.
    const strip = html.slice(at, html.indexOf('type="search"', at));
    return [
      ...strip.matchAll(/<(button|div) [^>]*class="flex gap-2\.5[^"]*"[^>]*>([\s\S]*?)<\/\1>/gu),
    ].map((m) => `${m[0].includes('aria-pressed="true"') ? '*' : ''}${text(m[2] ?? '')}`);
  };

  it('counts the set the filters leave: the total, then each status it holds, in the reader’s digits', () => {
    const html = render([VIEW], undefined, [
      [purchaseRequestListKey(FIRST_PAGE), pageOf([WAITING, DRAFT])],
      [purchaseRequestSummaryKey(NO_FILTER), SUMMARY],
    ]);
    expect(band(html)).toEqual([
      `12${ar('administration.purchaseRequests.summary.total')}`,
      `3${ar('administration.purchaseRequests.status.draft')}`,
      `7${ar('administration.purchaseRequests.status.pendingApproval')}`,
      `2${ar('administration.purchaseRequests.status.approved')}`,
    ]);
    // «الأرقام»: Latin by default (above), Arabic-Indic for a reader who chose them.
    const arabic = withReaderDigits('arab', () =>
      render([VIEW], undefined, [
        [purchaseRequestListKey(FIRST_PAGE), pageOf([WAITING, DRAFT])],
        [purchaseRequestSummaryKey(NO_FILTER), SUMMARY],
      ]),
    );
    expect(band(arabic)).toEqual([
      `١٢${ar('administration.purchaseRequests.summary.total')}`,
      `٣${ar('administration.purchaseRequests.status.draft')}`,
      `٧${ar('administration.purchaseRequests.status.pendingApproval')}`,
      `٢${ar('administration.purchaseRequests.status.approved')}`,
    ]);
    // It sits in the board frame between the header and the filters, as the board registers put it.
    expect(html.indexOf('data-request-summary=""')).toBeLessThan(html.indexOf('type="search"'));
  });

  it('draws the total and the five statuses P2 reaches as one row on a computer', () => {
    // Two rows of three made the whole board scroll at 1280 by 720 and 1024 by 768 (measured live),
    // taking the height the frame gives back to the rows; three a row stays for a tablet.
    const strip = (html: string): string[] =>
      (
        /<div class="(grid grid-cols-2 gap-px [^"]*)"><(?:button|div) [^>]*class="flex gap-2\.5/u.exec(
          html.slice(html.indexOf('data-request-summary=""')),
        )?.[1] ?? ''
      ).split(' ');
    const all = render([VIEW], undefined, [
      [purchaseRequestListKey(FIRST_PAGE), pageOf([WAITING, DRAFT])],
      [
        purchaseRequestSummaryKey(NO_FILTER),
        {
          ...SUMMARY,
          byStatus: (
            ['draft', 'pendingApproval', 'approved', 'rejected', 'cancelled'] as const
          ).map((status) => ({ status, count: 1 })),
        },
      ],
    ]);
    expect(band(all)).toHaveLength(6);
    expect(strip(all)).toEqual(expect.arrayContaining(['sm:grid-cols-3', 'lg:grid-cols-6']));
    // Four cells keep the strip's own four a row.
    const four = strip(
      render([VIEW], undefined, [
        [purchaseRequestListKey(FIRST_PAGE), pageOf([WAITING, DRAFT])],
        [purchaseRequestSummaryKey(NO_FILTER), SUMMARY],
      ]),
    );
    expect(four).toContain('sm:grid-cols-4');
    expect(four).not.toContain('lg:grid-cols-6');
  });

  it('asks the counts under the very filters the rows are asked under, and waits as the rows wait', () => {
    const html = render([VIEW], '/administration/purchase-requests?mine=1&status=approved', [
      [
        purchaseRequestListKey({ ...FIRST_PAGE, status: ['approved'], requesterUserId: 'u-1' }),
        pageOf([WAITING]),
      ],
      [
        purchaseRequestSummaryKey({ ...NO_FILTER, status: ['approved'], requesterUserId: 'u-1' }),
        { ...SUMMARY, total: 2, byStatus: [{ status: 'approved', count: 2 }] },
      ],
    ]);
    // The one status chosen is the pressed view.
    expect(band(html)).toEqual([
      `2${ar('administration.purchaseRequests.summary.total')}`,
      `*2${ar('administration.purchaseRequests.status.approved')}`,
    ]);
    expect(SOURCE).toContain('filters={filters}');
    expect(SOURCE).toContain('enabled={!waitingForDepartments}');
    expect(SOURCE).toMatch(
      /\.\.\.\(sort === null \? \{\} : \{ sortBy: sort\.by, sortDir: sort\.dir \}\),\s*\.\.\.filters,/u,
    );
  });

  it('says a figure it could not read as a dash, never 0, and holds its place while it is read', () => {
    const failed = render([VIEW], undefined, undefined, [purchaseRequestSummaryKey(NO_FILTER)]);
    expect(band(failed)).toEqual([`—${ar('administration.purchaseRequests.summary.total')}`]);
    expect(text(failed)).not.toContain(`0${ar('administration.purchaseRequests.summary.total')}`);
    // Not yet answered: the total's place is held, never dashed, and no status is guessed at.
    const reading = render();
    const strip = reading.slice(
      reading.indexOf('data-request-summary=""'),
      reading.indexOf('type="search"'),
    );
    expect(strip).toContain('animate-pulse');
    expect(text(strip)).not.toContain('—');
    expect(reading).not.toContain(
      `>${ar('administration.purchaseRequests.status.pendingApproval')}</span></span></button>`,
    );
  });

  it('makes each status a view: pressing it narrows the list to it, pressing it again lets go', () => {
    expect(SUMMARY_SOURCE).toContain(
      'const active = statuses.length === 1 && statuses[0] === status;',
    );
    expect(SUMMARY_SOURCE).toContain('onClick: () => onStatus(active ? null : status),');
    expect(SOURCE).toContain('onStatus={(status) => patch({ status })}');
    // The total narrows nothing, so it is no button.
    const total = SUMMARY_SOURCE.slice(
      SUMMARY_SOURCE.indexOf("key: 'total'"),
      SUMMARY_SOURCE.indexOf('...(data?.byStatus'),
    );
    expect(total).not.toContain('onClick');
  });

  it('opens the figures from the header, closed on the way in', () => {
    const html = render();
    expect(html).toMatch(/aria-expanded="false"[^>]*data-request-figures-toggle=""/u);
    expect(html).toContain(ar('administration.purchaseRequests.summary.open'));
    expect(html).not.toContain('data-request-figures="byDepartment"');
    expect(SOURCE).toContain('const [figuresOpen, setFiguresOpen] = useState(false);');
  });

  /**
   * The band and its figures alone, opened, over a summary read as `seed` and `failing` say, and the
   * department names as `departments` says: read, still being read, or failed.
   */
  const figures = (
    seed: readonly (readonly [readonly unknown[], unknown])[],
    failing: readonly (readonly unknown[])[] = [],
    departments: readonly OrgUnitOptionDto[] | 'reading' | 'failed' = DEPARTMENTS,
  ): string =>
    renderScreen({
      element: (
        <PurchaseRequestSummary
          filters={NO_FILTER}
          enabled
          statuses={[]}
          onStatus={() => undefined}
          figuresOpen
          departments={typeof departments === 'string' ? undefined : departments}
          departmentsFailed={
            departments === 'failed'
              ? { error: new Error('boom'), onRetry: () => undefined }
              : undefined
          }
        />
      ),
      route: '/administration/purchase-requests',
      path: '/administration/purchase-requests',
      keys: [VIEW],
      seed,
      failing,
    });

  /** The opened figures' failure: its alert line's words and its retry's, else nothing. */
  const failedFigures = (html: string): string[] => {
    const shown =
      /<div class="flex flex-wrap items-center gap-3" data-request-figures-failed=""><p role="alert" class="[^"]*">([^<]*)<\/p><button [^>]*>([^<]*)<\/button><\/div>/u.exec(
        html,
      );
    return shown === null ? [] : [shown[1] as string, shown[2] as string];
  };

  it('answers an opened toggle while the figures are read, and when they could not be', () => {
    // Being read: a loading line, no lists yet.
    const reading = figures([]);
    expect(text(reading)).toContain(ar('common.loading'));
    expect(reading).not.toContain('data-request-figures=');
    // Not readable: a line saying so, and why, and a small retry, never an open toggle over nothing
    // — and never the page-sized error panel, which would push the filters and the rows below the
    // fold. Why is the error panel's own words: an English sentence (here the read's `boom`) is
    // never shown to an Arabic reader, the general Arabic line is.
    const failed = figures([], [purchaseRequestSummaryKey(NO_FILTER)]);
    expect(failedFigures(failed)).toEqual([
      `${ar('common.error.title')} — ${errorMessage(undefined, 'ar')}`,
      ar('common.retry'),
    ]);
    expect(text(failed)).not.toContain('boom');
    expect(failed).not.toContain('py-16');
    expect(failed).not.toContain('data-request-figures=');
    expect(SUMMARY_SOURCE).toMatch(
      /<FiguresFailed\s+onRetry=\{\(\) => void summary\.refetch\(\)\}\s+message=\{panelMessage\(summary\.error, locale\)\}/u,
    );
    // Read: the lists, and neither of those.
    const read = figures([[purchaseRequestSummaryKey(NO_FILTER), SUMMARY]]);
    expect(text(read)).not.toContain(ar('common.loading'));
    expect(text(read)).not.toContain(ar('common.retry'));
  });

  it('is not asked while the rows are not: unread department names dash the band, the figures say why', () => {
    // A held department whose names could not be read leaves the table on the error panel (P2.W1).
    // Were the counts asked for it anyway, they would count the no-copy answer — nobody — above
    // that panel; that answer and the unfiltered one are both seeded, so either guess would show.
    const failed = render(
      [VIEW],
      '/administration/purchase-requests?dept=catalog%3Acat-adm',
      [
        [
          purchaseRequestSummaryKey({ ...NO_FILTER, departmentIds: ['000000000000000000000000'] }),
          { total: 0, byStatus: [], byDepartment: [], byMonth: [] },
        ],
        [purchaseRequestSummaryKey(NO_FILTER), SUMMARY],
      ],
      [departmentNamesKey()],
      null,
    );
    expect(band(failed)).toEqual([`—${ar('administration.purchaseRequests.summary.total')}`]);
    expect(SOURCE).toContain(
      'unread={departmentUnread ? { onRetry: () => void departments.refetch() } : undefined}',
    );
    // Opened, the figures show that failure with the table's retry, never a loading line forever.
    const opened = renderScreen({
      element: (
        <PurchaseRequestSummary
          filters={NO_FILTER}
          enabled
          unread={{ onRetry: () => undefined }}
          statuses={[]}
          onStatus={() => undefined}
          figuresOpen
          departments={[]}
        />
      ),
      route: '/administration/purchase-requests',
      path: '/administration/purchase-requests',
      keys: [VIEW],
      seed: [[purchaseRequestSummaryKey(NO_FILTER), SUMMARY]],
    });
    expect(failedFigures(opened)).toEqual([ar('common.error.title'), ar('common.retry')]);
    expect(opened).not.toContain('py-16');
    expect(text(opened)).not.toContain(ar('common.loading'));
    expect(opened).not.toContain('data-request-figures=');
  });

  it('folds a company department’s copies into one line, most first, and says each month in words', () => {
    const html = figures([[purchaseRequestSummaryKey(NO_FILTER), SUMMARY]]);
    const list = (kind: string): string[] => {
      const at = html.indexOf(`data-request-figures="${kind}"`);
      expect(at, kind).toBeGreaterThan(-1);
      const section = html.slice(at, html.indexOf('</section>', at));
      return [...section.matchAll(/<dt[^>]*>([^<]*)<\/dt><dd[^>]*>([^<]*)<\/dd>/gu)].map(
        (m) => `${m[1] as string}:${m[2] as string}`,
      );
    };
    // The two copies of «الشئون الإدارية» are one company department, named as the filter names it.
    expect(list('byDepartment')).toEqual(['الشئون الإدارية:8', 'نظم المعلومات:4']);
    expect(list('byMonth')).toEqual(['أكتوبر 2026:4', 'نوفمبر 2026:8']);
  });

  it('waits for the department names before it folds, and says so when they could not be read', () => {
    /** The departments' section: its loading line, its failure line, and the lines it lists. */
    const section = (html: string): { body: string; rows: number } => {
      const at = html.indexOf('data-request-figures="byDepartment"');
      expect(at, 'the departments’ section').toBeGreaterThan(-1);
      const body = html.slice(at, html.indexOf('</section>', at));
      return { body, rows: [...body.matchAll(/<dt[^>]*>/gu)].length };
    };
    const seeded = [[purchaseRequestSummaryKey(NO_FILTER), SUMMARY]] as const;
    // Still being read: the copies are never listed unfolded, each under its own copy's name.
    const reading = figures(seeded, [], 'reading');
    expect(text(section(reading).body)).toContain(ar('common.loading'));
    expect(section(reading).rows).toBe(0);
    expect(text(reading)).not.toContain('الإدارية ٢');
    // Could not be read: the failure line, why, and the names' own retry; still nothing unfolded.
    const failed = figures(seeded, [], 'failed');
    expect(failedFigures(section(failed).body)).toEqual([
      `${ar('common.error.title')} — ${errorMessage(undefined, 'ar')}`,
      ar('common.retry'),
    ]);
    expect(section(failed).rows).toBe(0);
    // The months need no names, so they are listed either way.
    for (const html of [reading, failed]) {
      expect(html).toContain('data-request-figures="byMonth"');
      expect(text(html)).toContain('نوفمبر 2026');
    }
    expect(SOURCE).toContain('departments={departments.data}');
    expect(SOURCE).toContain(
      '? { error: departments.error, onRetry: () => void departments.refetch() }',
    );
  });
});
