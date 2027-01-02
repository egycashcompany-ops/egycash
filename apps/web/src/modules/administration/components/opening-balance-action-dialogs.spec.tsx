// An opening balance's posting and its cancel, proven against what their dialogs render (P5 plan §9.4, §4.4;
// P5.W2). The posting moves stock and no act takes it back, so its dialog says first what the store will take
// in — its store, how many items, how much in each unit, every line, and never a cost. It is sent with the
// version on the page; a version that moves under the open dialog is said, and the press is not held unless
// the record lists the posting no more. A press no answer came to is not sent again on the same reading, over
// a close too; its confirm stays shut while the record could not be read again; and one that landed closes
// the dialog, in the name it stands in. A refusal that only an edit answers says who may make it.
//
// The suite runs in node with no DOM, so nothing is pressed in a page. React's `useState` is replaced
// by one that keeps the dialog's own states in `state.held`, by their place in it, so a case sets what an
// earlier press left, runs the save as the confirm would, and draws the dialog again over what it left.
// `useEffect` keeps what each drawing would run.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import {
  ErrorCodes,
  type AdministrationOpeningBalanceDetailDto,
  type ApiErrorDetail,
} from '@ecms/contracts';
import { ApiError, post } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber } from '../../../shared/lib/format';
import { toast } from '../../../shared/ui/toast/toast-store';
import { act } from '../purchase-request-fixtures';
import { openingCancelled, openingDraft, openingLine, openingPosted } from '../stock-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import * as openingsApi from '../api/opening-balances-api';
import type * as OpeningQueries from '../api/opening-balances-queries';
import { formatYmd } from '../lib/purchase-request-view';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { isolatedLabel } from './DocumentAttachments';
import {
  CancelOpeningBalanceDialog,
  PostOpeningBalanceDialog,
} from './OpeningBalanceActionDialogs';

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
vi.mock('../api/opening-balances-api', async (importOriginal) => ({
  ...(await importOriginal<typeof openingsApi>()),
  postOpeningBalance: vi.fn(),
  cancelOpeningBalance: vi.fn(),
}));
vi.mock('../api/opening-balances-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof OpeningQueries>();
  return {
    ...actual,
    useCancelOpeningBalance: () => {
      const mutation = actual.useCancelOpeningBalance();
      return state.sending ? { ...mutation, isPending: true } : mutation;
    },
  };
});

type Detail = AdministrationOpeningBalanceDetailDto;
type Which = 'post' | 'cancel';

const P = 'administration.openingBalances';
const REQUEST = 'administration.purchaseRequests';
const OPEN = 'administrationStock.openBalance';
const DIALOG = { post: PostOpeningBalanceDialog, cancel: CancelOpeningBalanceDialog } as const;
const SENT = {
  post: vi.mocked(openingsApi.postOpeningBalance),
  cancel: vi.mocked(openingsApi.cancelOpeningBalance),
} as const;
const OUTCOME = { post: `${P}.outcomes.posted`, cancel: `${P}.outcomes.cancelled` } as const;
const ACTS = ['post', 'cancel'] as const;

const frame = vi.mocked(AdministrationDialogFrame);
const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const told = vi.spyOn(toast, 'info').mockImplementation(() => 'toast');
const onClose = vi.fn();

const DRAFT = openingDraft();
/** The opening once each act is done to it, in this reader's name unless another is named. */
const done = (which: Which, by = 'u-1'): Detail =>
  which === 'post'
    ? openingPosted({ postedByUserId: by })
    : openingCancelled({ cancelledByUserId: by });

const drawn = (
  which: Which,
  opening: Detail = DRAFT,
  { unread = false, rereading = false, open = true } = {},
): string => {
  const Dialog = DIALOG[which];
  // The posting asks first whether its press is out, and keeps two states more than the cancel.
  state.asked = which === 'post' ? -1 : 0;
  state.own = which === 'post' ? 4 : 2;
  state.effects = [];
  return renderScreen({
    element: (
      <Dialog
        open={open}
        onClose={onClose}
        opening={opening}
        unread={unread}
        rereading={rereading}
      />
    ),
    route: '/',
    path: '/',
    keys: [OPEN],
  });
};
/** What the drawing over `opening` would run, run: how many times the dialog closed. */
const settled = (which: Which, opening: Detail, open = true, read = {}): number => {
  drawn(which, opening, { ...read, open });
  for (const effect of state.effects.slice(0, state.before)) effect();
  return onClose.mock.calls.length;
};
const pressed = async (which: Which, opening = DRAFT): Promise<void> => {
  drawn(which, opening);
  await frame.mock.lastCall?.[0].onSave();
};
const refusedWith = async (which: Which, error: unknown, opening = DRAFT): Promise<void> => {
  SENT[which].mockRejectedValue(error);
  await pressed(which, opening);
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
const ofItem = (name: string, key: string): string =>
  ar('administration.rfqs.refusals.onItem', {
    item: isolatedLabel(name),
    words: ar(`${P}.refusals.${key}`),
  });
const d = (key: string): string => ar(`${P}.dialogs.post.${key}`);

const stale = refusal(ErrorCodes.STALE_DOCUMENT, 409);
const forbidden = refusal(ErrorCodes.FORBIDDEN, 403);
/** The server broke as it answered: the press may have landed. */
const lost = refusal(ErrorCodes.INTERNAL, 503);
const REAMS = DRAFT.lines[0]?.itemName.ar ?? '';
const PENS = DRAFT.lines[1]?.itemName.ar ?? '';

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  state.held = [];
  state.sending = false;
});

describe('what the posting says before it is pressed', () => {
  it('is what it does, and to which store: its code, the day counted, and how many items', () => {
    const html = drawn('post');
    expect(html).toContain(d('title'));
    expect(html).toContain(d('body'));
    const sum = text(html.split('data-opening-post-sum=""')[1]?.split('</dl>')[0] ?? '');
    for (const [label, value] of [
      [ar('administration.stockAdjustments.fields.warehouse'), DRAFT.warehouse.name.ar],
      [ar('administration.stockAdjustments.fields.warehouseCode'), DRAFT.warehouse.code],
      [ar(`${P}.fields.asOfDate`), formatYmd(DRAFT.asOfDate, 'ar')],
      [d('items'), formatNumber(2, 'ar')],
    ] as const) {
      expect(sum).toContain(`${label}${value}`);
    }
    expect(alertBox(html)).toBeNull();
    expect(free()).toBe(true);
    expect(frame.mock.lastCall?.[0].saveLabel).toBe(ar(`${P}.acts.post`));
    // It asks for nothing.
    expect(html).not.toContain('<textarea');
    expect(text(drawn('post', DRAFT, { open: false }))).toBe('');
  });

  it('adds up what comes in unit by unit, and lists every line under it', () => {
    const more = openingLine({ lineId: 'ol-3', itemId: 'i-3', itemCode: 'ITM-00003', qty: 5 });
    const html = drawn('post', { ...DRAFT, lines: [...DRAFT.lines, more] });
    const sum = html.split('data-opening-post-sum=""')[1]?.split('</dl>')[0] ?? '';
    // Forty reams and five, and twelve boxes: units are never added to one another.
    expect(sum).toContain(
      [
        [45, DRAFT.lines[0]?.unitName?.ar],
        [12, DRAFT.lines[1]?.unitName?.ar],
      ]
        .map(([qty, unit]) => isolatedLabel(`${formatNumber(Number(qty), 'ar')} ${String(unit)}`))
        .join(' · '),
    );
    const rows = html.split('data-opening-moves=""')[1]?.split('</ol>')[0]?.match(/<li\b/gu);
    expect(rows).toHaveLength(3);
    expect(html).toContain('dir="ltr">ITM-00003</span>');
  });

  it('names no cost, whoever reads it, and marks a line whose item is counted otherwise since', () => {
    const now = { unitId: 'u-case', unitName: { ar: 'كرتونة', en: 'Case' } };
    const html = drawn('post', {
      ...DRAFT,
      showsCosts: true,
      lines: [openingLine({ unitNow: now }), ...DRAFT.lines.slice(1)],
    });
    expect(html).not.toContain(formatNumber(180, 'ar'));
    expect(html).not.toContain(ar('administration.stockAdjustments.lines.unitCost'));
    expect(html.match(/data-opening-unit=""/gu)).toHaveLength(1);
    expect(html).toContain(ar(`${P}.lines.unitNow`, { unit: isolatedLabel('كرتونة') }));
    expect(free()).toBe(true);
  });
});

describe('what each act sends', () => {
  it('is the version on the page and nothing else, and is told once it lands', async () => {
    for (const which of ACTS) {
      SENT[which].mockResolvedValue(done(which));
      await pressed(which);
      expect(SENT[which], which).toHaveBeenCalledExactlyOnceWith('ob-1', { version: 2 });
      expect(success, which).toHaveBeenLastCalledWith(ar(OUTCOME[which]));
      // A 204: whoever may write openings and not read them.
      SENT[which].mockResolvedValue(undefined);
      await pressed(which);
      expect(success, which).toHaveBeenLastCalledWith(ar(OUTCOME[which]), ar(`${P}.outcomes.gone`));
      state.held = [];
    }
    expect(onClose).toHaveBeenCalledTimes(4);
  });

  it('is the version the page shows by the next press, not the one that was refused', async () => {
    for (const which of ACTS) {
      await refusedWith(which, stale);
      SENT[which].mockClear().mockResolvedValue(done(which));
      await pressed(which, openingDraft({ version: 9 }));
      expect(SENT[which], which).toHaveBeenCalledExactlyOnceWith('ob-1', { version: 9 });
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

  it('is a cancel that says what it leaves, in a danger beside «إغلاق»', () => {
    expect(drawn('cancel')).toContain(ar(`${P}.dialogs.cancel.body`));
    expect(frame.mock.lastCall?.[0]).toMatchObject({
      title: ar(`${P}.dialogs.cancel.title`),
      saveLabel: ar(`${P}.acts.cancel`),
      saveVariant: 'danger',
      dismissLabel: ar('common.close'),
    });
    expect(text(drawn('cancel', DRAFT, { open: false }))).toBe('');
  });
});

describe('a posting refused for what the opening says', () => {
  it('names every line by its item, then who may put it right, and stays for another press', async () => {
    for (const [code, status, problem] of [
      [ErrorCodes.ADMINISTRATION_OPENING_BALANCE_NOT_FIRST, 422, 'alreadyMoved'],
      [ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED, 409, 'unitChanged'],
    ] as const) {
      await refusedWith(
        'post',
        refusal(code, status, [
          { field: 'lines.0.itemId', code: problem },
          { field: 'lines.1.itemId', code: problem },
        ]),
      );
      expect(alertBox(drawn('post')), problem).toBe(
        [ofItem(REAMS, problem), ofItem(PENS, problem), d('amend')].join('\n'),
      );
      expect(free(), problem).toBe(true);
      state.held = [];
    }
  });

  it('names the lines it was refused for, whatever the page shows since', async () => {
    await refusedWith(
      'post',
      refusal(ErrorCodes.ADMINISTRATION_OPENING_BALANCE_NOT_FIRST, 422, [
        { field: 'lines.1.itemId', code: 'alreadyMoved' },
      ]),
    );
    const since = { ...DRAFT, lines: [...DRAFT.lines].reverse() };
    expect(alertBox(drawn('post', since))?.split('\n')[0]).toBe(ofItem(PENS, 'alreadyMoved'));
  });

  it('leaves to its own words what no edit answers', async () => {
    const notMine = refusal(ErrorCodes.ADMINISTRATION_SEPARATION_OF_DUTIES, 403, [
      { field: 'actor', code: 'OB1' },
    ]);
    const notReady = refusal(ErrorCodes.ADMINISTRATION_STOCK_ROW_NOT_READY, 409);
    const retired = refusal(ErrorCodes.ADMINISTRATION_WAREHOUSE_INACTIVE, 422);
    for (const [error, words] of [
      [notMine, ar(`${P}.reasons.separationOfDuties`)],
      [notReady, errorMessage(notReady, 'ar')],
      [retired, errorMessage(retired, 'ar')],
    ] as const) {
      await refusedWith('post', error);
      const said = alertBox(drawn('post'));
      expect(said, error.code).toBe(words);
      expect(free(), error.code).toBe(true);
      state.held = [];
    }
  });
});

describe('an act refused for an opening that moved', () => {
  it('waits for the re-read, then says what the page shows', async () => {
    for (const which of ACTS) {
      await refusedWith(which, stale);
      expect(alertBox(drawn(which, DRAFT, { rereading: true })), which).toBeNull();
      expect(free(), which).toBe(false);
      expect(alertBox(drawn(which, openingDraft({ version: 9 }))), which).toBe(
        ar(`${P}.refusals.stale`),
      );
      expect(free(), which).toBe(true);
      state.held = [];
    }
  });

  it('closes, saying it moved on, once its re-read offers the act no more', () => {
    for (const which of ACTS) {
      vi.clearAllMocks();
      const other = which === 'post' ? 'cancel' : 'post';
      const gone = openingDraft({ version: 9, availableActions: [act(other, OPEN)] });
      // Nothing was pressed here, so nothing closes the dialog.
      expect(settled(which, gone), which).toBe(0);
      state.held[FAILURE] = { error: forbidden, opening: DRAFT };
      expect(settled(which, DRAFT), which).toBe(0);
      expect(settled(which, gone), which).toBe(1);
      expect(failed.mock.calls, which).toEqual([
        [ar(`${REQUEST}.refusals.movedTitle`), ar(`${P}.refusals.moved`)],
      ]);
      expect(told, which).not.toHaveBeenCalled();
      state.held = [];
    }
  });

  it('is said where the version moves under a posting nobody pressed yet, and the press is not held', async () => {
    drawn('post');
    const now = openingDraft({ version: 3, lines: [openingLine({ qty: 400 })] });
    const html = drawn('post', now);
    expect(alertBox(html)).toBe(ar(`${P}.refusals.stale`));
    // What it lists is what the next press moves.
    expect(html).toContain(formatNumber(400, 'ar'));
    expect(free()).toBe(true);
    SENT.post.mockResolvedValue(done('post'));
    await pressed('post', now);
    expect(SENT.post).toHaveBeenCalledExactlyOnceWith('ob-1', { version: 3 });
    // Pressed on, or closed and opened again, it is a version they have seen.
    expect(state.held[SEEN]).toBe(3);
    state.held = [];
    state.held[SEEN] = 2;
    settled('post', now, false);
    expect(alertBox(drawn('post', now))).toBeNull();
  });

  it('is said to allow a posting no more, which is held, where the record moved and lists none', () => {
    for (const now of [
      openingPosted({ version: 9, postedByUserId: 'u-9' }),
      openingCancelled({ version: 9 }),
      // Edited by this reader in another tab, who posts it no longer.
      openingDraft({ version: 9, availableActions: [act('post', OPEN, 'separationOfDuties')] }),
    ]) {
      drawn('post');
      expect(alertBox(drawn('post', now)), now.status).toBe(ar(`${P}.refusals.moved`));
      expect(free(), now.status).toBe(false);
      state.held = [];
    }
  });

  it('is held for its own reason where the record did not move', () => {
    drawn('post');
    const now = openingDraft({ availableActions: [act('post', OPEN, 'outOfReach')] });
    expect(now.version).toBe(DRAFT.version);
    expect(alertBox(drawn('post', now))).toBe(ar(`${P}.reasons.outOfReach`));
    expect(free()).toBe(false);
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
      state.held[FAILURE] = { error: lost, opening: DRAFT };
      expect(settled(which, done(which), false), which).toBe(0);
      state.held = [];
    }
    expect(told).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
  });
});
