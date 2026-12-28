// The cancel of a purchase order, proven against what its dialog renders (P4 plan §7.7, §9.4): a reason
// asked once it has taken a number, that its quantities go back said while it holds any, and the tick
// that nothing arrived asked once it is issued, all by the order as it now stands; sent with the version
// of the record on the page; a refusal said in the dialog, in the reader's words; a record not read
// again yet, or that could not be, never called up to date; closed, saying why, once a refused press
// finds the cancel gone, in the server's words where a goods receipt is what took it, sent to the
// short-close where one posted since has put that act in its place (P5.W5b), and as done where a press
// that was never confirmed landed; and a 204 said as the outcome with what it means. The decision and the
// return have a spec of their own (`purchase-order-decision-dialogs.spec.tsx`), and so has the short-close
// (`close-purchase-order-dialog.spec.tsx`).
//
// The suite runs in node with no DOM, so nothing is pressed in a page. React's `useState` is replaced
// by one that keeps the dialog's failure, reason and tick in `state`, and the frame and the reason's box are
// watched: a case runs the save as the confirm would, and draws the dialog again over what it left.
// `useEffect` keeps what each drawing would run, for the cases that open it again or see it close.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as FormModule from '../../../shared/ui/form';
import { ErrorCodes, type AdministrationPurchaseOrderDetailDto } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { toast } from '../../../shared/ui/toast/toast-store';
import { act } from '../purchase-request-fixtures';
import { orderDetail, orderDraft, orderReturned } from '../purchase-order-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import * as ordersApi from '../api/purchase-orders-api';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { CancelPurchaseOrderDialog, sayPurchaseOrderOutcome } from './PurchaseOrderActionDialogs';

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
  ticked: false,
  /** The reason's box, as the last drawing drew it. */
  box: null as { onChange?: ((event: never) => void) | undefined } | null,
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
      if (initial === false && !state.asked)
        return [state.ticked, (ticked: boolean) => (state.ticked = ticked)];
      if (initial !== null || state.asked) return actual.useState(initial);
      state.asked = true;
      return [state.failure, (failure: unknown) => (state.failure = failure)];
    },
  };
});
vi.mock('../../../shared/ui/form', async (importOriginal) => {
  const actual = await importOriginal<typeof FormModule>();
  const { createElement } = await vi.importActual<typeof ReactModule>('react');
  return {
    ...actual,
    Textarea: (props: Parameters<typeof actual.Textarea>[0]) => {
      state.box = props;
      return createElement(actual.Textarea, props);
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
  cancelPurchaseOrder: vi.fn(),
}));

const P = 'administration.purchaseOrders';
/** One key for the cancel, the short-close and the cancel of a part. */
const CLOSE = 'administrationPurchaseOrder.close';
const frame = vi.mocked(AdministrationDialogFrame);
const cancel = vi.mocked(ordersApi.cancelPurchaseOrder);
const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const told = vi.spyOn(toast, 'info').mockImplementation(() => 'toast');
const onClose = vi.fn();

/** A draft that never took a number, and one that did and was returned, each offering its cancel. */
const DRAFT = orderDraft({ availableActions: [act('cancel', CLOSE)] });
const RETURNED = orderReturned({ availableActions: [act('cancel', CLOSE)] });

const drawn = (
  order: AdministrationPurchaseOrderDetailDto,
  { unread = false, rereading = false, open = true } = {},
): string => {
  state.asked = false;
  state.effects = [];
  return renderScreen({
    element: (
      <CancelPurchaseOrderDialog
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
  });
};
/** The dialog drawn over `order`, and what its drawing would run, run: how many times it closed. */
const settled = (order: AdministrationPurchaseOrderDetailDto, open = true): number => {
  drawn(order, { open });
  for (const effect of state.effects.slice(0, state.own)) effect();
  return onClose.mock.calls.length;
};
const alertBox = (html: string): string | null =>
  /data-administration-refusal=""[^>]*>([\s\S]*?)<\/(?:p|div)>/u.exec(html)?.[1] ?? null;
const pressed = async (order: AdministrationPurchaseOrderDetailDto): Promise<number> => {
  drawn(order);
  await frame.mock.lastCall?.[0].onSave();
  return onClose.mock.calls.length;
};
const stale = new ApiError(ErrorCodes.STALE_DOCUMENT, 'server english', 409);
const forbidden = new ApiError(ErrorCodes.FORBIDDEN, 'server english', 403);

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  state.failure = null;
  state.reason = '';
  state.ticked = false;
});

/** An order of another status that offers its cancel. */
const standing = (
  status: AdministrationPurchaseOrderDetailDto['status'],
  over: Partial<AdministrationPurchaseOrderDetailDto> = {},
): AdministrationPurchaseOrderDetailDto =>
  orderDetail({ status, availableActions: [act('cancel', CLOSE)], ...over });

describe('the cancel of a draft', () => {
  it('asks no reason of one that never took a number, and requires one of one returned', () => {
    expect(drawn(DRAFT)).not.toContain('<textarea');
    const html = drawn(RETURNED);
    expect(html).toContain('<textarea');
    expect(html).toContain(ar(`${P}.fields.cancelReason`));
    const held = (order: AdministrationPurchaseOrderDetailDto): boolean => {
      drawn(order);
      const save = vi.fn(() => Promise.resolve());
      frame.mock.lastCall?.[0].required.guard(save)();
      return save.mock.calls.length === 0;
    };
    state.reason = '   ';
    expect(held(RETURNED)).toBe(true);
    expect(held(DRAFT)).toBe(false);
    state.reason = 'لم يعد مطلوبًا';
    expect(held(RETURNED)).toBe(false);
  });

  it('says what it does, and is a danger confirm beside «إغلاق», so «إلغاء» never stands twice', () => {
    const html = drawn(DRAFT);
    expect(html).toContain(ar(`${P}.dialogs.cancel.title`));
    expect(html).toContain(ar(`${P}.dialogs.cancel.body`));
    expect(frame.mock.lastCall?.[0].saveLabel).toBe(ar(`${P}.acts.cancel`));
    expect(frame.mock.lastCall?.[0].saveVariant).toBe('danger');
    expect(html).toContain(`>${ar('common.close')}<`);
    expect(html).not.toContain(`>${ar('common.cancel')}<`);
    expect(text(drawn(DRAFT, { open: false }))).toBe('');
  });

  it('is sent with the version on the page, and the reason only where one is asked', async () => {
    cancel.mockResolvedValue(orderDraft({ status: 'cancelled' }));
    expect(await pressed({ ...DRAFT, version: 7 })).toBe(1);
    expect(cancel).toHaveBeenLastCalledWith('po-1', { version: 7 });
    drawn(RETURNED);
    state.box?.onChange?.({ target: { value: '  لم يعد مطلوبًا ' } } as never);
    expect(drawn(RETURNED)).toContain('  لم يعد مطلوبًا </textarea>');
    expect(await pressed({ ...RETURNED, version: 9 })).toBe(2);
    expect(cancel).toHaveBeenLastCalledWith('po-1', { version: 9, reason: 'لم يعد مطلوبًا' });
    expect(success.mock.calls).toEqual([
      [ar(`${P}.outcomes.cancelled`)],
      [ar(`${P}.outcomes.cancelled`)],
    ]);
    // A 204: who may cancel orders and not read them is told that this one is out of their reach.
    cancel.mockResolvedValue(undefined);
    await pressed(DRAFT);
    expect(success).toHaveBeenLastCalledWith(
      ar(`${P}.outcomes.cancelled`),
      ar(`${P}.outcomes.gone`),
    );
  });
});

describe('a refused press', () => {
  const refusedWith = async (
    error: unknown,
    order: AdministrationPurchaseOrderDetailDto = DRAFT,
  ): Promise<void> => {
    cancel.mockRejectedValue(error);
    expect(alertBox(drawn(order))).toBeNull();
    expect(await pressed(order)).toBe(0);
    expect(success).not.toHaveBeenCalled();
  };

  it('stays in the dialog, in the reader’s words, and is taken back on the next press', async () => {
    await refusedWith(forbidden);
    const html = drawn(DRAFT);
    expect(alertBox(html)).toBe(errorMessage(forbidden, 'ar'));
    expect(html).not.toContain('server english');
    cancel.mockReturnValue(new Promise(() => undefined));
    void frame.mock.lastCall?.[0].onSave();
    expect(state.failure).toBeNull();
  });

  it('says nothing of a moved version, and waits, until the order has been read again', async () => {
    const waits = (): boolean | undefined => frame.mock.lastCall?.[0].busy;
    await refusedWith(stale);
    for (const unread of [false, true]) {
      expect(alertBox(drawn(DRAFT, { rereading: true, unread }))).toBeNull();
      expect(waits()).toBe(true);
    }
    // The re-read came to nothing: the page is not said to show the order as it is now.
    const behind = alertBox(drawn(DRAFT, { unread: true }));
    expect(behind).toBe(ar(`${P}.refusals.staleUnread`));
    expect(behind).toContain(`«${ar('common.retry')}»`);
    expect(waits()).toBe(false);
    for (const read of [{}, { rereading: true }, { unread: true }]) {
      expect(alertBox(drawn({ ...DRAFT, version: DRAFT.version + 1 }, read))).toBe(
        ar(`${P}.refusals.stale`),
      );
      expect(waits()).toBe(false);
    }
  });

  it('is forgotten with its tick as the dialog closes, and so is the reason, but after a moved version', () => {
    const closed = (error: unknown): void => {
      state.failure = { error, order: RETURNED };
      state.reason = 'لم يعد مطلوبًا';
      state.ticked = true;
      settled(RETURNED, false);
      expect(state.failure).toBeNull();
      // Said of the order as it then stood.
      expect(state.ticked).toBe(false);
    };
    closed(stale);
    expect(state.reason).toBe('لم يعد مطلوبًا');
    closed(forbidden);
    expect(state.reason).toBe('');
  });

  it('closes, saying the order moved on, once its re-read lists the cancel no more', async () => {
    await refusedWith(stale);
    expect(settled(DRAFT)).toBe(0);
    expect(failed).not.toHaveBeenCalled();
    const taken = { ...DRAFT, version: 4, availableActions: [act('cancel', CLOSE, 'outOfReach')] };
    expect(settled(taken)).toBe(1);
    expect(failed).toHaveBeenCalledWith(
      ar('administration.purchaseRequests.refusals.movedTitle'),
      ar(`${P}.refusals.moved`),
    );
  });
});

describe('the cancel of an order that left its draft (P4.W3)', () => {
  const GOES_BACK = ar(`${P}.dialogs.cancel.goesBack`);

  it('says that its quantities go back while it holds any, and asks why', () => {
    for (const none of [DRAFT, RETURNED]) expect(drawn(none)).not.toContain(GOES_BACK);
    for (const status of ['pendingApproval', 'approved', 'issued'] as const) {
      const html = drawn(standing(status));
      expect(text(html), status).toContain(`${ar(`${P}.dialogs.cancel.body`)} ${GOES_BACK}`);
      expect(html, status).toContain('<textarea');
    }
  });

  it('tells whoever cancels one the supplier holds, and waits for the word that nothing arrived', () => {
    const NOT_ARRIVED = ar(`${P}.dialogs.cancel.notArrived`);
    for (const order of [DRAFT, standing('pendingApproval'), standing('approved')]) {
      const html = drawn(order);
      expect(html).not.toContain('data-order-issued');
      expect(html).not.toContain(NOT_ARRIVED);
      expect(frame.mock.lastCall?.[0].saveDisabled).toBe(false);
    }
    const html = drawn(standing('issued'));
    expect(html).toContain('data-order-issued=""');
    expect(html).toContain(ar(`${P}.dialogs.cancel.issued`));
    // The last thing said, right over the confirm.
    expect(html.indexOf(NOT_ARRIVED)).toBeGreaterThan(html.indexOf('</textarea>'));
    expect(frame.mock.lastCall?.[0].saveDisabled).toBe(true);
    state.ticked = true;
    drawn(standing('issued'));
    expect(frame.mock.lastCall?.[0].saveDisabled).toBe(false);
  });

  it('is asked by the order as it now is: a draft submitted meanwhile keeps the dialog, and says so', () => {
    expect(drawn(DRAFT)).not.toContain('<textarea');
    state.reason = 'لم يعد مطلوبًا';
    // Nothing was pressed: the re-read the signal asked for shows the order moved.
    const moved = standing('pendingApproval', { version: 5 });
    expect(settled(moved)).toBe(0);
    const html = drawn(moved);
    expect(html).toContain('لم يعد مطلوبًا</textarea>');
    expect(html).toContain(GOES_BACK);
    expect(settled({ ...RETURNED, version: 5 })).toBe(0);
    expect(failed).not.toHaveBeenCalled();
    expect(told).not.toHaveBeenCalled();
  });
});

describe('a cancel that a draft goods receipt stops (P5 plan §7.10)', () => {
  const RECEIPT = 'WH-0001 · منى سعد · 2026-12-27';
  const SAID = translate('ar', `${P}.refusals.receiptDraft`, { receipt: `\u2068${RECEIPT}\u2069` });
  const TITLE = ar('administration.purchaseRequests.refusals.movedTitle');
  const ISSUED = standing('issued', { version: 6 });
  /** The order as it was: only what stands on it has changed. */
  const HELD = { ...ISSUED, availableActions: [act('cancel', CLOSE, 'draftReceipt')] };
  const refusedOn = async (order: AdministrationPurchaseOrderDetailDto): Promise<void> => {
    cancel.mockRejectedValue(
      new ApiError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 'server english', 422, [
        { field: 'receipts', code: 'draft', message: RECEIPT },
      ]),
    );
    expect(await pressed(order)).toBe(0);
  };

  it('closes in the server’s words, which name the store, the writer and the day, and not as an order that changed', async () => {
    // Read again under the open dialog, before anything was pressed in it.
    expect(settled(HELD)).toBe(0);
    await refusedOn(HELD);
    expect(settled(HELD)).toBe(1);
    expect(failed.mock.calls).toEqual([[TITLE, SAID]]);
  });

  it('says so in the dialog until the order is read again, and the same as it closes', async () => {
    await refusedOn(ISSUED);
    expect(alertBox(drawn(ISSUED))).toBe(SAID);
    expect(settled(ISSUED)).toBe(0);
    expect(settled(HELD)).toBe(1);
    expect(failed.mock.calls).toEqual([[TITLE, SAID]]);
  });

  it('says that the order changed where it did: what refused the press may stand no more', async () => {
    await refusedOn(ISSUED);
    expect(settled({ ...HELD, version: 7 })).toBe(1);
    expect(failed.mock.calls).toEqual([[TITLE, ar(`${P}.refusals.moved`)]]);
  });
});

describe('a cancel that a posted goods receipt overtakes (P5.W5b)', () => {
  const TITLE = ar('administration.purchaseRequests.refusals.movedTitle');
  const POSTED = ar(`${P}.refusals.receiptPosted`);
  const ISSUED = standing('issued', { version: 6 });
  /** The order once goods came on it: a posting moves its version, and it is ended short from then on. */
  const received = (reason?: string): AdministrationPurchaseOrderDetailDto => ({
    ...ISSUED,
    version: 7,
    availableActions: [act('close', CLOSE, reason)],
  });

  it('sends the reader to the short-close, where the page had not read the posting', async () => {
    cancel.mockRejectedValue(stale);
    expect(await pressed(ISSUED)).toBe(0);
    expect(settled(received())).toBe(1);
    // Held in its turn, it is still the act that ends the order.
    expect(settled(received('draftReceipt'))).toBe(2);
    expect(failed.mock.calls).toEqual([
      [TITLE, POSTED],
      [TITLE, POSTED],
    ]);
  });

  it('and in the same words where the page had read it, under the open dialog', async () => {
    expect(settled(received())).toBe(0);
    cancel.mockRejectedValue(
      new ApiError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 'server english', 422, [
        { field: 'receipts', code: 'posted', message: 'server english' },
      ]),
    );
    expect(await pressed(received())).toBe(0);
    expect(cancel).toHaveBeenLastCalledWith('po-1', expect.objectContaining({ version: 7 }));
    expect(settled(received())).toBe(1);
    expect(failed.mock.calls).toEqual([[TITLE, POSTED]]);
  });

  it('but says only that the order moved on where it lists neither act: the last of it came, or it ended', async () => {
    cancel.mockRejectedValue(stale);
    await pressed(ISSUED);
    const closed = { ...ISSUED, version: 7, status: 'closed' as const, availableActions: [] };
    expect(settled(closed)).toBe(1);
    expect(failed.mock.calls).toEqual([[TITLE, ar(`${P}.refusals.moved`)]]);
  });
});

describe('a cancel the server never confirmed (P4.W3)', () => {
  /** The server broke as it answered: the cancel may have landed. */
  const lost = new ApiError(ErrorCodes.INTERNAL, 'server english', 503);
  const cancelled = (cancelledByUserId: string): AdministrationPurchaseOrderDetailDto =>
    orderDetail({ version: 9, status: 'cancelled', cancelledByUserId, availableActions: [] });
  /** The dialog closed on the order as it was read again, and what it said. */
  const closedOver = (order: AdministrationPurchaseOrderDetailDto): unknown[][] => {
    vi.clearAllMocks();
    expect(settled(order)).toBe(1);
    return [...told.mock.calls, ...failed.mock.calls];
  };

  it('closes as done once the order stands cancelled in this reader’s name', async () => {
    cancel.mockRejectedValue(lost);
    expect(await pressed(standing('approved'))).toBe(0);
    expect(settled(standing('approved'))).toBe(0);
    const done = [[ar(`${P}.outcomes.cancelled`), ar(`${P}.dialogs.cancel.landed`)]];
    expect(closedOver(cancelled('u-1'))).toEqual(done);
    // A second press, found stale: the first is what landed.
    state.failure = { error: stale, order: standing('approved') };
    expect(closedOver(cancelled('u-1'))).toEqual(done);
    // Until it has closed, it offers no third, and says no refusal.
    expect(alertBox(drawn(cancelled('u-1')))).toBeNull();
    expect(frame.mock.lastCall?.[0].busy).toBe(true);
  });

  it('says that another person cancelled it where they did, whatever became of this press', async () => {
    cancel.mockRejectedValue(lost);
    await pressed(standing('approved'));
    expect(closedOver(cancelled('u-9'))).toEqual([
      [ar(`${P}.outcomes.cancelled`), ar(`${P}.dialogs.cancel.overtaken`)],
    ]);
    // Refused for the version it carried, it did nothing: the order moved on, and that is all.
    state.failure = { error: stale, order: standing('approved') };
    expect(closedOver(cancelled('u-9'))).toEqual([
      [ar('administration.purchaseRequests.refusals.movedTitle'), ar(`${P}.refusals.moved`)],
    ]);
  });

  it('says nothing of an order cancelled while nothing was pressed here, nor in a closed dialog', () => {
    expect(settled(cancelled('u-1'))).toBe(0);
    state.failure = { error: lost, order: standing('approved') };
    expect(settled(cancelled('u-1'), false)).toBe(0);
    expect(told).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
  });
});

describe('what a press says once it lands', () => {
  it('is the outcome, and on a 204 also that the order is out of reach', () => {
    const t = (key: string): string => translate('ar', key);
    sayPurchaseOrderOutcome(t, 'the outcome', orderDetail());
    expect(success).toHaveBeenLastCalledWith('the outcome');
    sayPurchaseOrderOutcome(t, 'the outcome', undefined);
    expect(success).toHaveBeenLastCalledWith('the outcome', ar(`${P}.outcomes.gone`));
  });
});
