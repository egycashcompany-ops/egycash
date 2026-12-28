// The short-close of a purchase order, proven against what its dialog renders (P5 plan §9.4, P5.W5b): what
// it does, in words; the paper owed to the supplier, in words of its own; the requests that have closed
// already; each line with something still to come and no other, with its figures and no price; a reason
// asked, and no tick; sent with the version of the record on the page and the reason alone; each refusal
// said in the dialog, in the reader's words, or as it closes once the act is gone; an order its last receipt
// closed meanwhile, whose confirm is held, and never while this dialog's own press is out; closed as done
// where a press that was never confirmed landed, and never for an order a receipt closed; and a 204 said as
// the outcome with what it means.
//
// The suite runs in node with no DOM, as `purchase-order-action-dialogs.spec.tsx`: React's `useState` is
// replaced by one that keeps the dialog's failure and reason, and whether its press is out, in `state`, and
// `useEffect` keeps what each drawing would run.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import {
  ErrorCodes,
  type AdministrationPurchaseOrderDetailDto,
  type Locale,
} from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber } from '../../../shared/lib/format';
import { toast } from '../../../shared/ui/toast/toast-store';
import { act } from '../purchase-request-fixtures';
import { orderCompleted, orderDetail, orderEnded, orderLine } from '../purchase-order-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import * as ordersApi from '../api/purchase-orders-api';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { ClosePurchaseOrderDialog } from './ClosePurchaseOrderDialog';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
const state = vi.hoisted(() => ({
  /** What the dialog holds of a refused press. */
  failure: null as unknown,
  /** The dialog's own `useState(null)` is the first of a drawing, before the frame's. */
  asked: false,
  reason: '',
  /** Whether a press is out: the dialog's own `usePress`, the first of a drawing, before the frame's. */
  sending: false,
  pressAsked: false,
  /** A figure kept from the first drawing, as React would keep it: a version must never be one. */
  figure: null as number | null,
  /** The effects of the last drawing: the dialog's own, `own` of them, then its frame's. */
  effects: [] as (() => unknown)[],
  own: 0,
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useEffect: (effect: () => unknown) => void state.effects.push(effect),
    useState: (initial: unknown) => {
      if (initial === '') return [state.reason, (typed: string) => (state.reason = typed)];
      if (typeof initial === 'number') return [(state.figure ??= initial), () => undefined];
      if (initial === false && !state.pressAsked) {
        state.pressAsked = true;
        return [state.sending, (sending: boolean) => (state.sending = sending)];
      }
      if (initial !== null || state.asked) return actual.useState(initial);
      state.asked = true;
      return [state.failure, (failure: unknown) => (state.failure = failure)];
    },
  };
});
vi.mock('./AdministrationDialogFrame', async (importOriginal) => {
  const actual = await importOriginal<{ AdministrationDialogFrame: (props: never) => unknown }>();
  return {
    ...actual,
    AdministrationDialogFrame: vi.fn((props: never) => {
      state.own = state.effects.length;
      return actual.AdministrationDialogFrame(props);
    }),
  };
});
vi.mock('../api/purchase-orders-api', async (importOriginal) => ({
  ...(await importOriginal<typeof ordersApi>()),
  closePurchaseOrder: vi.fn(),
}));

const SOURCE = readFileSync(new URL('./ClosePurchaseOrderDialog.tsx', import.meta.url), 'utf8');
const P = 'administration.purchaseOrders';
const CLOSE = 'administrationPurchaseOrder.close';
const MOVED_TITLE = ar('administration.purchaseRequests.refusals.movedTitle');
const REASON = 'تعذّر على المورد استكمالها';
const frame = vi.mocked(AdministrationDialogFrame);
const sent = vi.mocked(ordersApi.closePurchaseOrder);
const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const told = vi.spyOn(toast, 'info').mockImplementation(() => 'toast');
const onClose = vi.fn();
const n = (qty: number): string => formatNumber(qty, 'ar');

// Of an issued order: paper, some of it in and some cancelled; pens, all of them in; ink, none yet.
const [PAPER, PENS, INK] = ['l-1', 'l-2', 'l-3'] as const;
const ORDER = orderDetail({
  version: 7,
  receiptStatus: 'partiallyReceived',
  lines: [
    orderLine({ lineId: PAPER, qty: 1250, receivedQty: 4, cancelledQty: 1 }),
    orderLine({
      lineId: PENS,
      itemCode: 'ITM-00002',
      itemName: { ar: 'أقلام جاف', en: 'Pens' },
      qty: 3,
      receivedQty: 3,
    }),
    orderLine({
      lineId: INK,
      itemCode: 'ITM-00003',
      itemName: { ar: 'حبر طابعة', en: 'Printer ink' },
      unitName: null,
      qty: 2,
      unitPrice: 987,
      lineTotal: 1974,
      deliveryWarehouse: null,
    }),
  ],
  availableActions: [act('close', CLOSE), act('cancelRemainder', CLOSE)],
});

const drawn = (
  order: AdministrationPurchaseOrderDetailDto = ORDER,
  {
    unread = false,
    rereading = false,
    open = true,
    locale = 'ar',
  }: { unread?: boolean; rereading?: boolean; open?: boolean; locale?: Locale } = {},
): string => {
  state.asked = false;
  state.pressAsked = false;
  state.effects = [];
  return renderScreen({
    element: (
      <ClosePurchaseOrderDialog
        open={open}
        onClose={onClose}
        order={order}
        unread={unread}
        rereading={rereading}
      />
    ),
    route: '/',
    path: '/',
    keys: [CLOSE],
    locale,
  });
};
/** The dialog drawn over `order`, and what its drawing would run, run: how many times it closed. */
const settled = (order: AdministrationPurchaseOrderDetailDto, open = true): number => {
  drawn(order, { open });
  for (const effect of state.effects.slice(0, state.own)) effect();
  return onClose.mock.calls.length;
};
const pressed = async (order: AdministrationPurchaseOrderDetailDto = ORDER): Promise<number> => {
  drawn(order);
  await frame.mock.lastCall?.[0].onSave();
  return onClose.mock.calls.length;
};
const alertBox = (html: string): string | null =>
  /data-administration-refusal=""[^>]*>([\s\S]*?)<\/(?:p|div)>/u.exec(html)?.[1] ?? null;
const rowOf = (html: string, lineId: string): string | undefined =>
  html.split(`data-close-line="${lineId}"`)[1]?.split('</li>')[0];
const confirm = () => frame.mock.lastCall?.[0];

const blocked = (code: string, message = 'server english'): ApiError =>
  new ApiError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 'server english', 422, [
    { field: 'receipts', code, message },
  ]);
const stale = new ApiError(ErrorCodes.STALE_DOCUMENT, 'server english', 409);
/** The server broke as it answered: the short-close may have landed. */
const lost = new ApiError(ErrorCodes.INTERNAL, 'server english', 503);

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  state.failure = null;
  state.reason = '';
  state.sending = false;
  state.figure = null;
});

describe('what it says before the press', () => {
  it('is what becomes of the rest and of the order, on a danger confirm beside «إغلاق»', () => {
    const html = drawn();
    expect(html).toContain(
      'لن يصل المتبقي توريده. يُلغى ويعود إلى طلبات الشراء، ويُغلق أمر الشراء ولا يمكن إعادة فتحه.',
    );
    expect(confirm()).toMatchObject({
      title: ar(`${P}.dialogs.close.title`),
      saveLabel: ar(`${P}.acts.close`),
      saveVariant: 'danger',
      saveDisabled: false,
      size: 'lg',
    });
    expect(html).toContain(`>${ar('common.close')}<`);
    // The cancel's own sentence would say it twice.
    expect(html).not.toContain(ar(`${P}.dialogs.cancel.goesBack`));
    expect(text(drawn(ORDER, { open: false }))).toBe('');
  });

  it('tells of the paper the supplier is owed, of an order that is ended and not cancelled', () => {
    const html = drawn();
    expect(html.split('data-order-issued=""')[1]).toContain(ar(`${P}.dialogs.close.issued`));
    expect(html).not.toContain(ar(`${P}.dialogs.cancel.issued`));
    // Its body says that the rest will not arrive: whoever confirms it is asked no tick.
    expect(html).not.toContain(ar(`${P}.dialogs.cancel.notArrived`));
    expect(html).not.toContain('type="checkbox"');
  });

  it('names the requests that have closed already, before the lines, while there are any', () => {
    expect(drawn()).not.toContain('data-order-closed-requests');
    const html = drawn({ ...ORDER, closedRequests: ['PR-2026-000004', 'PR-2026-000009'] });
    expect(html.split('data-order-closed-requests=""')[1]?.split('</p>')[0]).toContain(
      translate('ar', `${P}.closedRequests`, {
        numbers: '\u2068PR-2026-000004\u2069، \u2068PR-2026-000009\u2069',
      }),
    );
    // Read out as it comes: the record may be read again under the open dialog.
    expect(html).toContain('<p role="status" data-order-closed-requests=""');
    // After the paper the supplier is owed, as on the cancel of a part.
    expect(html.indexOf('data-order-closed-requests')).toBeGreaterThan(
      html.indexOf('data-order-issued'),
    );
    expect(html.indexOf('data-order-closed-requests')).toBeLessThan(html.indexOf('<ol'));
  });

  it('says it in English to who reads English: the items, and the numbers as English joins them', () => {
    const html = drawn(
      { ...ORDER, closedRequests: ['PR-2026-000004', 'PR-2026-000009'] },
      { locale: 'en' },
    );
    expect(text(html)).toContain('\u2068PR-2026-000004\u2069, \u2068PR-2026-000009\u2069)');
    expect(text(rowOf(html, INK) ?? '')).toContain('Printer ink');
    // Not a word of it in Arabic: neither its own, nor a name's.
    expect(text(html)).not.toMatch(/\p{Script=Arabic}/u);
  });

  it('lists each line with something still to come, and no other, with its figures and no price', () => {
    const html = drawn();
    const paper = rowOf(html, PAPER) ?? '';
    for (const said of [
      'ورق تصوير',
      'ITM-00001',
      `${ar(`${P}.lines.qty`)}: ${n(1250)}`,
      `${ar(`${P}.lines.unit`)}: رزمة`,
      translate('ar', `${P}.lines.received`, { qty: n(4) }),
      translate('ar', `${P}.lines.cancelled`, { qty: n(1) }),
      // Of all that was ordered, four came and one was cancelled.
      `المتبقي توريده: ${n(1245)}`,
      `${ar(`${P}.lines.warehouse`)}: مخزن القاهرة الرئيسي CAI-01 — القاهرة`,
    ]) {
      expect(text(paper), said).toContain(text(said));
    }
    expect(rowOf(html, PENS)).toBeUndefined();
    expect(html).not.toContain('أقلام جاف');
    // As the order lists them.
    expect(html.indexOf('ITM-00001')).toBeLessThan(html.indexOf('ITM-00003'));
    // Nothing of it came and nothing was cancelled, and it names no store: none of that is said.
    expect(text(rowOf(html, INK) ?? '').trim()).toMatch(
      new RegExp(
        `حبر طابعة\\s*ITM-00003\\s*${ar(`${P}.lines.qty`)}: ${n(2)}\\s*المتبقي توريده: ${n(2)}$`,
        'u',
      ),
    );
    for (const price of ['987', n(987), n(1974), ar(`${P}.lines.unitPrice`)]) {
      expect(text(html), price).not.toContain(price);
    }
    expect(html).not.toContain('<input');
    expect(html).not.toContain('data-close-nothing');
  });

  it('asks why, after the lines, and stops a press without it', () => {
    const html = drawn();
    expect(html).toContain(ar(`${P}.fields.closeReason`));
    expect(html.indexOf('<textarea')).toBeGreaterThan(html.indexOf('</ol>'));
    // Its only box: focused as the dialog opens, it would scroll all that is read before it out of sight.
    expect(confirm()).toMatchObject({ opensOnHeading: true });
    const held = (): boolean => {
      const save = vi.fn(() => Promise.resolve());
      frame.mock.lastCall?.[0].required.guard(save)();
      return save.mock.calls.length === 0;
    };
    for (const [typed, stops] of [
      ['', true],
      ['   ', true],
      [REASON, false],
    ] as const) {
      state.reason = typed;
      drawn();
      expect(held(), typed).toBe(stops);
    }
    // Its own box is marked too; nothing is pressed here for a drawing to show it.
    expect(SOURCE).toContain("missing={required.isMissing('reason')}");
  });
});

describe('the press', () => {
  it('sends the version on the page and the reason, and nothing of the lines', async () => {
    sent.mockResolvedValue(orderEnded());
    state.reason = `  ${REASON} `;
    drawn();
    // Read again under the open dialog: the press carries what the page then shows.
    expect(await pressed({ ...ORDER, version: 9 })).toBe(1);
    expect(sent.mock.calls).toEqual([['po-1', { version: 9, reason: REASON }]]);
    expect(success.mock.calls).toEqual([[ar(`${P}.outcomes.closed`)]]);
  });

  it('says, on a 204, that the order is out of the reader’s reach', async () => {
    sent.mockResolvedValue(undefined);
    expect(await pressed()).toBe(1);
    expect(success.mock.calls).toEqual([[ar(`${P}.outcomes.closed`), ar(`${P}.outcomes.gone`)]]);
  });
});

describe('a refused press', () => {
  const RECEIPT = 'WH-0001 · منى سعد · 2026-12-27';
  const DRAFT = translate('ar', `${P}.refusals.receiptDraft`, {
    receipt: `\u2068${RECEIPT}\u2069`,
  });
  /** The same order, with a draft receipt on it: nothing of its own has moved, and a part may still go. */
  const HELD = {
    ...ORDER,
    availableActions: [act('close', CLOSE, 'draftReceipt'), act('cancelRemainder', CLOSE)],
  };
  const refusedWith = async (error: unknown): Promise<void> => {
    sent.mockRejectedValue(error);
    state.reason = REASON;
    expect(alertBox(drawn())).toBeNull();
    expect(await pressed()).toBe(0);
    expect(success).not.toHaveBeenCalled();
  };

  it('says which draft receipt stops it, in the dialog and then as it closes', async () => {
    await refusedWith(blocked('draft', RECEIPT));
    expect(alertBox(drawn())).toBe(DRAFT);
    expect(settled(ORDER)).toBe(0);
    expect(settled(HELD)).toBe(1);
    // Moved since, what refused the press may stand no more.
    expect(settled({ ...HELD, version: 8 })).toBe(2);
    expect(failed.mock.calls).toEqual([
      [MOVED_TITLE, DRAFT],
      [MOVED_TITLE, ar(`${P}.refusals.moved`)],
    ]);
  });

  it('is taken back as the next press goes out: what stopped the one before may stop this one no more', async () => {
    await refusedWith(blocked('draft', RECEIPT));
    let standing: unknown = 'nothing was sent';
    sent.mockImplementation(() => {
      standing = state.failure;
      return Promise.resolve(orderEnded());
    });
    expect(await pressed()).toBe(1);
    expect(standing).toBeNull();
  });

  it('says that an order without a posted receipt is cancelled, and each other refusal in its own words', async () => {
    await refusedWith(blocked('none'));
    expect(alertBox(drawn())).toBe(ar(`${P}.refusals.receiptNone`));
    for (const code of [ErrorCodes.FORBIDDEN, ErrorCodes.NOT_FOUND, ErrorCodes.VALIDATION_FAILED]) {
      state.failure = null;
      const error = new ApiError(code, 'server english', 422);
      await refusedWith(error);
      expect(alertBox(drawn()), code).toBe(errorMessage(error, 'ar'));
      expect(settled(ORDER), code).toBe(0);
    }
  });

  it('says nothing of a moved version, and waits, until the order has been read again', async () => {
    await refusedWith(stale);
    expect(alertBox(drawn(ORDER, { rereading: true }))).toBeNull();
    expect(confirm()?.busy).toBe(true);
    expect(alertBox(drawn(ORDER, { unread: true }))).toBe(ar(`${P}.refusals.staleUnread`));
    // A receipt more came: the act stands, and the next press is on what is left now.
    expect(alertBox(drawn({ ...ORDER, version: 8 }))).toBe(ar(`${P}.refusals.stale`));
    expect(confirm()?.busy).toBe(false);
    expect(settled({ ...ORDER, version: 8 })).toBe(0);
  });

  it('is forgotten as the dialog closes, and so is the reason, but after a moved version', () => {
    for (const [error, kept] of [
      [stale, REASON],
      [blocked('draft', RECEIPT), ''],
      [lost, ''],
    ] as const) {
      state.failure = { error, order: ORDER };
      state.reason = REASON;
      settled(ORDER, false);
      expect(state.failure).toBeNull();
      expect(state.reason).toBe(kept);
    }
  });
});

describe('an order its last receipt closed meanwhile', () => {
  const COMPLETED = orderCompleted({ version: 8 });

  it('has nothing left to list: the confirm is held, and says that the order moved on', () => {
    // Nothing was pressed: the re-read the signal asked for shows it closed.
    expect(settled(COMPLETED)).toBe(0);
    const html = drawn(COMPLETED);
    expect(html.split('data-close-nothing=""')[1]?.split('</p>')[0]).toContain(
      ar(`${P}.refusals.moved`),
    );
    expect(html).toContain('<p role="status" data-close-nothing=""');
    expect(html).not.toContain('<ol');
    expect(confirm()).toMatchObject({ saveDisabled: true, busy: false });
    // The supplier is owed no paper of it, since nothing of it was cancelled.
    expect(html).not.toContain('data-order-issued');
  });

  it('says none of that while a press is out, which may be what closed it', async () => {
    // The signal of the short-close may come before the answer to it, on a slow line.
    const over = (): string => drawn(orderEnded({ version: 8 }));
    const meanwhile: string[] = [];
    sent.mockImplementation(() => {
      meanwhile.push(over());
      return Promise.resolve(orderEnded());
    });
    // Answered, and not closed yet: its request is out no more, and the page may be drawn all the same.
    success.mockImplementationOnce(() => {
      meanwhile.push(over());
      return 'toast';
    });
    expect(await pressed()).toBe(1);
    expect(meanwhile).toHaveLength(2);
    for (const html of meanwhile) expect(html).not.toContain('data-close-nothing');
    expect(confirm()).toMatchObject({ saveDisabled: false, busy: true });
    // Its press ended, it says so of an order that stands closed.
    expect(over()).toContain('data-close-nothing');
  });

  it('is never taken for this press landed, whoever posted the receipt', () => {
    // `closedByUserId` is no one's here, and even the reader's own name would not make it a short-close.
    for (const closedByUserId of [null, 'u-1']) {
      for (const error of [lost, stale]) {
        vi.clearAllMocks();
        state.failure = { error, order: ORDER };
        expect(settled({ ...COMPLETED, closedByUserId })).toBe(1);
        expect(told).not.toHaveBeenCalled();
        expect(failed.mock.calls).toEqual([[MOVED_TITLE, ar(`${P}.refusals.moved`)]]);
      }
    }
  });
});

describe('a short-close the server never confirmed', () => {
  const ended = (closedByUserId: string): AdministrationPurchaseOrderDetailDto =>
    orderEnded({ version: 8, closedByUserId });
  /** The dialog closed on the order as it was read again, and what it said. */
  const closedOver = (order: AdministrationPurchaseOrderDetailDto): unknown[][] => {
    vi.clearAllMocks();
    expect(settled(order)).toBe(1);
    return [...told.mock.calls, ...failed.mock.calls];
  };

  it('closes as done once the order stands ended in this reader’s name', async () => {
    sent.mockRejectedValue(lost);
    expect(await pressed()).toBe(0);
    expect(settled(ORDER)).toBe(0);
    const done = [[ar(`${P}.outcomes.closed`), ar(`${P}.dialogs.close.landed`)]];
    expect(closedOver(ended('u-1'))).toEqual(done);
    // A second press, found stale: the first is what landed.
    state.failure = { error: stale, order: ORDER };
    expect(closedOver(ended('u-1'))).toEqual(done);
    // Until it has closed, it offers no third, says no refusal, and does not say that another act took it.
    const closing = drawn(ended('u-1'));
    expect(alertBox(closing)).toBeNull();
    expect(closing).not.toContain('data-close-nothing');
    expect(confirm()?.busy).toBe(true);
  });

  it('says that another person ended it where they did, and only that it moved where this press was refused', () => {
    state.failure = { error: lost, order: ORDER };
    expect(closedOver(ended('u-9'))).toEqual([
      [ar(`${P}.outcomes.closed`), ar(`${P}.dialogs.close.overtaken`)],
    ]);
    state.failure = { error: stale, order: ORDER };
    expect(closedOver(ended('u-9'))).toEqual([[MOVED_TITLE, ar(`${P}.refusals.moved`)]]);
  });

  it('says nothing of an order ended while nothing was pressed here, nor in a closed dialog', () => {
    expect(settled(ended('u-1'))).toBe(0);
    state.failure = { error: lost, order: ORDER };
    expect(settled(ended('u-1'), false)).toBe(0);
    expect(told).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
  });
});
