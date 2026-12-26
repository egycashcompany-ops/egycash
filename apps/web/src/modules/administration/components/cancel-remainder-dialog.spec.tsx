// The cancel of a part, proven against what its dialog renders (OD-26 A, OD-28 A; P4 plan §7.7, §9.4;
// P4.W3): a line for each of the document's, with its figures and what is left; a box where there is
// something to cancel, empty on an order and filled on a request; what would leave nothing on an order
// held, and said; the tick that nothing arrived asked of an issued order; the lines sent, each with its
// quantity; a refusal beside its box while the box holds what was sent, or in the alert; a press that a box
// or the lines themselves keep from being sent, shown to the reader; and a press that was never confirmed
// waiting for the record, and closed as done where that shows what it sent, since pressed again it would
// cancel as much once more.
//
// The suite runs in node with no DOM, so nothing is typed in a page. React's `useState` is replaced by
// one that keeps the dialog's four states in `state.held`, by their place in it, so a case sets what the
// reader typed, runs the save as the confirm would, and draws the dialog again over what it left.
// `useEffect` keeps what each drawing would run.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as ActDialogs from './act-dialogs';
import {
  ErrorCodes,
  type AdministrationPurchaseOrderDetailDto,
  type AdministrationPurchaseRequestDetailDto,
} from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber } from '../../../shared/lib/format';
import { toast } from '../../../shared/ui/toast/toast-store';
import { act, purchaseRequestDetail, requestLine } from '../purchase-request-fixtures';
import { orderDetail, orderLine } from '../purchase-order-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import * as ordersApi from '../api/purchase-orders-api';
import * as requestsApi from '../api/purchase-requests-api';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import {
  CancelPurchaseOrderRemainderDialog,
  CancelPurchaseRequestRemainderDialog,
} from './CancelRemainderDialog';
import { goToBox } from './act-dialogs';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
const state = vi.hoisted(() => ({
  /** What is typed, the reason, the tick and the refused press, in that order. */
  held: [] as unknown[],
  asked: 0,
  effects: [] as (() => unknown)[],
  /** How many of the last drawing's effects are the dialog's own. */
  before: 0,
}));
const [TYPED, REASON, TICKED, FAILURE] = [0, 1, 2, 3] as const;
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useEffect: (effect: () => unknown) => void state.effects.push(effect),
    useState: (initial: unknown) => {
      const at = state.asked++;
      if (at > 3) return actual.useState(initial);
      if (!(at in state.held)) state.held[at] = initial;
      return [state.held[at], (next: unknown) => (state.held[at] = next)];
    },
  };
});
vi.mock('./AdministrationDialogFrame', async (importOriginal) => {
  const actual = await importOriginal<{ AdministrationDialogFrame: (props: never) => unknown }>();
  return {
    ...actual,
    AdministrationDialogFrame: vi.fn((props: never) => {
      state.before = state.effects.length;
      return actual.AdministrationDialogFrame(props);
    }),
  };
});
vi.mock('./act-dialogs', async (importOriginal) => {
  const actual = await importOriginal<typeof ActDialogs>();
  return { ...actual, goToBox: vi.fn() };
});
vi.mock('../api/purchase-orders-api', async (importOriginal) => ({
  ...(await importOriginal<typeof ordersApi>()),
  cancelPurchaseOrderRemainder: vi.fn(),
}));
vi.mock('../api/purchase-requests-api', async (importOriginal) => ({
  ...(await importOriginal<typeof requestsApi>()),
  cancelPurchaseRequestRemainder: vi.fn(),
}));

const P = 'administration.purchaseOrders';
const REQUEST = 'administration.purchaseRequests';
const O_CANCEL = 'administrationPurchaseOrder.cancel';
const R_CANCEL = 'administrationPurchaseRequest.cancel';
const RFQ_VIEW = 'administrationRfq.view';
const frame = vi.mocked(AdministrationDialogFrame);
const ofOrder = vi.mocked(ordersApi.cancelPurchaseOrderRemainder);
const ofRequest = vi.mocked(requestsApi.cancelPurchaseRequestRemainder);
const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const told = vi.spyOn(toast, 'info').mockImplementation(() => 'toast');
const onClose = vi.fn();
const n = (qty: number): string => formatNumber(qty, 'ar');

// An approved order: paper with something cancelled, the same paper for another store, pens all come.
const [PAPER, OTHER_STORE, PENS] = ['l-1', 'l-2', 'l-3'] as const;
const ORDER = orderDetail({
  version: 7,
  status: 'approved',
  lines: [
    orderLine({ lineId: PAPER, qty: 10, cancelledQty: 2 }),
    orderLine({
      lineId: OTHER_STORE,
      qty: 5,
      deliveryWarehouse: {
        warehouseId: 'w-2',
        code: 'ALX-01',
        name: { ar: 'مخزن الإسكندرية', en: 'Alexandria store' },
        branchName: null,
      },
    }),
    orderLine({
      lineId: PENS,
      itemCode: 'ITM-00002',
      itemName: { ar: 'أقلام جاف', en: 'Pens' },
      unitName: null,
      deliveryWarehouse: null,
      qty: 4,
      receivedQty: 4,
    }),
  ],
  availableActions: [act('cancel', O_CANCEL), act('cancelRemainder', O_CANCEL)],
});
const ISSUED = { ...ORDER, status: 'issued' as const };

// An approved request: paper partly ordered, pens all of it.
const [R_PAPER, R_PENS] = ['6500000000000000000000a1', '6500000000000000000000a2'] as const;
const REQUESTED = purchaseRequestDetail({
  version: 5,
  status: 'approved',
  approvalTrail: null,
  lines: [
    requestLine({ lineId: R_PAPER, qty: 10, cancelledQty: 1, orderedQty: 4 }),
    requestLine({
      lineId: R_PENS,
      itemCode: 'ITM-00002',
      itemName: { ar: 'أقلام جاف', en: 'Pens' },
      qty: 3,
      orderedQty: 3,
    }),
  ],
  availableActions: [act('cancelRemainder', R_CANCEL)],
});

interface Drawn {
  unread?: boolean;
  rereading?: boolean;
  open?: boolean;
  keys?: string[];
}
const draw = (element: JSX.Element, keys: string[]): string => {
  state.asked = 0;
  state.effects = [];
  return renderScreen({ element, route: '/', path: '/', keys });
};
const drawn = (
  order: AdministrationPurchaseOrderDetailDto = ORDER,
  { unread = false, rereading = false, open = true }: Drawn = {},
): string =>
  draw(
    <CancelPurchaseOrderRemainderDialog
      open={open}
      onClose={onClose}
      order={order}
      unread={unread}
      rereading={rereading}
    />,
    [O_CANCEL],
  );
const drawnRequest = (
  request: AdministrationPurchaseRequestDetailDto = REQUESTED,
  { unread = false, rereading = false, open = true, keys = [R_CANCEL] }: Drawn = {},
): string =>
  draw(
    <CancelPurchaseRequestRemainderDialog
      open={open}
      onClose={onClose}
      request={request}
      unread={unread}
      rereading={rereading}
    />,
    keys,
  );
const press = async (): Promise<void> => {
  await frame.mock.lastCall?.[0].onSave();
};
/** What the last drawing would run, run: how many times the dialog closed. */
const settle = (): number => {
  for (const effect of state.effects.slice(0, state.before)) effect();
  return onClose.mock.calls.length;
};
/** Whether the confirm would send, or stop to mark what is missing. */
const held = (): boolean => {
  const save = vi.fn(() => Promise.resolve());
  frame.mock.lastCall?.[0].required.guard(save)();
  return save.mock.calls.length === 0;
};
const rowOf = (html: string, lineId: string): string =>
  html.split(`data-remainder-line="${lineId}"`)[1]?.split('</li>')[0] ?? '';
const boxOf = (row: string): string => /<input[^>]*>/u.exec(row)?.[0] ?? '';
const alertBox = (html: string): string | null =>
  /data-administration-refusal=""[^>]*>([\s\S]*?)<\/(?:p|div)>/u.exec(html)?.[1] ?? null;

const refused = (details: { field: string; code: string; message?: string }[]): ApiError =>
  new ApiError(
    ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
    'server english',
    422,
    details.map((detail) => ({ message: 'server english', ...detail })),
  );
const stale = new ApiError(ErrorCodes.STALE_DOCUMENT, 'server english', 409);
/** The server broke as it answered: the cancel may have landed. */
const lost = new ApiError(ErrorCodes.INTERNAL, 'server english', 503);

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  state.held = [];
});

describe('the cancel of a part of an order', () => {
  it('lists each line with its figures and its warehouse, which tells two of one item apart', () => {
    const html = drawn();
    const paper = rowOf(html, PAPER);
    for (const said of [
      'ورق تصوير',
      'ITM-00001',
      `${ar(`${P}.lines.qty`)}: ${n(10)}`,
      `${ar(`${P}.lines.unit`)}: رزمة`,
      translate('ar', `${P}.lines.cancelled`, { qty: n(2) }),
      translate('ar', `${P}.lines.left`, { qty: n(8) }),
      'CAI-01',
    ]) {
      expect(text(paper), said).toContain(text(said));
    }
    const other = rowOf(html, OTHER_STORE);
    // Nothing of it was cancelled, so nothing is said of that.
    expect(text(other)).not.toContain(translate('ar', `${P}.lines.cancelled`, { qty: n(0) }));
    expect(text(other)).toContain('ALX-01');
    const label = ar(`${P}.dialogs.cancelRemainder.qty`);
    expect(boxOf(paper)).toMatch(new RegExp(`aria-label="${label} — ورق تصوير — [^"]*CAI-01`, 'u'));
    expect(boxOf(other)).toMatch(
      new RegExp(`aria-label="${label} — ورق تصوير — [^"]*ALX-01\\)"`, 'u'),
    );
    // Its code is read left to right and in one piece, as the record writes it.
    expect(other).toMatch(/<span dir="ltr" class="whitespace-nowrap[^"]*">ALX-01<\/span>/u);
    // All of it came: a fact, and no box.
    const pens = rowOf(html, PENS);
    expect(text(pens)).toContain('أقلام جاف');
    expect(pens).not.toContain('<input');
    expect(html).toContain(ar(`${P}.dialogs.cancelRemainder.body`));
    expect(frame.mock.lastCall?.[0].saveLabel).toBe(ar(`${P}.acts.cancelRemainder`));
    expect(frame.mock.lastCall?.[0].saveVariant).toBe('danger');
    expect(html).toContain(`>${ar('common.close')}<`);
    expect(text(drawn(ORDER, { open: false }))).toBe('');
  });

  it('tells two lines of one item to one warehouse apart by their numbers', () => {
    const [paper] = ORDER.lines;
    if (paper === undefined) throw new Error('no line');
    const html = drawn({ ...ORDER, lines: [...ORDER.lines, { ...paper, lineId: 'l-4' }] });
    const line = (at: number): string => translate('ar', `${REQUEST}.editor.line`, { n: n(at) });
    expect(boxOf(rowOf(html, PAPER))).toContain(` — ${line(1)}"`);
    expect(boxOf(rowOf(html, 'l-4'))).toContain(` — ${line(4)}"`);
    expect(boxOf(rowOf(html, OTHER_STORE))).toContain('(ALX-01)"');
  });

  it('opens with nothing chosen, asks for a quantity and why, and says what each cut leaves', () => {
    const html = drawn();
    expect(boxOf(rowOf(html, PAPER))).toContain('value=""');
    expect(held()).toBe(true);
    state.held = [{ [PAPER]: '3' }, '  '];
    const typed = drawn();
    expect(boxOf(rowOf(typed, PAPER))).toContain('value="3"');
    expect(text(rowOf(typed, PAPER))).toContain(
      translate('ar', `${REQUEST}.dialogs.decide.leaves`, { qty: n(5) }),
    );
    expect(held()).toBe(true);
    state.held = [{ [PAPER]: '3' }, 'أوقف المورد الصنف'];
    drawn();
    expect(held()).toBe(false);
    // A zero cancels nothing.
    state.held = [{ [PAPER]: '0' }, 'أوقف المورد الصنف'];
    drawn();
    expect(held()).toBe(true);
  });

  it('sends the lines it cancels of alone, with the version on the page and the reason', async () => {
    ofOrder.mockResolvedValue(orderDetail());
    state.held = [{ [OTHER_STORE]: '2', [PAPER]: '3' }, ' أوقف المورد الصنف '];
    drawn();
    await press();
    expect(ofOrder).toHaveBeenLastCalledWith('po-1', {
      version: 7,
      reason: 'أوقف المورد الصنف',
      lines: [
        { lineId: PAPER, qty: 3 },
        { lineId: OTHER_STORE, qty: 2 },
      ],
    });
    expect(success).toHaveBeenLastCalledWith(ar(`${P}.outcomes.remainderCancelled`));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('sends nothing while a box asks for more than is left, and says how much that is beside it', async () => {
    state.held = [{ [PAPER]: '9', [OTHER_STORE]: '1' }, 'سبب'];
    const html = drawn();
    expect(text(rowOf(html, PAPER))).toContain(
      translate('ar', `${P}.refusals.leftOnLine`, { qty: n(8) }),
    );
    expect(html).not.toContain('data-remainder-nothing');
    await press();
    expect(ofOrder).not.toHaveBeenCalled();
    expect(state.held[FAILURE]).toBeNull();
    // It may stand far above the confirm: the reader is taken to it.
    expect(goToBox).toHaveBeenCalledExactlyOnceWith(`[data-remainder-line="${PAPER}"]`);
  });

  it('holds the confirm, saying why, once no line has anything left to cancel', () => {
    const none = {
      ...ORDER,
      lines: ORDER.lines.map((line) => ({ ...line, receivedQty: line.qty - line.cancelledQty })),
    };
    const html = drawn(none);
    expect(html.split('data-remainder-nothing=""')[1]).toContain(ar(`${P}.refusals.moved`));
    expect(frame.mock.lastCall?.[0].saveDisabled).toBe(true);
  });

  it('holds what would leave nothing on the order, and points to the order’s own cancel', () => {
    // What came of the pens stays, so all of the rest may go; without them, it may not.
    state.held = [{ [PAPER]: '8', [OTHER_STORE]: '5' }, 'سبب'];
    expect(drawn()).not.toContain('data-remainder-nothing');
    expect(frame.mock.lastCall?.[0].saveDisabled).toBe(false);
    const unreceived = { ...ORDER, lines: ORDER.lines.slice(0, 2) };
    const html = drawn(unreceived);
    expect(html.split('data-remainder-nothing=""')[1]).toContain(ar(`${P}.refusals.nothingLeft`));
    expect(frame.mock.lastCall?.[0].saveDisabled).toBe(true);
    state.held = [{ [PAPER]: '7', [OTHER_STORE]: '5' }, 'سبب'];
    expect(drawn(unreceived)).not.toContain('data-remainder-nothing');
    expect(frame.mock.lastCall?.[0].saveDisabled).toBe(false);
  });

  it('asks, of an order the supplier holds, that nothing of the part has arrived', () => {
    expect(drawn()).not.toContain('data-order-issued');
    expect(drawn()).not.toContain(ar(`${P}.dialogs.cancel.notArrived`));
    const html = drawn(ISSUED);
    expect(html).toContain('data-order-issued=""');
    expect(html).toContain(ar(`${P}.dialogs.cancel.notArrived`));
    expect(frame.mock.lastCall?.[0].saveDisabled).toBe(true);
    state.held[TICKED] = true;
    drawn(ISSUED);
    expect(frame.mock.lastCall?.[0].saveDisabled).toBe(false);
  });
});

describe('the cancel of what is left to buy of a request', () => {
  it('opens with all of it chosen, and says what the orders hold', () => {
    const html = drawnRequest();
    const paper = rowOf(html, R_PAPER);
    for (const said of [
      `${ar(`${REQUEST}.lines.qty`)}: ${n(10)}`,
      `${ar(`${REQUEST}.lines.cut`)}: ${n(1)}`,
      `${ar(`${REQUEST}.lines.ordered`)}: ${n(4)}`,
      `${ar(`${REQUEST}.sourcing.stillToBuy`)}: ${n(5)}`,
    ]) {
      expect(text(paper), said).toContain(said);
    }
    expect(boxOf(paper)).toContain('value="5"');
    expect(rowOf(html, R_PENS)).not.toContain('<input');
    expect(html).toContain(ar(`${REQUEST}.dialogs.cancelRemainder.body`));
    // A request is never issued, and what its orders hold is never nothing.
    expect(html).not.toContain('data-order-issued');
    expect(html).not.toContain('data-remainder-nothing');
    expect(frame.mock.lastCall?.[0].saveDisabled).toBe(false);
  });

  it('sends what the boxes hold, touched or not, and nothing once all are cleared', async () => {
    ofRequest.mockResolvedValue(undefined);
    state.held = [{}, 'لم نعد نحتاجها'];
    drawnRequest();
    expect(held()).toBe(false);
    await press();
    expect(ofRequest).toHaveBeenLastCalledWith(REQUESTED.id, {
      version: 5,
      reason: 'لم نعد نحتاجها',
      lines: [{ lineId: R_PAPER, qty: 5 }],
    });
    // Who may cancel and not read the request is told that it is out of their reach.
    expect(success).toHaveBeenLastCalledWith(
      ar(`${REQUEST}.outcomes.remainderCancelled`),
      ar(`${REQUEST}.outcomes.gone`),
    );
    state.held = [{ [R_PAPER]: '' }, 'لم نعد نحتاجها'];
    drawnRequest();
    expect(held()).toBe(true);
  });

  it('follows the record in a box nobody touched, and keeps one that was typed in', () => {
    const now = {
      ...REQUESTED,
      version: 6,
      lines: REQUESTED.lines.map((line) =>
        line.lineId === R_PAPER ? { ...line, orderedQty: 7 } : line,
      ),
    };
    expect(boxOf(rowOf(drawnRequest(now), R_PAPER))).toContain('value="2"');
    state.held = [{ [R_PAPER]: '4' }];
    const row = rowOf(drawnRequest(now), R_PAPER);
    expect(boxOf(row)).toContain('value="4"');
    expect(text(row)).toContain(translate('ar', `${P}.lines.takenSource`, { qty: n(2) }));
    // Ordered to the last of it since, its box stays while it holds what was typed.
    const none = {
      ...now,
      lines: now.lines.map((line) => (line.lineId === R_PAPER ? { ...line, orderedQty: 9 } : line)),
    };
    expect(rowOf(drawnRequest(none), R_PAPER)).toContain('<input');
    expect(text(rowOf(drawnRequest(none), R_PAPER))).toContain(ar(`${P}.lines.takenSourceNone`));
  });

  it('asks for no quantity once orders hold all of it: the confirm is held, and says so', () => {
    state.held = [{}, 'لم نعد نحتاجها'];
    const html = drawnRequest({
      ...REQUESTED,
      lines: REQUESTED.lines.map((line) => ({ ...line, orderedQty: line.qty - line.cancelledQty })),
    });
    expect(html).not.toContain('<input');
    expect(html.split('data-remainder-nothing=""')[1]).toContain(
      ar(`${REQUEST}.refusals.nothingOpen`),
    );
    expect(frame.mock.lastCall?.[0].saveDisabled).toBe(true);
  });

  it('names the RFQ that holds a chosen line, and links to it for whoever may open it', async () => {
    ofRequest.mockRejectedValue(
      refused([
        { field: 'rfqs.6500000000000000000000d1', code: 'cited', message: 'RFQ-2026-000003' },
      ]),
    );
    state.held = [{}, 'لم نعد نحتاجها'];
    drawnRequest();
    await press();
    const words = translate('ar', `${REQUEST}.refusals.remainderCited`, {
      number: 'RFQ-2026-000003',
    });
    const link = 'href="/administration/rfqs/6500000000000000000000d1"';
    const plain = drawnRequest();
    expect(text(alertBox(plain) ?? '')).toBe(words);
    expect(plain).not.toContain(link);
    expect(drawnRequest(REQUESTED, { keys: [R_CANCEL, RFQ_VIEW] })).toContain(link);
  });
});

describe('a refused press', () => {
  const typed = { [PAPER]: '3', [OTHER_STORE]: '2' };
  const pressedWith = async (error: unknown): Promise<void> => {
    ofOrder.mockRejectedValue(error);
    state.held = [typed, 'سبب'];
    drawn();
    await press();
    expect(onClose).not.toHaveBeenCalled();
    expect(success).not.toHaveBeenCalled();
  };

  it('stands beside the box it names, while the box holds what was sent', async () => {
    const tooLarge = refused([{ field: 'lines.1.qty', code: 'qtyTooLarge', message: '1' }]);
    await pressedWith(tooLarge);
    const said = translate('ar', `${P}.refusals.leftOnLine`, { qty: n(1) });
    const html = drawn();
    expect(text(rowOf(html, OTHER_STORE))).toContain(said);
    expect(text(rowOf(html, PAPER))).not.toContain(said);
    // The alert says that it was refused, in the code's own words.
    expect(alertBox(html)).toBe(errorMessage(tooLarge, 'ar'));
    state.held[TYPED] = { ...typed, [OTHER_STORE]: '1' };
    expect(text(rowOf(drawn(), OTHER_STORE))).not.toContain(said);
  });

  it('is named by its item in the alert where no box shows it', async () => {
    await pressedWith(refused([{ field: 'lines.0.lineId', code: 'unknownLine' }]));
    const alert = text(alertBox(drawn()) ?? '');
    expect(alert).toContain('ورق تصوير');
    expect(alert).toContain(ar(`${P}.refusals.unknownLine`));
  });

  it('says nothing of a moved version, and waits, until the order has been read again', async () => {
    await pressedWith(stale);
    expect(alertBox(drawn(ORDER, { rereading: true }))).toBeNull();
    expect(frame.mock.lastCall?.[0].busy).toBe(true);
    expect(alertBox(drawn(ORDER, { unread: true }))).toBe(ar(`${P}.refusals.staleUnread`));
    expect(alertBox(drawn({ ...ORDER, version: 8 }))).toBe(ar(`${P}.refusals.stale`));
    expect(frame.mock.lastCall?.[0].busy).toBe(false);
  });

  it('is forgotten as the dialog closes, but the reason given over a moved version stays', () => {
    const now = { ...ORDER, version: 8 };
    for (const [error, record, kept] of [
      [stale, ORDER, 'سبب'],
      [lost, ORDER, ''],
      // Said as a moved version too, and the reader sent to the page: nothing of theirs landed.
      [lost, now, 'سبب'],
    ] as const) {
      const sent = [{ lineId: PAPER, qty: 3, before: 2 }];
      state.held = [typed, 'سبب', true, { error, record: ORDER, sent, unanswered: error === lost }];
      drawn(record, { open: false });
      settle();
      expect(state.held).toEqual([{}, kept, false, null]);
    }
  });

  it('closes, saying why, once its re-read lists the act no more', async () => {
    await pressedWith(stale);
    drawn();
    expect(settle()).toBe(0);
    const why = (): unknown => failed.mock.lastCall?.[1];
    const gone = { ...ORDER, version: 8 };
    drawn({ ...gone, availableActions: [act('cancelRemainder', O_CANCEL, 'nothingLeft')] });
    expect(settle()).toBe(1);
    // One unit is left: a part of it cannot be cancelled, and the act is the order's own cancel.
    expect(why()).toBe(ar(`${P}.reasons.nothingLeft`));
    drawn({ ...gone, status: 'closed', availableActions: [] });
    expect(settle()).toBe(2);
    expect(why()).toBe(ar(`${P}.refusals.moved`));
    drawnRequest({
      ...REQUESTED,
      version: 6,
      lines: REQUESTED.lines.map((line) => ({ ...line, orderedQty: 0 })),
      availableActions: [act('cancel', R_CANCEL)],
    });
    expect(settle()).toBe(3);
    expect(why()).toBe(ar(`${REQUEST}.refusals.nothingOrdered`));
    expect(told).not.toHaveBeenCalled();
  });
});

describe('a press the server never confirmed', () => {
  /** Three of the paper, of which two had been cancelled. */
  const sent = [{ lineId: PAPER, qty: 3, before: 2, itemName: 'ورق تصوير' }];
  const refusedPress = { error: lost, record: ORDER, sent, unanswered: true };
  /** The order after a cancel of `qty` of the paper. */
  const cancelledBy = (
    remainderCancelledByUserId: string,
    over: Partial<AdministrationPurchaseOrderDetailDto> = {},
    qty = 3,
  ): AdministrationPurchaseOrderDetailDto => ({
    ...ORDER,
    version: 8,
    lines: ORDER.lines.map((line) =>
      line.lineId === PAPER ? { ...line, cancelledQty: line.cancelledQty + qty } : line,
    ),
    remainderCancelledAt: '2026-12-20T09:00:00.000Z',
    remainderCancelledByUserId,
    ...over,
  });

  it('waits for the record to be read: a press before that carries the old version, only to be refused', () => {
    state.held = [{ [PAPER]: '3' }, 'سبب', false, refusedPress];
    expect(alertBox(drawn(ORDER, { rereading: true }))).toBeNull();
    expect(frame.mock.lastCall?.[0].busy).toBe(true);
    // Read, and nothing of it is there: it did not land, and the failure is said as any other.
    expect(alertBox(drawn())).toBe(errorMessage(lost, 'ar'));
    expect(frame.mock.lastCall?.[0].busy).toBe(false);
  });

  it('closes as done once the record holds a cancel of a part in this reader’s name', () => {
    drawn(cancelledBy('u-1'));
    // Nothing was pressed here.
    expect(settle()).toBe(0);
    state.held = [{ [PAPER]: '3' }, 'سبب', false, refusedPress];
    drawn(cancelledBy('u-1'));
    expect(settle()).toBe(1);
    expect(told.mock.calls).toEqual([
      [ar(`${P}.outcomes.remainderCancelled`), ar(`${P}.dialogs.cancel.landed`)],
    ]);
    // The act gone with it is not said as well: this press is what took it.
    drawn(cancelledBy('u-1', { availableActions: [] }));
    expect(settle()).toBe(2);
    expect(failed).not.toHaveBeenCalled();
    state.held[FAILURE] = {
      error: lost,
      record: REQUESTED,
      sent: [{ lineId: R_PAPER, qty: 5, before: 1, itemName: 'ورق تصوير' }],
      unanswered: true,
    };
    drawnRequest({
      ...REQUESTED,
      version: 6,
      remainderCancelledAt: '2026-12-20T09:00:00.000Z',
      remainderCancelledByUserId: 'u-1',
      lines: REQUESTED.lines.map((line) =>
        line.lineId === R_PAPER ? { ...line, cancelledQty: 6 } : line,
      ),
      availableActions: [],
    });
    expect(settle()).toBe(3);
    expect(told).toHaveBeenLastCalledWith(
      ar(`${REQUEST}.outcomes.remainderCancelled`),
      ar(`${REQUEST}.dialogs.cancelRemainder.landed`),
    );
  });

  it('offers its confirm no more once the record shows it: that press would cancel as much once more', () => {
    for (const error of [lost, stale]) {
      state.held = [{ [PAPER]: '3' }, 'سبب', false, { ...refusedPress, error }];
      expect(alertBox(drawn(cancelledBy('u-1')))).toBeNull();
      expect(frame.mock.lastCall?.[0].busy).toBe(true);
    }
  });

  it('is told once: the next opening is clean, and stays open', () => {
    state.held = [{ [PAPER]: '3' }, 'سبب', false, { ...refusedPress, error: stale }];
    drawn(cancelledBy('u-1'));
    expect(settle()).toBe(1);
    drawn(cancelledBy('u-1'), { open: false });
    settle();
    expect(state.held).toEqual([{}, '', false, null]);
    drawn(cancelledBy('u-1'));
    expect(settle()).toBe(1);
    expect(told).toHaveBeenCalledOnce();
  });

  it('is known by a press no answer came to, made in this opening: where all were answered, none landed', async () => {
    // As much of the same line, in their name: cancelled in another tab, which their 409 then tells of.
    ofOrder.mockRejectedValue(stale);
    state.held = [{ [PAPER]: '3' }, 'سبب'];
    drawn();
    await press();
    const html = drawn(cancelledBy('u-1'));
    expect(settle()).toBe(0);
    expect(alertBox(html)).toBe(ar(`${P}.refusals.stale`));
    expect(frame.mock.lastCall?.[0].busy).toBe(false);
    // The first press was lost, and the record not read since: the second one's 409 tells of the first.
    ofOrder.mockRejectedValueOnce(lost);
    state.held = [{ [PAPER]: '3' }, 'سبب'];
    drawn();
    await press();
    drawn(ORDER, { unread: true });
    await press();
    expect(ofOrder).toHaveBeenCalledTimes(3);
    drawn(cancelledBy('u-1'));
    expect(frame.mock.lastCall?.[0].busy).toBe(true);
    expect(settle()).toBe(1);
    expect(told).toHaveBeenCalledOnce();
  });

  it('taken once the dialog was closed and opened again, leaves it: it is for another part', async () => {
    for (const again of [false, true]) {
      vi.clearAllMocks();
      ofOrder.mockResolvedValue(orderDetail());
      state.held = [{ [PAPER]: '3' }, 'سبب'];
      drawn();
      const undo = state.effects.slice(0, state.before).map((effect) => effect());
      if (again) for (const run of undo) (run as (() => void) | undefined)?.();
      await press();
      expect(success).toHaveBeenCalledOnce();
      expect(onClose).toHaveBeenCalledTimes(again ? 0 : 1);
    }
  });

  it('is not taken for another part this reader cancelled, here or elsewhere, in the meantime', async () => {
    ofOrder.mockRejectedValue(lost);
    // One unit in their name, of the three sent; and three of another line.
    for (const other of [
      cancelledBy('u-1', {}, 1),
      cancelledBy(
        'u-1',
        {
          lines: ORDER.lines.map((line) =>
            line.lineId === OTHER_STORE ? { ...line, cancelledQty: 3 } : line,
          ),
        },
        0,
      ),
    ]) {
      state.held = [{ [PAPER]: '3' }, 'سبب'];
      drawn();
      await press();
      const html = drawn(other);
      expect(settle()).toBe(0);
      expect(alertBox(html)).toBe(ar(`${P}.refusals.stale`));
      // What they typed is there to send again.
      expect(boxOf(rowOf(html, PAPER))).toContain('value="3"');
      expect(frame.mock.lastCall?.[0].busy).toBe(false);
    }
    expect(told).not.toHaveBeenCalled();
  });

  it('is not taken for one this reader made before, nor for another’s', () => {
    const earlier = cancelledBy('u-1', { version: 7 });
    state.held = [{ [PAPER]: '3' }, 'سبب', false, { ...refusedPress, record: earlier }];
    drawn(earlier);
    expect(settle()).toBe(0);
    state.held[FAILURE] = refusedPress;
    // Another person's act moved the order: the page is what to read, whichever way this one failed.
    const html = drawn(cancelledBy('u-9'));
    expect(settle()).toBe(0);
    expect(alertBox(html)).toBe(ar(`${P}.refusals.stale`));
    expect(state.held[REASON]).toBe('سبب');
  });
});
