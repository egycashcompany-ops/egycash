// What awaits a decision «بانتظار القرار», proven against what it renders (P2 plan §9.2, §9.5): the
// register's board frame; titled under the module and the register, the register's crumb a link
// only for a reader who may open it; the six columns in order, each cell as the register writes
// it; the list asked with a page and nothing else, in the server's order — no filter, no sort, no
// search; a row opening its record, never a decision here; the plain empty sentence; a failed read.
// The purchase orders' (P4 plan §9.4; P4.W3) is the same page of the other document, with its own
// columns: the supplier, the total, the buyer, and since when it waits, in Cairo's days. The stock
// adjustments' (P5 plan §9.4; P5.W1b) is the third, with its store and its writer, and asks for its own
// list and no other's. The material requests' (P6 plan §9.4; P6.W1a) is the fourth: a purchase request's
// columns, with the store it asks of and since when it waits.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as RouterModule from 'react-router-dom';
import type * as LastPageModule from '../../../shared/lib/useBackToLastPage';
import type * as DataTableModule from '../../../shared/ui/DataTable';
import type * as PaginationModule from '../../../shared/ui/Pagination';
import type * as AdjustmentsQueriesModule from '../api/stock-adjustments-queries';
import { type MeDto } from '@ecms/contracts';
import { directoryKey } from '../../../platform/directory';
import { formatMoney, formatRelativeTime } from '../../../shared/lib/format';
import { useBackToLastPage } from '../../../shared/lib/useBackToLastPage';
import { DataTable } from '../../../shared/ui/DataTable';
import { Pagination } from '../../../shared/ui/Pagination';
import {
  awaitingDecisionKey,
  materialRequestsAwaitingDecisionKey,
  purchaseOrdersAwaitingDecisionKey,
  stockAdjustmentsAwaitingDecisionKey,
} from '../api/administration-keys';
import {
  ar,
  headings,
  pageOf,
  renderScreen,
  rowOf,
  text,
  withBranchChosen,
} from '../screen-fixtures';
import { materialAwaiting } from '../material-request-fixtures';
import { orderAwaiting } from '../purchase-order-fixtures';
import { requestRow } from '../purchase-request-fixtures';
import { adjustmentAwaiting } from '../stock-fixtures';
import { AwaitingDecisionPage } from './AwaitingDecisionPage';

const goTo = vi.hoisted(() =>
  vi.fn<(sp: URLSearchParams, options?: { replace: boolean }) => void>(),
);
const navigate = vi.hoisted(() => vi.fn<(to: string) => void>());
/** What the adjustments' list answers in place of what the cache holds: a retry watched. */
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
vi.mock('../../../shared/ui/DataTable', async (importOriginal) => {
  const actual = await importOriginal<typeof DataTableModule>();
  return { ...actual, DataTable: vi.fn(actual.DataTable) };
});
vi.mock('../../../shared/ui/Pagination', async (importOriginal) => {
  const actual = await importOriginal<typeof PaginationModule>();
  return { ...actual, Pagination: vi.fn(actual.Pagination) };
});
vi.mock('../api/stock-adjustments-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof AdjustmentsQueriesModule>();
  return {
    ...actual,
    useStockAdjustmentsAwaitingDecision: (
      params: Parameters<typeof actual.useStockAdjustmentsAwaitingDecision>[0],
    ) => ({ ...actual.useStockAdjustmentsAwaitingDecision(params), ...list.over }),
  };
});

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'AwaitingDecisionPage.tsx'), 'utf8');

const VIEW = 'administrationPurchaseRequest.view';
const APPROVE = 'administrationPurchaseRequest.approve';
const P = 'administration.purchaseRequests';

/** The list's first page, as the page asks for it: paging only. */
const FIRST_PAGE = { page: 1, pageSize: 25 };
const WAITING = requestRow();
const OLDER = requestRow({
  id: 'pr-0',
  number: 'PR-2026-000009',
  requesterName: 'منى حسن',
  departmentName: null,
  lineCount: 12,
});

const render = (
  keys: string[] = [APPROVE],
  path = '/administration/purchase-requests/awaiting-decision',
  seed: readonly (readonly [readonly unknown[], unknown])[] = [
    [awaitingDecisionKey(FIRST_PAGE), pageOf([OLDER, WAITING])],
  ],
  failing: readonly (readonly unknown[])[] = [],
): string =>
  renderScreen({
    element: <AwaitingDecisionPage of="request" />,
    route: '/administration/purchase-requests/awaiting-decision',
    path,
    keys,
    seed,
    failing,
  });

describe('what awaits a decision', () => {
  it('wears the register’s board frame, its table filling the rest', () => {
    expect(SOURCE).toContain('<PageContainer fullHeight>');
    expect(SOURCE).toContain('<div className={BOARD_FRAME}>');
    expect(SOURCE).toContain('<div className={BOARD_TABLE_FILL}>');
    expect(SOURCE).not.toContain('BOARD_TABLE_FILL_LOW');
    expect(SOURCE).toContain('stickyHead');
  });

  it('is titled as its list, under the module and the register — that crumb a link only for a `.view` holder', () => {
    const approver = render();
    expect(approver).toMatch(new RegExp(`<h1[^>]*>${ar(`${P}.awaiting.title`)}</h1>`, 'u'));
    expect(approver).toContain('href="/administration"');
    expect(approver).toContain(ar('administration.nav.purchaseRequests'));
    // The register opens under `.view`: an approver with the approve key alone is not sent there.
    expect(approver).not.toContain('href="/administration/purchase-requests"');
    expect(render([APPROVE, VIEW])).toContain('href="/administration/purchase-requests"');
    // No action: every decision is a dialog on the record.
    expect(SOURCE).not.toContain('actions=');
  });

  it('shows the six columns in order, each cell as the register writes it', () => {
    const html = render();
    expect(headings(html)).toEqual(
      ['number', 'requester', 'department', 'branch', 'submitted', 'lines'].map((column) =>
        ar(`${P}.columns.${column}`),
      ),
    );
    const waiting = rowOf(html, 'PR-2026-000014');
    expect(waiting[0]).toMatch(
      /<span class="[^"]*font-mono[^"]*" dir="ltr">PR-2026-000014<\/span>/u,
    );
    // A name stored in Arabic is isolated inside its cell, never turned on the cell itself.
    expect(waiting[1]).toBe('<span dir="auto">سمير عادل</span>');
    expect(text(waiting[2] ?? '')).toBe('الشئون الإدارية');
    expect(text(waiting[3] ?? '')).toBe('فرع القاهرة');
    expect(waiting[4]).toContain('whitespace-nowrap');
    expect(text(waiting[5] ?? '')).toBe('2');
    const older = rowOf(html, 'PR-2026-000009');
    expect(text(older[2] ?? '')).toBe('—');
    expect(text(older[5] ?? '')).toBe('12');
  });

  it('keeps the server’s order — the oldest submission first — and offers no filter, sort or search', () => {
    // An order no column gives, up or down — not the numbers, the names, the lines or the places.
    const page = [
      requestRow({ submittedAt: '2026-11-20T08:00:00.000Z' }),
      { ...OLDER, submittedAt: '2026-11-21T08:00:00.000Z' },
      requestRow({
        id: 'pr-3',
        number: 'PR-2026-000020',
        requesterName: 'أحمد علي',
        lineCount: 5,
        submittedAt: '2026-11-22T08:00:00.000Z',
      }),
    ];
    const html = render([APPROVE], undefined, [[awaitingDecisionKey(FIRST_PAGE), pageOf(page)]]);
    const at = ['PR-2026-000014', 'PR-2026-000009', 'PR-2026-000020'].map((n) => html.indexOf(n));
    expect(at[0]).toBeGreaterThan(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    for (const control of ['FilterBar', 'SearchInput', 'MultiSelect', 'sortable', 'onSortChange']) {
      expect(SOURCE, control).not.toContain(control);
    }
    expect(SOURCE).not.toMatch(/\.(sort|toSorted)\(/u);
    // The list takes `page` and `pageSize` only (P2.4 built): nothing else is sent.
    expect(SOURCE).toContain(
      'const params = useMemo(() => ({ page, pageSize }), [page, pageSize]);',
    );
  });

  it('pages through what it lists, its page in the address bar', () => {
    const second = render([APPROVE], '/administration/purchase-requests/awaiting-decision?page=2', [
      [awaitingDecisionKey({ page: 2, pageSize: 25 }), pageOf([OLDER], 30)],
    ]);
    expect(second).toContain('PR-2026-000009');
    expect(second).not.toContain('PR-2026-000014');
    expect(SOURCE).toContain('<Pagination');
  });

  it('opens a row’s record, where the reader decides — never a decision on the row', () => {
    expect(SOURCE).toContain('onRowClick={(row) => navigate(`${register.path}/${row.id}`)}');
    expect(SOURCE).toContain("path: '/administration/purchase-requests',");
    expect(SOURCE).toContain("path: '/administration/purchase-orders',");
    expect(SOURCE).toContain("path: '/administration/stock-adjustments',");
    expect(SOURCE).not.toContain('RowActions');
    expect(SOURCE).not.toContain('Dialog');
  });

  it('says nothing awaits a decision in the reader’s reach in a plain sentence', () => {
    const html = render([APPROVE], undefined, [[awaitingDecisionKey(FIRST_PAGE), pageOf([])]]);
    expect(text(html)).toContain(ar(`${P}.awaiting.empty`));
    expect(SOURCE).not.toContain('EmptyState');
  });

  it('shows a failed read as the shared error panel with its retry', () => {
    const html = render([APPROVE], undefined, [], [awaitingDecisionKey(FIRST_PAGE)]);
    expect(html).not.toContain('PR-2026-000014');
    expect(SOURCE).toContain('onRetry={() => void refetch()}');
    expect(html).toContain(ar('common.error.title'));
    expect(html).toContain(ar('common.retry'));
  });
});

describe('the purchase orders that await a decision (P4.W3)', () => {
  const O = 'administration.purchaseOrders';
  const O_VIEW = 'administrationPurchaseOrder.view';
  const O_APPROVE = 'administrationPurchaseOrder.approve';
  const PATH = '/administration/purchase-orders/awaiting-decision';
  const NOW = new Date('2026-12-20T09:00:00.000Z');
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
  /** The first submitted waits on a later step since yesterday, longer than the one after it waits. */
  const FIRST = orderAwaiting({ waitingSince: '2026-12-19T10:00:00.000Z' });
  const SECOND = orderAwaiting({
    id: 'po-2',
    number: 'PO-2026-000008',
    createdByUserId: null,
    finalTotal: 98_000,
    lineCount: 12,
    waitingSince: '2026-12-17T10:00:00.000Z',
  });

  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterAll(() => void vi.useRealTimers());

  const orders = (
    rows = [FIRST, SECOND],
    {
      keys = [O_APPROVE],
      me = {},
      path = PATH,
      failing = [],
    }: {
      keys?: string[];
      me?: Partial<MeDto>;
      path?: string;
      failing?: readonly (readonly unknown[])[];
    } = {},
  ): string =>
    renderScreen({
      element: <AwaitingDecisionPage of="order" />,
      route: PATH,
      path,
      keys,
      seed:
        failing.length > 0
          ? []
          : [[purchaseOrdersAwaitingDecisionKey(FIRST_PAGE), pageOf(rows)], BUYER],
      failing,
      me,
    });
  const column = (key: string): string => ar(`${O}.columns.${key}`);

  it('is titled as the requests’, under its own register — that crumb a link only for a `.view` holder', () => {
    const html = orders();
    expect(html).toMatch(new RegExp(`<h1[^>]*>${ar(`${P}.awaiting.title`)}</h1>`, 'u'));
    expect(html).toContain(ar('administration.nav.purchaseOrders'));
    expect(html).not.toContain(ar('administration.nav.purchaseRequests'));
    expect(html).not.toContain('href="/administration/purchase-orders"');
    // The requests' key opens the other register, never this one.
    expect(orders(undefined, { keys: [O_APPROVE, VIEW] })).not.toContain(
      'href="/administration/purchase-orders"',
    );
    expect(orders(undefined, { keys: [O_APPROVE, O_VIEW] })).toContain(
      'href="/administration/purchase-orders"',
    );
  });

  it('shows its columns in order, and the branch to whoever approves more than one branch’s', () => {
    const six = [
      column('number'),
      column('supplier'),
      column('finalTotal'),
      column('buyer'),
      ar(`${P}.columns.lines`),
      column('waiting'),
    ];
    const seven = [...six.slice(0, 2), column('branch'), ...six.slice(2)];
    // The company's approver, who holds no `.view` of the orders.
    expect(headings(orders())).toEqual(seven);
    expect(withBranchChosen(() => headings(orders()))).toEqual(six);
    const oneBranch = {
      permissions: { [O_APPROVE]: 'branch', [O_VIEW]: 'organization' },
      branchId: 'b-1',
      branchIds: ['b-1'],
    } as Partial<MeDto>;
    expect(headings(orders(undefined, { me: oneBranch }))).toEqual(six);
  });

  it('shows in each cell what it is, in its own direction', () => {
    const html = orders();
    const first = rowOf(html, 'PO-2026-000007');
    expect(first[0]).toMatch(/<span class="[^"]*font-mono[^"]*" dir="ltr">PO-2026-000007<\/span>/u);
    expect(first[1]).toBe('<span dir="auto">المورد الأول</span>');
    expect(text(first[2] ?? '')).toBe('فرع القاهرة');
    expect(text(first[3] ?? '')).toBe(formatMoney(FIRST.finalTotal, 'EGP', 'ar'));
    expect(first[4]).toBe('<span dir="auto">هبة سالم</span>');
    expect(text(first[5] ?? '')).toBe('2');
    const second = rowOf(html, 'PO-2026-000008');
    expect(text(second[3] ?? '')).toBe(formatMoney(98_000, 'EGP', 'ar'));
    expect(text(second[4] ?? '')).toBe('—');
    expect(text(second[5] ?? '')).toBe('12');
    expect(text(rowOf(orders([orderAwaiting({ number: null })]), 'المورد الأول')[0] ?? '')).toBe(
      '—',
    );
  });

  it('says since when each waits in Cairo’s days, and keeps the server’s order whatever that says', () => {
    const waits = (html: string, number: string): string => text(rowOf(html, number)[6] ?? '');
    const days = (count: number): string => formatRelativeTime(-count, 'day', 'ar');
    const html = orders();
    expect(waits(html, 'PO-2026-000007')).toBe(days(1));
    expect(waits(html, 'PO-2026-000008')).toBe(days(3));
    expect(html.indexOf('PO-2026-000007')).toBeLessThan(html.indexOf('PO-2026-000008'));
    const today = orders([
      orderAwaiting({ waitingSince: '2026-12-20T00:30:00.000Z' }),
      orderAwaiting({ id: 'po-3', number: 'PO-2026-000009', waitingSince: null }),
    ]);
    expect(waits(today, 'PO-2026-000007')).toBe(days(0));
    expect(waits(today, 'PO-2026-000009')).toBe('—');
    expect(new Set([days(0), days(1), days(3)]).size).toBe(3);
  });

  it('pages by its address, and says when there is none, or when it could not be read', () => {
    const second = renderScreen({
      element: <AwaitingDecisionPage of="order" />,
      route: PATH,
      path: `${PATH}?page=2`,
      keys: [O_APPROVE],
      seed: [
        [purchaseOrdersAwaitingDecisionKey({ page: 2, pageSize: 25 }), pageOf([SECOND], 30)],
        [purchaseOrdersAwaitingDecisionKey(FIRST_PAGE), pageOf([FIRST], 30)],
      ],
    });
    expect(second).toContain('PO-2026-000008');
    expect(second).not.toContain('PO-2026-000007');
    expect(text(orders([]))).toContain(ar(`${O}.awaiting.empty`));
    expect(text(orders([]))).not.toContain(ar(`${P}.awaiting.empty`));
    const failed = orders([], { failing: [purchaseOrdersAwaitingDecisionKey(FIRST_PAGE)] });
    expect(failed).toContain(ar('common.error.title'));
    expect(failed).toContain(ar('common.retry'));
  });
});

describe('the stock adjustments that await a decision (P5.W1b)', () => {
  const A = 'administration.stockAdjustments';
  const A_VIEW = 'administrationStockAdjustment.view';
  const A_APPROVE = 'administrationStockAdjustment.approve';
  const PATH = '/administration/stock-adjustments/awaiting-decision';
  const LIST = stockAdjustmentsAwaitingDecisionKey(FIRST_PAGE);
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
  /** The first submitted waits on a later step since yesterday, longer than the one after it waits. */
  const FIRST = adjustmentAwaiting({ waitingSince: '2026-12-19T10:00:00.000Z' });
  const SECOND = adjustmentAwaiting({
    id: 'adj-2',
    number: 'ADJ-2026-000002',
    createdByUserId: null,
    lineCount: 12,
    waitingSince: '2026-12-17T10:00:00.000Z',
  });

  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T09:00:00.000Z'));
  });
  afterAll(() => void vi.useRealTimers());

  const adjustments = (
    rows = [FIRST, SECOND],
    {
      keys = [A_APPROVE],
      me = {},
      path = PATH,
      seed = [[LIST, pageOf(rows)], KEEPER],
      failing = [],
    }: {
      keys?: string[];
      me?: Partial<MeDto>;
      path?: string;
      seed?: readonly (readonly [readonly unknown[], unknown])[];
      failing?: readonly (readonly unknown[])[];
    } = {},
  ): string =>
    renderScreen({
      element: <AwaitingDecisionPage of="adjustment" />,
      route: PATH,
      path,
      keys,
      seed,
      failing,
      me,
    });
  const column = (key: string): string => ar(`${A}.columns.${key}`);

  it('asks for the adjustments, and never lists another document’s', () => {
    const others = [
      [awaitingDecisionKey(FIRST_PAGE), pageOf([OLDER, WAITING])],
      [purchaseOrdersAwaitingDecisionKey(FIRST_PAGE), pageOf([orderAwaiting()])],
    ] as const;
    const html = adjustments([], { seed: [...others, [LIST, pageOf([FIRST])]] });
    expect(html).toContain('ADJ-2026-000001');
    expect(html).not.toMatch(/P[RO]-2026-/u);
    // Nor in place of its own while that is out.
    expect(adjustments([], { seed: others })).not.toMatch(/P[RO]-2026-/u);
  });

  it('is titled as the others, under its own register — that crumb a link only for a `.view` holder', () => {
    const html = adjustments();
    expect(html).toMatch(new RegExp(`<h1[^>]*>${ar(`${P}.awaiting.title`)}</h1>`, 'u'));
    expect(html).toContain(ar('administration.nav.stockAdjustments'));
    for (const other of ['purchaseRequests', 'purchaseOrders'])
      expect(html, other).not.toContain(ar(`administration.nav.${other}`));
    expect(html).not.toContain('href="/administration/stock-adjustments"');
    // The stock's own key opens the balances, never this register.
    expect(adjustments(undefined, { keys: [A_APPROVE, 'administrationStock.view'] })).not.toContain(
      'href="/administration/stock-adjustments"',
    );
    expect(adjustments(undefined, { keys: [A_APPROVE, A_VIEW] })).toContain(
      'href="/administration/stock-adjustments"',
    );
  });

  it('shows its columns in order, and the branch to whoever approves more than one branch’s', () => {
    const five = ['number', 'warehouse', 'writtenBy', 'lines', 'waiting'].map(column);
    const six = [...five.slice(0, 2), column('branch'), ...five.slice(2)];
    // The company's approver, who holds no `.view` of the adjustments.
    expect(headings(adjustments())).toEqual(six);
    expect(withBranchChosen(() => headings(adjustments()))).toEqual(five);
    const oneBranch = {
      permissions: {
        [A_APPROVE]: 'branch',
        [A_VIEW]: 'organization',
        'administrationPurchaseOrder.approve': 'organization',
      },
      branchId: 'b-1',
      branchIds: ['b-1'],
    } as Partial<MeDto>;
    expect(headings(adjustments(undefined, { me: oneBranch }))).toEqual(five);
  });

  it('shows in each cell what it is, in its own direction, and keeps the server’s order', () => {
    const html = adjustments();
    const first = rowOf(html, 'ADJ-2026-000001');
    expect(first[0]).toBe(
      '<span class="whitespace-nowrap font-mono text-xs" dir="ltr">ADJ-2026-000001</span>',
    );
    expect(first[1]).toContain('<span class="block">مخزن القاهرة الرئيسي</span>');
    expect(first[1]).toMatch(/<span dir="ltr" class="[^"]*font-mono[^"]*">CAI-01<\/span>/u);
    expect(text(first[2] ?? '')).toBe('فرع القاهرة');
    expect(first[3]).toBe('<span dir="auto">سامح منير</span>');
    expect(text(first[4] ?? '')).toBe('3');
    expect(text(first[5] ?? '')).toBe(formatRelativeTime(-1, 'day', 'ar'));
    const second = rowOf(html, 'ADJ-2026-000002');
    expect([3, 4, 5].map((cell) => text(second[cell] ?? ''))).toEqual([
      '—',
      '12',
      formatRelativeTime(-3, 'day', 'ar'),
    ]);
    expect(html.indexOf('ADJ-2026-000001')).toBeLessThan(html.indexOf('ADJ-2026-000002'));
    const unsaid = adjustments([adjustmentAwaiting({ number: null, waitingSince: null })]);
    const cells = rowOf(unsaid, 'CAI-01');
    expect([0, 5].map((cell) => text(cells[cell] ?? ''))).toEqual(['—', '—']);
  });

  it('pages by its address, and says when there is none, or when it could not be read', () => {
    const second = adjustments([], {
      path: `${PATH}?page=2`,
      seed: [
        [stockAdjustmentsAwaitingDecisionKey({ page: 2, pageSize: 25 }), pageOf([SECOND], 30)],
        [LIST, pageOf([FIRST], 30)],
      ],
    });
    expect(second).toContain('ADJ-2026-000002');
    expect(second).not.toContain('ADJ-2026-000001');
    const none = text(adjustments([]));
    expect(none).toContain(ar(`${A}.awaiting.empty`));
    expect(none).not.toContain(ar(`${P}.awaiting.empty`));
    const failed = adjustments([], { seed: [], failing: [LIST] });
    expect(failed).toContain(ar('common.error.title'));
    expect(failed).toContain(ar('common.retry'));
    expect(text(failed)).not.toContain(ar(`${A}.awaiting.empty`));
  });
});

describe('the material requests that await a decision (P6.W1a)', () => {
  const M = 'administration.materialRequests';
  const M_VIEW = 'administrationMaterialRequest.view';
  const M_APPROVE = 'administrationMaterialRequest.approve';
  const PATH = '/administration/material-requests/awaiting-decision';
  const LIST = materialRequestsAwaitingDecisionKey(FIRST_PAGE);
  /** The first submitted waits on a later step since yesterday, longer than the one after it waits. */
  const FIRST = materialAwaiting({ waitingSince: '2027-01-04T10:00:00.000Z' });
  const SECOND = materialAwaiting({
    id: 'mr-2',
    number: 'MR-2027-000002',
    requesterName: 'منى حسن',
    departmentName: null,
    lineCount: 12,
    waitingSince: '2027-01-02T10:00:00.000Z',
  });

  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-05T09:00:00.000Z'));
  });
  afterAll(() => void vi.useRealTimers());

  const materials = (
    rows = [FIRST, SECOND],
    {
      keys = [M_APPROVE],
      me = {},
      path = PATH,
      seed = [[LIST, pageOf(rows)]],
      failing = [],
    }: {
      keys?: string[];
      me?: Partial<MeDto>;
      path?: string;
      seed?: readonly (readonly [readonly unknown[], unknown])[];
      failing?: readonly (readonly unknown[])[];
    } = {},
  ): string =>
    renderScreen({
      element: <AwaitingDecisionPage of="material" />,
      route: PATH,
      path,
      keys,
      seed,
      failing,
      me,
    });

  it('asks for the material requests, and never lists another document’s', () => {
    const others = [
      [awaitingDecisionKey(FIRST_PAGE), pageOf([OLDER, WAITING])],
      [stockAdjustmentsAwaitingDecisionKey(FIRST_PAGE), pageOf([adjustmentAwaiting()])],
    ] as const;
    const html = materials([], { seed: [...others, [LIST, pageOf([FIRST])]] });
    expect(html).toContain('MR-2027-000001');
    expect(html).not.toMatch(/(PR|ADJ)-2026-/u);
    // Nor in place of its own while that is out.
    expect(materials([], { seed: others })).not.toMatch(/(PR|ADJ)-2026-/u);
  });

  it('is titled as the others, under its own register — that crumb a link only for a `.view` holder', () => {
    const html = materials();
    expect(html).toMatch(new RegExp(`<h1[^>]*>${ar(`${P}.awaiting.title`)}</h1>`, 'u'));
    expect(html).toContain(ar('administration.nav.materialRequests'));
    for (const other of ['purchaseRequests', 'purchaseOrders', 'stockAdjustments'])
      expect(html, other).not.toContain(ar(`administration.nav.${other}`));
    expect(html).not.toContain('href="/administration/material-requests"');
    // The purchase requests' key opens theirs, never this register.
    expect(materials(undefined, { keys: [M_APPROVE, VIEW] })).not.toContain(
      'href="/administration/material-requests"',
    );
    expect(materials(undefined, { keys: [M_APPROVE, M_VIEW] })).toContain(
      'href="/administration/material-requests"',
    );
  });

  it('shows its columns in order, and the branch to whoever approves more than one branch’s', () => {
    const adjustments = 'administration.stockAdjustments.columns';
    const six = [
      ar(`${P}.columns.number`),
      ar(`${P}.columns.requester`),
      ar(`${P}.columns.department`),
      ar(`${adjustments}.warehouse`),
      ar(`${P}.columns.lines`),
      ar(`${adjustments}.waiting`),
    ];
    const seven = [...six.slice(0, 4), ar(`${P}.columns.branch`), ...six.slice(4)];
    // The company's approver, who holds no `.view` of the requests.
    expect(headings(materials())).toEqual(seven);
    expect(withBranchChosen(() => headings(materials()))).toEqual(six);
    // A branch's approver, whatever their other grants reach.
    const oneBranch = {
      permissions: { [M_APPROVE]: 'branch', [M_VIEW]: 'organization', [APPROVE]: 'organization' },
      branchId: 'b-1',
      branchIds: ['b-1'],
    } as Partial<MeDto>;
    expect(headings(materials(undefined, { me: oneBranch }))).toEqual(six);
  });

  it('shows in each cell what it is, in its own direction, and keeps the server’s order', () => {
    const html = materials();
    const first = rowOf(html, 'MR-2027-000001');
    expect(first[0]).toBe(
      '<span class="whitespace-nowrap font-mono text-xs" dir="ltr">MR-2027-000001</span>',
    );
    expect(first[1]).toBe('<span dir="auto">سمير عادل</span>');
    expect(text(first[2] ?? '')).toBe('خدمة العملاء');
    expect(first[3]).toContain('<span class="block">مخزن القاهرة الرئيسي</span>');
    expect(first[3]).toMatch(/<span dir="ltr" class="[^"]*font-mono[^"]*">CAI-01<\/span>/u);
    expect(text(first[4] ?? '')).toBe('فرع القاهرة');
    expect(text(first[5] ?? '')).toBe('2');
    expect(text(first[6] ?? '')).toBe(formatRelativeTime(-1, 'day', 'ar'));
    const second = rowOf(html, 'MR-2027-000002');
    expect([1, 2, 5, 6].map((cell) => text(second[cell] ?? ''))).toEqual([
      'منى حسن',
      '—',
      '12',
      formatRelativeTime(-3, 'day', 'ar'),
    ]);
    expect(html.indexOf('MR-2027-000001')).toBeLessThan(html.indexOf('MR-2027-000002'));
    const unsaid = materials([materialAwaiting({ number: null, waitingSince: null })]);
    const cells = rowOf(unsaid, 'CAI-01');
    expect([0, 6].map((cell) => text(cells[cell] ?? ''))).toEqual(['—', '—']);
  });

  it('says when there is none, or when it could not be read', () => {
    const none = text(materials([]));
    expect(none).toContain(ar(`${M}.awaiting.empty`));
    expect(none).not.toContain(ar(`${P}.awaiting.empty`));
    const failed = materials([], { seed: [], failing: [LIST] });
    expect(failed).toContain(ar('common.error.title'));
    expect(failed).toContain(ar('common.retry'));
    expect(text(failed)).not.toContain(ar(`${M}.awaiting.empty`));
  });
});

describe('any of the four lists', () => {
  const LISTS = {
    request: {
      path: '/administration/purchase-requests',
      key: APPROVE,
      listKey: awaitingDecisionKey,
      row: WAITING,
    },
    order: {
      path: '/administration/purchase-orders',
      key: 'administrationPurchaseOrder.approve',
      listKey: purchaseOrdersAwaitingDecisionKey,
      row: orderAwaiting(),
    },
    adjustment: {
      path: '/administration/stock-adjustments',
      key: 'administrationStockAdjustment.approve',
      listKey: stockAdjustmentsAwaitingDecisionKey,
      row: adjustmentAwaiting(),
    },
    material: {
      path: '/administration/material-requests',
      key: 'administrationMaterialRequest.approve',
      listKey: materialRequestsAwaitingDecisionKey,
      row: materialAwaiting(),
    },
  } as const;
  const drawn = (of: keyof typeof LISTS, rows: unknown[] = [LISTS[of].row], total = 200): void => {
    const { path, key, listKey } = LISTS[of];
    renderScreen({
      element: <AwaitingDecisionPage of={of} />,
      route: `${path}/awaiting-decision`,
      path: `${path}/awaiting-decision?page=2&size=50`,
      keys: [key],
      seed: [[listKey({ page: 2, pageSize: 50 }), pageOf(rows, total)]],
    });
  };
  const address = (): string | undefined => goTo.mock.lastCall?.[0].toString();

  it.each(['request', 'order', 'adjustment', 'material'] as const)(
    'opens a row’s own record, and turns its pages in the address — %s',
    (of) => {
      drawn(of);
      const { path, row } = LISTS[of];
      vi.mocked(DataTable).mock.lastCall?.[0].onRowClick?.(row);
      expect(navigate).toHaveBeenLastCalledWith(`${path}/${row.id}`);
      const pager = vi.mocked(Pagination).mock.lastCall?.[0];
      pager?.onPageChange(3);
      expect(address()).toBe('page=3&size=50');
      // Pushed, so that Back undoes it.
      expect(goTo.mock.lastCall?.[1]).toBeUndefined();
      // Another size starts over: the page it was on may not be there.
      pager?.onPageSizeChange?.(100);
      expect(address()).toBe('size=100');
    },
  );

  it.each(['request', 'order', 'adjustment', 'material'] as const)(
    'goes back to the last page there is once its last row is decided — %s',
    (of) => {
      drawn(of, [], 50);
      const emptied = vi.mocked(useBackToLastPage).mock.lastCall?.[0];
      expect(emptied).toMatchObject({ page: 2, rows: 0, totalPages: 2, settled: true });
      // Replaced, or Back would lead to the emptied page again.
      emptied?.onPage(1);
      expect(address()).toBe('size=50');
      expect(goTo.mock.lastCall?.[1]).toEqual({ replace: true });
      emptied?.onPage(3);
      expect(address()).toBe('page=3&size=50');
      drawn(of);
      expect(vi.mocked(useBackToLastPage).mock.lastCall?.[0]).toMatchObject({ page: 2, rows: 1 });
    },
  );

  it('stays where the page shown is the one before it, or was not read', () => {
    for (const over of [
      { isPlaceholderData: true },
      { isError: true },
      { data: undefined },
      // An empty answer kept from before, read again now: more may wait there since.
      { isFetching: true },
    ]) {
      list.over = over;
      drawn('adjustment', []);
      expect(vi.mocked(useBackToLastPage).mock.lastCall?.[0].settled).toBe(false);
    }
    list.over = {};
  });

  it('waits, and never says that nothing does, while the page it goes back to is read', () => {
    const waiting = (rows: unknown[] | undefined, over: typeof list.over): boolean | undefined => {
      list.over = over;
      drawn('adjustment', rows);
      return vi.mocked(DataTable).mock.lastCall?.[0].loading;
    };
    expect(waiting([], { isPlaceholderData: true })).toBe(true);
    expect(waiting([], { isFetching: true })).toBe(true);
    expect(waiting(undefined, { isPlaceholderData: true })).toBe(false);
    expect(waiting([], {})).toBe(false);
    list.over = {};
  });

  it('is read again by the retry', () => {
    const refetch = vi.fn();
    list.over = { refetch };
    drawn('adjustment');
    list.over = {};
    vi.mocked(DataTable).mock.lastCall?.[0].onRetry?.();
    expect(refetch).toHaveBeenCalledOnce();
  });
});
