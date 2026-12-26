// What the module's editors share of a save: one is out at a time, however soon a second press comes, and
// none goes once one was taken, while a refused one, or one that broke, leaves the way free; the reader is
// known to be on the page or gone from it; and a refusal that finds them gone is said by the editor's
// title and the document's name, in words that speak of no page.
//
// The suite runs in node with no DOM. The hook is called as a page would call it, over a React whose
// `useRef` keeps what it holds from one drawing to the next, and whose `useEffect` runs its effect as the
// page is mounted, handing the case what takes it down.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import { ErrorCodes } from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { toast } from '../../../shared/ui/toast/toast-store';
import { ar } from '../screen-fixtures';
import { sayLateRefusal, useEditorSave } from './editor-save';

const kept = vi.hoisted(() => ({
  refs: [] as { current: unknown }[],
  at: 0,
  effect: (): (() => void) => () => undefined,
}));
vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof ReactModule>()),
  useRef: (initial: unknown) => (kept.refs[kept.at++] ??= { current: initial }),
  useEffect: (effect: () => () => void, deps: unknown[]) => {
    // On each mount alone, and not on each drawing.
    if (deps.length !== 0) throw new Error('it waits for something');
    kept.effect = effect;
  },
}));
const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');

const drawing = <T>(hook: () => T): T => {
  kept.at = 0;
  return hook();
};
const drawn = (): ReturnType<typeof useEditorSave> => drawing(useEditorSave);
/** An answer the case gives when it wants to. */
const waiting = () => {
  const at = {} as { resolve: (taken: boolean) => void; reject: (reason: unknown) => void };
  const promise = new Promise<boolean>((resolve, reject) => Object.assign(at, { resolve, reject }));
  return { promise, ...at };
};
beforeEach(() => {
  kept.refs = [];
  failed.mockClear();
});

describe('a save', () => {
  it('is the one out until it is answered, on that drawing and on the next', async () => {
    const first = waiting();
    const send = vi.fn(() => first.promise);
    const { once } = drawn();
    const pressed = once(send);
    // Sent as it is pressed: what the page takes back of the last one goes at once.
    expect(send).toHaveBeenCalledOnce();
    await once(send);
    await drawn().once(send);
    expect(send).toHaveBeenCalledOnce();
    first.resolve(false);
    await pressed;
    // Refused, it may be pressed again, without the page being drawn in between.
    await once(send);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('is the last once it was taken: the page is on its way out', async () => {
    const send = vi.fn(() => Promise.resolve(true));
    const { once } = drawn();
    await once(send);
    await once(send);
    await drawn().once(send);
    expect(send).toHaveBeenCalledOnce();
  });

  it('that broke is told as any other error, and does not hold the next one back', async () => {
    const broke = new Error('broke');
    const { once } = drawn();
    await expect(once(() => Promise.reject(broke))).rejects.toBe(broke);
    const send = vi.fn(() => Promise.resolve(true));
    await once(send);
    expect(send).toHaveBeenCalledOnce();
  });
});

describe('the reader', () => {
  it('is on the page from its mounting until it goes, and again when it is mounted twice', () => {
    const { stillHere } = drawn();
    expect(stillHere()).toBe(true);
    const goes = kept.effect();
    expect(stillHere()).toBe(true);
    goes();
    expect(stillHere()).toBe(false);
    // React's strict mode takes a page down once, as it is mounted, and mounts it again.
    kept.effect();
    expect(stillHere()).toBe(true);
  });
});

describe('a refusal that finds the reader gone', () => {
  const R = 'administration.purchaseRequests.refusals';
  const act = 'تعديل أمر شراء';
  const refused = new ApiError(ErrorCodes.FORBIDDEN, 'x', 403);
  const stale = new ApiError(ErrorCodes.STALE_DOCUMENT, 'x', 409);
  const crashed = new ApiError(ErrorCodes.INTERNAL, 'x', 500);
  const words = 'لا تملك هذا الإجراء';

  it('is said by what was pressed and why, in words that speak of no page', () => {
    for (const [error, more, title, said] of [
      [refused, {}, 'notDoneTitle', words],
      [stale, {}, 'notDoneTitle', ar(`${R}.movedBefore`)],
      [crashed, {}, 'unconfirmedTitle', ar(`${R}.unconfirmed`)],
      // A new document's may be found in a place of its own.
      [crashed, { unknown: 'راجع القائمة' }, 'unconfirmedTitle', 'راجع القائمة'],
      [refused, { unknown: 'راجع القائمة' }, 'notDoneTitle', words],
      // Nothing can have been saved, whatever came of the answer.
      [crashed, { lost: false }, 'notDoneTitle', words],
      // One before it got no answer, and may be what moved the version; it refused nothing else.
      [stale, { unanswered: true }, 'unconfirmedTitle', ar(`${R}.unconfirmed`)],
      [refused, { unanswered: true }, 'notDoneTitle', words],
    ] as const) {
      sayLateRefusal(ar, error, { act, of: null, words, ...more });
      expect(failed).toHaveBeenLastCalledWith(ar(`${R}.${title}`, { act }), said);
      // Under the document's name, where it has one: they may be on another document's page.
      sayLateRefusal(ar, error, { act, of: 'PO-2026-000007', words, ...more });
      expect(failed).toHaveBeenLastCalledWith(
        ar(`${R}.${title}`, { act }),
        `PO-2026-000007: ${said}`,
      );
    }
  });
});
