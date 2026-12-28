// What a dialog of a document's acts holds from one drawing to the next (P4.W3): a refused press, which goes
// as the dialog closes and is not taken in once it has closed, nor by the next opening, which is not drawn
// over it; a press, which is out until all that it does has ended; and a choice, which stands on the
// version it was made on alone, but while it is being sent. And the way to a box that keeps a press from
// being sent; and the prints so far of an order or a receipt, which a page knows before its record says them
// (P4.W4, P5.W6a).
//
// The suite runs in node with no DOM. The hooks are called as a component would call them, over a React
// whose `useState` and `useRef` keep what they hold in `kept` from one drawing to the next, and whose
// `useEffect` runs its effect at once where a dependency changed.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import { ErrorCodes, PO_PRINTS_RECORD } from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { toast } from '../../../shared/ui/toast/toast-store';
import { ar } from '../screen-fixtures';
import { orderDetail, orderPaper } from '../purchase-order-fixtures';
import { usePress } from './AdministrationDialogFrame';
import { usePrintsSoFar } from './PrintOrderDialog';
import {
  goToBox,
  mayHaveLanded,
  sayGoneOrDone,
  useChoiceOn,
  useClosedWhenActGone,
  useRefusedPress,
} from './act-dialogs';

const kept = vi.hoisted(() => ({
  cells: [] as unknown[],
  at: 0,
  deps: [] as unknown[][],
  /** What each effect undoes, by its cell. */
  undo: [] as (() => void)[],
}));
vi.mock('../../../platform/localization/useT', async () => {
  const { translate } = await import('../../../platform/localization/i18n');
  return {
    useT: () => (key: string, params?: Record<string, string>) => translate('ar', key, params),
  };
});
const said = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const told = vi.spyOn(toast, 'info').mockImplementation(() => 'toast');
vi.mock('react', async (importOriginal) => {
  const cell = (initial: unknown): number => {
    const at = kept.at++;
    if (!(at in kept.cells)) kept.cells[at] = initial;
    return at;
  };
  return {
    ...(await importOriginal<typeof ReactModule>()),
    useState: (initial: unknown) => {
      const at = cell(initial);
      const set = (next: unknown): unknown =>
        (kept.cells[at] =
          typeof next === 'function' ? (next as (was: unknown) => unknown)(kept.cells[at]) : next);
      return [kept.cells[at], set];
    },
    useRef: (initial: unknown) => kept.cells[cell({ current: initial })],
    useEffect: (effect: () => (() => void) | undefined, deps: unknown[]) => {
      const at = cell(null);
      const before = kept.deps[at];
      kept.deps[at] = deps;
      if (before !== undefined && deps.every((dep, i) => dep === before[i])) return;
      kept.undo[at]?.();
      kept.undo[at] = effect() ?? (() => undefined);
    },
  };
});
beforeEach(() => {
  kept.cells = [];
  kept.deps = [];
  kept.undo = [];
  said.mockClear();
  told.mockClear();
});
const drawing = <T>(hook: () => T): T => {
  kept.at = 0;
  return hook();
};

describe('a refused press', () => {
  const R = 'administration.purchaseRequests.refusals';
  const refused = { error: new ApiError(ErrorCodes.FORBIDDEN, 'server english', 403) };
  const stale = { error: new ApiError(ErrorCodes.STALE_DOCUMENT, 'server english', 409) };
  const lost = { error: new ApiError(ErrorCodes.INTERNAL, 'server english', 503) };
  const drawn = (
    open: boolean,
    of: string | null = 'PO-2026-000412',
    putBack: () => void = () => undefined,
  ) =>
    drawing(() =>
      useRefusedPress<{ error: unknown }>(
        open,
        { act: 'إصدار', of },
        () => 'لا تملك هذا الإجراء',
        putBack,
      ),
    );

  it('is held while the dialog is open, and gone before it opens again', () => {
    drawn(true)[1](refused);
    expect(drawn(true)[0]).toBe(refused);
    drawn(false);
    expect(drawn(true)[0]).toBeNull();
    expect(said).not.toHaveBeenCalled();
  });

  it('is taken back by the next press', () => {
    drawn(true)[1](refused);
    drawn(true)[1](null);
    expect(drawn(true)[0]).toBeNull();
  });

  it('is told, and not held, when its answer finds the dialog closed', () => {
    const [, refuse] = drawn(true);
    drawn(false);
    refuse(refused);
    expect(said).toHaveBeenCalledExactlyOnceWith(
      ar(`${R}.notDoneTitle`, { act: 'إصدار' }),
      'PO-2026-000412: لا تملك هذا الإجراء',
    );
    expect(drawn(true)[0]).toBeNull();
  });

  it('is told too, and not held, when its answer finds the dialog closed and opened again', () => {
    const [, refuse, stillThere] = drawn(true);
    expect(stillThere()).toBe(true);
    drawn(false);
    expect(stillThere()).toBe(false);
    const [, refuseNow, stillHere] = drawn(true);
    // It is open on the same document, and its reader has pressed nothing in it.
    expect([stillThere(), stillHere()]).toEqual([false, true]);
    refuse(refused);
    expect(said).toHaveBeenCalledOnce();
    expect(drawn(true)[0]).toBeNull();
    refuseNow(refused);
    expect(drawn(true)[0]).toBe(refused);
    expect(said).toHaveBeenCalledOnce();
  });

  it('puts back what was entered, after a moved version alone and for the next opening alone', () => {
    for (const [answer, reopened, times] of [
      [stale, false, 1],
      [refused, false, 0],
      [lost, false, 0],
      // The dialog open by then is the reader's own again: nothing is written over what they do in it.
      [stale, true, 0],
    ] as const) {
      kept.cells = [];
      kept.deps = [];
      kept.undo = [];
      const putBack = vi.fn();
      const [, refuse] = drawn(true, null, putBack);
      // Of the drawing they pressed in, whatever a later one would put back.
      drawn(true, null, () => expect.unreachable());
      drawn(false);
      if (reopened) drawn(true);
      refuse(answer);
      expect(putBack).toHaveBeenCalledTimes(times);
    }
    // Refused while the dialog was open, it is all still in it.
    const putBack = vi.fn();
    drawn(true, null, putBack)[1](stale);
    expect(putBack).not.toHaveBeenCalled();
  });

  it('knows in its opening of a press before it that no answer came to', () => {
    /** Pressed again over a press refused with `first`: what the dialog then holds of `second`. */
    const again = (first: typeof lost, second: typeof lost) => {
      drawn(true)[1](first);
      const [, answer] = drawn(true);
      // As a dialog presses: the last refusal is taken back first.
      answer(null);
      answer(second);
      return drawn(true)[0];
    };
    // Refused for the version that the first one moved.
    const held = again(lost, stale);
    expect(held).toMatchObject(stale);
    expect(held !== null && mayHaveLanded(held)).toBe(true);
    // And of the next one after that.
    const [, answer] = drawn(true);
    answer(refused);
    expect(mayHaveLanded(drawn(true)[0] ?? refused)).toBe(true);
    // Every press answered: none landed. Nor does one made in an opening before this one count.
    drawn(false);
    expect(again(refused, stale)).toBe(stale);
    expect(mayHaveLanded(stale)).toBe(false);
    drawn(true)[1](lost);
    drawn(false);
    drawn(true)[1](stale);
    expect(drawn(true)[0]).toBe(stale);
  });

  it('is not called refused, nor what was entered put back, where one before it may have landed', () => {
    const putBack = vi.fn();
    drawn(true, null, putBack)[1](lost);
    const [, answer] = drawn(true, null, putBack);
    answer(null);
    drawn(false);
    answer(stale);
    expect(said).toHaveBeenCalledExactlyOnceWith(
      ar(`${R}.unconfirmedTitle`, { act: 'إصدار' }),
      ar(`${R}.unconfirmed`),
    );
    expect(putBack).not.toHaveBeenCalled();
  });

  it('is told too to a reader who left the page with the dialog open', () => {
    const [, refuse] = drawn(true);
    for (const undo of kept.undo) undo?.();
    refuse(refused);
    expect(said).toHaveBeenCalledOnce();
  });

  it('is not called refused where no answer came: it may have landed', () => {
    const [, refuse] = drawn(true);
    drawn(false);
    refuse(lost);
    expect(said).toHaveBeenCalledExactlyOnceWith(
      ar(`${R}.unconfirmedTitle`, { act: 'إصدار' }),
      `PO-2026-000412: ${ar(`${R}.unconfirmed`)}`,
    );
  });

  it('says of a moved version nothing of the page, which may be another document’s by then', () => {
    const [, refuse] = drawn(true);
    drawn(false);
    refuse(stale);
    const [title, words] = said.mock.lastCall ?? [];
    expect(title).toBe(ar(`${R}.notDoneTitle`, { act: 'إصدار' }));
    expect(words).toBe(`PO-2026-000412: ${ar(`${R}.movedBefore`)}`);
    expect(words).not.toContain('الصفحة');
  });

  it('is not held against the next thing a dialog asks of', () => {
    const asking = (of: string | false) =>
      drawing(() =>
        useRefusedPress<{ error: unknown }>(of, { act: 'إزالة', of: of || null }, () => 'تعذّر'),
      );
    const [, refuse] = asking('الأول');
    asking(false);
    asking('الثاني');
    refuse(refused);
    expect(said).toHaveBeenCalledExactlyOnceWith(
      ar(`${R}.notDoneTitle`, { act: 'إزالة' }),
      'الأول: تعذّر',
    );
    // Nor one it was showing, where the dialog went from one thing to the next without closing.
    asking('الثاني')[1](refused);
    expect(asking('الثاني')[0]).toBe(refused);
    asking('الثالث');
    expect(asking('الثالث')[0]).toBeNull();
    expect(asking('الثاني')[0]).toBeNull();
    asking('الثاني')[1](refused);
    expect(asking('الثاني')[0]).toBe(refused);
  });

  it('names no document that has no number yet', () => {
    const [, refuse] = drawn(true, null);
    drawn(false, null);
    refuse(stale);
    refuse(lost);
    expect(said.mock.calls.map(([, words]) => words)).toEqual([
      ar(`${R}.movedBefore`),
      ar(`${R}.unconfirmed`),
    ]);
  });
});

describe('a dialog whose act is gone after its refused press', () => {
  const R = 'administration.purchaseRequests.refusals';
  const lost = { error: new ApiError(ErrorCodes.INTERNAL, 'server english', 503) };
  const refused = { error: new ApiError(ErrorCodes.STALE_DOCUMENT, 'server english', 409) };
  const closes = (
    failure: { error: unknown; unanswered?: boolean } | null,
    ...say: [] | [typeof sayGoneOrDone]
  ) => {
    const onClose = vi.fn();
    drawing(() =>
      useClosedWhenActGone(
        true,
        failure,
        { availableActions: [] },
        'issue',
        'تغيّر المستند',
        onClose,
        ...say,
      ),
    );
    return onClose.mock.calls.length;
  };
  const gone = ar(`${R}.movedTitle`);

  it('closes with the document’s own words, and without a refusal stays', () => {
    expect(closes(null)).toBe(0);
    expect(closes(refused)).toBe(1);
    expect(closes(lost)).toBe(1);
    expect(said.mock.calls).toEqual([
      [gone, 'تغيّر المستند'],
      [gone, 'تغيّر المستند'],
    ]);
  });

  it('does not call refused a press that may have landed, where the record does not tell', () => {
    expect(closes(lost, sayGoneOrDone)).toBe(1);
    expect(said).not.toHaveBeenCalled();
    expect(told).toHaveBeenCalledExactlyOnceWith(gone, ar(`${R}.unconfirmed`));
    // Nor one refused for the version it moved.
    expect(closes({ ...refused, unanswered: true }, sayGoneOrDone)).toBe(1);
    expect(said).not.toHaveBeenCalled();
    expect(told).toHaveBeenCalledTimes(2);
    expect(closes(refused, sayGoneOrDone)).toBe(1);
    expect(said).toHaveBeenCalledExactlyOnceWith(gone, 'تغيّر المستند');
    expect(told).toHaveBeenCalledTimes(2);
  });
});

describe('a press', () => {
  const drawn = () => drawing(usePress);

  it('is out from the click until what it does has ended, however it ends', async () => {
    for (const ends of ['answered', 'refused'] as const) {
      const said: string[] = [];
      let answer = (): void => undefined;
      const send = vi.fn(async () => {
        await new Promise<void>((resolve, reject) => {
          answer = ends === 'answered' ? resolve : () => reject(new Error(ends));
        });
        said.push('told');
      });
      expect(drawn()[0], ends).toBe(false);
      const pressed = drawn()[1](send).catch(() => said.push('told'));
      expect(drawn()[0], ends).toBe(true);
      // A second click, before or after it is drawn, sends nothing.
      await drawn()[1](send);
      expect(send, ends).toHaveBeenCalledOnce();
      expect(drawn()[0], ends).toBe(true);
      answer();
      await pressed;
      expect(said, ends).toEqual(['told']);
      expect(drawn()[0], ends).toBe(false);
    }
  });
});

describe('a choice', () => {
  const drawn = (version: number, sending = false) =>
    drawing(() => useChoiceOn<string>(version, sending));

  it('stands on the version it was made on, and is asked for again on the next', () => {
    expect(drawn(7)).toMatchObject({ choice: null, overtaken: false });
    drawn(7).choose('approved');
    expect(drawn(7)).toMatchObject({ choice: 'approved', overtaken: false });
    expect(drawn(8)).toMatchObject({ choice: null, overtaken: true });
    drawn(8).choose('rejected');
    expect(drawn(8)).toMatchObject({ choice: 'rejected', overtaken: false });
    drawn(8).choose(null);
    expect(drawn(8)).toMatchObject({ choice: null, overtaken: false });
    expect(drawn(9)).toMatchObject({ choice: null, overtaken: false });
  });

  it('stands while it is being sent, though the page has the new version before the answer', () => {
    drawn(7).choose('approved');
    expect(drawn(8, true)).toMatchObject({ choice: 'approved', overtaken: false });
  });
});

describe('the prints of an order so far', () => {
  const LAST = '2026-12-19T22:30:00.000Z';
  const order = orderDetail({ status: 'approved', printCount: 1, lastPrintedAt: LAST });
  const drawn = (now = order, readAt = 100) =>
    drawing(() => usePrintsSoFar(now, PO_PRINTS_RECORD[now.status], readAt));
  const printed = (printNumber: number | null) => () =>
    Promise.resolve(orderPaper({ printNumber }));
  const lost = new ApiError(ErrorCodes.INTERNAL, 'x', 503);
  const failing = (error: unknown) => () => Promise.reject<ReturnType<typeof orderPaper>>(error);

  it('are the record’s, or the last answer’s own number until the record says it', async () => {
    expect(drawn()).toMatchObject({ count: 1, lastAt: LAST, unsure: false });
    await expect(drawn().counting(printed(2))).resolves.toMatchObject({ printNumber: 2 });
    // The day on the record is the first one's: it is not shown beside the second.
    expect(drawn()).toMatchObject({ count: 2, lastAt: null, unsure: false });
    const read = { ...order, printCount: 2, lastPrintedAt: '2026-12-20T08:00:00.000Z' };
    expect(drawn(read, 200)).toMatchObject({ count: 2, lastAt: read.lastPrintedAt });
    // A preview has no number, and takes nothing back.
    await drawn().counting(printed(null));
    expect(drawn()).toMatchObject({ count: 2 });
    expect(drawing(() => usePrintsSoFar(undefined, false, 0))).toMatchObject({ unsure: false });
  });

  it('keep the highest number of two answered the other way round', async () => {
    await drawn().counting(printed(3));
    await drawn().counting(printed(2));
    expect(drawn()).toMatchObject({ count: 3 });
  });

  it('count the one the server counted of a document that the page still holds uncounted', async () => {
    // Approved by somebody since this page read it.
    const pending = orderDetail({ status: 'pendingApproval' });
    await drawn(pending).counting(printed(1));
    expect(drawn(pending)).toMatchObject({ count: 1, lastAt: null, unsure: false });
  });

  it('keep the one known when the next fails, and are in doubt until the record is read again', async () => {
    await drawn().counting(printed(2));
    await expect(drawn().counting(failing(lost))).rejects.toBe(lost);
    expect(drawn()).toMatchObject({ count: 2, unsure: true });
    // Read again, it says how many there are, though it be as many as before.
    expect(drawn(order, 200)).toMatchObject({ count: 2, unsure: false });
  });

  it('show no day while in doubt, and are in none once a later print has its number', async () => {
    await expect(drawn().counting(failing(lost))).rejects.toBe(lost);
    // The record's day may not be the last print's.
    expect(drawn()).toMatchObject({ count: 1, lastAt: null, unsure: true });
    // A preview has no number, and settles nothing.
    await drawn().counting(printed(null));
    expect(drawn().unsure).toBe(true);
    // The third counts the one in doubt, though the record was not read since.
    await drawn().counting(printed(3));
    expect(drawn()).toMatchObject({ count: 3, lastAt: null, unsure: false });
  });

  it('are in no doubt after a refusal, nor after a preview, which is not counted', async () => {
    const refusal = new ApiError(ErrorCodes.FORBIDDEN, 'x', 403);
    await expect(drawn().counting(failing(refusal))).rejects.toBe(refusal);
    expect(drawn().unsure).toBe(false);
    const pending = { ...order, status: 'pendingApproval' as const };
    await expect(drawn(pending).counting(failing(lost))).rejects.toBe(lost);
    expect(drawn(pending).unsure).toBe(false);
  });

  it('are in doubt by the reading held as the print failed, not the one it was pressed on', async () => {
    let fail = (): void => undefined;
    const pressed = drawn().counting(() => new Promise((_, reject) => (fail = () => reject(lost))));
    drawn(order, 200);
    fail();
    await expect(pressed).rejects.toBe(lost);
    expect(drawn(order, 200).unsure).toBe(true);
  });
});

describe('the way to the box that keeps a press from being sent', () => {
  it('is the focus, which brings it into view', () => {
    const focus = vi.fn();
    const querySelector = vi.fn((_selector: string): { focus: () => void } | null => ({ focus }));
    vi.stubGlobal('document', { querySelector });
    goToBox('[data-cut-line="l-2"]');
    expect(querySelector).toHaveBeenCalledExactlyOnceWith(
      '[role="dialog"] [data-cut-line="l-2"] input',
    );
    expect(focus).toHaveBeenCalledOnce();
    querySelector.mockReturnValue(null);
    expect(() => goToBox('x')).not.toThrow();
    vi.unstubAllGlobals();
  });
});
