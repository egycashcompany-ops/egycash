// One stock adjustment's record, proven against what it renders (P5 plan §9.4; P5.W1b): its number, or the
// words of one without, as the title under the module and the register; the acts drawn, as the server listed
// them, each held one with its reason in words under it, its paper among them, and the copy of it that was
// signed on a card of its own (P5.W6a); the facts and each step it went through; each line, with what the
// store holds of what it takes out, or a mark where that is too little; its files, with what a write-off
// still lacks while they can change; the chain and the earlier rounds; a returned draft's notice; and a
// record that outlives a re-read which failed, says so with a retry, and goes once one is refused.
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
import type * as QueriesModule from '../api/stock-adjustments-queries';
import type * as FilesModule from '../components/DocumentAttachments';
import type * as PrintModule from '../components/paper-print';
import type * as ErrorModule from '../components/RecordErrorState';
import type * as DialogsModule from '../components/StockAdjustmentActionDialogs';
import type * as SignedCopiesModule from '../components/StockDocumentSignedCopies';
import {
  ADMINISTRATION_EVIDENCE_MAX_MB,
  ADMINISTRATION_EVIDENCE_MIMES,
  ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES,
  ErrorCodes,
  type AdministrationStockAdjustmentDetailDto,
  type AdministrationStockAdjustmentStatus,
} from '@ecms/contracts';
import { directoryKey } from '../../../platform/directory';
import { translate } from '../../../platform/localization/i18n';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatDate, formatNumber } from '../../../shared/lib/format';
import { openPrintWindow, writePrintWindow } from '../../../shared/lib/print-window';
import { StatusBadge } from '../../../shared/ui/Badge';
import { toast } from '../../../shared/ui/toast/toast-store';
import { stockAdjustmentKey } from '../api/administration-keys';
import * as adjustmentsApi from '../api/stock-adjustments-api';
import { useStockAdjustment } from '../api/stock-adjustments-queries';
import { DocumentAttachments } from '../components/DocumentAttachments';
import { usePaperPrint } from '../components/paper-print';
import { RecordErrorState } from '../components/RecordErrorState';
import {
  CancelStockAdjustmentDialog,
  DecideStockAdjustmentDialog,
  ReturnStockAdjustmentDialog,
  SubmitStockAdjustmentDialog,
} from '../components/StockAdjustmentActionDialogs';
import { StockAdjustmentSignedCopy } from '../components/StockDocumentSignedCopies';
import { formatYmd } from '../lib/purchase-request-view';
import { STOCK_ADJUSTMENT_STATUS_TONE } from '../lib/stock-adjustment-view';
import { returnedRound } from '../purchase-order-fixtures';
import { act } from '../purchase-request-fixtures';
import { signedCopy } from '../rfq-fixtures';
import { ar, headings, renderScreen, rowOf, text, withBranchChosen } from '../screen-fixtures';
import {
  adjustmentDetail,
  adjustmentDraft,
  adjustmentPaper,
  adjustmentPending,
  adjustmentReturned,
  adjustmentTrail,
  evidenceFile,
  lineIn,
  lineOut,
  lineWriteOff,
} from '../stock-fixtures';
import { StockAdjustmentDetailPage } from './StockAdjustmentDetailPage';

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
vi.mock('../components/StockAdjustmentActionDialogs', async (importOriginal) => {
  const actual = await importOriginal<typeof DialogsModule>();
  return {
    ...actual,
    SubmitStockAdjustmentDialog: vi.fn(actual.SubmitStockAdjustmentDialog),
    DecideStockAdjustmentDialog: vi.fn(actual.DecideStockAdjustmentDialog),
    ReturnStockAdjustmentDialog: vi.fn(actual.ReturnStockAdjustmentDialog),
    CancelStockAdjustmentDialog: vi.fn(actual.CancelStockAdjustmentDialog),
  };
});
vi.mock('../components/DocumentAttachments', async (importOriginal) => {
  const actual = await importOriginal<typeof FilesModule>();
  return { ...actual, DocumentAttachments: vi.fn(actual.DocumentAttachments) };
});
vi.mock('../components/paper-print', async (importOriginal) => {
  const actual = await importOriginal<typeof PrintModule>();
  return { ...actual, usePaperPrint: vi.fn(actual.usePaperPrint) };
});
vi.mock('../components/StockDocumentSignedCopies', async (importOriginal) => {
  const actual = await importOriginal<typeof SignedCopiesModule>();
  return { ...actual, StockAdjustmentSignedCopy: vi.fn(actual.StockAdjustmentSignedCopy) };
});
vi.mock('../components/RecordErrorState', async (importOriginal) => {
  const actual = await importOriginal<typeof ErrorModule>();
  return { ...actual, RecordErrorState: vi.fn(actual.RecordErrorState) };
});
vi.mock('../api/stock-adjustments-api', async (importOriginal) => ({
  ...(await importOriginal<typeof adjustmentsApi>()),
  getStockAdjustment: vi.fn(),
  fetchStockAdjustmentAttachment: vi.fn(),
  addStockAdjustmentAttachment: vi.fn(),
  removeStockAdjustmentAttachment: vi.fn(),
  printStockAdjustment: vi.fn(),
}));
vi.mock('../api/stock-adjustments-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof QueriesModule>();
  return { ...actual, useStockAdjustment: vi.fn(actual.useStockAdjustment) };
});
vi.mock('../../../shared/lib/print-window', () => ({
  openPrintWindow: vi.fn(),
  writePrintWindow: vi.fn(),
}));

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'StockAdjustmentDetailPage.tsx'), 'utf8');

type Detail = AdministrationStockAdjustmentDetailDto;

const VIEW = 'administrationStockAdjustment.view';
const CREATE = 'administrationStockAdjustment.create';
const APPROVE = 'administrationStockAdjustment.approve';
const P = 'administration.stockAdjustments';
const REGISTER = 'href="/administration/stock-adjustments"';

/** A person as the platform's directory answers for them. */
const profileOf = (userId: string, name: { ar: string; en: string }) =>
  [
    directoryKey(userId),
    {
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
const KEEPER = profileOf('u-keeper', { ar: 'هبة سالم', en: 'Heba Salem' });
const MANAGER = profileOf('u-manager', { ar: 'كريم فؤاد', en: 'Karim Fouad' });

const render = (
  adjustment: Detail | null = adjustmentDetail(),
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
  const key = stockAdjustmentKey('adj-1');
  return renderScreen({
    element: <StockAdjustmentDetailPage />,
    route: '/administration/stock-adjustments/:id',
    path: '/administration/stock-adjustments/adj-1',
    keys,
    seed: [...(adjustment === null ? [] : [[key, adjustment] as const]), KEEPER, MANAGER],
    fetching: rereading ? [key] : [],
    failing: adjustment === null || failure !== undefined ? [key] : [],
    failure: failure ?? new Error('boom'),
  });
};

const press = (by: string, value: string): void => {
  const button = page.buttons.find((props) => props[by] === value);
  if (button === undefined) throw new Error(`no button «${value}»`);
  (button.onClick as () => void)();
};

/** The `<dd>` under the `<dt>` that says `label`, in the part of the page given. */
const fact = (html: string, label: string): string => {
  const at = html.indexOf(`>${label}</dt>`);
  expect(at, label).toBeGreaterThan(-1);
  return text(/<dd\b[^>]*>([\s\S]*?)<\/dd>/u.exec(html.slice(at))?.[1] ?? '');
};
/** Each step it went through, as label and value. */
const stamps = (html: string): [string, string][] =>
  [
    ...(html.split('data-adjustment-stamps')[1]?.split('</dl>')[0] ?? '').matchAll(
      /<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gu,
    ),
  ].map((m) => [text(m[1] ?? ''), text(m[2] ?? '')]);
/** The card titled so, up to the next card. */
const card = (html: string, title: string): string => {
  const at = html.indexOf(`>${title}</h3>`);
  expect(at, title).toBeGreaterThan(-1);
  const next = html.indexOf('</h3>', at + title.length + 7);
  return html.slice(at, next === -1 ? undefined : next);
};
/** The acts drawn in one place: the header, or the approval panel. */
const actsIn = (html: string): string[] =>
  [...html.matchAll(/<button[^>]*data-adjustment-act="([a-zA-Z]+)"[^>]*>/gu)].map(
    (m) => `${m[1] as string}:${m[0].includes('disabled=""') ? 'off' : 'on'}`,
  );
/** The reasons said in words, in order. */
const reasonsIn = (html: string): string[] =>
  [...html.matchAll(/data-act-reason=""[^>]*>([^<]*)</gu)].map((m) => m[1] ?? '');
const headerOf = (html: string): string => html.slice(0, html.indexOf('<h3'));
const f = (key: string): string => ar(`${P}.fields.${key}`);
const title = (html: string): string => text(/<h1[^>]*>([\s\S]*?)<\/h1>/u.exec(html)?.[1] ?? '');
const FILES = ar(`${P}.attachments.title`);

beforeEach(() => {
  state.open = null;
  vi.clearAllMocks();
});

describe('the adjustment’s record', () => {
  it('is titled with its number, under the module and the register, its status beside it', () => {
    const html = render();
    expect(title(html)).toBe('ADJ-2026-000001');
    expect(html).toContain('href="/administration"');
    expect(html).toContain(REGISTER);
    expect(html).toContain(ar('administration.nav.stockAdjustments'));
    // Whoever decides adjustments opens one, and has no register to go back to.
    const approver = render(adjustmentPending(), [APPROVE]);
    expect(title(approver)).toBe('ADJ-2026-000001');
    expect(approver).not.toContain(REGISTER);
  });

  it('calls a draft «مسودة» and one cancelled as such «بلا رقم», and a returned one by its number', () => {
    expect(title(render(adjustmentDraft()))).toBe(ar(`${P}.unnumbered`));
    const cancelled = render(
      adjustmentDraft({
        status: 'cancelled',
        cancelledAt: '2026-12-19T09:00:00.000Z',
        cancelledByUserId: 'u-keeper',
      }),
    );
    expect(title(cancelled)).toBe(ar(`${P}.noNumber`));
    // It ended with no reason, so none is said to be missing.
    expect(stamps(cancelled)).toEqual([
      [f('cancelledAt'), formatDate('2026-12-19T09:00:00.000Z', 'ar')],
      [f('cancelledBy'), 'هبة سالم'],
    ]);
    const returned = render(adjustmentReturned());
    expect(title(returned)).toBe('ADJ-2026-000001');
    expect(headerOf(returned)).toContain(ar(`${P}.status.draft`));
  });

  it('says each status in its own word and its own colour, beside its title', () => {
    for (const status of ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES) {
      const html = render(adjustmentDetail({ status }));
      expect(headerOf(html), status).toContain(
        renderToStaticMarkup(
          <StatusBadge
            tone={STOCK_ADJUSTMENT_STATUS_TONE[status]}
            label={ar(`${P}.status.${status}`)}
          />,
        ),
      );
    }
  });

  it('is mounted afresh for each adjustment, and stays within a phone', () => {
    expect(SOURCE).toContain('return <StockAdjustmentRecord key={id} id={id} />;');
    expect(SOURCE).toContain('<div className="grid grid-cols-1 gap-4 lg:grid-cols-3">');
  });

  it('says in the shared panel that it could not be read, with a retry, or is out of reach', async () => {
    const read = vi.mocked(adjustmentsApi.getStockAdjustment);
    read.mockResolvedValue(adjustmentDetail());
    expect(render(null)).toContain(ar('common.retry'));
    vi.mocked(RecordErrorState).mock.lastCall?.[0].onRetry();
    await vi.waitFor(() => expect(read).toHaveBeenCalledWith('adj-1'));
    expect(render(null)).not.toContain('<h1');
    for (const status of [403, 404]) {
      const gone = render(adjustmentDetail(), [VIEW], { failure: new ApiError('X', 'x', status) });
      expect(gone, String(status)).not.toContain('<h1');
      expect(gone, String(status)).toContain(ar('common.retry'));
    }
    const missing = new ApiError(ErrorCodes.NOT_FOUND, 'x', 404);
    expect(withBranchChosen(() => render(null, [VIEW], { failure: missing }))).toContain(
      `${errorMessage(missing, 'ar')} ${ar('administration.refusals.otherBranch')}`,
    );
  });

  it('stays through a re-read that failed, and says so above itself with a retry', async () => {
    const reread = vi.mocked(adjustmentsApi.getStockAdjustment);
    reread.mockResolvedValue(adjustmentDetail());
    const html = render(adjustmentDetail(), [VIEW], {
      failure: new ApiError(ErrorCodes.INTERNAL, 'x', 503),
    });
    expect(title(html)).toBe('ADJ-2026-000001');
    expect(html).toMatch(/<div role="alert" data-adjustment-unread=""/u);
    expect(html).toContain(ar(`${P}.unread`));
    press('children', ar('common.retry'));
    await vi.waitFor(() => expect(reread).toHaveBeenCalledWith('adj-1'));
    // Pressed, it shows that it is reading until that answers.
    for (const rereading of [false, true]) {
      render(adjustmentDetail(), [VIEW], { failure: new Error('boom'), rereading });
      expect(page.buttons.find((one) => one.children === ar('common.retry'))?.loading).toBe(
        rereading,
      );
    }
    expect(render()).not.toContain('data-adjustment-unread');
  });
});

describe('its acts', () => {
  const ALL = ['edit', 'submit', 'decide', 'return', 'print', 'signedCopy', 'cancel'].map((key) =>
    act(key, CREATE),
  );
  const DIALOGS = {
    submit: SubmitStockAdjustmentDialog,
    decide: DecideStockAdjustmentDialog,
    return: ReturnStockAdjustmentDialog,
    cancel: CancelStockAdjustmentDialog,
  } as const;

  it('are those the server listed that the record has a screen for, whatever the status', () => {
    for (const status of ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES) {
      const html = render(adjustmentDetail({ status, availableActions: ALL }), [VIEW, CREATE]);
      expect(actsIn(html), status).toEqual([
        'edit:on',
        'submit:on',
        'decide:on',
        'return:on',
        'print:on',
        'cancel:on',
      ]);
      expect(actsIn(render(adjustmentDetail({ status, availableActions: [] }))), status).toEqual(
        [],
      );
    }
    render(adjustmentDraft({ availableActions: ALL }));
    const look = (key: string): unknown =>
      page.buttons.find((props) => props['data-adjustment-act'] === key)?.variant;
    expect(['edit', 'submit', 'decide', 'return', 'print', 'cancel'].map(look)).toEqual([
      'secondary',
      'primary',
      'primary',
      'secondary',
      'secondary',
      'secondary',
    ]);
  });

  it('open the edit on a page of its own, and no dialog', () => {
    render(adjustmentDraft(), [VIEW, CREATE]);
    press('data-adjustment-act', 'edit');
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith(
      '/administration/stock-adjustments/adj-1/edit',
    );
    expect(state.open).toBeNull();
    // Held, it says why as the others do.
    const held = render(adjustmentDraft({ availableActions: [act('edit', CREATE, 'outOfReach')] }));
    expect(actsIn(held)).toEqual(['edit:off']);
    expect(reasonsIn(held)).toEqual([ar(`${P}.reasons.outOfReach`)]);
  });

  it('leave the signed copy to a card of its own, the last beside the adjustment (P5.W6a)', () => {
    const copied = { signedCopy: signedCopy(), signedCopyStale: true };
    const LAST = [ar(`${P}.signedCopy.title`), FILES, ar(`${P}.sections.lines`)];
    for (const [adjustment, cards] of [
      [adjustmentDetail(copied), LAST],
      [adjustmentPending(copied), [ar('approvals.title'), ...LAST]],
    ] as const) {
      const html = render(adjustment, [VIEW, CREATE, APPROVE]);
      // The act is its card's, and no button of the header's or of the panel's.
      expect(html).not.toContain('data-adjustment-act="signedCopy"');
      expect(html).toContain('data-signed-copy-file');
      expect(html).toContain(signedCopy().fileName);
      expect(html).toContain(ar(`${P}.signedCopy.stale`));
      expect([...html.matchAll(/<h3[^>]*>([^<]*)</gu)].map((m) => m[1])).toEqual([
        ar(`${P}.sections.adjustment`),
        ...cards,
      ]);
    }
  });

  it('stand in the approval panel for the decision and the return, while it offers them', () => {
    const offered = render(adjustmentPending(), [VIEW, APPROVE]);
    expect(actsIn(headerOf(offered))).toEqual(['print:on', 'cancel:on']);
    expect(actsIn(card(offered, ar('approvals.title')))).toEqual(['decide:on', 'return:on']);
    expect(actsIn(offered)).toHaveLength(4);
    // The panel takes no decision from this reader: the header draws both.
    const barred = render(
      adjustmentPending({ approvalTrail: adjustmentTrail({ viewerMayDecide: false }) }),
      [VIEW, APPROVE],
    );
    expect(actsIn(headerOf(barred))).toEqual(['decide:on', 'return:on', 'print:on', 'cancel:on']);
    expect(actsIn(barred)).toHaveLength(4);
  });

  it('say why they are held in words under their buttons, each reason once', () => {
    const why = (reason: string): string => ar(`${P}.reasons.${reason}`);
    const drafted = render(
      adjustmentDraft({
        availableActions: [
          act('submit', CREATE, 'outOfReach'),
          act('cancel', CREATE, 'outOfReach'),
        ],
      }),
      [VIEW, CREATE],
    );
    expect(actsIn(drafted)).toEqual(['submit:off', 'cancel:off']);
    expect(reasonsIn(headerOf(drafted))).toEqual([why('outOfReach')]);
    expect(drafted).toContain(`title="${why('outOfReach')}"`);
    // Each group says its own: the panel's under the panel's buttons.
    const held = render(
      adjustmentPending({
        availableActions: [
          act('decide', APPROVE, 'separationOfDuties'),
          act('return', APPROVE, 'separationOfDuties'),
          act('cancel', CREATE, 'outOfReach'),
        ],
      }),
      [VIEW, APPROVE],
    );
    expect(reasonsIn(headerOf(held))).toEqual([why('outOfReach')]);
    expect(reasonsIn(card(held, ar('approvals.title')))).toEqual([why('separationOfDuties')]);
    const barred = render(
      adjustmentPending({
        approvalTrail: adjustmentTrail({ viewerMayDecide: false }),
        availableActions: [
          act('decide', APPROVE, 'notYourStep'),
          act('return', APPROVE, 'separationOfDuties'),
        ],
      }),
      [VIEW, APPROVE],
    );
    expect(reasonsIn(barred)).toEqual([why('notYourStep'), why('separationOfDuties')]);
    // One that may be done says nothing, and every reason has its words in both languages.
    expect(reasonsIn(render(adjustmentPending(), [VIEW, APPROVE]))).toEqual([]);
    for (const reason of ['outOfReach', 'separationOfDuties', 'notYourStep']) {
      expect(translate('en', `${P}.reasons.${reason}`)).not.toBe(why(reason));
    }
  });

  it('open their dialog on the live record, and close it alone', () => {
    const adjustment = adjustmentDetail({ availableActions: ALL });
    for (const [key, Dialog] of Object.entries(DIALOGS)) {
      const dialog = vi.mocked(Dialog);
      render(adjustment);
      expect(dialog.mock.lastCall?.[0].open, key).toBe(false);
      press('data-adjustment-act', key);
      expect(render(adjustment), key).toContain('role="dialog"');
      expect(dialog.mock.lastCall?.[0], key).toMatchObject({ open: true, adjustment });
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
      [...Object.values(DIALOGS), DocumentAttachments, StockAdjustmentSignedCopy].map((watched) => {
        const { unread, rereading } = vi.mocked(watched as typeof SubmitStockAdjustmentDialog).mock
          .lastCall?.[0] ?? { unread: undefined, rereading: undefined };
        return { unread, rereading };
      });
    const all = (read: unknown): unknown[] => Array.from({ length: 6 }, () => read);
    render(adjustmentPending());
    expect(told()).toEqual(all({ unread: false, rereading: false }));
    render(adjustmentPending(), [VIEW], { failure: new ApiError(ErrorCodes.INTERNAL, 'x', 503) });
    expect(told()).toEqual(all({ unread: true, rereading: false }));
    render(adjustmentPending(), [VIEW], { rereading: true });
    expect(told()).toEqual(all({ unread: false, rereading: true }));
    // The connection dropped with the answer: the re-read is held until it is back, and read nothing.
    vi.mocked(useStockAdjustment).mockReturnValueOnce({
      data: adjustmentPending(),
      isPending: false,
      isFetching: false,
      isPaused: true,
      error: null,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useStockAdjustment>);
    render(adjustmentPending());
    expect(told()).toEqual(all({ unread: false, rereading: true }));
  });
});

describe('its signed copy (P5.W6a)', () => {
  const watched = vi.mocked(StockAdjustmentSignedCopy);

  it('outlives, with a dialog open in it, the return of an adjustment that has none', () => {
    render(adjustmentPending());
    const returned = adjustmentDraft({ number: 'ADJ-2026-000001', version: 3 });
    const html = render(returned);
    expect(html).not.toContain('data-adjustment-signed-copy');
    expect(html).toContain('<div class="hidden"></div>');
    // Drawn still, by the one element that drew it while the adjustment waited.
    expect(watched.mock.lastCall?.[0].adjustment).toBe(returned);
    expect(SOURCE.match(/<StockAdjustmentSignedCopy\b/gu)).toHaveLength(1);
  });

  it('reads the record again when the copy would not open', async () => {
    const reread = vi
      .mocked(adjustmentsApi.getStockAdjustment)
      .mockResolvedValue(adjustmentDetail());
    render(adjustmentDetail({ signedCopy: signedCopy() }));
    expect(reread).not.toHaveBeenCalled();
    watched.mock.lastCall?.[0].onRefused();
    await vi.waitFor(() => expect(reread).toHaveBeenCalledWith('adj-1'));
  });
});

describe('its paper (P5.W6a)', () => {
  const mayPrint = [act('print', VIEW)];
  const open = vi.mocked(openPrintWindow);
  const written = vi.mocked(writePrintWindow);
  const asked = vi.mocked(adjustmentsApi.printStockAdjustment);
  const said = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
  const FAILED = ar('administration.rfqs.paper.failed');
  beforeEach(() => {
    open.mockReset().mockReturnValue({ close: vi.fn() } as unknown as Window);
    written.mockReset();
    asked.mockReset().mockResolvedValue(adjustmentPaper());
  });

  it('is offered in the header before the cancel, and never in the approval panel, held in words', () => {
    const offered = render(adjustmentPending(), [VIEW, APPROVE]);
    expect(actsIn(headerOf(offered))).toEqual(['print:on', 'cancel:on']);
    expect(page.buttons.find((props) => props['data-adjustment-act'] === 'print')).toMatchObject({
      size: 'sm',
      variant: 'secondary',
      children: 'طباعة التسوية',
    });
    const held = render(adjustmentDetail({ availableActions: [act('print', VIEW, 'outOfReach')] }));
    expect(actsIn(held)).toEqual(['print:off']);
    expect(reasonsIn(headerOf(held))).toEqual([ar(`${P}.reasons.outOfReach`)]);
  });

  it('is printed at the press, and asks nothing however often: the tab first, then the paper', async () => {
    render(adjustmentDetail({ availableActions: mayPrint }));
    for (const time of [1, 2]) {
      press('data-adjustment-act', 'print');
      // Opened within the click, before anything is awaited.
      expect(open).toHaveBeenCalledTimes(time);
      await vi.waitFor(() => expect(written).toHaveBeenCalledTimes(time));
    }
    expect(open).toHaveBeenLastCalledWith(ar('common.loading'));
    expect(open.mock.invocationCallOrder[0]).toBeLessThan(asked.mock.invocationCallOrder[0] ?? 0);
    expect(asked).toHaveBeenLastCalledWith('adj-1');
    expect(written.mock.lastCall?.[1]).toContain('ADJ-2026-000001');
    expect(state.open).toBeNull();
    expect(said).not.toHaveBeenCalled();
  });

  it('waits for the one that is out, by a button that is held', () => {
    vi.mocked(usePaperPrint).mockReturnValueOnce({ printing: true, print: vi.fn() });
    const html = render(adjustmentDetail({ availableActions: mayPrint }));
    expect(actsIn(html)).toEqual(['print:off']);
    // No reason is said of it: nothing holds it but the one before.
    expect(reasonsIn(html)).toEqual([]);
  });

  it('says why none came in its own words, and the record is read again once it is refused', async () => {
    const reread = vi
      .mocked(adjustmentsApi.getStockAdjustment)
      .mockResolvedValue(adjustmentDetail());
    const none = new ApiError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 'x', 422, [
      { field: 'status', code: 'notAvailable', message: 'x' },
    ]);
    const broken = new ApiError(ErrorCodes.INTERNAL, 'x', 503);
    for (const [error, why] of [
      [none, ar(`${P}.refusals.paperNotAvailable`)],
      // Counted by nobody, so the failure is all there is to say of one no answer came to.
      [broken, errorMessage(broken, 'ar')],
    ] as const) {
      said.mockClear();
      reread.mockClear();
      asked.mockRejectedValue(error);
      render(adjustmentDetail({ availableActions: mayPrint }));
      press('data-adjustment-act', 'print');
      await vi.waitFor(() => expect(reread).toHaveBeenCalledExactlyOnceWith('adj-1'));
      expect(said).toHaveBeenCalledExactlyOnceWith(FAILED, why);
    }
    // A tab the browser blocked asked the server nothing, and says nothing of the record.
    said.mockClear();
    reread.mockClear();
    asked.mockClear();
    open.mockReturnValue(null);
    render(adjustmentDetail({ availableActions: mayPrint }));
    press('data-adjustment-act', 'print');
    await vi.waitFor(() =>
      expect(said).toHaveBeenCalledExactlyOnceWith(
        FAILED,
        ar('administration.rfqs.paper.popupBlocked'),
      ),
    );
    expect(asked).not.toHaveBeenCalled();
    expect(reread).not.toHaveBeenCalled();
  });
});

describe('what it says of the adjustment', () => {
  it('is its store, its branch, who wrote it and when, and the notes', () => {
    const html = render();
    expect(fact(html, f('warehouse'))).toBe('مخزن القاهرة الرئيسي');
    expect(fact(html, f('warehouseCode'))).toBe('CAI-01');
    expect(html).toContain('<span dir="ltr">CAI-01</span>');
    expect(fact(html, f('branch'))).toBe('فرع القاهرة');
    expect(fact(html, f('writtenBy'))).toBe('هبة سالم');
    expect(fact(html, f('businessDate'))).toBe(formatYmd('2026-12-18', 'ar'));
    expect(fact(html, f('createdAt'))).toBe(formatDate('2026-12-17T08:00:00.000Z', 'ar'));
    expect(fact(html, f('notes'))).toBe('بعد جرد المخزن');
    // An account gone, and what a draft has not said yet, are dashes.
    const bare = render(adjustmentDraft({ createdByUserId: 'u-gone', notes: null }));
    for (const key of ['writtenBy', 'businessDate', 'notes']) {
      expect(fact(bare, f(key)), key).toBe('—');
    }
    expect(bare).not.toContain('data-adjustment-stamps');
  });

  it('is each step it went through, by whom and why, and none it did not', () => {
    const day = (at: string): string => formatDate(at, 'ar');
    const sent = [
      [f('submittedAt'), day('2026-12-18T09:00:00.000Z')],
      [f('submittedBy'), 'هبة سالم'],
    ];
    expect(stamps(render())).toEqual([
      ...sent,
      [f('postedAt'), day('2026-12-19T10:00:00.000Z')],
      [f('decidedBy'), 'كريم فؤاد'],
    ]);
    const rejectedAt = '2026-12-19T11:00:00.000Z';
    const trail = adjustmentTrail({ currentStep: null, viewerMayDecide: false });
    const rejected = (approvalTrail: Detail['approvalTrail']): Detail =>
      adjustmentDetail({
        status: 'rejected',
        postedAt: null,
        postedByUserId: null,
        rejectedAt,
        rejectedByUserId: 'u-manager',
        approvalTrail,
      });
    const why = (reason: string) => [
      ...sent,
      [f('rejectedAt'), day(rejectedAt)],
      [f('decidedBy'), 'كريم فؤاد'],
      [f('rejectionReason'), reason],
    ];
    const steps = trail.steps.map((step, at) =>
      at === 0 ? { ...step, outcome: 'rejected' as const, comment: 'لا يوجد ما يثبت التلف' } : step,
    );
    expect(stamps(render(rejected({ ...trail, steps })))).toEqual(why('لا يوجد ما يثبت التلف'));
    // The words of the step that rejected it, and never of one that approved it before.
    const later = trail.steps.map((step, at) =>
      at === 0
        ? { ...step, outcome: 'approved' as const, comment: 'موافق' }
        : { ...step, outcome: 'rejected' as const, comment: 'لا يوجد ما يثبت التلف' },
    );
    expect(stamps(render(rejected({ ...trail, steps: later })))).toEqual(
      why('لا يوجد ما يثبت التلف'),
    );
    // Its department moved since, and the reason went with the chain: the rejection stands without it.
    expect(stamps(render(rejected(null)))).toEqual(why('—'));
    expect(stamps(render(adjustmentReturned()))).toEqual([
      ...sent,
      [f('returnedAt'), day('2026-12-19T09:00:00.000Z')],
      [f('returnedBy'), 'كريم فؤاد'],
      [f('returnReason'), 'راجعوا الكمية'],
    ]);
    const cancelled = adjustmentDetail({
      status: 'cancelled',
      postedAt: null,
      cancelledAt: rejectedAt,
      cancelledByUserId: 'u-manager',
      cancelReason: 'سُجِّلت مرتين',
    });
    expect(stamps(render(cancelled)).slice(2)).toEqual([
      [f('cancelledAt'), day(rejectedAt)],
      [f('cancelledBy'), 'كريم فؤاد'],
      [f('cancelReason'), 'سُجِّلت مرتين'],
    ]);
  });

  it('is who returned a draft, and why, and no longer once it was submitted again', () => {
    const notice = (adjustment: Detail): string | undefined =>
      render(adjustment).split('data-adjustment-returned=""')[1]?.split('</div>')[0];
    const said = notice(adjustmentReturned()) ?? '';
    expect(said).toContain(ar(`${P}.returnedNotice`));
    expect(said).toContain('<span dir="auto">راجعوا الكمية</span>');
    expect(said).toContain(`${f('returnedBy')}: <span dir="auto">كريم فؤاد</span>`);
    expect(notice(adjustmentDraft())).toBeUndefined();
    expect(
      notice(adjustmentPending({ returnedAt: '2026-12-19T09:00:00.000Z', returnReason: 'سبب' })),
    ).toBeUndefined();
  });

  it('puts the chain, the earlier rounds and the signed copy beside it, and takes the row where there is none', () => {
    const wide = (html: string): number => (html.match(/class="[^"]*lg:col-span-3/gu) ?? []).length;
    const alone = render(adjustmentDraft());
    expect(alone).not.toContain(ar('approvals.title'));
    expect(alone).not.toContain('lg:row-span-2');
    // The column that holds them is out of sight, and there all the same.
    expect(alone).toContain('<div class="hidden"></div>');
    expect(wide(alone)).toBe(3);
    const waiting = render(adjustmentPending());
    expect(waiting).toContain(ar('approvals.title'));
    expect(waiting).toContain('lg:row-span-2');
    // The lines alone keep the whole row.
    expect(wide(waiting)).toBe(1);
    const rounds = render(
      adjustmentPending({ approvalTrail: null, approvalRounds: [returnedRound()] }),
    );
    expect(rounds).toContain('data-approval-round="1"');
    expect(rounds).not.toContain(ar('approvals.title'));
    expect(wide(rounds)).toBe(1);
    // The copy alone: of one posted with neither, which has none yet, and of one returned to a draft with it.
    const kept = adjustmentDraft({ number: 'ADJ-2026-000001', signedCopy: signedCopy() });
    for (const copied of [render(), render(kept)]) {
      expect(copied).toContain('data-adjustment-signed-copy=""');
      expect(copied).toContain('<div class="space-y-4 lg:row-span-2">');
      expect(wide(copied)).toBe(1);
    }
  });
});

describe('its lines', () => {
  const L = (key: string): string => ar(`${P}.lines.${key}`);
  const cells = (html: string, itemCode: string): string[] => rowOf(html, itemCode).map(text);
  const QTY = 4;

  it('are seven columns, the kind in words and the reason with what was written beside it', () => {
    const html = render();
    expect(headings(html)).toEqual(
      ['itemCode', 'item', 'kind', 'unit', 'qty', 'reasonCode', 'notes'].map(L),
    );
    expect(cells(html, lineOut.itemCode)).toEqual([
      'ITM-00002',
      'أقلام جاف',
      ar('administration.stock.kind.adjustmentOut'),
      'علبة',
      formatNumber(2, 'ar'),
      `${ar(`${P}.lineReasons.other`)}صُرفت لفرع مغلق`,
      'بحضور أمين المخزن',
    ]);
    // In its own direction, and at its line's side of the cell.
    expect(rowOf(html, lineOut.itemCode).join('')).toContain(
      '<span dir="auto">صُرفت لفرع مغلق</span></span>',
    );
    expect(cells(html, lineIn.itemCode).slice(-2)).toEqual([ar(`${P}.lineReasons.samples`), '—']);
    expect(rowOf(html, lineOut.itemCode)[0]).toContain('dir="ltr"');
    const unitless = adjustmentDetail({ lines: [{ ...lineIn, unitName: null }] });
    expect(cells(render(unitless), lineIn.itemCode)[3]).toBe('—');
  });

  it('say that a draft has none yet', () => {
    expect(render(adjustmentDraft({ lines: [] }))).toContain(ar(`${P}.noLines`));
  });

  it('say what the store holds of what they take out, and nothing of what they put in', () => {
    const html = render(adjustmentPending());
    expect(cells(html, lineOut.itemCode)[QTY]).toBe(
      `${formatNumber(2, 'ar')}${ar(`${P}.lines.onHandNow`, { qty: formatNumber(3, 'ar'), unit: 'علبة' })}`,
    );
    expect(cells(html, lineIn.itemCode)[QTY]).toBe(formatNumber(5, 'ar'));
    // Once the document has ended the server says nothing of it, and no line does.
    expect(cells(render(), lineOut.itemCode)[QTY]).toBe(formatNumber(2, 'ar'));
    expect(html).not.toContain('data-adjustment-short');
  });

  it('say under its unit what an item is counted in since its quantity was written', () => {
    const now = { unitId: 'u-case', unitName: { ar: 'كرتونة', en: 'Case' } };
    const html = render(
      adjustmentPending({
        lines: [
          { ...lineIn, unitNow: now },
          { ...lineOut, unitNow: { ...now, unitName: null } },
          lineWriteOff,
        ],
      }),
    );
    const said = [...html.matchAll(/data-adjustment-unit="">([^<]*)</gu)].map(([, words]) => words);
    expect(said).toEqual([
      ar(`${P}.lines.unitNow`, { unit: '\u2068كرتونة\u2069' }),
      ar(`${P}.refusals.unitChanged`),
    ]);
    // Beside the unit it was written in, which still says what the quantity means.
    expect(html).toContain(`${lineIn.unitName?.ar ?? ''}<span class="block`);
    expect(render(adjustmentPending())).not.toContain('data-adjustment-unit');
  });

  it('are marked in words where the store holds too little, in place of what it holds', () => {
    const html = render(
      adjustmentPending({
        lines: [
          lineIn,
          { ...lineOut, onHandQty: 1 },
          { ...lineWriteOff, onHandQty: 0 },
          // The same item twice: together they ask for more than there is.
          { ...lineOut, lineId: 'ln-4', itemId: 'i-4', itemCode: 'ITM-00004', onHandQty: 3 },
          { ...lineOut, lineId: 'ln-5', itemId: 'i-4', itemCode: 'ITM-00004-B', onHandQty: 3 },
        ],
      }),
    );
    const short = (left: number): string =>
      ar(`${P}.lines.short`, { qty: formatNumber(left, 'ar') });
    expect(cells(html, lineOut.itemCode)[QTY]).toBe(`${formatNumber(2, 'ar')}${short(1)}`);
    expect(cells(html, lineWriteOff.itemCode)[QTY]).toBe(
      `${formatNumber(1, 'ar')}${ar(`${P}.lines.shortNone`)}`,
    );
    expect(cells(html, 'ITM-00004-B')[QTY]).toBe(`${formatNumber(2, 'ar')}${short(1)}`);
    expect(html.match(/role="note" data-adjustment-short=""/gu)).toHaveLength(3);
  });
});

describe('its files', () => {
  const F = `${P}.attachments`;
  const ADD = 'data-adjustment-files-add';
  const files = (html: string): string => card(html, FILES);
  const handed = () => {
    const props = vi.mocked(DocumentAttachments).mock.lastCall?.[0];
    if (props === undefined) throw new Error('no files card');
    return props;
  };

  it('stand on every record, and change only where the edit or the submission is offered', () => {
    const offered = (over: Partial<Detail>): boolean =>
      files(render(adjustmentDraft(over), [VIEW, CREATE])).includes(ADD);
    expect(offered({})).toBe(true);
    expect(offered({ availableActions: [act('edit', CREATE)] })).toBe(true);
    expect(offered({ availableActions: [act('submit', CREATE)] })).toBe(true);
    expect(
      offered({
        availableActions: [act('edit', CREATE, 'outOfReach'), act('submit', CREATE, 'outOfReach')],
      }),
    ).toBe(false);
    for (const status of ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES.filter(
      (one: AdministrationStockAdjustmentStatus) => one !== 'draft',
    )) {
      const html = files(render(adjustmentDetail({ status }), [VIEW, CREATE]));
      expect(html, status).toContain(evidenceFile().label);
      expect(html, status).not.toContain(ADD);
    }
    expect(files(render(adjustmentDetail({ attachments: [] })))).toContain(ar(`${F}.none`));
  });

  it('say what a write-off still lacks, while they can change, and nothing once it has it', () => {
    const says = (over: Partial<Detail>): string | null =>
      /data-adjustment-files-needed=""[^>]*>([^<]*)</u.exec(
        files(render(adjustmentDraft(over), [VIEW, CREATE])),
      )?.[1] ?? null;
    expect(says({ attachments: [] })).toBe(ar(`${F}.needed`));
    expect(says({ attachments: [evidenceFile({ scanStatus: 'blocked' })] })).toBe(
      ar(`${F}.neededOther`),
    );
    expect(says({ attachments: [evidenceFile({ scanStatus: 'pending' })] })).toBeNull();
    expect(says({})).toBeNull();
    // Nothing is written off, or nobody may attach the file it asks for.
    expect(says({ attachments: [], lines: [lineIn, lineOut] })).toBeNull();
    expect(says({ attachments: [], availableActions: [] })).toBeNull();
  });

  it('are the adjustment’s own: its words, what a file may be, and its calls', async () => {
    render(adjustmentDraft(), [VIEW, CREATE]);
    const { of, takes, words, add, remove, load } = handed();
    expect(of).toBe('adjustment');
    expect(takes).toEqual({
      mimes: ADMINISTRATION_EVIDENCE_MIMES,
      maxMb: ADMINISTRATION_EVIDENCE_MAX_MB,
    });
    expect(words).toEqual({
      ...Object.fromEntries(
        ['title', 'none', 'full', 'labelHint', 'removeBody', 'unconfirmed'].map((key) => [
          key,
          ar(`${F}.${key}`),
        ]),
      ),
      ...Object.fromEntries(
        ['stale', 'staleUnread', 'moved'].map((key) => [key, ar(`${P}.refusals.${key}`)]),
      ),
    });
    const file = new File(['x'], 'damage.pdf', { type: 'application/pdf' });
    const added = { id: 'adj-1', file, label: 'صورة التلف', version: 1 };
    await add.mutateAsync(added);
    expect(adjustmentsApi.addStockAdjustmentAttachment).toHaveBeenCalledExactlyOnceWith(added);
    const removed = { id: 'adj-1', attachmentId: 'f-1', version: 1 };
    await remove.mutateAsync(removed);
    expect(adjustmentsApi.removeStockAdjustmentAttachment).toHaveBeenCalledExactlyOnceWith(removed);
    void load('f-1');
    expect(adjustmentsApi.fetchStockAdjustmentAttachment).toHaveBeenCalledExactlyOnceWith(
      'adj-1',
      'f-1',
    );
  });

  it('say on a 204 that the adjustment is out of reach, and read it again for a scan', async () => {
    const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
    const reread = vi.mocked(adjustmentsApi.getStockAdjustment);
    reread.mockResolvedValue(adjustmentDraft());
    render(adjustmentDraft(), [VIEW, CREATE]);
    const { say, onScanPending } = handed();
    say('the outcome', adjustmentDraft());
    expect(success).toHaveBeenLastCalledWith('the outcome');
    say('the outcome', undefined);
    expect(success).toHaveBeenLastCalledWith('the outcome', ar(`${P}.outcomes.gone`));
    onScanPending();
    await vi.waitFor(() => expect(reread).toHaveBeenCalledWith('adj-1'));
  });
});
