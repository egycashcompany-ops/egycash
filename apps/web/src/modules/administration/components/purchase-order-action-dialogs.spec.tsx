// A purchase order's act dialogs, proven against what they render (P4 plan §9.4): the cancel of a
// draft, whose reason is asked once it has taken a number; sent with the version of the record on the
// page; a refusal said in the dialog, in the reader's words; a record not read again yet, or that could
// not be, never called up to date; closed, saying why, once the order lists the cancel no more, and as
// soon as it is a draft no more, before any press; and a 204 said as the outcome with what it means.
//
// The suite runs in node with no DOM, so nothing is pressed in a page. React's `useState` is replaced
// by one that keeps the dialog's failure and reason in `state`, and the frame and the reason's box are
// watched: a case runs the save as the confirm would, and draws the dialog again over what it left.
// `useEffect` keeps what each drawing would run, for the cases that open it again or see it close.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as FormModule from '../../../shared/ui/form';
import {
  ADMINISTRATION_PURCHASE_ORDER_STATUSES,
  ErrorCodes,
  type AdministrationPurchaseOrderDetailDto,
} from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { toast } from '../../../shared/ui/toast/toast-store';
import { act } from '../purchase-request-fixtures';
import { orderDetail, orderDraft, orderReturned } from '../purchase-order-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import * as ordersApi from '../api/purchase-orders-api';
import * as ordersQueries from '../api/purchase-orders-queries';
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
vi.mock('../api/purchase-orders-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof ordersQueries>();
  return { ...actual, useCancelPurchaseOrder: vi.fn(actual.useCancelPurchaseOrder) };
});

const P = 'administration.purchaseOrders';
const CANCEL = 'administrationPurchaseOrder.cancel';
const frame = vi.mocked(AdministrationDialogFrame);
const cancel = vi.mocked(ordersApi.cancelPurchaseOrder);
const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const onClose = vi.fn();

/** A draft that never took a number, and one that did and was returned, each offering its cancel. */
const DRAFT = orderDraft({ availableActions: [act('cancel', CANCEL)] });
const RETURNED = orderReturned({ availableActions: [act('cancel', CANCEL)] });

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
    keys: [CANCEL],
  });
};
/** The dialog drawn over `order`, and what its drawing would run, run: how many times it closed. */
const settled = (order: AdministrationPurchaseOrderDetailDto, open = true): number => {
  drawn(order, { open });
  // The first clears the dialog as it opens.
  for (const effect of state.effects.slice(1, state.own)) effect();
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
});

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

  it('is gone from a dialog opened again, and so is the reason, but after a moved version', () => {
    const reopened = (error: unknown): void => {
      state.failure = { error, order: RETURNED };
      state.reason = 'لم يعد مطلوبًا';
      drawn(RETURNED);
      state.effects[0]?.();
      expect(state.failure).toBeNull();
    };
    reopened(stale);
    expect(state.reason).toBe('لم يعد مطلوبًا');
    reopened(forbidden);
    expect(state.reason).toBe('');
  });

  it('closes, saying the order moved on, once its re-read lists the cancel no more', async () => {
    await refusedWith(stale);
    expect(settled(DRAFT)).toBe(0);
    expect(failed).not.toHaveBeenCalled();
    const taken = { ...DRAFT, version: 4, availableActions: [act('cancel', CANCEL, 'outOfReach')] };
    expect(settled(taken)).toBe(1);
    expect(failed).toHaveBeenCalledWith(
      ar('administration.purchaseRequests.refusals.movedTitle'),
      ar(`${P}.refusals.moved`),
    );
  });
});

describe('a draft that another person acted on while the dialog is open', () => {
  it('is not cancelled from here once it is submitted, though the server lists the cancel still', () => {
    // Nothing was pressed: the re-read the signal asked for shows the order moved.
    expect(settled(DRAFT)).toBe(0);
    let closed = 0;
    for (const status of ADMINISTRATION_PURCHASE_ORDER_STATUSES) {
      if (status === 'draft') continue;
      const moved = orderDetail({ status, availableActions: [act('cancel', CANCEL)] });
      expect(settled(moved), status).toBe((closed += 1));
      expect(failed.mock.lastCall?.[1], status).toBe(ar(`${P}.refusals.moved`));
    }
    // A dialog that is not open has nothing to close.
    vi.clearAllMocks();
    expect(settled(orderDetail(), false)).toBe(0);
    expect(failed).not.toHaveBeenCalled();
  });

  it('is not said to have moved by the cancel sent from here, which may be signalled before it is answered', () => {
    const ended = { ...DRAFT, status: 'cancelled' as const, availableActions: [] };
    const sent = { isIdle: false, isError: false, isPending: true, mutateAsync: vi.fn() };
    vi.mocked(ordersQueries.useCancelPurchaseOrder).mockReturnValueOnce(sent as never);
    expect(settled(ended)).toBe(0);
    expect(failed).not.toHaveBeenCalled();
    // Over a dialog nothing was pressed in, the same order moved.
    expect(settled(ended)).toBe(1);
  });

  it('asks a reason from then on, when it comes back a draft that took a number', () => {
    expect(drawn(DRAFT)).not.toContain('<textarea');
    expect(drawn({ ...RETURNED, version: 5 })).toContain('<textarea');
    expect(settled({ ...RETURNED, version: 5 })).toBe(0);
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
