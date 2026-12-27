// What is still to be bought «بانتظار الشراء», proven against what it renders (P3 plan §7.7, §9.4): the
// module's board frame; one row per line under a line that names its request, in the server's order,
// with no filter, sort or search; what is left to buy and the RFQs that cite it; ticks for whoever
// may create an RFQ, and why a create is held back — another branch chosen in the top bar, said
// before anything is ticked, or too many lines; and what a create says once it lands, is refused,
// meets no answer, or answers a reader who may not read it.
//
// The suite runs in node with no DOM, so nothing is ticked in a page. React's `useState` is replaced
// by one that keeps the selection in `state.ticked`, and the create button is watched, so that a case
// runs what its press would run and reads the ticks it left.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as RouterModule from 'react-router-dom';
import type * as LastPageModule from '../../../shared/lib/useBackToLastPage';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as DataTableModule from '../../../shared/ui/DataTable';
import type * as PaginationModule from '../../../shared/ui/Pagination';
import type * as QueriesModule from '../api/purchase-requests-queries';
import type * as rfqsApi from '../api/rfqs-api';
import {
  ErrorCodes,
  type AdministrationPurchaseRequestAwaitingSourcingDto,
  type AdministrationPurchaseRequestLineRfqDto,
  type Locale,
} from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { ApiError, setActiveBranch, unansweredAs } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { Pagination } from '../../../shared/ui/Pagination';
import { toast } from '../../../shared/ui/toast/toast-store';
import { isolatedLabel } from '../components/PurchaseRequestAttachments';
import { awaitingSourcingKey } from '../api/administration-keys';
import { usePurchaseRequestsAwaitingSourcing } from '../api/purchase-requests-queries';
import { createRfq } from '../api/rfqs-api';
import { expectOwnAnswerFirst, expectWayBack } from '../last-page-fixtures';
import { addQueueLines } from '../lib/rfq-form';
import { queueLine, queueRequest, rfqDraft } from '../rfq-fixtures';
import { ar, headings, pageOf, renderScreen, rowOf, text } from '../screen-fixtures';
import { AwaitingSourcingPage, sayCreateRefused, sayCreated } from './AwaitingSourcingPage';

const state = vi.hoisted(() => ({ ticked: [] as string[] }));
const page = vi.hoisted(() => ({
  navigate: vi.fn(),
  /** Where a change of page or of its size takes the address. */
  goTo: vi.fn<(sp: URLSearchParams, options?: { replace: boolean }) => void>(),
  /** The presses of the create and of what clears the ticks, as the last drawing drew them. */
  create: null as (() => void) | null,
  clear: null as (() => void) | null,
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useState: (initial: unknown) =>
      typeof initial === 'function' && String(initial).includes('new Set()')
        ? [
            new Set(state.ticked),
            (change: Set<string> | ((held: Set<string>) => Set<string>)) => {
              state.ticked = [
                ...(typeof change === 'function' ? change(new Set(state.ticked)) : change),
              ];
            },
          ]
        : actual.useState(initial),
  };
});
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof RouterModule>();
  return {
    ...actual,
    useNavigate: () => page.navigate,
    useSearchParams: () => [actual.useSearchParams()[0], page.goTo],
  };
});
vi.mock('../../../shared/lib/useBackToLastPage', async (importOriginal) => {
  const actual = await importOriginal<typeof LastPageModule>();
  return { ...actual, useBackToLastPage: vi.fn(actual.useBackToLastPage) };
});
vi.mock('../api/purchase-requests-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof QueriesModule>();
  return {
    ...actual,
    usePurchaseRequestsAwaitingSourcing: vi.fn(actual.usePurchaseRequestsAwaitingSourcing),
  };
});
vi.mock('../../../shared/ui/DataTable', async (importOriginal) => {
  const actual = await importOriginal<typeof DataTableModule>();
  return { ...actual, DataTable: vi.fn(actual.DataTable) };
});
vi.mock('../../../shared/ui/Pagination', async (importOriginal) => {
  const actual = await importOriginal<typeof PaginationModule>();
  return { ...actual, Pagination: vi.fn(actual.Pagination) };
});
vi.mock('../../../shared/ui/Button', async (importOriginal) => {
  const actual = await importOriginal<typeof ButtonModule>();
  return {
    ...actual,
    Button: (props: Parameters<typeof actual.Button>[0]) => {
      if ('data-rfq-create' in props) page.create = props.onClick as () => void;
      if (props.children === ar('bulk.clear')) page.clear = props.onClick as () => void;
      return actual.Button(props);
    },
  };
});
vi.mock('../api/rfqs-api', async (importOriginal) => {
  const actual = await importOriginal<typeof rfqsApi>();
  return { ...actual, createRfq: vi.fn(actual.createRfq) };
});

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'AwaitingSourcingPage.tsx'), 'utf8');

const VIEW = 'administrationPurchaseRequest.view';
const CREATE = 'administrationRfq.create';
const RFQ_VIEW = 'administrationRfq.view';
const P = 'administration.purchaseRequests';
const Q = 'administration.rfqs';

const FIRST_PAGE = { page: 1, pageSize: 50 };
const PAPER = '6500000000000000000000a1';
const PENS = '6500000000000000000000a2';
const INK = '6500000000000000000000a3';

const OLDEST = queueRequest({
  id: '6500000000000000000000c9',
  number: 'PR-2026-000031',
  requesterName: 'منى حسن',
  departmentName: null,
  neededBy: null,
  lines: [
    queueLine({
      lineId: INK,
      itemCode: 'ITM-00050',
      itemName: { ar: 'حبر طابعة', en: 'Printer ink' },
      unitName: null,
      notes: 'أسود',
      sourceableQty: 1250,
    }),
  ],
});
const NEWER = queueRequest({
  lines: [
    queueLine({
      rfqs: [
        { rfqId: 'r-1', number: 'RFQ-2026-000004', status: 'issued', awarded: false, order: null },
      ],
    }),
    queueLine({ lineId: PENS, itemId: 'b2', itemCode: 'ITM-00002' }),
  ],
});

const render = (
  keys: string[] = [VIEW],
  {
    path = '/administration/purchase-requests/awaiting-sourcing',
    requests = [OLDEST, NEWER],
    seed = [[awaitingSourcingKey(FIRST_PAGE), pageOf(requests)]],
    failing = [],
    branchId = 'b-1',
  }: {
    path?: string;
    requests?: AdministrationPurchaseRequestAwaitingSourcingDto[];
    seed?: readonly (readonly [readonly unknown[], unknown])[];
    failing?: readonly (readonly unknown[])[];
    /** The reader's own branch. */
    branchId?: string | null;
  } = {},
): string =>
  renderScreen({
    element: <AwaitingSourcingPage />,
    route: '/administration/purchase-requests/awaiting-sourcing',
    path,
    keys,
    seed,
    failing,
    me: { branchId },
  });

/** The create button's opening tag, when the bar is drawn. */
const createButton = (html: string): string =>
  /<button[^>]*data-rfq-create[^>]*>/u.exec(html)?.[0] ?? '';

beforeEach(() => {
  state.ticked = [];
});
afterEach(() => setActiveBranch(null));

describe('what is still to be bought', () => {
  it('wears the module’s board frame, under the requests’ register', () => {
    const html = render();
    expect(html).toMatch(new RegExp(`<h1[^>]*>${ar(`${P}.sourcing.title`)}</h1>`, 'u'));
    expect(html).toContain('href="/administration"');
    expect(html).toContain('href="/administration/purchase-requests"');
    expect(SOURCE).toContain('<PageContainer fullHeight>');
    expect(SOURCE).toContain('<div className={BOARD_FRAME}>');
    expect(SOURCE).toContain('stickyHead');
    expect(SOURCE).not.toContain('actions=');
  });

  it('shows the six columns, each line under them as its request wrote it', () => {
    const html = render([VIEW, RFQ_VIEW]);
    expect(headings(html)).toEqual([
      ar(`${P}.lines.itemCode`),
      ar(`${P}.lines.item`),
      ar(`${P}.lines.unit`),
      ar(`${P}.sourcing.stillToBuy`),
      ar(`${P}.lines.notes`),
      ar(`${Q}.columns.citations`),
    ]);
    const ink = rowOf(html, 'ITM-00050');
    expect(ink.map(text)).toEqual(['ITM-00050', 'حبر طابعة', '—', '1,250', 'أسود', '—']);
    // The RFQ that cites a line stands beside it, and opens for its reader.
    const paper = rowOf(html, 'ITM-00001');
    expect(paper[5]).toContain('href="/administration/rfqs/r-1"');
    expect(rowOf(render(), 'ITM-00001')[5]).not.toContain('<a ');
  });

  it('says beside a line’s RFQ which order holds it, by number and with no link (P4.W1)', () => {
    const cited = (order: AdministrationPurchaseRequestLineRfqDto['order']): string =>
      rowOf(
        render([VIEW, RFQ_VIEW], {
          requests: [
            queueRequest({
              lines: [
                queueLine({
                  rfqs: [
                    {
                      rfqId: 'r-1',
                      number: 'RFQ-2026-000004',
                      status: 'awarded',
                      awarded: true,
                      order,
                    },
                  ],
                }),
              ],
            }),
          ],
        }),
        'ITM-00001',
      )[5] ?? '';
    const ordered = cited({ state: 'ordered', number: 'PO-2026-000007' });
    expect(text(ordered)).toContain(`${ar(`${P}.sourcing.order.orderedBy`)} PO-2026-000007`);
    expect(ordered).not.toContain('/administration/purchase-orders');
    expect(cited(null)).not.toContain('data-line-order');
  });

  it('heads each request’s lines with its number, linked, who asked, where, and by when', () => {
    const html = render();
    const groups = [...html.matchAll(/<tr[^>]*data-row-group="([^"]+)"[^>]*>([\s\S]*?)<\/tr>/gu)];
    expect(groups.map((group) => group[1])).toEqual([OLDEST.id, NEWER.id]);
    const [oldest, newer] = groups.map((group) => group[2] ?? '');
    // No department and no day: neither is there, and no dash stands for them.
    expect(text(oldest ?? '')).toBe('PR-2026-000031منى حسنفرع القاهرة1');
    expect(oldest).toContain(`href="/administration/purchase-requests/${OLDEST.id}"`);
    expect(oldest).toContain('<span dir="auto">منى حسن</span>');
    expect(text(newer ?? '')).toContain(`${ar(`${P}.columns.neededBy`)}:`);
    expect(text(newer ?? '')).toMatch(/2$/u);
    // Kept within a phone's screen: the table pins it to the start edge.
    expect(oldest).toContain('max-w-[calc(100vw-8rem)]');
  });

  it('keeps the server’s order and sends a page and its size alone, fifty requests a page', () => {
    // An order no column gives: the oldest approval first.
    const html = render();
    expect(html.indexOf('ITM-00050')).toBeLessThan(html.indexOf('ITM-00001'));
    for (const control of ['FilterBar', 'SearchInput', 'MultiSelect', 'sortable', 'onSortChange']) {
      expect(SOURCE, control).not.toContain(control);
    }
    expect(SOURCE).not.toMatch(/\.(sort|toSorted)\(/u);
    expect(SOURCE).toContain(
      'const params = useMemo(() => ({ page, pageSize }), [page, pageSize]);',
    );
    const second = render([VIEW], {
      path: '/administration/purchase-requests/awaiting-sourcing?page=2&size=100',
      seed: [[awaitingSourcingKey({ page: 2, pageSize: 100 }), pageOf([NEWER], 130)]],
    });
    expect(second).toContain('PR-2026-000014');
    // Another page keeps its size, and another size starts from the first page.
    const pages = vi.mocked(Pagination).mock.lastCall?.[0];
    pages?.onPageChange(1);
    pages?.onPageSizeChange?.(50);
    expect(page.goTo.mock.calls.map(([sp]) => String(sp))).toEqual(['page=1&size=100', 'size=50']);
  });

  it('opens nothing from a row, which is a line and not a record', () => {
    expect(SOURCE).not.toContain('onRowClick');
  });

  it('says nothing is left to buy in a plain sentence, and a failed read with a retry', () => {
    expect(text(render([VIEW], { requests: [] }))).toContain(ar(`${P}.sourcing.empty`));
    const failed = render([VIEW], { seed: [], failing: [awaitingSourcingKey(FIRST_PAGE)] });
    expect(failed).toContain(ar('common.retry'));
    expect(SOURCE).toContain('onRetry={() => void refetch()}');
    // While the first read is out, the queue is not said to be empty.
    expect(text(render([VIEW], { seed: [] }))).not.toContain(ar(`${P}.sourcing.empty`));
  });

  it('goes back to the last page there is once nothing of its last request is left to buy', () => {
    expectWayBack({
      read: vi.mocked(usePurchaseRequestsAwaitingSourcing),
      draw: (query) =>
        render([VIEW], { path: `/administration/purchase-requests/awaiting-sourcing${query}` }),
      kept: 'size=25',
      goTo: page.goTo,
    });
  });

  it('stays there, and calls no queue empty, only once this page’s own answer is in', () => {
    expectOwnAnswerFirst({
      read: vi.mocked(usePurchaseRequestsAwaitingSourcing),
      draw: (at) =>
        render([VIEW], { path: `/administration/purchase-requests/awaiting-sourcing?page=${at}` }),
      // Of two lines: the queue is paged by the request, as the server counts it.
      row: NEWER,
    });
  });
});

describe('making a draft of the ticked lines', () => {
  it('gives ticks to whoever may create an RFQ, and to nobody else', () => {
    expect(render([VIEW])).not.toContain('type="checkbox"');
    // One a line, and the head's «select all».
    expect(render([VIEW, CREATE]).match(/type="checkbox"/gu)).toHaveLength(4);
    expect(createButton(render([VIEW, CREATE]))).toBe('');
  });

  it('offers the create once lines are ticked, across the requests shown', () => {
    state.ticked = [INK, PAPER];
    const html = render([VIEW, CREATE]);
    expect(html).toContain(ar('bulk.selected', { n: 2 }));
    expect(html).toContain(ar(`${Q}.create`));
    expect(createButton(html)).not.toContain('disabled=""');
    expect(html).not.toContain('role="note"');
    // One create at a time, and the ticks go on the reader's word.
    expect(SOURCE).toContain('loading={create.isPending}');
    page.clear?.();
    expect(state.ticked).toEqual([]);
  });

  it('holds it back at more than a hundred lines, and says so', () => {
    const lines = Array.from({ length: 101 }, (_, i) => queueLine({ lineId: `l-${String(i)}` }));
    const requests = [queueRequest({ lines })];
    state.ticked = lines.slice(0, 100).map((line) => line.lineId);
    expect(createButton(render([VIEW, CREATE], { requests }))).not.toContain('disabled=""');
    state.ticked = lines.map((line) => line.lineId);
    const over = render([VIEW, CREATE], { requests });
    expect(createButton(over)).toContain('disabled=""');
    expect(over).toContain(ar(`${Q}.sourcesFull`));
  });
});

describe('another branch chosen in the top bar', () => {
  const why = ar(`${Q}.refusals.branchOutOfReach`);
  const said = (html: string): number => html.split(why).length - 1;

  it('holds the create back, said before anything is ticked and never twice', () => {
    setActiveBranch('b-2');
    expect(said(render([VIEW, CREATE]))).toBe(1);
    state.ticked = [INK];
    const ticked = render([VIEW, CREATE]);
    expect(said(ticked)).toBe(1);
    expect(createButton(ticked)).toContain('disabled=""');
    // Beside the button it holds back, not above the table any more.
    expect(ticked.indexOf(why)).toBeGreaterThan(ticked.indexOf('data-rfq-create'));
    // Nobody who could not create anyway is told so.
    state.ticked = [];
    expect(said(render([VIEW]))).toBe(0);
  });

  it('holds nothing back on the reader’s own, on every branch, or with no home branch', () => {
    state.ticked = [INK];
    for (const [active, branchId] of [
      ['b-1', 'b-1'],
      [null, 'b-1'],
      ['b-2', null],
    ] as const) {
      setActiveBranch(active);
      const html = render([VIEW, CREATE], { branchId });
      expect(said(html), `${String(active)} · ${String(branchId)}`).toBe(0);
      expect(createButton(html)).not.toContain('disabled=""');
    }
  });
});

describe('what a create says', () => {
  const t =
    (locale: Locale) =>
    (key: string, params?: Record<string, string | number>): string =>
      translate(locale, key, params);
  const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
  const error = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
  const warning = vi.spyOn(toast, 'warning').mockImplementation(() => 'toast');
  beforeEach(() => {
    success.mockClear();
    error.mockClear();
    warning.mockClear();
  });

  it('opens the draft in its editor for whoever may edit it, else its record', () => {
    expect(sayCreated(rfqDraft(), true, t('ar'))).toBe('/administration/rfqs/rfq-1/edit');
    expect(sayCreated(rfqDraft(), false, t('ar'))).toBe('/administration/rfqs/rfq-1');
    expect(success).toHaveBeenLastCalledWith(ar(`${Q}.created`));
  });

  it('says it was saved and why nothing opens, to a reader who may not read it', () => {
    expect(sayCreated(undefined, true, t('ar'))).toBeNull();
    expect(success).toHaveBeenCalledWith(ar(`${Q}.created`), ar(`${Q}.createdUnread`));
  });

  it('never calls a create whose answer was lost «not created»: it may have been', async () => {
    const met = async (onLine: boolean): Promise<unknown> => {
      vi.stubGlobal('navigator', { onLine });
      vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
      try {
        return await createRfq({ lines: [] }).catch((failure: unknown) => failure);
      } finally {
        vi.unstubAllGlobals();
      }
    };
    const lost = await met(true);
    expect(unansweredAs(lost)).toBe('outcomeUnknown');
    for (const locale of ['ar', 'en'] as const) {
      sayCreateRefused(lost, [], locale, t(locale));
      expect(warning).toHaveBeenLastCalledWith(
        translate(locale, `${Q}.createUnanswered`),
        errorMessage(lost, locale),
      );
    }
    expect(error).not.toHaveBeenCalled();
    // One that never left made nothing, and says so.
    const kept = await met(false);
    sayCreateRefused(kept, [], 'ar', t('ar'));
    expect(error).toHaveBeenLastCalledWith(ar(`${Q}.createFailed`), errorMessage(kept, 'ar'));
    expect(warning).toHaveBeenCalledTimes(2);
  });

  it('names a refused line by its item, whose number the reader never saw', () => {
    const sent = addQueueLines(
      [],
      [
        { request: OLDEST, line: OLDEST.lines[0] ?? queueLine() },
        { request: NEWER, line: NEWER.lines[0] ?? queueLine() },
      ],
      () => 'k',
    );
    const refused = new ApiError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 'x', 422, [
      { field: 'lines.1.sources.0', code: 'notSourceable', message: 'x' },
    ]);
    for (const [locale, item] of [
      ['ar', 'ورق تصوير'],
      ['en', 'Copy paper'],
    ] as const) {
      sayCreateRefused(refused, sent, locale, t(locale));
      expect(error).toHaveBeenLastCalledWith(
        translate(locale, `${Q}.createFailed`),
        translate(locale, `${Q}.refusals.onItem`, {
          item: isolatedLabel(item),
          words: translate(locale, `${Q}.refusals.notSourceable`),
        }),
      );
    }
  });
});

describe('a press on the create', () => {
  const create = vi.mocked(createRfq);
  const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
  const error = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
  beforeEach(() => {
    create.mockReset();
    page.navigate.mockClear();
    success.mockClear();
    error.mockClear();
    // Ticked in another order than the page's.
    state.ticked = [PENS, INK];
  });

  it('sends the ticked lines in the order shown, then opens the draft with the ticks gone', async () => {
    for (const [keys, path] of [
      [[VIEW, CREATE, 'administrationRfq.edit'], '/administration/rfqs/rfq-1/edit'],
      [[VIEW, CREATE], '/administration/rfqs/rfq-1'],
    ] as const) {
      create.mockResolvedValue(rfqDraft());
      page.navigate.mockClear();
      state.ticked = [PENS, INK];
      render([...keys]);
      page.create?.();
      await vi.waitFor(() => expect(page.navigate).toHaveBeenCalledWith(path));
      expect(create).toHaveBeenLastCalledWith({
        lines: [
          {
            sources: [{ purchaseRequestId: OLDEST.id, prLineId: INK, qty: 1250 }],
            notes: 'أسود',
          },
          { sources: [{ purchaseRequestId: NEWER.id, prLineId: PENS, qty: 10 }] },
        ],
      });
      expect(state.ticked).toEqual([]);
    }
  });

  it('opens nothing for a reader who may not read the draft it made', async () => {
    create.mockResolvedValue(undefined);
    render([VIEW, CREATE]);
    page.create?.();
    await vi.waitFor(() => expect(success).toHaveBeenCalledTimes(1));
    expect(state.ticked).toEqual([]);
    expect(page.navigate).not.toHaveBeenCalled();
  });

  it('says why one was refused, by the item it sent, and keeps the ticks', async () => {
    create.mockRejectedValue(
      new ApiError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 'x', 422, [
        { field: 'lines.0.sources.0', code: 'notSourceable', message: 'x' },
      ]),
    );
    render([VIEW, CREATE]);
    page.create?.();
    await vi.waitFor(() => expect(error).toHaveBeenCalledTimes(1));
    expect(error).toHaveBeenCalledWith(
      ar(`${Q}.createFailed`),
      ar(`${Q}.refusals.onItem`, {
        item: isolatedLabel('حبر طابعة'),
        words: ar(`${Q}.refusals.notSourceable`),
      }),
    );
    expect(state.ticked).toEqual([PENS, INK]);
    expect(page.navigate).not.toHaveBeenCalled();
  });
});
