// Where the answer to a decision, or to a note, is said: in the dialog it was pressed in, once and in the
// dialog's own words; or in a toast that names the request, when that dialog was closed meanwhile, or
// opened on another request.
//
// The suite runs in node with no DOM, so a dialog is drawn by calling it as React would, over cells that
// keep its hooks from one drawing to the next; what the frame is handed is what the reader is shown.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import { ErrorCodes, type ExecutiveDecisionDto } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { ApiError } from '../../../shared/lib/api-client';
import { toast } from '../../../shared/ui/toast/toast-store';

const kept = vi.hoisted(() => ({
  cells: [] as unknown[],
  at: 0,
  deps: [] as (readonly unknown[] | undefined)[],
  undo: [] as (() => void)[],
  /** The effects of this drawing, run once it is over. */
  due: [] as (() => void)[],
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  const cell = (initial: unknown): number => {
    const at = kept.at++;
    if (at === kept.cells.length) kept.cells.push(initial);
    return at;
  };
  return {
    ...actual,
    useState: (initial: unknown) => {
      const at = cell(typeof initial === 'function' ? (initial as () => unknown)() : initial);
      return [
        kept.cells[at],
        (next: unknown) =>
          (kept.cells[at] =
            typeof next === 'function'
              ? (next as (was: unknown) => unknown)(kept.cells[at])
              : next),
      ];
    },
    useRef: (initial: unknown) => kept.cells[cell({ current: initial })],
    useCallback: (callback: unknown) => callback,
    useMemo: (make: () => unknown) => make(),
    useEffect: (effect: () => (() => void) | undefined, deps?: readonly unknown[]) => {
      const at = cell(null);
      const before = kept.deps[at];
      kept.deps[at] = deps;
      if (before !== undefined && deps?.every((dep, i) => dep === before[i]) === true) return;
      kept.due.push(() => {
        kept.undo[at]?.();
        kept.undo[at] = effect() ?? (() => undefined);
      });
    },
  };
});
vi.mock('../../../platform/localization/useT', () => ({
  useT: () => (key: string, params?: Record<string, string>) => translate('ar', key, params),
}));
vi.mock('../../../store', async (original) => ({
  ...(await original<object>()),
  useAppSelector: (pick: (s: unknown) => unknown) => pick({ locale: { locale: 'ar' } }),
}));
const sent = vi.hoisted(() => ({ decide: vi.fn(), note: vi.fn() }));
vi.mock('../api/executive-queries', () => ({
  useDecide: () => ({ mutateAsync: sent.decide, isPending: false }),
  useAddDecisionNote: () => ({ mutateAsync: sent.note, isPending: false }),
}));

const { DecideDialog, DecisionNoteDialog } = await import('./DecisionDialogs');

const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const told = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const ar = (key: string): string => translate('ar', key);
const request = (number: string): ExecutiveDecisionDto => ({
  requestType: 'administration.purchaseOrder',
  id: number,
  number,
  requesterName: 'سامي',
  departmentName: null,
  branchId: 'cairo',
  detail: {
    kind: 'purchaseOrder',
    lineCount: 2,
    supplierName: null,
    finalTotal: null,
    currency: 'EGP',
  },
  waitingSince: '2026-12-20T09:00:00.000Z',
  path: `/administration/purchase-orders/${number}`,
  mayDecide: true,
  version: 3,
  notes: [],
});
const NINE = request('PO-9');
const TEN = request('PO-10');
const refusal = new ApiError(ErrorCodes.ADMINISTRATION_APPROVAL_NOT_PENDING, 'server english', 422);

const onClose = vi.fn();
interface Frame {
  open: boolean;
  error: string | null;
  onSave: () => Promise<void>;
}
/** Each dialog, drawn on a request or closed, with the call its press makes and what it says once done. */
const DIALOGS = {
  decision: {
    calls: sent.decide,
    done: 'executive.decide.done.approved',
    /** What it asks about is one object while it is open, as the page's state keeps it. */
    asked: new Map(
      [NINE, TEN].map((one) => [one, { request: one, decision: 'approved' as const }]),
    ),
  },
  note: { calls: sent.note, done: 'executive.note.sent', asked: null },
} as const;
const drawn = (dialog: keyof typeof DIALOGS, on: ExecutiveDecisionDto | null): Frame => {
  kept.at = 0;
  const element =
    dialog === 'decision'
      ? DecideDialog({
          pending: on === null ? null : (DIALOGS.decision.asked.get(on) ?? null),
          onClose,
        })
      : DecisionNoteDialog({ request: on, onClose });
  for (const effect of kept.due.splice(0)) effect();
  return (element as { props: Frame }).props;
};
/** A press that is out on the first order, and how to answer it. */
const pressed = (dialog: keyof typeof DIALOGS) => {
  let answer: { resolve: () => void; reject: (error: Error) => void } | undefined;
  DIALOGS[dialog].calls.mockReturnValue(
    new Promise<void>((resolve, reject) => (answer = { resolve, reject })),
  );
  drawn(dialog, NINE);
  const out = drawn(dialog, NINE).onSave();
  return {
    taken: async () => {
      answer?.resolve();
      await out;
    },
    refused: async () => {
      answer?.reject(refusal);
      await out;
    },
  };
};

beforeEach(() => {
  kept.cells = [];
  kept.deps = [];
  kept.undo = [];
  kept.due = [];
  vi.clearAllMocks();
});

describe.each(['decision', 'note'] as const)('the answer to a %s', (dialog) => {
  it('is said in its own dialog while it is open', async () => {
    const press = pressed(dialog);
    await press.refused();
    expect(drawn(dialog, NINE).error).toBe(ar('executive.decide.moved'));
    expect(onClose).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
    await pressed(dialog).taken();
    expect(onClose).toHaveBeenCalledOnce();
    expect(told).toHaveBeenCalledExactlyOnceWith(ar(DIALOGS[dialog].done));
  });

  it.each([
    ['closed', null],
    ['opened on another', TEN],
    ['opened again on the same', NINE],
  ] as const)(
    'names its request when the dialog was %s meanwhile, and leaves it alone',
    async (_, on) => {
      for (const how of ['refused', 'taken'] as const) {
        const press = pressed(dialog);
        drawn(dialog, null);
        drawn(dialog, on);
        await press[how]();
        expect(drawn(dialog, on).error, how).toBeNull();
        expect(onClose, how).not.toHaveBeenCalled();
      }
      const nine = expect.stringContaining('PO-9') as string;
      expect(failed).toHaveBeenCalledExactlyOnceWith(nine, ar('executive.decide.moved'));
      expect(told).toHaveBeenCalledExactlyOnceWith(ar(DIALOGS[dialog].done), nine);
    },
  );

  it('is told too to a reader who left the page', async () => {
    const press = pressed(dialog);
    for (const undo of kept.undo) undo?.();
    await press.refused();
    expect(failed).toHaveBeenCalledOnce();
  });
});
