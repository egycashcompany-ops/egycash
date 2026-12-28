// A supplier return's posting and its cancel, proven against what their dialogs render (P5 plan §9.4, §4.4;
// P5.W4a). The posting takes stock out and no act takes it back, so its dialog says first which of the two it
// is, goods that go back or a receipt put right, or that no balance changes; then what becomes of the
// quantity on the order; then what leaves the store, line by line, and never a price. It is sent with the
// version on the page, and held whenever the record as it now is offers no posting, with its reason. A press
// no answer came to is not sent again on the same reading, over a close too; its confirm stays shut while the
// record could not be read again; and one that landed closes the dialog, in the name it stands in.
//
// The suite runs in node with no DOM, so nothing is pressed in a page. React's `useState` is replaced
// by one that keeps the dialog's own states in `state.held`, by their place in it, so a case sets what an
// earlier press left, runs the save as the confirm would, and draws the dialog again over what it left.
// `useEffect` keeps what each drawing would run.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import {
  ErrorCodes,
  type AdministrationSupplierReturnDetailDto,
  type ApiErrorDetail,
  type Locale,
} from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { ApiError, post } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber } from '../../../shared/lib/format';
import { toast } from '../../../shared/ui/toast/toast-store';
import { act } from '../purchase-request-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import {
  returnBoxes,
  returnCancelled,
  returnDraft,
  returnLine,
  returnPosted,
} from '../supplier-return-fixtures';
import * as returnsApi from '../api/supplier-returns-api';
import type * as ReturnQueries from '../api/supplier-returns-queries';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { isolatedLabel } from './DocumentAttachments';
import {
  CancelSupplierReturnDialog,
  PostSupplierReturnDialog,
} from './SupplierReturnActionDialogs';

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
vi.mock('../api/supplier-returns-api', async (importOriginal) => ({
  ...(await importOriginal<typeof returnsApi>()),
  postSupplierReturn: vi.fn(),
  cancelSupplierReturn: vi.fn(),
}));
vi.mock('../api/supplier-returns-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof ReturnQueries>();
  return {
    ...actual,
    useCancelSupplierReturn: () => {
      const mutation = actual.useCancelSupplierReturn();
      return state.sending ? { ...mutation, isPending: true } : mutation;
    },
  };
});

type Detail = AdministrationSupplierReturnDetailDto;
type Which = 'post' | 'cancel';

const P = 'administration.supplierReturns';
const REQUEST = 'administration.purchaseRequests';
const CREATE = 'administrationSupplierReturn.create';
const SENT = {
  post: vi.mocked(returnsApi.postSupplierReturn),
  cancel: vi.mocked(returnsApi.cancelSupplierReturn),
} as const;
const OUTCOME = { post: `${P}.outcomes.posted`, cancel: `${P}.outcomes.cancelled` } as const;
const ACTS = ['post', 'cancel'] as const;
const EFFECT = 'ما يحدث للكمية على أمر الشراء';

const frame = vi.mocked(AdministrationDialogFrame);
const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const told = vi.spyOn(toast, 'info').mockImplementation(() => 'toast');
const onClose = vi.fn();

const DRAFT = returnDraft();
/** The return once each act is done to it, in this reader's name unless another is named. */
const done = (which: Which, by = 'u-1'): Detail =>
  which === 'post'
    ? returnPosted({ postedByUserId: by })
    : returnCancelled({ cancelledByUserId: by });

interface Drawn {
  unread?: boolean;
  rereading?: boolean;
  open?: boolean;
  effect?: string | null;
  locale?: Locale;
}
const drawn = (
  which: Which,
  supplierReturn: Detail = DRAFT,
  { unread = false, rereading = false, open = true, effect = EFFECT, locale = 'ar' }: Drawn = {},
): string => {
  // The posting asks first whether its press is out, and keeps two states more than the cancel.
  state.asked = which === 'post' ? -1 : 0;
  state.own = which === 'post' ? 4 : 2;
  state.effects = [];
  const common = { open, onClose, supplierReturn, unread, rereading };
  return renderScreen({
    element:
      which === 'post' ? (
        <PostSupplierReturnDialog {...common} effect={effect} />
      ) : (
        <CancelSupplierReturnDialog {...common} />
      ),
    route: '/',
    path: '/',
    keys: [CREATE],
    locale,
  });
};
/** What the drawing over `supplierReturn` would run, run: how many times the dialog closed. */
const settled = (which: Which, supplierReturn: Detail, open = true, read: Drawn = {}): number => {
  drawn(which, supplierReturn, { ...read, open });
  for (const effect of state.effects.slice(0, state.before)) effect();
  return onClose.mock.calls.length;
};
const pressed = async (which: Which, supplierReturn = DRAFT): Promise<void> => {
  drawn(which, supplierReturn);
  await frame.mock.lastCall?.[0].onSave();
};
const refusedWith = async (which: Which, error: unknown, supplierReturn = DRAFT): Promise<void> => {
  SENT[which].mockRejectedValue(error);
  await pressed(which, supplierReturn);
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
const sumOf = (html: string): string =>
  html.split('data-return-post-sum=""')[1]?.split('</dl>')[0] ?? '';
/** The lines the dialog lists, each as its reader reads it. */
const moves = (html: string): string[] =>
  (html.split('data-return-moves=""')[1]?.split('</ol>')[0] ?? '')
    .split('<li ')
    .slice(1)
    .map((row) => text(`<li ${row}`));

const stale = refusal(ErrorCodes.STALE_DOCUMENT, 409);
const forbidden = refusal(ErrorCodes.FORBIDDEN, 403);
/** The server broke as it answered: the press may have landed. */
const lost = refusal(ErrorCodes.INTERNAL, 503);
const REAMS = DRAFT.lines[0]?.itemName.ar ?? '';
const PENS = DRAFT.lines[1]?.itemName.ar ?? '';
/** The draft again, its version raised, with the acts given. */
const later = (...acts: ReturnType<typeof act>[]): Detail =>
  returnDraft({ version: 9, availableActions: acts });

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  state.held = [];
  state.sending = false;
});

describe('what the posting says before it is pressed', () => {
  it('is that goods go back, what becomes of the order, and from which store and which receipt', () => {
    const html = drawn('post');
    expect(frame.mock.lastCall?.[0]).toMatchObject({
      title: d('title'),
      saveLabel: ar(`${P}.acts.post`),
      size: 'lg',
    });
    expect(text(html)).toContain(`${d('body')}${EFFECT}`);
    const sum = text(sumOf(html));
    for (const [label, value] of [
      [ar('administration.stockAdjustments.fields.warehouse'), DRAFT.warehouse.name.ar],
      [ar('administration.stockAdjustments.fields.warehouseCode'), DRAFT.warehouse.code],
      [ar(`${P}.fields.receipt`), DRAFT.goodsReceiptNumber],
      [ar('administration.openingBalances.dialogs.post.items'), formatNumber(2, 'ar')],
    ] as const) {
      expect(sum).toContain(`${label}${value}`);
    }
    expect(alertBox(html)).toBeNull();
    expect(free()).toBe(true);
    // It asks for nothing, and says no price.
    expect(html).not.toContain('<textarea');
    expect(text(drawn('post', DRAFT, { open: false }))).toBe('');
  });

  it('is, of a correction, that nothing goes back to the supplier', () => {
    const lines = DRAFT.lines.map((line) => ({ ...line, reasonCode: 'entryError' as const }));
    const html = drawn('post', { ...DRAFT, lines });
    expect(html).toContain(d('bodyCorrection'));
    expect(html).not.toContain(d('body'));
    expect(moves(html)).toHaveLength(2);
  });

  it('says nothing of the order where that is not known', () => {
    expect(drawn('post')).toContain('data-return-post-effect=""');
    expect(drawn('post', DRAFT, { effect: null })).not.toContain('data-return-post-effect');
  });

  it('adds up what leaves unit by unit, and lists each line under it, in the reader’s language', () => {
    const more = returnLine({
      lineId: 'rl-3',
      itemId: 'i-3',
      itemCode: 'ITM-00003',
      qty: 1500,
      returnableQty: 2000,
    });
    const record = { ...DRAFT, lines: [...DRAFT.lines, more] };
    for (const [locale, ream, box] of [
      ['ar', 'رزمة', 'علبة'],
      ['en', 'Ream', 'Box'],
    ] as const) {
      const html = drawn('post', record, { locale });
      // Five reams and fifteen hundred, and three boxes: units are never added to one another.
      expect(sumOf(html)).toContain(
        [
          [1505, ream],
          [3, box],
        ]
          .map(([qty, unit]) =>
            isolatedLabel(`${formatNumber(Number(qty), locale)} ${String(unit)}`),
          )
          .join(' · '),
      );
      expect(moves(html)).toEqual(
        record.lines.map(
          ({ itemName, itemCode, qty, unitName }) =>
            `${itemName[locale]} ${itemCode}${formatNumber(qty, locale)} ${unitName?.[locale] ?? ''}`,
        ),
      );
      expect(html).not.toContain(translate(locale, `${P}.dialogs.post.notKept`));
    }
  });

  it('leaves out a line that never entered the balance, and says that it takes nothing off it', () => {
    const unkept = { ...returnBoxes, movedStock: false };
    const html = drawn('post', { ...DRAFT, lines: [returnLine(), unkept] });
    expect(html).toContain(d('body'));
    expect(moves(html)).toHaveLength(1);
    expect(moves(html)[0]).toContain(REAMS);
    expect(text(sumOf(html))).toContain(
      `${ar('administration.openingBalances.dialogs.post.items')}${formatNumber(1, 'ar')}`,
    );
    expect(sumOf(html)).not.toContain('علبة');
    expect(html).toContain(d('notKept'));
    expect(html.indexOf(d('notKept'))).toBeGreaterThan(html.indexOf('data-return-moves=""'));
  });

  it('says that no balance changes where no line entered it, in place of a list, whichever of the two it is', () => {
    for (const reasonCode of ['damaged', 'entryError'] as const) {
      const lines = DRAFT.lines.map((line) => ({ ...line, movedStock: false, reasonCode }));
      const html = drawn('post', { ...DRAFT, lines });
      expect(html, reasonCode).toContain(d('nothingMoves'));
      for (const other of ['body', 'bodyCorrection', 'notKept']) {
        expect(html, other).not.toContain(d(other));
      }
      expect(html, reasonCode).not.toContain('data-return-moves');
      expect(text(sumOf(html))).not.toContain(
        ar('administration.openingBalances.dialogs.post.totals'),
      );
      expect(html, reasonCode).toContain(DRAFT.goodsReceiptNumber);
      // It is posted all the same: the order still counts it.
      expect(free(), reasonCode).toBe(true);
    }
  });

  it('says of a draft with no line that it has none, and neither what moves nor that nothing does', () => {
    const html = drawn('post', returnDraft({ lines: [] }));
    expect(html).toContain(ar(`${P}.noLines`));
    for (const other of ['body', 'bodyCorrection', 'nothingMoves', 'notKept']) {
      expect(html, other).not.toContain(d(other));
    }
    expect(html).not.toContain('data-return-moves');
    expect(text(sumOf(html))).not.toContain(
      ar('administration.openingBalances.dialogs.post.items'),
    );
    // The server says that a line is missing.
    expect(free()).toBe(true);
  });

  it('marks what it would be refused for under the line it is of, and holds nothing by it', () => {
    const lines = [returnLine({ qty: 1500, returnableQty: 1200 }), returnBoxes];
    const html = drawn('post', { ...DRAFT, lines });
    const over = ar(`${P}.lines.overReturnable`, { qty: formatNumber(1200, 'ar') });
    expect(html.match(/role="note" data-return-mark=""/gu)).toHaveLength(1);
    expect(moves(html)[0]).toContain(over);
    expect(moves(html)[1]).not.toContain(over);
    expect(free()).toBe(true);
  });
});

describe('what each act sends', () => {
  it('is the version on the page and nothing else, and is told once it lands', async () => {
    for (const which of ACTS) {
      SENT[which].mockResolvedValue(done(which));
      await pressed(which);
      expect(SENT[which], which).toHaveBeenCalledExactlyOnceWith('sr-1', { version: 2 });
      expect(success, which).toHaveBeenLastCalledWith(ar(OUTCOME[which]));
      // A 204: whoever may write returns and not read them.
      SENT[which].mockResolvedValue(undefined);
      await pressed(which);
      expect(success, which).toHaveBeenLastCalledWith(ar(OUTCOME[which]), ar(`${P}.outcomes.gone`));
      state.held = [];
    }
    expect(onClose).toHaveBeenCalledTimes(4);
  });

  it('is the version the page shows by the next press, whose answer alone is said', async () => {
    for (const which of ACTS) {
      await refusedWith(which, stale);
      await refusedWith(which, forbidden, returnDraft({ version: 9 }));
      expect(SENT[which], which).toHaveBeenLastCalledWith('sr-1', { version: 9 });
      expect(alertBox(drawn(which, returnDraft({ version: 9 }))), which).toBe(
        errorMessage(forbidden, 'ar'),
      );
      // The refusal before is not left standing while the next press is out.
      SENT[which].mockImplementation(() => {
        expect(state.held[FAILURE], which).toBeNull();
        return Promise.resolve(done(which));
      });
      await pressed(which, returnDraft({ version: 9 }));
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
    expect(html).not.toContain('<textarea');
    expect(frame.mock.lastCall?.[0]).toMatchObject({
      title: ar(`${P}.acts.cancel`),
      saveLabel: ar(`${P}.acts.cancel`),
      saveVariant: 'danger',
      dismissLabel: ar('common.close'),
    });
    expect(text(drawn('cancel', DRAFT, { open: false }))).toBe('');
  });
});

describe('a posting refused for what the return says', () => {
  const blocked = (details: Detailed[]): ApiError =>
    refusal(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, details);

  it('names each line by its item, with what is left to return of it, and stays for another press', async () => {
    await refusedWith(
      'post',
      blocked([
        { field: 'lines.0.qty', code: 'qtyTooLarge', message: '1500' },
        { field: 'lines.1.reason', code: 'required' },
      ]),
    );
    expect(alertBox(drawn('post'))).toBe(
      [
        ofItem(REAMS, ar(`${P}.refusals.qtyTooLarge`, { qty: formatNumber(1500, 'ar') })),
        ofItem(PENS, ar(`${P}.lines.reasonWordsMissing`)),
      ].join('\n'),
    );
    expect(free()).toBe(true);
    // In the reader's own language, the item's name too.
    const english = alertBox(drawn('post', DRAFT, { locale: 'en' }));
    expect(english).toContain(isolatedLabel(DRAFT.lines[0]?.itemName.en ?? ''));
    expect(english).not.toContain(REAMS);
  });

  it('says what the store holds of the item it lacks, and that a unit changed since', async () => {
    const A = 'administration.stockAdjustments.lines';
    for (const [error, words] of [
      [
        refusal(ErrorCodes.ADMINISTRATION_INSUFFICIENT_STOCK, 422, [
          { field: 'lines.1.qty', code: 'insufficientStock', message: '2' },
        ]),
        ar(`${A}.short`, { qty: formatNumber(2, 'ar') }),
      ],
      [
        refusal(ErrorCodes.ADMINISTRATION_INSUFFICIENT_STOCK, 422, [
          { field: 'lines.1.qty', code: 'insufficientStock', message: '0' },
        ]),
        ar(`${A}.shortNone`),
      ],
      [
        refusal(ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED, 409, [
          { field: 'lines.1.itemId', code: 'unitChanged' },
        ]),
        ar(`${P}.refusals.unitChanged`),
      ],
    ] as const) {
      await refusedWith('post', error);
      expect(alertBox(drawn('post')), words).toBe(ofItem(PENS, words));
      expect(free(), words).toBe(true);
      state.held = [];
    }
  });

  it('names the lines it was refused for, whatever the page shows since', async () => {
    await refusedWith(
      'post',
      blocked([{ field: 'lines.1.qty', code: 'qtyTooLarge', message: '0' }]),
    );
    const since = { ...DRAFT, lines: [...DRAFT.lines].reverse() };
    expect(alertBox(drawn('post', since))).toBe(ofItem(PENS, ar(`${P}.refusals.qtyNone`)));
  });

  it('leaves to its own words what names no line', async () => {
    const notReady = refusal(ErrorCodes.ADMINISTRATION_STOCK_ROW_NOT_READY, 409);
    const retired = refusal(ErrorCodes.ADMINISTRATION_WAREHOUSE_INACTIVE, 422);
    for (const [error, words] of [
      [blocked([{ field: 'lines', code: 'noLines' }]), ar(`${P}.refusals.noLines`)],
      [notReady, errorMessage(notReady, 'ar')],
      [retired, errorMessage(retired, 'ar')],
    ] as const) {
      await refusedWith('post', error);
      expect(alertBox(drawn('post')), error.code).toBe(words);
      expect(free(), error.code).toBe(true);
      state.held = [];
    }
  });
});

describe('an act refused for a return that moved', () => {
  it('waits for the re-read, then says what the page shows', async () => {
    for (const which of ACTS) {
      await refusedWith(which, stale);
      expect(alertBox(drawn(which, DRAFT, { rereading: true })), which).toBeNull();
      expect(free(), which).toBe(false);
      expect(alertBox(drawn(which, returnDraft({ version: 9 }))), which).toBe(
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

  it('closes once its re-read offers the act no more: that it moved on, or why the act is held', () => {
    for (const which of ACTS) {
      const other = act(which === 'post' ? 'cancel' : 'post', CREATE);
      for (const [now, why] of [
        [later(other), `${P}.refusals.moved`],
        [later(other, act(which, CREATE, 'outOfReach')), `${P}.reasons.outOfReach`],
      ] as const) {
        vi.clearAllMocks();
        // Nothing was pressed here, so nothing closes the dialog.
        expect(settled(which, now), which).toBe(0);
        state.held[FAILURE] = { error: forbidden, supplierReturn: DRAFT };
        expect(settled(which, DRAFT), which).toBe(0);
        expect(settled(which, now), which).toBe(1);
        expect(failed.mock.calls, which).toEqual([[ar(`${REQUEST}.refusals.movedTitle`), ar(why)]]);
        expect(told, which).not.toHaveBeenCalled();
        state.held = [];
      }
    }
  });

  it('is said where the version moves under a posting nobody pressed yet, and the press is not held', async () => {
    drawn('post');
    const now = returnDraft({ version: 3, lines: [returnLine({ qty: 40 })] });
    const html = drawn('post', now);
    expect(alertBox(html)).toBe(ar(`${P}.refusals.stale`));
    // What it lists is what the next press moves.
    expect(moves(html)[0]).toContain(formatNumber(40, 'ar'));
    expect(free()).toBe(true);
    SENT.post.mockResolvedValue(done('post'));
    await pressed('post', now);
    expect(SENT.post).toHaveBeenCalledExactlyOnceWith('sr-1', { version: 3 });
    // Pressed on, or closed and opened again, it is a version they have seen.
    expect(state.held[SEEN]).toBe(3);
    state.held = [];
    state.held[SEEN] = 2;
    settled('post', now, false);
    expect(alertBox(drawn('post', now))).toBeNull();
  });

  it('is held where the record lists no posting to press, its version moved or not, and says why', () => {
    const held = act('post', CREATE, 'outOfReach');
    for (const [now, why] of [
      [returnPosted({ version: 9, postedByUserId: 'u-9' }), `${P}.refusals.moved`],
      [returnCancelled({ version: 9 }), `${P}.refusals.moved`],
      [later(held), `${P}.reasons.outOfReach`],
      // Another branch chosen in the top bar: the return is as it was.
      [returnDraft({ availableActions: [held] }), `${P}.reasons.outOfReach`],
    ] as const) {
      drawn('post');
      expect(alertBox(drawn('post', now)), why).toBe(ar(why));
      expect(free(), why).toBe(false);
      state.held = [];
    }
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

  it('closes the dialog opened again where the reading shows the return cancelled, and says it moved on', async () => {
    await refusedWith('post', lost);
    settled('post', DRAFT, false, { rereading: true });
    drawn('post', DRAFT, { rereading: true });
    expect(settled('post', returnCancelled({ version: 9 }))).toBe(1);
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
      state.held[FAILURE] = { error: lost, supplierReturn: DRAFT };
      expect(settled(which, done(which), false), which).toBe(0);
      state.held = [];
    }
    expect(told).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
  });
});
