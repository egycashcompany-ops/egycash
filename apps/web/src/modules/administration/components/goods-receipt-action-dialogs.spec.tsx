// A goods receipt's posting and its cancel, proven against what their dialogs render (P5 plan §9.4, §4.4;
// P5.W3a, P5.W4b). The posting puts stock in and no act takes it back, so its dialog says first what is added
// and what puts a mistake right, or that nothing is and why; then the page's two warnings again; then what is
// accepted, line by line, and never what was refused, nor a cost. It is sent with the version on the page,
// a missing reason or not, and held whenever the record as it now is offers no posting, with its reason. A
// press no answer came to is not sent again on the same reading, over a close too; its confirm stays shut
// while the record could not be read again; and one that landed closes the dialog, in the name it stands in.
// The cancel says what it leaves and asks for no reason. Both name the receipt by its order, for a draft has
// no number.
//
// The suite runs in node with no DOM, so nothing is pressed in a page. React's `useState` is replaced by one
// that keeps the dialog's own states in `state.held`, by their place in it, so a case sets what an earlier
// press left, runs the save as the confirm would, and draws the dialog again over what it left. `useEffect`
// keeps what each drawing would run.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import {
  ErrorCodes,
  type AdministrationGoodsReceiptDetailDto,
  type ApiErrorDetail,
  type Locale,
} from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { ApiError, post } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber } from '../../../shared/lib/format';
import { toast } from '../../../shared/ui/toast/toast-store';
import * as receiptsApi from '../api/goods-receipts-api';
import type * as ReceiptQueries from '../api/goods-receipts-queries';
import {
  ENDED_ORDER_ACTS,
  receiptCancelled,
  receiptDraft,
  receiptLine,
  receiptPosted,
} from '../goods-receipt-fixtures';
import { act } from '../purchase-request-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { isolatedLabel } from './DocumentAttachments';
import {
  CancelGoodsReceiptDialog,
  PostGoodsReceiptDialog,
  nameOfGoodsReceipt,
} from './GoodsReceiptActionDialogs';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
/** The posting's own states: the refused press, its opening, the lost press, and the version last seen. */
const FAILURE = 0;
const LOST = 2;
const SEEN = 3;
const state = vi.hoisted(() => ({
  held: [] as unknown[],
  own: 0,
  asked: 0,
  /** Whether a press is out: the posting asks for it first (`usePress`), the cancel reads its mutation. */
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
vi.mock('../api/goods-receipts-api', async (importOriginal) => ({
  ...(await importOriginal<typeof receiptsApi>()),
  postGoodsReceipt: vi.fn(),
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
type Which = 'post' | 'cancel';

const P = 'administration.goodsReceipts';
const REQUEST = 'administration.purchaseRequests';
const CREATE = 'administrationGoodsReceipt.create';
const SENT = {
  post: vi.mocked(receiptsApi.postGoodsReceipt),
  cancel: vi.mocked(receiptsApi.cancelGoodsReceipt),
} as const;
const OUTCOME = { post: `${P}.outcomes.posted`, cancel: `${P}.outcomes.cancelled` } as const;
const ACTS = ['post', 'cancel'] as const;

const frame = vi.mocked(AdministrationDialogFrame);
const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const told = vi.spyOn(toast, 'info').mockImplementation(() => 'toast');
const onClose = vi.fn();

const DRAFT = receiptDraft();
/** The receipt once each act is done to it, in this reader's name unless another is named. */
const done = (which: Which, by = 'u-1'): Detail =>
  which === 'post'
    ? receiptPosted({ postedByUserId: by })
    : receiptCancelled({ cancelledByUserId: by });

interface Drawn {
  unread?: boolean;
  rereading?: boolean;
  open?: boolean;
  locale?: Locale;
}
const drawn = (
  which: Which,
  receipt: Detail = DRAFT,
  { unread = false, rereading = false, open = true, locale = 'ar' }: Drawn = {},
): string => {
  // The posting asks first whether its press is out, and keeps two states more than the cancel.
  state.asked = which === 'post' ? -1 : 0;
  state.own = which === 'post' ? 4 : 2;
  state.effects = [];
  const Dialog = which === 'post' ? PostGoodsReceiptDialog : CancelGoodsReceiptDialog;
  return renderScreen({
    element: (
      <Dialog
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
    locale,
  });
};
/** What the drawing over `receipt` would run, run: how many times the dialog closed. */
const settled = (which: Which, receipt: Detail, open = true, read: Drawn = {}): number => {
  drawn(which, receipt, { ...read, open });
  for (const effect of state.effects.slice(0, state.before)) effect();
  return onClose.mock.calls.length;
};
const pressed = async (which: Which, receipt = DRAFT): Promise<void> => {
  drawn(which, receipt);
  await frame.mock.lastCall?.[0].onSave();
};
const refusedWith = async (which: Which, error: unknown, receipt = DRAFT): Promise<void> => {
  SENT[which].mockRejectedValue(error);
  await pressed(which, receipt);
  expect(onClose).not.toHaveBeenCalled();
  expect(success).not.toHaveBeenCalled();
};
/** Whether the confirm may be pressed, in the drawing made last. */
const free = (): boolean => {
  const props = frame.mock.lastCall?.[0];
  return props?.busy === false && props.saveDisabled !== true;
};
const alertBox = (html: string): string | null =>
  /data-administration-refusal=""[^>]*>([\s\S]*?)<\/(?:p|div)>/u.exec(html)?.[1] ?? null;
/** A detail as a case gives it: a message is a figure, and what else the server says is never shown. */
type Detailed = Omit<ApiErrorDetail, 'message'> & Partial<ApiErrorDetail>;
const refusal = (code: string, status: number, details: Detailed[] = []): ApiError =>
  new ApiError(
    code,
    'server english',
    status,
    details.map((detail) => ({ message: 'server english', ...detail })),
  );
/** A line's sentence, as a screen that numbers no line says it: by its item. */
const ofItem = (name: string, words: string): string =>
  ar('administration.rfqs.refusals.onItem', { item: isolatedLabel(name), words });
const d = (key: string): string => ar(`${P}.dialogs.post.${key}`);
const SAYS = ['body', 'nothingAccepted', 'nothingKept'] as const;
/** Which of the three the dialog says of itself first. */
const saysIn = (html: string): string[] => SAYS.filter((key) => html.includes(d(key)));
const sumOf = (html: string): string =>
  html.split('data-receipt-post-sum=""')[1]?.split('</dl>')[0] ?? '';
/** The lines the dialog lists, each as its reader reads it. */
const moves = (html: string): string[] =>
  (html.split('data-receipt-moves=""')[1]?.split('</ol>')[0] ?? '')
    .split('<li ')
    .slice(1)
    .map((row) => text(`<li ${row}`));

const stale = refusal(ErrorCodes.STALE_DOCUMENT, 409);
const forbidden = refusal(ErrorCodes.FORBIDDEN, 403);
/** The server broke as it answered: the press may have landed. */
const lost = refusal(ErrorCodes.INTERNAL, 503);
const PAPER = DRAFT.lines[0]?.itemName.ar ?? '';
const PENS = DRAFT.lines[1]?.itemName.ar ?? '';
/** The draft again, its version raised, with the acts given. */
const later = (...acts: ReturnType<typeof act>[]): Detail =>
  receiptDraft({ version: 9, availableActions: acts });

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  state.held = [];
  state.sending = false;
});

describe('what the posting says before it is pressed', () => {
  it('is what is added and what puts a mistake right, at which store and of which order', () => {
    const html = drawn('post');
    expect(frame.mock.lastCall?.[0]).toMatchObject({
      title: d('title'),
      saveLabel: ar(`${P}.acts.post`),
      size: 'lg',
      required: { missing: [] },
    });
    expect(saysIn(html)).toEqual(['body']);
    const sum = text(sumOf(html));
    for (const [label, value] of [
      [ar('administration.stockAdjustments.fields.warehouse'), DRAFT.warehouse.name.ar],
      [ar('administration.stockAdjustments.fields.warehouseCode'), DRAFT.warehouse.code],
      [ar('administration.purchaseOrders.sections.order'), DRAFT.purchaseOrderNumber],
      [ar('administration.openingBalances.dialogs.post.items'), formatNumber(2, 'ar')],
    ] as const) {
      expect(sum).toContain(`${label}${value}`);
    }
    expect(alertBox(html)).toBeNull();
    expect(free()).toBe(true);
    // It asks for nothing.
    expect(html).not.toMatch(/<(?:input|select|textarea)\b/u);
    expect(text(drawn('post', DRAFT, { open: false }))).toBe('');
  });

  it('adds up what is accepted unit by unit, and lists each line under it, in the reader’s language', () => {
    const more = receiptLine({ lineId: 'gl-3', itemId: 'i-3', acceptedQty: 1500, toComeQty: 2000 });
    const record = { ...DRAFT, lines: [...DRAFT.lines, more] };
    for (const [locale, ream, box] of [
      ['ar', 'رزمة', 'علبة'],
      ['en', 'Ream', 'Box'],
    ] as const) {
      const html = drawn('post', record, { locale });
      // Ten of the twelve boxes that came: the two refused are no stock.
      expect(sumOf(html)).toContain(
        [
          [1550, ream],
          [10, box],
        ]
          .map(([qty, unit]) =>
            isolatedLabel(`${formatNumber(Number(qty), locale)} ${String(unit)}`),
          )
          .join(' · '),
      );
      expect(moves(html)).toEqual(
        record.lines.map(
          ({ itemName, itemCode, acceptedQty, unitName }) =>
            `${itemName[locale]} ${itemCode}${formatNumber(acceptedQty, locale)} ${unitName?.[locale] ?? ''}`,
        ),
      );
      expect(html).not.toContain(translate(locale, `${P}.dialogs.post.notKept`));
    }
  });

  it('leaves out a line refused whole, of which nothing entered the store', () => {
    const refused = receiptLine({ acceptedQty: 0, rejectedQty: 50, reasonCode: 'damaged' });
    const [, pens] = DRAFT.lines;
    if (pens === undefined) throw new Error('the draft has two lines');
    const html = drawn('post', { ...DRAFT, lines: [refused, pens] });
    expect(saysIn(html)).toEqual(['body']);
    expect(moves(html)).toHaveLength(1);
    expect(moves(html)[0]).toContain(PENS);
    expect(text(sumOf(html))).toContain(
      `${ar('administration.openingBalances.dialogs.post.items')}${formatNumber(1, 'ar')}`,
    );
    expect(sumOf(html)).not.toContain('رزمة');
    // It is not an item that no store keeps.
    expect(html).not.toContain(d('notKept'));
  });

  it('says of a delivery refused whole that nothing is added, and is posted all the same', () => {
    const lines = DRAFT.lines.map((line) => ({
      ...line,
      acceptedQty: 0,
      rejectedQty: line.deliveredQty,
    }));
    const html = drawn('post', { ...DRAFT, lines });
    expect(saysIn(html)).toEqual(['nothingAccepted']);
    expect(html).not.toContain('data-receipt-moves');
    for (const label of ['items', 'totals']) {
      expect(text(sumOf(html))).not.toContain(
        ar(`administration.openingBalances.dialogs.post.${label}`),
      );
    }
    expect(html).toContain(DRAFT.purchaseOrderNumber);
    expect(free()).toBe(true);
  });

  it('says of what no store keeps that no balance changes, under the list where some of it is', () => {
    const [paper, pens] = DRAFT.lines;
    if (paper === undefined || pens === undefined) throw new Error('the draft has two lines');
    const unkept = { ...pens, stockTracked: false };
    const some = drawn('post', { ...DRAFT, lines: [paper, unkept] });
    expect(saysIn(some)).toEqual(['body']);
    expect(moves(some)).toHaveLength(1);
    expect(sumOf(some)).not.toContain('علبة');
    expect(text(sumOf(some))).toContain(
      `${ar('administration.openingBalances.dialogs.post.items')}${formatNumber(1, 'ar')}`,
    );
    expect(some.indexOf(d('notKept'))).toBeGreaterThan(some.indexOf('data-receipt-moves=""'));
    const none = drawn('post', { ...DRAFT, lines: [unkept] });
    expect(saysIn(none)).toEqual(['nothingKept']);
    expect(none).not.toContain('data-receipt-moves');
    expect(none).not.toContain(d('notKept'));
    // The order takes it off what is to come: it is posted.
    expect(free()).toBe(true);
    // One that is on file no more says nothing of who keeps it: it is not left out in silence.
    const unknown = drawn('post', { ...DRAFT, lines: [{ ...paper, stockTracked: null }] });
    expect(moves(unknown)).toHaveLength(1);
  });

  it('goes by what the posting did, once somebody else posted it under the open dialog', () => {
    const [paper, pens] = receiptPosted().lines;
    if (paper === undefined || pens === undefined) throw new Error('the receipt has two lines');
    // Who keeps an item is told of a draft alone: both lines say null of it now.
    expect([paper.stockTracked, pens.stockTracked]).toEqual([null, null]);
    const html = drawn('post', receiptPosted({ lines: [paper, { ...pens, movedStock: false }] }));
    expect(moves(html)).toHaveLength(1);
    expect(saysIn(html)).toEqual(['body']);
    expect(html).toContain(d('notKept'));
  });

  it('says of a draft with no line that it has none, and leaves the refusal to the server', () => {
    const html = drawn('post', receiptDraft({ lines: [] }));
    expect(html).toContain(ar(`${P}.noLines`));
    expect(saysIn(html)).toEqual([]);
    expect(html).not.toContain('data-receipt-moves');
    expect(free()).toBe(true);
  });

  it('holds no press for a reason nobody gave, which it marks under its line', () => {
    const lines = [receiptLine({ acceptedQty: 40, rejectedQty: 10, reasonCode: null })];
    const html = drawn('post', { ...DRAFT, lines });
    expect(moves(html)[0]).toContain(ar(`${P}.lines.reasonMissing`));
    expect(html.match(/role="note" data-receipt-mark=""/gu)).toHaveLength(1);
    expect(free()).toBe(true);
  });

  it('says once more what may count the goods twice: another draft, and the same note', () => {
    const written = { writtenBy: { ar: 'هبة سالم', en: 'Heba Salem' }, day: '2026-12-18' };
    expect(drawn('post')).not.toContain('data-receipt-note');
    const html = drawn(
      'post',
      receiptDraft({
        otherDrafts: [{ id: 'gr-7', ...written }],
        sameNoteReceipts: [
          { id: 'gr-8', number: 'GRN-2026-000008', status: 'posted', opens: true, ...written },
        ],
        // Whoever approved the order has no such button to press: the note of it is the page's.
        mayPost: false,
      }),
    );
    expect([...html.matchAll(/data-receipt-note="([^"]*)"/gu)].map(([, which]) => which)).toEqual([
      'otherDraft',
      'sameNote',
    ]);
    // Another tab, for the dialog is not left by it.
    for (const id of ['gr-7', 'gr-8']) {
      expect(html).toMatch(
        new RegExp(`href="/administration/goods-receipts/${id}" target="_blank"`, 'u'),
      );
    }
    expect(html.indexOf('data-receipt-note')).toBeLessThan(html.indexOf('data-receipt-post-sum'));
    // They hold nothing. (The first link drawn makes React ask every component its name, with no props.)
    expect(html).toMatch(/<button(?![^>]*disabled="")[^>]*data-administration-save=""/u);
  });
});

describe('what each act sends', () => {
  it('is the version on the page and nothing else, and is told once it lands', async () => {
    for (const which of ACTS) {
      SENT[which].mockResolvedValue(done(which));
      await pressed(which);
      expect(SENT[which], which).toHaveBeenCalledExactlyOnceWith('gr-1', { version: 2 });
      expect(success, which).toHaveBeenLastCalledWith(ar(OUTCOME[which]));
      // A 204: whoever may write receipts and not read them.
      SENT[which].mockResolvedValue(undefined);
      await pressed(which);
      expect(success, which).toHaveBeenLastCalledWith(ar(OUTCOME[which]), ar(`${P}.outcomes.gone`));
      state.held = [];
    }
    expect(onClose).toHaveBeenCalledTimes(4);
  });

  it('is the version the page shows by the next press, whose answer alone is said', async () => {
    const now = receiptDraft({ version: 9 });
    for (const which of ACTS) {
      await refusedWith(which, stale);
      await refusedWith(which, forbidden, now);
      expect(SENT[which], which).toHaveBeenLastCalledWith('gr-1', { version: 9 });
      expect(alertBox(drawn(which, now)), which).toBe(errorMessage(forbidden, 'ar'));
      // The refusal before is not left standing while the next press is out.
      SENT[which].mockImplementation(() => {
        expect(state.held[FAILURE], which).toBeNull();
        return Promise.resolve(done(which));
      });
      await pressed(which, now);
      expect(success, which).toHaveBeenCalledOnce();
      vi.clearAllMocks();
      state.held = [];
    }
  });

  it('holds its dialog while it is out, though the page already shows what it made', () => {
    for (const which of ACTS) {
      drawn(which);
      state.sending = true;
      // The posting's record moves before the answer comes, by its own press: not a word of a moved version.
      const html = drawn(which, which === 'post' ? done(which) : DRAFT);
      expect(frame.mock.lastCall?.[0].busy, which).toBe(true);
      expect(alertBox(html), which).toBeNull();
      state.sending = false;
      state.held = [];
    }
  });

  it('is a cancel that says what it leaves, in a danger beside «إغلاق», and asks for no reason', () => {
    const html = drawn('cancel');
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
    expect(text(drawn('cancel', DRAFT, { open: false }))).toBe('');
  });

  it('is named by its order, whose number it goes by before it has one of its own', () => {
    expect(nameOfGoodsReceipt(DRAFT)).toBe(isolatedLabel('PO-2026-000001'));
    expect(nameOfGoodsReceipt(receiptPosted())).toBe('GRN-2026-000001');
  });
});

describe('a posting refused for what the receipt says', () => {
  const blocked = (details: Detailed[]): ApiError =>
    refusal(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, details);

  it('names each line by its item, and stays for another press', async () => {
    await refusedWith(
      'post',
      blocked([
        { field: 'lines.0.reasonCode', code: 'missing' },
        { field: 'lines.1.reason', code: 'required' },
        { field: 'lines.1.acceptedQty', code: 'qtyTooLarge', message: '7' },
      ]),
    );
    expect(alertBox(drawn('post'))).toBe(
      [
        ofItem(PAPER, ar(`${P}.lines.reasonMissing`)),
        ofItem(PENS, ar(`${P}.lines.reasonWordsMissing`)),
        ofItem(PENS, ar(`${P}.refusals.qtyTooLarge`, { qty: formatNumber(7, 'ar') })),
      ].join('\n'),
    );
    expect(free()).toBe(true);
    // In the reader's own language, the item's name too.
    const english = alertBox(drawn('post', DRAFT, { locale: 'en' }));
    expect(english).toContain(isolatedLabel(DRAFT.lines[0]?.itemName.en ?? ''));
    expect(english).not.toContain(PAPER);
  });

  it('says an item that is retired, and one whose unit changed since', async () => {
    for (const [code, status, detail, words] of [
      [ErrorCodes.ADMINISTRATION_ITEM_INACTIVE, 422, 'inactive', `${P}.refusals.itemInactive`],
      [
        ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED,
        409,
        'unitChanged',
        `${P}.refusals.unitChanged`,
      ],
    ] as const) {
      await refusedWith('post', refusal(code, status, [{ field: 'lines.1.itemId', code: detail }]));
      expect(alertBox(drawn('post')), code).toBe(ofItem(PENS, ar(words)));
      expect(free(), code).toBe(true);
      state.held = [];
    }
  });

  it('names the lines it was refused for, whatever the page shows since', async () => {
    await refusedWith('post', blocked([{ field: 'lines.1.reasonCode', code: 'missing' }]));
    const since = { ...DRAFT, lines: [...DRAFT.lines].reverse() };
    expect(alertBox(drawn('post', since))).toBe(ofItem(PENS, ar(`${P}.lines.reasonMissing`)));
  });

  it('says what names no line in its own words, the approver’s among them', async () => {
    const own = refusal(ErrorCodes.ADMINISTRATION_SEPARATION_OF_DUTIES, 403, [
      { field: 'actor', code: 'A2' },
    ]);
    const retired = refusal(ErrorCodes.ADMINISTRATION_WAREHOUSE_INACTIVE, 422);
    const notReady = refusal(ErrorCodes.ADMINISTRATION_STOCK_ROW_NOT_READY, 409);
    for (const [error, words] of [
      [blocked([{ field: 'lines', code: 'noLines' }]), ar(`${P}.refusals.noLines`)],
      [own, ar(`${P}.reasons.separationOfDuties`)],
      [retired, errorMessage(retired, 'ar')],
      [notReady, errorMessage(notReady, 'ar')],
    ] as const) {
      await refusedWith('post', error);
      expect(alertBox(drawn('post')), error.code).toBe(words);
      expect(free(), error.code).toBe(true);
      state.held = [];
    }
  });
});

describe('an act refused for a receipt that moved', () => {
  it('waits for the re-read, then says what the page shows', async () => {
    for (const which of ACTS) {
      await refusedWith(which, stale);
      expect(alertBox(drawn(which, DRAFT, { rereading: true })), which).toBeNull();
      expect(free(), which).toBe(false);
      expect(alertBox(drawn(which, receiptDraft({ version: 9 }))), which).toBe(
        ar(`${P}.refusals.stale`),
      );
      expect(free(), which).toBe(true);
      state.held = [];
    }
  });

  it('is not said to stand on the page where the re-read came to nothing', async () => {
    for (const which of ACTS) {
      await refusedWith(which, stale);
      expect(alertBox(drawn(which, DRAFT, { unread: true })), which).toBe(
        ar(`${P}.refusals.staleUnread`),
      );
      state.held = [];
    }
  });

  it('closes once its re-read offers the act no more, saying it moved on', () => {
    for (const which of ACTS) {
      const now = later(act(which === 'post' ? 'cancel' : 'post', CREATE));
      vi.clearAllMocks();
      // Nothing was pressed here, so nothing closes the dialog.
      expect(settled(which, now), which).toBe(0);
      state.held[FAILURE] = { error: forbidden, receipt: DRAFT };
      expect(settled(which, DRAFT), which).toBe(0);
      expect(settled(which, now), which).toBe(1);
      expect(failed.mock.calls, which).toEqual([
        [ar(`${REQUEST}.refusals.movedTitle`), ar(`${P}.refusals.moved`)],
      ]);
      expect(told, which).not.toHaveBeenCalled();
      state.held = [];
    }
  });

  it('closes a posting whose order took no more goods since, by that reason and not as a changed receipt', () => {
    state.held[FAILURE] = { error: forbidden, receipt: DRAFT };
    // The order ended and the receipt did not move: its version is the one pressed on.
    expect(settled('post', receiptDraft({ availableActions: ENDED_ORDER_ACTS }))).toBe(1);
    expect(failed.mock.calls).toEqual([
      [ar(`${REQUEST}.refusals.movedTitle`), ar(`${P}.reasons.notReceivable`)],
    ]);
  });

  it('is said where the version moves under a posting nobody pressed yet, and the press is not held', async () => {
    drawn('post');
    const now = receiptDraft({
      version: 3,
      lines: [receiptLine({ deliveredQty: 40, acceptedQty: 40 })],
    });
    const html = drawn('post', now);
    expect(alertBox(html)).toBe(ar(`${P}.refusals.stale`));
    // What it lists is what the next press adds.
    expect(moves(html)[0]).toContain(formatNumber(40, 'ar'));
    expect(free()).toBe(true);
    SENT.post.mockResolvedValue(done('post'));
    await pressed('post', now);
    expect(SENT.post).toHaveBeenCalledExactlyOnceWith('gr-1', { version: 3 });
    // Pressed on, or closed and opened again, it is a version they have seen.
    expect(state.held[SEEN]).toBe(3);
    state.held = [];
    state.held[SEEN] = 2;
    settled('post', now, false);
    expect(alertBox(drawn('post', now))).toBeNull();
  });

  it('is held where the record lists no posting to press, its version moved or not, and says why', () => {
    for (const [now, why] of [
      [receiptPosted({ version: 9, postedByUserId: 'u-9' }), `${P}.refusals.moved`],
      [receiptCancelled({ version: 9 }), `${P}.refusals.moved`],
      // The order ended while the dialog stood open: the receipt is as it was.
      [receiptDraft({ availableActions: ENDED_ORDER_ACTS }), `${P}.reasons.notReceivable`],
      [
        receiptDraft({ availableActions: [act('post', CREATE, 'outOfReach')] }),
        `${P}.reasons.outOfReach`,
      ],
      [later(act('post', CREATE, 'separationOfDuties')), `${P}.reasons.separationOfDuties`],
    ] as const) {
      drawn('post');
      expect(alertBox(drawn('post', now)), why).toBe(ar(why));
      expect(free(), why).toBe(false);
      state.held = [];
    }
  });

  it('marks no line as over what is to come once its order has ended: nothing is to come of any', () => {
    const html = drawn(
      'post',
      receiptDraft({
        purchaseOrderStatus: 'closed',
        availableActions: ENDED_ORDER_ACTS,
        lines: [receiptLine({ toComeQty: 0 })],
      }),
    );
    expect(moves(html)).toHaveLength(1);
    expect(html).not.toContain('data-receipt-mark');
  });
});

describe('a posting no answer came to', () => {
  it('is not sent again before the record is read again, and may be once that shows it undone', async () => {
    await refusedWith('post', lost);
    expect(alertBox(drawn('post', DRAFT, { rereading: true }))).toBeNull();
    expect(free()).toBe(false);
    expect(alertBox(drawn('post'))).toBe(errorMessage(lost, 'ar'));
    expect(free()).toBe(true);
  });

  it('waits still in a dialog closed and opened again, and is told there where it landed', async () => {
    await refusedWith('post', lost);
    settled('post', DRAFT, false, { rereading: true });
    expect(state.held[FAILURE]).toBeNull();
    drawn('post', DRAFT, { rereading: true });
    expect(free()).toBe(false);
    expect(settled('post', done('post'))).toBe(1);
    expect(told.mock.calls).toEqual([[ar(OUTCOME.post), d('landed')]]);
    // Told once: the next opening is on a clean dialog.
    settled('post', done('post'), false);
    expect(state.held[LOST]).toBeNull();
  });

  it('closes the dialog opened again where the reading shows the receipt cancelled, and says it moved on', async () => {
    await refusedWith('post', lost);
    settled('post', DRAFT, false, { rereading: true });
    drawn('post', DRAFT, { rereading: true });
    expect(settled('post', receiptCancelled({ version: 9 }))).toBe(1);
    expect(failed.mock.calls).toEqual([
      [ar(`${REQUEST}.refusals.movedTitle`), ar(`${P}.refusals.moved`)],
    ]);
    expect(told).not.toHaveBeenCalled();
  });

  it('is still not known after a press that never left, without a network', async () => {
    await refusedWith('post', lost);
    vi.stubGlobal('navigator', { onLine: false });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const notSent: unknown = await post('/x', {}).catch((error: unknown) => error);
    vi.unstubAllGlobals();
    await refusedWith('post', notSent);
    drawn('post', DRAFT, { rereading: true });
    expect(free()).toBe(false);
  });

  it('is said over a record whose last read failed how to read it, and its confirm stays shut', async () => {
    const unread = { unread: true };
    expect(alertBox(drawn('post', DRAFT, unread))).toBe(d('unread'));
    expect(free()).toBe(false);
    await refusedWith('post', lost);
    expect(alertBox(drawn('post', DRAFT, unread))).toBe(
      `${errorMessage(lost, 'ar')}\n${d('unread')}`,
    );
    expect(free()).toBe(false);
    state.held = [];
    // Said once where the moved version it was refused for could not be read.
    await refusedWith('post', stale);
    expect(alertBox(drawn('post', DRAFT, unread))).toBe(ar(`${P}.refusals.staleUnread`));
    expect(free()).toBe(false);
    drawn('post');
    expect(free()).toBe(true);
  });
});

describe('an act whose record shows it done', () => {
  it('closes as done, in this reader’s name, a second press found stale too', async () => {
    for (const which of ACTS) {
      for (const error of [lost, stale]) {
        vi.clearAllMocks();
        await refusedWith(which, error);
        expect(alertBox(drawn(which, done(which))), which).toBeNull();
        expect(free(), which).toBe(false);
        expect(settled(which, done(which)), which).toBe(1);
        expect(told.mock.calls, which).toEqual([
          [ar(OUTCOME[which]), ar(`${P}.dialogs.${which}.landed`)],
        ]);
        expect(failed, which).not.toHaveBeenCalled();
        state.held = [];
      }
    }
  });

  it('says that another did it after a lost answer, and never so of a press that was refused', async () => {
    for (const which of ACTS) {
      vi.clearAllMocks();
      await refusedWith(which, lost);
      expect(settled(which, done(which, 'u-9')), which).toBe(1);
      expect(told.mock.calls, which).toEqual([
        [ar(OUTCOME[which]), ar(`${P}.dialogs.${which}.overtaken`)],
      ]);
      state.held = [];
      vi.clearAllMocks();
      await refusedWith(which, stale);
      expect(settled(which, done(which, 'u-9')), which).toBe(1);
      expect(told, which).not.toHaveBeenCalled();
      expect(failed.mock.calls, which).toEqual([
        [ar(`${REQUEST}.refusals.movedTitle`), ar(`${P}.refusals.moved`)],
      ]);
      state.held = [];
    }
  });

  it('says nothing over a dialog that is closed, or in which nothing was pressed', () => {
    for (const which of ACTS) {
      expect(settled(which, done(which)), which).toBe(0);
      state.held[FAILURE] = { error: lost, receipt: DRAFT };
      expect(settled(which, done(which), false), which).toBe(0);
      state.held = [];
    }
    expect(told).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
  });
});
