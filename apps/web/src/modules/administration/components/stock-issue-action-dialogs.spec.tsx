// The cancel of a draft stock issue, proven against what its dialog renders (P6 plan §6.6, §9.4; P6.W3a): what
// it leaves, with no reason asked; sent with the version on the page; a press refused for an issue that moved
// waits for the re-read, then says what the page shows, or that the page still shows the old one; the dialog
// closes once its act is offered no more, and as done where the record shows it landed, in the name it stands
// in. An issue is named by its request while it has no number. Its line's mark is drawn here too.
//
// The suite runs in node with no DOM, so nothing is pressed in a page. React's `useState` is replaced by one
// that keeps the dialog's own states in `state.held`, by their place in it, so a case sets what an earlier
// press left, runs the save as the confirm would, and draws the dialog again over what it left. `useEffect`
// keeps what each drawing would run.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as IssueQueries from '../api/stock-issues-queries';
import { ErrorCodes, type AdministrationStockIssueDetailDto } from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber } from '../../../shared/lib/format';
import { toast } from '../../../shared/ui/toast/toast-store';
import * as issuesApi from '../api/stock-issues-api';
import { act } from '../purchase-request-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import { issueCancelled, issueDraft, issuePosted } from '../stock-issue-fixtures';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { isolatedLabel } from './DocumentAttachments';
import {
  CancelStockIssueDialog,
  StockIssueLineMark,
  nameOfStockIssue,
} from './StockIssueActionDialogs';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
/** The dialog's own states: the refused press, and its opening. */
const FAILURE = 0;
const OWN = 2;
const state = vi.hoisted(() => ({
  held: [] as unknown[],
  asked: 0,
  /** Whether a press is out. */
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
      if (at >= 2) return actual.useState(initial);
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
vi.mock('../api/stock-issues-api', async (importOriginal) => ({
  ...(await importOriginal<typeof issuesApi>()),
  cancelStockIssue: vi.fn(),
}));
vi.mock('../api/stock-issues-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof IssueQueries>();
  return {
    ...actual,
    useCancelStockIssue: () => {
      const mutation = actual.useCancelStockIssue();
      return state.sending ? { ...mutation, isPending: true } : mutation;
    },
  };
});

type Detail = AdministrationStockIssueDetailDto;

const P = 'administration.stockIssues';
const CREATE = 'administrationStockIssue.create';
const MOVED = ar('administration.purchaseRequests.refusals.movedTitle');
const SENT = vi.mocked(issuesApi.cancelStockIssue);
const frame = vi.mocked(AdministrationDialogFrame);
const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const told = vi.spyOn(toast, 'info').mockImplementation(() => 'toast');
const onClose = vi.fn();

const DRAFT = issueDraft();
/** The issue once it is cancelled, in this reader's name unless another is named. */
const done = (by = 'u-1'): Detail => issueCancelled({ cancelledByUserId: by });

interface Drawn {
  unread?: boolean;
  rereading?: boolean;
  open?: boolean;
}
const drawn = (
  issue: Detail = DRAFT,
  { unread = false, rereading = false, open = true }: Drawn = {},
): string => {
  state.asked = 0;
  state.effects = [];
  return renderScreen({
    element: (
      <CancelStockIssueDialog
        open={open}
        onClose={onClose}
        issue={issue}
        unread={unread}
        rereading={rereading}
      />
    ),
    route: '/',
    path: '/',
    keys: [CREATE],
  });
};
/** What the drawing over `issue` would run, run: how many times the dialog closed. */
const settled = (issue: Detail, open = true): number => {
  drawn(issue, { open });
  for (const effect of state.effects.slice(0, state.before)) effect();
  return onClose.mock.calls.length;
};
const pressed = async (issue = DRAFT): Promise<void> => {
  drawn(issue);
  await frame.mock.lastCall?.[0].onSave();
};
const refusedWith = async (error: unknown, issue = DRAFT): Promise<void> => {
  SENT.mockRejectedValue(error);
  await pressed(issue);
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
const refusal = (code: string, status: number): ApiError =>
  new ApiError(code, 'server english', status);

const stale = refusal(ErrorCodes.STALE_DOCUMENT, 409);
const forbidden = refusal(ErrorCodes.FORBIDDEN, 403);
/** The server broke as it answered: the press may have landed. */
const lost = refusal(ErrorCodes.INTERNAL, 503);

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  state.held = [];
  state.sending = false;
});

describe('the cancel of a draft issue', () => {
  it('says what it leaves, in a danger beside «إغلاق», and asks for no reason', () => {
    const html = drawn();
    expect(html).toContain(ar(`${P}.dialogs.cancel.body`));
    expect(html).not.toMatch(/<(?:input|select|textarea)\b/u);
    expect(frame.mock.lastCall?.[0]).toMatchObject({
      title: ar(`${P}.acts.cancel`),
      saveLabel: ar(`${P}.acts.cancel`),
      saveVariant: 'danger',
      dismissLabel: ar('common.close'),
      required: { missing: [] },
      busy: false,
    });
    expect(alertBox(html)).toBeNull();
    expect(text(drawn(DRAFT, { open: false }))).toBe('');
    // Each of its own states is one this spec keeps.
    expect(state.held).toHaveLength(OWN);
  });

  it('sends the version on the page and nothing else, and is told once it lands', async () => {
    SENT.mockResolvedValue(done());
    await pressed();
    expect(SENT).toHaveBeenCalledExactlyOnceWith('si-1', { version: 2 });
    expect(success).toHaveBeenLastCalledWith(ar(`${P}.outcomes.cancelled`));
    // A 204: whoever may write issues and not read them.
    SENT.mockResolvedValue(undefined);
    await pressed();
    expect(success).toHaveBeenLastCalledWith(
      ar(`${P}.outcomes.cancelled`),
      ar(`${P}.outcomes.gone`),
    );
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('sends the version the page shows by the next press, whose answer alone is said', async () => {
    const now = issueDraft({ version: 9 });
    await refusedWith(stale);
    await refusedWith(forbidden, now);
    expect(SENT).toHaveBeenLastCalledWith('si-1', { version: 9 });
    expect(alertBox(drawn(now))).toBe(errorMessage(forbidden, 'ar'));
    // The refusal before is not left standing while the next press is out.
    SENT.mockImplementation(() => {
      expect(state.held[FAILURE]).toBeNull();
      return Promise.resolve(done());
    });
    await pressed(now);
    expect(success).toHaveBeenCalledOnce();
  });

  it('holds its dialog while it is out', () => {
    state.sending = true;
    expect(alertBox(drawn())).toBeNull();
    expect(frame.mock.lastCall?.[0].busy).toBe(true);
  });

  it('is named by its request, whose number it goes by before it has one of its own', () => {
    expect(nameOfStockIssue(DRAFT)).toBe(isolatedLabel('MR-2027-000001'));
    expect(nameOfStockIssue(issuePosted())).toBe('ISS-2027-000001');
  });
});

describe('a cancel refused for an issue that moved', () => {
  it('waits for the re-read, then says what the page shows, or that it came to nothing', async () => {
    await refusedWith(stale);
    expect(alertBox(drawn(DRAFT, { rereading: true }))).toBeNull();
    expect(free()).toBe(false);
    expect(alertBox(drawn(issueDraft({ version: 9 })))).toBe(ar(`${P}.refusals.stale`));
    expect(free()).toBe(true);
    expect(alertBox(drawn(DRAFT, { unread: true }))).toBe(ar(`${P}.refusals.staleUnread`));
  });

  it('closes once its re-read offers the act no more, saying it moved on', () => {
    const now = issueDraft({ version: 9, availableActions: [act('post', CREATE)] });
    // Nothing was pressed here, so nothing closes the dialog.
    expect(settled(now)).toBe(0);
    state.held[FAILURE] = { error: forbidden, issue: DRAFT };
    expect(settled(DRAFT)).toBe(0);
    expect(settled(now)).toBe(1);
    expect(failed.mock.calls).toEqual([[MOVED, ar(`${P}.refusals.moved`)]]);
    expect(told).not.toHaveBeenCalled();
  });
});

describe('a cancel whose record shows it done', () => {
  it('closes as done, in this reader’s name, a second press found stale too', async () => {
    for (const error of [lost, stale]) {
      vi.clearAllMocks();
      await refusedWith(error);
      expect(alertBox(drawn(done()))).toBeNull();
      expect(free()).toBe(false);
      expect(settled(done())).toBe(1);
      expect(told.mock.calls).toEqual([
        [ar(`${P}.outcomes.cancelled`), ar(`${P}.dialogs.cancel.landed`)],
      ]);
      expect(failed).not.toHaveBeenCalled();
      state.held = [];
    }
  });

  it('says that another did it after a lost answer, and never so of a press that was refused', async () => {
    await refusedWith(lost);
    expect(settled(done('u-9'))).toBe(1);
    expect(told.mock.calls).toEqual([
      [ar(`${P}.outcomes.cancelled`), ar(`${P}.dialogs.cancel.overtaken`)],
    ]);
    state.held = [];
    vi.clearAllMocks();
    await refusedWith(stale);
    expect(settled(done('u-9'))).toBe(1);
    expect(told).not.toHaveBeenCalled();
    expect(failed.mock.calls).toEqual([[MOVED, ar(`${P}.refusals.moved`)]]);
  });

  it('says nothing over a dialog that is closed, or in which nothing was pressed', () => {
    expect(settled(done())).toBe(0);
    state.held[FAILURE] = { error: lost, issue: DRAFT };
    expect(settled(done(), false)).toBe(0);
    expect(told).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
  });
});

describe('the mark under a draft’s figure', () => {
  const mark = (of: Parameters<typeof StockIssueLineMark>[0]['mark']): string =>
    renderScreen({
      element: <StockIssueLineMark mark={of} />,
      route: '/',
      path: '/',
      keys: [],
    });

  it('says its words with the quantity, as a note, and is nothing where there is none', () => {
    const html = mark({ key: `${P}.lines.overLeft`, qty: 1250 });
    expect(html).toContain('<span role="note" data-issue-mark=""');
    expect(text(html)).toBe(ar(`${P}.lines.overLeft`, { qty: formatNumber(1250, 'ar') }));
    expect(text(mark({ key: `${P}.lines.leftNone` }))).toBe(ar(`${P}.lines.leftNone`));
    expect([mark(null), mark(undefined)]).toEqual(['', '']);
  });
});
