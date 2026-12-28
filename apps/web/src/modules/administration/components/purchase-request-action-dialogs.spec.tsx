// What a purchase request's act dialogs do once a press is refused, or lands (P2 plan §9.5; design
// §22), proven against what they render: a press refused for a moved version says nothing, and waits,
// until the request has been read again; one that could not be is never called up to date; what was
// typed for a return, a cancel or a decision is still there when the dialog opens again; and a 204 is
// said as the outcome with what it means under it. What each dialog asks and sends is the record's
// spec's (`purchase-request-detail-screen.spec.tsx`), the decision's cuts their own.
//
// The suite runs in node with no DOM, so nothing is pressed in a page: as in the RFQ dialogs' spec,
// React's `useState` is replaced by one that keeps the dialog's own states in `held`, and the frame is
// watched. A case runs the save as the confirm would, and draws the dialog again over what it left.
// `useEffect` keeps what each drawing would run, for the case that opens a dialog again.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as ActDialogs from './act-dialogs';
import { ErrorCodes, type AdministrationPurchaseRequestDetailDto } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { ApiError } from '../../../shared/lib/api-client';
import { toast } from '../../../shared/ui/toast/toast-store';
import * as requestsApi from '../api/purchase-requests-api';
import { purchaseRequestDetail } from '../purchase-request-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { goToBox } from './act-dialogs';
import {
  CancelPurchaseRequestDialog,
  DecidePurchaseRequestDialog,
  ReturnPurchaseRequestDialog,
  SubmitPurchaseRequestDialog,
} from './PurchaseRequestActionDialogs';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
interface Held {
  /** Whether a press of the decision is out (`usePress`). */
  sending: boolean;
  /** What was chosen, and the version it was chosen on. */
  decision: { choice: string; version: number } | null;
  /** The reason, or the decision's comment. */
  words: string;
  cuts: Record<string, string>;
  sentCuts: string[];
  /** What the dialog holds of a refused press. */
  failure: unknown;
}
const page = vi.hoisted(() => ({
  held: {} as Record<string, unknown>,
  /** The dialog's states the drawing has yet to ask for, in its order; the frame's come after. */
  next: [] as string[],
  /** The effects of the last drawing, the dialog's own first. */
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
vi.mock('./act-dialogs', async (importOriginal) => {
  const actual = await importOriginal<typeof ActDialogs>();
  return { ...actual, goToBox: vi.fn() };
});
vi.mock('../api/purchase-requests-api', async (importOriginal) => ({
  ...(await importOriginal<typeof requestsApi>()),
  submitPurchaseRequest: vi.fn(),
  decidePurchaseRequest: vi.fn(),
  returnPurchaseRequest: vi.fn(),
  cancelPurchaseRequest: vi.fn(),
}));

const P = 'administration.purchaseRequests';
const LIVE = purchaseRequestDetail({ version: 3 });
const WORDS = 'خفّضوا الكمية';

interface Read {
  unread?: boolean;
  rereading?: boolean;
  onClose?: () => void;
  open?: boolean;
}
type Props = {
  open: boolean;
  onClose: () => void;
  request: AdministrationPurchaseRequestDetailDto;
  unread: boolean;
  rereading: boolean;
};
/** Each dialog, the states it holds in the order it asks for them, and its route. */
const DIALOGS = {
  submit: {
    draw: (props: Props) => <SubmitPurchaseRequestDialog {...props} />,
    states: ['failure'],
    call: 'submitPurchaseRequest',
  },
  decide: {
    draw: (props: Props) => <DecidePurchaseRequestDialog {...props} />,
    states: ['sending', 'decision', 'words', 'cuts', 'sentCuts', 'failure'],
    call: 'decidePurchaseRequest',
  },
  return: {
    draw: (props: Props) => <ReturnPurchaseRequestDialog {...props} />,
    states: ['words', 'failure'],
    call: 'returnPurchaseRequest',
  },
  cancel: {
    draw: (props: Props) => <CancelPurchaseRequestDialog {...props} act="cancel" />,
    states: ['words', 'failure'],
    call: 'cancelPurchaseRequest',
  },
  withdraw: {
    draw: (props: Props) => <CancelPurchaseRequestDialog {...props} act="withdraw" />,
    states: ['words', 'failure'],
    call: 'cancelPurchaseRequest',
  },
} as const;
type Act = keyof typeof DIALOGS;
const ACTS = Object.keys(DIALOGS) as Act[];

/** What the reader has chosen and typed, and nothing refused yet. */
const held = (over: Partial<Held> = {}): void => {
  page.held = {
    sending: false,
    decision: { choice: 'approved', version: LIVE.version },
    words: WORDS,
    cuts: {},
    sentCuts: [],
    failure: null,
    ...over,
  } satisfies Held;
};
const drawn = (
  act: Act,
  request: AdministrationPurchaseRequestDetailDto = LIVE,
  { unread = false, rereading = false, onClose = () => undefined, open = true }: Read = {},
): string => {
  page.next = [...DIALOGS[act].states];
  page.effects = [];
  const html = renderScreen({
    element: DIALOGS[act].draw({ open, onClose, request, unread, rereading }),
    route: '/',
    path: '/',
    keys: ['administrationPurchaseRequest.view'],
  });
  expect(page.next, `${act}: a state the dialog no longer asks for`).toEqual([]);
  return html;
};

const frame = vi.mocked(AdministrationDialogFrame);
/** Whether the dialog's confirm waits. */
const waits = (): boolean | undefined => frame.mock.lastCall?.[0].busy;
/** Presses the confirm of the dialog as it was last drawn. */
const confirm = async (): Promise<void> => {
  await frame.mock.lastCall?.[0].onSave();
};
/** What the frame draws in its alert box, or null while there is none. */
const alertBox = (html: string): string | null => {
  const box = /data-administration-refusal=""[^>]*>([\s\S]*?)<\/p>/u.exec(html)?.[1];
  return box === undefined ? null : text(box);
};
const stale = new ApiError(ErrorCodes.STALE_DOCUMENT, 'server english', 409);
/** The dialog's press refused with `error`: it stays open. */
const refused = async (act: Act, error: ApiError): Promise<void> => {
  held();
  vi.mocked(requestsApi[DIALOGS[act].call]).mockReset().mockRejectedValue(error);
  const onClose = vi.fn();
  expect(alertBox(drawn(act, LIVE, { onClose }))).toBeNull();
  await confirm();
  expect(onClose).not.toHaveBeenCalled();
};

beforeEach(() => held());
afterEach(() => {
  page.next = [];
});

describe('a press refused for a moved version', () => {
  it('says nothing, and waits, until the request has been read again', async () => {
    for (const act of ACTS) {
      await refused(act, stale);
      // The read before it may have failed: this one is still out.
      for (const unread of [false, true]) {
        expect(alertBox(drawn(act, LIVE, { rereading: true, unread })), act).toBeNull();
        expect(waits(), act).toBe(true);
      }
      // It answered: a later read, for a signal, leaves the words where they are, though it fail.
      const now = { ...LIVE, version: 4 };
      for (const read of [{}, { rereading: true }, { unread: true }]) {
        expect(alertBox(drawn(act, now, read)), act).toBe(ar(`${P}.refusals.stale`));
        expect(waits(), act).toBe(false);
      }
      // The next press carries the version now on the page, and takes the words back. A decision is chosen
      // again first: it was one on the request as it stood.
      const call = vi.mocked(requestsApi[DIALOGS[act].call]);
      call.mockReturnValue(new Promise(() => undefined));
      if (act === 'decide') {
        await confirm();
        expect(call).toHaveBeenCalledOnce();
        page.held.decision = { choice: 'approved', version: 4 };
        expect(alertBox(drawn(act, now))).toBe(ar(`${P}.refusals.stale`));
      }
      void confirm();
      await vi.waitFor(() => expect(call).toHaveBeenCalledTimes(2));
      expect(call.mock.lastCall?.[1], act).toMatchObject({ version: 4 });
      expect(page.held.failure, act).toBeNull();
    }
  });

  it('never says the page shows the request as it is now while it could not be read again', async () => {
    for (const act of ACTS) {
      await refused(act, stale);
      expect(alertBox(drawn(act, LIVE, { unread: true })), act).toBe(
        ar(`${P}.refusals.staleUnread`),
      );
      expect(waits(), act).toBe(false);
    }
    // It names the retry by the button's own word, and says where it stands: above the record, out of
    // sight on a phone for who pressed under the approval chain.
    for (const [locale, where] of [
      ['ar', `«${translate('ar', 'common.retry')}» أعلى الصفحة`],
      ['en', `“${translate('en', 'common.retry')}” at the top of the page`],
    ] as const) {
      expect(translate(locale, `${P}.refusals.staleUnread`), locale).toContain(where);
    }
  });

  it('is the only refusal that says anything of the page, or waits for it', async () => {
    const blocked = new ApiError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 'x', 422, [
      { field: 'approvalSteps', code: 'decided', message: 'x' },
    ]);
    for (const act of ACTS) {
      await refused(act, blocked);
      for (const read of [{ rereading: true }, { unread: true }]) {
        expect(alertBox(drawn(act, LIVE, read)), act).toBe(ar(`${P}.reasons.decided`));
        expect(waits(), act).toBe(false);
      }
    }
  });
});

describe('a decision on a request that moves under it', () => {
  const now = { ...LIVE, version: 4 };

  it('is asked for again, saying that the request changed, though nothing was pressed', async () => {
    const call = vi.mocked(requestsApi.decidePurchaseRequest).mockReset();
    expect(drawn('decide')).toContain('aria-checked="true"');
    const html = drawn('decide', now);
    expect(alertBox(html)).toBe(ar(`${P}.refusals.stale`));
    expect(html).not.toContain('aria-checked="true"');
    await confirm();
    expect(call).not.toHaveBeenCalled();
    page.held.decision = { choice: 'rejected', version: 4 };
    expect(alertBox(drawn('decide', now))).toBeNull();
    await confirm();
    expect(call.mock.lastCall?.[1]).toMatchObject({ version: 4, decision: 'rejected' });
  });

  it('stands while it is being sent, though the page has the request it made before the answer', async () => {
    let answer = (_request: AdministrationPurchaseRequestDetailDto): void => undefined;
    const call = vi.mocked(requestsApi.decidePurchaseRequest).mockReset();
    call.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const onClose = vi.fn();
    drawn('decide', LIVE, { onClose });
    const press = confirm();
    await vi.waitFor(() => expect(call).toHaveBeenCalledOnce());
    const html = drawn('decide', now);
    expect(alertBox(html)).toBeNull();
    expect(html).toContain('aria-checked="true"');
    expect(waits()).toBe(true);
    answer(now);
    await press;
    expect(onClose).toHaveBeenCalledOnce();
    // Told and closed: nothing is said of the version it moved.
    expect(alertBox(drawn('decide', now))).toBeNull();
    expect(page.held).toMatchObject({ sending: false, decision: null });
  });

  it('takes the reader to the cut that keeps it from being sent', async () => {
    const line = LIVE.lines[0]?.lineId ?? '';
    held({ cuts: { [line]: '999999' } });
    const call = vi.mocked(requestsApi.decidePurchaseRequest).mockReset();
    vi.mocked(goToBox).mockClear();
    drawn('decide');
    await confirm();
    expect(call).not.toHaveBeenCalled();
    expect(goToBox).toHaveBeenCalledExactlyOnceWith(`[data-cut-line="${line}"]`);
  });
});

describe('a dialog opened again', () => {
  const opened = (act: Act, error: ApiError | null, request = LIVE): Held => {
    held({
      cuts: { [LIVE.lines[0]?.lineId ?? '']: '2' },
      failure: error === null ? null : { error, request: LIVE },
    });
    // Each is emptied as it closes, by its first two effects: the refusal's, then what was typed.
    drawn(act, request, { open: false });
    for (const effect of page.effects.slice(0, 2)) effect();
    return page.held as unknown as Held;
  };

  it('still holds what was typed after a moved version, which sends the reader to the page and back', () => {
    for (const act of ['decide', 'return', 'cancel', 'withdraw'] as const) {
      expect(opened(act, stale), act).toMatchObject({ words: WORDS, failure: null });
    }
    // Moved before anything was pressed: the comment waits for the decision to be chosen again.
    expect(opened('decide', null, { ...LIVE, version: 4 })).toMatchObject({
      decision: null,
      words: WORDS,
    });
  });

  it('is empty after any other refusal, and after none', () => {
    for (const act of ['decide', 'return', 'cancel', 'withdraw'] as const) {
      for (const error of [new ApiError(ErrorCodes.FORBIDDEN, 'x', 403), null]) {
        expect(opened(act, error), act).toMatchObject({ words: '', failure: null });
      }
    }
  });

  it('asks the decision and its cuts anew: they are made on the request as it now stands', () => {
    expect(opened('decide', stale)).toMatchObject({ decision: null, cuts: {} });
  });
});

describe('a refused cancel that the request no longer offers', () => {
  const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
  beforeEach(() => failed.mockClear());
  /** The dialog drawn over the re-read request, and what that drawing would run. */
  const closes = async (
    act: 'cancel' | 'withdraw',
    request: AdministrationPurchaseRequestDetailDto,
  ): Promise<string | undefined> => {
    await refused(act, stale);
    const onClose = vi.fn();
    drawn(act, request, { onClose });
    // The refusal's own effect is the first, and holds nothing back here; the frame's come last, and want
    // a page.
    for (const effect of page.effects.slice(1)) {
      if (onClose.mock.calls.length > 0) break;
      effect();
    }
    expect(onClose, act).toHaveBeenCalledTimes(1);
    expect(failed.mock.lastCall?.[0], act).toBe(ar(`${P}.refusals.movedTitle`));
    return failed.mock.lastCall?.[1];
  };

  it('closes saying that an order holds it, where that is why, and else that the request moved', async () => {
    const now = { ...LIVE, version: 4, availableActions: [] };
    const lines = LIVE.lines.map((line) => ({ ...line, orderedQty: 1 }));
    const ordered = { ...now, status: 'approved' as const, lines };
    expect(await closes('cancel', ordered)).toBe(ar(`${P}.refusals.ordered`));
    // On which orders, where the re-read request lists one that holds it: no draft, and none ended.
    const orders = [
      { id: 'po-4', number: null, status: 'draft' as const },
      { id: 'po-3', number: 'PO-2026-000009', status: 'issued' as const },
      { id: 'po-2', number: 'PO-2026-000005', status: 'rejected' as const },
      { id: 'po-1', number: 'PO-2026-000004', status: 'pendingApproval' as const },
    ].map((order) => ({ ...order, receiptStatus: 'notReceived' as const }));
    const isolated = (n: string): string => `\u2068${n}\u2069`;
    expect(await closes('cancel', { ...ordered, orders })).toBe(
      ar(`${P}.refusals.orderedBy`, {
        numbers: ['PO-2026-000009', 'PO-2026-000004'].map(isolated).join('، '),
      }),
    );
    expect(await closes('cancel', { ...now, status: 'rejected' })).toBe(ar(`${P}.refusals.moved`));
    expect(await closes('withdraw', { ...now, status: 'approved' })).toBe(
      ar(`${P}.refusals.moved`),
    );
  });
});

describe('a cancel refused because an order holds the request', () => {
  const ordered = new ApiError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 'x', 422, [
    { field: 'lines.0.orderedQty', code: 'ordered', message: 'PO-2026-000004' },
  ]);

  it('names it in the dialog while the request still offers the cancel', async () => {
    await refused('cancel', ordered);
    expect(alertBox(drawn('cancel'))).toBe(
      ar(`${P}.refusals.orderedBy`, { numbers: 'PO-2026-000004' }),
    );
  });

  it('and in the words it closes with, before any order the request lists', async () => {
    const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
    failed.mockClear();
    await refused('cancel', ordered);
    drawn('cancel', {
      ...LIVE,
      version: 4,
      status: 'approved',
      availableActions: [],
      lines: LIVE.lines.map((line) => ({ ...line, orderedQty: 1 })),
      orders: [
        {
          id: 'po-9',
          number: 'PO-2026-000009',
          status: 'issued',
          receiptStatus: 'notReceived',
        },
      ],
    });
    for (const effect of page.effects.slice(1)) {
      if (failed.mock.calls.length > 0) break;
      effect();
    }
    expect(failed.mock.lastCall?.[1]).toBe(
      ar(`${P}.refusals.orderedBy`, { numbers: '\u2068PO-2026-000004\u2069' }),
    );
  });
});

describe('what a press says once it lands', () => {
  const said = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
  beforeEach(() => said.mockClear());

  it('is the outcome, and on a 204 also, under it, that the request is out of reach', async () => {
    for (const [act, outcome] of [
      ['decide', 'decided'],
      ['return', 'returned'],
    ] as const) {
      const words = ar(`${P}.outcomes.${outcome}`);
      for (const [answer, toasted] of [
        [LIVE, [words]],
        // The toast cuts its title to one line and wraps its description.
        [undefined, [words, ar(`${P}.outcomes.gone`)]],
      ] as const) {
        held();
        vi.mocked(requestsApi[DIALOGS[act].call]).mockReset().mockResolvedValue(answer);
        const onClose = vi.fn();
        drawn(act, LIVE, { onClose });
        await confirm();
        expect(said.mock.lastCall, act).toEqual(toasted);
        expect(onClose, act).toHaveBeenCalledTimes(1);
      }
    }
  });

  it('says that the request is out of reach as a sentence of its own', () => {
    for (const [locale, start] of [
      ['ar', /^لم /u],
      ['en', /^You /u],
    ] as const) {
      expect(translate(locale, `${P}.outcomes.gone`), locale).toMatch(start);
    }
  });
});
