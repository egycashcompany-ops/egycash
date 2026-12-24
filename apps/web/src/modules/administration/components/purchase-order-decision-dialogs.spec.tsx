// The decision on a purchase order and its return for amendment, proven against what their dialogs
// render (P4 plan §9.4; P4.W3): what is decided on said over the choice, the supplier and the two sums;
// a rejection with its reason and what follows from it; a return whose reason is required; each sent
// with the version of the record on the page and as typed; a refusal said in the dialog, a moved
// version keeping what was typed; a decision on an order that moves under it asked for again;
// closed, saying why, once a refused press finds the act gone, and as done where a press that was never
// confirmed landed in this reader's name, which the next opening does not say again.
//
// The suite runs in node with no DOM, so nothing is pressed in a page. React's `useState` is replaced
// by one that keeps the dialog's own states in `state.held`, by their place in it, so a case sets what
// the reader chose and typed, runs the save as the confirm would, and draws the dialog again over what
// it left. `useEffect` keeps what each drawing would run.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import {
  ErrorCodes,
  type AdministrationPurchaseOrderDetailDto,
  type ApprovalTrailDto,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatMoney } from '../../../shared/lib/format';
import { toast } from '../../../shared/ui/toast/toast-store';
import { act, pendingTrail } from '../purchase-request-fixtures';
import { orderDetail, orderReturned } from '../purchase-order-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import * as ordersApi from '../api/purchase-orders-api';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { DecidePurchaseOrderDialog, ReturnPurchaseOrderDialog } from './PurchaseOrderActionDialogs';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
const state = vi.hoisted(() => ({
  /** The dialog's own states, by their place: `own` of them, before those of what it draws. */
  held: [] as unknown[],
  own: 0,
  asked: 0,
  /** Whether a press of the decision is out: the first state its dialog asks for (`usePress`). */
  sending: false,
  effects: [] as (() => unknown)[],
  /** How many of the last drawing's effects are the dialog's own. */
  before: 0,
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useEffect: (effect: () => unknown) => void state.effects.push(effect),
    useState: (initial: unknown) => {
      const at = state.asked++;
      if (at < 0) return [state.sending, (next: boolean) => (state.sending = next)];
      if (at >= state.own) return actual.useState(initial);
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
vi.mock('../api/purchase-orders-api', async (importOriginal) => ({
  ...(await importOriginal<typeof ordersApi>()),
  decidePurchaseOrder: vi.fn(),
  returnPurchaseOrder: vi.fn(),
}));

const P = 'administration.purchaseOrders';
const REQUEST = 'administration.purchaseRequests';
const APPROVE = 'administrationPurchaseOrder.approve';
const frame = vi.mocked(AdministrationDialogFrame);
const decide = vi.mocked(ordersApi.decidePurchaseOrder);
const giveBack = vi.mocked(ordersApi.returnPurchaseOrder);
const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const told = vi.spyOn(toast, 'info').mockImplementation(() => 'toast');
const onClose = vi.fn();

const WAITING = orderDetail({
  version: 7,
  status: 'pendingApproval',
  approvalTrail: pendingTrail(),
  availableActions: [act('decide', APPROVE), act('return', APPROVE)],
});

type Which = 'decide' | 'return';
const DIALOG = { decide: DecidePurchaseOrderDialog, return: ReturnPurchaseOrderDialog } as const;
/** Where each dialog keeps its refused press: after the choice and the words, or after the reason. */
const FAILURE = { decide: 2, return: 1 } as const;

const drawn = (
  which: Which,
  order: AdministrationPurchaseOrderDetailDto = WAITING,
  { unread = false, rereading = false, open = true } = {},
): string => {
  const Dialog = DIALOG[which];
  state.own = FAILURE[which] + 1;
  state.asked = which === 'decide' ? -1 : 0;
  state.effects = [];
  return renderScreen({
    element: (
      <Dialog open={open} onClose={onClose} order={order} unread={unread} rereading={rereading} />
    ),
    route: '/',
    path: '/',
    keys: [APPROVE],
  });
};
/** What the drawing over `order` would run, run: how many times the dialog closed. */
const settled = (
  which: Which,
  order: AdministrationPurchaseOrderDetailDto,
  open = true,
): number => {
  drawn(which, order, { open });
  for (const effect of state.effects.slice(0, state.before)) effect();
  return onClose.mock.calls.length;
};
/** «approve» or «reject», chosen on the order as it stands at `version`. */
const chosen = (choice: 'approved' | 'rejected', version = WAITING.version): unknown => ({
  choice,
  version,
});
const pressed = async (which: Which, order = WAITING): Promise<void> => {
  drawn(which, order);
  await frame.mock.lastCall?.[0].onSave();
};
/** Whether the confirm would send, or stop to mark what is missing. */
const held = (which: Which): boolean => {
  drawn(which);
  const save = vi.fn(() => Promise.resolve());
  frame.mock.lastCall?.[0].required.guard(save)();
  return save.mock.calls.length === 0;
};
const alertBox = (html: string): string | null =>
  /data-administration-refusal=""[^>]*>([\s\S]*?)<\/(?:p|div)>/u.exec(html)?.[1] ?? null;

const stale = new ApiError(ErrorCodes.STALE_DOCUMENT, 'server english', 409);
const settledFirst = new ApiError(
  ErrorCodes.ADMINISTRATION_APPROVAL_NOT_PENDING,
  'server english',
  422,
);
/** The server broke as it answered: the press may have landed. */
const lost = new ApiError(ErrorCodes.INTERNAL, 'server english', 503);

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  state.held = [];
  state.sending = false;
});

describe('the decision on an order', () => {
  it('says what is decided on: the supplier, the net and the final total', () => {
    const html = drawn('decide');
    const sum = html.split('data-order-decide-sum=""')[1]?.split('</dl>')[0] ?? '';
    expect(text(sum)).toContain('المورد الأول');
    expect(text(sum)).toContain(
      `${ar(`${P}.totals.net`)}${text(formatMoney(WAITING.netTotal, 'EGP', 'ar'))}`,
    );
    expect(text(sum)).toContain(
      `${ar(`${P}.totals.final`)}${text(formatMoney(WAITING.finalTotal, 'EGP', 'ar'))}`,
    );
    // Over the choice, which comes with nothing chosen.
    expect(html.indexOf('data-order-decide-sum')).toBeLessThan(html.indexOf('role="radiogroup"'));
    expect(html).not.toContain('aria-checked="true"');
    expect(html).toContain(ar(`${P}.dialogs.decide.title`));
    expect(text(drawn('decide', WAITING, { open: false }))).toBe('');
  });

  it('asks for the choice, and for the reason of a rejection, whose end it says', () => {
    const rejecting = ar(`${P}.dialogs.decide.rejecting`);
    expect(held('decide')).toBe(true);
    expect(frame.mock.lastCall?.[0].saveLabel).toBe(ar(`${REQUEST}.dialogs.decide.confirm`));
    state.held = [chosen('approved')];
    expect(held('decide')).toBe(false);
    const approving = drawn('decide');
    expect(approving).not.toContain(rejecting);
    expect(approving).toContain(ar(`${REQUEST}.dialogs.decide.comment`));
    expect(frame.mock.lastCall?.[0].saveLabel).toBe(ar('common.approve'));
    expect(frame.mock.lastCall?.[0].saveVariant).toBe('primary');
    state.held = [chosen('rejected'), '   '];
    expect(held('decide')).toBe(true);
    const html = drawn('decide');
    expect(html).toContain(rejecting);
    expect(html).toContain(ar(`${REQUEST}.fields.rejectionReason`));
    expect(frame.mock.lastCall?.[0].saveLabel).toBe(ar('common.reject'));
    expect(frame.mock.lastCall?.[0].saveVariant).toBe('danger');
    state.held = [chosen('rejected'), 'السعر مرتفع'];
    expect(held('decide')).toBe(false);
  });

  it('is asked for again where the order changes under it, and is never sent for what it became', async () => {
    decide.mockResolvedValue(orderDetail());
    // Returned, changed and submitted again while the dialog was open: another sum, under a choice made.
    const now = { ...WAITING, version: 10, netTotal: 9525, finalTotal: 9525 };
    state.held = [chosen('approved'), 'موافق'];
    expect(alertBox(drawn('decide'))).toBeNull();
    const html = drawn('decide', now);
    expect(alertBox(html)).toBe(ar(`${P}.refusals.stale`));
    expect(html).not.toContain('aria-checked="true"');
    expect(html).toContain('موافق</textarea>');
    await pressed('decide', now);
    expect(decide).not.toHaveBeenCalled();
    state.held[0] = chosen('approved', 10);
    expect(alertBox(drawn('decide', now))).toBeNull();
    await pressed('decide', now);
    expect(decide.mock.lastCall?.[1]).toMatchObject({ version: 10, decision: 'approved' });
  });

  it('stands while it is being sent, though the page has the order it made before the answer', async () => {
    const after = { ...WAITING, version: 8 };
    let answer = (_order: AdministrationPurchaseOrderDetailDto): void => undefined;
    decide.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    state.held = [chosen('approved'), 'موافق'];
    const press = pressed('decide');
    await vi.waitFor(() => expect(decide).toHaveBeenCalledOnce());
    const html = drawn('decide', after);
    expect(alertBox(html)).toBeNull();
    expect(html).toContain('aria-checked="true"');
    expect(frame.mock.lastCall?.[0].busy).toBe(true);
    answer(after);
    await press;
    // Told and closed: nothing is said of the version it moved, and nothing of it waits.
    expect(onClose).toHaveBeenCalledOnce();
    expect(alertBox(drawn('decide', after))).toBeNull();
    settled('decide', after, false);
    expect(state.held.slice(0, 2)).toEqual([null, '']);
  });

  it('is sent with the version on the page and the words as typed, or none', async () => {
    decide.mockResolvedValue(orderDetail());
    // Pressed with nothing chosen, it sends nothing.
    await pressed('decide');
    expect(decide).not.toHaveBeenCalled();
    state.held = [chosen('approved'), '   '];
    await pressed('decide');
    expect(decide).toHaveBeenLastCalledWith('po-1', {
      version: 7,
      decision: 'approved',
      comment: null,
    });
    expect(onClose).toHaveBeenCalledOnce();
    expect(success).toHaveBeenLastCalledWith(ar(`${REQUEST}.outcomes.decided`));
    state.held = [chosen('rejected', 9), ' السعر مرتفع '];
    // Who may decide and not read the order is told that it is out of their reach.
    decide.mockResolvedValue(undefined);
    await pressed('decide', { ...WAITING, version: 9 });
    expect(decide).toHaveBeenLastCalledWith('po-1', {
      version: 9,
      decision: 'rejected',
      comment: ' السعر مرتفع ',
    });
    expect(success).toHaveBeenLastCalledWith(
      ar(`${REQUEST}.outcomes.decided`),
      ar(`${P}.outcomes.gone`),
    );
  });
});

describe('the return of an order for amendment', () => {
  it('says what becomes of the order, and asks why', () => {
    const html = drawn('return');
    expect(html).toContain(ar(`${P}.dialogs.return.title`));
    expect(html).toContain(ar(`${P}.dialogs.return.body`));
    expect(html).toContain(ar(`${P}.fields.returnReason`));
    expect(frame.mock.lastCall?.[0].saveLabel).toBe(ar(`${REQUEST}.dialogs.return.confirm`));
    expect(frame.mock.lastCall?.[0].saveVariant).toBeUndefined();
    state.held = ['  '];
    expect(held('return')).toBe(true);
    state.held = ['راجعوا الكمية'];
    expect(held('return')).toBe(false);
  });

  it('is sent with the version on the page and its reason, and says that the order went back', async () => {
    giveBack.mockResolvedValue(orderReturned());
    state.held = [' راجعوا الكمية '];
    await pressed('return');
    expect(giveBack).toHaveBeenLastCalledWith('po-1', { version: 7, reason: 'راجعوا الكمية' });
    expect(success).toHaveBeenLastCalledWith(ar(`${P}.returnedNotice`));
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe('a press of either that was refused', () => {
  const REFUSED = { decide, return: giveBack } as const;
  const TYPED = {
    decide: [chosen('rejected'), 'السعر مرتفع'],
    return: ['راجعوا الكمية'],
  } as const;

  it('stays in the dialog, in the reader’s words, and a moved version waits for its re-read', async () => {
    for (const which of ['decide', 'return'] as const) {
      REFUSED[which].mockRejectedValue(settledFirst);
      state.held = [...TYPED[which]];
      await pressed(which);
      expect(onClose, which).not.toHaveBeenCalled();
      expect(alertBox(drawn(which)), which).toBe(errorMessage(settledFirst, 'ar'));
      REFUSED[which].mockRejectedValue(stale);
      await pressed(which);
      expect(alertBox(drawn(which, WAITING, { rereading: true })), which).toBeNull();
      expect(frame.mock.lastCall?.[0].busy, which).toBe(true);
      expect(alertBox(drawn(which, WAITING, { unread: true })), which).toBe(
        ar(`${P}.refusals.staleUnread`),
      );
      const html = drawn(which, { ...WAITING, version: 8 });
      expect(alertBox(html), which).toBe(ar(`${P}.refusals.stale`));
      expect(frame.mock.lastCall?.[0].busy, which).toBe(false);
      // What was typed is there still.
      expect(html, which).toContain(`${TYPED[which].at(-1) as string}</textarea>`);
      expect(success, which).not.toHaveBeenCalled();
    }
  });

  it('is forgotten as the dialog closes, but the words typed over a moved version stay', () => {
    for (const which of ['decide', 'return'] as const) {
      const words = FAILURE[which] - 1;
      for (const [error, kept] of [
        [stale, TYPED[which].at(-1)],
        [settledFirst, ''],
      ] as const) {
        state.held = [...TYPED[which], { error, order: WAITING }];
        settled(which, WAITING, false);
        expect(state.held[words], which).toBe(kept);
        expect(state.held[FAILURE[which]], which).toBeNull();
        // The choice is made anew, on the order as it now is.
        if (which === 'decide') expect(state.held[0]).toBeNull();
      }
    }
    // So do those of a decision the order moved under before it was pressed.
    state.held = [...TYPED.decide];
    settled('decide', { ...WAITING, version: 8 }, false);
    expect(state.held).toEqual([null, TYPED.decide[1], null]);
    state.held = [...TYPED.decide];
    settled('decide', WAITING, false);
    expect(state.held).toEqual([null, '', null]);
  });

  it('closes, saying the order moved on, once its re-read lists the act no more', () => {
    for (const which of ['decide', 'return'] as const) {
      vi.clearAllMocks();
      const gone = {
        ...WAITING,
        version: 8,
        availableActions: [act(which, APPROVE, 'notYourStep')],
      };
      expect(settled(which, gone), which).toBe(0);
      state.held = [...TYPED[which], { error: settledFirst, order: WAITING }];
      expect(settled(which, WAITING), which).toBe(0);
      expect(settled(which, gone), which).toBe(1);
      expect(failed.mock.calls, which).toEqual([
        [ar(`${REQUEST}.refusals.movedTitle`), ar(`${P}.refusals.moved`)],
      ]);
      expect(told, which).not.toHaveBeenCalled();
      state.held = [];
    }
  });
});

describe('a press of either that the server never confirmed', () => {
  const decidedBy = (id: string): ApprovalTrailDto => {
    const trail = pendingTrail();
    return {
      ...trail,
      steps: trail.steps.map((step, at) =>
        at === 0
          ? { ...step, outcome: 'approved' as const, decidedBy: { id, name: 'سارة نبيل' } }
          : step,
      ),
    };
  };

  it('closes as done once a step of the round is decided in this reader’s name', () => {
    const after = (id: string): AdministrationPurchaseOrderDetailDto => ({
      ...WAITING,
      version: 8,
      approvalTrail: decidedBy(id),
      availableActions: [act('decide', APPROVE, 'separationOfDuties')],
    });
    // Over a dialog nothing was pressed in, it says nothing.
    expect(settled('decide', after('u-1'))).toBe(0);
    const press = { error: lost, order: WAITING };
    state.held = [chosen('approved'), '', press];
    expect(settled('decide', after('u-1'), false)).toBe(0);
    state.held = [chosen('approved'), '', press];
    expect(settled('decide', after('u-1'))).toBe(1);
    expect(told.mock.calls).toEqual([
      [ar(`${REQUEST}.outcomes.decided`), ar(`${P}.dialogs.decide.landed`)],
    ]);
    expect(failed).not.toHaveBeenCalled();
    // Decided by another: the act is gone, and nothing is said to be done.
    expect(settled('decide', after('u-9'))).toBe(2);
    expect(told).toHaveBeenCalledOnce();
    expect(failed).toHaveBeenCalledOnce();
  });

  it('closes as done once the order came back in this reader’s name since the press', () => {
    const after = (returnedByUserId: string): AdministrationPurchaseOrderDetailDto =>
      orderReturned({ version: 8, returnedByUserId, availableActions: [] });
    state.held = ['راجعوا الكمية', { error: lost, order: WAITING }];
    expect(settled('return', after('u-1'))).toBe(1);
    expect(told.mock.calls).toEqual([
      [ar(`${P}.returnedNotice`), ar(`${P}.dialogs.return.landed`)],
    ]);
    expect(settled('return', after('u-9'))).toBe(2);
    expect(told).toHaveBeenCalledOnce();
    expect(failed).toHaveBeenCalledOnce();
  });

  it('offers its confirm no more once the record shows it, and is not told again on the next opening', () => {
    const landed = {
      decide: { ...WAITING, version: 8, approvalTrail: decidedBy('u-1') },
      return: orderReturned({ version: 8, returnedByUserId: 'u-1' }),
    };
    for (const which of ['decide', 'return'] as const) {
      vi.clearAllMocks();
      // Its second press was refused for the version the first one had moved.
      const press = { error: stale, order: WAITING };
      state.held = which === 'decide' ? [chosen('rejected'), 'سبب', press] : ['سبب', press];
      const html = drawn(which, landed[which]);
      expect(alertBox(html), which).toBeNull();
      expect(frame.mock.lastCall?.[0].busy, which).toBe(true);
      expect(settled(which, landed[which]), which).toBe(1);
      settled(which, landed[which], false);
      // What was done is told once: the act, listed again in a new round, opens on a clean dialog.
      const again = { ...landed[which], availableActions: WAITING.availableActions, version: 11 };
      expect(settled(which, again), which).toBe(1);
      expect(told, which).toHaveBeenCalledOnce();
      expect(drawn(which, again), which).toContain('></textarea>');
      state.held = [];
    }
  });
});
