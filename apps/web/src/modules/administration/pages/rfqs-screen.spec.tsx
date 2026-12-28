// The register of the requests for quotation, proven against what it renders (P3 plan §9.4): the
// module's board frame under the sidebar row's title; no «new», only the way to what is still to be
// bought for whoever may read it; the nine columns in order, an RFQ without a number said in words
// and its response time on Cairo's clock; a search and several statuses sent to the server, kept
// across visits, and no sort; a row opening its record; and an empty register that points a creator
// to where a draft starts.
//
// The suite runs in node with no DOM, so nothing is pressed in a page: the controls are watched, and a
// case runs what a press on one would run and reads where it takes the address.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import type * as RouterModule from 'react-router-dom';
import type * as LastPageModule from '../../../shared/lib/useBackToLastPage';
import type * as DataTableModule from '../../../shared/ui/DataTable';
import type * as FilterBarModule from '../../../shared/ui/FilterBar';
import type * as MultiSelectModule from '../../../shared/ui/MultiSelect';
import type * as PaginationModule from '../../../shared/ui/Pagination';
import type * as SearchInputModule from '../../../shared/ui/SearchInput';
import type * as QueriesModule from '../api/rfqs-queries';
import { formatBusinessDateTime } from '../../../shared/lib/format';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { Pagination } from '../../../shared/ui/Pagination';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { rfqListKey } from '../api/administration-keys';
import { useRfqs } from '../api/rfqs-queries';
import { expectOwnAnswerFirst, expectWayBack } from '../last-page-fixtures';
import { rfqRow } from '../rfq-fixtures';
import { ar, headings, pageOf, renderScreen, rowOf, text } from '../screen-fixtures';
import { RfqsPage } from './RfqsPage';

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
vi.mock('../api/rfqs-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof QueriesModule>();
  return { ...actual, useRfqs: vi.fn(actual.useRfqs) };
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

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'RfqsPage.tsx'), 'utf8');

const VIEW = 'administrationRfq.view';
const CREATE = 'administrationRfq.create';
const PR_VIEW = 'administrationPurchaseRequest.view';
const P = 'administration.rfqs';

const FIRST_PAGE = { page: 1, pageSize: 25 };
const ISSUED = rfqRow();
const DRAFT = rfqRow({
  id: 'rfq-2',
  number: null,
  status: 'draft',
  subject: null,
  responseDueAt: null,
  lineCount: 0,
  supplierCount: 0,
  issuedAt: null,
});
const CANCELLED = rfqRow({
  id: 'rfq-3',
  number: null,
  status: 'cancelled',
  subject: 'أُلغيت مسودته',
  issuedAt: null,
});

const render = (
  keys: string[] = [VIEW],
  path = '/administration/rfqs',
  seed: readonly (readonly [readonly unknown[], unknown])[] = [
    [rfqListKey(FIRST_PAGE), pageOf([ISSUED, DRAFT, CANCELLED])],
  ],
  failing: readonly (readonly unknown[])[] = [],
): string =>
  renderScreen({
    element: <RfqsPage />,
    route: '/administration/rfqs',
    path,
    keys,
    seed,
    failing,
  });

describe('the register of requests for quotation', () => {
  it('wears the module’s board frame, titled as its sidebar row', () => {
    const html = render();
    expect(html).toMatch(new RegExp(`<h1[^>]*>${ar('administration.nav.rfqs')}</h1>`, 'u'));
    expect(html).toContain('href="/administration"');
    expect(SOURCE).toContain('<PageContainer fullHeight>');
    expect(SOURCE).toContain('<div className={BOARD_FRAME}>');
    expect(SOURCE).toContain('<div className={BOARD_TABLE_FILL}>');
    expect(SOURCE).toContain('stickyHead');
  });

  it('offers no «new», and opens what is still to be bought for whoever may read it', () => {
    const queue = ar('administration.purchaseRequests.sourcing.title');
    expect(render([VIEW, CREATE])).not.toContain(`>${queue}</button>`);
    expect(render([VIEW, PR_VIEW])).toContain(queue);
    expect(render([VIEW, CREATE, PR_VIEW])).not.toContain(ar(`${P}.create`));
    expect(SOURCE).toContain("navigate('/administration/purchase-requests/awaiting-sourcing')");
    expect(SOURCE).not.toContain('rfqs/new');
  });

  it('shows the nine columns in order, and what each cell says', () => {
    const html = render();
    expect(headings(html)).toEqual(
      [
        'number',
        'status',
        'subject',
        'branch',
        'responseDue',
        'lines',
        'suppliers',
        'created',
        'issued',
      ].map((column) => ar(`${P}.columns.${column}`)),
    );
    const issued = rowOf(html, 'RFQ-2026-000007');
    expect(issued[0]).toMatch(
      /<span class="[^"]*font-mono[^"]*" dir="ltr">RFQ-2026-000007<\/span>/u,
    );
    expect(text(issued[1] ?? '')).toBe(ar(`${P}.status.issued`));
    expect(issued[2]).toBe('<span dir="auto">توريد ورق تصوير وأقلام</span>');
    expect(text(issued[3] ?? '')).toBe('فرع القاهرة');
    expect(text(issued[5] ?? '')).toBe('2');
    expect(issued[8]).toContain('whitespace-nowrap');
  });

  it('says an RFQ without a number in words, a draft from one cancelled as a draft', () => {
    const html = render();
    const draft = rowOf(html, ar(`${P}.unnumbered`));
    expect(draft[0]).not.toContain('dir="ltr"');
    // Nothing set is a dash; nothing on it yet is 0.
    expect([2, 4, 8].map((cell) => text(draft[cell] ?? ''))).toEqual(['—', '—', '—']);
    expect([5, 6].map((cell) => text(draft[cell] ?? ''))).toEqual(['0', '0']);
    const cancelled = rowOf(html, 'أُلغيت مسودته');
    expect(text(cancelled[0] ?? '')).toBe(ar(`${P}.noNumber`));
    expect(text(cancelled[1] ?? '')).toBe(ar(`${P}.status.cancelled`));
  });

  it('reads the response time on Cairo’s clock, whatever clock the browser keeps', () => {
    const zone = process.env.TZ;
    process.env.TZ = 'America/New_York';
    try {
      const due = text(rowOf(render(), 'RFQ-2026-000007')[4] ?? '');
      expect(due).toBe(formatBusinessDateTime('2026-12-20T10:00:00.000Z', 'ar'));
      expect(due).toContain('12:00');
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });
});

describe('its filters', () => {
  it('send the search and several statuses, and drop from the address what is no status', () => {
    const html = render([VIEW], '/administration/rfqs?q=RFQ-2026&status=issued,nonsense,draft', [
      [rfqListKey({ ...FIRST_PAGE, search: 'RFQ-2026', status: 'issued,draft' }), pageOf([ISSUED])],
    ]);
    expect(html).toContain('RFQ-2026-000007');
    expect(html).toContain('value="RFQ-2026"');
    expect(html).toContain(`placeholder="${ar(`${P}.searchPlaceholder`)}"`);
  });

  it('are kept across visits by one constant, the page never', () => {
    expect(SOURCE).toContain("const REMEMBERED_FILTERS = ['q', 'status', 'size'] as const;");
    expect(SOURCE).toContain('useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);');
  });

  it('each change the address, from its first page again, and a page or its size alone', () => {
    goTo.mockClear();
    render([VIEW], '/administration/rfqs?q=RFQ&status=issued&page=2&size=50', [
      [
        rfqListKey({ page: 2, pageSize: 50, search: 'RFQ', status: 'issued' }),
        pageOf([ISSUED], 120),
      ],
    ]);
    const states = vi.mocked(MultiSelect).mock.lastCall?.[0];
    expect(states?.value).toEqual(['issued']);
    const search = vi.mocked(SearchInput).mock.lastCall?.[0];
    const pages = vi.mocked(Pagination).mock.lastCall?.[0];
    for (const [change, address] of [
      [() => search?.onChange('ورق'), 'q=ورق&status=issued&size=50'],
      [() => search?.onChange(''), 'status=issued&size=50'],
      [() => states?.onChange(['issued', 'draft']), 'q=RFQ&status=issued,draft&size=50'],
      [() => states?.onChange([]), 'q=RFQ&size=50'],
      [() => vi.mocked(FilterBar).mock.lastCall?.[0].onClear?.(), 'size=50'],
      [() => pages?.onPageChange(3), 'q=RFQ&status=issued&page=3&size=50'],
      [() => pages?.onPageSizeChange?.(100), 'q=RFQ&status=issued&size=100'],
    ] as const) {
      change();
      expect(decodeURIComponent(String(goTo.mock.lastCall?.[0]))).toBe(address);
    }
    expect(goTo).toHaveBeenCalledTimes(7);
  });

  it('offer no sort: the list answers in one order, the newest first', () => {
    expect(SOURCE).not.toMatch(/sortable|onSortChange|sortBy/u);
  });
});

describe('a row, an empty register and a failed read', () => {
  it('opens the RFQ’s record', () => {
    expect(SOURCE).toContain('onRowClick={(rfq) => navigate(`/administration/rfqs/${rfq.id}`)}');
  });

  it('points a creator to where a draft starts, and tells anyone else there are none', () => {
    const none: readonly (readonly [readonly unknown[], unknown])[] = [
      [rfqListKey(FIRST_PAGE), pageOf([])],
    ];
    const empty = (keys: string[]): string => text(render(keys, undefined, none));
    expect(empty([VIEW, CREATE, PR_VIEW])).toContain(ar(`${P}.empty.noneCreate`));
    // One key without the other cannot start a draft: it is not sent to a page it cannot use.
    for (const keys of [[VIEW], [VIEW, CREATE], [VIEW, PR_VIEW]]) {
      expect(empty(keys)).toContain(ar(`${P}.empty.none`));
      expect(empty(keys)).not.toContain(ar(`${P}.empty.noneCreate`));
    }
    const filtered = render([VIEW, CREATE, PR_VIEW], '/administration/rfqs?status=awarded', [
      [rfqListKey({ ...FIRST_PAGE, status: 'awarded' }), pageOf([])],
    ]);
    expect(text(filtered)).toContain(ar(`${P}.empty.filtered`));
  });

  it('says a failed read in the table, with a retry', () => {
    expect(render([VIEW], undefined, [], [rfqListKey(FIRST_PAGE)])).toContain(ar('common.retry'));
    expect(SOURCE).toContain('onRetry={() => void refetch()}');
    // While the first read is out, the register is not said to be empty.
    expect(text(render([VIEW], undefined, []))).not.toContain(ar(`${P}.empty.none`));
  });

  it('goes back to the last page there is from one past it, replaced in the address', () => {
    expectWayBack({
      read: vi.mocked(useRfqs),
      draw: (query) => render([VIEW], `/administration/rfqs${query}`, []),
      kept: 'status=draft',
      goTo,
    });
  });

  it('stays there, and calls no register empty, only once this page’s own answer is in', () => {
    expectOwnAnswerFirst({
      read: vi.mocked(useRfqs),
      draw: (page) => render([VIEW], `/administration/rfqs?page=${page}`, []),
      row: DRAFT,
    });
  });
});
