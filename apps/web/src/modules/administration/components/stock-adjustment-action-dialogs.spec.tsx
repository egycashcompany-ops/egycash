// A stock adjustment's submission, its return for amendment and its cancel, proven against what their
// dialogs render (P5 plan §9.4; P5.W1b): what each says and sends, with the version of the record on the
// page; everything a draft still lacks in one alert, each line by its item, since the record numbers none,
// and its chain in the adjustment's own words; the reason of a cancel asked once there is a number; a
// moved version that waits to be read again; and a press no answer came to, told by what the re-read
// shows: it landed, another's did, or the adjustment moved on. The decision has a spec of its own.
//
// The suite runs in node with no DOM, so nothing is pressed in a page. React's `useState` is replaced
// by one that keeps the dialog's own states in `state.held`, by their place in it, so a case sets what
// the reader typed, runs the save as the confirm would, and draws the dialog again over what it left.
// `useEffect` keeps what each drawing would run.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import {
  ADMINISTRATION_APPROVAL_CHAIN_PROBLEMS,
  ErrorCodes,
  type AdministrationStockAdjustmentDetailDto,
  type ApiErrorDetail,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber } from '../../../shared/lib/format';
import { toast } from '../../../shared/ui/toast/toast-store';
import {
  adjustmentDetail,
  adjustmentDraft,
  adjustmentPending,
  adjustmentReturned,
  lineIn,
  lineOut,
  lineWriteOff,
} from '../stock-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import * as adjustmentsApi from '../api/stock-adjustments-api';
import type * as AdjustmentQueries from '../api/stock-adjustments-queries';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { isolatedLabel } from './DocumentAttachments';
import {
  CancelStockAdjustmentDialog,
  ReturnStockAdjustmentDialog,
  SubmitStockAdjustmentDialog,
} from './StockAdjustmentActionDialogs';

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
  effects: [] as (() => unknown)[],
  /** How many of the last drawing's effects are the dialog's own. */
  before: 0,
  /** Whether a press is out, which a drawing with no DOM never learns by itself. */
  out: false,
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useEffect: (effect: () => unknown) => void state.effects.push(effect),
    useState: (initial: unknown) => {
      const at = state.asked++;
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
vi.mock('../api/stock-adjustments-api', async (importOriginal) => ({
  ...(await importOriginal<typeof adjustmentsApi>()),
  submitStockAdjustment: vi.fn(),
  returnStockAdjustment: vi.fn(),
  cancelStockAdjustment: vi.fn(),
}));

vi.mock('../api/stock-adjustments-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof AdjustmentQueries>();
  const out = <Result extends object>(mutation: Result): Result =>
    state.out ? { ...mutation, isPending: true } : mutation;
  return {
    ...actual,
    useSubmitStockAdjustment: () => out(actual.useSubmitStockAdjustment()),
    useReturnStockAdjustment: () => out(actual.useReturnStockAdjustment()),
    useCancelStockAdjustment: () => out(actual.useCancelStockAdjustment()),
  };
});

type Detail = AdministrationStockAdjustmentDetailDto;
type Which = 'submit' | 'return' | 'cancel';

const P = 'administration.stockAdjustments';
const REQUEST = 'administration.purchaseRequests';
const KEYS = ['administrationStockAdjustment.create', 'administrationStockAdjustment.approve'];
const DIALOG = {
  submit: SubmitStockAdjustmentDialog,
  return: ReturnStockAdjustmentDialog,
  cancel: CancelStockAdjustmentDialog,
} as const;
/** Where each dialog keeps its refused press: first of all, or after the reason. */
const FAILURE = { submit: 0, return: 1, cancel: 1 } as const;
const SENT = {
  submit: vi.mocked(adjustmentsApi.submitStockAdjustment),
  return: vi.mocked(adjustmentsApi.returnStockAdjustment),
  cancel: vi.mocked(adjustmentsApi.cancelStockAdjustment),
} as const;
/** The adjustment that offers each act. */
const ON: Record<Which, Detail> = {
  submit: adjustmentDraft(),
  return: adjustmentPending(),
  cancel: adjustmentPending(),
};
const OUTCOME = {
  submit: `${P}.outcomes.submitted`,
  return: `${P}.returnedNotice`,
  cancel: `${P}.outcomes.cancelled`,
} as const;
const ACTS = ['submit', 'return', 'cancel'] as const;

const frame = vi.mocked(AdministrationDialogFrame);
const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const told = vi.spyOn(toast, 'info').mockImplementation(() => 'toast');
const onClose = vi.fn();

const drawn = (
  which: Which,
  adjustment: Detail = ON[which],
  { unread = false, rereading = false, open = true, marks = false } = {},
): string => {
  const Dialog = DIALOG[which];
  // The refused press, and the opening it was made in; then, where asked, what the confirm marked.
  state.own = FAILURE[which] + (marks ? 4 : 2);
  state.asked = 0;
  state.effects = [];
  return renderScreen({
    element: (
      <Dialog
        open={open}
        onClose={onClose}
        adjustment={adjustment}
        unread={unread}
        rereading={rereading}
      />
    ),
    route: '/',
    path: '/',
    keys: KEYS,
  });
};
/** What the drawing over `adjustment` would run, run: how many times the dialog closed. */
const settled = (which: Which, adjustment: Detail, open = true): number => {
  drawn(which, adjustment, { open });
  for (const effect of state.effects.slice(0, state.before)) effect();
  return onClose.mock.calls.length;
};
const pressed = async (which: Which, adjustment = ON[which]): Promise<number> => {
  drawn(which, adjustment);
  await frame.mock.lastCall?.[0].onSave();
  return onClose.mock.calls.length;
};
const type = (which: Which, words: string): void => {
  state.held = which === 'submit' ? [] : [words];
};
const refusedWith = async (which: Which, error: unknown, over = ON[which]): Promise<void> => {
  SENT[which].mockRejectedValue(error);
  expect(await pressed(which, over)).toBe(0);
  expect(success).not.toHaveBeenCalled();
};
/** Whether the confirm would send, or stop to mark what is missing. */
const held = (which: Which, adjustment = ON[which]): boolean => {
  drawn(which, adjustment);
  const save = vi.fn(() => Promise.resolve());
  frame.mock.lastCall?.[0].required.guard(save)();
  return save.mock.calls.length === 0;
};
const waits = (): boolean | undefined => frame.mock.lastCall?.[0].busy;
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
const blocked = (details: Detailed[]): ApiError =>
  refusal(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, details);
/** A line's sentence, as a screen that numbers no line says it: by its item. */
const ofItem = (name: string, key: string): string =>
  ar('administration.rfqs.refusals.onItem', {
    item: isolatedLabel(name),
    words: ar(`${P}.refusals.${key}`),
  });

const stale = refusal(ErrorCodes.STALE_DOCUMENT, 409);
const forbidden = refusal(ErrorCodes.FORBIDDEN, 403);
/** The server broke as it answered: the press may have landed. */
const lost = refusal(ErrorCodes.INTERNAL, 503);

/** The adjustment once each act is done to it, in this reader's name unless another is named. */
const done = (which: Which, by = 'u-1'): Detail =>
  ({
    submit: adjustmentPending({ submittedBy: by, availableActions: [] }),
    return: adjustmentReturned({ returnedByUserId: by, availableActions: [] }),
    cancel: adjustmentDetail({
      status: 'cancelled',
      cancelledByUserId: by,
      availableActions: [],
    }),
  })[which];

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  state.held = [];
});

describe('what each act of an adjustment says', () => {
  it('is what a submission does, over its store and how many lines it has', () => {
    const html = drawn('submit');
    expect(html).toContain(ar(`${P}.dialogs.submit.title`));
    expect(html).toContain(ar(`${P}.dialogs.submit.body`));
    const sum = text(html.split('data-adjustment-submit-sum=""')[1]?.split('</dl>')[0] ?? '');
    expect(sum).toContain(`${ar(`${P}.fields.warehouse`)}مخزن القاهرة الرئيسي`);
    expect(sum).toContain(`${ar(`${P}.columns.lines`)}${formatNumber(3, 'ar')}`);
    expect(alertBox(html)).toBeNull();
    expect(frame.mock.lastCall?.[0].saveLabel).toBe(
      ar('administration.purchaseOrders.dialogs.submit.confirm'),
    );
    // It asks for nothing.
    expect(held('submit')).toBe(false);
  });

  it('is what a return makes of the adjustment, and why, which it requires', () => {
    const html = drawn('return');
    expect(html).toContain(ar(`${P}.dialogs.return.title`));
    expect(html).toContain(ar(`${P}.dialogs.return.body`));
    expect(html).toContain(ar(`${P}.fields.returnReason`));
    expect(frame.mock.lastCall?.[0].saveLabel).toBe(ar(`${REQUEST}.dialogs.return.confirm`));
    type('return', '  ');
    expect(held('return')).toBe(true);
    type('return', 'راجعوا الكمية');
    expect(held('return')).toBe(false);
  });

  it('asks why it is cancelled once it has a number, a draft that was returned too', () => {
    const html = drawn('cancel', adjustmentDraft());
    expect(html).toContain(ar(`${P}.dialogs.cancel.body`));
    expect(html).not.toContain('<textarea');
    expect(held('cancel', adjustmentDraft())).toBe(false);
    for (const numbered of [adjustmentPending(), adjustmentReturned()]) {
      expect(drawn('cancel', numbered)).toContain(ar(`${P}.fields.cancelReason`));
      expect(held('cancel', numbered)).toBe(true);
    }
    type('cancel', 'سُجِّلت مرتين');
    expect(held('cancel')).toBe(false);
    // A danger beside «إغلاق», so «إلغاء» never stands twice.
    expect(frame.mock.lastCall?.[0]).toMatchObject({
      saveLabel: ar(`${P}.acts.cancel`),
      saveVariant: 'danger',
      dismissLabel: ar('common.close'),
    });
  });

  it('marks the box of a reason that is missing once the confirm is pressed', () => {
    for (const which of ['return', 'cancel'] as const) {
      const marked = (): boolean =>
        drawn(which, ON[which], { marks: true }).includes('data-field-missing="true"');
      expect(marked(), which).toBe(false);
      frame.mock.lastCall?.[0].required.guard(() => undefined)();
      expect(marked(), which).toBe(true);
      state.held = [];
    }
  });

  it('is nothing while it is closed', () => {
    for (const which of ACTS) {
      expect(text(drawn(which, ON[which], { open: false })), which).toBe('');
      state.held = [];
    }
  });
});

describe('what each act sends', () => {
  it('is the version on the page, and a reason only where one is asked', async () => {
    for (const which of ACTS) SENT[which].mockResolvedValue(done(which));
    // Whatever the draft lacks: the server says all of it at once.
    await pressed('submit', adjustmentDraft({ version: 6, lines: [], attachments: [] }));
    expect(SENT.submit).toHaveBeenCalledExactlyOnceWith('adj-1', { version: 6 });
    type('return', ' راجعوا الكمية ');
    await pressed('return');
    expect(SENT.return).toHaveBeenLastCalledWith('adj-1', { version: 2, reason: 'راجعوا الكمية' });
    type('cancel', ' سُجِّلت مرتين ');
    await pressed('cancel');
    expect(SENT.cancel).toHaveBeenLastCalledWith('adj-1', { version: 2, reason: 'سُجِّلت مرتين' });
    await pressed('cancel', adjustmentDraft());
    expect(SENT.cancel).toHaveBeenLastCalledWith('adj-1', { version: 1 });
    expect(onClose).toHaveBeenCalledTimes(4);
  });

  it('is the version the page shows by the next press, not the one that was refused', async () => {
    for (const which of ACTS) {
      type(which, 'سبب');
      await refusedWith(which, stale);
      SENT[which].mockClear().mockResolvedValue(done(which));
      await pressed(which, { ...ON[which], version: 9 });
      expect(SENT[which], which).toHaveBeenCalledOnce();
      expect(SENT[which].mock.lastCall?.[1], which).toMatchObject({ version: 9 });
      vi.clearAllMocks();
      state.held = [];
    }
  });

  it('is told once it lands, and on a 204 also that the adjustment is out of reach', async () => {
    for (const which of ACTS) {
      SENT[which].mockResolvedValue(done(which));
      type(which, 'سبب');
      await pressed(which);
      expect(success, which).toHaveBeenLastCalledWith(ar(OUTCOME[which]));
      SENT[which].mockResolvedValue(undefined);
      await pressed(which);
      expect(success, which).toHaveBeenLastCalledWith(ar(OUTCOME[which]), ar(`${P}.outcomes.gone`));
    }
  });
});

it('holds its dialog while a press is out, whichever it is', () => {
  for (const which of ACTS) {
    state.held = [];
    drawn(which);
    expect(waits(), which).toBe(false);
    state.out = true;
    drawn(which);
    expect(waits(), which).toBe(true);
    state.out = false;
  }
});

describe('a refused submission', () => {
  it('says all that the draft lacks at once, a sentence a line, a line’s by its item', async () => {
    await refusedWith(
      'submit',
      blocked([
        { field: 'lines.0.itemId', code: 'notStocked' },
        { field: 'lines.1.reason', code: 'required' },
        { field: 'attachments', code: 'evidenceMissing' },
        { field: 'departmentId', code: 'copyMoved' },
      ]),
    );
    const html = drawn('submit');
    expect(alertBox(html)).toBe(
      [
        ofItem(lineIn.itemName.ar, 'notStocked'),
        ofItem(lineOut.itemName.ar, 'reasonMissing'),
        ar(`${P}.refusals.evidenceMissing`),
        ar(`${P}.refusals.copyMoved`),
      ].join('\n'),
    );
    expect(html).toMatch(
      /<p role="alert" data-administration-refusal="" class="whitespace-pre-line /u,
    );
    await refusedWith('submit', blocked([{ field: 'lines', code: 'noLines' }]));
    expect(alertBox(drawn('submit'))).toBe(ar(`${P}.refusals.noLines`));
    await refusedWith(
      'submit',
      refusal(ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE, 422, [
        { field: 'warehouseId', code: 'inactive' },
      ]),
    );
    expect(alertBox(drawn('submit'))).toBe(ar(`${P}.refusals.warehouseInactive`));
  });

  it.each([...ADMINISTRATION_APPROVAL_CHAIN_PROBLEMS])(
    'says its chain’s problem in its own words, and none of the server’s: %s',
    async (problem) => {
      await refusedWith(
        'submit',
        refusal(ErrorCodes.ADMINISTRATION_APPROVAL_CHAIN_MISSING, 422, [
          { field: 'approval', code: problem, message: 'server english' },
        ]),
      );
      const said = alertBox(drawn('submit'));
      expect(said).toBe(ar(`${P}.refusals.chain.${problem}`));
      expect(said).not.toContain('server english');
    },
  );

  it('names the lines it was refused for, whatever the page shows since', async () => {
    await refusedWith('submit', blocked([{ field: 'lines.1.itemId', code: 'notStocked' }]));
    const since = adjustmentDraft({ version: 2, lines: [lineWriteOff, lineIn, lineOut] });
    expect(alertBox(drawn('submit', since))).toBe(ofItem(lineOut.itemName.ar, 'notStocked'));
  });
});

describe('any of the three that was refused', () => {
  it('stays in its dialog, in the reader’s words, and is taken back on the next press', async () => {
    for (const which of ACTS) {
      type(which, 'سبب');
      await refusedWith(which, forbidden);
      const html = drawn(which);
      expect(alertBox(html), which).toBe(errorMessage(forbidden, 'ar'));
      if (which !== 'submit') expect(html, which).toContain('سبب</textarea>');
      SENT[which].mockReturnValue(new Promise(() => undefined));
      void frame.mock.lastCall?.[0].onSave();
      expect(state.held[FAILURE[which]], which).toBeNull();
      state.held = [];
    }
  });

  it('says nothing of a moved version, and waits, until the adjustment has been read again', async () => {
    for (const which of ACTS) {
      type(which, 'سبب');
      await refusedWith(which, stale);
      expect(alertBox(drawn(which, ON[which], { rereading: true })), which).toBeNull();
      expect(waits(), which).toBe(true);
      expect(alertBox(drawn(which, ON[which], { unread: true })), which).toBe(
        ar(`${P}.refusals.staleUnread`),
      );
      expect(waits(), which).toBe(false);
      expect(alertBox(drawn(which, { ...ON[which], version: 9 })), which).toBe(
        ar(`${P}.refusals.stale`),
      );
      expect(waits(), which).toBe(false);
      state.held = [];
    }
  });

  it('is forgotten as the dialog closes, but what was typed over a moved version stays', () => {
    for (const which of ACTS) {
      for (const [error, kept] of [
        [stale, 'سبب'],
        [forbidden, ''],
      ] as const) {
        type(which, 'سبب');
        state.held[FAILURE[which]] = { error, adjustment: ON[which] };
        settled(which, ON[which], false);
        expect(state.held[FAILURE[which]], which).toBeNull();
        if (which !== 'submit') expect(state.held[0], which).toBe(kept);
      }
      state.held = [];
    }
  });

  it('closes, saying the adjustment moved on, once its re-read offers the act no more', () => {
    for (const which of ACTS) {
      vi.clearAllMocks();
      const gone = adjustmentDetail({ status: 'rejected', version: 9, availableActions: [] });
      // Nothing was pressed here, so nothing closes the dialog.
      expect(settled(which, gone), which).toBe(0);
      state.held[FAILURE[which]] = { error: forbidden, adjustment: ON[which] };
      expect(settled(which, ON[which]), which).toBe(0);
      if (which === 'submit') {
        // One that was sent since by another is told as theirs only after a lost answer.
        expect(settled(which, done(which, 'u-9')), which).toBe(1);
      } else {
        expect(settled(which, gone), which).toBe(1);
      }
      expect(failed.mock.calls, which).toEqual([
        [ar(`${REQUEST}.refusals.movedTitle`), ar(`${P}.refusals.moved`)],
      ]);
      expect(told, which).not.toHaveBeenCalled();
      state.held = [];
    }
  });

  it('stays while its own act is offered, and goes once only the others are', () => {
    for (const which of ACTS) {
      const offers = (mine: boolean): Detail => ({
        ...ON[which],
        version: 9,
        availableActions: ON[which].availableActions.filter(({ key }) => (key === which) === mine),
      });
      state.held[FAILURE[which]] = { error: forbidden, adjustment: ON[which] };
      expect(settled(which, offers(true)), which).toBe(0);
      expect(settled(which, offers(false)), which).toBe(1);
      vi.clearAllMocks();
      state.held = [];
    }
  });

  it('is told by a toast once its dialog is gone, by the act, the number and the same words', async () => {
    const numbered = { ...ON, submit: adjustmentReturned() };
    for (const which of ACTS) {
      type(which, 'سبب');
      SENT[which].mockRejectedValue(forbidden);
      drawn(which, numbered[which]);
      const save = frame.mock.lastCall?.[0].onSave;
      // The page is left while the press is out.
      for (const effect of state.effects.slice(0, state.before)) {
        const leave = effect();
        if (typeof leave === 'function') (leave as () => void)();
      }
      await save?.();
      expect(failed, which).toHaveBeenLastCalledWith(
        ar(`${REQUEST}.refusals.notDoneTitle`, { act: ar(`${P}.dialogs.${which}.title`) }),
        `ADJ-2026-000001: ${errorMessage(forbidden, 'ar')}`,
      );
      state.held = [];
    }
  });
});

describe('any of the three that no answer came to', () => {
  it('may be pressed again once the record is read again as it was', async () => {
    for (const which of ACTS) {
      type(which, 'سبب');
      await refusedWith(which, lost);
      expect(settled(which, ON[which]), which).toBe(0);
      expect(alertBox(drawn(which)), which).toBe(errorMessage(lost, 'ar'));
      expect(waits(), which).toBe(false);
      state.held = [];
    }
  });

  it('closes as done once the record shows it in this reader’s name', async () => {
    for (const which of ACTS) {
      for (const error of [lost, stale]) {
        vi.clearAllMocks();
        type(which, 'سبب');
        // A second press, found stale, is this reader's too: the first is what landed.
        await refusedWith(which, error);
        expect(alertBox(drawn(which, done(which))), which).toBeNull();
        expect(waits(), which).toBe(true);
        expect(settled(which, done(which)), which).toBe(1);
        expect(told.mock.calls, which).toEqual([
          [ar(OUTCOME[which]), ar(`${P}.dialogs.${which}.landed`)],
        ]);
        expect(failed, which).not.toHaveBeenCalled();
        state.held = [];
      }
    }
  });

  it('says that another submitted or cancelled it, and never so of a press that was refused', async () => {
    for (const which of ['submit', 'cancel'] as const) {
      type(which, 'سبب');
      await refusedWith(which, lost);
      expect(settled(which, done(which, 'u-9')), which).toBe(1);
      expect(told.mock.calls, which).toEqual([
        [ar(OUTCOME[which]), ar(`${P}.dialogs.${which}.overtaken`)],
      ]);
      vi.clearAllMocks();
      state.held = [];
      type(which, 'سبب');
      await refusedWith(which, stale);
      expect(settled(which, done(which, 'u-9')), which).toBe(1);
      expect(told, which).not.toHaveBeenCalled();
      expect(failed, which).toHaveBeenCalledOnce();
      vi.clearAllMocks();
      state.held = [];
    }
  });

  it('is not told as this reader’s own return where another returned it', async () => {
    type('return', 'سبب');
    await refusedWith('return', lost);
    expect(settled('return', done('return', 'u-9'))).toBe(1);
    expect(told).not.toHaveBeenCalled();
    expect(failed.mock.calls).toEqual([
      [ar(`${REQUEST}.refusals.movedTitle`), ar(`${P}.refusals.moved`)],
    ]);
  });

  it('leaves no words behind once the return they were typed for has landed', () => {
    type('return', 'سبب');
    // The second press was found stale: the first is what landed, so nothing is to be sent again.
    state.held[FAILURE.return] = { error: stale, adjustment: ON.return };
    settled('return', done('return'), false);
    expect(state.held[0]).toBe('');
  });

  it('is not told by the day of an earlier round: a returned draft keeps the one it was sent on', async () => {
    const again = adjustmentReturned({ submittedBy: 'u-1' });
    await refusedWith('submit', lost, again);
    expect(settled('submit', again)).toBe(0);
    expect(alertBox(drawn('submit', again))).toBe(errorMessage(lost, 'ar'));
    const sent = adjustmentPending({
      version: 4,
      submittedBy: 'u-1',
      submittedAt: '2026-12-20T09:00:00.000Z',
      availableActions: [],
    });
    expect(settled('submit', sent)).toBe(1);
    expect(told).toHaveBeenCalledOnce();
  });

  it('says nothing over a dialog that is closed', () => {
    for (const which of ACTS) {
      state.held[FAILURE[which]] = { error: lost, adjustment: ON[which] };
      expect(settled(which, done(which), false), which).toBe(0);
      state.held = [];
    }
    expect(told).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
  });
});
