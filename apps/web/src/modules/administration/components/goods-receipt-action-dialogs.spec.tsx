// The cancel of a draft goods receipt, proven against what its dialog renders (P5 plan §9.4, §4.4; P5.W3a):
// it says what it leaves and asks for no reason; it is sent with the version on the page and nothing else; a
// version that moved is said once the record is read again; and a press no answer came to that the record
// shows done closes the dialog, in the name it stands in. It names the receipt by its order, for a draft has
// no number.
//
// The suite runs in node with no DOM, so nothing is pressed in a page. React's `useState` is replaced by one
// that keeps the dialog's own states in `state.held`, by their place in it, so a case sets what an earlier
// press left, runs the save as the confirm would, and draws the dialog again over what it left. `useEffect`
// keeps what each drawing would run.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import { ErrorCodes, type AdministrationGoodsReceiptDetailDto } from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { toast } from '../../../shared/ui/toast/toast-store';
import * as receiptsApi from '../api/goods-receipts-api';
import type * as ReceiptQueries from '../api/goods-receipts-queries';
import { receiptCancelled, receiptDraft, receiptPosted } from '../goods-receipt-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { isolatedLabel } from './DocumentAttachments';
import { CancelGoodsReceiptDialog, nameOfGoodsReceipt } from './GoodsReceiptActionDialogs';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
/** The dialog's own states: the refused press, and its opening. */
const FAILURE = 0;
const OWN = 2;
const state = vi.hoisted(() => ({
  held: [] as unknown[],
  asked: 0,
  /** Whether a press is out. */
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
      if (at >= OWN) return actual.useState(initial);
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
vi.mock('../api/goods-receipts-api', async (importOriginal) => ({
  ...(await importOriginal<typeof receiptsApi>()),
  cancelGoodsReceipt: vi.fn(),
}));
vi.mock('../api/goods-receipts-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof ReceiptQueries>();
  return {
    ...actual,
    useCancelGoodsReceipt: () => {
      const mutation = actual.useCancelGoodsReceipt();
      return state.sending ? { ...mutation, isPending: true } : mutation;
    },
  };
});

type Detail = AdministrationGoodsReceiptDetailDto;

const P = 'administration.goodsReceipts';
const REQUEST = 'administration.purchaseRequests';
const CREATE = 'administrationGoodsReceipt.create';

const frame = vi.mocked(AdministrationDialogFrame);
const cancel = vi.mocked(receiptsApi.cancelGoodsReceipt);
const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const told = vi.spyOn(toast, 'info').mockImplementation(() => 'toast');
const onClose = vi.fn();

const DRAFT = receiptDraft();
/** The receipt once it is cancelled, in this reader's name unless another is named. */
const done = (by = 'u-1'): Detail => receiptCancelled({ cancelledByUserId: by });

const drawn = (
  receipt: Detail = DRAFT,
  { unread = false, rereading = false, open = true } = {},
): string => {
  state.asked = 0;
  state.effects = [];
  return renderScreen({
    element: (
      <CancelGoodsReceiptDialog
        open={open}
        onClose={onClose}
        receipt={receipt}
        unread={unread}
        rereading={rereading}
      />
    ),
    route: '/',
    path: '/',
    keys: [CREATE],
  });
};
/** What the drawing over `receipt` would run, run: how many times the dialog closed. */
const settled = (receipt: Detail, open = true): number => {
  drawn(receipt, { open });
  for (const effect of state.effects.slice(0, state.before)) effect();
  return onClose.mock.calls.length;
};
const pressed = async (receipt = DRAFT): Promise<void> => {
  drawn(receipt);
  await frame.mock.lastCall?.[0].onSave();
};
const refusedWith = async (error: unknown): Promise<void> => {
  cancel.mockRejectedValue(error);
  await pressed();
  expect(onClose).not.toHaveBeenCalled();
  expect(success).not.toHaveBeenCalled();
};
const alertBox = (html: string): string | null =>
  /data-administration-refusal=""[^>]*>([\s\S]*?)<\/(?:p|div)>/u.exec(html)?.[1] ?? null;
const busy = (): boolean | undefined => frame.mock.lastCall?.[0].busy;

const stale = new ApiError(ErrorCodes.STALE_DOCUMENT, 'server english', 409);
const forbidden = new ApiError(ErrorCodes.FORBIDDEN, 'server english', 403);
/** The server broke as it answered: the press may have landed. */
const lost = new ApiError(ErrorCodes.INTERNAL, 'server english', 503);

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  state.held = [];
  state.sending = false;
});

describe('the cancel of a goods receipt', () => {
  it('says what it leaves and asks for nothing, in a danger beside «إغلاق»', () => {
    const html = drawn();
    expect(html).toContain(ar(`${P}.dialogs.cancel.body`));
    expect(html).not.toMatch(/<(?:input|select|textarea)\b/u);
    expect(frame.mock.lastCall?.[0]).toMatchObject({
      title: ar(`${P}.acts.cancel`),
      saveLabel: ar(`${P}.acts.cancel`),
      saveVariant: 'danger',
      dismissLabel: ar('common.close'),
      required: { missing: [] },
      busy: false,
    });
    expect(alertBox(html)).toBeNull();
    expect(text(drawn(DRAFT, { open: false }))).toBe('');
  });

  it('sends the version on the page and nothing else, and is told once it lands', async () => {
    cancel.mockResolvedValue(done());
    await pressed();
    expect(cancel).toHaveBeenCalledExactlyOnceWith('gr-1', { version: 2 });
    expect(success).toHaveBeenLastCalledWith(ar(`${P}.outcomes.cancelled`));
    // A 204: whoever may write receipts and not read them.
    cancel.mockResolvedValue(undefined);
    await pressed();
    expect(success).toHaveBeenLastCalledWith(
      ar(`${P}.outcomes.cancelled`),
      ar(`${P}.outcomes.gone`),
    );
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('holds its dialog while it is out', () => {
    state.sending = true;
    drawn();
    expect(busy()).toBe(true);
  });

  it('is named by its order, whose number it goes by before it has one of its own', () => {
    expect(nameOfGoodsReceipt(DRAFT)).toBe(isolatedLabel('PO-2026-000001'));
    expect(nameOfGoodsReceipt(receiptPosted())).toBe('GRN-2026-000001');
  });
});

describe('the cancel refused', () => {
  it('is said in the server’s own code’s words, and may be pressed again', async () => {
    await refusedWith(forbidden);
    expect(alertBox(drawn())).toBe(errorMessage(forbidden, 'ar'));
    expect(busy()).toBe(false);
  });

  it('for a version that moved waits for the re-read, then says what the page shows', async () => {
    await refusedWith(stale);
    expect(alertBox(drawn(DRAFT, { rereading: true }))).toBeNull();
    expect(busy()).toBe(true);
    expect(alertBox(drawn(DRAFT, { unread: true }))).toBe(ar(`${P}.refusals.staleUnread`));
    const now = receiptDraft({ version: 9 });
    expect(alertBox(drawn(now))).toBe(ar(`${P}.refusals.stale`));
    expect(busy()).toBe(false);
    // The next press carries the version the page shows by then.
    cancel.mockClear().mockResolvedValue(done());
    await pressed(now);
    expect(cancel).toHaveBeenCalledExactlyOnceWith('gr-1', { version: 9 });
  });

  it('closes, saying it moved on, once its re-read offers the act no more', () => {
    const posted = receiptPosted({ version: 9 });
    // Nothing was pressed here, so nothing closes the dialog.
    expect(settled(posted)).toBe(0);
    state.held[FAILURE] = { error: forbidden, receipt: DRAFT };
    expect(settled(DRAFT)).toBe(0);
    expect(settled(posted)).toBe(1);
    expect(failed.mock.calls).toEqual([
      [ar(`${REQUEST}.refusals.movedTitle`), ar(`${P}.refusals.moved`)],
    ]);
    expect(told).not.toHaveBeenCalled();
  });
});

describe('the cancel whose record shows it done', () => {
  it('closes as done, in this reader’s name, a second press found stale too', async () => {
    for (const error of [lost, stale]) {
      vi.clearAllMocks();
      await refusedWith(error);
      expect(alertBox(drawn(done()))).toBeNull();
      expect(busy()).toBe(true);
      expect(settled(done())).toBe(1);
      expect(told.mock.calls).toEqual([
        [ar(`${P}.outcomes.cancelled`), ar(`${P}.dialogs.cancel.landed`)],
      ]);
      expect(failed).not.toHaveBeenCalled();
      state.held = [];
    }
  });

  it('says that another did it after a lost answer, and never so of a press that was refused', async () => {
    await refusedWith(lost);
    expect(settled(done('u-9'))).toBe(1);
    expect(told.mock.calls).toEqual([
      [ar(`${P}.outcomes.cancelled`), ar(`${P}.dialogs.cancel.overtaken`)],
    ]);
    state.held = [];
    vi.clearAllMocks();
    await refusedWith(stale);
    expect(settled(done('u-9'))).toBe(1);
    expect(told).not.toHaveBeenCalled();
    expect(failed.mock.calls).toEqual([
      [ar(`${REQUEST}.refusals.movedTitle`), ar(`${P}.refusals.moved`)],
    ]);
  });

  it('says nothing over a dialog that is closed, or in which nothing was pressed', () => {
    expect(settled(done())).toBe(0);
    state.held[FAILURE] = { error: lost, receipt: DRAFT };
    expect(settled(done(), false)).toBe(0);
    expect(told).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
  });
});
