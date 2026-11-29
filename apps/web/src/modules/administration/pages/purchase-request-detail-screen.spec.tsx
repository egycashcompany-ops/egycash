// One purchase request's record and its act dialogs, proven against what they render (P2 plan §4.4,
// §8.6, §9.5): the number — or «مسودة» — as the title, under the module and the register, the
// register's crumb a link only for a reader who may open it; the status beside the crumbs; one
// button per act the server listed, enabled, or disabled with its reason's words, and nothing the
// server did not list; the decision and the return in the approval panel while it offers them,
// else in the header; a withdrawal hidden beside an enabled cancel; a returned draft's notice; the
// facts and the outcome stamps, who decided read from the trail; the lines with their cuts; the
// earlier rounds, a rung named by its caption or its position; the shared loading and error
// panels; and each dialog — its title, its sentence, its required reason where the act needs one,
// its own confirm word, a refusal in the reader's words, and a 204 said, never read.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { type AdministrationPurchaseRequestDetailDto } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { formatDate } from '../../../shared/lib/format';
import { purchaseRequestKey } from '../api/administration-keys';
import { ar, headings, renderScreen, rowOf, text } from '../screen-fixtures';
import {
  act,
  pendingTrail,
  purchaseRequestDetail,
  requestFile,
  requestLine,
} from '../purchase-request-fixtures';
import { mayChangeFiles, requestFileAllowed } from '../components/PurchaseRequestAttachments';
import {
  CancelPurchaseRequestDialog,
  DecidePurchaseRequestDialog,
  ReturnPurchaseRequestDialog,
  SubmitPurchaseRequestDialog,
  actOutcome,
} from '../components/PurchaseRequestActionDialogs';
import { openingFocus } from '../components/AdministrationDialogFrame';
import { PurchaseRequestDetailPage } from './PurchaseRequestDetailPage';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'PurchaseRequestDetailPage.tsx'), 'utf8');
const DIALOGS = readFileSync(join(HERE, '../components/PurchaseRequestActionDialogs.tsx'), 'utf8');
const FRAME = readFileSync(join(HERE, '../components/AdministrationDialogFrame.tsx'), 'utf8');
const FILES = readFileSync(join(HERE, '../components/PurchaseRequestAttachments.tsx'), 'utf8');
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
): string =>
  renderScreen({
    element: <PurchaseRequestDetailPage />,
    route: '/administration/purchase-requests/:id',
    path: '/administration/purchase-requests/pr-1',
    keys,
    seed: request === null ? [] : [[purchaseRequestKey('pr-1'), request]],
    failing: failing ? [purchaseRequestKey('pr-1')] : [],
  });

/** The `<dd>` under the `<dt>` that says `label`. */
const fact = (html: string, label: string): string => {
  const at = html.indexOf(`>${label}</dt>`);
  expect(at, label).toBeGreaterThan(-1);
  return /<dd\b[^>]*>([\s\S]*?)<\/dd>/u.exec(html.slice(at))?.[0] ?? '';
};

/** The act buttons drawn, in order, as `key:enabled`. */
const actsDrawn = (html: string): string[] =>
  [...html.matchAll(/<button[^>]*data-request-act="([a-z]+)"[^>]*>/gu)].map(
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
    expect(fact(html, ar(`${P}.fields.employeeCode`))).toContain('dir="ltr"');
    expect(text(fact(html, ar(`${P}.fields.jobTitle`)))).toBe('أخصائي شئون إدارية');
    expect(text(fact(html, ar(`${P}.fields.branch`)))).toBe('فرع القاهرة');
    expect(text(fact(html, ar(`${P}.fields.neededBy`)))).toContain('١٠');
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
    expect(html).toContain(`title="${ar(`${P}.reasons.notYourStep`)}"`);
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
    expect(notice).toContain('خفّضوا الكمية');
    expect(text(fact(html, ar(`${P}.fields.returnReason`)))).toBe('خفّضوا الكمية');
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
          requestLine({ qty: 10, cancelledQty: 4 }),
          requestLine({ lineId: 'l-2', itemCode: 'ITM-00002', qty: 5 }),
        ],
      }),
    );
    expect(headings(html)).toEqual(
      ['itemCode', 'item', 'unit', 'qty', 'cut', 'remaining', 'notes'].map((column) =>
        ar(`${P}.lines.${column}`),
      ),
    );
    const cut = rowOf(html, 'ITM-00001');
    expect(cut[0]).toContain('dir="ltr"');
    expect([cut[3], cut[4], cut[5]].map((cell) => text(cell ?? ''))).toEqual(['١٠', '٤', '٦']);
    const whole = rowOf(html, 'ITM-00002');
    expect(text(whole[4] ?? '')).toBe('—');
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
    expect(rounds).toContain('data-request-round="1"');
    expect(rounds).toContain(translate('ar', 'approvals.step', { n: '١' }));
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
    expect(rounds).toContain('موافق مع التخفيض');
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

// ── The dialogs ─────────────────────────────────────────────────────────────

const dialog = (node: JSX.Element, keys: string[] = [VIEW]): string =>
  renderScreen({ element: node, route: '/', path: '/', keys });

const LIVE = purchaseRequestDetail();
const close = (): undefined => undefined;

describe('the act dialogs', () => {
  it('submit: names the line count, says what happens next, and confirms with its own word', () => {
    const html = dialog(<SubmitPurchaseRequestDialog open onClose={close} request={DRAFT} />);
    expect(html).toContain(ar(`${P}.dialogs.submit.title`));
    expect(html).toContain(translate('ar', `${P}.dialogs.submit.body`, { count: '٢' }));
    expect(html).toContain(`>${ar(`${P}.dialogs.submit.confirm`)}</button>`);
    expect(DIALOGS).toContain('body: submitBody(request)');
  });

  it('decide: approve or reject, nothing chosen at open, a comment box, the decision’s own confirm', () => {
    const html = dialog(<DecidePurchaseRequestDialog open onClose={close} request={LIVE} />, [
      APPROVE,
    ]);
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
    expect(DIALOGS).toContain('if (body === null) return;');
    expect(DIALOGS).toContain('await decide.mutateAsync({ id: request.id, body });');
    // A rejection asks its reason; cuts that would leave nothing hold the confirm and say why.
    expect(DIALOGS).toContain(
      "...(rejecting\n        ? [{ key: 'comment', label: t(`${P}.fields.rejectionReason`), ok: comment.trim() !== '' }]",
    );
    expect(DIALOGS).toContain('saveDisabled={nothingLeft}');
    expect(DIALOGS).toContain("saveVariant={rejecting ? 'danger' : 'primary'}");
  });

  it('return: says what a return does, asks a reason, confirms with its own word', () => {
    const html = dialog(<ReturnPurchaseRequestDialog open onClose={close} request={LIVE} />, [
      APPROVE,
    ]);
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
      <CancelPurchaseRequestDialog open onClose={close} request={LIVE} act="cancel" />,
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
      <CancelPurchaseRequestDialog open onClose={close} request={DRAFT} act="withdraw" />,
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
        act="withdraw"
      />,
    );
    expect(returned).toContain(ar(`${P}.fields.cancelReason`));
    expect(DIALOGS).toContain('body: cancelBody(request, reason)');
  });

  it('closes each dialog once its act lands, after saying the outcome — never on a refusal alone', () => {
    // Each of the four presses: the outcome said, then the dialog closed, inside its `try`.
    expect(
      DIALOGS.match(/toast\.success\([\s\S]{0,160}?\);\n\s+onClose\(\);\n\s+\} catch/gu),
    ).toHaveLength(4);
    expect(DIALOGS.match(/\} catch \(error\) \{\n\s+setFailure\(error\);\n\s+\}/gu)).toHaveLength(
      4,
    );
  });

  it('closes a refused dialog once the re-read record no longer lists its act, saying why — no dead confirm', () => {
    // A race lost to a cancel or to the settling decision re-reads the record (the write hooks);
    // once it shows the act gone, the dialog closes with the sentence as its outcome, as a 204
    // closes with its own, rather than keeping a confirm that would only be refused again.
    const hook = DIALOGS.slice(
      DIALOGS.indexOf('const useClosedWhenActGone'),
      DIALOGS.indexOf('}, [open, failure, request, key]);'),
    );
    expect(hook).toContain('if (!actGoneAfterRefusal(open, failure, request, key)) return;');
    // The toast cuts its title to one line and wraps its description: the sentence is the
    // description, under a title short enough to be read whole on a phone.
    expect(hook).toMatch(
      /toast\.error\(t\(`\$\{P\}\.refusals\.movedTitle`\), t\(`\$\{P\}\.refusals\.moved`\)\);\n\s+onClose\(\);/u,
    );
    for (const locale of ['en', 'ar'] as const) {
      expect(translate(locale, `${P}.refusals.movedTitle`).length, locale).toBeLessThanOrEqual(40);
    }
    // Watched by each of the four, for the act its button named.
    expect(
      DIALOGS.match(
        /useClosedWhenActGone\(open, failure, request, '(submit|decide|return)', onClose\);/gu,
      ),
    ).toHaveLength(3);
    expect(DIALOGS).toContain('useClosedWhenActGone(open, failure, request, act, onClose);');
    // The sentence says the page now shows where the request stands — no «reload» left to do.
    expect(ar(`${P}.refusals.moved`)).not.toContain('تحميل');
    // The frame's one disabled confirm stays the decision's «nothing left».
    expect(DIALOGS.match(/saveDisabled=/gu)).toHaveLength(1);
  });

  it('says a 204 as the outcome and that the request is out of reach, reading nothing from it', () => {
    const t = (key: string): string => translate('ar', key);
    expect(actOutcome(t, `${P}.outcomes.decided`, undefined)).toBe(
      `${ar(`${P}.outcomes.decided`)} ${ar(`${P}.outcomes.gone`)}`,
    );
    expect(actOutcome(t, `${P}.outcomes.decided`, LIVE)).toBe(ar(`${P}.outcomes.decided`));
    expect(
      DIALOGS.match(/actOutcome\(t, `\$\{P\}\.outcomes\.(decided|returned)`, answered\)/gu),
    ).toHaveLength(2);
  });

  it('keeps a refusal in the dialog in the reader’s words, and a stale press its typing', () => {
    expect(DIALOGS).toContain('if (isStaleRefusal(failure)) return t(`${P}.refusals.stale`);');
    expect(DIALOGS).toContain('return requestRefusalAlert(failure, locale, t, shown);');
    // The typing is cleared on opening only, never by a re-read underneath.
    expect(DIALOGS.match(/useEffect\(\(\) => \{\n\s+if \(!?open\)/gu)?.length).toBe(4);
    // A refusal is brought into view above a body that may have scrolled — a hundred cut rows.
    const reveal = FRAME.slice(FRAME.indexOf('useEffect(() => {'), FRAME.indexOf('}, [error]);'));
    expect(reveal).toContain(
      "if (error !== null) alertRef.current?.scrollIntoView?.({ block: 'nearest' });",
    );
    expect(FRAME).toMatch(/<p\s+ref=\{alertRef\}\s+role="alert"/u);
  });

  it('moves the focus into a dialog that opens, and back to its opener when it closes', () => {
    // The shared `Dialog` does neither (cross-module finding 13); the frame does, for the module's
    // dialogs. With no DOM in the suite the effect is read in source, and the choice it makes is
    // the pure `openingFocus`, run on stand-ins for the body.
    const effect = FRAME.slice(FRAME.indexOf('const bodyRef'), FRAME.indexOf('}, [open]);'));
    expect(effect).toContain('if (!open) return undefined;');
    expect(effect).toContain(
      'const opener = active instanceof HTMLElement && active !== document.body ? active : null;',
    );
    expect(effect).toContain(
      'const frame = requestAnimationFrame(() => openingFocus(bodyRef.current)?.focus());',
    );
    expect(effect).toContain('if (opener !== null && opener.isConnected) opener.focus();');
    expect(FRAME).toContain('<div ref={bodyRef} className="space-y-4">');

    const control = (shown: boolean): HTMLElement =>
      ({ offsetParent: shown ? {} : null }) as unknown as HTMLElement;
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
    expect(asked[0]).toContain('textarea:not([disabled])');
    expect(asked[0]).toContain('button:not([disabled])');
    // A body with no control — a submission, a draft's withdrawal — focuses the heading, made
    // focusable for it, never the footer's confirm.
    expect(openingFocus(body([]))).toBe(heading);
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

  it('stands under the request on every record, its caption the formats and the bound', () => {
    const card = cardOf(render());
    expect(text(card)).toContain(ar(`${F}.caption`, { size: '١٠' }));
    expect(text(card)).toContain(ar(`${F}.empty`));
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

  it('keeps an open file dialog and its refusal when a re-read ends the draft', () => {
    // A refused write (422 INVALID_TRANSITION) or the branch signal re-reads the record, which then
    // lists no edit and no submit: the dialog stays until the reader closes it, as the acts' do.
    expect(FILES).not.toMatch(/\{mayChange && \(\s*<(AddFileDialog|RemoveFileDialog)/u);
    expect(FILES).toContain(
      '<AddFileDialog open={adding} onClose={() => setAdding(false)} request={request} />',
    );
    expect(FILES).toContain(
      '<RemoveFileDialog request={request} file={removing} onClose={() => setRemoving(null)} />',
    );
    // Only what opens them is the record's to offer.
    expect(FILES).toContain('{...(mayChange && !full');
    expect(FILES).toMatch(
      /\{mayChange && \(\s*<Button[\s\S]*?onClick=\{\(\) => setRemoving\(file\)\}/u,
    );
    // Focus moves into the removal and the viewer as they open, on their harmless button; the add
    // dialog is drawn by the module's frame, which moves it in and back itself (P2.W1).
    expect(
      FILES.match(/<Button variant="secondary" autoFocus onClick=\{onClose\}>/gu),
    ).toHaveLength(2);
    expect(FILES).toMatch(/const AddFileDialog = [\s\S]*?<AdministrationDialogFrame\n/u);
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
    expect(card).toContain('<span dir="ltr">printer-spec.pdf</span>');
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
    expect(FILES.match(/version: request\.version,/gu)).toHaveLength(2);
    // A file of another type is refused before it is sent: the picker checks only its size.
    expect(requestFileAllowed({ type: 'application/pdf' })).toBe(true);
    expect(requestFileAllowed({ type: 'image/webp' })).toBe(true);
    expect(requestFileAllowed({ type: 'application/vnd.ms-excel' })).toBe(false);
    expect(FILES).toContain('if (picked !== null && !requestFileAllowed(picked)) {');
  });
});
