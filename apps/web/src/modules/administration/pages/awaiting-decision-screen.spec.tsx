// What awaits a decision «بانتظار القرار», proven against what it renders (P2 plan §9.2, §9.5): the
// register's board frame; titled under the module and the register, the register's crumb a link
// only for a reader who may open it; the six columns in order, each cell as the register writes
// it; the list asked with a page and nothing else, in the server's order — no filter, no sort, no
// search; a row opening its record, never a decision here; the plain empty sentence; a failed read.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { awaitingDecisionKey } from '../api/administration-keys';
import { ar, headings, pageOf, renderScreen, rowOf, text } from '../screen-fixtures';
import { requestRow } from '../purchase-request-fixtures';
import { AwaitingDecisionPage } from './AwaitingDecisionPage';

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
    element: <AwaitingDecisionPage />,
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
    expect(text(waiting[5] ?? '')).toBe('٢');
    const older = rowOf(html, 'PR-2026-000009');
    expect(text(older[2] ?? '')).toBe('—');
    expect(text(older[5] ?? '')).toBe('١٢');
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
    expect(SOURCE).toContain(
      'onRowClick={(request) => navigate(`/administration/purchase-requests/${request.id}`)}',
    );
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
