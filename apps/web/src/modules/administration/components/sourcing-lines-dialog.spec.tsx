// Lines picked from the purchase requests for the RFQ being edited, proven against what it renders
// (P3 plan §9.4): the queue asked only while the dialog is open and only for its readers; one card a
// request; a line the form already cites ticked, disabled and marked; this RFQ left out of the RFQs
// shown beside a line, and no link that would leave the editor; ticks kept over a page change, said
// and cleared in one press; each page opened at its top; a hundred lines at most; and nothing ticked
// named, never a dead confirm.
//
// The suite runs in node with no DOM, so nothing is ticked in a page. React's `useState` is replaced
// by one that keeps the picks in `state.picks` and the page in `state.page`, and the ticks, the buttons and the frame are watched:
// a case runs what a press would run, and draws the dialog again over what it left.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as LastPageModule from '../../../shared/lib/useBackToLastPage';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as FormModule from '../../../shared/ui/form';
import type * as FrameModule from './AdministrationDialogFrame';
import { type AdministrationPurchaseRequestAwaitingSourcingDto } from '@ecms/contracts';
import { awaitingSourcingKey } from '../api/administration-keys';
import { usePurchaseRequestsAwaitingSourcing } from '../api/purchase-requests-queries';
import { answerOnce, expectOwnAnswerFirst, pageTold } from '../last-page-fixtures';
import { addQueueLines, rfqFormFrom, type QueuePick, type RfqLineForm } from '../lib/rfq-form';
import { queueLine, queueRequest, rfqDraft } from '../rfq-fixtures';
import { ar, pageOf, renderScreen, text } from '../screen-fixtures';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { SourcingLinesDialog, togglePick } from './SourcingLinesDialog';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
const state = vi.hoisted(() => ({
  picks: null as unknown[] | null,
  /** The page the dialog is on, and what turns it. */
  page: 1,
  turn: vi.fn(),
  /** The ticks and the buttons, as the last drawing drew them. */
  ticks: [] as Record<string, unknown>[],
  buttons: [] as Record<string, unknown>[],
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      if (initial === 1) return [state.page, state.turn];
      return Array.isArray(initial) && initial.length === 0
        ? [
            state.picks ?? initial,
            (change: unknown[] | ((held: unknown[]) => unknown[])) => {
              state.picks = typeof change === 'function' ? change(state.picks ?? []) : change;
            },
          ]
        : actual.useState(initial);
    },
  };
});
vi.mock('../../../shared/lib/useBackToLastPage', async (importOriginal) => {
  const actual = await importOriginal<typeof LastPageModule>();
  return { ...actual, useBackToLastPage: vi.fn(actual.useBackToLastPage) };
});
vi.mock('../../../shared/ui/form', async (importOriginal) => {
  const actual = await importOriginal<typeof FormModule>();
  const { createElement } = await vi.importActual<typeof ReactModule>('react');
  return {
    ...actual,
    Checkbox: (props: Parameters<typeof actual.Checkbox>[0]) => {
      state.ticks.push({ ...props });
      return createElement(actual.Checkbox, props);
    },
  };
});
vi.mock('../../../shared/ui/Button', async (importOriginal) => {
  const actual = await importOriginal<typeof ButtonModule>();
  return {
    ...actual,
    Button: (props: Parameters<typeof actual.Button>[0]) => {
      state.buttons.push({ ...props });
      return actual.Button(props);
    },
  };
});
vi.mock('./AdministrationDialogFrame', async (importOriginal) => {
  const actual = await importOriginal<typeof FrameModule>();
  return { ...actual, AdministrationDialogFrame: vi.fn(actual.AdministrationDialogFrame) };
});
// The read, watched: a server render runs no query, so what is ASKED is read off the arguments.
vi.mock('../api/purchase-requests-queries', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('../api/purchase-requests-queries');
  return {
    ...actual,
    usePurchaseRequestsAwaitingSourcing: vi.fn(
      actual.usePurchaseRequestsAwaitingSourcing as (...args: unknown[]) => unknown,
    ),
  };
});
const queueRead = vi.mocked(usePurchaseRequestsAwaitingSourcing);

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'SourcingLinesDialog.tsx'), 'utf8');

const VIEW = 'administrationPurchaseRequest.view';
const P = 'administration.rfqs';
const FIRST_PAGE = { page: 1, pageSize: 25 };

const HERE_ALREADY = '6500000000000000000000a1';
const FREE = '6500000000000000000000a5';
const LINES = rfqFormFrom(rfqDraft()).lines;

const REQUEST = queueRequest({
  lines: [
    queueLine({
      rfqs: [{ rfqId: 'rfq-1', number: null, status: 'draft', awarded: false, order: null }],
    }),
    queueLine({
      lineId: FREE,
      itemId: 'b5',
      itemCode: 'ITM-00005',
      itemName: { ar: 'مجلد أوراق', en: 'Folder' },
      notes: 'أزرق',
      sourceableQty: 40,
      rfqs: [
        { rfqId: 'rfq-1', number: null, status: 'draft', awarded: false, order: null },
        {
          rfqId: 'rfq-8',
          number: 'RFQ-2026-000008',
          status: 'issued',
          awarded: false,
          order: null,
        },
      ],
    }),
  ],
});

const render = ({
  open = true,
  keys = [VIEW, 'administrationRfq.view'],
  lines = LINES,
  requests = [REQUEST],
  totalItems,
  onAdd = () => undefined,
  onClose = () => undefined,
}: {
  open?: boolean;
  keys?: string[];
  lines?: readonly RfqLineForm[];
  requests?: AdministrationPurchaseRequestAwaitingSourcingDto[] | null;
  totalItems?: number;
  onAdd?: (picks: readonly QueuePick[]) => void;
  onClose?: () => void;
} = {}): string => {
  state.ticks = [];
  state.buttons = [];
  return renderScreen({
    element: (
      <SourcingLinesDialog
        open={open}
        onClose={onClose}
        rfqId="rfq-1"
        lines={lines}
        onAdd={onAdd}
      />
    ),
    route: '/',
    path: '/',
    keys,
    seed:
      requests === null
        ? []
        : [[awaitingSourcingKey(FIRST_PAGE), pageOf(requests, totalItems ?? requests.length)]],
    failing: requests === null ? [awaitingSourcingKey(FIRST_PAGE)] : [],
  });
};

/** One line's markup in the list. */
const lineOf = (html: string, lineId: string): string => {
  const at = html.indexOf(`data-sourcing-line="${lineId}"`);
  expect(at, lineId).toBeGreaterThan(-1);
  const next = html.indexOf('data-sourcing-line="', at + 20);
  return html.slice(at, next === -1 ? undefined : next);
};
const tickOf = (html: string, lineId: string): string =>
  /<input[^>]*type="checkbox"[^>]*>/u.exec(lineOf(html, lineId))?.[0] ?? '';

const picksOf = (count: number): QueuePick[] =>
  Array.from({ length: count }, (_, i) => ({
    request: { id: 'c-9', number: 'PR-2026-000099' },
    line: queueLine({ lineId: `l-${String(i)}` }),
  }));

beforeEach(() => {
  state.picks = null;
  state.page = 1;
  queueRead.mockClear();
});

describe('the lines to pick from', () => {
  it('are asked only while the dialog is open, and only by a reader of purchase requests', () => {
    render();
    expect(queueRead).toHaveBeenLastCalledWith(FIRST_PAGE, true);
    render({ open: false });
    expect(queueRead).toHaveBeenLastCalledWith(FIRST_PAGE, false);
    render({ keys: ['administrationRfq.view'] });
    expect(queueRead).toHaveBeenLastCalledWith(FIRST_PAGE, false);
  });

  it('stand under their request, each with its code, what is left and its note', () => {
    const html = render();
    expect(html).toContain('PR-2026-000014');
    expect(html).toContain('الشئون الإدارية');
    expect(html).toContain(`${ar('administration.purchaseRequests.columns.neededBy')}:`);
    const line = lineOf(html, FREE);
    expect(text(line)).toContain('مجلد أوراق');
    expect(line).toContain('ITM-00005');
    expect(line).toContain(ar(`${P}.editor.stillToBuy`, { qty: '40', unit: 'رزمة' }));
    // In its own direction, beside its row whichever side the page reads from.
    expect(line).toContain('<p><span dir="auto">أزرق</span></p>');
    // Two requests may ask for one item: the request's number tells the ticks apart.
    expect(tickOf(html, FREE)).toContain('aria-label="مجلد أوراق — PR-2026-000014"');
  });

  it('tick, disable and mark one the form already cites — on the form, not on the stored RFQ', () => {
    const html = render();
    expect(tickOf(html, HERE_ALREADY)).toContain('checked=""');
    expect(tickOf(html, HERE_ALREADY)).toContain('disabled=""');
    expect(lineOf(html, HERE_ALREADY)).toContain(ar(`${P}.picking.alreadyHere`));
    expect(tickOf(html, FREE)).not.toContain('checked=""');
    expect(tickOf(html, FREE)).not.toContain('disabled=""');
    // Removed on the form and not yet saved: it can be picked again.
    const removed = render({ lines: LINES.slice(1) });
    expect(tickOf(removed, HERE_ALREADY)).not.toContain('disabled=""');
    expect(removed).not.toContain(ar(`${P}.picking.alreadyHere`));
  });

  it('show the other RFQs that cite a line, never this one, and link none of them', () => {
    const html = render();
    expect(html).toContain('data-rfq-citation="rfq-8"');
    expect(html).not.toContain('data-rfq-citation="rfq-1"');
    expect(html).not.toContain('<a ');
  });

  it('say that nothing is left to buy, or that they could not be read', () => {
    expect(render({ requests: [] })).toContain(
      ar('administration.purchaseRequests.sourcing.empty'),
    );
    expect(render({ requests: null })).toContain(ar('common.retry'));
    expect(SOURCE).toContain(
      '<ErrorState error={queue.error} onRetry={() => void queue.refetch()} />',
    );
  });

  it('go back to the last page there is once its last request holds nothing to buy, its own answer in', () => {
    state.page = 3;
    answerOnce(queueRead, pageOf([], 30));
    render();
    expect(pageTold()).toMatchObject({ page: 3, rows: 0, totalPages: 2, settled: true });
    pageTold()?.onPage(2);
    expect(state.turn).toHaveBeenCalledExactlyOnceWith(2);
    const empty = ar('administration.purchaseRequests.sourcing.empty');
    expectOwnAnswerFirst({
      read: queueRead,
      draw: (at) => {
        state.page = at;
        return render();
      },
      // Of two lines: the queue is paged by the request.
      row: REQUEST,
      waits: (html) => {
        const waiting = html.includes(ar('common.loading'));
        expect(waiting && html.includes(empty)).toBe(false);
        return waiting;
      },
    });
    // Its own empty answer, the last one drawn, is said.
    answerOnce(queueRead, pageOf([]));
    expect(render()).toContain(empty);
  });
});

describe('the ticks', () => {
  const pick: QueuePick = { request: REQUEST, line: REQUEST.lines[1] ?? queueLine() };

  it('are turned one at a time, by the line and its request', () => {
    const [other] = picksOf(1);
    if (other === undefined) throw new Error('one pick was made');
    expect(togglePick([other], pick)).toEqual([other, pick]);
    expect(togglePick([other, pick], pick)).toEqual([other]);
    // The same line id under another request is another line.
    const twin: QueuePick = { ...pick, request: { id: 'c-2', number: null } };
    expect(togglePick([pick], twin)).toEqual([pick, twin]);
  });

  it('are kept as picked rows over a page change, counted, and cleared in one press', () => {
    // Two picked on another page, which this page's read no longer holds.
    state.picks = picksOf(2);
    const html = render({ totalItems: 60 });
    expect(html).toContain(ar(`${P}.picking.selected`, { count: '2' }));
    expect(html).toContain(`>${ar('common.clear')}<`);
    expect(tickOf(html, FREE)).not.toContain('checked=""');
    // The page is turned without a word to the picks, which are cleared on opening alone.
    expect(SOURCE).toContain('onPageChange={setPage}');
    expect(SOURCE).toMatch(/if \(!open\) return;\s+setPage\(1\);\s+setPicks\(\[\]\);/u);
    (state.buttons.find((props) => props.children === ar('common.clear'))?.onClick as () => void)();
    expect(state.picks).toEqual([]);
    expect(render()).not.toContain(`>${ar('common.clear')}<`);
  });

  it('stand over a page that opens at its top, once its rows have come', () => {
    // Its buttons stand below up to twenty-five requests, and the page left shows until they come.
    expect(SOURCE).toContain('const shownPage = queue.data?.meta.page;');
    expect(SOURCE).toMatch(
      /topRef\.current\?\.scrollIntoView\?\.\(\{ block: 'start' \}\);\s+\}, \[shownPage\]\);/u,
    );
    // From the count down: one ticked on another page is said there.
    const list = SOURCE.slice(SOURCE.indexOf('<div ref={topRef}'));
    expect(list.indexOf('.picking.selected`')).toBeGreaterThan(-1);
    expect(list.indexOf('.picking.selected`')).toBeLessThan(list.indexOf('<SourcingRequestCard'));
  });

  it('stop at a hundred lines over the whole RFQ, and say so', () => {
    const confirm = (html: string): string =>
      [...html.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/gu)]
        .map((m) => m[0])
        .find((button) => button.includes(ar(`${P}.picking.confirm`))) ?? '';
    // The draft cites two already.
    state.picks = picksOf(98);
    expect(confirm(render())).not.toContain('disabled=""');
    expect(render()).not.toContain(ar(`${P}.sourcesFull`));
    state.picks = picksOf(99);
    expect(confirm(render())).toContain('disabled=""');
    expect(render()).toContain(ar(`${P}.sourcesFull`));
  });

  it('name what is missing when nothing is ticked, rather than a confirm that does nothing', () => {
    const html = render();
    expect(html).toContain(ar(`${P}.picking.confirm`));
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>[^<]*<\/button>/u);
    expect(SOURCE).toContain(
      "[{ key: 'lines', label: t(`${P}.sections.lines`), ok: picks.length > 0 }]",
    );
  });

  it('go in and out by a press on their own box, and stay on it', () => {
    const press = (): void => {
      render();
      const tick = state.ticks.find((props) =>
        String(props['aria-label']).startsWith('مجلد أوراق — '),
      );
      (tick?.onChange as () => void)();
    };
    press();
    expect(state.picks).toEqual([pick]);
    expect(tickOf(render(), FREE)).toContain('checked=""');
    press();
    expect(state.picks).toEqual([]);
  });

  it('reach the editor’s one function in the order ticked, and the dialog closes', () => {
    state.picks = [...picksOf(2), pick];
    const onAdd = vi.fn();
    const onClose = vi.fn();
    render({ onAdd, onClose });
    const frame = vi.mocked(AdministrationDialogFrame).mock.lastCall?.[0];
    expect(frame?.onClose).toBe(onClose);
    void frame?.onSave();
    expect(onAdd).toHaveBeenCalledWith([...picksOf(2), pick]);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(addQueueLines(LINES, [pick], () => 'new-1').at(-1)?.sources[0]?.prLineId).toBe(FREE);
  });
});
