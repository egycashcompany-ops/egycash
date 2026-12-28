// The issue of an approved order to its supplier (P4 plan §8.2, §9.4; P4.W4), proven against what it
// renders: what it records and what comes after it; a warning of the paper, for an order not printed
// since its approval or last printed before a part of it was cancelled, which never holds the confirm;
// the version on the page sent and nothing else; a moved version never called up to date until it is
// read again; and a press that no answer came to, told by the day of the issue the re-read shows: it
// landed, another's did, or the order moved on.
//
// The suite runs in node with no DOM, so nothing is pressed in a page. React's `useState` is replaced
// by one that keeps the dialog's failure in `state`, and the frame is watched: a case runs the save as
// the confirm would, and draws the dialog again over what it left. `useEffect` keeps what each drawing
// would run, for the cases that open it again or see it close.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import { ErrorCodes, type AdministrationPurchaseOrderDetailDto } from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { toast } from '../../../shared/ui/toast/toast-store';
import { act } from '../purchase-request-fixtures';
import { orderDetail } from '../purchase-order-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import * as ordersApi from '../api/purchase-orders-api';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { IssuePurchaseOrderDialog } from './PurchaseOrderActionDialogs';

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
  issuePurchaseOrder: vi.fn(),
}));

const P = 'administration.purchaseOrders';
const ISSUE = 'administrationPurchaseOrder.issue';
const frame = vi.mocked(AdministrationDialogFrame);
const issue = vi.mocked(ordersApi.issuePurchaseOrder);
const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const info = vi.spyOn(toast, 'info').mockImplementation(() => 'toast');
const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const onClose = vi.fn();

/** An order approved and printed, which its reader may issue. */
const APPROVED = orderDetail({
  status: 'approved',
  issuedAt: null,
  issuedByUserId: null,
  printCount: 1,
  lastPrintedAt: '2026-12-20T08:00:00.000Z',
  availableActions: [act('issue', ISSUE)],
});
/** The same order once it was issued, by this reader (`u-1`) unless another is named. */
const issued = (
  issuedByUserId = 'u-1',
  over: Partial<AdministrationPurchaseOrderDetailDto> = {},
): AdministrationPurchaseOrderDetailDto =>
  orderDetail({ version: 4, issuedByUserId, availableActions: [], ...over });

const drawn = (
  order: AdministrationPurchaseOrderDetailDto = APPROVED,
  { unread = false, rereading = false, open = true } = {},
): string => {
  state.asked = false;
  state.effects = [];
  return renderScreen({
    element: (
      <IssuePurchaseOrderDialog
        open={open}
        onClose={onClose}
        order={order}
        unread={unread}
        rereading={rereading}
      />
    ),
    route: '/',
    path: '/',
    keys: [ISSUE],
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
/** What it warns of, by its name and its words, or null. */
const warned = (html: string): (string | undefined)[] | null =>
  /<p role="status" data-order-issue-warning="(\w+)"[^>]*>([^<]*)<\/p>/u.exec(html)?.slice(1) ??
  null;
const pressed = async (order = APPROVED): Promise<number> => {
  drawn(order);
  await frame.mock.lastCall?.[0].onSave();
  return onClose.mock.calls.length;
};
const refusedWith = async (error: unknown): Promise<void> => {
  issue.mockRejectedValue(error);
  expect(await pressed()).toBe(0);
  expect(success).not.toHaveBeenCalled();
};
const stale = new ApiError(ErrorCodes.STALE_DOCUMENT, 'server english', 409);
const crashed = new ApiError(ErrorCodes.INTERNAL, 'server english', 500);
const refused = new ApiError(ErrorCodes.ADMINISTRATION_INVALID_TRANSITION, 'server english', 422);
const MOVED = [
  ar('administration.purchaseRequests.refusals.movedTitle'),
  ar(`${P}.refusals.moved`),
];

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  state.failure = null;
});

describe('the issue of an approved order', () => {
  it('says what it records and what comes after it, over a primary «إصدار»', () => {
    const html = drawn();
    expect(html).toContain(ar(`${P}.dialogs.issue.title`));
    expect(html).toContain(ar(`${P}.dialogs.issue.body`));
    expect(html).not.toContain('data-order-issue-warning');
    expect(alertBox(html)).toBeNull();
    const { saveLabel, saveVariant, dismissLabel } = frame.mock.lastCall?.[0] ?? {};
    expect(saveLabel).toBe('إصدار');
    expect([saveVariant, dismissLabel]).toEqual([undefined, undefined]);
    expect(text(drawn(APPROVED, { open: false }))).toBe('');
  });

  it('warns of an order with no paper, or whose paper a cancel has overtaken, and never waits for it', async () => {
    issue.mockResolvedValue(issued());
    const cut = { remainderCancelledAt: '2026-12-20T09:00:00.000Z' };
    let presses = 0;
    for (const [over, warning] of [
      [{ printCount: 0, lastPrintedAt: null }, 'notPrinted'],
      [cut, 'printedBeforeCut'],
      [{ ...cut, printCount: 2, lastPrintedAt: '2026-12-20T10:00:00.000Z' }, null],
    ] as const) {
      const order = { ...APPROVED, ...over };
      const html = drawn(order);
      expect(warned(html), String(warning)).toEqual(
        warning === null ? null : [warning, ar(`${P}.dialogs.issue.${warning}`)],
      );
      // Read after what the issue does, by the reader and by who cannot see its colour.
      if (warning !== null) {
        expect(html.indexOf('data-order-issue-warning')).toBeGreaterThan(
          html.indexOf(ar(`${P}.dialogs.issue.body`)),
        );
      }
      const { saveDisabled, required, busy } = frame.mock.lastCall?.[0] ?? {};
      expect([saveDisabled ?? false, required?.missing, busy]).toEqual([false, [], false]);
      presses += 1;
      expect(await pressed(order)).toBe(presses);
    }
    expect(issue).toHaveBeenCalledTimes(3);
  });

  it('is sent with the version on the page and nothing else', async () => {
    issue.mockResolvedValue(issued());
    expect(await pressed({ ...APPROVED, version: 7 })).toBe(1);
    expect(issue).toHaveBeenCalledExactlyOnceWith('po-1', { version: 7 });
    expect(success.mock.calls).toEqual([[ar(`${P}.outcomes.issued`)]]);
    // A 204: who may issue orders and not read them is told that this one is out of their reach.
    issue.mockResolvedValue(undefined);
    await pressed();
    expect(success).toHaveBeenLastCalledWith(ar(`${P}.outcomes.issued`), ar(`${P}.outcomes.gone`));
  });
});

describe('a refused issue', () => {
  it('stays in the dialog, in the reader’s words, and is taken back on the next press', async () => {
    const forbidden = new ApiError(ErrorCodes.FORBIDDEN, 'server english', 403);
    await refusedWith(forbidden);
    // Out of this reader's reach, and still an order they were offered to issue.
    expect(settled(APPROVED)).toBe(0);
    expect(alertBox(drawn())).toBe(errorMessage(forbidden, 'ar'));
    issue.mockReturnValue(new Promise(() => undefined));
    void frame.mock.lastCall?.[0].onSave();
    expect(state.failure).toBeNull();
  });

  it('waits for an order whose part was cancelled, says it moved, and sends the version it then has', async () => {
    const waits = (): boolean | undefined => frame.mock.lastCall?.[0].busy;
    await refusedWith(stale);
    expect(alertBox(drawn(APPROVED, { rereading: true }))).toBeNull();
    expect(waits()).toBe(true);
    expect(alertBox(drawn(APPROVED, { unread: true }))).toBe(ar(`${P}.refusals.staleUnread`));
    expect(waits()).toBe(false);
    const cut = { ...APPROVED, version: 5, remainderCancelledAt: '2026-12-20T09:00:00.000Z' };
    const html = drawn(cut);
    expect(alertBox(html)).toBe(ar(`${P}.refusals.stale`));
    expect(waits()).toBe(false);
    // The paper in hand no longer says what is ordered.
    expect(warned(html)?.[0]).toBe('printedBeforeCut');
    issue.mockResolvedValue(issued());
    expect(await pressed(cut)).toBe(1);
    expect(issue).toHaveBeenLastCalledWith('po-1', { version: 5 });
  });

  it('closes, saying the order moved on, once it was cancelled or issued by another', async () => {
    const cancelled: AdministrationPurchaseOrderDetailDto = {
      ...APPROVED,
      version: 4,
      status: 'cancelled',
      availableActions: [],
    };
    for (const order of [cancelled, issued('u-boss')]) {
      vi.clearAllMocks();
      await refusedWith(refused);
      expect(settled(APPROVED)).toBe(0);
      expect(settled(order)).toBe(1);
      expect(failed.mock.calls).toEqual([MOVED]);
      // Refused, it did nothing: another's issue is not called the outcome of this press.
      expect(info).not.toHaveBeenCalled();
    }
  });

  it('is forgotten as the dialog closes', () => {
    state.failure = { error: stale, order: APPROVED };
    expect(settled(APPROVED)).toBe(0);
    expect(state.failure).not.toBeNull();
    settled(APPROVED, false);
    expect(state.failure).toBeNull();
  });
});

describe('an issue that no answer came to', () => {
  const outcome = ar(`${P}.outcomes.issued`);
  /** The dialog closed on the order as it was read again, and what it said. */
  const closedOver = (order: AdministrationPurchaseOrderDetailDto): unknown[][] => {
    vi.clearAllMocks();
    expect(settled(order)).toBe(1);
    return [...info.mock.calls, ...failed.mock.calls];
  };

  it('is told by the re-read: it landed in this reader’s name, or another person’s did', async () => {
    await refusedWith(crashed);
    // Not read again yet: nothing says so, and the dialog stays with its words.
    expect(settled(APPROVED)).toBe(0);
    expect(alertBox(drawn())).toBe(errorMessage(crashed, 'ar'));
    expect(closedOver(issued())).toEqual([[outcome, ar(`${P}.dialogs.issue.landed`)]]);
    expect(closedOver(issued('u-boss'))).toEqual([[outcome, ar(`${P}.dialogs.issue.overtaken`)]]);
    // Until it has closed, it offers no second press and says no refusal.
    expect(alertBox(drawn(issued()))).toBeNull();
    expect(frame.mock.lastCall?.[0].busy).toBe(true);
  });

  it('is told by the day of the issue, which an order cancelled since still has', async () => {
    await refusedWith(crashed);
    expect(closedOver(issued('u-1', { status: 'cancelled' }))).toEqual([
      [outcome, ar(`${P}.dialogs.issue.landed`)],
    ]);
    // Cancelled before anybody issued it, it was never issued.
    const never = issued('u-1', { status: 'cancelled', issuedAt: null, issuedByUserId: null });
    expect(closedOver(never)).toEqual([MOVED]);
  });

  it('is this reader’s too when the second press found the order moved', () => {
    for (const error of [stale, refused]) {
      state.failure = { error, order: APPROVED };
      expect(closedOver(issued())).toEqual([[outcome, ar(`${P}.dialogs.issue.landed`)]]);
    }
  });

  it('says nothing of an order issued while nothing was pressed here, nor in a closed dialog', () => {
    expect(settled(issued())).toBe(0);
    state.failure = { error: crashed, order: APPROVED };
    expect(settled(issued(), false)).toBe(0);
    expect(info).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
  });
});
