// One purchase request's record and its act dialogs, proven against what they render (P2 plan §4.4,
// §8.6, §9.5): the number — or «مسودة» — as the title, under the module and the register, the
// register's crumb a link only for a reader who may open it; the status beside the crumbs; one
// button per act the server listed, enabled, or disabled with its reason's words, and nothing the
// server did not list; the decision and the return in the approval panel while it offers them,
// else in the header; a withdrawal hidden beside an enabled cancel; a returned draft's notice; the
// facts and the outcome stamps, who decided read from the trail; the lines with their cuts; the
// earlier rounds, a rung named by its caption or its position; the shared loading and error
// panels; a record, with the dialog open on it, that outlives a re-read which failed, says so with a
// retry, and goes once one is refused; and each dialog — its title, its sentence, its required reason
// where the act needs one, its own confirm word, and a refusal in the reader's words.
//
// The suite runs in node with no DOM, so nothing is pressed in a page. For the record that outlives a
// failed re-read, React's `useState` is replaced by one that opens a dialog (`state.open`), and the
// buttons, the dialogs and the files' card are watched, as the RFQ record's spec does.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as RemainderDialogModule from '../components/CancelRemainderDialog';
import type * as FilesModule from '../components/PurchaseRequestAttachments';
import type * as DialogsModule from '../components/PurchaseRequestActionDialogs';
import {
  ADMINISTRATION_REQUEST_ATTACHMENT_MIMES,
  ErrorCodes,
  type AdministrationPurchaseRequestDetailDto,
} from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatDate } from '../../../shared/lib/format';
import { directoryKey } from '../../../platform/directory';
import { purchaseRequestKey } from '../api/administration-keys';
import * as requestsApi from '../api/purchase-requests-api';
import { requestRefusalAlert, requestRefusalSentences } from '../lib/refusals';
import { ar, headings, renderScreen, rowOf, text, withBranchChosen } from '../screen-fixtures';
import {
  act,
  pendingTrail,
  purchaseRequestDetail,
  requestFile,
  requestLine,
} from '../purchase-request-fixtures';
import {
  fileAllowed,
  fileRefusal,
  fileWriteGoneAfterRefusal,
  mayChangeFiles,
  removalFocus,
} from '../components/DocumentAttachments';
import {
  PurchaseRequestAttachments,
  isolatedLabel,
} from '../components/PurchaseRequestAttachments';
import {
  CancelPurchaseRequestDialog,
  DecidePurchaseRequestDialog,
  RefusalSentences,
  ReturnPurchaseRequestDialog,
  SubmitPurchaseRequestDialog,
} from '../components/PurchaseRequestActionDialogs';
import { closingFocus, openingFocus } from '../components/AdministrationDialogFrame';
import { CancelPurchaseRequestRemainderDialog } from '../components/CancelRemainderDialog';
import { PurchaseRequestDetailPage } from './PurchaseRequestDetailPage';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
const state = vi.hoisted(() => ({
  /** Which act's dialog the page holds open. */
  open: null as string | null,
  /** The page's own `useState(null)` is the first of a drawing. */
  asked: true,
  /** The buttons as the last drawing drew them. */
  buttons: [] as Record<string, unknown>[],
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
      state.buttons.push({ ...props });
      return actual.Button(props);
    },
  };
});
vi.mock('../components/PurchaseRequestActionDialogs', async (importOriginal) => {
  const actual = await importOriginal<typeof DialogsModule>();
  return {
    ...actual,
    SubmitPurchaseRequestDialog: vi.fn(actual.SubmitPurchaseRequestDialog),
    DecidePurchaseRequestDialog: vi.fn(actual.DecidePurchaseRequestDialog),
    ReturnPurchaseRequestDialog: vi.fn(actual.ReturnPurchaseRequestDialog),
    CancelPurchaseRequestDialog: vi.fn(actual.CancelPurchaseRequestDialog),
  };
});
vi.mock('../components/CancelRemainderDialog', async (importOriginal) => {
  const actual = await importOriginal<typeof RemainderDialogModule>();
  return {
    ...actual,
    CancelPurchaseRequestRemainderDialog: vi.fn(actual.CancelPurchaseRequestRemainderDialog),
  };
});
vi.mock('../components/PurchaseRequestAttachments', async (importOriginal) => {
  const actual = await importOriginal<typeof FilesModule>();
  return {
    ...actual,
    PurchaseRequestAttachments: vi.fn(actual.PurchaseRequestAttachments),
  };
});
vi.mock('../api/purchase-requests-api', async (importOriginal) => ({
  ...(await importOriginal<typeof requestsApi>()),
  getPurchaseRequest: vi.fn(),
}));

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'PurchaseRequestDetailPage.tsx'), 'utf8');
const DIALOGS = readFileSync(join(HERE, '../components/PurchaseRequestActionDialogs.tsx'), 'utf8');
const ACT_DIALOGS = readFileSync(join(HERE, '../components/act-dialogs.ts'), 'utf8');
const FRAME = readFileSync(join(HERE, '../../../shared/ui/FormDialog.tsx'), 'utf8');
// The request's card is the module's card of a document's files since P5.W1b.
const FILES = readFileSync(join(HERE, '../components/DocumentAttachments.tsx'), 'utf8');
// The dialog that shows a file, one for the module's files since P3.W2.
const VIEWER = readFileSync(join(HERE, '../../../shared/ui/StoredFileViewer.tsx'), 'utf8');
const QUERIES = readFileSync(join(HERE, '../api/purchase-requests-queries.ts'), 'utf8');

const VIEW = 'administrationPurchaseRequest.view';
const CREATE = 'administrationPurchaseRequest.create';
const EDIT = 'administrationPurchaseRequest.edit';
const APPROVE = 'administrationPurchaseRequest.approve';
const CANCEL = 'administrationPurchaseRequest.cancel';
const P = 'administration.purchaseRequests';

const render = (
  request: AdministrationPurchaseRequestDetailDto | null = purchaseRequestDetail(),
  keys: string[] = [VIEW],
  failing = false,
  more: readonly (readonly [readonly unknown[], unknown])[] = [],
  /** What the last read met: over the request held, a re-read that came to nothing. */
  failure?: Error,
): string => {
  state.asked = false;
  state.buttons = [];
  return renderScreen({
    element: <PurchaseRequestDetailPage />,
    route: '/administration/purchase-requests/:id',
    path: '/administration/purchase-requests/pr-1',
    keys,
    seed: request === null ? [...more] : [[purchaseRequestKey('pr-1'), request], ...more],
    failing: failing ? [purchaseRequestKey('pr-1')] : [],
    ...(failure === undefined ? {} : { failure }),
  });
};

/** A person as the platform's directory answers for them, cached as the record's read finds it. */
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

/** The opening tag of the fact whose `<dt>` says `label`: its width in the facts' grid. */
const factBox = (html: string, label: string): string => {
  const at = html.indexOf(`>${label}</dt>`);
  expect(at, label).toBeGreaterThan(-1);
  const open = html.lastIndexOf('<div', at);
  return html.slice(open, html.indexOf('>', open) + 1);
};

/** The act buttons drawn, in order, as `key:enabled`. */
const actsDrawn = (html: string): string[] =>
  [...html.matchAll(/<button[^>]*data-request-act="([a-zA-Z]+)"[^>]*>/gu)].map(
    (m) => `${m[1] as string}:${m[0].includes('disabled=""') ? 'off' : 'on'}`,
  );

/** The approval panel's markup — from its title to the lines' card that follows its column. */
const panelOf = (html: string): string => {
  const at = html.indexOf(`>${ar('approvals.title')}</h3>`);
  expect(at).toBeGreaterThan(-1);
  return html.slice(at, html.indexOf(`>${ar(`${P}.sections.lines`)}</h3>`, at));
};

const DRAFT = purchaseRequestDetail({
  number: null,
  status: 'draft',
  submittedAt: null,
  businessDate: null,
  submittedBy: null,
  approvalTrail: null,
  availableActions: [act('edit', EDIT), act('submit', CREATE), act('withdraw', VIEW)],
});

describe('the request’s record', () => {
  it('is a plain page that grows down, mounted afresh for each request, and fits a phone', () => {
    expect(SOURCE).toContain('<PageContainer>');
    expect(SOURCE).not.toContain('fullHeight');
    expect(SOURCE).toContain('return <PurchaseRequestRecord key={id} id={id} />;');
    expect(SOURCE).toContain('<div className="grid grid-cols-1 gap-4 lg:grid-cols-3">');
  });

  it('is titled with its number, under the module and the register, its status beside the crumbs', () => {
    const html = render();
    expect(html).toMatch(/<h1[^>]*>PR-2026-000014<\/h1>/u);
    expect(html).toContain('href="/administration"');
    expect(html).toContain('href="/administration/purchase-requests"');
    expect(html).toContain(ar(`${P}.status.pendingApproval`));
  });

  it('calls an unnumbered draft «مسودة», and one that ended unsubmitted «بلا رقم»', () => {
    expect(render(DRAFT, [VIEW, CREATE, EDIT])).toMatch(
      new RegExp(`<h1[^>]*>${ar(`${P}.unnumbered`)}</h1>`, 'u'),
    );
    const withdrawn = render({
      ...DRAFT,
      status: 'cancelled',
      cancelledAt: '2026-11-27T10:00:00.000Z',
      availableActions: [],
    });
    expect(withdrawn).toMatch(new RegExp(`<h1[^>]*>${ar(`${P}.noNumber`)}</h1>`, 'u'));
    expect(withdrawn).not.toContain(`>${ar(`${P}.unnumbered`)}<`);
  });

  it('gives the request card the whole row while there is no chain and no earlier round', () => {
    // A draft never submitted: nothing for the third column, so no blank third of the row.
    const draft = render(DRAFT, [VIEW, CREATE, EDIT]);
    expect(draft).toContain('lg:col-span-3');
    expect(draft).not.toContain('lg:col-span-2');
    // The request, its files (P2.W2) and its lines each take the row.
    expect(draft.match(/lg:col-span-3/gu)).toHaveLength(3);
    // Awaiting its approvers: the chain stands in the third column beside it.
    const pending = render();
    expect(pending).toContain('lg:col-span-2');
    expect(pending).toContain(ar('approvals.title'));
  });

  it('links the register only for a reader who may open it — an approver with the approve key alone does not', () => {
    const html = render(purchaseRequestDetail(), [APPROVE]);
    expect(html).toContain('href="/administration"');
    expect(html).not.toContain('href="/administration/purchase-requests"');
    expect(html).toContain(ar('administration.nav.purchaseRequests'));
  });

  it('shows the facts: the requester in their own direction, the code left to right, a day as itself', () => {
    const html = render();
    expect(fact(html, ar(`${P}.fields.requester`))).toContain('<span dir="auto">سمير عادل</span>');
    // The code reads left to right, isolated: its cell keeps the page's side.
    expect(fact(html, ar(`${P}.fields.employeeCode`))).toMatch(
      /^<dd class="[^"]*font-mono"><span dir="ltr">[^<]+<\/span><\/dd>$/u,
    );
    expect(text(fact(html, ar(`${P}.fields.jobTitle`)))).toBe('أخصائي شئون إدارية');
    expect(text(fact(html, ar(`${P}.fields.branch`)))).toBe('فرع القاهرة');
    expect(text(fact(html, ar(`${P}.fields.neededBy`)))).toContain('10');
    // Only the requester submits: the submitter is named by the requester's name.
    expect(fact(html, ar(`${P}.fields.submittedBy`))).toContain('سمير عادل');
    expect(text(fact(html, ar(`${P}.fields.notes`)))).toBe('—');
  });
});

describe('the record’s acts — what the server listed, and nothing else', () => {
  it('draws a draft’s edit, submission and withdrawal, the edit a route to the editor', () => {
    const html = render(DRAFT, [VIEW, CREATE, EDIT]);
    expect(actsDrawn(html)).toEqual(['edit:on', 'submit:on', 'withdraw:on']);
    expect(SOURCE).toContain(
      'onClick={() => navigate(`/administration/purchase-requests/${request.id}/edit`)}',
    );
    // A draft has no trail: the panel draws nothing.
    expect(html).not.toContain(ar('approvals.title'));
  });

  it('draws a listed act that is not enabled disabled, titled with its reason’s words', () => {
    const html = render(
      purchaseRequestDetail({
        ...DRAFT,
        availableActions: [
          act('edit', EDIT, 'notRequester'),
          act('submit', CREATE, 'notRequester'),
        ],
      }),
      [VIEW, CREATE, EDIT],
    );
    expect(actsDrawn(html)).toEqual(['edit:off', 'submit:off']);
    expect(html).toContain(`title="${ar(`${P}.reasons.notRequester`)}"`);
  });

  it('draws nothing the server did not list, whatever keys the reader holds', () => {
    const html = render(
      purchaseRequestDetail({ status: 'approved', approvalTrail: null, availableActions: [] }),
      [VIEW, CREATE, EDIT, APPROVE, CANCEL],
    );
    expect(actsDrawn(html)).toEqual([]);
  });

  it('puts the decision and the return in the approval panel while it offers them', () => {
    const html = render(
      purchaseRequestDetail({
        availableActions: [act('decide', APPROVE), act('return', APPROVE), act('cancel', CANCEL)],
      }),
      [VIEW, APPROVE, CANCEL],
    );
    const panel = panelOf(html);
    expect(panel).toContain('data-request-act="decide"');
    expect(panel).toContain('data-request-act="return"');
    expect(actsDrawn(html)).toEqual(['cancel:on', 'decide:on', 'return:on']);
    // The panel marks the rung it waits on.
    expect(panel).toContain(ar('approvals.waitingHere'));
    expect(html).not.toContain('data-chain-reason');
    // Held, it says why under them, once: no phone shows a button's title (P4.W3).
    const why = 'separationOfDuties';
    const held = render(
      purchaseRequestDetail({
        availableActions: [act('decide', APPROVE, why), act('return', APPROVE, why)],
      }),
      [VIEW, APPROVE],
    );
    expect(held.match(/data-chain-reason=""[^>]*>[^<]*/gu)).toEqual([
      expect.stringContaining(ar(`${P}.reasons.${why}`)),
    ]);
  });

  it('brings a listed decision up to the header, disabled, when the panel offers none', () => {
    const html = render(
      purchaseRequestDetail({
        approvalTrail: pendingTrail({ viewerMayDecide: false, viewerStep: null }),
        availableActions: [
          act('decide', APPROVE, 'notYourStep'),
          act('return', APPROVE, 'notYourStep'),
        ],
      }),
      [VIEW, APPROVE],
    );
    expect(actsDrawn(html)).toEqual(['decide:off', 'return:off']);
    expect(panelOf(html)).not.toContain('data-request-act');
    // Why stands under them there too, once.
    expect(html).toContain(`title="${ar(`${P}.reasons.notYourStep`)}"`);
    expect(html.match(/data-chain-reason=""[^>]*>[^<]*/gu)).toEqual([
      expect.stringContaining(ar(`${P}.reasons.notYourStep`)),
    ]);
  });

  it('offers the cancel of what is left to buy on a request partly ordered, in a dialog of its own (P4.W3)', () => {
    const partly = purchaseRequestDetail({
      status: 'approved',
      approvalTrail: null,
      lines: [requestLine({ qty: 10, cancelledQty: 0, orderedQty: 4 })],
      availableActions: [act('cancelRemainder', CANCEL)],
    });
    const html = render(partly, [VIEW, CANCEL]);
    expect(actsDrawn(html)).toEqual(['cancelRemainder:on']);
    expect(text(html)).toContain(ar(`${P}.acts.cancelRemainder`));
    const dialog = vi.mocked(CancelPurchaseRequestRemainderDialog);
    expect(dialog.mock.lastCall?.[0]).toMatchObject({ open: false, request: partly });
    state.open = 'cancelRemainder';
    const opened = render(partly, [VIEW, CANCEL]);
    state.open = null;
    expect(dialog.mock.lastCall?.[0]).toMatchObject({ open: true, request: partly, unread: false });
    expect(opened).toContain(ar(`${P}.dialogs.cancelRemainder.body`));
  });

  it('hides the requester’s withdrawal beside an enabled cancel — one press, one act', () => {
    const both = (reason: string | null): string[] =>
      actsDrawn(
        render(
          purchaseRequestDetail({
            approvalTrail: pendingTrail({ viewerMayDecide: false, viewerStep: null }),
            availableActions: [act('cancel', CANCEL, reason), act('withdraw', VIEW)],
          }),
          [VIEW, CANCEL],
        ),
      );
    expect(both(null)).toEqual(['cancel:on']);
    expect(both('outOfReach')).toEqual(['cancel:off', 'withdraw:on']);
  });
});

describe('what the record says of where the request stands', () => {
  it('tells a returned draft why it came back', () => {
    const html = render(
      purchaseRequestDetail({
        ...DRAFT,
        number: 'PR-2026-000014',
        returnedAt: '2026-11-27T10:00:00.000Z',
        returnReason: 'خفّضوا الكمية',
      }),
      [VIEW, CREATE, EDIT],
    );
    const notice = html.slice(html.indexOf('data-request-returned'));
    expect(notice).toContain(ar(`${P}.returnedNotice`));
    // In its own direction, on a line that keeps the page's side.
    expect(notice).toMatch(/<p class="mt-0\.5"><span dir="auto">خفّضوا الكمية<\/span><\/p>/u);
    expect(text(fact(html, ar(`${P}.fields.returnReason`)))).toBe('خفّضوا الكمية');
  });

  it('names who returned it and who cancelled it as the directory names them — Arabic first, then English, else a dash (G2; the owner’s answer of 2026-11-29)', () => {
    const returned = purchaseRequestDetail({
      ...DRAFT,
      number: 'PR-2026-000014',
      returnedAt: '2026-11-27T10:00:00.000Z',
      returnedByUserId: 'u-mgr',
      returnReason: 'خفّضوا الكمية',
    });
    const html = render(returned, [VIEW], false, [
      profileOf('u-mgr', { ar: 'هالة منصور', en: 'Hala Mansour' }),
    ]);
    const by = fact(html, ar(`${P}.fields.returnedBy`));
    expect(text(by)).toBe('هالة منصور');
    // A name stored in Arabic keeps its own direction, as the record's other names do.
    expect(by).toContain('dir="auto"');
    // Date, then who, then why: the order of the record's other outcomes.
    expect(html.indexOf(`>${ar(`${P}.fields.returnedBy`)}</dt>`)).toBeGreaterThan(
      html.indexOf(`>${ar(`${P}.fields.returnedAt`)}</dt>`),
    );
    expect(html.indexOf(`>${ar(`${P}.fields.returnReason`)}</dt>`)).toBeGreaterThan(
      html.indexOf(`>${ar(`${P}.fields.returnedBy`)}</dt>`),
    );

    const cancelled = (more: readonly (readonly [readonly unknown[], unknown])[]) =>
      render(
        purchaseRequestDetail({
          status: 'cancelled',
          cancelledAt: '2026-11-28T10:00:00.000Z',
          cancelledByUserId: 'u-buyer',
          cancelReason: 'اشتُري من خارج النظام',
          approvalTrail: pendingTrail({
            currentStep: null,
            viewerMayDecide: false,
            viewerStep: null,
          }),
        }),
        [VIEW],
        false,
        more,
      );
    const english = cancelled([profileOf('u-buyer', { ar: ' ', en: 'Karim Fawzy' })]);
    expect(text(fact(english, ar(`${P}.fields.cancelledBy`)))).toBe('Karim Fawzy');
    // An account the directory no longer knows is a dash, never an error.
    const gone = cancelled([profileOf('u-buyer', null)]);
    expect(text(fact(gone, ar(`${P}.fields.cancelledBy`)))).toBe('—');
    // One with nobody behind it was the system's own, and says so rather than a dash (P6.W1a).
    const ofTheSystem = render(
      purchaseRequestDetail({
        status: 'cancelled',
        cancelledAt: '2026-11-28T10:00:00.000Z',
        cancelledByUserId: null,
        cancelReason: 'ترك صاحبه العمل',
      }),
    );
    expect(text(fact(ofTheSystem, ar(`${P}.fields.cancelledBy`)))).toBe(
      ar('timeline.actor.system'),
    );
    expect(html).not.toContain(`>${ar(`${P}.fields.cancelledBy`)}</dt>`);
    expect(english).not.toContain(`>${ar(`${P}.fields.returnedBy`)}</dt>`);

    // A request returned once and cancelled later shows both outcomes, each as the rejection's:
    // its date and who beside each other, its reason across both columns, so no row mixes the two.
    const both = render(
      purchaseRequestDetail({
        status: 'cancelled',
        returnedAt: '2026-11-27T10:00:00.000Z',
        returnedByUserId: 'u-mgr',
        returnReason: 'خفّضوا الكمية',
        cancelledAt: '2026-11-28T10:00:00.000Z',
        cancelledByUserId: 'u-buyer',
        cancelReason: 'اشتُري من خارج النظام',
        approvalTrail: pendingTrail({
          currentStep: null,
          viewerMayDecide: false,
          viewerStep: null,
        }),
      }),
    );
    for (const field of ['returnedAt', 'returnedBy', 'cancelledAt', 'cancelledBy']) {
      expect(factBox(both, ar(`${P}.fields.${field}`)), field).not.toContain('sm:col-span-2');
    }
    for (const field of ['returnReason', 'cancelReason']) {
      expect(factBox(both, ar(`${P}.fields.${field}`)), field).toContain('sm:col-span-2');
    }
  });

  it('names who approved from the trail — the decider the record stamps — and the rejection’s reason from its comment', () => {
    // Two rungs approved by two people: the request's approval is the settling rung's, rung 1.
    const approved = render(
      purchaseRequestDetail({
        status: 'approved',
        approvedAt: '2026-11-28T10:00:00.000Z',
        approvedByUserId: 'u-head',
        approvalTrail: pendingTrail({
          currentStep: null,
          viewerMayDecide: false,
          viewerStep: null,
          steps: [
            {
              ...pendingTrail().steps[0]!,
              outcome: 'approved',
              decidedBy: { id: 'u-mgr', name: 'هالة منصور' },
              decidedAt: '2026-11-27T10:00:00.000Z',
            },
            {
              ...pendingTrail().steps[1]!,
              outcome: 'approved',
              decidedBy: { id: 'u-head', name: 'كريم فوزي' },
              decidedAt: '2026-11-28T10:00:00.000Z',
            },
          ],
        }),
      }),
    );
    expect(fact(approved, ar(`${P}.fields.decidedBy`))).toContain('كريم فوزي');
    expect(fact(approved, ar(`${P}.fields.decidedBy`))).not.toContain('هالة منصور');
    expect(approved).toContain(`>${ar(`${P}.fields.approvedAt`)}</dt>`);
    const rejected = render(
      purchaseRequestDetail({
        status: 'rejected',
        rejectedAt: '2026-11-28T10:00:00.000Z',
        rejectedByUserId: 'u-mgr',
        approvalTrail: pendingTrail({
          currentStep: null,
          viewerMayDecide: false,
          viewerStep: null,
          steps: [
            {
              ...pendingTrail().steps[0]!,
              outcome: 'rejected',
              decidedBy: { id: 'u-mgr', name: 'هالة منصور' },
              decidedAt: '2026-11-28T10:00:00.000Z',
              comment: 'لا توجد ميزانية',
            },
            { ...pendingTrail().steps[1]!, outcome: 'unreached' },
          ],
        }),
      }),
    );
    expect(fact(rejected, ar(`${P}.fields.decidedBy`))).toContain('هالة منصور');
    expect(text(fact(rejected, ar(`${P}.fields.rejectionReason`)))).toBe('لا توجد ميزانية');
    // A settled chain marks no rung as waiting.
    expect(panelOf(rejected)).not.toContain(ar('approvals.waitingHere'));
  });

  it('says a cancel’s date and reason, and nothing of an act that did not happen', () => {
    const html = render(
      purchaseRequestDetail({
        status: 'cancelled',
        cancelledAt: '2026-11-28T10:00:00.000Z',
        cancelReason: 'اشتُري من خارج النظام',
        approvalTrail: pendingTrail({
          currentStep: null,
          viewerMayDecide: false,
          viewerStep: null,
        }),
      }),
    );
    expect(text(fact(html, ar(`${P}.fields.cancelReason`)))).toBe('اشتُري من خارج النظام');
    expect(html).not.toContain(`>${ar(`${P}.fields.approvedAt`)}</dt>`);
    expect(html).not.toContain(`>${ar(`${P}.fields.returnedAt`)}</dt>`);
    expect(panelOf(html)).not.toContain(ar('approvals.waitingHere'));
  });

  it('says how far an approved request is bought, and who cancelled its rest and why (P4.W1)', () => {
    const approved = purchaseRequestDetail({
      status: 'approved',
      approvedAt: '2026-11-28T10:00:00.000Z',
      approvedByUserId: 'u-head',
      orderStatus: 'partiallyOrdered',
    });
    const state = ar(`${P}.fields.orderStatus`);
    expect(text(fact(render(approved), state))).toBe(ar(`${P}.orderStatus.partiallyOrdered`));
    // Nothing of a request that was never approved, or was cancelled whole, is bought.
    for (const none of [
      purchaseRequestDetail(),
      { ...approved, status: 'cancelled' as const, cancelledAt: '2026-12-01T10:00:00.000Z' },
    ]) {
      expect(render(none), none.status).not.toContain(`>${state}</dt>`);
    }
    expect(render(approved)).not.toContain(`>${ar(`${P}.fields.remainderCancelledAt`)}</dt>`);
    const cut = render(
      {
        ...approved,
        status: 'closed',
        closedAt: '2026-12-21T10:00:00.000Z',
        remainderCancelledAt: '2026-12-20T10:00:00.000Z',
        remainderCancelledByUserId: 'u-buyer',
        remainderCancelReason: 'لم تعد الإدارة تحتاجه',
      },
      [VIEW],
      false,
      [profileOf('u-buyer', { ar: 'هبة سالم', en: 'Heba Salem' })],
    );
    expect(text(fact(cut, ar(`${P}.fields.remainderCancelledAt`)))).toBe(
      formatDate('2026-12-20T10:00:00.000Z', 'ar'),
    );
    expect(fact(cut, ar(`${P}.fields.remainderCancelledBy`))).toContain(
      '<span dir="auto">هبة سالم</span>',
    );
    expect(text(fact(cut, ar(`${P}.fields.remainderCancelReason`)))).toBe('لم تعد الإدارة تحتاجه');
    expect(factBox(cut, ar(`${P}.fields.remainderCancelReason`))).toContain('sm:col-span-2');
    // Nobody closes a request, so its day is the last thing said, with no name and no reason (P5.W5a).
    const closed = `>${ar(`${P}.fields.closedAt`)}</dt>`;
    expect(text(fact(cut, ar(`${P}.fields.closedAt`)))).toBe(
      formatDate('2026-12-21T10:00:00.000Z', 'ar'),
    );
    expect(cut.indexOf(closed)).toBeGreaterThan(
      cut.indexOf(`>${ar(`${P}.fields.remainderCancelReason`)}</dt>`),
    );
    expect(cut.slice(cut.indexOf(closed)).split('</dl>')[0]).not.toContain('<dt');
    expect(render(approved)).not.toContain(closed);
  });

  it('lists the orders that buy for it once it is approved, for whoever may open one (P4.W1)', () => {
    const ORDERS = 'administrationPurchaseOrder.view';
    const orders = [
      { id: 'po-2', number: 'PO-2026-000009', status: 'issued' as const },
      { id: 'po-1', number: null, status: 'draft' as const },
    ].map((order) => ({ ...order, receiptStatus: 'partiallyReceived' as const }));
    const title = `>${ar('administration.purchaseOrders.citations.title')}</h3>`;
    const approved = purchaseRequestDetail({
      status: 'approved',
      approvedAt: '2026-11-28T10:00:00.000Z',
      orders,
    });
    const html = render(approved, [VIEW, ORDERS]);
    expect(html).toContain(title);
    expect(html).toContain('href="/administration/purchase-orders/po-2"');
    // With what has arrived of the one that was sent (P5.W5a).
    const arrived = ar('administration.purchaseOrders.receiptStatus.partiallyReceived');
    expect(html.split(arrived)).toHaveLength(2);
    // Under the lines, whose «ordered» column says how much of each they hold.
    expect(html.indexOf(title)).toBeGreaterThan(html.indexOf(`>${ar(`${P}.sections.lines`)}</h3>`));
    expect(render(approved, [VIEW])).not.toContain(title);
    // A request nobody approved yet has no order to speak of, nor has one cancelled whole with none.
    expect(render(purchaseRequestDetail(), [VIEW, ORDERS])).not.toContain(title);
    const ended = {
      ...approved,
      status: 'cancelled' as const,
      cancelledAt: '2026-11-29T10:00:00.000Z',
    };
    expect(render(ended, [VIEW, ORDERS])).toContain(title);
    expect(render({ ...ended, orders: [] }, [VIEW, ORDERS])).not.toContain(title);
    expect(render({ ...approved, orders: [] }, [VIEW, ORDERS])).toContain(title);
  });

  it('draws the lines’ table inside its card with no frame of its own, as IT’s cards do', () => {
    const html = render();
    const lines = html.slice(html.indexOf(`>${ar(`${P}.sections.lines`)}</h3>`));
    expect(lines).toContain('<table');
    expect(lines).not.toContain('rounded-lg border border-slate-200 bg-white');
  });

  it('lists the lines, a cut only when there is one, and what is left', () => {
    const html = render(
      purchaseRequestDetail({
        lines: [
          requestLine({ qty: 10, cancelledQty: 4, orderedQty: 1 }),
          requestLine({ lineId: 'l-2', itemCode: 'ITM-00002', qty: 5 }),
        ],
      }),
    );
    expect(headings(html)).toEqual(
      ['itemCode', 'item', 'unit', 'qty', 'cut', 'remaining', 'ordered', 'notes'].map((column) =>
        ar(`${P}.lines.${column}`),
      ),
    );
    const cut = rowOf(html, 'ITM-00001');
    expect(cut[0]).toContain('dir="ltr"');
    // What is on purchase orders is part of what remains, never taken off it (P4.W1).
    expect(cut.slice(3, 7).map(text)).toEqual(['10', '4', '6', '1']);
    const whole = rowOf(html, 'ITM-00002');
    expect(text(whole[4] ?? '')).toBe('—');
    expect(text(whole[6] ?? '')).toBe('—');
  });

  it('marks a non-stock item’s line as the editor does, and a stock or unknown kind not at all (G1; the owner’s answer of 2026-11-29)', () => {
    const html = render(
      purchaseRequestDetail({
        lines: [
          requestLine({ stockTracked: false }),
          requestLine({ lineId: 'l-2', itemCode: 'ITM-00002', stockTracked: true }),
          requestLine({ lineId: 'l-3', itemCode: 'ITM-00003', stockTracked: null }),
        ],
      }),
    );
    const mark = ar('administration.items.picker.nonStock');
    expect(rowOf(html, 'ITM-00001')[1]).toContain(mark);
    for (const code of ['ITM-00002', 'ITM-00003']) {
      expect(rowOf(html, code)[1], code).not.toContain(mark);
    }
  });

  it('shows each earlier round, a rung by its caption or by its position', () => {
    const html = render(
      purchaseRequestDetail({
        approvalRounds: [
          {
            round: 1,
            endedBy: 'returned',
            at: '2026-11-27T10:00:00.000Z',
            steps: [
              {
                stepIndex: 0,
                outcome: 'approved',
                deciderUserId: 'u-mgr',
                deciderName: 'هالة منصور',
                decidedAt: '2026-11-27T09:00:00.000Z',
                comment: 'موافق مع التخفيض',
                overriddenWith: null,
                stepLabel: null,
              },
              {
                stepIndex: 1,
                outcome: 'covered',
                deciderUserId: null,
                deciderName: null,
                decidedAt: '2026-11-26T08:00:00.000Z',
                comment: null,
                overriddenWith: null,
                stepLabel: { ar: 'مدير الفرع', en: 'Branch manager' },
              },
            ],
          },
        ],
      }),
    );
    const day = (at: string): string => formatDate(at, 'ar');
    const rounds = html.slice(html.indexOf(`>${ar(`${P}.sections.rounds`)}</h3>`));
    expect(rounds).toContain('data-approval-round="1"');
    expect(rounds).toContain(translate('ar', 'approvals.step', { n: '1' }));
    expect(rounds).toContain('مدير الفرع');
    expect(rounds).toContain(ar('approvals.outcome.approved'));
    expect(rounds).toContain(ar('approvals.outcome.covered'));
    // The decider isolated from the date after it, so an English screen never pulls the day's
    // digits across an Arabic name; an entry nobody decided still has its date.
    expect(rounds).toContain(
      `<span dir="auto">${translate('ar', 'approvals.decidedBy', { name: 'هالة منصور' })}</span> · <span class="whitespace-nowrap">${day('2026-11-27T09:00:00.000Z')}</span>`,
    );
    expect(rounds).toMatch(
      new RegExp(
        `<p class="[^"]*"><span class="whitespace-nowrap">${day('2026-11-26T08:00:00.000Z')}</span></p>`,
        'u',
      ),
    );
    expect(rounds).toMatch(/<p class="[^"]*"><span dir="auto">موافق مع التخفيض<\/span><\/p>/u);
    // No rounds, no card.
    expect(render()).not.toContain(ar(`${P}.sections.rounds`));
  });

  it('loads through the shared panel, and shows a request out of reach as the shared error', () => {
    expect(SOURCE).toContain('<LoadingState />');
    const failed = render(null, [VIEW], true);
    expect(failed).toContain(ar('common.error.title'));
    expect(failed).toContain(ar('common.retry'));
  });
});

describe('an answer that comes after its dialog was closed', () => {
  afterEach(() => {
    state.open = null;
  });

  it('closes its own dialog, and leaves alone the one opened since', () => {
    for (const [key, watched] of [
      ['submit', SubmitPurchaseRequestDialog],
      ['decide', DecidePurchaseRequestDialog],
      ['return', ReturnPurchaseRequestDialog],
      ['cancel', CancelPurchaseRequestDialog],
      ['withdraw', CancelPurchaseRequestDialog],
      ['cancelRemainder', CancelPurchaseRequestRemainderDialog],
    ] as const) {
      state.open = key;
      render(purchaseRequestDetail(), [VIEW, APPROVE, CANCEL]);
      const props = vi.mocked<(props: never) => JSX.Element>(watched).mock.lastCall?.[0] as
        { open: boolean; onClose: () => void } | undefined;
      expect(props?.open, key).toBe(true);
      state.open = 'edit';
      props?.onClose();
      expect(state.open, key).toBe('edit');
      state.open = key;
      props?.onClose();
      expect(state.open, key).toBeNull();
    }
  });
});

describe('a re-read of the record that fails', () => {
  const PENDING = purchaseRequestDetail({
    availableActions: [act('decide', APPROVE), act('return', APPROVE), act('cancel', CANCEL)],
  });
  const failed = new ApiError(ErrorCodes.INTERNAL, 'x', 503);
  const WATCHED = [
    vi.mocked(SubmitPurchaseRequestDialog),
    vi.mocked(DecidePurchaseRequestDialog),
    vi.mocked(ReturnPurchaseRequestDialog),
    vi.mocked(CancelPurchaseRequestDialog),
    vi.mocked(CancelPurchaseRequestRemainderDialog),
    vi.mocked(PurchaseRequestAttachments),
  ] as const;
  /** Whether each dialog, and the files' card, was told the last read came to nothing. */
  const told = (): boolean[] => WATCHED.map((one) => one.mock.lastCall?.[0].unread === true);
  afterEach(() => {
    state.open = null;
  });

  it('leaves it, and the dialog open on it', () => {
    for (const failure of [new TypeError('Failed to fetch'), failed]) {
      state.open = 'return';
      const html = render(PENDING, [VIEW, APPROVE], true, [], failure);
      expect(html).toMatch(/<h1[^>]*>PR-2026-000014<\/h1>/u);
      expect(html).toContain(ar(`${P}.dialogs.return.title`));
      expect(html).toContain('<textarea');
      // Not the shared error panel, which would take the record's place.
      expect(html).not.toContain(ar('common.error.title'));
    }
  });

  it('is said above it, with a retry that reads it', async () => {
    const reread = vi.mocked(requestsApi.getPurchaseRequest).mockReset().mockResolvedValue(PENDING);
    const line = `<p class="min-w-0 sm:flex-1">${ar(`${P}.unread`)}</p>`;
    const html = render(PENDING, [VIEW, APPROVE], true, [], failed);
    expect(html).toMatch(/<div role="alert" data-request-unread=""/u);
    expect(html.indexOf(line)).toBeGreaterThan(-1);
    expect(html.indexOf(line)).toBeLessThan(html.indexOf(`>${ar(`${P}.sections.request`)}</h3>`));
    // Each dialog is told, so a moved version is not said to be on the page.
    expect(told()).toEqual([true, true, true, true, true, true]);
    const retry = state.buttons.find((props) => props.children === ar('common.retry'));
    (retry?.onClick as (() => void) | undefined)?.();
    await vi.waitFor(() => expect(reread).toHaveBeenCalledWith('pr-1'));
    expect(SOURCE).toContain('loading={isFetching} onClick={() => void refetch()}');

    // One read, and nothing said.
    const read = render(PENDING, [VIEW, APPROVE]);
    expect(read).not.toContain('data-request-unread');
    expect(read).not.toContain(ar('common.retry'));
    expect(told()).toEqual([false, false, false, false, false, false]);
    // Nor before a read still out has answered, which no drawing here holds.
    expect(SOURCE.match(/unread=\{unread\}\s+rereading=\{isFetching\}/gu)).toHaveLength(6);
  });

  it('takes it away once it is refused: it is out of the reader’s reach', () => {
    for (const status of [403, 404]) {
      const html = render(PENDING, [VIEW], true, [], new ApiError('REFUSED', 'x', status));
      expect(html, String(status)).toContain(ar('common.retry'));
      expect(html, String(status)).not.toContain('<h1');
    }
  });

  it('not found while the top bar holds one branch says that it may be another branch’s, and how to look', () => {
    const said = ar('administration.refusals.otherBranch');
    const missing = new ApiError(ErrorCodes.NOT_FOUND, 'x', 404);
    const elsewhere = withBranchChosen(() => render(PENDING, [VIEW], true, [], missing));
    // Beside the panel's own words, not in their place, and never that it is there.
    expect(elsewhere).toContain(`${errorMessage(missing, 'ar')} ${said}`);
    expect(elsewhere).toContain(ar('common.retry'));
    expect(render(PENDING, [VIEW], true, [], missing)).not.toContain(said);
    const forbidden = new ApiError(ErrorCodes.FORBIDDEN, 'x', 403);
    const refused = withBranchChosen(() => render(PENDING, [VIEW], true, [], forbidden));
    expect(refused).toContain(errorMessage(forbidden, 'ar'));
    expect(refused).not.toContain(said);
  });
});

// ── The dialogs ─────────────────────────────────────────────────────────────

const dialog = (node: JSX.Element, keys: string[] = [VIEW]): string =>
  renderScreen({ element: node, route: '/', path: '/', keys });

const LIVE = purchaseRequestDetail();
const close = (): undefined => undefined;
/** A record whose last read answered, and none is out. */
const READ = { unread: false, rereading: false } as const;

describe('the act dialogs', () => {
  it('submit: names the line count, says what happens next, and confirms with its own word', () => {
    const html = dialog(
      <SubmitPurchaseRequestDialog open onClose={close} request={DRAFT} {...READ} />,
    );
    expect(html).toContain(ar(`${P}.dialogs.submit.title`));
    expect(html).toContain(translate('ar', `${P}.dialogs.submit.body`, { count: '2' }));
    expect(html).toContain(`>${ar(`${P}.dialogs.submit.confirm`)}</button>`);
    expect(DIALOGS).toContain('body: submitBody(request)');
  });

  it('decide: approve or reject, nothing chosen at open, a comment box, the decision’s own confirm', () => {
    const html = dialog(
      <DecidePurchaseRequestDialog open onClose={close} request={LIVE} {...READ} />,
      [APPROVE],
    );
    expect(html).toContain(ar(`${P}.dialogs.decide.title`));
    expect(html).toMatch(/role="radiogroup"/u);
    expect(html.match(/role="radio" aria-checked="false"/gu)).toHaveLength(2);
    expect(html).toContain(`>${ar('common.approve')}</button>`);
    expect(html).toContain(`>${ar('common.reject')}</button>`);
    expect(html).toContain(ar(`${P}.dialogs.decide.comment`));
    expect(html).toContain(`>${ar(`${P}.dialogs.decide.confirm`)}</button>`);
    // The cuts are offered on an approval only, and none is ever sent on a rejection.
    expect(html).not.toContain(ar(`${P}.dialogs.decide.reduceBy`));
    expect(DIALOGS).toContain('{approving && request.lines.length > 0 && (');
    // What is sent is the library's, held to the contracts there (lib/purchase-request-form.spec).
    expect(DIALOGS).toContain('const body = decisionBody(decision, comment, request, cuts);');
    expect(DIALOGS).toContain('await write.mutateAsync({ id: request.id, body });');
    // A rejection asks its reason; cuts that would leave nothing hold the confirm and say why.
    expect(DIALOGS).toContain(
      "...(rejecting\n        ? [{ key: 'comment', label: t(`${P}.fields.rejectionReason`), ok: comment.trim() !== '' }]",
    );
    expect(DIALOGS).toContain('saveDisabled={nothingLeft}');
    expect(DIALOGS).toContain("saveVariant={rejecting ? 'danger' : 'primary'}");
  });

  it('return: says what a return does, asks a reason, confirms with its own word', () => {
    const html = dialog(
      <ReturnPurchaseRequestDialog open onClose={close} request={LIVE} {...READ} />,
      [APPROVE],
    );
    expect(html).toContain(ar(`${P}.dialogs.return.title`));
    expect(html).toContain(ar(`${P}.dialogs.return.body`));
    expect(html).toContain(ar(`${P}.fields.returnReason`));
    expect(html).toContain('maxLength="1000"');
    expect(html).toContain(`>${ar(`${P}.dialogs.return.confirm`)}</button>`);
    expect(DIALOGS).toContain(
      "[{ key: 'reason', label: t(`${P}.fields.returnReason`), ok: reason.trim() !== '' }]",
    );
    expect(DIALOGS).toContain('body: returnBody(request, reason),');
  });

  it('cancel and withdraw: one dialog, titled for its act, a reason where the act needs one', () => {
    const cancel = dialog(
      <CancelPurchaseRequestDialog open onClose={close} request={LIVE} {...READ} act="cancel" />,
      [VIEW, CANCEL],
    );
    expect(cancel).toContain(ar(`${P}.dialogs.cancel.title`));
    expect(cancel).toContain(ar(`${P}.fields.cancelReason`));
    expect(cancel).toContain(`>${ar(`${P}.acts.cancel`)}</button>`);
    // The dismiss says «إغلاق», so «إلغاء» never stands beside «إلغاء الطلب».
    expect(cancel).toContain(`>${ar('common.close')}</button>`);
    expect(cancel).not.toContain(`>${ar('common.cancel')}</button>`);
    expect(cancel).toMatch(/bg-red-600[^"]*"[^>]*data-administration-save=""/u);

    const withdraw = dialog(
      <CancelPurchaseRequestDialog open onClose={close} request={DRAFT} {...READ} act="withdraw" />,
    );
    expect(withdraw).toContain(ar(`${P}.dialogs.withdraw.title`));
    expect(withdraw).toContain(`>${ar(`${P}.acts.withdraw`)}</button>`);
    // A draft that never took a number ends with no reason (P2 plan §7.4).
    expect(withdraw).not.toContain(ar(`${P}.fields.cancelReason`));

    const returned = dialog(
      <CancelPurchaseRequestDialog
        open
        onClose={close}
        request={{ ...DRAFT, number: 'PR-2026-000014' }}
        {...READ}
        act="withdraw"
      />,
    );
    expect(returned).toContain(ar(`${P}.fields.cancelReason`));
    expect(DIALOGS).toContain('body: cancelBody(request, reason)');
  });

  it('closes each dialog once its act lands, after saying the outcome — never on a refusal alone', () => {
    // Each of the four presses: the outcome said, then the dialog closed, inside its `try`.
    expect(
      DIALOGS.match(
        /(?:toast\.success|sayRequestOutcome)\([\s\S]{0,160}?\);\n\s+onClose\(\);\n\s+\} catch/gu,
      ),
    ).toHaveLength(4);
    expect(
      DIALOGS.match(/\} catch \(error\) \{\n\s+setFailure\(\{ error, request \}\);\n\s+\}/gu),
    ).toHaveLength(4);
  });

  it('closes a refused dialog once the re-read record no longer lists its act, saying why — no dead confirm', () => {
    // A race lost to a cancel or to the settling decision re-reads the record (the write hooks);
    // once it shows the act gone, the dialog closes with the sentence as its outcome, as a 204
    // closes with its own, rather than keeping a confirm that would only be refused again.
    // The hook is the RFQ dialogs' too since P3.W1 (`components/act-dialogs.ts`).
    const hook = ACT_DIALOGS.slice(
      ACT_DIALOGS.indexOf('const useClosedWhenActGone'),
      ACT_DIALOGS.indexOf('}, [open, failure, record, key]);'),
    );
    expect(hook).toContain(
      'if (failure === null || !actGoneAfterRefusal(open, failure, record, key)) return;',
    );
    // The toast cuts its title to one line and wraps its description: the sentence is the
    // description, under a title short enough to be read whole on a phone.
    expect(hook).toMatch(/say\(t, failure, moved\);\n\s+onClose\(\);/u);
    expect(ACT_DIALOGS).toContain('toast.error(t(`${REFUSALS}.movedTitle`), moved);');
    for (const locale of ['en', 'ar'] as const) {
      expect(translate(locale, `${P}.refusals.movedTitle`).length, locale).toBeLessThanOrEqual(40);
    }
    // Watched by each of the four, for the act its button named.
    expect(
      DIALOGS.replace(/\s+/gu, '').match(
        /useClosedWhenActGone\(open,failure,request,'(submit|decide|return)',t\(`\$\{P\}\.refusals\.moved`\),onClose,sayGoneOrDone,?\);/gu,
      ),
    ).toHaveLength(3);
    // A cancel says an order holds it, where that is why (`cancelGoneFor`; P4.3).
    expect(DIALOGS.replace(/\s+/gu, '')).toContain(
      'useClosedWhenActGone(open,failure,request,act,gone(failure,locale,t),onClose,sayGoneOrDone,);',
    );
    // The sentence says the page now shows where the request stands — no «reload» left to do.
    expect(ar(`${P}.refusals.moved`)).not.toContain('تحميل');
    // The frame's one disabled confirm stays the decision's «nothing left».
    expect(DIALOGS.match(/saveDisabled=/gu)).toHaveLength(1);
  });

  it('keeps a refusal in the dialog in the reader’s words, and a stale press its typing', () => {
    // What is said of a moved version, and when, is the dialogs' own spec's
    // (components/purchase-request-action-dialogs.spec).
    // The typing is cleared on closing only, never by a re-read underneath; the submission has none.
    expect(DIALOGS.match(/useEffect\(\(\) => \{\n\s+if \(open\) return;/gu)?.length).toBe(3);
    // A refusal is brought into view above a body that may have scrolled — a hundred cut rows.
    const reveal = FRAME.slice(FRAME.indexOf('const alertRef'), FRAME.indexOf('}, [error]);'));
    expect(reveal).toContain(
      "if (error !== null) alertRef.current?.scrollIntoView?.({ block: 'nearest' });",
    );
    expect(FRAME).toMatch(/<p\s+ref=\{alertRef\}\s+role="alert"/u);
  });

  it('names the RFQ that holds a cancel by its number, whole, a link for a reader who may open it (P3.W1)', () => {
    const cited = new ApiError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 'blocked', 422, [
      { field: `rfqs.${'0'.repeat(23)}1`, code: 'cited', message: 'RFQ-2026-000004' },
      { field: `rfqs.${'0'.repeat(23)}2`, code: 'cited', message: 'RFQ-2026-000009' },
      { field: `rfqs.${'0'.repeat(23)}3`, code: 'cited', message: 'draft' },
    ]);
    const t = (key: string, params?: Record<string, string | number>): string =>
      translate('ar', key, params);
    const drawn = (keys: string[]): string =>
      renderScreen({
        element: <RefusalSentences sentences={requestRefusalSentences(cited, 'ar', t)} />,
        route: '/',
        path: '/',
        keys,
      });
    const number = (n: string): string =>
      `<span dir="ltr" class="whitespace-nowrap font-mono">${n}</span>`;
    const linked = drawn([VIEW, 'administrationRfq.view']);
    expect(linked).toContain(
      `<a class="font-medium underline" href="/administration/rfqs/${'0'.repeat(23)}1" data-discover="true">${number('RFQ-2026-000004')}</a>`,
    );
    expect(linked).toContain(
      `<a class="font-medium underline" href="/administration/rfqs/${'0'.repeat(23)}2" data-discover="true">${number('RFQ-2026-000009')}</a>`,
    );
    // The draft has no number, so nothing to open it by.
    expect(linked.match(/<a /gu)).toHaveLength(2);
    // Whoever cannot open an RFQ reads the same words and the same whole number.
    const plain = drawn([VIEW]);
    expect(plain).not.toContain('<a ');
    expect(plain).toContain(number('RFQ-2026-000004'));
    expect(text(linked)).toBe(requestRefusalAlert(cited, 'ar', t));
    expect(text(plain)).toBe(text(linked));
    // The cancel and the withdrawal are one dialog, and it draws the sentences in the frame's own
    // alert — which still watches the text alone, so a re-render never scrolls the body.
    expect(DIALOGS).toContain('errorContent={');
    expect(FRAME).toContain('{errorContent ?? error}');
    expect(FRAME).toContain('}, [error]);');
  });

  it('names the orders that hold a cancel by their numbers, whole, and links none (P4.W1)', () => {
    const ordered = new ApiError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 'blocked', 422, [
      { field: 'lines.0.orderedQty', code: 'ordered', message: 'PO-2026-000004, PO-2026-000009' },
      { field: 'lines.1.orderedQty', code: 'ordered', message: 'PO-2026-000009' },
    ]);
    const t = (key: string, params?: Record<string, string | number>): string =>
      translate('ar', key, params);
    const html = renderScreen({
      element: <RefusalSentences sentences={requestRefusalSentences(ordered, 'ar', t)} />,
      route: '/',
      path: '/',
      keys: [VIEW, 'administrationPurchaseOrder.view', 'administrationRfq.view'],
    });
    for (const n of ['PO-2026-000004', 'PO-2026-000009']) {
      expect(
        html.split(`<span dir="ltr" class="whitespace-nowrap font-mono">${n}</span>`),
      ).toHaveLength(2);
    }
    // The refusal names orders this reader may not open, so none is a link.
    expect(html).not.toContain('<a ');
    expect(text(html)).toBe(
      ar(`${P}.refusals.orderedBy`, { numbers: 'PO-2026-000004، PO-2026-000009' }),
    );
    expect(text(html)).toBe(requestRefusalAlert(ordered, 'ar', t));
  });

  it('moves the focus into a dialog that opens, and back to its opener when it closes', () => {
    // The shared `Dialog` does neither (cross-module finding 13); the frame does, for the module's
    // dialogs. With no DOM in the suite the effects are read in source, and the choices they make
    // are the pure `openingFocus` and `closingFocus`, run on stand-ins.
    const effect = FRAME.slice(
      FRAME.indexOf('const bodyRef'),
      FRAME.indexOf('}, [open]);', FRAME.indexOf('const bodyRef')),
    );
    expect(effect).toContain('useOpenerFocus(open);');
    expect(effect).toContain('if (!open) return undefined;');
    expect(effect).toMatch(
      /requestAnimationFrame\(\(\) =>\s*openingFocus\(bodyRef\.current, opensOnHeading\)\?\.focus\(\)/u,
    );
    expect(FRAME).toContain('<div ref={bodyRef} className="space-y-4">');
    // The opener is read as the opening render runs, before a footer's `autoFocus` takes the focus
    // as it mounts — an effect would run after it and keep that button instead.
    const hook = FRAME.slice(
      FRAME.indexOf('export const useOpenerFocus'),
      FRAME.indexOf('export interface FormDialogProps'),
    );
    expect(hook).toContain(
      'const opener = useMemo(() => (open ? focusedElement() : null), [open]);',
    );
    expect(hook).toContain(
      'return () => closingFocus(opener, leaves.current, fallback?.() ?? null)?.focus();',
    );
    expect(FRAME).toContain(
      'return active instanceof HTMLElement && active !== document.body ? active : null;',
    );
    const on = { isConnected: true };
    const off = { isConnected: false };
    const fallback = { isConnected: true };
    // Back to the opener while it is on the page and stays; else to the fallback, if any.
    expect(closingFocus(on, false, fallback)).toBe(on);
    expect(closingFocus(off, false, fallback)).toBe(fallback);
    expect(closingFocus(on, true, fallback)).toBe(fallback);
    expect(closingFocus(null, false, fallback)).toBe(fallback);
    expect(closingFocus(off, false, null)).toBeNull();

    const control = (shown: boolean, inAlert = false): HTMLElement =>
      ({
        offsetParent: shown ? {} : null,
        closest: (selector: string) => (inAlert && selector === '[role="alert"]' ? {} : null),
      }) as unknown as HTMLElement;
    const attributes: Record<string, string> = {};
    const heading = {
      setAttribute: (name: string, value: string) => {
        attributes[name] = value;
      },
    } as unknown as HTMLElement;
    const asked: string[] = [];
    const body = (controls: HTMLElement[]): HTMLElement =>
      ({
        querySelectorAll: (selector: string) => {
          asked.push(selector);
          return controls;
        },
        closest: (selector: string) =>
          selector === '[role="dialog"]'
            ? { querySelector: (inner: string) => (inner === 'h2' ? heading : null) }
            : null,
      }) as unknown as HTMLElement;
    // The first control the reader can see: a hidden file input is passed over.
    const reason = control(true);
    expect(openingFocus(body([control(false), reason, control(true)]))).toBe(reason);
    // So is a link in the alert of the last opening, which is still drawn and goes at once.
    expect(openingFocus(body([control(true, true), reason]))).toBe(reason);
    expect(asked[0]).toContain('textarea:not([disabled])');
    expect(asked[0]).toContain('button:not([disabled])');
    // A body with no control — a submission, a draft's withdrawal — focuses the heading, made
    // focusable for it, never the footer's confirm.
    expect(openingFocus(body([]))).toBe(heading);
    expect(attributes.tabindex).toBe('-1');
    // So does one that asks for it, whose only box stands under words to be read first (P5.W5b).
    delete attributes.tabindex;
    expect(openingFocus(body([reason]), true)).toBe(heading);
    expect(attributes.tabindex).toBe('-1');
    expect(openingFocus(null)).toBeNull();
  });
});

// P2.W2: the request's files (P2 plan §4.3; design §11.4–§11.5), after the supplier's documents.
describe('the request’s files', () => {
  const F = `${P}.attachments`;
  /** The files card's markup — from its title to the lines' card that follows it. */
  const cardOf = (html: string): string => {
    const at = html.indexOf(`>${ar(`${F}.title`)}</h3>`);
    expect(at, 'the files card').toBeGreaterThan(-1);
    return html.slice(at, html.indexOf(`>${ar(`${P}.sections.lines`)}</h3>`, at));
  };
  const OTHER = 'مخطط الموقع';

  it('stands under the request on every record, saying the formats and the bound to whoever may add', () => {
    // The draft's requester: what a file may be, and that none is attached yet.
    const draft = cardOf(render(DRAFT, [VIEW, CREATE, EDIT]));
    expect(text(draft)).toContain(ar(`${F}.caption`, { size: '10' }));
    expect(text(draft)).toContain(ar(`${F}.empty`));
    // Sent for approval, the files can no longer change: no bound, and no "yet" for approvers and
    // auditors to wait on — only that none was attached.
    const card = cardOf(render(purchaseRequestDetail(), [VIEW, CREATE, EDIT, APPROVE]));
    expect(text(card)).not.toContain(ar(`${F}.caption`, { size: '10' }));
    expect(text(card)).not.toContain(ar(`${F}.empty`));
    expect(text(card)).toContain(ar(`${F}.none`));
    // The chain's column spans the files' row, so the files sit right under the request.
    expect(SOURCE).toContain('<div className="space-y-4 lg:row-span-2">');
    expect(SOURCE).toContain("className={side ? 'lg:col-span-2' : 'lg:col-span-3'}");
  });

  it('offers to attach and remove exactly when the record lists the edit or the submit enabled', () => {
    const withFile = { attachments: [requestFile()] };
    // The draft's requester: both acts enabled.
    const mine = cardOf(render({ ...DRAFT, ...withFile }, [VIEW, CREATE, EDIT]));
    expect(mine).toContain(`>${ar(`${F}.add`)}</button>`);
    expect(mine).toContain(`aria-label="${ar(`${F}.remove`)} — ${requestFile().label}"`);
    // A colleague's draft: both listed, neither enabled — the files shown, never changed.
    const colleague = cardOf(
      render(
        {
          ...DRAFT,
          ...withFile,
          availableActions: [
            act('edit', EDIT, 'notRequester'),
            act('submit', CREATE, 'notRequester'),
          ],
        },
        [VIEW, CREATE, EDIT],
      ),
    );
    expect(colleague).toContain(requestFile().label);
    expect(colleague).not.toContain(ar(`${F}.add`));
    expect(colleague).not.toContain(`aria-label="${ar(`${F}.remove`)}`);
    // Sent for approval: whatever the reader holds, nobody changes what the approvers read.
    const pending = cardOf(render(purchaseRequestDetail(withFile), [VIEW, CREATE, EDIT, APPROVE]));
    expect(pending).not.toContain(ar(`${F}.add`));
    expect(pending).not.toContain(`aria-label="${ar(`${F}.remove`)}`);
    expect(pending).toContain(`aria-label="${ar(`${F}.open`)} — ${requestFile().label}"`);
    // The rule is the record's, never the status and the requester alone.
    expect(mayChangeFiles({ availableActions: [act('edit', EDIT)] })).toBe(true);
    expect(mayChangeFiles({ availableActions: [act('submit', CREATE)] })).toBe(true);
    expect(mayChangeFiles({ availableActions: [act('withdraw', VIEW)] })).toBe(false);
    expect(
      mayChangeFiles({
        availableActions: [act('edit', EDIT, 'outOfReach'), act('submit', CREATE, 'outOfReach')],
      }),
    ).toBe(false);
    expect(FILES).not.toMatch(/status === 'draft'|requesterUserId/u);
  });

  it('closes a refused file dialog once the re-read record no longer offers its write, saying why', () => {
    // The dialogs stay mounted whatever the record says: a re-read alone (the branch signal of a
    // submission elsewhere) does not take an open dialog away.
    expect(FILES).not.toMatch(/\{mayChange && \(\s*<(AddFileDialog|RemoveFileDialog)/u);
    expect(FILES).toMatch(
      /<AddFileDialog\s+open=\{adding\}\s+onClose=\{\(\) => setAdding\(false\)\}\s+record=\{record\}/u,
    );
    expect(FILES).toMatch(
      /<RemoveFileDialog\s+record=\{record\}\s+file=\{removing\}\s+onClose=\{\(asked\) =>/u,
    );
    // A refused press re-read the record (422 INVALID_TRANSITION, 409 STALE_DOCUMENT); once that
    // record lists no edit and no submit enabled — or, for a removal, no longer lists the file —
    // there is nothing left to press, and the dialog closes with the acts' moved toast (P2 plan
    // §9.5), as `useClosedWhenActGone` closes an act's.
    const file = requestFile();
    const draft = {
      availableActions: [act('edit', EDIT), act('submit', CREATE)],
      attachments: [file],
    };
    const sent = { availableActions: [act('withdraw', VIEW)], attachments: [file] };
    const refused = new Error('refused');
    expect(fileWriteGoneAfterRefusal(true, refused, sent)).toBe(true);
    expect(fileWriteGoneAfterRefusal(true, refused, sent, file.attachmentId)).toBe(true);
    expect(
      fileWriteGoneAfterRefusal(true, refused, { ...draft, attachments: [] }, file.attachmentId),
    ).toBe(true);
    // Still a draft that lists the file: a stale press stays, its next press against the new version.
    expect(fileWriteGoneAfterRefusal(true, refused, draft)).toBe(false);
    expect(fileWriteGoneAfterRefusal(true, refused, draft, file.attachmentId)).toBe(false);
    // The twentieth file attached in another tab: the card no longer offers the add, and every
    // further Save would be refused as full, so the add closes; a removal from that full list still
    // has its file to remove, and stays.
    const twenty = Array.from({ length: 20 }, (_, i) =>
      requestFile({ attachmentId: `6500000000000000000000${String(i).padStart(2, '0')}` }),
    );
    const full = { ...draft, attachments: twenty };
    expect(fileWriteGoneAfterRefusal(true, refused, full)).toBe(true);
    expect(
      fileWriteGoneAfterRefusal(true, refused, { ...full, attachments: twenty.slice(1) }),
    ).toBe(false);
    expect(
      fileWriteGoneAfterRefusal(true, refused, full, twenty[0]?.attachmentId ?? 'missing'),
    ).toBe(false);
    // No refusal, or no dialog open: nothing to close.
    expect(fileWriteGoneAfterRefusal(true, null, sent)).toBe(false);
    expect(fileWriteGoneAfterRefusal(false, refused, sent)).toBe(false);
    // What each then says, and of a press no answer came to, is `purchase-request-file-dialogs.spec.tsx`'s.
    expect(FILES).toMatch(
      /useClosedWhenWriteGone\(\s*!landed && fileWriteGoneAfterRefusal\(open, failure, record\),\s*failure,\s*words\.moved,\s*onClose,\s*\);/u,
    );
    expect(FILES).toMatch(
      /useClosedWhenWriteGone\(\s*!landed && fileWriteGoneAfterRefusal\(file !== null, failure, record, file\?\.attachmentId\),\s*failure,\s*words\.moved,\s*close,\s*\);/u,
    );
    // Only what opens them is the record's to offer.
    expect(FILES).toContain('const offersAdd = mayChange && !full;');
    expect(FILES).toContain('{...(offersAdd');
    expect(FILES).toMatch(
      /\{mayChange && \(\s*<Button[\s\S]*?onClick=\{\(\) => setRemoving\(file\)\}/u,
    );
    // Focus moves into the removal and the viewer as they open, on their harmless button, and back
    // to the button that opened them as they close; a removed file's row takes its button with
    // it, so the removal then hands the focus to «إرفاق ملف». The add dialog is drawn by the
    // module's frame, which moves it in and back itself (P2.W1).
    expect(FILES.match(/<Button variant="secondary" autoFocus onClick=\{close\}>/gu)).toHaveLength(
      1,
    );
    expect(VIEWER).toContain(
      '<Button variant="secondary" autoFocus={movesFocus} onClick={onClose}>',
    );
    expect(VIEWER).toContain('useOpenerFocus(movesFocus && file !== null);');
    // Both are the viewer's unless its caller says otherwise, and the request's never does.
    expect(VIEWER).toContain('movesFocus = true,');
    expect(VIEWER).toContain('namesFile = true,');
    expect(FILES).not.toMatch(/movesFocus|namesFile/u);
    expect(FILES).toContain('const focus = useOpenerFocus(file !== null, addButton);');
    expect(FILES).toMatch(
      /say\(t\(`\$\{P\}\.removed`\), answered\);[^;]*if \(asked\.current === file\.attachmentId\) focus\.openerLeaves\(\);\s*close\(\);/u,
    );
    expect(FILES).toContain('addButton={() => removalFocus(cardRef.current, of)}');
    expect(FILES).toContain('<div ref={cardRef}>');
    const mine = cardOf(render({ ...DRAFT, attachments: [file] }, [VIEW, CREATE, EDIT]));
    expect(mine).toMatch(/<button [^>]*data-request-files-add=""[^>]*>/u);
    // A confirmed removal closes before the record is re-read: on a full list «إرفاق ملف» is not
    // drawn yet, so the focus waits on the card's title, made focusable as a dialog's heading is,
    // never on the page's body — and goes on to «إرفاق ملف» once the re-read draws it, unless the
    // reader has moved it meanwhile.
    const add = { id: 'add' } as unknown as HTMLElement;
    const attributes: Record<string, string> = {};
    const title = {
      setAttribute: (name: string, value: string) => {
        attributes[name] = value;
      },
    } as unknown as HTMLElement;
    const card = (drawn: HTMLElement | null) => ({
      querySelector: (selector: string) =>
        selector === '[data-request-files-add]' ? drawn : selector === 'h3' ? title : null,
    });
    expect(removalFocus(card(add), 'request')).toBe(add);
    expect(attributes.tabindex).toBeUndefined();
    expect(removalFocus(card(null), 'request')).toBe(title);
    expect(attributes.tabindex).toBe('-1');
    expect(removalFocus(null, 'request')).toBeNull();
    const handOn = FILES.slice(
      FILES.indexOf('const cardRef = useRef'),
      FILES.indexOf('}, [offersAdd]);'),
    );
    expect(handOn).toContain('if (!offersAdd || card === null) return;');
    expect(handOn).toContain("const heading = card.querySelector('h3');");
    expect(handOn).toContain('if (heading !== null && document.activeElement === heading) {');
    expect(handOn).toContain('card.querySelector<HTMLElement>(`[data-${of}-files-add]`)?.focus();');
    expect(FILES).toMatch(/const AddFileDialog = [\s\S]*?<AdministrationDialogFrame\n/u);
  });

  it('words a refused file write as the record’s acts do, never as a page to reload', () => {
    const words = { stale: '«stale»', staleUnread: '«staleUnread»', moved: '«moved»' };
    // A moved version: the record has already re-read, so the next press carries the new one.
    const stale = new ApiError(ErrorCodes.STALE_DOCUMENT, 'stale', 409);
    expect(fileRefusal(stale, false, words, 'ar')).toBe(words.stale);
    // A request that moved on: it no longer allows this, and the page shows where it stands.
    const sent = new ApiError(ErrorCodes.ADMINISTRATION_INVALID_TRANSITION, 'sent', 422);
    expect(fileRefusal(sent, false, words, 'en')).toBe(words.moved);
    // Neither is claimed of the page while the request could not be read again.
    for (const refusal of [stale, sent]) {
      expect(fileRefusal(refusal, true, words, 'ar')).toBe(words.staleUnread);
    }
    // Anything else through the shared table, in the reader's language.
    const full = new ApiError(ErrorCodes.ADMINISTRATION_ATTACHMENT_LIMIT, 'full', 422);
    for (const unread of [false, true]) {
      expect(fileRefusal(full, unread, words, 'ar')).toBe(errorMessage(full, 'ar'));
    }
    // And so, of the page or not, is one that comes after its dialog was closed.
    expect(FILES.match(/errorMessage\(/gu)).toHaveLength(3);
  });

  it('titles the viewer by its act, the label wrapping beneath it and the file’s name above the file', () => {
    // The shared dialog's heading is one cut line with no direction of its own: a long label in the
    // other script would lose its beginning there.
    const viewer = FILES.slice(
      FILES.indexOf('const FileViewer'),
      FILES.indexOf('const AddFileDialog'),
    );
    expect(viewer).toContain('title={t(`${P}.open`)}');
    // The description is a string on a `<p>` with no direction of its own: the label goes in
    // isolated, so «Quote (v2).» keeps its full stop at its end on an Arabic page, and an Arabic
    // label its own order on an English one — in the viewer and in the removal alike.
    expect(isolatedLabel('Quote (v2).')).toBe('\u2068Quote (v2).\u2069');
    expect(isolatedLabel('عرض سعر (نهائي).')).toBe('\u2068عرض سعر (نهائي).\u2069');
    expect(viewer).toContain(
      '{...(file === null ? {} : { description: isolatedLabel(file.label) })}',
    );
    expect(
      FILES.match(
        /\{\.\.\.\(file === null \? \{\} : \{ description: isolatedLabel\(file\.label\) \}\)\}/gu,
      ),
    ).toHaveLength(2);
    expect(FILES).not.toContain('description: file.label');
    expect(viewer).not.toContain('title={file?.label');
    expect(viewer).toContain('<ModuleFileViewer');
    expect(VIEWER).toMatch(
      /<p className="mb-3 break-all text-xs [^"]*">\s*<span dir="ltr">\{file\.fileName\}<\/span>/u,
    );
    expect(VIEWER).toContain('title={file.label}');
    expect(VIEWER).toContain('alt={file.label}');
  });

  it('says the list is full at twenty, in place of the attach', () => {
    const twenty = Array.from({ length: 20 }, (_, i) =>
      requestFile({ attachmentId: `6500000000000000000000${String(i).padStart(2, '0')}` }),
    );
    const card = cardOf(render({ ...DRAFT, attachments: twenty }, [VIEW, CREATE, EDIT]));
    expect(card).toContain(ar(`${F}.full`));
    expect(card).not.toContain(`>${ar(`${F}.add`)}</button>`);
    expect(cardOf(render({ ...DRAFT, attachments: twenty.slice(1) }))).not.toContain(
      ar(`${F}.full`),
    );
  });

  it('shows each file with its scan state: a clean one opens, the others wear their chip', () => {
    const card = cardOf(
      render(
        purchaseRequestDetail({
          attachments: [
            requestFile(),
            requestFile({ attachmentId: 'f-2', label: OTHER, scanStatus: 'pending' }),
            requestFile({ attachmentId: 'f-3', label: 'صورة', scanStatus: 'blocked' }),
            requestFile({ attachmentId: 'f-4', label: 'مذكرة', scanStatus: null }),
          ],
        }),
      ),
    );
    expect(card).toContain(`aria-label="${ar(`${F}.open`)} — ${requestFile().label}"`);
    expect(card).not.toContain(`aria-label="${ar(`${F}.open`)} — ${OTHER}"`);
    for (const chip of ['pending', 'blocked', 'unavailable']) {
      expect(text(card), chip).toContain(ar(`${F}.scan.${chip}`));
    }
    // The name of the file reads left to right; what it is, in its own direction — on a flex
    // child that cuts itself, so the line keeps the page's side (never `<p dir="auto">`) and a
    // long label in the other script keeps its beginning (never a span inside a cut line).
    // The file's name cuts itself at its own end, so its beginning, its size and its date show.
    const second =
      /<p class="([^"]*)"><span dir="ltr" class="([^"]*)">printer-spec\.pdf<\/span><span class="([^"]*)">/u.exec(
        card,
      );
    expect(second, 'the file’s line: its name, then its size and date').not.toBeNull();
    expect((second?.[1] ?? '').split(' ')).toContain('flex');
    expect((second?.[1] ?? '').split(' ')).not.toContain('truncate');
    expect((second?.[2] ?? '').split(' ')).toEqual(['min-w-0', 'truncate']);
    expect(second?.[3]).toBe('shrink-0');
    const label =
      /<p class="([^"]*)"><span dir="auto" class="([^"]*)">مواصفات الطابعة<\/span><\/p>/u.exec(
        card,
      );
    expect(label, 'the label: its own span, classed, alone in its line').not.toBeNull();
    const line = (label?.[1] ?? '').split(' ');
    expect(line).toContain('flex');
    expect(line).not.toContain('truncate');
    expect((label?.[2] ?? '').split(' ')).toEqual(['min-w-0', 'truncate']);
    expect(card).not.toMatch(/<p [^>]*dir="auto"/u);
  });

  it('re-reads the record with backoff while a file is being scanned, and carries its version', () => {
    expect(QUERIES).toContain(
      'const wait = nextScanWait(query.state.data?.attachments, now, scanWaits.get(query));',
    );
    expect(QUERIES).toContain(
      'return scanRecheckDelay(query.state.data?.attachments, now - wait.since);',
    );
    expect(FILES.match(/version: record\.version\b/gu)).toHaveLength(2);
    // A file of another type is refused before it is sent: the picker checks only its size.
    const mimes = ADMINISTRATION_REQUEST_ATTACHMENT_MIMES;
    expect(fileAllowed({ type: 'application/pdf' }, mimes)).toBe(true);
    expect(fileAllowed({ type: 'image/webp' }, mimes)).toBe(true);
    expect(fileAllowed({ type: 'application/vnd.ms-excel' }, mimes)).toBe(false);
    expect(FILES).toContain('if (picked !== null && !fileAllowed(picked, takes.mimes)) {');
  });
});
