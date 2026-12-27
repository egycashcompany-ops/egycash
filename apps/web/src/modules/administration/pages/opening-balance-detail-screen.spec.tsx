// One opening balance's record, proven against what it renders (P5 plan §9.4; P5.W2): its number, or the
// words of one without, as the title under the stock and the register; the acts the server listed, a held
// posting with the plan's sentence under it, and none on one that ended; its store, the day counted, everyone
// who prepared it and how it ended; its files; and its lines, with a cost for whoever the record shows costs
// to and no column for anyone else. A record outlives a re-read that failed, says so with a retry, and goes
// once one is refused.
//
// The suite runs in node with no DOM, so nothing is pressed in a page. React's `useState` is replaced
// by one that keeps which dialog is open in `state.open`, and the buttons, the dialogs and the way out of
// the page are watched: a case runs what a press would run, and draws the page again over what it left.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as QueriesModule from '../api/opening-balances-queries';
import type * as FilesModule from '../components/DocumentAttachments';
import type * as DialogsModule from '../components/OpeningBalanceActionDialogs';
import type * as ErrorModule from '../components/RecordErrorState';
import {
  ADMINISTRATION_EVIDENCE_MAX_MB,
  ADMINISTRATION_EVIDENCE_MIMES,
  ADMINISTRATION_OPENING_BALANCE_ACTIONS,
  ADMINISTRATION_POSTING_STATUSES,
  ErrorCodes,
  type AdministrationOpeningBalanceDetailDto,
} from '@ecms/contracts';
import { directoryKey } from '../../../platform/directory';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatDate, formatMoney, formatNumber } from '../../../shared/lib/format';
import { StatusBadge } from '../../../shared/ui/Badge';
import { toast } from '../../../shared/ui/toast/toast-store';
import { openingBalanceKey } from '../api/administration-keys';
import * as openingsApi from '../api/opening-balances-api';
import { useOpeningBalance } from '../api/opening-balances-queries';
import { DocumentAttachments, isolatedLabel } from '../components/DocumentAttachments';
import {
  CancelOpeningBalanceDialog,
  PostOpeningBalanceDialog,
} from '../components/OpeningBalanceActionDialogs';
import { RecordErrorState } from '../components/RecordErrorState';
import { formatYmd } from '../lib/purchase-request-view';
import { STOCK_ADJUSTMENT_STATUS_TONE } from '../lib/stock-adjustment-view';
import { act } from '../purchase-request-fixtures';
import { ar, headings, renderScreen, rowOf, text, withBranchChosen } from '../screen-fixtures';
import {
  evidenceFile,
  openingCancelled,
  openingDraft,
  openingLine,
  openingPosted,
} from '../stock-fixtures';
import { OpeningBalanceDetailPage } from './OpeningBalanceDetailPage';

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
  navigate: vi.fn<(to: string) => void>(),
  /** The buttons as the last drawing drew them. */
  buttons: [] as Record<string, unknown>[],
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
vi.mock('../components/OpeningBalanceActionDialogs', async (importOriginal) => {
  const actual = await importOriginal<typeof DialogsModule>();
  return {
    ...actual,
    PostOpeningBalanceDialog: vi.fn(actual.PostOpeningBalanceDialog),
    CancelOpeningBalanceDialog: vi.fn(actual.CancelOpeningBalanceDialog),
  };
});
vi.mock('../components/DocumentAttachments', async (importOriginal) => {
  const actual = await importOriginal<typeof FilesModule>();
  return { ...actual, DocumentAttachments: vi.fn(actual.DocumentAttachments) };
});
vi.mock('../components/RecordErrorState', async (importOriginal) => {
  const actual = await importOriginal<typeof ErrorModule>();
  return { ...actual, RecordErrorState: vi.fn(actual.RecordErrorState) };
});
vi.mock('../api/opening-balances-api', async (importOriginal) => ({
  ...(await importOriginal<typeof openingsApi>()),
  getOpeningBalance: vi.fn(),
  fetchOpeningBalanceAttachment: vi.fn(),
  addOpeningBalanceAttachment: vi.fn(),
  removeOpeningBalanceAttachment: vi.fn(),
}));
vi.mock('../api/opening-balances-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof QueriesModule>();
  return { ...actual, useOpeningBalance: vi.fn(actual.useOpeningBalance) };
});

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'OpeningBalanceDetailPage.tsx'), 'utf8');

type Detail = AdministrationOpeningBalanceDetailDto;

const VIEW = 'administrationStock.view';
const OPEN = 'administrationStock.openBalance';
const P = 'administration.openingBalances';
const STOCK = 'administration.stockAdjustments';

/** The manager as the platform's directory answers for them. */
const MANAGER = [
  directoryKey('u-manager'),
  {
    userId: 'u-manager',
    displayName: { ar: 'كريم فؤاد', en: 'Karim Fouad' },
    avatarFileId: null,
    jobTitle: null,
    department: null,
    branch: null,
    active: true,
    workEmail: null,
  },
] as const;

const render = (
  opening: Detail | null = openingPosted(),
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
  const key = openingBalanceKey('ob-1');
  return renderScreen({
    element: <OpeningBalanceDetailPage />,
    route: '/administration/stock/opening-balances/:id',
    path: '/administration/stock/opening-balances/ob-1',
    keys,
    seed: [...(opening === null ? [] : [[key, opening] as const]), MANAGER],
    fetching: rereading ? [key] : [],
    failing: opening === null || failure !== undefined ? [key] : [],
    failure: failure ?? new Error('boom'),
  });
};

const press = (by: string, value: string): void => {
  const button = page.buttons.find((props) => props[by] === value);
  if (button === undefined) throw new Error(`no button «${value}»`);
  (button.onClick as () => void)();
};

/** The `<dd>` under the `<dt>` that says `label`. */
const fact = (html: string, label: string): string => {
  const at = html.indexOf(`>${label}</dt>`);
  expect(at, label).toBeGreaterThan(-1);
  return text(/<dd\b[^>]*>([\s\S]*?)<\/dd>/u.exec(html.slice(at))?.[1] ?? '');
};
/** How it ended, as label and value. */
const stamps = (html: string): [string, string][] =>
  [
    ...(html.split('data-opening-stamps')[1]?.split('</dl>')[0] ?? '').matchAll(
      /<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gu,
    ),
  ].map((m) => [text(m[1] ?? ''), text(m[2] ?? '')]);
const actsIn = (html: string): string[] =>
  [...html.matchAll(/<button[^>]*data-opening-act="([a-zA-Z]+)"[^>]*>/gu)].map(
    (m) => `${m[1] as string}:${m[0].includes('disabled=""') ? 'off' : 'on'}`,
  );
/** The reasons said in words, in order. */
const reasonsIn = (html: string): string[] =>
  [...html.matchAll(/data-act-reason=""[^>]*>([^<]*)</gu)].map((m) => m[1] ?? '');
const headerOf = (html: string): string => html.slice(0, html.indexOf('<h3'));
const s = (key: string): string => ar(`${STOCK}.fields.${key}`);
const title = (html: string): string => text(/<h1[^>]*>([\s\S]*?)<\/h1>/u.exec(html)?.[1] ?? '');

beforeEach(() => {
  state.open = null;
  vi.clearAllMocks();
});

describe('the opening’s record', () => {
  it('is titled with its number, under the stock and the register, its status beside it', () => {
    const html = render();
    expect(title(html)).toBe('OB-2026-000001');
    for (const to of [
      '/administration',
      '/administration/stock',
      '/administration/stock/opening-balances',
    ]) {
      expect(html, to).toContain(`href="${to}"`);
    }
    expect(title(render(openingDraft()))).toBe(ar(`${STOCK}.unnumbered`));
    expect(title(render(openingCancelled()))).toBe(ar(`${STOCK}.noNumber`));
    for (const status of ADMINISTRATION_POSTING_STATUSES) {
      expect(headerOf(render(openingPosted({ status }))), status).toContain(
        renderToStaticMarkup(
          <StatusBadge
            tone={STOCK_ADJUSTMENT_STATUS_TONE[status]}
            label={ar(`administration.postingStatus.${status}`)}
          />,
        ),
      );
    }
  });

  it('is mounted afresh for each opening, and stays within a phone', () => {
    expect(SOURCE).toContain('return <OpeningBalanceRecord key={id} id={id} />;');
    expect(SOURCE).toContain('<div className="grid grid-cols-1 gap-4 lg:grid-cols-3">');
  });

  it('says in the shared panel that it could not be read, with a retry, or is out of reach', async () => {
    const read = vi.mocked(openingsApi.getOpeningBalance);
    read.mockResolvedValue(openingPosted());
    expect(render(null)).toContain(ar('common.retry'));
    vi.mocked(RecordErrorState).mock.lastCall?.[0].onRetry();
    await vi.waitFor(() => expect(read).toHaveBeenCalledWith('ob-1'));
    expect(render(null)).not.toContain('<h1');
    for (const status of [403, 404]) {
      const gone = render(openingPosted(), [VIEW], { failure: new ApiError('X', 'x', status) });
      expect(gone, String(status)).not.toContain('<h1');
      expect(gone, String(status)).toContain(ar('common.retry'));
    }
    const missing = new ApiError(ErrorCodes.NOT_FOUND, 'x', 404);
    expect(withBranchChosen(() => render(null, [VIEW], { failure: missing }))).toContain(
      `${errorMessage(missing, 'ar')} ${ar('administration.refusals.otherBranch')}`,
    );
  });

  it('stays through a re-read that failed, and says so above itself with a retry', async () => {
    const reread = vi.mocked(openingsApi.getOpeningBalance);
    reread.mockResolvedValue(openingPosted());
    const html = render(openingPosted(), [VIEW], {
      failure: new ApiError(ErrorCodes.INTERNAL, 'x', 503),
    });
    expect(title(html)).toBe('OB-2026-000001');
    expect(html).toMatch(/<div role="alert" data-opening-unread=""/u);
    expect(html).toContain(ar(`${P}.unread`));
    press('children', ar('common.retry'));
    await vi.waitFor(() => expect(reread).toHaveBeenCalledWith('ob-1'));
    // Pressed, it shows that it is reading until that answers.
    for (const rereading of [false, true]) {
      render(openingPosted(), [VIEW], { failure: new Error('boom'), rereading });
      expect(page.buttons.find((one) => one.children === ar('common.retry'))?.loading).toBe(
        rereading,
      );
    }
    expect(render()).not.toContain('data-opening-unread');
  });
});

describe('its acts', () => {
  const ALL = ADMINISTRATION_OPENING_BALANCE_ACTIONS.map((key) => act(key, OPEN));
  const DIALOGS = { post: PostOpeningBalanceDialog, cancel: CancelOpeningBalanceDialog } as const;

  it('are those the server listed, and none on one that was posted or cancelled', () => {
    expect(actsIn(render(openingDraft(), [VIEW, OPEN]))).toEqual([
      'edit:on',
      'post:on',
      'cancel:on',
    ]);
    const look = (key: string): unknown =>
      page.buttons.find((props) => props['data-opening-act'] === key)?.variant;
    expect(['edit', 'post', 'cancel'].map(look)).toEqual(['secondary', 'primary', 'secondary']);
    // The server's list decides, whatever the reader's keys and the status say.
    for (const ended of [
      openingPosted(),
      openingCancelled(),
      openingDraft({ availableActions: [] }),
    ])
      expect(actsIn(render(ended, [VIEW, OPEN])), ended.status).toEqual([]);
  });

  it('open the edit on a page of its own, and no dialog', () => {
    render(openingDraft(), [VIEW, OPEN]);
    press('data-opening-act', 'edit');
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith(
      '/administration/stock/opening-balances/ob-1/edit',
    );
    expect(state.open).toBeNull();
  });

  it('hold the posting from whoever wrote it, and say in words that somebody else posts it', () => {
    const why = ar(`${P}.reasons.separationOfDuties`);
    const html = render(
      openingDraft({
        availableActions: [
          act('edit', OPEN),
          act('post', OPEN, 'separationOfDuties'),
          act('cancel', OPEN),
        ],
      }),
      [VIEW, OPEN],
    );
    expect(actsIn(html)).toEqual(['edit:on', 'post:off', 'cancel:on']);
    expect(reasonsIn(headerOf(html))).toEqual([why]);
    expect(html).toContain(`title="${why}"`);
    // The plan's own sentence (§9.4).
    expect(why).toBe('من يكتب الرصيد الافتتاحي أو يعدّله لا يرحّله — يرحّله شخص آخر.');
    // One reason said once, however many acts it holds.
    const held = render(
      openingDraft({
        availableActions: ADMINISTRATION_OPENING_BALANCE_ACTIONS.map((key) =>
          act(key, OPEN, 'outOfReach'),
        ),
      }),
      [VIEW, OPEN],
    );
    expect(reasonsIn(held)).toEqual([ar(`${P}.reasons.outOfReach`)]);
    expect(reasonsIn(render(openingDraft(), [VIEW, OPEN]))).toEqual([]);
  });

  it('open their dialog on the live record, and close it alone', () => {
    const opening = openingDraft({ availableActions: ALL });
    for (const [key, Dialog] of Object.entries(DIALOGS)) {
      const dialog = vi.mocked(Dialog);
      render(opening);
      expect(dialog.mock.lastCall?.[0].open, key).toBe(false);
      press('data-opening-act', key);
      expect(render(opening), key).toContain('role="dialog"');
      expect(dialog.mock.lastCall?.[0], key).toMatchObject({ open: true, opening });
      const close = dialog.mock.lastCall?.[0].onClose;
      close?.();
      expect(state.open, key).toBeNull();
      // An answer that comes once it was closed leaves alone the one opened since.
      state.open = 'another';
      close?.();
      expect(state.open, key).toBe('another');
      state.open = null;
    }
  });

  it('are told how the record was last read: failed, being read, or waiting for the connection', () => {
    const told = (): unknown[] =>
      [...Object.values(DIALOGS), DocumentAttachments].map((watched) => {
        const { unread, rereading } = vi.mocked(watched as typeof PostOpeningBalanceDialog).mock
          .lastCall?.[0] ?? { unread: undefined, rereading: undefined };
        return { unread, rereading };
      });
    const all = (read: unknown): unknown[] => Array.from({ length: 3 }, () => read);
    render(openingDraft());
    expect(told()).toEqual(all({ unread: false, rereading: false }));
    render(openingDraft(), [VIEW], { failure: new ApiError(ErrorCodes.INTERNAL, 'x', 503) });
    expect(told()).toEqual(all({ unread: true, rereading: false }));
    render(openingDraft(), [VIEW], { rereading: true });
    expect(told()).toEqual(all({ unread: false, rereading: true }));
    // The connection dropped with the answer: the re-read is held until it is back, and read nothing.
    vi.mocked(useOpeningBalance).mockReturnValueOnce({
      data: openingDraft(),
      isPending: false,
      isFetching: false,
      isPaused: true,
      error: null,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useOpeningBalance>);
    render(openingDraft());
    expect(told()).toEqual(all({ unread: false, rereading: true }));
  });
});

describe('what it says of the opening', () => {
  it('is its store, the day counted, who prepared it and when, and the notes', () => {
    const html = render();
    expect(fact(html, s('warehouse'))).toBe('مخزن القاهرة الرئيسي');
    expect(html).toContain('<span dir="ltr">CAI-01</span>');
    expect(fact(html, s('branch'))).toBe('فرع القاهرة');
    expect(fact(html, ar(`${P}.fields.asOfDate`))).toBe(formatYmd('2026-12-15', 'ar'));
    expect(fact(html, ar(`${P}.fields.preparedBy`))).toBe(isolatedLabel('سامي ناصر'));
    expect(fact(html, s('createdAt'))).toBe(formatDate('2026-12-16T08:00:00.000Z', 'ar'));
    expect(fact(html, s('notes'))).toBe('جرد نهاية العام');
    expect(fact(render(openingDraft({ notes: null })), s('notes'))).toBe('—');
  });

  it('names everyone who wrote or edited it, and an account that is gone by a dash', () => {
    const html = render(
      openingDraft({
        preparedBy: [
          { userId: 'u-keeper', name: { ar: 'سامي ناصر', en: 'Samy Nasser' } },
          { userId: 'u-gone', name: null },
          { userId: 'u-editor', name: { ar: 'هبة سالم', en: 'Heba Salem' } },
        ],
      }),
    );
    expect(fact(html, ar(`${P}.fields.preparedBy`))).toBe(
      new Intl.ListFormat('ar', { type: 'conjunction' }).format(
        ['سامي ناصر', '—', 'هبة سالم'].map(isolatedLabel),
      ),
    );
  });

  it('is how it ended, by whom, and nothing of an end it has not reached', () => {
    expect(stamps(render())).toEqual([
      [s('postedAt'), formatDate(openingPosted().postedAt ?? '', 'ar')],
      [ar(`${P}.fields.postedBy`), 'كريم فؤاد'],
    ]);
    expect(stamps(render(openingCancelled({ cancelledByUserId: 'u-gone' })))).toEqual([
      [s('cancelledAt'), formatDate('2026-12-19T10:00:00.000Z', 'ar')],
      [ar('administration.purchaseRequests.fields.cancelledBy'), '—'],
    ]);
    expect(stamps(render(openingCancelled()))[1]?.[1]).toBe('كريم فؤاد');
    expect(render(openingDraft())).not.toContain('data-opening-stamps');
  });
});

describe('its lines', () => {
  const COLUMNS = ['itemCode', 'item', 'unit', 'qty', 'notes'].map((key) =>
    ar(`${STOCK}.lines.${key}`),
  );
  const COST = ar('administration.stock.movements.columns.unitCost');
  const cells = (html: string, itemCode: string): string[] => rowOf(html, itemCode).map(text);

  it('say what one of each cost, a dash where nobody typed it, to whoever the record shows costs', () => {
    const html = render();
    expect(headings(html)).toEqual([...COLUMNS.slice(0, 4), COST, ...COLUMNS.slice(4)]);
    expect(cells(html, 'ITM-00002')).toEqual([
      'ITM-00002',
      'أقلام جاف',
      'علبة',
      formatNumber(12, 'ar'),
      '—',
      'على الرف الأعلى',
    ]);
    const [reams] = openingPosted().lines;
    expect(cells(html, reams?.itemCode ?? '')[4]).toBe(formatMoney(180, 'EGP', 'ar'));
    // No page adds the costs up (OD-37 A): 40 at 180.
    expect(html).not.toContain(formatMoney(40 * 180, 'EGP', 'ar'));
    // Where nobody typed a single one, the column stays, and says so.
    const untyped = render(openingDraft({ lines: [openingLine({ unitCost: null })] }));
    expect(headings(untyped)).toContain(COST);
    expect(cells(untyped, reams?.itemCode ?? '')[4]).toBe('—');
  });

  it('have no cost and no column of it for anyone else, whatever the reader may write', () => {
    const hidden = {
      showsCosts: false,
      lines: openingPosted().lines.map((line) => ({ ...line, unitCost: null })),
    };
    for (const opening of [openingPosted(hidden), openingDraft(hidden)]) {
      const html = render(opening, [VIEW, OPEN]);
      expect(headings(html), opening.status).toEqual(COLUMNS);
      expect(html, opening.status).not.toContain(COST);
    }
  });

  it('say under its unit what an item is counted in since its quantity was written', () => {
    const now = { unitId: 'u-case', unitName: { ar: 'كرتونة', en: 'Case' } };
    const html = render(
      openingDraft({
        lines: [
          openingLine({ unitNow: now }),
          openingLine({
            lineId: 'ol-2',
            itemCode: 'ITM-00002',
            unitNow: { ...now, unitName: null },
          }),
        ],
      }),
    );
    const said = [...html.matchAll(/data-opening-unit="">([^<]*)</gu)].map(([, words]) => words);
    expect(said).toEqual([
      ar(`${P}.lines.unitNow`, { unit: isolatedLabel('كرتونة') }),
      ar(`${P}.refusals.unitChanged`),
    ]);
    expect(html).toMatch(/text-amber-700[^>]*data-opening-unit=""/u);
    expect(render()).not.toContain('data-opening-unit');
    expect(render(openingDraft({ lines: [] }))).toContain(ar(`${P}.noLines`));
  });
});

describe('its files', () => {
  const ADD = 'data-opening-files-add';
  const handed = () => {
    const props = vi.mocked(DocumentAttachments).mock.lastCall?.[0];
    if (props === undefined) throw new Error('no files card');
    return props;
  };

  it('stand on every record, and change only while the draft may be edited', () => {
    expect(render(openingDraft(), [VIEW, OPEN])).toContain(ADD);
    for (const opening of [
      openingPosted(),
      openingCancelled(),
      openingDraft({ availableActions: [act('post', OPEN), act('cancel', OPEN)] }),
    ]) {
      const html = render(opening, [VIEW, OPEN]);
      expect(html, opening.status).toContain('محضر الجرد الموقع');
      expect(html, opening.status).not.toContain(ADD);
    }
    expect(render(openingPosted({ attachments: [] }))).toContain(ar(`${P}.attachments.none`));
  });

  it('are the opening’s own: its words, what a file may be, and its calls', async () => {
    render(openingDraft(), [VIEW, OPEN]);
    const { of, name, takes, words, add, remove, load } = handed();
    expect(of).toBe('opening');
    // A draft has no number: a refusal told once the dialog is gone goes by its store.
    expect(name).toBe(isolatedLabel(openingDraft().warehouse.name.ar));
    expect(takes).toEqual({
      mimes: ADMINISTRATION_EVIDENCE_MIMES,
      maxMb: ADMINISTRATION_EVIDENCE_MAX_MB,
    });
    expect(words).toEqual({
      ...Object.fromEntries(
        ['none', 'full', 'labelHint', 'removeBody'].map((key) => [
          key,
          ar(`${P}.attachments.${key}`),
        ]),
      ),
      title: ar(`${STOCK}.attachments.title`),
      unconfirmed: ar(`${STOCK}.attachments.unconfirmed`),
      ...Object.fromEntries(
        ['stale', 'staleUnread', 'moved'].map((key) => [key, ar(`${P}.refusals.${key}`)]),
      ),
    });
    const file = new File(['x'], 'count.pdf', { type: 'application/pdf' });
    const added = { id: 'ob-1', file, label: 'محضر الجرد', version: 2 };
    await add.mutateAsync(added);
    expect(openingsApi.addOpeningBalanceAttachment).toHaveBeenCalledExactlyOnceWith(added);
    const removed = { id: 'ob-1', attachmentId: 'f-1', version: 2 };
    await remove.mutateAsync(removed);
    expect(openingsApi.removeOpeningBalanceAttachment).toHaveBeenCalledExactlyOnceWith(removed);
    void load('f-1');
    expect(openingsApi.fetchOpeningBalanceAttachment).toHaveBeenCalledExactlyOnceWith(
      'ob-1',
      'f-1',
    );
  });

  it('say on a 204 that the opening is out of reach, and read it again for a scan', async () => {
    const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
    const reread = vi.mocked(openingsApi.getOpeningBalance);
    reread.mockResolvedValue(openingDraft());
    render(openingDraft({ attachments: [evidenceFile({ scanStatus: 'pending' })] }), [VIEW, OPEN]);
    const { say, onScanPending } = handed();
    say('the outcome', openingDraft());
    expect(success).toHaveBeenLastCalledWith('the outcome');
    say('the outcome', undefined);
    expect(success).toHaveBeenLastCalledWith('the outcome', ar(`${P}.outcomes.gone`));
    onScanPending();
    await vi.waitFor(() => expect(reread).toHaveBeenCalledWith('ob-1'));
  });
});
