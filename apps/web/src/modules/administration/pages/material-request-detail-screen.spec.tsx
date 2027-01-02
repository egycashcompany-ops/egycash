// One material request's record, proven against what it renders (P6 plan §9.4; P6.W1a, P6.W1b): its number, or the
// words of one without, as the title under the module and the register; who asks, of which store, and each
// step it went through, a cancel of the system's own among them; each line, with what was lowered of it
// and, once it is approved, what the store gave and has still to give; its files; the chain and the earlier
// rounds; a returned draft's notice; each act the server listed, and the dialog its button opens; the issues
// written of it (P6.W3a), which `request-issues.spec.tsx` proves by themselves; and a record that outlives a
// re-read which failed, says so with a retry, and goes once one is refused. What an act's dialog asks and
// sends is `material-request-action-dialogs.spec.tsx`'s, and `cancel-remainder-dialog.spec.tsx`'s of the cancel
// of what is left (P6.W5a).
//
// The suite runs in node with no DOM, so nothing is pressed in a page: what each part was handed is read,
// and a case runs what a press would run. React's `useState` is replaced by one that keeps which dialog is
// open in `state.open`, `useEffect` by one that keeps what each drawing would run, and the buttons and the
// dialogs are watched.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as QueriesModule from '../api/material-requests-queries';
import type * as IssuesModule from '../api/stock-issues-queries';
import type * as RemainderModule from '../components/CancelRemainderDialog';
import type * as FilesModule from '../components/DocumentAttachments';
import type * as DialogsModule from '../components/MaterialRequestActionDialogs';
import type * as ErrorModule from '../components/RecordErrorState';
import {
  ADMINISTRATION_MATERIAL_REQUEST_ACTIONS,
  ADMINISTRATION_MATERIAL_REQUEST_REMAINDER_DOORS,
  ADMINISTRATION_MATERIAL_REQUEST_STATUSES,
  ADMINISTRATION_REQUEST_ATTACHMENT_MAX_MB,
  ADMINISTRATION_REQUEST_ATTACHMENT_MIMES,
  ErrorCodes,
  type AdministrationMaterialRequestDetailDto,
  type AdministrationRequestStockIssueDto,
} from '@ecms/contracts';
import { directoryKey } from '../../../platform/directory';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatDate, formatNumber } from '../../../shared/lib/format';
import { StatusBadge } from '../../../shared/ui/Badge';
import { toast } from '../../../shared/ui/toast/toast-store';
import { materialRequestKey, requestStockIssuesKey } from '../api/administration-keys';
import * as requestsApi from '../api/material-requests-api';
import { useMaterialRequest } from '../api/material-requests-queries';
import { useRequestStockIssues } from '../api/stock-issues-queries';
import { CancelMaterialRequestRemainderDialog } from '../components/CancelRemainderDialog';
import { DocumentAttachments } from '../components/DocumentAttachments';
import {
  CancelMaterialRequestDialog,
  DecideMaterialRequestDialog,
  ReturnMaterialRequestDialog,
  SubmitMaterialRequestDialog,
} from '../components/MaterialRequestActionDialogs';
import { RecordErrorState } from '../components/RecordErrorState';
import { PURCHASE_REQUEST_STATUS_TONE, formatYmd } from '../lib/purchase-request-view';
import {
  materialDetail,
  materialDraft,
  materialLine,
  materialPending,
  materialReturned,
  materialTrail,
  materialUntouched,
} from '../material-request-fixtures';
import { returnedRound } from '../purchase-order-fixtures';
import { act, requestFile } from '../purchase-request-fixtures';
import { ar, headings, renderScreen, rowOf, text, withBranchChosen } from '../screen-fixtures';
import { requestIssue } from '../stock-issue-fixtures';
import { MaterialRequestDetailPage } from './MaterialRequestDetailPage';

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
  /** What the last drawing would run once it is on screen, with what each waits for. */
  effects: [] as { effect: () => unknown; deps: readonly unknown[] }[],
}));
/** The buttons as the last drawing drew them. */
const page = vi.hoisted(() => ({ buttons: [] as Record<string, unknown>[] }));
const navigate = vi.hoisted(() => vi.fn());
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useNavigate: () => navigate,
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useEffect: (effect: () => unknown, deps: readonly unknown[] = []) =>
      void state.effects.push({ effect, deps }),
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
vi.mock('../components/DocumentAttachments', async (importOriginal) => {
  const actual = await importOriginal<typeof FilesModule>();
  return { ...actual, DocumentAttachments: vi.fn(actual.DocumentAttachments) };
});
vi.mock('../components/MaterialRequestActionDialogs', async (importOriginal) => {
  const actual = await importOriginal<typeof DialogsModule>();
  return {
    ...actual,
    CancelMaterialRequestDialog: vi.fn(actual.CancelMaterialRequestDialog),
    DecideMaterialRequestDialog: vi.fn(actual.DecideMaterialRequestDialog),
    ReturnMaterialRequestDialog: vi.fn(actual.ReturnMaterialRequestDialog),
    SubmitMaterialRequestDialog: vi.fn(actual.SubmitMaterialRequestDialog),
  };
});
vi.mock('../components/CancelRemainderDialog', async (importOriginal) => {
  const actual = await importOriginal<typeof RemainderModule>();
  return {
    ...actual,
    CancelMaterialRequestRemainderDialog: vi.fn(actual.CancelMaterialRequestRemainderDialog),
  };
});
vi.mock('../components/RecordErrorState', async (importOriginal) => {
  const actual = await importOriginal<typeof ErrorModule>();
  return { ...actual, RecordErrorState: vi.fn(actual.RecordErrorState) };
});
vi.mock('../api/material-requests-api', async (importOriginal) => ({
  ...(await importOriginal<typeof requestsApi>()),
  getMaterialRequest: vi.fn(),
  fetchMaterialRequestAttachment: vi.fn(),
  addMaterialRequestAttachment: vi.fn(),
  removeMaterialRequestAttachment: vi.fn(),
}));
vi.mock('../api/material-requests-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof QueriesModule>();
  return { ...actual, useMaterialRequest: vi.fn(actual.useMaterialRequest) };
});
vi.mock('../api/stock-issues-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof IssuesModule>();
  return { ...actual, useRequestStockIssues: vi.fn(actual.useRequestStockIssues) };
});

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'MaterialRequestDetailPage.tsx'), 'utf8');

type Detail = AdministrationMaterialRequestDetailDto;

const VIEW = 'administrationMaterialRequest.view';
const CREATE = 'administrationMaterialRequest.create';
const EDIT = 'administrationMaterialRequest.edit';
const APPROVE = 'administrationMaterialRequest.approve';
const CANCEL = 'administrationMaterialRequest.cancel';
const ISSUE = 'administrationStockIssue.create';
const P = 'administration.materialRequests';
/** What any request is called by. */
const ANY = 'administration.purchaseRequests';
const STOCK = 'administration.stockAdjustments';
const REGISTER = 'href="/administration/material-requests"';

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
const MANAGER = profileOf('u-manager', { ar: 'كريم فؤاد', en: 'Karim Fouad' });
// Married since, say: the request keeps the name HR had when it was filed.
const REQUESTER = profileOf('u-req', { ar: 'سمير عادل محمود', en: 'Samir Adel Mahmoud' });

const render = (
  request: Detail | null = materialDetail(),
  keys: string[] = [VIEW],
  {
    failure,
    rereading = false,
    issues = [],
  }: {
    /** What the last read of the record met, over the one held: a re-read that came to nothing. */
    failure?: Error;
    rereading?: boolean;
    /** The issues written of it, as their own read answers. */
    issues?: AdministrationRequestStockIssueDto[];
  } = {},
): string => {
  state.asked = false;
  state.effects = [];
  page.buttons = [];
  const key = materialRequestKey('mr-1');
  return renderScreen({
    element: <MaterialRequestDetailPage />,
    route: '/administration/material-requests/:id',
    path: '/administration/material-requests/mr-1',
    keys,
    seed: [
      ...(request === null ? [] : [[key, request] as const]),
      [requestStockIssuesKey('mr-1'), issues],
      MANAGER,
      REQUESTER,
    ],
    fetching: rereading ? [key] : [],
    failing: request === null || failure !== undefined ? [key] : [],
    failure: failure ?? new Error('boom'),
  });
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
    ...(html.split('data-material-stamps')[1]?.split('</dl>')[0] ?? '').matchAll(
      /<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gu,
    ),
  ].map((m) => [text(m[1] ?? ''), text(m[2] ?? '')]);
const headerOf = (html: string): string => html.slice(0, html.indexOf('<h3'));
const f = (key: string): string => ar(`${ANY}.fields.${key}`);
const title = (html: string): string => text(/<h1[^>]*>([\s\S]*?)<\/h1>/u.exec(html)?.[1] ?? '');
const day = (at: string): string => formatDate(at, 'ar');

beforeEach(() => {
  state.open = null;
  vi.clearAllMocks();
});

describe('the request’s record', () => {
  it('is titled with its number, under the module and the register, its status beside it', () => {
    const html = render();
    expect(title(html)).toBe('MR-2027-000001');
    expect(html).toContain('href="/administration"');
    expect(html).toContain(REGISTER);
    expect(html).toContain(ar('administration.nav.materialRequests'));
    // Whoever decides requests opens one, and has no register to go back to.
    const approver = render(materialPending(), [APPROVE]);
    expect(title(approver)).toBe('MR-2027-000001');
    expect(approver).toContain(ar('administration.nav.materialRequests'));
    expect(approver).not.toContain(REGISTER);
  });

  it('calls a draft «مسودة» and one that ended as such «بلا رقم», and a returned one by its number', () => {
    expect(title(render(materialDraft()))).toBe(ar(`${ANY}.unnumbered`));
    expect(title(render(materialDraft({ status: 'cancelled' })))).toBe(ar(`${ANY}.noNumber`));
    const returned = render(materialReturned());
    expect(title(returned)).toBe('MR-2027-000001');
    expect(headerOf(returned)).toContain(ar(`${ANY}.status.draft`));
  });

  it('says each status by a purchase request’s pill, the one word for both kinds', () => {
    for (const status of ADMINISTRATION_MATERIAL_REQUEST_STATUSES) {
      const html = render(materialDetail({ status }));
      expect(headerOf(html), status).toContain(
        renderToStaticMarkup(
          <StatusBadge
            tone={PURCHASE_REQUEST_STATUS_TONE[status]}
            label={ar(`${ANY}.status.${status}`)}
          />,
        ),
      );
    }
  });

  it('is mounted afresh for each request, and stays within a phone', () => {
    expect(SOURCE).toContain('return <MaterialRequestRecord key={id} id={id} />;');
    expect(SOURCE).toContain('<div className="grid grid-cols-1 gap-4 lg:grid-cols-3">');
  });

  it('says in the shared panel that it could not be read, with a retry, or is out of reach', async () => {
    const read = vi.mocked(requestsApi.getMaterialRequest);
    read.mockResolvedValue(materialDetail());
    expect(render(null)).toContain(ar('common.retry'));
    vi.mocked(RecordErrorState).mock.lastCall?.[0].onRetry();
    await vi.waitFor(() => expect(read).toHaveBeenCalledWith('mr-1'));
    expect(render(null)).not.toContain('<h1');
    // A re-read that is refused takes the record away: it is out of the reader's reach now.
    for (const status of [403, 404]) {
      const gone = render(materialDetail(), [VIEW], { failure: new ApiError('X', 'x', status) });
      expect(gone, String(status)).not.toContain('<h1');
      expect(gone, String(status)).toContain(ar('common.retry'));
    }
    const missing = new ApiError(ErrorCodes.NOT_FOUND, 'x', 404);
    expect(withBranchChosen(() => render(null, [VIEW], { failure: missing }))).toContain(
      `${errorMessage(missing, 'ar')} ${ar('administration.refusals.otherBranch')}`,
    );
  });

  it('outlives a re-read that came to nothing, and says so with a retry', async () => {
    const html = render(materialDetail(), [VIEW], { failure: new ApiError('X', 'x', 503) });
    expect(title(html)).toBe('MR-2027-000001');
    const unread = html.split('data-material-unread=""')[1]?.split('</div>')[0] ?? '';
    expect(unread).toContain(ar(`${ANY}.unread`));
    expect(unread).toContain(ar('common.retry'));
    expect(render()).not.toContain('data-material-unread');
    // Its files hold their own acts while what stands may be out of date, or is being read again.
    const handed = () => vi.mocked(DocumentAttachments).mock.lastCall?.[0];
    expect(handed()).toMatchObject({ unread: false, rereading: false });
    render(materialDetail(), [VIEW], { failure: new ApiError('X', 'x', 503) });
    expect(handed()).toMatchObject({ unread: true, rereading: false });
    render(materialDetail(), [VIEW], { rereading: true });
    expect(handed()).toMatchObject({ unread: false, rereading: true });
    // Lost with the connection, the re-read waits: it has read nothing yet.
    const actual = vi.mocked(useMaterialRequest).getMockImplementation();
    vi.mocked(useMaterialRequest).mockImplementationOnce(
      (id) => ({ ...actual?.(id), isPaused: true }) as never,
    );
    render();
    expect(handed()).toMatchObject({ rereading: true });
  });
});

describe('what it says of the request', () => {
  it('is who asks, of which store, when, and the notes', () => {
    const html = render();
    expect(fact(html, f('requester'))).toBe('سمير عادل');
    expect(fact(html, f('employeeCode'))).toBe('9910052');
    expect(fact(html, f('jobTitle'))).toBe('أخصائي خدمة عملاء');
    expect(fact(html, f('department'))).toBe('خدمة العملاء');
    expect(fact(html, ar(`${STOCK}.fields.warehouse`))).toBe('مخزن القاهرة الرئيسي');
    expect(fact(html, ar(`${STOCK}.fields.warehouseCode`))).toBe('CAI-01');
    for (const code of ['9910052', 'CAI-01'])
      expect(html).toContain(`<span dir="ltr">${code}</span>`);
    expect(fact(html, f('branch'))).toBe('فرع القاهرة');
    expect(fact(html, f('businessDate'))).toBe(formatYmd('2027-01-03', 'ar'));
    expect(fact(html, f('notes'))).toBe('لمكتب الاستقبال');
    // What HR did not say, and what a draft has not said yet, are dashes.
    const bare = render(
      materialDraft({
        notes: null,
        departmentName: null,
        requester: {
          employeeCode: null,
          jobTitle: null,
          departmentId: 'd-1',
          departmentName: null,
        },
      }),
    );
    for (const key of ['employeeCode', 'jobTitle', 'department', 'businessDate', 'notes']) {
      expect(fact(bare, f(key)), key).toBe('—');
    }
    expect(bare).not.toContain('data-material-stamps');
  });

  it('is how much the store gave once it is approved or closed, and nothing of it before or otherwise', () => {
    const label = ar(`${P}.fields.issueStatus`);
    expect(fact(render(), label)).toBe(ar(`${P}.issueStatus.partiallyIssued`));
    const says = ADMINISTRATION_MATERIAL_REQUEST_STATUSES.filter((status) =>
      render(materialDetail({ status })).includes(`>${label}</dt>`),
    );
    expect(says).toEqual(['approved', 'closed']);
  });

  it('is each step it went through, by whom and why, and none it did not', () => {
    // Its requester's name as the request holds it, never the directory's of today.
    const sent = [
      [f('submittedAt'), day('2027-01-03T09:00:00.000Z')],
      [f('submittedBy'), 'سمير عادل'],
    ];
    expect(stamps(render())).toEqual([
      ...sent,
      [f('approvedAt'), day('2027-01-04T10:00:00.000Z')],
      [f('decidedBy'), 'كريم فؤاد'],
    ]);
    expect(stamps(render(materialPending()))).toEqual(sent);
    expect(stamps(render(materialReturned()))).toEqual([
      ...sent,
      [f('returnedAt'), day('2027-01-04T09:00:00.000Z')],
      [f('returnedBy'), 'كريم فؤاد'],
      [f('returnReason'), 'راجعوا الكمية'],
    ]);
  });

  it('says the day the store had given all of it, and nobody beside it, since nobody closes a request', () => {
    const at = '2027-01-06T12:00:00.000Z';
    const given: Partial<Detail> = { status: 'closed', lines: [materialLine({ issuedQty: 9 })] };
    const before = stamps(render(materialDetail(given)));
    expect(before.map(([label]) => label)).not.toContain(f('closedAt'));
    expect(stamps(render(materialDetail({ ...given, closedAt: at })))).toEqual([
      ...before,
      [f('closedAt'), day(at)],
    ]);
  });

  it('says under whose name what was left was cancelled, by whom and why, before the day it closed (P6.W5a)', () => {
    const at = '2027-01-05T11:00:00.000Z';
    const closedAt = '2027-01-06T12:00:00.000Z';
    const before = stamps(render());
    const cancelled = (over: Partial<Detail>): [string, string][] =>
      stamps(
        render(
          materialDetail({
            remainderCancelledAt: at,
            remainderCancelledByUserId: 'u-manager',
            remainderCancelReason: 'نفد من السوق',
            ...over,
          }),
        ),
      );
    for (const door of ADMINISTRATION_MATERIAL_REQUEST_REMAINDER_DOORS) {
      const word = (part: string): string => ar(`${P}.fields.remainder.${door}.${part}`);
      const said = [
        [word('at'), day(at)],
        [word('by'), 'كريم فؤاد'],
        [word('reason'), 'نفد من السوق'],
      ];
      // It may still be issued where a part was cancelled, and it closes with the last of it.
      expect(cancelled({ remainderCancelledAs: door }), door).toEqual([...before, ...said]);
      expect(
        cancelled({ remainderCancelledAs: door, status: 'closed', closedAt }),
        `${door}, closed`,
      ).toEqual([...before, ...said, [f('closedAt'), day(closedAt)]]);
    }
    expect(cancelled({ remainderCancelledByUserId: 'u-gone' })[before.length + 1]?.[1]).toBe('—');
  });

  it('gives a rejection the words of the step that rejected it, and a dash once its chain is gone', () => {
    const at = '2027-01-04T11:00:00.000Z';
    const trail = materialTrail({ currentStep: null, viewerMayDecide: false });
    const rejected = (approvalTrail: Detail['approvalTrail']): [string, string][] =>
      stamps(
        render(
          materialPending({
            status: 'rejected',
            rejectedAt: at,
            rejectedByUserId: 'u-manager',
            approvalTrail,
          }),
        ),
      ).slice(2);
    const why = (reason: string) => [
      [f('rejectedAt'), day(at)],
      [f('decidedBy'), 'كريم فؤاد'],
      [f('rejectionReason'), reason],
    ];
    const first = trail.steps.map((step, index) =>
      index === 0 ? { ...step, outcome: 'rejected' as const, comment: 'الكمية كبيرة' } : step,
    );
    expect(rejected({ ...trail, steps: first })).toEqual(why('الكمية كبيرة'));
    // Never the words of one that approved it before.
    const later = trail.steps.map((step, index) =>
      index === 0
        ? { ...step, outcome: 'approved' as const, comment: 'موافق' }
        : { ...step, outcome: 'rejected' as const, comment: 'الكمية كبيرة' },
    );
    expect(rejected({ ...trail, steps: later })).toEqual(why('الكمية كبيرة'));
    expect(rejected(null)).toEqual(why('—'));
  });

  it('says who cancelled it and why, the system where nobody did, and no reason where none is asked', () => {
    const at = '2027-01-05T11:00:00.000Z';
    const cancelled = (over: Partial<Detail>): [string, string][] =>
      stamps(
        render(
          materialDraft({
            status: 'cancelled',
            cancelledAt: at,
            cancelledByUserId: 'u-manager',
            ...over,
          }),
        ),
      );
    const when = [f('cancelledAt'), day(at)];
    expect(cancelled({ cancelReason: 'لم نعد نحتاجه' })).toEqual([
      when,
      [f('cancelledBy'), 'كريم فؤاد'],
      [f('cancelReason'), 'لم نعد نحتاجه'],
    ]);
    // Its requester cancelled a draft that never took a number: no reason is asked, so none is missing.
    expect(cancelled({})).toEqual([when, [f('cancelledBy'), 'كريم فؤاد']]);
    // A draft whose requester left the company: nobody cancelled it.
    expect(cancelled({ cancelledByUserId: null })).toEqual([
      when,
      [f('cancelledBy'), ar('timeline.actor.system')],
    ]);
    // An account gone since is a dash, and never the system.
    expect(cancelled({ cancelledByUserId: 'u-gone' })).toEqual([when, [f('cancelledBy'), '—']]);
  });

  it('is who returned a draft, and why, and no longer once it was submitted again', () => {
    const notice = (request: Detail): string | undefined =>
      render(request).split('data-material-returned=""')[1]?.split('</div>')[0];
    const said = notice(materialReturned()) ?? '';
    expect(said).toContain(ar(`${ANY}.returnedNotice`));
    expect(said).toContain('<span dir="auto">راجعوا الكمية</span>');
    expect(said).toContain(`${f('returnedBy')}: <span dir="auto">كريم فؤاد</span>`);
    expect(notice(materialDraft())).toBeUndefined();
    const again = materialPending({ returnedAt: '2027-01-04T09:00:00.000Z', returnReason: 'سبب' });
    expect(notice(again)).toBeUndefined();
  });

  it('puts the chain and the earlier rounds beside it, and takes the row where there is neither', () => {
    const wide = (html: string): number => (html.match(/class="[^"]*lg:col-span-3/gu) ?? []).length;
    const alone = render(materialDraft());
    expect(alone).not.toContain(ar('approvals.title'));
    expect(alone).not.toContain('lg:row-span-2');
    expect(wide(alone)).toBe(3);
    const waiting = render(materialPending());
    expect(waiting).toContain(ar('approvals.title'));
    expect(waiting).toContain('lg:row-span-2');
    // The lines alone keep the whole row.
    expect(wide(waiting)).toBe(1);
    const rounds = render(
      materialPending({ approvalTrail: null, approvalRounds: [returnedRound()] }),
    );
    expect(rounds).toContain('data-approval-round="1"');
    expect(rounds).not.toContain(ar('approvals.title'));
    expect(wide(rounds)).toBe(1);
  });
});

describe('its lines', () => {
  const L = (key: string): string => ar(`${ANY}.lines.${key}`);
  const cells = (html: string, itemCode: string): string[] => rowOf(html, itemCode).map(text);
  const n = (qty: number): string => formatNumber(qty, 'ar');
  const ASKED = ['itemCode', 'item', 'unit', 'qty', 'cut'].map(L);

  it('say what is asked and what was lowered of it, and what the store gave once it may give', () => {
    const html = render();
    expect(headings(html)).toEqual([
      ...ASKED,
      ar(`${P}.lines.issued`),
      ar(`${P}.lines.left`),
      L('notes'),
    ]);
    // Ten asked, one lowered and four given: five are left.
    expect(cells(html, 'ITM-00001')).toEqual([
      'ITM-00001',
      'ورق تصوير',
      'رزمة',
      n(10),
      n(1),
      n(4),
      n(5),
      'مقاس A4',
    ]);
    expect(cells(html, 'ITM-00002')).toEqual([
      'ITM-00002',
      'أقلام جاف',
      'علبة',
      n(5),
      '—',
      '—',
      n(5),
      '—',
    ]);
    expect(rowOf(html, 'ITM-00001')[0]).toContain('dir="ltr"');
    expect(rowOf(html, 'ITM-00001')[7]).toBe('<span dir="auto">مقاس A4</span>');
    // Eight columns at the lower floor, so that they fit a desktop's page beside the menu.
    expect(html).toContain('min-width:52rem');
    // All of it given is a nought, which is what closes a request, and no dash.
    const given = materialDetail({ status: 'closed', lines: [materialLine({ issuedQty: 9 })] });
    expect(cells(render(given), 'ITM-00001').slice(5, 7)).toEqual([n(9), n(0)]);
    // Before its approval, and where it ended without one, there is nothing to say of that.
    for (const status of ['draft', 'pendingApproval', 'rejected', 'cancelled'] as const) {
      expect(headings(render(materialDetail({ status }))), status).toEqual([...ASKED, L('notes')]);
    }
    const unitless = materialDetail({ lines: [materialLine({ unitName: null })] });
    expect(cells(render(unitless), 'ITM-00001')[2]).toBe('—');
  });

  it('say that a draft has none yet', () => {
    expect(render(materialDraft({ lines: [] }))).toContain(ar(`${ANY}.noLines`));
  });

  it('say what holds a submission back: an item retired since, or counted in another unit', () => {
    const now = { unitId: 'u-case', unitName: { ar: 'كرتونة', en: 'Case' } };
    const html = render(
      materialDraft({
        lines: [
          materialLine({ unitNow: now }),
          materialUntouched({ unitNow: { ...now, unitName: null }, itemInactive: true }),
        ],
      }),
    );
    const said = [...html.matchAll(/data-material-unit="">([^<]*)</gu)].map(([, words]) => words);
    expect(said).toEqual([
      ar(`${P}.lines.unitNow`, { unit: '\u2068كرتونة\u2069' }),
      ar(`${P}.lines.unitChanged`),
    ]);
    // Beside the unit it was written in, which still says what the quantity means.
    expect(html).toContain('رزمة<span class="block');
    expect(cells(html, 'ITM-00001')[1]).toBe('ورق تصوير');
    expect(cells(html, 'ITM-00002')[1]).toBe(`أقلام جاف${ar('administration.status.inactive')}`);
    expect(render(materialDraft())).not.toContain('data-material-unit');
  });
});

describe('the issues written of it', () => {
  const TITLE = ar('administration.nav.stockIssues');
  /** Whether they were asked for on the last drawing. */
  const asked = (): unknown => vi.mocked(useRequestStockIssues).mock.lastCall;

  it('stand under its lines once it is approved or closed, and are not asked for before', () => {
    for (const status of ADMINISTRATION_MATERIAL_REQUEST_STATUSES) {
      const html = render(materialDetail({ status }), [VIEW], { issues: [requestIssue()] });
      const said = status === 'approved' || status === 'closed';
      expect(asked(), status).toEqual(['mr-1', said]);
      expect(html.includes(`>${TITLE}</h3>`), status).toBe(said);
      expect(html.includes('ISS-2027-000001'), status).toBe(said);
    }
    const html = render(undefined, undefined, { issues: [requestIssue()] });
    expect(html.indexOf(`>${TITLE}</h3>`)).toBeGreaterThan(html.indexOf('ITM-00002'));
  });

  it('have the record asked again where their read is refused, for the request is out of reach then', async () => {
    const reread = vi.mocked(requestsApi.getMaterialRequest);
    reread.mockResolvedValue(materialDetail());
    /** What the page runs once their read came to `error`. */
    const after = (error: Error | null, request = materialDetail()): void => {
      vi.mocked(useRequestStockIssues).mockReturnValueOnce({
        data: undefined,
        error,
        isFetching: false,
        refetch: vi.fn(),
      } as unknown as ReturnType<typeof useRequestStockIssues>);
      render(request);
      for (const { effect, deps } of state.effects) if (deps[0] === error) effect();
    };
    after(new ApiError(ErrorCodes.INTERNAL, 'x', 503));
    after(null);
    expect(reread).not.toHaveBeenCalled();
    after(new ApiError(ErrorCodes.FORBIDDEN, 'x', 403));
    await vi.waitFor(() => expect(reread).toHaveBeenCalledExactlyOnceWith('mr-1'));
    after(new ApiError(ErrorCodes.NOT_FOUND, 'x', 404));
    await vi.waitFor(() => expect(reread).toHaveBeenCalledTimes(2));
  });
});

describe('its files', () => {
  const ADD = 'data-material-files-add';
  const handed = () => {
    const props = vi.mocked(DocumentAttachments).mock.lastCall?.[0];
    if (props === undefined) throw new Error('no files card');
    return props;
  };

  it('stand on every record, and change only where the edit or the submission is offered', () => {
    const offered = (over: Partial<Detail>): boolean =>
      render(materialDraft(over), [VIEW, CREATE]).includes(ADD);
    expect(offered({})).toBe(true);
    expect(offered({ availableActions: [act('edit', EDIT)] })).toBe(true);
    expect(offered({ availableActions: [act('submit', CREATE)] })).toBe(true);
    expect(
      offered({
        availableActions: [act('edit', EDIT, 'outOfReach'), act('submit', CREATE, 'outOfReach')],
      }),
    ).toBe(false);
    for (const html of [render(), render(materialPending())]) {
      expect(html).toContain(requestFile().label);
      expect(html).not.toContain(ADD);
    }
    expect(render(materialDetail({ attachments: [] }))).toContain(ar(`${ANY}.attachments.none`));
  });

  it('are the request’s own: its words, what a file may be, and its calls', async () => {
    render(materialDraft(), [VIEW, CREATE]);
    const { of, takes, words, add, remove, load } = handed();
    expect(of).toBe('material');
    expect(takes).toEqual({
      mimes: ADMINISTRATION_REQUEST_ATTACHMENT_MIMES,
      maxMb: ADMINISTRATION_REQUEST_ATTACHMENT_MAX_MB,
    });
    expect(words).toEqual({
      ...Object.fromEntries(
        ['title', 'none', 'full', 'removeBody', 'unconfirmed'].map((key) => [
          key,
          ar(`${ANY}.attachments.${key}`),
        ]),
      ),
      // What a file of it may be is its own: the purchase request's examples are of something bought.
      labelHint: ar(`${P}.attachments.labelHint`),
      ...Object.fromEntries(
        ['stale', 'staleUnread', 'moved'].map((key) => [key, ar(`${ANY}.refusals.${key}`)]),
      ),
    });
    const file = new File(['x'], 'photo.pdf', { type: 'application/pdf' });
    const added = { id: 'mr-1', file, label: 'صورة الجهاز', version: 1 };
    await add.mutateAsync(added);
    expect(requestsApi.addMaterialRequestAttachment).toHaveBeenCalledExactlyOnceWith(added);
    const removed = { id: 'mr-1', attachmentId: 'f-1', version: 1 };
    await remove.mutateAsync(removed);
    expect(requestsApi.removeMaterialRequestAttachment).toHaveBeenCalledExactlyOnceWith(removed);
    void load('f-1');
    expect(requestsApi.fetchMaterialRequestAttachment).toHaveBeenCalledExactlyOnceWith(
      'mr-1',
      'f-1',
    );
  });

  it('say on a 204 that the request is out of reach, and read it again for a scan', async () => {
    const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
    const reread = vi.mocked(requestsApi.getMaterialRequest);
    reread.mockResolvedValue(materialDraft());
    render(materialDraft(), [VIEW, CREATE]);
    const { say, onScanPending } = handed();
    say('the outcome', materialDraft());
    expect(success).toHaveBeenLastCalledWith('the outcome');
    say('the outcome', undefined);
    expect(success).toHaveBeenLastCalledWith('the outcome', ar(`${ANY}.outcomes.gone`));
    onScanPending();
    await vi.waitFor(() => expect(reread).toHaveBeenCalledWith('mr-1'));
  });
});

describe('its acts', () => {
  const ALL = ADMINISTRATION_MATERIAL_REQUEST_ACTIONS.map((key) => act(key, CREATE));
  const DIALOGS = {
    submit: SubmitMaterialRequestDialog,
    decide: DecideMaterialRequestDialog,
    return: ReturnMaterialRequestDialog,
    cancel: CancelMaterialRequestDialog,
    cancelRemainder: CancelMaterialRequestRemainderDialog,
  } as const;
  /** The acts drawn in one place: the header, or the approval panel. */
  const actsIn = (html: string): string[] =>
    [...html.matchAll(/<button[^>]*data-material-act="([a-zA-Z]+)"[^>]*>/gu)].map(
      (m) => `${m[1] ?? ''}:${m[0].includes('disabled=""') ? 'off' : 'on'}`,
    );
  const reasonsIn = (html: string): string[] =>
    [...html.matchAll(/data-act-reason=""[^>]*>([^<]*)</gu)].map((m) => m[1] ?? '');
  /** The approval panel: what follows its title, as far as the next card's. */
  const panelOf = (html: string): string =>
    html.split(`>${ar('approvals.title')}</h3>`)[1]?.split('</h3>')[0] ?? '';
  const buttonOf = (key: string): Record<string, unknown> => {
    const button = page.buttons.find((props) => props['data-material-act'] === key);
    if (button === undefined) throw new Error(`no button «${key}»`);
    return button;
  };

  it('are those the server listed, whatever the status, the edit first', () => {
    const listed = [...ALL].reverse();
    for (const status of ADMINISTRATION_MATERIAL_REQUEST_STATUSES) {
      const html = render(materialDetail({ status, availableActions: listed }), [VIEW, CREATE]);
      // Whoever may cancel it withdraws nothing beside that.
      expect(actsIn(html), status).toEqual([
        'edit:on',
        'submit:on',
        'decide:on',
        'return:on',
        'cancel:on',
        'cancelRemainder:on',
        'issue:on',
      ]);
      expect(actsIn(render(materialDetail({ status, availableActions: [] }))), status).toEqual([]);
    }
    for (const [key, variant] of [
      ['edit', 'secondary'],
      ['submit', 'primary'],
      ['decide', 'primary'],
      ['return', 'secondary'],
      ['cancel', 'secondary'],
      ['issue', 'primary'],
    ] as const) {
      render(materialDraft({ availableActions: ALL }));
      expect(buttonOf(key), key).toMatchObject({ variant, children: ar(`${ANY}.acts.${key}`) });
    }
  });

  it('stand in the approval panel for the decision and the return, while it offers them', () => {
    const availableActions = [
      act('decide', APPROVE),
      act('return', APPROVE),
      act('cancel', CANCEL),
    ];
    const offered = render(materialPending({ availableActions }), [VIEW, APPROVE]);
    expect(actsIn(headerOf(offered))).toEqual(['cancel:on']);
    expect(actsIn(panelOf(offered))).toEqual(['decide:on', 'return:on']);
    expect(actsIn(offered)).toHaveLength(3);
    // The panel takes no decision from this reader: the header draws both.
    const approvalTrail = materialTrail({ viewerMayDecide: false });
    const barred = render(materialPending({ availableActions, approvalTrail }), [VIEW, APPROVE]);
    expect(actsIn(headerOf(barred))).toEqual(['decide:on', 'return:on', 'cancel:on']);
    expect(actsIn(barred)).toHaveLength(3);
  });

  it('say why they are held in words under their buttons, each reason once', () => {
    const why = (reason: string): string => ar(`${ANY}.reasons.${reason}`);
    const held = render(
      materialPending({
        availableActions: [
          act('decide', APPROVE, 'separationOfDuties'),
          act('return', APPROVE, 'separationOfDuties'),
          act('withdraw', CREATE, 'decided'),
        ],
      }),
      [VIEW, APPROVE],
    );
    expect(actsIn(held).sort()).toEqual(['decide:off', 'return:off', 'withdraw:off']);
    expect(reasonsIn(headerOf(held))).toEqual([why('decided')]);
    expect(reasonsIn(panelOf(held))).toEqual([why('separationOfDuties')]);
    expect(held).toContain(`title="${why('decided')}"`);
    // A stock issue in draft holds the cancel of one that is to be issued, and its next issue is held by none.
    const drafted = render(
      materialDetail({
        status: 'approved',
        availableActions: [act('cancel', CANCEL, 'draftIssue'), act('issue', ISSUE)],
      }),
      [VIEW, CANCEL],
    );
    expect(actsIn(drafted)).toEqual(['cancel:off', 'issue:on']);
    expect(reasonsIn(headerOf(drafted))).toEqual([why('draftIssue')]);
    // One that may be done says nothing.
    expect(
      reasonsIn(render(materialPending({ availableActions: [act('decide', APPROVE)] }))),
    ).toEqual([]);
  });

  it('name the cancel of what is left by whose act it is: the key it is listed under (P6.W5a)', () => {
    const named = (permission: string, reason?: string): string => {
      const availableActions = [act('cancelRemainder', permission, reason)];
      const html = render(materialDetail({ availableActions }), [VIEW, CANCEL, ISSUE]);
      expect(actsIn(headerOf(html))).toEqual([`cancelRemainder:${reason ? 'off' : 'on'}`]);
      expect(buttonOf('cancelRemainder')).toMatchObject({ variant: 'secondary' });
      expect(reasonsIn(headerOf(html))).toEqual(reason ? [ar(`${ANY}.reasons.${reason}`)] : []);
      return String(buttonOf('cancelRemainder').children);
    };
    const department = ar(`${P}.acts.cancelRemainder.department`);
    const keeper = ar(`${P}.acts.cancelRemainder.keeper`);
    expect(department).not.toBe(keeper);
    expect(named(CANCEL)).toBe(department);
    expect(named(ISSUE)).toBe(keeper);
    // Before the store gave any of it, its keeper sees the act held, and why.
    expect(named(ISSUE, 'nothingIssued')).toBe(keeper);
  });

  it('open a new stock issue on this request by the issue, and no dialog (P6.W3b)', () => {
    const offered = (reason?: string) =>
      materialDetail({ status: 'approved', availableActions: [act('issue', ISSUE, reason)] });
    render(offered(), [VIEW, ISSUE]);
    (buttonOf('issue').onClick as () => void)();
    expect(navigate).toHaveBeenCalledExactlyOnceWith(
      '/administration/stock-issues/new?materialRequestId=mr-1',
    );
    expect(state.open).toBeNull();
    expect(render(offered(), [VIEW, ISSUE])).not.toContain('role="dialog"');
    // Whoever writes issues at other stores sees it held, and why.
    const held = render(offered('outOfReach'), [VIEW, ISSUE]);
    expect(actsIn(headerOf(held))).toEqual(['issue:off']);
    expect(reasonsIn(headerOf(held))).toEqual([ar(`${ANY}.reasons.outOfReach`)]);
  });

  it('open the draft’s editor by the edit, and no dialog', () => {
    const request = materialDraft();
    render(request, [VIEW, CREATE]);
    (buttonOf('edit').onClick as () => void)();
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/administration/material-requests/mr-1/edit');
    expect(state.open).toBeNull();
    expect(render(request, [VIEW, CREATE])).not.toContain('role="dialog"');
    // Held, it says why, and leads nowhere.
    const held = act('edit', EDIT, 'outOfReach');
    const html = render(materialDraft({ availableActions: [held] }), [VIEW, CREATE]);
    expect(actsIn(html)).toEqual(['edit:off']);
    expect(reasonsIn(html)).toEqual([ar(`${ANY}.reasons.outOfReach`)]);
  });

  it('open their dialog on the live record, and close it alone', () => {
    const request = materialDetail({ availableActions: ALL });
    for (const [key, Dialog] of Object.entries(DIALOGS)) {
      const dialog = vi.mocked(Dialog as typeof SubmitMaterialRequestDialog);
      render(request);
      expect(dialog.mock.lastCall?.[0].open, key).toBe(false);
      (buttonOf(key).onClick as () => void)();
      expect(render(request), key).toContain('role="dialog"');
      expect(dialog.mock.lastCall?.[0], key).toMatchObject({ open: true, request });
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

  it('give the requester’s withdrawal the cancel’s dialog, by its own word', () => {
    const request = materialPending({ availableActions: [act('withdraw', CREATE)] });
    const dialog = vi.mocked(CancelMaterialRequestDialog);
    render(request, [VIEW, CREATE]);
    expect(dialog.mock.lastCall?.[0]).toMatchObject({ open: false, act: 'cancel' });
    (buttonOf('withdraw').onClick as () => void)();
    render(request, [VIEW, CREATE]);
    expect(dialog.mock.lastCall?.[0]).toMatchObject({ open: true, act: 'withdraw' });
    dialog.mock.lastCall?.[0].onClose();
    expect(state.open).toBeNull();
  });

  it('are told how the record was last read: failed, being read, or waiting for the connection', () => {
    const told = (): unknown[] =>
      [...Object.values(DIALOGS), DocumentAttachments].map((watched) => {
        const props = vi.mocked(watched as typeof SubmitMaterialRequestDialog).mock.lastCall?.[0];
        return { unread: props?.unread, rereading: props?.rereading };
      });
    const all = (read: unknown): unknown[] => Array.from({ length: 6 }, () => read);
    render(materialPending());
    expect(told()).toEqual(all({ unread: false, rereading: false }));
    render(materialPending(), [VIEW], { failure: new ApiError(ErrorCodes.INTERNAL, 'x', 503) });
    expect(told()).toEqual(all({ unread: true, rereading: false }));
    render(materialPending(), [VIEW], { rereading: true });
    expect(told()).toEqual(all({ unread: false, rereading: true }));
    // The connection dropped with the answer: the re-read is held until it is back, and read nothing.
    vi.mocked(useMaterialRequest).mockReturnValueOnce({
      data: materialPending(),
      isPending: false,
      isFetching: false,
      isPaused: true,
      error: null,
      refetch: vi.fn(),
    } as never);
    render(materialPending());
    expect(told()).toEqual(all({ unread: false, rereading: true }));
  });
});
