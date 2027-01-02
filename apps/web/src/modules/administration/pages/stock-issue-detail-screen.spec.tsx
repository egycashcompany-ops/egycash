// One stock issue's record, proven against what it renders (P6 plan §6.6, §9.4; P6.W3a to P6.W5a): its
// number, or the words of one without, as the title under the register; the acts the server lists that it
// has a button for; what a draft is warned of, each only while it is true; its request, the department that
// asked, its store, who takes the goods and their own department, who wrote it and how it ended; its lines,
// with what is left of each and what the store holds of it on a draft alone, and what came back of them
// once something did. A record outlives a re-read that failed, says so with a retry, and goes once one is
// refused.
//
// The suite runs in node with no DOM, so nothing is pressed in a page. React's `useState` is replaced
// by one that keeps which dialog is open in `state.open`, and the buttons and the dialogs are watched: a case
// runs what a press would run, and draws the page again over what it left.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as QueriesModule from '../api/stock-issues-queries';
import type * as ErrorModule from '../components/RecordErrorState';
import type * as DialogsModule from '../components/StockIssueActionDialogs';
import {
  ADMINISTRATION_POSTING_STATUSES,
  ErrorCodes,
  type AdministrationStockIssueDetailDto,
} from '@ecms/contracts';
import { directoryKey } from '../../../platform/directory';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatDate, formatNumber } from '../../../shared/lib/format';
import { StatusBadge } from '../../../shared/ui/Badge';
import { stockIssueKey } from '../api/administration-keys';
import * as issuesApi from '../api/stock-issues-api';
import { useStockIssue } from '../api/stock-issues-queries';
import { isolatedLabel } from '../components/DocumentAttachments';
import { RecordErrorState } from '../components/RecordErrorState';
import {
  CancelStockIssueDialog,
  PostStockIssueDialog,
} from '../components/StockIssueActionDialogs';
import { formatYmd } from '../lib/purchase-request-view';
import { STOCK_ADJUSTMENT_STATUS_TONE } from '../lib/stock-adjustment-view';
import { act } from '../purchase-request-fixtures';
import { ar, headings, renderScreen, rowOf, text, withBranchChosen } from '../screen-fixtures';
import { issueCancelled, issueDraft, issueLine, issuePosted } from '../stock-issue-fixtures';
import { issueReturn } from '../stock-return-fixtures';
import { StockIssueDetailPage } from './StockIssueDetailPage';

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
}));
const page = vi.hoisted(() => ({
  /** The buttons as the last drawing drew them. */
  buttons: [] as Record<string, unknown>[],
  navigate: vi.fn(),
}));
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useNavigate: () => page.navigate,
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useState: (initial: unknown) => {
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
vi.mock('../components/StockIssueActionDialogs', async (importOriginal) => {
  const actual = await importOriginal<typeof DialogsModule>();
  return {
    ...actual,
    CancelStockIssueDialog: vi.fn(actual.CancelStockIssueDialog),
    PostStockIssueDialog: vi.fn(actual.PostStockIssueDialog),
  };
});
vi.mock('../components/RecordErrorState', async (importOriginal) => {
  const actual = await importOriginal<typeof ErrorModule>();
  return { ...actual, RecordErrorState: vi.fn(actual.RecordErrorState) };
});
vi.mock('../api/stock-issues-api', async (importOriginal) => ({
  ...(await importOriginal<typeof issuesApi>()),
  getStockIssue: vi.fn(),
}));
vi.mock('../api/stock-issues-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof QueriesModule>();
  return { ...actual, useStockIssue: vi.fn(actual.useStockIssue) };
});

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'StockIssueDetailPage.tsx'), 'utf8');

type Detail = AdministrationStockIssueDetailDto;

const VIEW = 'administrationStockIssue.view';
const CREATE = 'administrationStockIssue.create';
const REQUESTS = 'administrationMaterialRequest.view';
const P = 'administration.stockIssues';
const STOCK = 'administration.stockAdjustments';
/** What any request is called by. */
const ANY = 'administration.purchaseRequests';

const profile = (userId: string, name: string, en: string) =>
  [
    directoryKey(userId),
    {
      userId,
      displayName: { ar: name, en },
      avatarFileId: null,
      jobTitle: null,
      department: null,
      branch: null,
      active: true,
      workEmail: null,
    },
  ] as const;
/** The keeper and the manager as the platform's directory answers for them. */
const PEOPLE = [
  profile('u-keeper', 'سامي ناصر', 'Samy Nasser'),
  profile('u-manager', 'كريم فؤاد', 'Karim Fouad'),
];

const render = (
  issue: Detail | null = issuePosted(),
  keys: string[] = [VIEW],
  {
    failure,
    rereading = false,
  }: {
    /** What the last read of the record met, over the one held: a re-read that came to nothing. */
    failure?: Error;
    rereading?: boolean;
  } = {},
): string => {
  state.asked = false;
  page.buttons = [];
  const key = stockIssueKey('si-1');
  return renderScreen({
    element: <StockIssueDetailPage />,
    route: '/administration/stock-issues/:id',
    path: '/administration/stock-issues/si-1',
    keys,
    seed: [...(issue === null ? [] : [[key, issue] as const]), ...PEOPLE],
    fetching: rereading ? [key] : [],
    failing: issue === null || failure !== undefined ? [key] : [],
    failure: failure ?? new Error('boom'),
  });
};

const press = (by: string, value: string): void => {
  const button = page.buttons.find((props) => props[by] === value);
  if (button === undefined) throw new Error(`no button «${value}»`);
  (button.onClick as () => void)();
};

/** The `<dd>` under the `<dt>` that says `label`, as markup. */
const factMarkup = (html: string, label: string): string => {
  const at = html.indexOf(`>${label}</dt>`);
  expect(at, label).toBeGreaterThan(-1);
  return /<dd\b[^>]*>([\s\S]*?)<\/dd>/u.exec(html.slice(at))?.[1] ?? '';
};
const fact = (html: string, label: string): string => text(factMarkup(html, label));
/** How it ended, as label and value. */
const stamps = (html: string): [string, string][] =>
  [
    ...(html.split('data-issue-stamps')[1]?.split('</dl>')[0] ?? '').matchAll(
      /<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gu,
    ),
  ].map((m) => [text(m[1] ?? ''), text(m[2] ?? '')]);
const actsIn = (html: string): string[] =>
  [...html.matchAll(/<button[^>]*data-issue-act="([a-zA-Z]+)"[^>]*>/gu)].map(
    (m) => `${m[1] as string}:${m[0].includes('disabled=""') ? 'off' : 'on'}`,
  );
/** The reasons said in words, in order. */
const reasonsIn = (html: string): string[] =>
  [...html.matchAll(/data-act-reason=""[^>]*>([^<]*)</gu)].map((m) => m[1] ?? '');
/** What is said in amber above a draft: which note, its words, and the issue it opens. */
const notesIn = (html: string): { of: string; words: string; opens: string | null }[] =>
  [...html.matchAll(/<p role="note" data-issue-note="([a-zA-Z]+)"[^>]*>([\s\S]*?)<\/p>/gu)].map(
    ([, of = '', inner = '']) => ({
      of,
      words: text(inner),
      opens: /href="([^"]*)"/u.exec(inner)?.[1] ?? null,
    }),
  );
const headerOf = (html: string): string => html.slice(0, html.indexOf('<h3'));
const s = (key: string): string => ar(`${STOCK}.fields.${key}`);
const f = (key: string): string => ar(`${P}.fields.${key}`);
const title = (html: string): string => text(/<h1[^>]*>([\s\S]*?)<\/h1>/u.exec(html)?.[1] ?? '');

beforeEach(() => {
  state.open = null;
  vi.clearAllMocks();
});

describe('the issue’s record', () => {
  it('is titled with its number, under the register, its status beside it', () => {
    const html = render();
    expect(title(html)).toBe('ISS-2027-000001');
    for (const to of ['/administration', '/administration/stock-issues'])
      expect(html, to).toContain(`href="${to}"`);
    expect(title(render(issueDraft()))).toBe(ar(`${STOCK}.unnumbered`));
    expect(title(render(issueCancelled()))).toBe(ar(`${STOCK}.noNumber`));
    for (const status of ADMINISTRATION_POSTING_STATUSES) {
      expect(headerOf(render(issuePosted({ status }))), status).toContain(
        renderToStaticMarkup(
          <StatusBadge
            tone={STOCK_ADJUSTMENT_STATUS_TONE[status]}
            label={ar(`administration.postingStatus.${status}`)}
          />,
        ),
      );
    }
  });

  it('is mounted afresh for each issue, and stays within a phone', () => {
    expect(SOURCE).toContain('return <StockIssueRecord key={id} id={id} />;');
    expect(SOURCE).toContain('<div className="grid grid-cols-1 gap-4 lg:grid-cols-3">');
  });

  it('says in the shared panel that it could not be read, with a retry, or is out of reach', async () => {
    const read = vi.mocked(issuesApi.getStockIssue);
    read.mockResolvedValue(issuePosted());
    expect(render(null)).toContain(ar('common.retry'));
    vi.mocked(RecordErrorState).mock.lastCall?.[0].onRetry();
    await vi.waitFor(() => expect(read).toHaveBeenCalledWith('si-1'));
    expect(render(null)).not.toContain('<h1');
    for (const status of [403, 404]) {
      const gone = render(issuePosted(), [VIEW], { failure: new ApiError('X', 'x', status) });
      expect(gone, String(status)).not.toContain('<h1');
      expect(gone, String(status)).toContain(ar('common.retry'));
    }
    const missing = new ApiError(ErrorCodes.NOT_FOUND, 'x', 404);
    expect(withBranchChosen(() => render(null, [VIEW], { failure: missing }))).toContain(
      `${errorMessage(missing, 'ar')} ${ar('administration.refusals.otherBranch')}`,
    );
  });

  it('stays through a re-read that failed, and says so above itself with a retry', async () => {
    const reread = vi.mocked(issuesApi.getStockIssue);
    reread.mockResolvedValue(issuePosted());
    const html = render(issuePosted(), [VIEW], {
      failure: new ApiError(ErrorCodes.INTERNAL, 'x', 503),
    });
    expect(title(html)).toBe('ISS-2027-000001');
    expect(html).toMatch(/<div role="alert" data-issue-unread=""/u);
    expect(html).toContain(ar(`${P}.unread`));
    press('children', ar('common.retry'));
    await vi.waitFor(() => expect(reread).toHaveBeenCalledWith('si-1'));
    // Pressed, it shows that it is reading until that answers.
    for (const rereading of [false, true]) {
      render(issuePosted(), [VIEW], { failure: new Error('boom'), rereading });
      expect(page.buttons.find((one) => one.children === ar('common.retry'))?.loading).toBe(
        rereading,
      );
    }
    expect(render()).not.toContain('data-issue-unread');
  });
});

describe('its acts', () => {
  it('are what the server listed and the page has a button for, and none on one that ended', () => {
    expect(actsIn(render(issueDraft(), [VIEW, CREATE]))).toEqual([
      'edit:on',
      'post:on',
      'cancel:on',
    ]);
    // What moves the stock is the one that stands out.
    for (const [act, variant] of [
      ['edit', 'secondary'],
      ['post', 'primary'],
      ['cancel', 'secondary'],
    ]) {
      expect(page.buttons.find((props) => props['data-issue-act'] === act)).toMatchObject({
        variant,
        children: ar(`${P}.acts.${act}`),
      });
    }
    // The server's list decides, whatever the reader's keys and the status say; and no return is begun by
    // who may not read one (below).
    for (const ended of [issuePosted(), issueCancelled(), issueDraft({ availableActions: [] })])
      expect(actsIn(render(ended, [VIEW, CREATE])), ended.status).toEqual([]);
  });

  it('say in words, once, why the server holds one, and none that is free', () => {
    const why = ar(`${P}.reasons.outOfReach`);
    const held = render(issueDraft({ availableActions: [act('cancel', CREATE, 'outOfReach')] }), [
      VIEW,
      CREATE,
    ]);
    expect(actsIn(held)).toEqual(['cancel:off']);
    expect(reasonsIn(headerOf(held))).toEqual([why]);
    expect(held).toContain(`title="${why}"`);
    expect(reasonsIn(render(issueDraft(), [VIEW, CREATE]))).toEqual([]);
    // Once its request takes no issue the cancel is what it is left with, and the others say why, once.
    const ended = ['edit', 'post'].map((key) => act(key, CREATE, 'notIssuable'));
    const left = render(
      issueDraft({ issuable: false, availableActions: [...ended, act('cancel', CREATE)] }),
      [VIEW, CREATE],
    );
    expect(actsIn(left)).toEqual(['edit:off', 'post:off', 'cancel:on']);
    expect(reasonsIn(headerOf(left))).toEqual([ar(`${P}.reasons.notIssuable`)]);
  });

  it('open the draft’s editor by the edit, and no dialog (P6.W3b)', () => {
    render(issueDraft(), [VIEW, CREATE]);
    press('data-issue-act', 'edit');
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith('/administration/stock-issues/si-1/edit');
    expect(state.open).toBeNull();
    expect(render(issueDraft(), [VIEW, CREATE])).not.toContain('role="dialog"');
  });

  it('open the form of a stock return on a posted one, for who reads returns too (P6.W4b)', () => {
    const TAKES_BACK = ['administrationStockReturn.view', 'administrationStockReturn.create'];
    expect(actsIn(render(issuePosted(), [VIEW, ...TAKES_BACK]))).toEqual(['return:on']);
    expect(page.buttons.find((props) => props['data-issue-act'] === 'return')).toMatchObject({
      variant: 'secondary',
      children: ar(`${P}.acts.return`),
    });
    press('data-issue-act', 'return');
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith(
      '/administration/stock-returns/new?stockIssueId=si-1',
    );
    expect(state.open).toBeNull();
    // The form asks for both keys, so one who may only write meets no button that leads to a closed page.
    expect(actsIn(render(issuePosted(), [VIEW, 'administrationStockReturn.create']))).toEqual([]);
    // Once all of it came back, or while it is a draft, the server lists none.
    for (const none of [issuePosted({ availableActions: [] }), issueDraft()])
      expect(actsIn(render(none, [VIEW, ...TAKES_BACK])).join()).not.toContain('return');
    // Held, it says why under the buttons, as any act.
    const held = render(
      issuePosted({
        availableActions: [act('return', 'administrationStockReturn.create', 'outOfReach')],
      }),
      [VIEW, ...TAKES_BACK],
    );
    expect(actsIn(held)).toEqual(['return:off']);
    expect(reasonsIn(headerOf(held))).toEqual([ar(`${P}.reasons.outOfReach`)]);
  });

  it('open each its own dialog over the live record, and close only the one that was answered', () => {
    const issue = issueDraft({ version: 7 });
    for (const [key, dialog, other] of [
      ['post', PostStockIssueDialog, CancelStockIssueDialog],
      ['cancel', CancelStockIssueDialog, PostStockIssueDialog],
    ] as const) {
      state.open = null;
      render(issue, [VIEW, CREATE]);
      expect(vi.mocked(dialog).mock.lastCall?.[0], key).toMatchObject({ open: false, issue });
      press('data-issue-act', key);
      expect(state.open).toBe(key);
      expect(render(issue, [VIEW, CREATE]), key).toContain('role="dialog"');
      expect(vi.mocked(dialog).mock.lastCall?.[0], key).toMatchObject({ open: true, issue });
      expect(vi.mocked(other).mock.lastCall?.[0].open, key).toBe(false);
      const close = vi.mocked(dialog).mock.lastCall?.[0].onClose;
      close?.();
      expect(state.open, key).toBeNull();
      // An answer that comes once it was closed leaves alone the one opened since.
      state.open = 'another';
      close?.();
      expect(state.open, key).toBe('another');
    }
  });

  it('are told how the record was last read: failed, being read, or waiting for the connection', () => {
    const told = (): unknown[] =>
      [PostStockIssueDialog, CancelStockIssueDialog].map((dialog) => {
        const { unread, rereading } = vi.mocked(dialog).mock.lastCall?.[0] ?? {};
        return { unread, rereading };
      });
    const both = (unread: boolean, rereading: boolean): unknown[] => [
      { unread, rereading },
      { unread, rereading },
    ];
    render(issueDraft());
    expect(told()).toEqual(both(false, false));
    render(issueDraft(), [VIEW], { failure: new ApiError(ErrorCodes.INTERNAL, 'x', 503) });
    expect(told()).toEqual(both(true, false));
    render(issueDraft(), [VIEW], { rereading: true });
    expect(told()).toEqual(both(false, true));
    // The connection dropped with the answer: the re-read is held until it is back, and read nothing.
    vi.mocked(useStockIssue).mockReturnValueOnce({
      data: issueDraft(),
      isPending: false,
      isFetching: false,
      isPaused: true,
      error: null,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useStockIssue>);
    render(issueDraft());
    expect(told()).toEqual(both(false, true));
  });
});

describe('what a draft says above its cards', () => {
  it('is nothing at all while nothing is wrong, whatever its reader may do', () => {
    for (const keys of [[VIEW], [VIEW, CREATE], [VIEW, REQUESTS]])
      expect(notesIn(render(issueDraft(), keys)), String(keys)).toEqual([]);
  });

  it('is first of all that nothing is issued on its request any more, then its other drafts', () => {
    const on = formatYmd('2027-01-08', 'ar');
    const open = ar(`${P}.notes.open`);
    const html = render(
      issueDraft({
        issuable: false,
        otherDrafts: [
          { id: 'si-7', writtenBy: { ar: 'هبة سالم', en: 'Heba Salem' }, day: '2027-01-08' },
          { id: 'si-8', writtenBy: null, day: '2027-01-08' },
        ],
      }),
    );
    const other = { name: isolatedLabel('هبة سالم'), day: on };
    expect(notesIn(html)).toEqual([
      { of: 'requestEnded', words: ar(`${P}.notes.requestEnded`), opens: null },
      {
        of: 'otherDraft',
        words: `${ar(`${P}.notes.otherDraft`, other)} ${open}`,
        opens: '/administration/stock-issues/si-7',
      },
      {
        of: 'otherDraft',
        words: `${ar(`${P}.notes.otherDraftOf`, { day: on })} ${open}`,
        opens: '/administration/stock-issues/si-8',
      },
    ]);
    expect(html.indexOf('data-issue-note')).toBeLessThan(html.indexOf('<h3'));
    // Nothing is typed on a record, so its links stay in the same tab.
    expect(html.match(/<a (?=[^>]*stock-issues\/si-[78]")[^>]*>/gu)?.join('')).not.toContain(
      'target=',
    );
  });

  it('is said of a draft alone', () => {
    const said = {
      issuable: false,
      otherDrafts: [{ id: 'x', writtenBy: null, day: '2027-01-08' }],
    };
    for (const ended of [issuePosted(said), issueCancelled(said)])
      expect(notesIn(render(ended)), ended.status).toEqual([]);
  });
});

describe('what it says of the issue', () => {
  it('is its request, who asked, its store, who takes the goods, who wrote it and the notes', () => {
    const html = render();
    expect(fact(html, f('request'))).toBe('MR-2027-000001');
    // The department whose consumption it is, and the recipient's own, each named as such.
    expect(fact(html, f('department'))).toBe('خدمة العملاء');
    expect(fact(html, f('recipientDepartment'))).toBe('الحسابات');
    expect(fact(html, s('warehouse'))).toBe('مخزن القاهرة الرئيسي');
    expect(html).toContain('<span dir="ltr">CAI-01</span>');
    expect(fact(html, s('branch'))).toBe('فرع القاهرة');
    expect(factMarkup(html, f('recipient'))).toBe('<span dir="auto">سمير عادل</span>');
    expect(fact(html, ar(`${ANY}.fields.employeeCode`))).toBe('9910052');
    expect(fact(html, ar(`${ANY}.fields.jobTitle`))).toBe('أخصائي خدمة عملاء');
    expect(fact(html, ar('administration.goodsReceipts.fields.writtenBy'))).toBe('سامي ناصر');
    expect(fact(html, s('createdAt'))).toBe(formatDate('2027-01-09T08:00:00.000Z', 'ar'));
    expect(fact(html, s('notes'))).toBe('يُسلَّم في مكتب الاستقبال');
  });

  it('is a dash for each thing it does not know', () => {
    const bare = render(
      issueDraft({
        departmentName: null,
        notes: null,
        createdByUserId: 'u-gone',
        recipient: {
          employeeCode: '9910052',
          jobTitle: null,
          departmentId: null,
          departmentName: null,
        },
      }),
    );
    for (const label of [
      f('department'),
      f('recipientDepartment'),
      ar(`${ANY}.fields.jobTitle`),
      ar('administration.goodsReceipts.fields.writtenBy'),
      s('notes'),
    ])
      expect(fact(bare, label), label).toBe('—');
  });

  it('opens the request for whoever may read requests, and names it to everyone else', () => {
    expect(factMarkup(render(issueDraft(), [VIEW, REQUESTS]), f('request'))).toContain(
      'href="/administration/material-requests/mr-1"',
    );
    const named = factMarkup(render(issueDraft(), [VIEW, CREATE]), f('request'));
    expect(named).not.toContain('<a');
    expect(text(named)).toBe('MR-2027-000001');
  });

  it('is how it ended, by whom, and nothing of an end it has not reached', () => {
    expect(stamps(render())).toEqual([
      [s('postedAt'), formatDate(issuePosted().postedAt ?? '', 'ar')],
      [ar('administration.openingBalances.fields.postedBy'), 'كريم فؤاد'],
    ]);
    expect(stamps(render(issueCancelled()))).toEqual([
      [s('cancelledAt'), formatDate('2027-01-11T10:00:00.000Z', 'ar')],
      [ar(`${ANY}.fields.cancelledBy`), 'كريم فؤاد'],
    ]);
    expect(stamps(render(issueCancelled({ cancelledByUserId: 'u-gone' })))[1]?.[1]).toBe('—');
    expect(render(issueDraft())).not.toContain('data-issue-stamps');
  });
});

describe('what came back of it (P6.W4a)', () => {
  const TITLE = ar(`${P}.returns.title`);

  it('is a card after its lines, each return by its number, its day and whether some of it is damaged', () => {
    const html = render(
      issuePosted({
        returns: [
          issueReturn({ number: 'RTN-2027-000009', hasDamaged: true }),
          issueReturn({ opens: false, id: null }),
        ],
      }),
    );
    const at = html.indexOf(`>${TITLE}<`);
    expect(at).toBeGreaterThan(html.indexOf('ITM-00001'));
    const card = html.slice(at);
    expect(card.match(/RTN-2027-\d+(?=<)/gu)).toEqual(['RTN-2027-000009', 'RTN-2027-000001']);
    expect(card.split(ar('administration.stockReturns.hasDamaged'))).toHaveLength(2);
    expect(card).toContain('href="/administration/stock-returns/');
  });

  it('is no card at all before something came back', () => {
    for (const issue of [issueDraft(), issuePosted(), issueCancelled()])
      expect(render(issue), issue.status).not.toContain(TITLE);
  });
});

describe('its lines', () => {
  const GIVEN = ['itemCode', 'item', 'unit', 'qty'].map((key) => ar(`${STOCK}.lines.${key}`));
  const LEFT = ar('administration.materialRequests.lines.left');
  const ON_HAND = ar('administration.stock.columns.onHand');
  const RETURNED = ar('administration.goodsReceipts.lines.returned');
  const NOTES = ar(`${STOCK}.lines.notes`);
  const n = (qty: number): string => formatNumber(qty, 'ar');
  const cells = (html: string, itemCode: string): string[] => rowOf(html, itemCode).map(text);
  /** What is said under a line's figure, in amber. */
  const marksIn = (html: string): string[] =>
    [...html.matchAll(/<span role="note" data-issue-mark=""[^>]*>([^<]*)</gu)].map(
      (m) => m[1] ?? '',
    );

  it('say what is given of each, what is left of it and what the store holds, on a draft', () => {
    const html = render(issueDraft());
    expect(headings(html)).toEqual([...GIVEN, LEFT, ON_HAND, NOTES]);
    expect(cells(html, 'ITM-00001')).toEqual([
      'ITM-00001',
      'ورق تصوير',
      'رزمة',
      n(3),
      n(5),
      n(40),
      '—',
    ]);
    expect(cells(html, 'ITM-00002').slice(3)).toEqual([n(2), n(5), n(12), 'للدور الثاني']);
    expect(render(issueDraft({ lines: [] }))).toContain(ar(`${P}.noLines`));
  });

  it('say nothing of what the store holds to whoever is not told it, and a dash of a line it is not known of', () => {
    const untold = [issueLine({ onHandQty: null })];
    expect(headings(render(issueDraft({ lines: untold })))).toEqual([...GIVEN, LEFT, NOTES]);
    const half = [issueLine(), issueLine({ lineId: 'il-3', itemCode: 'ITM-3', onHandQty: null })];
    expect(cells(render(issueDraft({ lines: half })), 'ITM-3')[5]).toBe('—');
    const unknown = [issueLine(), issueLine({ lineId: 'il-3', itemCode: 'ITM-3', leftQty: null })];
    expect(cells(render(issueDraft({ lines: unknown })), 'ITM-3')[4]).toBe('—');
  });

  it('say neither once it has ended, and what came back of each once something did', () => {
    for (const ended of [issuePosted(), issueCancelled()])
      expect(headings(render(ended)), ended.status).toEqual([...GIVEN, NOTES]);
    const back = render(
      issuePosted({
        lines: issuePosted().lines.map((line, i) => ({ ...line, returnedQty: i === 0 ? 1 : 0 })),
      }),
    );
    expect(headings(back)).toEqual([...GIVEN, RETURNED, NOTES]);
    expect([cells(back, 'ITM-00001')[4], cells(back, 'ITM-00002')[4]]).toEqual([n(1), n(0)]);
  });

  it('are marked with what its posting would be refused for, each under the figure that says it', () => {
    const lines = [
      issueLine({ qty: 6, leftQty: 5, onHandQty: 4 }),
      issueLine({
        lineId: 'il-2',
        itemId: 'i-2',
        itemCode: 'ITM-2',
        qty: 1,
        leftQty: 0,
        onHandQty: 0,
      }),
      issueLine({ lineId: 'il-3', itemId: 'i-3', itemCode: 'ITM-3' }),
    ];
    const html = render(issueDraft({ lines }));
    const over = ar(`${P}.lines.overLeft`, { qty: n(5) });
    const short = ar(`${STOCK}.lines.short`, { qty: n(4) });
    expect(cells(html, 'ITM-00001').slice(4, 6)).toEqual([`${n(5)}${over}`, `${n(4)}${short}`]);
    expect(cells(html, 'ITM-2').slice(4, 6)).toEqual([
      `${n(0)}${ar(`${P}.lines.leftNone`)}`,
      `${n(0)}${ar(`${STOCK}.lines.shortNone`)}`,
    ]);
    expect(marksIn(html)).toHaveLength(4);
    // Once its request takes no issue the note above says it once; what the store lacks is said still.
    expect(marksIn(render(issueDraft({ lines, issuable: false })))).toEqual([
      short,
      ar(`${STOCK}.lines.shortNone`),
    ]);
    expect(marksIn(render(issueDraft()))).toEqual([]);
  });

  it('say under its unit what an item is counted in since the request was written', () => {
    const now = { unitId: 'u-case', unitName: { ar: 'كرتونة', en: 'Case' } };
    const html = render(
      issueDraft({
        lines: [
          issueLine({ unitNow: now }),
          issueLine({ lineId: 'il-2', unitNow: { ...now, unitName: null } }),
        ],
      }),
    );
    expect([...html.matchAll(/data-issue-unit="">([^<]*)</gu)].map(([, words]) => words)).toEqual([
      ar(`${P}.lines.unitNow`, { unit: isolatedLabel('كرتونة') }),
      ar(`${P}.lines.unitChanged`),
    ]);
  });
});
