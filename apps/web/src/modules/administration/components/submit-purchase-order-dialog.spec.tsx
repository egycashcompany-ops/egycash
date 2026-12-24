// A draft purchase order's submission (P4 plan §4.4, §9.4; P4.W2), proven against what it renders: the
// sum it is approved by and the sum it comes to; nothing checked before the press, which sends the
// version on the page; everything the draft still lacks in one alert, each line by its item and a
// request by its number, since the record numbers no line; a moved version never called up to date until
// it is read again; and a press that no answer came to, told by what the re-read shows: it landed,
// another's did, or the order moved on.
//
// The suite runs in node with no DOM, so nothing is pressed in a page. React's `useState` is replaced
// by one that keeps the dialog's failure in `state`, and the frame is watched: a case runs the save as
// the confirm would, and draws the dialog again over what it left. `useEffect` keeps what each drawing
// would run, for the cases that open it again or see it close.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import { ErrorCodes, type AdministrationPurchaseOrderDetailDto } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatMoney, formatNumber } from '../../../shared/lib/format';
import { toast } from '../../../shared/ui/toast/toast-store';
import { act } from '../purchase-request-fixtures';
import { orderDetail, orderDraft, orderLine, orderSource } from '../purchase-order-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import * as ordersApi from '../api/purchase-orders-api';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { SubmitPurchaseOrderDialog, submissionAlert } from './SubmitPurchaseOrderDialog';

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
  submitPurchaseOrder: vi.fn(),
}));

const P = 'administration.purchaseOrders';
const R = 'administration.rfqs.refusals';
const EDIT = 'administrationPurchaseOrder.edit';
const frame = vi.mocked(AdministrationDialogFrame);
const submit = vi.mocked(ordersApi.submitPurchaseOrder);
const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const info = vi.spyOn(toast, 'info').mockImplementation(() => 'toast');
const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const onClose = vi.fn();

const DRAFT = orderDraft({
  availableActions: [act('edit', EDIT), act('submit', EDIT)],
  netTotal: 1250,
  finalTotal: 1475,
  lines: [
    orderLine({ sources: [orderSource(), orderSource({ purchaseRequestNumber: null })] }),
    orderLine({ lineId: 'l-2', itemName: { ar: 'أقلام', en: 'Pens' } }),
  ],
});
/** The same order once it stands submitted, by this reader (`u-1`) unless another is named. */
const standing = (submittedBy = 'u-1'): AdministrationPurchaseOrderDetailDto =>
  orderDetail({ status: 'pendingApproval', version: 4, submittedBy, availableActions: [] });

const drawn = (
  order: AdministrationPurchaseOrderDetailDto = DRAFT,
  { unread = false, rereading = false, open = true } = {},
): string => {
  state.asked = false;
  state.effects = [];
  return renderScreen({
    element: (
      <SubmitPurchaseOrderDialog
        open={open}
        onClose={onClose}
        order={order}
        unread={unread}
        rereading={rereading}
      />
    ),
    route: '/',
    path: '/',
    keys: [EDIT],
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
const pressed = async (order = DRAFT): Promise<number> => {
  drawn(order);
  await frame.mock.lastCall?.[0].onSave();
  return onClose.mock.calls.length;
};
const refusedWith = async (error: unknown): Promise<void> => {
  submit.mockRejectedValue(error);
  expect(await pressed()).toBe(0);
  expect(success).not.toHaveBeenCalled();
};
const stale = new ApiError(ErrorCodes.STALE_DOCUMENT, 'server english', 409);
const crashed = new ApiError(ErrorCodes.INTERNAL, 'server english', 500);

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  state.failure = null;
});

describe('the submission of a draft', () => {
  it('says what it does, and both sums: the one it is approved by and the one it comes to', () => {
    const html = drawn();
    expect(html).toContain(ar(`${P}.dialogs.submit.title`));
    expect(html).toContain(ar(`${P}.dialogs.submit.body`));
    const sums = text(html.split('data-order-submit-sum=""')[1]?.split('</dl>')[0] ?? '');
    expect(sums).toContain(`${ar(`${P}.totals.net`)}${formatMoney(1250, 'EGP', 'ar')}`);
    expect(sums).toContain(`${ar(`${P}.totals.final`)}${formatMoney(1475, 'EGP', 'ar')}`);
    expect(frame.mock.lastCall?.[0].saveLabel).toBe(ar(`${P}.dialogs.submit.confirm`));
    expect(alertBox(html)).toBeNull();
    expect(text(drawn(DRAFT, { open: false }))).toBe('');
  });

  it('is sent with the version on the page and nothing else, whatever the draft lacks', async () => {
    submit.mockResolvedValue(standing());
    const bare = { ...DRAFT, version: 7, expectedDeliveryAt: null, lines: [] };
    expect(await pressed(bare)).toBe(1);
    expect(submit).toHaveBeenCalledExactlyOnceWith('po-1', { version: 7 });
    expect(success.mock.calls).toEqual([[ar(`${P}.outcomes.submitted`)]]);
    // A 204: who may write orders and not read them is told that this one is out of their reach.
    submit.mockResolvedValue(undefined);
    await pressed();
    expect(success).toHaveBeenLastCalledWith(
      ar(`${P}.outcomes.submitted`),
      ar(`${P}.outcomes.gone`),
    );
  });
});

describe('a refused submission', () => {
  const blocked = (details: { field: string; code: string; message?: string }[]): ApiError =>
    new ApiError(
      ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
      'server english',
      422,
      details.map((detail) => ({ message: 'server english', ...detail })),
    );
  /** What an alert says of a name: kept in its own direction inside the sentence. */
  const isolated = (name: string): string => `\u2068${name}\u2069`;

  it('says all that is missing at once, each line by its item, and a request by its number', async () => {
    await refusedWith(
      blocked([
        { field: 'expectedDeliveryAt', code: 'missing' },
        { field: 'lines.1.deliveryWarehouseId', code: 'missing' },
        { field: 'lines.0.sources.0.qty', code: 'qtyTooLarge', message: '2' },
        { field: 'lines.0.sources.1.qty', code: 'qtyTooLarge', message: '0' },
      ]),
    );
    const [paper, pens, two] = [isolated('ورق تصوير'), isolated('أقلام'), formatNumber(2, 'ar')];
    expect(alertBox(drawn())).toBe(
      [
        ar(`${P}.refusals.deliveryMissing`),
        ar(`${R}.onItem`, { item: pens, words: ar(`${P}.refusals.warehouseMissing`) }),
        ar(`${R}.onSource`, {
          item: paper,
          number: isolated('PR-2026-000014'),
          words: ar(`${P}.lines.takenSource`, { qty: two }),
        }),
        // A request the reader may not know by its number is named by its item alone.
        ar(`${R}.onItem`, { item: paper, words: ar(`${P}.lines.takenSourceNone`) }),
      ].join('\n'),
    );
    // Each on a line of its own, for there may be one of every line of the order.
    expect(drawn()).toMatch(
      /<p role="alert" data-administration-refusal="" class="whitespace-pre-line /u,
    );
  });

  it('names the chain nobody set by its number, and falls to the code’s own words for the rest', async () => {
    const chain = new ApiError(ErrorCodes.ADMINISTRATION_APPROVAL_CHAIN_MISSING, 'x', 422, [
      { field: 'approval', code: 'noChain', message: '3' },
    ]);
    await refusedWith(chain);
    expect(alertBox(drawn())).toBe(ar(`${P}.refusals.chain.noChain`, { n: formatNumber(3, 'ar') }));
    const forbidden = new ApiError(ErrorCodes.FORBIDDEN, 'x', 403);
    await refusedWith(forbidden);
    const html = drawn();
    expect(alertBox(html)).toBe(errorMessage(forbidden, 'ar'));
    expect(html).not.toContain('server english');
    submit.mockReturnValue(new Promise(() => undefined));
    void frame.mock.lastCall?.[0].onSave();
    expect(state.failure).toBeNull();
  });

  it('is named by the lines it was refused for, whatever the page shows since', async () => {
    const t = (key: string, params?: Record<string, string | number>): string =>
      translate('ar', key, params);
    const error = blocked([{ field: 'lines.1.itemId', code: 'x' }]);
    const missing = blocked([{ field: 'lines.1.deliveryWarehouseId', code: 'missing' }]);
    expect(submissionAlert(null, false, 'ar', t)).toBeNull();
    expect(submissionAlert({ error: missing, order: DRAFT }, false, 'ar', t)).toContain('أقلام');
    expect(submissionAlert({ error, order: DRAFT }, false, 'ar', t)).toBe(
      errorMessage(error, 'ar'),
    );
    // Another's edit put the pens first: the words are still of the line that was refused.
    await refusedWith(missing);
    const since = drawn({ ...DRAFT, version: 4, lines: [...DRAFT.lines].reverse() });
    expect(alertBox(since)).toContain('أقلام');
    expect(alertBox(since)).not.toContain('ورق تصوير');
  });

  it('says nothing of a moved version, and waits, until the order has been read again', async () => {
    const waits = (): boolean | undefined => frame.mock.lastCall?.[0].busy;
    await refusedWith(stale);
    expect(alertBox(drawn(DRAFT, { rereading: true }))).toBeNull();
    expect(waits()).toBe(true);
    expect(alertBox(drawn(DRAFT, { unread: true }))).toBe(ar(`${P}.refusals.staleUnread`));
    expect(waits()).toBe(false);
    expect(alertBox(drawn({ ...DRAFT, version: 4 }))).toBe(ar(`${P}.refusals.stale`));
    expect(waits()).toBe(false);
  });

  it('is forgotten as the dialog closes', () => {
    state.failure = { error: stale, order: DRAFT };
    expect(settled(DRAFT)).toBe(0);
    expect(state.failure).not.toBeNull();
    settled(DRAFT, false);
    expect(state.failure).toBeNull();
  });
});

describe('a press that no answer came to', () => {
  const outcome = ar(`${P}.outcomes.submitted`);

  it('is told by the re-read: it landed in this reader’s name, and the dialog closes', async () => {
    await refusedWith(crashed);
    // Not read again yet: nothing says so, and the dialog stays with its words.
    expect(settled(DRAFT)).toBe(0);
    expect(alertBox(drawn())).toBe(errorMessage(crashed, 'ar'));
    expect(settled(standing())).toBe(1);
    expect(info).toHaveBeenCalledExactlyOnceWith(outcome, ar(`${P}.dialogs.submit.landed`));
    expect(failed).not.toHaveBeenCalled();
    // Until it has closed, it offers no second press and says no refusal.
    expect(alertBox(drawn(standing()))).toBeNull();
    expect(frame.mock.lastCall?.[0].busy).toBe(true);
  });

  it('or that another person’s did, before it', async () => {
    await refusedWith(crashed);
    expect(settled(standing('u-boss'))).toBe(1);
    expect(info).toHaveBeenCalledExactlyOnceWith(outcome, ar(`${P}.dialogs.submit.overtaken`));
    expect(failed).not.toHaveBeenCalled();
  });

  it('or that the order moved on some other way, which is no submission', async () => {
    await refusedWith(crashed);
    expect(settled(orderDraft({ status: 'cancelled', version: 4 }))).toBe(1);
    expect(info).not.toHaveBeenCalled();
    expect(failed).toHaveBeenCalledWith(
      ar('administration.purchaseRequests.refusals.movedTitle'),
      ar(`${P}.refusals.moved`),
    );
  });

  it('is this reader’s too when the first answer was lost and the second press found it stale', async () => {
    await refusedWith(stale);
    expect(settled(standing())).toBe(1);
    expect(info).toHaveBeenCalledExactlyOnceWith(outcome, ar(`${P}.dialogs.submit.landed`));
    // Refused, and submitted by another: theirs is not called the outcome of this press.
    vi.clearAllMocks();
    state.failure = { error: stale, order: DRAFT };
    expect(settled(standing('u-boss'))).toBe(1);
    expect(info).not.toHaveBeenCalled();
    expect(failed).toHaveBeenCalledOnce();
  });
});

describe('a draft another person submitted while the dialog is open', () => {
  it('is refused at the press, and the dialog closes saying the order moved', async () => {
    // Nothing is lost by a press here, so nothing closes the dialog before one.
    expect(settled(standing('u-boss'))).toBe(0);
    await refusedWith(new ApiError(ErrorCodes.ADMINISTRATION_INVALID_TRANSITION, 'x', 422));
    expect(settled(standing('u-boss'))).toBe(1);
    expect(failed.mock.lastCall?.[1]).toBe(ar(`${P}.refusals.moved`));
    expect(info).not.toHaveBeenCalled();
  });

  it('has nothing to close in a dialog that is not open', () => {
    state.failure = { error: crashed, order: DRAFT };
    expect(settled(standing(), false)).toBe(0);
    expect(info).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
  });
});
