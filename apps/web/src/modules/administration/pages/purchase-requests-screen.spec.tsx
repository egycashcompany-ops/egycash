// The purchase-request register «طلبات الشراء», proven against what it renders (P2 plan §9.4,
// §9.5): the board frame and its header, the create offered to `.create` alone; the columns in
// order and what each cell says — a number left to right, an unnumbered draft «مسودة» on the page's
// side, the requester's name in its own direction, a day as itself; each status's pill; every
// filter narrowing the server's answer — several statuses, a company department sending every copy
// behind it, «Mine» sending the reader's own login, the Cairo days — and the list waiting, not
// guessing, while the department names load; the three empty sentences; a failed read; a row
// opening its record, never an act.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { type OrgUnitOptionDto } from '@ecms/contracts';
import { departmentNamesKey, purchaseRequestListKey } from '../api/administration-keys';
import { ar, headings, pageOf, renderScreen, rowOf, text } from '../screen-fixtures';
import { requestRow } from '../purchase-request-fixtures';
import { PurchaseRequestsPage } from './PurchaseRequestsPage';

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'PurchaseRequestsPage.tsx'), 'utf8');

const VIEW = 'administrationPurchaseRequest.view';
const CREATE = 'administrationPurchaseRequest.create';

/** The list's first page with no filter set, as the screen asks for it. */
const FIRST_PAGE = { page: 1, pageSize: 25, status: [], departmentIds: [] };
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
  it('wears the board frame, its table filling the rest — the module’s registers’ floor', () => {
    expect(SOURCE).toContain('<PageContainer fullHeight>');
    expect(SOURCE).toContain('<div className={BOARD_FRAME}>');
    expect(SOURCE).toContain('<div className={BOARD_TABLE_FILL}>');
    expect(SOURCE).not.toContain('BOARD_TABLE_FILL_LOW');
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
    // No awaiting-decision action before its page ships (P2.W2): no surface links nowhere.
    expect(SOURCE).not.toContain('awaiting-decision');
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
    expect(text(waiting[6] ?? '')).toBe('٢');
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
    expect(SOURCE).toContain('loading={isLoading || waitingForDepartments}');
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
    expect(html).toContain('min="2026-11-01" value="2026-11-30"');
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
    expect(SOURCE).toContain(
      "const REMEMBERED_FILTERS = ['q', 'status', 'dept', 'mine', 'from', 'to', 'size', 'sort'] as const;",
    );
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
});
