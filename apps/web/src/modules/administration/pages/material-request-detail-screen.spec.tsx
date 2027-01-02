// One material request's record, proven against what it renders (P6 plan §9.4; P6.W1a): its number, or the
// words of one without, as the title under the module and the register; who asks, of which store, and each
// step it went through, a cancel of the system's own among them; each line, with what was lowered of it
// and, once it is approved, what the store gave and has still to give; its files; the chain and the earlier
// rounds; a returned draft's notice; and a record that outlives a re-read which failed, says so with a
// retry, and goes once one is refused.
//
// The suite runs in node with no DOM, so nothing is pressed in a page: what each part was handed is read,
// and a case runs what a press would run.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as QueriesModule from '../api/material-requests-queries';
import type * as FilesModule from '../components/DocumentAttachments';
import type * as ErrorModule from '../components/RecordErrorState';
import {
  ADMINISTRATION_MATERIAL_REQUEST_STATUSES,
  ADMINISTRATION_REQUEST_ATTACHMENT_MAX_MB,
  ADMINISTRATION_REQUEST_ATTACHMENT_MIMES,
  ErrorCodes,
  type AdministrationMaterialRequestDetailDto,
} from '@ecms/contracts';
import { directoryKey } from '../../../platform/directory';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatDate, formatNumber } from '../../../shared/lib/format';
import { StatusBadge } from '../../../shared/ui/Badge';
import { toast } from '../../../shared/ui/toast/toast-store';
import { materialRequestKey } from '../api/administration-keys';
import * as requestsApi from '../api/material-requests-api';
import { useMaterialRequest } from '../api/material-requests-queries';
import { DocumentAttachments } from '../components/DocumentAttachments';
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
import { MaterialRequestDetailPage } from './MaterialRequestDetailPage';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('../components/DocumentAttachments', async (importOriginal) => {
  const actual = await importOriginal<typeof FilesModule>();
  return { ...actual, DocumentAttachments: vi.fn(actual.DocumentAttachments) };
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

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'MaterialRequestDetailPage.tsx'), 'utf8');

type Detail = AdministrationMaterialRequestDetailDto;

const VIEW = 'administrationMaterialRequest.view';
const CREATE = 'administrationMaterialRequest.create';
const UPDATE = 'administrationMaterialRequest.update';
const APPROVE = 'administrationMaterialRequest.approve';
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
  }: {
    /** What the last read of the record met, over the one held: a re-read that came to nothing. */
    failure?: Error;
    rereading?: boolean;
  } = {},
): string => {
  const key = materialRequestKey('mr-1');
  return renderScreen({
    element: <MaterialRequestDetailPage />,
    route: '/administration/material-requests/:id',
    path: '/administration/material-requests/mr-1',
    keys,
    seed: [...(request === null ? [] : [[key, request] as const]), MANAGER, REQUESTER],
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

  it('offers no act yet, whatever the server lists', () => {
    // Its dialogs come with P6.W1b, its editor with P6.W2: a button before them would lead nowhere.
    const html = render(materialPending({ availableActions: [act('decide', APPROVE)] }), [
      VIEW,
      APPROVE,
    ]);
    expect(headerOf(html)).not.toContain('<button');
    expect(SOURCE).not.toMatch(/availableActions|Dialog\b/u);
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
    expect(offered({ availableActions: [act('edit', UPDATE)] })).toBe(true);
    expect(offered({ availableActions: [act('submit', CREATE)] })).toBe(true);
    expect(
      offered({
        availableActions: [act('edit', UPDATE, 'outOfReach'), act('submit', CREATE, 'outOfReach')],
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
