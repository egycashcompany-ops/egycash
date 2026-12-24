// What a dialog of a document's acts holds from one drawing to the next (P4.W3): a refused press, which goes
// as the dialog closes and is not taken in once it has closed, so that the next opening is not drawn over
// it; a press, which is out until all that it does has ended; and a choice, which stands on the version it
// was made on alone, but while it is being sent. And the way to a box that keeps a press from being sent.
//
// The suite runs in node with no DOM. The hooks are called as a component would call them, over a React
// whose `useState` and `useRef` keep what they hold in `kept` from one drawing to the next, and whose
// `useEffect` runs its effect at once where a dependency changed.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import { ErrorCodes } from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { toast } from '../../../shared/ui/toast/toast-store';
import { ar } from '../screen-fixtures';
import { usePress } from './AdministrationDialogFrame';
import { goToBox, useChoiceOn, useRefusedPress } from './act-dialogs';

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
      return [kept.cells[at], (next: unknown) => (kept.cells[at] = next)];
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
});
const drawing = <T>(hook: () => T): T => {
  kept.at = 0;
  return hook();
};

describe('a refused press', () => {
  const R = 'administration.purchaseRequests.refusals';
  const refused = { error: new ApiError(ErrorCodes.STALE_DOCUMENT, 'server english', 409) };
  const lost = { error: new ApiError(ErrorCodes.INTERNAL, 'server english', 503) };
  const drawn = (open: boolean) =>
    drawing(() => useRefusedPress<{ error: unknown }>(open, 'إصدار', () => 'تغيّر المستند'));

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
      'تغيّر المستند',
    );
    expect(drawn(true)[0]).toBeNull();
    // The press that was still out when they opened it again is the one this dialog now waits for.
    refuse(refused);
    expect(drawn(true)[0]).toBe(refused);
    expect(said).toHaveBeenCalledOnce();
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
      ar(`${R}.unconfirmed`),
    );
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
