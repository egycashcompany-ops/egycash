// One request for quotation's record, proven against what it renders (P3 plan §9.4): the number — or
// «مسودة» — as the title under the module and the register, its status beside it; one button per act
// the server listed that these screens can run, disabled with its reason's words; the facts, each
// stamp only once set, a person named from the directory; the response time on Cairo's clock; each
// line with the requests it came from; each invited supplier with a print of its own while the RFQ
// has a paper; a print that was blocked or refused said, never silent; and a record, with the dialog
// open on it, that outlives a re-read which failed, says so with a retry, and goes once one is
// refused; and from the issue on its quotations and their comparison, each read apart from it, the award
// once there is one, the sheet it is signed on (P3.W2), and what is still to order of it (P4.W2).
//
// The suite runs in node with no DOM, so nothing is pressed in a page. React's `useState` is replaced
// by one that keeps which dialog is open in `state.open`, and the buttons and the dialogs are
// watched: a case runs what a press would run, and draws the page again over what it left.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as DialogsModule from '../components/RfqActionDialogs';
import { ErrorCodes, type AdministrationRfqDetailDto } from '@ecms/contracts';
import { directoryKey } from '../../../platform/directory';
import { translate } from '../../../platform/localization/i18n';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatBusinessDateTime, formatDate, formatMoney } from '../../../shared/lib/format';
import { openPrintWindow, writePrintWindow } from '../../../shared/lib/print-window';
import { toast } from '../../../shared/ui/toast/toast-store';
import {
  purchaseOrderAwardKey,
  rfqComparisonKey,
  rfqKey,
  rfqQuotationsKey,
} from '../api/administration-keys';
import * as ordersApi from '../api/purchase-orders-api';
import * as rfqsApi from '../api/rfqs-api';
import type * as AwardDialogModule from '../components/AwardDialog';
import { AwardDialog } from '../components/AwardDialog';
import {
  CancelRfqDialog,
  CloseRfqBiddingDialog,
  IssueRfqDialog,
} from '../components/RfqActionDialogs';
import { act } from '../purchase-request-fixtures';
import { awardLine, orderRef, orderableAward } from '../purchase-order-fixtures';
import {
  awardSheet,
  awardedComparison,
  awardedRfq,
  quotation,
  rfqComparison,
  rfqDetail,
  rfqDraft,
  rfqLine,
  rfqPaper,
  rfqSource,
  signedCopy,
} from '../rfq-fixtures';
import { ar, headings, renderScreen, rowOf, text, withBranchChosen } from '../screen-fixtures';
import { RfqDetailPage, printAndSay } from './RfqDetailPage';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
const state = vi.hoisted(() => ({
  /** Which act's dialog the page holds open. */
  open: null as string | null,
  /** The page's own `useState(null)` is the first of a drawing. */
  asked: false,
  /** What a state that starts `false` was set to, in order: a print under way is the only one set. */
  flags: [] as unknown[],
}));
const page = vi.hoisted(() => ({
  navigate: vi.fn(),
  /** The buttons as the last drawing drew them. */
  buttons: [] as Record<string, unknown>[],
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      if (initial === false) return [false, (next: unknown) => state.flags.push(next)];
      if (initial !== null || state.asked) return actual.useState(initial);
      state.asked = true;
      return [
        state.open,
        (next: string | null | ((was: string | null) => string | null)) =>
          (state.open = typeof next === 'function' ? next(state.open) : next),
      ];
    },
  };
});
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useNavigate: () => page.navigate,
}));
vi.mock('../../../shared/ui/Button', async (importOriginal) => {
  const actual = await importOriginal<typeof ButtonModule>();
  return {
    ...actual,
    Button: (props: Parameters<typeof actual.Button>[0]) => {
      page.buttons.push({ ...props });
      return actual.Button(props);
    },
  };
});
vi.mock('../components/RfqActionDialogs', async (importOriginal) => {
  const actual = await importOriginal<typeof DialogsModule>();
  return {
    ...actual,
    IssueRfqDialog: vi.fn(actual.IssueRfqDialog),
    CloseRfqBiddingDialog: vi.fn(actual.CloseRfqBiddingDialog),
    CancelRfqDialog: vi.fn(actual.CancelRfqDialog),
  };
});
vi.mock('../components/AwardDialog', async (importOriginal) => ({
  ...(await importOriginal<typeof AwardDialogModule>()),
  AwardDialog: vi.fn(() => null),
}));
vi.mock('../api/purchase-orders-api', async (importOriginal) => ({
  ...(await importOriginal<typeof ordersApi>()),
  getPurchaseOrderAward: vi.fn(),
}));
vi.mock('../api/rfqs-api', async (importOriginal) => ({
  ...(await importOriginal<typeof rfqsApi>()),
  getRfq: vi.fn(),
  getRfqComparison: vi.fn(),
  listQuotations: vi.fn(),
  printRfq: vi.fn(),
}));
vi.mock('../../../shared/lib/print-window', () => ({
  openPrintWindow: vi.fn(),
  writePrintWindow: vi.fn(),
}));

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'RfqDetailPage.tsx'), 'utf8');
const SWITCHER = readFileSync(join(HERE, '../../../platform/layout/BranchSwitcher.tsx'), 'utf8');

const VIEW = 'administrationRfq.view';
const EDIT = 'administrationRfq.edit';
const CREATE = 'administrationRfq.create';
const AWARD = 'administrationRfq.award';
const PR_VIEW = 'administrationPurchaseRequest.view';
const PR_APPROVE = 'administrationPurchaseRequest.approve';
const P = 'administration.rfqs';

const render = (
  rfq: AdministrationRfqDetailDto | null = rfqDetail(),
  keys: string[] = [VIEW],
  more: readonly (readonly [readonly unknown[], unknown])[] = [],
  /** What the last read of the RFQ met, over the one held: a re-read that came to nothing. */
  failure?: Error,
  /** The same, of its quotations, and of their comparison. */
  quotationsFailure?: Error,
  comparisonFailure?: Error,
  /** The same, of any other read, by its key. */
  other?: { failing: readonly (readonly unknown[])[]; failure: Error },
): string => {
  state.asked = false;
  page.buttons = [];
  return renderScreen({
    element: <RfqDetailPage />,
    route: '/administration/rfqs/:id',
    path: '/administration/rfqs/rfq-1',
    keys,
    seed: rfq === null ? [...more] : [[rfqKey('rfq-1'), rfq], ...more],
    failing: [
      ...(rfq === null || failure !== undefined ? [rfqKey('rfq-1')] : []),
      ...(quotationsFailure === undefined ? [] : [rfqQuotationsKey('rfq-1')]),
      ...(comparisonFailure === undefined ? [] : [rfqComparisonKey('rfq-1')]),
      ...(other?.failing ?? []),
    ],
    ...([failure, quotationsFailure, comparisonFailure, other].every((one) => one === undefined)
      ? {}
      : {
          failure:
            failure ??
            quotationsFailure ??
            comparisonFailure ??
            other?.failure ??
            new Error('boom'),
        }),
  });
};
/** The RFQ and its two lists all read, before another read's failure. */
const NO_FAILURE = [undefined, undefined, undefined] as const;

/** Presses the button drawn with this value under `by`. */
const press = (
  by: 'data-rfq-act' | 'aria-label' | 'children' | 'data-award-sheet-print',
  value: string,
): void => {
  const button = page.buttons.find((props) => props[by] === value);
  if (button === undefined) throw new Error(`no button «${value}»`);
  (button.onClick as () => void)();
};

const DIALOGS = {
  issue: vi.mocked(IssueRfqDialog),
  closeBidding: vi.mocked(CloseRfqBiddingDialog),
  cancel: vi.mocked(CancelRfqDialog),
} as const;
const DIALOG_KEYS = ['issue', 'closeBidding', 'cancel'] as const;

/** A person as the platform's directory answers for them. */
const profileOf = (userId: string, name: { ar: string; en: string } | null) =>
  [
    directoryKey(userId),
    name === null
      ? null
      : {
          userId,
          displayName: name,
          avatarFileId: null,
          jobTitle: null,
          department: null,
          branch: null,
          active: true,
          workEmail: null,
        },
  ] as const;

/** The `<dd>` under the `<dt>` that says `label`. */
const fact = (html: string, label: string): string => {
  const at = html.indexOf(`>${label}</dt>`);
  expect(at, label).toBeGreaterThan(-1);
  return /<dd\b[^>]*>([\s\S]*?)<\/dd>/u.exec(html.slice(at))?.[0] ?? '';
};

/** The act buttons drawn, in order, as `key:enabled`. */
const actsDrawn = (html: string): string[] =>
  [...html.matchAll(/<button[^>]*data-rfq-act="([a-zA-Z]+)"[^>]*>/gu)].map(
    (m) => `${m[1] as string}:${m[0].includes('disabled=""') ? 'off' : 'on'}`,
  );

/** The print buttons drawn, as their opening tags. */
const prints = (html: string): string[] =>
  [...html.matchAll(/<button[^>]*>/gu)]
    .map((m) => m[0])
    .filter((tag) => tag.includes(`aria-label="${ar('common.print')} — `));

describe('the RFQ’s record', () => {
  it('is titled with its number, under the module and the register, its status beside it', () => {
    const html = render();
    expect(html).toMatch(/<h1[^>]*>RFQ-2026-000007<\/h1>/u);
    expect(html).toContain('href="/administration"');
    expect(html).toContain('href="/administration/rfqs"');
    expect(html).toContain(ar(`${P}.status.issued`));
  });

  it('calls a draft «مسودة», and one cancelled before it took a number «بلا رقم»', () => {
    expect(render(rfqDraft())).toMatch(new RegExp(`<h1[^>]*>${ar(`${P}.unnumbered`)}</h1>`, 'u'));
    const cancelled = render(
      rfqDraft({ status: 'cancelled', cancelledAt: '2026-12-03T09:00:00.000Z', papers: [] }),
    );
    expect(cancelled).toMatch(new RegExp(`<h1[^>]*>${ar(`${P}.noNumber`)}</h1>`, 'u'));
    // Nothing to print, and a draft ends with no reason to show.
    expect(prints(cancelled)).toEqual([]);
    expect(cancelled).not.toContain(ar(`${P}.fields.cancelReason`));
  });

  it('is mounted afresh for each RFQ, and stays within a phone', () => {
    expect(SOURCE).toContain('return <RfqRecord key={id} id={id} />;');
    expect(SOURCE).toContain('<div className="grid grid-cols-1 gap-4 lg:grid-cols-3">');
  });

  it('says in the shared panel that an RFQ could not be read', () => {
    const html = render(null);
    expect(html).toContain(ar('common.retry'));
    expect(html).not.toContain('<h1');
    // The module's own panel since P3.W2, which adds a sentence for a branch chosen in the top bar.
    expect(SOURCE).toContain('<RecordErrorState error={error} onRetry={() => void refetch()} />');
  });

  it('waits for its first read, and says nothing of a failure', () => {
    const html = renderScreen({
      element: <RfqDetailPage />,
      route: '/administration/rfqs/:id',
      path: '/administration/rfqs/rfq-1',
      keys: [VIEW],
    });
    expect(html).not.toContain(ar('common.error.title'));
    expect(html).not.toContain('<h1');
  });

  it('stays through a re-read that failed, and so does the dialog open on it', () => {
    const issued = rfqDetail({ availableActions: [act('cancel', EDIT)] });
    for (const failure of [
      new TypeError('Failed to fetch'),
      new ApiError(ErrorCodes.INTERNAL, 'x', 503),
    ]) {
      state.open = 'cancel';
      const html = render(issued, [VIEW, EDIT], [], failure);
      expect(html).toMatch(/<h1[^>]*>RFQ-2026-000007<\/h1>/u);
      expect(html).toContain(ar(`${P}.dialogs.cancel.title`));
      expect(html).toContain('<textarea');
      // Not the shared error panel, which would take the record's place.
      expect(html).not.toContain(ar('common.error.title'));
    }
  });

  it('says above itself that it could not be read again, with a retry that reads it', async () => {
    const reread = vi.mocked(rfqsApi.getRfq).mockReset().mockResolvedValue(rfqDetail());
    const line = `<p class="min-w-0 sm:flex-1">${ar(`${P}.unread`)}</p>`;
    const failed = new ApiError(ErrorCodes.INTERNAL, 'x', 503);
    const html = render(rfqDraft(), [VIEW], [], failed);
    expect(html).toMatch(/<div role="alert" data-rfq-unread=""/u);
    expect(html).toContain(line);
    expect(html.indexOf(line)).toBeLessThan(html.indexOf(ar(`${P}.sections.request`)));
    // An act's dialog is told, so a moved version is not said to be on the page.
    for (const key of DIALOG_KEYS) expect(DIALOGS[key].mock.lastCall?.[0].unread, key).toBe(true);
    press('children', ar('common.retry'));
    await vi.waitFor(() => expect(reread).toHaveBeenCalledWith('rfq-1'));
    // It waits on the reads it asked for again, and on no other (P3.W2).
    expect(SOURCE).toContain('loading={behind.some((read) => read.isFetching)}');

    // One read, and nothing said.
    const read = render(rfqDraft());
    expect(read).not.toContain('data-rfq-unread');
    expect(read).not.toContain(ar('common.retry'));
    for (const key of DIALOG_KEYS) expect(DIALOGS[key].mock.lastCall?.[0].unread, key).toBe(false);
    // Nor before a read still out has answered, which no drawing here holds: the three dialogs of the
    // record's own acts, and the signed copy's card (P3.W2).
    expect(SOURCE.match(/unread=\{unread\}\s+rereading=\{isFetching\}/gu)).toHaveLength(4);
  });

  it('goes once a re-read is refused: it is out of the reader’s reach', () => {
    for (const status of [403, 404]) {
      const html = render(rfqDetail(), [VIEW], [], new ApiError('REFUSED', 'x', status));
      expect(html, String(status)).toContain(ar('common.retry'));
      expect(html, String(status)).not.toContain('<h1');
    }
  });

  it('not found while the top bar holds one branch says that it may be another branch’s, and how to look', () => {
    const said = ar('administration.refusals.otherBranch');
    const missing = new ApiError(ErrorCodes.NOT_FOUND, 'x', 404);
    const elsewhere = withBranchChosen(() => render(rfqDetail(), [VIEW], [], missing));
    // Beside the panel's own words, not in their place, and never that it is there.
    expect(elsewhere).toContain(`${errorMessage(missing, 'ar')} ${said}`);
    expect(elsewhere).toContain(ar('common.retry'));
    expect(render(rfqDetail(), [VIEW], [], missing)).not.toContain(said);
    const forbidden = new ApiError(ErrorCodes.FORBIDDEN, 'x', 403);
    const refused = withBranchChosen(() => render(rfqDetail(), [VIEW], [], forbidden));
    expect(refused).toContain(errorMessage(forbidden, 'ar'));
    expect(refused).not.toContain(said);
    // Choosing there reads the record again: the switcher reloads the page, wherever it stands.
    expect(SWITCHER).toMatch(/setActiveBranch\(value\);[^]*window\.location\.reload\(\);/u);
  });
});

afterEach(() => {
  state.open = null;
});

describe('its acts', () => {
  it('draws the server’s, in one order, whatever order it listed them in', () => {
    const html = render(
      rfqDraft({
        availableActions: [act('cancel', EDIT), act('issue', CREATE), act('edit', EDIT)],
      }),
      [VIEW, EDIT, CREATE],
    );
    expect(actsDrawn(html)).toEqual(['edit:on', 'issue:on', 'cancel:on']);
  });

  it('opens the editor for the edit, and for every other act its own dialog, which closes', () => {
    const rfq = rfqDetail({
      availableActions: [
        act('edit', EDIT),
        act('issue', CREATE),
        act('closeBidding', EDIT),
        act('cancel', EDIT),
      ],
    });
    const openNow = (): string[] =>
      DIALOG_KEYS.filter((key) => DIALOGS[key].mock.lastCall?.[0].open === true);
    render(rfq);
    expect(openNow()).toEqual([]);
    press('data-rfq-act', 'edit');
    expect(page.navigate).toHaveBeenCalledWith('/administration/rfqs/rfq-1/edit');
    expect(state.open).toBeNull();
    for (const key of DIALOG_KEYS) {
      render(rfq);
      press('data-rfq-act', key);
      const html = render(rfq);
      expect(openNow(), key).toEqual([key]);
      expect(html).toContain(ar(`${P}.dialogs.${key}.title`));
      // The live record, so a press after a re-read carries the version the RFQ now has.
      expect(DIALOGS[key].mock.lastCall?.[0].rfq).toEqual(rfq);
      const close = DIALOGS[key].mock.lastCall?.[0].onClose;
      close?.();
      expect(state.open).toBeNull();
      // An answer that comes once it was closed leaves alone the one opened since.
      state.open = 'award';
      close?.();
      expect(state.open, key).toBe('award');
      state.open = null;
    }
  });

  it('draws one held back disabled, saying why in both languages', () => {
    const html = render(
      rfqDetail({
        availableActions: [
          act('closeBidding', EDIT, 'beforeDue'),
          act('cancel', EDIT, 'outOfReach'),
        ],
      }),
    );
    expect(actsDrawn(html)).toEqual(['closeBidding:off', 'cancel:off']);
    for (const reason of ['beforeDue', 'outOfReach']) {
      expect(html).toContain(`title="${ar(`${P}.reasons.${reason}`)}"`);
      expect(translate('en', `${P}.reasons.${reason}`)).not.toBe(`${P}.reasons.${reason}`);
    }
  });

  it('opens the quotation’s editor for the recording, and no dialog (P3.W2)', () => {
    const html = render(
      rfqDetail({ availableActions: [act('closeBidding', EDIT), act('recordQuotation', EDIT)] }),
    );
    expect(actsDrawn(html)).toEqual(['recordQuotation:on', 'closeBidding:on']);
    expect(html).toContain(ar(`${P}.acts.recordQuotation`));
    press('data-rfq-act', 'recordQuotation');
    expect(page.navigate).toHaveBeenLastCalledWith('/administration/rfqs/rfq-1/quotations/new');
    expect(state.open).toBeNull();
    const held = render(
      rfqDetail({ availableActions: [act('recordQuotation', EDIT, 'outOfReach')] }),
    );
    expect(actsDrawn(held)).toEqual(['recordQuotation:off']);
    expect(held).toContain(`title="${ar(`${P}.reasons.outOfReach`)}"`);
  });

  it('opens the award’s own dialog, told of no read but its own, and closes it (P3.W2)', () => {
    const dialog = vi.mocked(AwardDialog);
    const rfq = rfqDetail({
      status: 'evaluating',
      availableActions: [act('cancel', EDIT), act('award', AWARD)],
    });
    const html = render(rfq);
    expect(actsDrawn(html)).toEqual(['award:on', 'cancel:on']);
    expect(html).toContain(ar(`${P}.acts.award`));
    expect(page.buttons.find((one) => one['data-rfq-act'] === 'award')?.variant).toBe('primary');
    expect(dialog.mock.lastCall?.[0].open).toBe(false);
    press('data-rfq-act', 'award');
    render(rfq);
    const props = dialog.mock.lastCall?.[0];
    expect(props?.open).toBe(true);
    expect(Object.keys(props ?? {}).sort()).toEqual(['onClose', 'open', 'rfq']);
    expect(props?.rfq).toEqual(rfq);
    // It stays through a re-read that no longer lists the act: what was chosen is its to say.
    render(rfqDetail({ status: 'awarded', availableActions: [] }));
    expect(dialog.mock.lastCall?.[0].open).toBe(true);
    props?.onClose();
    expect(state.open).toBeNull();
    state.open = 'cancel';
    props?.onClose();
    expect(state.open).toBe('cancel');
    state.open = null;
    const held = render(rfqDetail({ availableActions: [act('award', AWARD, 'outOfReach')] }));
    expect(actsDrawn(held)).toEqual(['award:off']);
    expect(held).toContain(`title="${ar(`${P}.reasons.outOfReach`)}"`);
  });

  it('draws none for a reader of the record alone, nor the signed copy’s, whose card has it', () => {
    expect(actsDrawn(render())).toEqual([]);
    expect(actsDrawn(render(rfqDetail({ availableActions: [act('signedCopy', AWARD)] })))).toEqual(
      [],
    );
  });
});

describe('its quotations (P3.W2)', () => {
  const card = `>${ar(`${P}.quotations.title`)}<`;
  const failed = new ApiError(ErrorCodes.INTERNAL, 'x', 503);
  const held = [[rfqQuotationsKey('rfq-1'), [quotation()]]] as const;

  it('are drawn from the issue on, whatever became of the RFQ since', () => {
    for (const status of ['issued', 'evaluating', 'awarded', 'cancelled'] as const) {
      const html = render(rfqDetail({ status }), [VIEW], held);
      expect(html, status).toContain(card);
      expect(html, status).toContain(`data-quotation="${quotation().id}"`);
    }
  });

  it('are neither drawn nor asked for on a draft, one cancelled included', () => {
    const list = vi.mocked(rfqsApi.listQuotations).mockReset();
    for (const rfq of [
      rfqDraft(),
      rfqDraft({ status: 'cancelled', cancelledAt: '2026-12-03T09:00:00.000Z' }),
    ]) {
      expect(render(rfq, [VIEW], held)).not.toContain(card);
    }
    // Drawn once, a screen here asks for nothing: the read's own switch is what holds it back.
    expect(list).not.toHaveBeenCalled();
    expect(SOURCE).toContain('useRfqQuotations(id, issued)');
    expect(SOURCE).toContain('const issued = rfq !== undefined && rfq.issuedAt !== null;');
  });

  it('kept from a re-read that failed are said to be behind, and the retry asks for them alone', async () => {
    const reread = vi.mocked(rfqsApi.getRfq).mockReset().mockResolvedValue(rfqDetail());
    const list = vi.mocked(rfqsApi.listQuotations).mockReset().mockResolvedValue([quotation()]);
    const html = render(rfqDetail(), [VIEW], held, undefined, failed);
    expect(html).toMatch(/<div role="alert" data-rfq-unread=""/u);
    expect(html).toContain(`data-quotation="${quotation().id}"`);
    // The RFQ itself was read: its own dialogs are not told otherwise.
    for (const key of DIALOG_KEYS) expect(DIALOGS[key].mock.lastCall?.[0].unread, key).toBe(false);
    press('children', ar('common.retry'));
    await vi.waitFor(() => expect(list).toHaveBeenCalledWith('rfq-1'));
    expect(reread).not.toHaveBeenCalled();
    // Both behind, both are asked for.
    list.mockClear();
    render(rfqDetail(), [VIEW], held, failed, failed);
    press('children', ar('common.retry'));
    await vi.waitFor(() => expect(list).toHaveBeenCalledWith('rfq-1'));
    expect(reread).toHaveBeenCalledWith('rfq-1');
  });

  it('never read say so in their own card, with the retry there and no other', () => {
    const html = render(rfqDetail(), [VIEW], [], undefined, failed);
    expect(html).not.toContain('data-rfq-unread');
    expect(html).toContain(card);
    expect(html.split(ar('common.retry'))).toHaveLength(2);
  });

  it('refused ask for the RFQ again: its reach was lost, or it is gone', () => {
    // An effect, which no drawing here runs; their comparison's refusal says the same of the RFQ.
    expect(SOURCE).toMatch(
      /useEffect\(\(\) => \{\s+if \(listed\.some\(\(read\) => readRefused\(read\.error\)\)\) void refetch\(\);\s+\}, \[quotations\.error, comparison\.error, toOrder\.error\]\);/u,
    );
    // Those the page reads: a draft reads neither, whatever its issue's dialog left in the cache.
    expect(SOURCE).toContain(
      'const listed = [...(issued ? [quotations, comparison] : []), ...(mayOrder ? [toOrder] : [])];',
    );
    const html = render(rfqDetail(), [VIEW], held, undefined, new ApiError('GONE', 'x', 404));
    expect(html).not.toContain(`data-quotation="${quotation().id}"`);
    expect(html).not.toContain('data-rfq-unread');
  });
});

describe('their comparison (P3.W2)', () => {
  const offers = 'data-comparison-offers';
  const failed = new ApiError(ErrorCodes.INTERNAL, 'x', 503);
  const held = [
    [rfqQuotationsKey('rfq-1'), [quotation()]],
    [rfqComparisonKey('rfq-1'), rfqComparison()],
  ] as const;

  it('is drawn from the issue on, after the quotations, and neither drawn nor asked for on a draft', () => {
    const read = vi.mocked(rfqsApi.getRfqComparison).mockReset();
    const html = render(rfqDetail(), [VIEW], held);
    expect(html.indexOf(offers)).toBeGreaterThan(html.indexOf('data-quotation="'));
    for (const rfq of [
      rfqDraft(),
      rfqDraft({ status: 'cancelled', cancelledAt: '2026-12-03T09:00:00.000Z' }),
    ]) {
      expect(render(rfq, [VIEW], held)).not.toContain(offers);
      // The issue's dialog reads it into the same place, and a re-read of its own that failed is its own
      // to say: the draft was read, and nothing of it is behind.
      expect(render(rfq, [VIEW], held, undefined, undefined, failed)).not.toContain(
        'data-rfq-unread',
      );
    }
    expect(read).not.toHaveBeenCalled();
    expect(SOURCE).toContain('useRfqComparison(id, issued)');
  });

  it('kept from a re-read that failed is said to be behind, and the retry asks for it alone', async () => {
    const reread = vi.mocked(rfqsApi.getRfq).mockReset().mockResolvedValue(rfqDetail());
    const list = vi.mocked(rfqsApi.listQuotations).mockReset().mockResolvedValue([quotation()]);
    const read = vi.mocked(rfqsApi.getRfqComparison).mockReset().mockResolvedValue(rfqComparison());
    const html = render(rfqDetail(), [VIEW], held, undefined, undefined, failed);
    expect(html).toMatch(/<div role="alert" data-rfq-unread=""/u);
    expect(html).toContain(offers);
    for (const key of DIALOG_KEYS) expect(DIALOGS[key].mock.lastCall?.[0].unread, key).toBe(false);
    press('children', ar('common.retry'));
    await vi.waitFor(() => expect(read).toHaveBeenCalledWith('rfq-1'));
    expect(reread).not.toHaveBeenCalled();
    expect(list).not.toHaveBeenCalled();
    // The two lists behind at once, both are asked for, and the RFQ is not.
    read.mockClear();
    render(rfqDetail(), [VIEW], held, undefined, failed, failed);
    press('children', ar('common.retry'));
    await vi.waitFor(() => expect(read).toHaveBeenCalledWith('rfq-1'));
    expect(list).toHaveBeenCalledWith('rfq-1');
    expect(reread).not.toHaveBeenCalled();
  });

  it('never read says so in its own card, not above the page', () => {
    const html = render(rfqDetail(), [VIEW], [held[0]], undefined, undefined, failed);
    expect(html).not.toContain('data-rfq-unread');
    expect(html).not.toContain(offers);
    expect(html.split(ar('common.retry'))).toHaveLength(2);
  });
});

describe('the award (P3.W2)', () => {
  const card = (html: string): string => {
    const at = html.indexOf(`>${ar(`${P}.comparison.awardedTotal`)}</dt>`);
    return at === -1 ? '' : html.slice(at).split('</ul>')[0]!;
  };
  const won = (html: string): string[] =>
    [...html.matchAll(/<li[^>]*data-award-of="[^"]*"[^>]*>([\s\S]*?)<\/li>/gu)].map((one) =>
      text(one[1] ?? ''),
    );

  it('has a card once there is one, with what it stored and nothing worked out again', () => {
    for (const rfq of [
      rfqDetail({ status: 'evaluating' }),
      rfqDetail({ status: 'cancelled', cancelledAt: '2026-12-21T09:00:00.000Z' }),
    ]) {
      const none = render(rfq);
      expect(card(none), rfq.status).toBe('');
      expect(won(none), rfq.status).toEqual([]);
    }
    // The comparison beside it says other figures: the card reads the record's own.
    const html = render(
      awardedRfq(),
      [VIEW],
      [
        [
          rfqComparisonKey('rfq-1'),
          awardedComparison({ awardFigures: null, lines: [], quotations: [] }),
        ],
      ],
    );
    const said = (label: string): string => text(fact(html, ar(`${P}.comparison.${label}`)));
    expect(said('awardedTotal')).toBe(formatMoney(1350, 'EGP', 'ar'));
    expect(card(html)).toContain(`>${ar(`${P}.comparison.valueNote`)}</dd>`);
    expect(said('required')).toBe('3');
    expect(said('valid')).toBe('2');
    expect(said('shortfallReason')).toBe('لا يوجد مورد ثالث');
    expect(html).toMatch(new RegExp(`<h[23][^>]*>${ar(`${P}.sections.award`)}</h[23]>`, 'u'));
    expect(card(html)).toContain('<span dir="auto">لا يوجد مورد ثالث</span>');
    // The total and the reason take the card's width; what has no note under it leaves no line for one.
    const facts = html.split('data-award-of')[0]?.split(`>${ar(`${P}.sections.award`)}</h`)[1];
    expect(facts?.match(/sm:col-span-2/gu)).toHaveLength(2);
    expect(html).not.toMatch(/<dd[^>]*><\/dd>/u);
    const { awardFigures } = awardedRfq();
    const enough = render(
      awardedRfq({
        awardFigures: awardFigures === null ? null : { ...awardFigures, shortfallReason: null },
      }),
    );
    expect(card(enough)).not.toContain(ar(`${P}.comparison.shortfallReason`));
  });

  it('says who won each line and why, or that nobody did, in the lines’ order and with no price', () => {
    const html = render(awardedRfq());
    expect(won(html)).toEqual([
      'ورق تصوير ITM-00001المورد الثاني',
      `أقلام جاف ITM-00002المورد الأول${ar(`${P}.comparison.justification`)}: العرض الصالح الوحيد`,
      `دباسة ITM-00003${ar('administration.purchaseRequests.sourcing.lineNotAwarded')}`,
    ]);
    // Its one figure of money is the total: the comparison shows the rest.
    expect(text(card(html)).match(/\d\.\d\d/gu)).toHaveLength(1);
    // Who won is what this card is for: the name is written whole, on two lines if it takes them.
    expect(card(html)).not.toContain('truncate');
    // Each in its own direction, and a code left to right.
    expect(card(html)).toContain('<span dir="auto">المورد الثاني</span>');
    expect(card(html)).toContain('<span dir="auto">العرض الصالح الوحيد</span>');
    expect(card(html)).toMatch(/<span dir="ltr"[^>]*>ITM-00001<\/span>/u);
    // A supplier the record no longer names is a dash, never an id.
    expect(won(render(awardedRfq({ invitedSuppliers: [] })))[0]).toBe('ورق تصوير ITM-00001—');
  });

  it('is stamped with its day and whoever made it, between the close and the cancel', () => {
    const html = render(
      awardedRfq(),
      [VIEW],
      [profileOf('u-manager', { ar: 'منى حسن', en: 'Mona Hassan' })],
    );
    expect(text(fact(html, ar(`${P}.fields.awardedAt`)))).toBe(
      formatDate('2026-12-12T09:00:00.000Z', 'ar'),
    );
    expect(fact(html, ar(`${P}.fields.awardedBy`))).toContain('<span dir="auto">منى حسن</span>');
    expect(html.indexOf(ar(`${P}.fields.awardedAt`))).toBeGreaterThan(
      html.indexOf(ar(`${P}.fields.biddingClosedBy`)),
    );
    expect(render(rfqDetail({ status: 'evaluating' }))).not.toContain(
      `>${ar(`${P}.fields.awardedAt`)}</dt>`,
    );
  });

  it('has the signed copy’s card beside it, which reads the record again when the file will not open', () => {
    const html = render(awardedRfq({ awardSignedCopy: signedCopy() }));
    expect(html.indexOf('data-rfq-signed-copy')).toBeGreaterThan(html.indexOf('data-award-of'));
    expect(html).toContain('award-signed.pdf');
    expect(render(rfqDetail({ status: 'evaluating' }))).not.toContain('data-rfq-signed-copy');
    expect(SOURCE).toContain(
      '<RfqSignedCopy rfq={rfq} unread={unread} rereading={isFetching} onRefused={reread} />',
    );
  });
});

describe('the purchase orders of its award (P4.W1)', () => {
  const title = `>${ar('administration.purchaseOrders.citations.title')}</h`;
  const orders = [orderRef(), orderRef({ id: 'po-2', number: null, status: 'draft' })];

  it('have a card once there is an award, last on the page, for whoever may open an order', () => {
    for (const key of ['administrationPurchaseOrder.view', 'administrationPurchaseOrder.approve']) {
      const html = render(awardedRfq({ orders, awardSignedCopy: signedCopy() }), [VIEW, key]);
      expect(html, key).toContain('href="/administration/purchase-orders/po-1"');
      expect(html, key).toContain('href="/administration/purchase-orders/po-2"');
      expect(html.indexOf(title), key).toBeGreaterThan(html.indexOf('data-rfq-signed-copy'));
    }
    const without = render(awardedRfq({ orders }), [VIEW]);
    expect(without).not.toContain(title);
    expect(without).not.toContain('/administration/purchase-orders/');
  });

  it('say there are none yet once it is awarded, and nothing before', () => {
    const keys = [VIEW, 'administrationPurchaseOrder.view'];
    const none = ar('administration.purchaseOrders.citations.none');
    expect(render(awardedRfq({ orders: [] }), keys)).toContain(none);
    for (const rfq of [rfqDraft(), rfqDetail(), rfqDetail({ status: 'evaluating' })]) {
      const html = render(rfq, keys);
      expect(html, rfq.status).not.toContain(title);
      expect(html, rfq.status).not.toContain(none);
    }
  });
});

describe('what is still to order of the award (P4.W2)', () => {
  const [ORDERS, CREATE_ORDER] = [
    'administrationPurchaseOrder.view',
    'administrationPurchaseOrder.create',
  ] as const;
  const keys = [VIEW, ORDERS, CREATE_ORDER];
  const award = orderableAward([awardLine()]);
  const held = [[purchaseOrderAwardKey('rfq-1', null), award]] as const;
  const row = 'data-order-supplier="q-1"';

  it('stands under its orders, by supplier, for whoever may read orders and write one', () => {
    const html = render(awardedRfq({ orders: [orderRef()] }), keys, held);
    expect(html.indexOf(row)).toBeGreaterThan(html.indexOf('data-order-citation="po-1"'));
    // Of an award with no order yet, too.
    expect(render(awardedRfq({ orders: [] }), keys, held)).toContain(row);
    press('aria-label', `${ar('administration.purchaseOrders.acts.write')} — المورد الأول`);
    expect(page.navigate).toHaveBeenLastCalledWith(
      '/administration/purchase-orders/new?rfqId=rfq-1&quotationId=q-1',
    );
  });

  it('is neither drawn nor asked for without both keys, or before there is an award', () => {
    for (const has of [[VIEW], [VIEW, ORDERS], [VIEW, CREATE_ORDER]]) {
      expect(render(awardedRfq(), has, held), has.join()).not.toContain(row);
    }
    for (const rfq of [
      rfqDraft(),
      rfqDetail({ status: 'evaluating' }),
      rfqDetail({ status: 'cancelled', cancelledAt: '2026-12-21T09:00:00.000Z' }),
    ]) {
      expect(render(rfq, keys, held), rfq.status).not.toContain(row);
    }
    // Drawn once, a screen here asks for nothing: the read's own switch is what holds it back.
    expect(SOURCE).toContain('usePurchaseOrderAward(id, null, mayOrder)');
    expect(SOURCE).toMatch(
      /const mayOrder =\s+rfq\?\.status === 'awarded' &&\s+can\('administrationPurchaseOrder\.view'\) &&\s+can\('administrationPurchaseOrder\.create'\);/u,
    );
  });

  it('says a read that failed: in its card with a retry when there is none, above the page when it is behind', async () => {
    const at = purchaseOrderAwardKey('rfq-1', null);
    const failing = { failing: [at], failure: new ApiError(ErrorCodes.INTERNAL, 'x', 503) };
    const reread = vi.mocked(ordersApi.getPurchaseOrderAward).mockReset().mockResolvedValue(award);
    const never = render(awardedRfq({ orders: [orderRef()] }), keys, [], ...NO_FAILURE, failing);
    expect(never).not.toContain('data-rfq-unread');
    const unread = 'data-rfq-to-order-unread=""';
    expect(never.indexOf(unread)).toBeGreaterThan(never.indexOf('data-order-citation="po-1"'));
    expect(never.split(unread)[1]).toContain(ar('administration.purchaseOrders.toOrder.unread'));
    press('children', ar('common.retry'));
    await vi.waitFor(() => expect(reread).toHaveBeenCalledWith({ rfqId: 'rfq-1' }));
    // One still on its way has not failed.
    expect(render(awardedRfq({ orders: [orderRef()] }), keys)).not.toContain(unread);
    // Refused now, what it held is said no more: its orders are no longer this reader's to write.
    const refused = { failing: [at], failure: new ApiError(ErrorCodes.FORBIDDEN, 'x', 403) };
    const withdrawn = render(awardedRfq(), keys, held, ...NO_FAILURE, refused);
    expect(withdrawn).not.toContain(row);
    expect(withdrawn).toContain(unread);
    // One held stays, and the page's one alert says that it may be behind, its retry asking for it.
    const behind = render(awardedRfq(), keys, held, ...NO_FAILURE, failing);
    expect(behind).toContain('data-rfq-unread');
    expect(behind).toContain(row);
    expect(behind).not.toContain(unread);
    reread.mockClear();
    press('children', ar('common.retry'));
    await vi.waitFor(() => expect(reread).toHaveBeenCalledWith({ rfqId: 'rfq-1' }));
  });
});

describe('the sheet the award is signed on (P3.W2)', () => {
  const button = 'data-award-sheet-print';

  it('prints from the comparison’s header while the server says that it does', () => {
    expect(render(rfqDetail())).not.toContain(button);
    const papers: AdministrationRfqDetailDto['papers'] = ['request', 'awardSheet'];
    for (const rfq of [
      rfqDetail({ status: 'evaluating', papers }),
      awardedRfq(),
      rfqDetail({ status: 'cancelled', cancelledAt: '2026-12-21T09:00:00.000Z', papers }),
    ]) {
      const html = render(rfq);
      expect(html, rfq.status).toContain(button);
      expect(html, rfq.status).toContain(ar(`${P}.paper.award.print`));
      expect(html.indexOf(button)).toBeGreaterThan(html.indexOf(ar(`${P}.comparison.title`)));
    }
  });

  it('asks for the one sheet, writes it, and reads the record again when it is refused', async () => {
    const reread = vi.mocked(rfqsApi.getRfq).mockReset().mockResolvedValue(rfqDetail());
    const print = vi.mocked(rfqsApi.printRfq).mockReset().mockResolvedValue(awardSheet());
    vi.mocked(openPrintWindow).mockReturnValue({ close: vi.fn() } as unknown as Window);
    vi.mocked(writePrintWindow).mockClear();
    const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
    failed.mockClear();
    state.flags = [];
    render(awardedRfq());
    press(button, '');
    await vi.waitFor(() => expect(writePrintWindow).toHaveBeenCalled());
    expect(print).toHaveBeenCalledWith('rfq-1', { kind: 'awardSheet' });
    expect(vi.mocked(writePrintWindow).mock.lastCall?.[1]).toContain(
      `<h1>${ar(`${P}.paper.award.title`)}</h1>`,
    );
    expect(reread).not.toHaveBeenCalled();
    expect(state.flags).toEqual([true, false]);
    print.mockRejectedValue(new ApiError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 'x', 422));
    press(button, '');
    await vi.waitFor(() => expect(reread).toHaveBeenCalledWith('rfq-1'));
    expect(failed).toHaveBeenCalledTimes(1);
  });
});

describe('its facts', () => {
  it('writes the subject and the notes in their own direction, a dash for what is unset', () => {
    const html = render(rfqDraft({ subject: null, responseDueAt: null }));
    expect(text(fact(html, ar(`${P}.fields.subject`)))).toBe('—');
    expect(text(fact(html, ar(`${P}.fields.responseDueAt`)))).toBe('—');
    expect(fact(render(rfqDetail({ notes: 'التسليم بالمقر' })), ar(`${P}.fields.notes`))).toContain(
      '<span dir="auto">التسليم بالمقر</span>',
    );
  });

  it('reads the response time on Cairo’s clock, whatever clock the browser keeps', () => {
    const zone = process.env.TZ;
    process.env.TZ = 'America/New_York';
    try {
      const due = text(fact(render(), ar(`${P}.fields.responseDueAt`)));
      expect(due).toBe(formatBusinessDateTime('2026-12-20T10:00:00.000Z', 'ar'));
      expect(due).toContain('12:00');
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });

  it('names who acted from the directory, and shows a dash for an account gone or unread, never its id', () => {
    const named = render(
      rfqDetail({ issuedByUserId: 'u-boss' }),
      [VIEW],
      [profileOf('u-buyer', { ar: 'هالة نبيل', en: 'Hala Nabil' }), profileOf('u-boss', null)],
    );
    expect(fact(named, ar(`${P}.fields.createdBy`))).toContain('<span dir="auto">هالة نبيل</span>');
    expect(text(fact(named, ar(`${P}.fields.issuedBy`)))).toBe('—');
    expect(text(fact(render(), ar(`${P}.fields.createdBy`)))).toBe('—');
    expect(text(render())).not.toContain('u-buyer');
  });

  it('names each act’s own person: who created, issued, closed the bidding and cancelled', () => {
    const people = [
      ['createdBy', 'u-1', 'هالة نبيل'],
      ['issuedBy', 'u-2', 'سمير عادل'],
      ['biddingClosedBy', 'u-3', 'منى حسن'],
      ['cancelledBy', 'u-4', 'طارق فؤاد'],
    ] as const;
    const html = render(
      rfqDetail({
        status: 'cancelled',
        createdByUserId: 'u-1',
        issuedByUserId: 'u-2',
        biddingClosedAt: '2026-12-20T10:30:00.000Z',
        biddingClosedByUserId: 'u-3',
        cancelledAt: '2026-12-21T09:00:00.000Z',
        cancelledByUserId: 'u-4',
      }),
      [VIEW],
      people.map(([, userId, name]) => profileOf(userId, { ar: name, en: userId })),
    );
    for (const [field, , name] of people) {
      expect(text(fact(html, ar(`${P}.fields.${field}`))), field).toBe(name);
    }
  });

  it('shows the subject, the branch, and the day of each act, each under its own name', () => {
    const rfq = rfqDetail({
      status: 'cancelled',
      subject: 'توريد أحبار الطابعات',
      createdAt: '2026-12-01T09:00:00.000Z',
      issuedAt: '2026-12-02T09:00:00.000Z',
      biddingClosedAt: '2026-12-20T10:30:00.000Z',
      cancelledAt: '2026-12-21T09:00:00.000Z',
    });
    const html = render(rfq);
    expect(text(fact(html, ar(`${P}.fields.subject`)))).toBe('توريد أحبار الطابعات');
    expect(text(fact(html, ar(`${P}.fields.branch`)))).toBe(rfq.branchName.ar);
    for (const field of ['createdAt', 'issuedAt', 'biddingClosedAt', 'cancelledAt'] as const) {
      expect(text(fact(html, ar(`${P}.fields.${field}`))), field).toBe(
        formatDate(rfq[field] ?? '', 'ar'),
      );
    }
  });

  it('shows each stamp only once it is set', () => {
    const labels = ['issuedAt', 'issuedBy', 'biddingClosedAt', 'cancelledAt', 'cancelReason'].map(
      (field) => `>${ar(`${P}.fields.${field}`)}</dt>`,
    );
    const shown = (rfq: AdministrationRfqDetailDto): boolean[] => {
      const html = render(rfq);
      return labels.map((label) => html.includes(label));
    };
    expect(shown(rfqDraft())).toEqual([false, false, false, false, false]);
    expect(shown(rfqDetail())).toEqual([true, true, false, false, false]);
    expect(
      shown(rfqDetail({ status: 'evaluating', biddingClosedAt: '2026-12-20T10:30:00.000Z' })),
    ).toEqual([true, true, true, false, false]);
    const cancelled = rfqDetail({
      status: 'cancelled',
      cancelledAt: '2026-12-10T09:00:00.000Z',
      cancelReason: 'أُلغي الاحتياج',
    });
    expect(shown(cancelled)).toEqual([true, true, false, true, true]);
    expect(render(cancelled)).toContain('<span dir="auto">أُلغي الاحتياج</span>');
  });
});

describe('its lines', () => {
  const rfq = rfqDetail({
    lines: [
      rfqLine({
        qty: 1250,
        sources: [
          rfqSource({ qty: 1200 }),
          rfqSource({
            purchaseRequestId: '6500000000000000000000c2',
            purchaseRequestNumber: 'PR-2026-000021',
            prLineId: '6500000000000000000000a7',
            qty: 50,
          }),
        ],
      }),
      rfqLine({
        lineId: 'd-9',
        itemCode: 'ITM-00031',
        itemName: { ar: 'خدمة نظافة', en: 'Cleaning' },
        unitName: null,
        stockTracked: false,
        notes: 'شهري',
        sources: [rfqSource({ purchaseRequestNumber: null, prLineId: 'a-9' })],
      }),
    ],
  });

  it('shows each with its unit, quantity and note, a service marked, a kept item not', () => {
    const html = render(rfq);
    expect(headings(html)).toEqual(
      ['itemCode', 'item', 'unit', 'qty', 'sources', 'notes'].map((c) => ar(`${P}.lines.${c}`)),
    );
    const paper = rowOf(html, 'ITM-00001');
    expect(text(paper[3] ?? '')).toBe('1,250');
    expect(text(paper[5] ?? '')).toBe('—');
    const service = rowOf(html, 'ITM-00031');
    expect(text(service[1] ?? '')).toBe(`خدمة نظافة${ar('administration.items.picker.nonStock')}`);
    expect(text(service[2] ?? '')).toBe('—');
    expect(service[5]).toContain('<span dir="auto">شهري</span>');
    expect(html.match(new RegExp(ar('administration.items.picker.nonStock'), 'gu'))).toHaveLength(
      1,
    );
  });

  it('gives each source a row, linked for whoever may open a request, by either key', () => {
    for (const keys of [
      [VIEW, PR_VIEW],
      [VIEW, PR_APPROVE],
    ]) {
      const cell = rowOf(render(rfq, keys), 'ITM-00001')[4] ?? '';
      expect(cell.match(/data-rfq-source=/gu)).toHaveLength(2);
      expect(cell).toContain('href="/administration/purchase-requests/6500000000000000000000c2"');
      expect(text(cell)).toContain('PR-2026-000021 — 50');
    }
    const plain = rowOf(render(rfq), 'ITM-00001')[4] ?? '';
    expect(plain).not.toContain('<a ');
    expect(text(plain)).toContain('PR-2026-000014 — 1,200');
    // A source whose request took no number is a dash, never an empty link.
    expect(text(rowOf(render(rfq, [VIEW, PR_VIEW]), 'ITM-00031')[4] ?? '')).toBe('— — 10');
  });

  it('says a draft has none', () => {
    const html = render(rfqDraft({ lines: [], invitedSuppliers: [] }));
    expect(html).toContain(ar(`${P}.noLines`));
    expect(html).toContain(ar(`${P}.noSuppliers`));
  });
});

describe('the invited suppliers and their paper', () => {
  it('gives each a print of its own copy, named for a reader who cannot see the row', () => {
    const buttons = prints(render());
    expect(buttons).toHaveLength(2);
    expect(buttons[0]).toContain(`aria-label="${ar('common.print')} — المورد الأول"`);
    expect(buttons[1]).toContain(`aria-label="${ar('common.print')} — المورد الثاني"`);
    // One at a time: while it runs, every one of them waits.
    expect(SOURCE.match(/disabled=\{printing\}/gu)).toHaveLength(2);
  });

  it('prints the copy of the supplier whose button was pressed, and reads the record again if refused', async () => {
    const reread = vi.mocked(rfqsApi.getRfq).mockReset().mockResolvedValue(rfqDetail());
    const print = vi.mocked(rfqsApi.printRfq).mockReset().mockResolvedValue(rfqPaper());
    vi.mocked(openPrintWindow).mockReturnValue({ close: vi.fn() } as unknown as Window);
    vi.mocked(writePrintWindow).mockClear();
    const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
    failed.mockClear();
    state.flags = [];
    render();
    press('aria-label', `${ar('common.print')} — المورد الثاني`);
    await vi.waitFor(() => expect(writePrintWindow).toHaveBeenCalled());
    expect(print).toHaveBeenCalledWith('rfq-1', {
      kind: 'request',
      supplierId: '6500000000000000000000e2',
    });
    expect(reread).not.toHaveBeenCalled();
    // No second print while one is being made, and the buttons back after it.
    expect(state.flags).toEqual([true, false]);
    print.mockRejectedValue(new ApiError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 'x', 422));
    press('aria-label', `${ar('common.print')} — المورد الأول`);
    await vi.waitFor(() => expect(reread).toHaveBeenCalledWith('rfq-1'));
    expect(failed).toHaveBeenCalledTimes(1);
  });

  it('writes each name in its own direction, on a line that keeps the page’s side', () => {
    expect(render()).toMatch(
      /<p class="flex [^"]*"><span dir="auto" class="min-w-0 truncate" title="المورد الأول">المورد الأول<\/span><\/p>/u,
    );
  });

  it('offers none while the server says the RFQ has no paper', () => {
    expect(prints(render(rfqDetail({ papers: [] })))).toEqual([]);
  });
});

describe('a print that comes to nothing', () => {
  const t = (key: string, params?: Record<string, string | number>): string =>
    translate('ar', key, params);
  const said = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
  const open = vi.mocked(openPrintWindow);
  beforeEach(() => {
    said.mockClear();
    open.mockReset();
    vi.mocked(writePrintWindow).mockReset();
  });

  it('says the browser blocked the tab, and asks the server for nothing', async () => {
    open.mockReturnValue(null);
    const load = vi.fn(() => Promise.resolve(rfqPaper()));
    expect(await printAndSay(load, 'ar', t)).toEqual({ refused: false });
    expect(load).not.toHaveBeenCalled();
    expect(said).toHaveBeenCalledWith(ar(`${P}.paper.failed`), ar(`${P}.paper.popupBlocked`));
  });

  it('says why the server refused, and answers that the record must be read again', async () => {
    open.mockReturnValue({ close: vi.fn() } as unknown as Window);
    const refused = new ApiError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 'x', 422, [
      { field: 'supplierId', code: 'notInvited', message: 'x' },
    ]);
    expect(await printAndSay(() => Promise.reject(refused), 'ar', t)).toEqual({ refused: true });
    expect(said).toHaveBeenCalledWith(ar(`${P}.paper.failed`), ar(`${P}.refusals.notInvited`));
  });

  it('says nothing over a paper that printed', async () => {
    open.mockReturnValue({ close: vi.fn() } as unknown as Window);
    expect(await printAndSay(() => Promise.resolve(rfqPaper()), 'ar', t)).toEqual({
      refused: false,
    });
    expect(said).not.toHaveBeenCalled();
  });
});
