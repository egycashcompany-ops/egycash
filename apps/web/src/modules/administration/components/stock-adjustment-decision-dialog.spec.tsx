// The decision on a stock adjustment, proven against what its dialog renders (P5 plan §9.4; P5.W1b): the
// store, and what the last approval moves, line by line, said over an approval and not over a rejection;
// a rejection with its reason; sent with the version on the page; posted said only of the approval that
// posted. One refused because the store holds too little names every line with what was there, and what is
// left to do, once.
//
// It posts stock, so a press no answer came to is not sent again on the same reading: the confirm waits
// for the record to be read again, a dialog closed and opened meanwhile included; it stays shut
// while that reading has failed, in words; and a press that landed closes the dialog as done.
//
// The suite runs in node with no DOM, so nothing is pressed in a page. React's `useState` is replaced
// by one that keeps the dialog's own states in `state.held`, by their place in it, so a case sets what
// the reader chose and typed, runs the save as the confirm would, and draws the dialog again over what
// it left. `useEffect` keeps what each drawing would run.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import {
  ErrorCodes,
  type AdministrationStockAdjustmentDetailDto,
  type ApiErrorDetail,
  type ApprovalTrailDto,
} from '@ecms/contracts';
import { ApiError, post } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber } from '../../../shared/lib/format';
import { toast } from '../../../shared/ui/toast/toast-store';
import { act } from '../purchase-request-fixtures';
import {
  adjustmentDetail,
  adjustmentPending,
  adjustmentTrail,
  lineIn,
  lineOut,
  lineWriteOff,
} from '../stock-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import * as adjustmentsApi from '../api/stock-adjustments-api';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { isolatedLabel } from './DocumentAttachments';
import { DecideStockAdjustmentDialog } from './StockAdjustmentActionDialogs';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
/** The dialog's own states: its choice, the words, the refused press, its opening, and the lost press. */
const CHOICE = 0;
const FAILURE = 2;
const LOST = 4;
const state = vi.hoisted(() => ({
  held: [] as unknown[],
  asked: 0,
  /** Whether a press is out: the first state the dialog asks for (`usePress`). */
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
      if (at > 4) return actual.useState(initial);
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
vi.mock('../api/stock-adjustments-api', async (importOriginal) => ({
  ...(await importOriginal<typeof adjustmentsApi>()),
  decideStockAdjustment: vi.fn(),
}));

type Detail = AdministrationStockAdjustmentDetailDto;

const P = 'administration.stockAdjustments';
const REQUEST = 'administration.purchaseRequests';
const APPROVE = 'administrationStockAdjustment.approve';
const frame = vi.mocked(AdministrationDialogFrame);
const decide = vi.mocked(adjustmentsApi.decideStockAdjustment);
const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const told = vi.spyOn(toast, 'info').mockImplementation(() => 'toast');
const onClose = vi.fn();

const WAITING = adjustmentPending({ version: 7 });
/** Once this reader's approval settled it, as the last one of its chain. */
const posted = (postedByUserId = 'u-1'): Detail =>
  adjustmentDetail({ version: 8, postedByUserId, availableActions: [] });

const drawn = (
  adjustment: Detail = WAITING,
  { unread = false, rereading = false, open = true } = {},
): string => {
  state.asked = -1;
  state.effects = [];
  return renderScreen({
    element: (
      <DecideStockAdjustmentDialog
        open={open}
        onClose={onClose}
        adjustment={adjustment}
        unread={unread}
        rereading={rereading}
      />
    ),
    route: '/',
    path: '/',
    keys: [APPROVE],
  });
};
/** What the drawing over `adjustment` would run, run: how many times the dialog closed. */
const settled = (adjustment: Detail, open = true, read = {}): number => {
  drawn(adjustment, { ...read, open });
  for (const effect of state.effects.slice(0, state.before)) effect();
  return onClose.mock.calls.length;
};
/** What is chosen on the adjustment as it stands at `version`, and what is typed beside it. */
const choose = (
  choice: 'approved' | 'rejected',
  words = '',
  version = WAITING.version,
): unknown[] => (state.held = [{ choice, version }, words]);
const pressed = async (adjustment = WAITING): Promise<void> => {
  drawn(adjustment);
  await frame.mock.lastCall?.[0].onSave();
};
const refusedWith = async (error: unknown): Promise<void> => {
  decide.mockRejectedValue(error);
  await pressed();
  expect(onClose).not.toHaveBeenCalled();
  expect(success).not.toHaveBeenCalled();
};
/** Whether the confirm may be pressed, in the drawing made last. */
const free = (): boolean => {
  const props = frame.mock.lastCall?.[0];
  return props?.busy === false && props.saveDisabled !== true;
};
/** Whether the confirm would send, or stop to mark what is missing. */
const held = (): boolean => {
  drawn();
  const save = vi.fn(() => Promise.resolve());
  frame.mock.lastCall?.[0].required.guard(save)();
  return save.mock.calls.length === 0;
};
const alertBox = (html: string): string | null =>
  /data-administration-refusal=""[^>]*>([\s\S]*?)<\/(?:p|div)>/u.exec(html)?.[1] ?? null;
/** A detail as a case gives it: what the server says of it in English is never shown. */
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
const d = (key: string): string => ar(`${P}.dialogs.decide.${key}`);

const stale = refusal(ErrorCodes.STALE_DOCUMENT, 409);
/** The server broke as it answered: the press may have landed. */
const lost = refusal(ErrorCodes.INTERNAL, 503);
const short = refusal(ErrorCodes.ADMINISTRATION_INSUFFICIENT_STOCK, 422, [
  { field: 'lines.1.qty', code: 'insufficientStock', message: '1' },
  { field: 'lines.2.qty', code: 'insufficientStock', message: '0' },
]);

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  state.held = [];
  state.sending = false;
});

describe('the decision on an adjustment', () => {
  it('opens on the store alone, with nothing chosen', () => {
    const html = drawn();
    const sum = html.split('data-adjustment-decide-sum=""')[1]?.split('</dl>')[0] ?? '';
    expect(text(sum)).toContain(`${ar(`${P}.fields.warehouse`)}مخزن القاهرة الرئيسي`);
    expect(html.indexOf('data-adjustment-decide-sum')).toBeLessThan(
      html.indexOf('role="radiogroup"'),
    );
    expect(html).toContain(d('title'));
    expect(html).not.toContain('aria-checked="true"');
    expect(html).not.toContain('data-adjustment-moves');
    expect(frame.mock.lastCall?.[0].saveLabel).toBe(ar(`${REQUEST}.dialogs.decide.confirm`));
    expect(alertBox(html)).toBeNull();
    expect(text(drawn(WAITING, { open: false }))).toBe('');
  });

  it('says over an approval what the last one moves, a row a line, and never over a rejection', () => {
    choose('approved');
    const html = drawn();
    expect(html).toContain(d('approving'));
    expect(html).not.toContain(d('rejecting'));
    const rows = [
      ...(html.split('data-adjustment-moves=""')[1]?.split('</ol>')[0] ?? '').matchAll(
        /<li\b[^>]*>([\s\S]*?)<\/li>/gu,
      ),
    ].map((m) => m[1] ?? '');
    expect(rows).toHaveLength(3);
    for (const [at, line] of [lineIn, lineOut, lineWriteOff].entries()) {
      const words = text(rows[at] ?? '');
      expect(words).toContain(line.itemName.ar);
      expect(rows[at]).toContain(`dir="ltr">${line.itemCode}</span>`);
      expect(words).toContain(
        `${ar(`administration.stock.kind.${line.kind}`)} · ${formatNumber(line.qty, 'ar')} ${line.unitName?.ar ?? ''}`,
      );
      // The store meets each of them.
      expect(rows[at]).not.toContain('data-adjustment-short');
    }
    choose('rejected');
    const rejecting = drawn();
    expect(rejecting).toContain(d('rejecting'));
    expect(rejecting).not.toContain(d('approving'));
    expect(rejecting).not.toContain('data-adjustment-moves');
  });

  it('marks in words the lines that the store cannot meet, and is sent all the same', async () => {
    decide.mockResolvedValue(posted());
    const adjustment = { ...WAITING, lines: [lineIn, { ...lineOut, onHandQty: 1 }, lineWriteOff] };
    choose('approved');
    const html = drawn(adjustment);
    expect(html.match(/data-adjustment-short=""/gu)).toHaveLength(1);
    expect(html).toContain(ar(`${P}.lines.short`, { qty: formatNumber(1, 'ar') }));
    expect(html).toContain('role="note"');
    expect(free()).toBe(true);
    await pressed(adjustment);
    expect(decide).toHaveBeenCalledOnce();
  });

  it('marks a line whose item is counted otherwise since: the approver reads 40 pieces, not 40 boxes', () => {
    const now = { unitId: 'u-case', unitName: { ar: 'كرتونة', en: 'Case' } };
    choose('approved');
    const html = drawn({ ...WAITING, lines: [{ ...lineIn, unitNow: now }, lineOut, lineWriteOff] });
    expect(html.match(/data-adjustment-unit=""/gu)).toHaveLength(1);
    expect(html).toContain(ar(`${P}.lines.unitNow`, { unit: '\u2068كرتونة\u2069' }));
    expect(html).toContain(`${formatNumber(lineIn.qty, 'ar')} ${lineIn.unitName?.ar ?? ''}`);
  });

  it('asks for the choice, and for the reason of a rejection', () => {
    expect(held()).toBe(true);
    choose('approved');
    expect(held()).toBe(false);
    expect(frame.mock.lastCall?.[0].saveLabel).toBe(ar('common.approve'));
    expect(frame.mock.lastCall?.[0].saveVariant).toBe('primary');
    choose('rejected', '   ');
    expect(held()).toBe(true);
    expect(drawn()).toContain(ar(`${REQUEST}.fields.rejectionReason`));
    expect(frame.mock.lastCall?.[0].saveLabel).toBe(ar('common.reject'));
    expect(frame.mock.lastCall?.[0].saveVariant).toBe('danger');
    choose('rejected', 'الكمية غير صحيحة');
    expect(held()).toBe(false);
  });

  it('is sent with the version on the page, the choice and the words, or none', async () => {
    decide.mockResolvedValue(posted());
    // Pressed with nothing chosen, it sends nothing.
    await pressed();
    expect(decide).not.toHaveBeenCalled();
    choose('approved', '   ');
    await pressed();
    expect(decide).toHaveBeenLastCalledWith('adj-1', {
      version: 7,
      decision: 'approved',
      comment: null,
    });
    expect(onClose).toHaveBeenCalledOnce();
    choose('rejected', 'الكمية غير صحيحة', 9);
    await pressed({ ...WAITING, version: 9 });
    expect(decide).toHaveBeenLastCalledWith('adj-1', {
      version: 9,
      decision: 'rejected',
      comment: 'الكمية غير صحيحة',
    });
  });

  it('is sent with the version the page shows by the next press, not the one refused', async () => {
    choose('approved');
    await refusedWith(stale);
    decide.mockClear().mockResolvedValue(posted());
    choose('approved', '', 9);
    state.held[FAILURE] = { error: stale, adjustment: WAITING };
    await pressed({ ...WAITING, version: 9 });
    expect(decide).toHaveBeenCalledOnce();
    expect(decide.mock.lastCall?.[1]).toMatchObject({ version: 9 });
  });

  it('is said to have posted only where the answer is posted', async () => {
    const outcomes = {
      posted: ar(`${P}.outcomes.posted`),
      other: ar(`${REQUEST}.outcomes.decided`),
    };
    for (const [answer, said] of [
      [posted(), [outcomes.posted]],
      // An earlier step's approval, and a rejection, moved nothing.
      [{ ...WAITING, version: 8 }, [outcomes.other]],
      [adjustmentDetail({ status: 'rejected', version: 8 }), [outcomes.other]],
      // Who may decide and not read the adjustment is told that it is out of their reach.
      [undefined, [outcomes.other, ar(`${P}.outcomes.gone`)]],
    ] as const) {
      decide.mockResolvedValue(answer);
      choose('approved');
      await pressed();
      expect(success).toHaveBeenLastCalledWith(...said);
    }
  });

  it('is asked for again where the adjustment changes under it, and keeps the words', async () => {
    decide.mockResolvedValue(posted());
    // Returned, changed and submitted again while the dialog was open: other lines, under a choice made.
    const now = { ...WAITING, version: 10, lines: [lineWriteOff] };
    choose('approved', 'موافق');
    const html = drawn(now);
    expect(alertBox(html)).toBe(ar(`${P}.refusals.stale`));
    expect(html).not.toContain('aria-checked="true"');
    expect(html).toContain('موافق</textarea>');
    await pressed(now);
    expect(decide).not.toHaveBeenCalled();
    state.held[CHOICE] = { choice: 'approved', version: 10 };
    expect(alertBox(drawn(now))).toBeNull();
    await pressed(now);
    expect(decide.mock.lastCall?.[1]).toMatchObject({ version: 10, decision: 'approved' });
  });

  it('stands while it is being sent, though the page has the adjustment it made before the answer', async () => {
    let answer = (_adjustment: Detail): void => undefined;
    decide.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    choose('approved', 'موافق');
    const press = pressed();
    await vi.waitFor(() => expect(decide).toHaveBeenCalledOnce());
    const html = drawn(posted());
    expect(alertBox(html)).toBeNull();
    expect(html).toContain('aria-checked="true"');
    expect(frame.mock.lastCall?.[0].busy).toBe(true);
    // The page's own reading says it is done: that is the answer's to say.
    expect(settled(posted())).toBe(0);
    expect(told).not.toHaveBeenCalled();
    answer(posted());
    await press;
    expect(onClose).toHaveBeenCalledOnce();
    settled(posted(), false);
    expect(state.held.slice(0, 3)).toEqual([null, '', null]);
  });
});

describe('an approval that cannot post', () => {
  it('names every line with what was there, then once what is left to do, and offers no new act', async () => {
    choose('approved', 'موافق');
    const buttons = drawn().match(/<button/gu)?.length;
    await refusedWith(short);
    const html = drawn();
    expect(alertBox(html)).toBe(
      [
        ofItem(lineOut.itemName.ar, ar(`${P}.lines.short`, { qty: formatNumber(1, 'ar') })),
        ofItem(lineWriteOff.itemName.ar, ar(`${P}.lines.shortNone`)),
        d('amend'),
      ].join('\n'),
    );
    // Nothing was decided: the choice and the words are there still, and may be sent again.
    expect(html.match(/<button/gu)).toHaveLength(buttons ?? 0);
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain('موافق</textarea>');
    expect(free()).toBe(true);
  });

  it('numbers the lines as they were pressed, whatever the page shows since', async () => {
    choose('approved');
    await refusedWith(short);
    const html = drawn({ ...WAITING, lines: [lineWriteOff, lineIn, lineOut] });
    expect(alertBox(html)?.split('\n')[0]).toContain(isolatedLabel(lineOut.itemName.ar));
  });

  it('says so too of an item counted in another unit since, or kept in no store', async () => {
    for (const [error, word] of [
      [
        refusal(ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED, 409, [
          { field: 'lines.1.itemId', code: 'unitChanged' },
        ]),
        'unitChanged',
      ],
      [
        refusal(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, [
          { field: 'lines.1.itemId', code: 'notStocked' },
        ]),
        'notStocked',
      ],
    ] as const) {
      choose('approved');
      await refusedWith(error);
      expect(alertBox(drawn()), word).toBe(
        `${ofItem(lineOut.itemName.ar, ar(`${P}.refusals.${word}`))}\n${d('amend')}`,
      );
    }
  });

  it('leaves to their own words what neither a return nor a rejection mends, and keeps the choice', async () => {
    const details = [{ field: 'warehouseId', code: 'inactive' }];
    for (const error of [
      refusal(ErrorCodes.ADMINISTRATION_STOCK_ROW_NOT_READY, 409),
      refusal(ErrorCodes.ADMINISTRATION_WAREHOUSE_INACTIVE, 422, details),
    ]) {
      choose('approved');
      await refusedWith(error);
      const html = drawn();
      expect(alertBox(html), error.code).toBe(errorMessage(error, 'ar'));
      expect(errorMessage(error, 'ar'), error.code).toMatch(/^[^a-z]+$/iu);
      expect(html, error.code).toContain('aria-checked="true"');
      expect(free(), error.code).toBe(true);
    }
    // A department that left its branch has a way out of its own while the approval is pending.
    choose('approved');
    await refusedWith(
      refusal(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, [
        { field: 'departmentId', code: 'copyMoved' },
      ]),
    );
    expect(alertBox(drawn())).toBe(ar(`${P}.refusals.copyMovedPending`));
  });
});

describe('a decision refused for an adjustment that moved', () => {
  it('waits for the re-read, then says what the page shows, and keeps the words over a close', async () => {
    choose('rejected', 'سبب');
    await refusedWith(stale);
    expect(alertBox(drawn(WAITING, { rereading: true }))).toBeNull();
    expect(free()).toBe(false);
    const html = drawn({ ...WAITING, version: 8 });
    expect(alertBox(html)).toBe(ar(`${P}.refusals.stale`));
    expect(html).toContain('سبب</textarea>');
    expect(free()).toBe(true);
    settled({ ...WAITING, version: 8 }, false);
    expect(state.held.slice(0, 3)).toEqual([null, 'سبب', null]);
  });

  it('closes, saying it moved on, once its re-read offers no decision', () => {
    const gone = {
      ...WAITING,
      version: 8,
      availableActions: [act('decide', APPROVE, 'notYourStep')],
    };
    expect(settled(gone)).toBe(0);
    const settledFirst = refusal(ErrorCodes.ADMINISTRATION_APPROVAL_NOT_PENDING, 422);
    choose('approved');
    state.held[FAILURE] = { error: settledFirst, adjustment: WAITING };
    expect(settled(WAITING)).toBe(0);
    expect(settled(gone)).toBe(1);
    expect(failed.mock.calls).toEqual([
      [ar(`${REQUEST}.refusals.movedTitle`), ar(`${P}.refusals.moved`)],
    ]);
    expect(told).not.toHaveBeenCalled();
  });

  it('stays while the decision is offered, whatever else is, and goes once it alone is not', () => {
    const offers = (mine: boolean): Detail => ({
      ...WAITING,
      version: 8,
      availableActions: WAITING.availableActions.filter(({ key }) => (key === 'decide') === mine),
    });
    state.held[FAILURE] = {
      error: refusal(ErrorCodes.ADMINISTRATION_APPROVAL_NOT_PENDING, 422),
      adjustment: WAITING,
    };
    expect(settled(offers(true))).toBe(0);
    expect(settled(offers(false))).toBe(1);
  });

  it('leaves no words behind where the page shows that it landed', () => {
    choose('approved', 'موافق');
    // The second press was found stale: the first is what landed.
    state.held[FAILURE] = { error: stale, adjustment: WAITING };
    settled(posted(), false);
    expect(state.held.slice(0, 3)).toEqual([null, '', null]);
  });
});

describe('a decision no answer came to', () => {
  it('is not sent again before the record is read again, and may be once that shows it undone', async () => {
    choose('approved', 'موافق');
    await refusedWith(lost);
    const waiting = drawn(WAITING, { rereading: true });
    expect(alertBox(waiting)).toBeNull();
    expect(free()).toBe(false);
    // Read again as it was: nothing landed, and the choice stands for another press.
    const html = drawn();
    expect(alertBox(html)).toBe(errorMessage(lost, 'ar'));
    expect(html).toContain('aria-checked="true"');
    expect(free()).toBe(true);
  });

  it('waits still in a dialog closed and opened again, with a choice made anew', async () => {
    choose('approved');
    await refusedWith(lost);
    settled(WAITING, false, { rereading: true });
    expect(state.held.slice(0, 3)).toEqual([null, '', null]);
    state.held[CHOICE] = { choice: 'approved', version: WAITING.version };
    drawn(WAITING, { rereading: true });
    expect(free()).toBe(false);
    // Read again meanwhile, and done: this opening is told so.
    expect(settled(posted())).toBe(1);
    expect(told.mock.calls).toEqual([[ar(`${P}.outcomes.posted`), d('landed')]]);
    // Told once: the next opening is on a clean dialog.
    settled(posted(), false);
    expect(state.held[LOST]).toBeNull();
  });

  it('is still not known after a press that never left, without a network', async () => {
    choose('approved');
    await refusedWith(lost);
    vi.stubGlobal('navigator', { onLine: false });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const notSent: unknown = await post('/x', {}).catch((error: unknown) => error);
    vi.unstubAllGlobals();
    await refusedWith(notSent);
    drawn(WAITING, { rereading: true });
    expect(free()).toBe(false);
  });

  it('closes as done once the record shows it, posted only where it is', async () => {
    const decided = (id: string): ApprovalTrailDto => {
      const trail = adjustmentTrail();
      return {
        ...trail,
        steps: trail.steps.map((step, at) =>
          at === 0
            ? { ...step, outcome: 'approved' as const, decidedBy: { id, name: 'سارة نبيل' } }
            : step,
        ),
      };
    };
    const stepped = (id: string): Detail => ({
      ...WAITING,
      version: 8,
      approvalTrail: decided(id),
      availableActions: [act('decide', APPROVE, 'separationOfDuties')],
    });
    for (const [after, outcome] of [
      [posted(), `${P}.outcomes.posted`],
      [stepped('u-1'), `${REQUEST}.outcomes.decided`],
      // Its department moved since, so the trail is not there to ask: who rejected it is.
      [
        adjustmentDetail({ status: 'rejected', rejectedByUserId: 'u-1', postedByUserId: null }),
        `${REQUEST}.outcomes.decided`,
      ],
    ] as const) {
      vi.clearAllMocks();
      choose('approved');
      await refusedWith(lost);
      expect(alertBox(drawn(after))).toBeNull();
      expect(free()).toBe(false);
      expect(settled(after)).toBe(1);
      expect(told.mock.calls).toEqual([[ar(outcome), d('landed')]]);
      expect(failed).not.toHaveBeenCalled();
      settled(after, false);
      expect(state.held.slice(0, 3)).toEqual([null, '', null]);
      expect(state.held[LOST]).toBeNull();
    }
    // Decided by another meanwhile: the act is gone, and nothing is said to be done.
    for (const after of [posted('u-9'), stepped('u-9')]) {
      vi.clearAllMocks();
      choose('approved');
      await refusedWith(lost);
      expect(settled(after)).toBe(1);
      expect(told).not.toHaveBeenCalled();
      expect(failed).toHaveBeenCalledOnce();
    }
  });

  it('says nothing over a dialog in which nothing was pressed', () => {
    choose('approved');
    expect(settled(posted())).toBe(0);
    expect(told).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
  });
});

describe('a decision over a record whose last read failed', () => {
  const unread = { unread: true };

  it('is not sent, and says how to read the record again under what refused the press', async () => {
    choose('approved');
    await refusedWith(lost);
    expect(alertBox(drawn(WAITING, unread))).toBe(`${errorMessage(lost, 'ar')}\n${d('unread')}`);
    expect(free()).toBe(false);
    // Tried again: it waits for the answer.
    expect(alertBox(drawn(WAITING, { unread: true, rereading: true }))).toBeNull();
    expect(free()).toBe(false);
    drawn(WAITING);
    expect(free()).toBe(true);
  });

  it('stays shut in a dialog closed and opened again, and in one nothing was pressed in', async () => {
    choose('approved');
    await refusedWith(lost);
    settled(WAITING, false, unread);
    state.held[CHOICE] = { choice: 'approved', version: WAITING.version };
    for (const before of ['lost', 'nothing'] as const) {
      if (before === 'nothing') state.held = [];
      expect(alertBox(drawn(WAITING, unread)), before).toBe(d('unread'));
      expect(free(), before).toBe(false);
      expect(frame.mock.lastCall?.[0].saveDisabled, before).toBe(true);
    }
  });

  it('is said once where the moved version it was refused for could not be read', async () => {
    choose('approved');
    await refusedWith(stale);
    expect(alertBox(drawn(WAITING, unread))).toBe(ar(`${P}.refusals.staleUnread`));
    expect(free()).toBe(false);
  });
});
