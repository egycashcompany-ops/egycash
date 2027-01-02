// A material request's act dialogs (P6 plan §9.4; P6.W1b), proven against what they render and send: each
// press goes to the request's own route with the version on the page, and is said as any request's; a refusal
// is in this kind's words, a line named by its item as the record pressed had it; a cut's is beside its box;
// and a cancel that is gone says that something was issued, or whose draft issue holds it, where that is why.
//
// They are the purchase request's dialogs handed this kind's write and words, so what every one of them does
// with a moved version, with what was typed and with a late answer is that kind's spec's
// (`purchase-request-action-dialogs.spec.tsx`), and a case here is of what was handed. As there, React's
// `useState` keeps the dialog's own states in `held`, the frame is watched, and a case runs its save.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import { ErrorCodes, type AdministrationMaterialRequestDetailDto } from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { toast } from '../../../shared/ui/toast/toast-store';
import * as requestsApi from '../api/material-requests-api';
import {
  materialDraft,
  materialLine,
  materialPending,
  materialUntouched,
} from '../material-request-fixtures';
import { act as listed } from '../purchase-request-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import {
  CancelMaterialRequestDialog,
  DecideMaterialRequestDialog,
  ReturnMaterialRequestDialog,
  SubmitMaterialRequestDialog,
  type MaterialRequestActDialogProps,
} from './MaterialRequestActionDialogs';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
const page = vi.hoisted(() => ({
  held: {} as Record<string, unknown>,
  /** The dialog's states the drawing has yet to ask for, in its order; the frame's come after. */
  next: [] as string[],
  effects: [] as (() => unknown)[],
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useEffect: (effect: () => unknown) => void page.effects.push(effect),
    useState: (initial: unknown) => {
      const key = page.next.shift();
      if (key === undefined) return actual.useState(initial);
      return [page.held[key], (value: unknown) => (page.held[key] = value)];
    },
  };
});
vi.mock('./AdministrationDialogFrame', async (importOriginal) => {
  const actual = await importOriginal<{ AdministrationDialogFrame: (props: never) => unknown }>();
  return { ...actual, AdministrationDialogFrame: vi.fn(actual.AdministrationDialogFrame) };
});
vi.mock('../api/material-requests-api', async (importOriginal) => ({
  ...(await importOriginal<typeof requestsApi>()),
  submitMaterialRequest: vi.fn(),
  decideMaterialRequest: vi.fn(),
  returnMaterialRequest: vi.fn(),
  cancelMaterialRequest: vi.fn(),
}));

const P = 'administration.materialRequests';
/** What any request's dialogs are worded in. */
const ANY = 'administration.purchaseRequests';
const WORDS = 'خفّضوا الكمية';
const PENDING = materialPending();
const DRAFT = materialDraft();
const PAPER = materialLine().lineId;

/** Each act: its dialog, the states it holds in the order it asks for them, its call, and what it says. */
const ACTS = {
  submit: {
    draw: (props: MaterialRequestActDialogProps) => <SubmitMaterialRequestDialog {...props} />,
    states: ['failure'],
    call: 'submitMaterialRequest',
    on: DRAFT,
    sends: { version: 0 },
    says: 'submitted',
  },
  decide: {
    draw: (props: MaterialRequestActDialogProps) => <DecideMaterialRequestDialog {...props} />,
    states: ['sending', 'decision', 'words', 'cuts', 'sentCuts', 'failure'],
    call: 'decideMaterialRequest',
    on: PENDING,
    sends: {
      version: 2,
      decision: 'approved',
      comment: WORDS,
      cuts: [{ lineId: PAPER, qty: 2 }],
    },
    says: 'decided',
  },
  return: {
    draw: (props: MaterialRequestActDialogProps) => <ReturnMaterialRequestDialog {...props} />,
    states: ['words', 'failure'],
    call: 'returnMaterialRequest',
    on: PENDING,
    sends: { version: 2, reason: WORDS },
    says: 'returned',
  },
  cancel: {
    draw: (props: MaterialRequestActDialogProps) => (
      <CancelMaterialRequestDialog {...props} act="cancel" />
    ),
    states: ['words', 'failure'],
    call: 'cancelMaterialRequest',
    on: PENDING,
    sends: { version: 2, reason: WORDS },
    says: 'cancelled',
  },
  withdraw: {
    draw: (props: MaterialRequestActDialogProps) => (
      <CancelMaterialRequestDialog {...props} act="withdraw" />
    ),
    states: ['words', 'failure'],
    call: 'cancelMaterialRequest',
    on: PENDING,
    sends: { version: 2, reason: WORDS },
    says: 'withdrawn',
  },
} as const;
type Act = keyof typeof ACTS;
const NAMES = Object.keys(ACTS) as Act[];

const drawn = (
  act: Act,
  request: AdministrationMaterialRequestDetailDto = ACTS[act].on,
  onClose: () => void = () => undefined,
): string => {
  page.next = [...ACTS[act].states];
  page.effects = [];
  const html = renderScreen({
    element: ACTS[act].draw({ open: true, onClose, request, unread: false, rereading: false }),
    route: '/',
    path: '/',
    keys: [],
  });
  expect(page.next, `${act}: a state the dialog no longer asks for`).toEqual([]);
  return html;
};
/** Presses the confirm of the dialog as it was last drawn. */
const confirm = async (): Promise<void> => {
  await vi.mocked(AdministrationDialogFrame).mock.lastCall?.[0].onSave();
};
const alertBox = (html: string): string | null => {
  const box = /data-administration-refusal=""[^>]*>([\s\S]*?)<\/p>/u.exec(html)?.[1];
  return box === undefined ? null : text(box);
};
const blocked = (...details: [field: string, code: string][]): ApiError =>
  new ApiError(
    ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
    'server english',
    422,
    details.map(([field, code]) => ({ field, code, message: 'server english' })),
  );
/** The act's press refused with `error`: the dialog stays open. */
const refused = async (act: Act, error: ApiError): Promise<void> => {
  vi.mocked(requestsApi[ACTS[act].call]).mockRejectedValue(error);
  const onClose = vi.fn();
  expect(alertBox(drawn(act, undefined, onClose))).toBeNull();
  await confirm();
  expect(onClose).not.toHaveBeenCalled();
};

beforeEach(() => {
  vi.clearAllMocks();
  page.held = {
    sending: false,
    decision: { choice: 'approved', version: PENDING.version },
    words: WORDS,
    cuts: { [PAPER]: '2' },
    sentCuts: [],
    failure: null,
  };
});
afterEach(() => {
  page.next = [];
});

describe('a press', () => {
  const said = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');

  it('goes to the request’s own route by the version on the page, is said, and closes its dialog', async () => {
    for (const act of NAMES) {
      const call = vi.mocked(requestsApi[ACTS[act].call]).mockReset();
      call.mockResolvedValue(ACTS[act].on);
      const onClose = vi.fn();
      drawn(act, undefined, onClose);
      await confirm();
      expect(call, act).toHaveBeenCalledExactlyOnceWith('mr-1', ACTS[act].sends);
      expect(said.mock.lastCall, act).toEqual([ar(`${ANY}.outcomes.${ACTS[act].says}`)]);
      expect(onClose, act).toHaveBeenCalledOnce();
    }
  });

  it('asks no reason of a draft that never took a number, whoever ends it', async () => {
    vi.mocked(requestsApi.cancelMaterialRequest).mockResolvedValue(undefined);
    for (const act of ['cancel', 'withdraw'] as const) {
      expect(drawn(act, DRAFT)).not.toContain(ar(`${ANY}.fields.cancelReason`));
      await confirm();
      expect(requestsApi.cancelMaterialRequest).toHaveBeenLastCalledWith('mr-1', { version: 0 });
    }
  });
});

describe('a refusal', () => {
  const PAPER_NAME = 'ورق تصوير';
  const PENS_NAME = 'أقلام جاف';
  const onItem = (item: string, words: string): string =>
    ar('administration.rfqs.refusals.onItem', { item: `\u2068${item}\u2069`, words });

  it('of a submission says all it lacks at once, each on its own line, and a line’s by its item', async () => {
    await refused(
      'submit',
      blocked(
        ['lines.0.itemId', 'notStocked'],
        ['lines.1.itemId', 'itemInactive'],
        ['warehouseId', 'otherBranch'],
      ),
    );
    const said = [
      onItem(PAPER_NAME, ar('administration.stockAdjustments.refusals.notStocked')),
      onItem(PENS_NAME, ar(`${ANY}.refusals.itemInactive`)),
      ar(`${P}.refusals.otherBranch`),
    ];
    // Read again meanwhile with its lines changed: the refusal is of the record it was pressed on.
    const now = { ...DRAFT, lines: [materialUntouched()] };
    drawn('submit', now);
    expect(vi.mocked(AdministrationDialogFrame).mock.lastCall?.[0].error).toBe(said.join('\n'));
  });

  it('sends its requester to the chain of its own kind', async () => {
    await refused(
      'submit',
      new ApiError(ErrorCodes.ADMINISTRATION_APPROVAL_CHAIN_MISSING, 'x', 422, [
        { field: 'approval', code: 'noChain', message: 'x' },
      ]),
    );
    expect(alertBox(drawn('submit'))).toBe(ar(`${P}.refusals.chain.noChain`));
  });

  it('of a cut is beside its box, and the alert says what is left', async () => {
    await refused('decide', blocked(['cuts.0.qty', 'cutTooLarge'], ['departmentId', 'copyMoved']));
    const html = drawn('decide');
    expect(alertBox(html)).toBe(ar(`${P}.refusals.copyMoved`));
    const row = html.slice(html.indexOf(`data-cut-line="${PAPER}"`));
    expect(text(row)).toContain(ar(`${ANY}.refusals.cutTooLarge`));
  });
});

describe('a refused cancel that the request no longer offers', () => {
  const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
  /** What the dialog closes with over the request as it was read again. */
  const closes = async (
    act: 'cancel' | 'withdraw',
    now: Partial<AdministrationMaterialRequestDetailDto>,
    error = new ApiError(ErrorCodes.STALE_DOCUMENT, 'x', 409),
  ): Promise<string | undefined> => {
    page.held.failure = null;
    await refused(act, error);
    const onClose = vi.fn();
    drawn(act, { ...PENDING, version: 3, availableActions: [], ...now }, onClose);
    // The refusal's own effect is the first; the frame's come last, and want a page.
    for (const effect of page.effects.slice(1)) {
      if (onClose.mock.calls.length > 0) break;
      effect();
    }
    expect(onClose).toHaveBeenCalledOnce();
    expect(failed.mock.lastCall?.[0]).toBe(ar(`${ANY}.refusals.movedTitle`));
    return failed.mock.lastCall?.[1];
  };

  it('closes saying that something of it was issued, where that is why, and else that it moved', async () => {
    const given = [materialLine(), materialUntouched()];
    expect(await closes('cancel', { status: 'approved', lines: given })).toBe(
      ar(`${P}.refusals.issued`),
    );
    expect(await closes('cancel', { status: 'rejected' })).toBe(ar(`${ANY}.refusals.moved`));
    expect(await closes('withdraw', { status: 'approved' })).toBe(ar(`${ANY}.refusals.moved`));
  });

  it('closes in the server’s words where a draft issue holds it, and not where the request moved since', async () => {
    const BY = 'منى سمير · 2027-01-02';
    const held = new ApiError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 'x', 422, [
      { field: 'issues', code: 'draft', message: BY },
    ]);
    const SAID = ar(`${P}.refusals.draftIssue`, { issue: `\u2068${BY}\u2069` });
    const availableActions = [
      listed('cancel', 'administrationMaterialRequest.cancel', 'draftIssue'),
    ];
    // The draft moves nothing of the request: the version is the one that was pressed on.
    const { version } = PENDING;
    expect(await closes('cancel', { version, availableActions }, held)).toBe(SAID);
    expect(await closes('cancel', { version: version + 1, availableActions }, held)).toBe(
      ar(`${ANY}.refusals.moved`),
    );
    // Until it is read again the dialog itself says so.
    page.held.failure = null;
    await refused('cancel', held);
    expect(alertBox(drawn('cancel'))).toBe(SAID);
  });
});
