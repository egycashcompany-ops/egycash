// A purchase request's pure rules (P2 plan §4.2, §4.4, §12.1; P2.2's share): who may raise one and
// each refusal's detail, a draft being its requester's alone, an edit's unknown and retired lines,
// the two separation-of-duties pairs as the record reads them, and the acts the record offers each
// reader at each status — every `enabled` and every `reason`. P2.3: pair A1's set, which the
// submission takes off the live rung's holders. P2.4: the pairs' refusal over every round shape,
// B1 refusing an override's second empty rung; a rejection's reason; a cut's bounds, a cut to 0
// and never every line at 0; the return's fold, a line cut to nothing removed; and the rungs left
// and the stuck audience they choose. P2.5: the cancel table of §7.4 — who may end a request at
// each status, "before a decision" for the requester's withdrawal, the reason where a row needs
// one, and the order those refusals come in — and the record's cancel and withdrawal agreeing
// with what the route allows.
import {
  ADMINISTRATION_PURCHASE_REQUEST_STATUSES,
  ErrorCodes,
  type AdministrationPurchaseRequestStatus,
} from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import { type AppError } from '../../../../shared/errors';
import {
  beforeDecision,
  cancelAuthorityOf,
  cancelAuthorityRefusal,
  cancelRowOf,
  cancelRuleRefusal,
  cutsRefusal,
  foldCuts,
  inPairA1,
  inPairB1,
  linesAfterCuts,
  pairA1Of,
  rejectionReasonRefusal,
  separationOfDutiesRefusal,
  stuckAudienceOf,
  inactiveItemsRefusal,
  invalidTransition,
  isRequester,
  purchaseRequestActions,
  requesterRefusal,
  unknownLinesRefusal,
  type ActionFacts,
} from './purchase-request-rules';

const BRANCH = '64a0000000000000000000b1';
const OTHER_BRANCH = '64a0000000000000000000b2';
const REQUESTER = '64a0000000000000000000a1';
const COLLEAGUE = '64a0000000000000000000a2';
const APPROVER = '64a0000000000000000000a3';

const answer = (refusal: AppError | null) =>
  refusal === null
    ? null
    : {
        code: refusal.code,
        status: refusal.httpStatus,
        details: refusal.details?.map((detail) => `${detail.field ?? ''}:${detail.code}`),
      };

describe('who may raise a request (OD-16 A; P2 plan §4.2)', () => {
  const employee = (
    over: Partial<{ status: 'active' | 'exited'; branchId: string | null }> = {},
  ) => ({
    status: 'active' as const,
    branchId: BRANCH,
    ...over,
  });

  it('an employee placed in their department copy’s branch raises one', () => {
    expect(
      requesterRefusal({ employee: employee(), department: { branchId: BRANCH, open: true } }),
    ).toBeNull();
  });

  it('a login that names no employee: 422, requester · noEmployee', () => {
    expect(answer(requesterRefusal({ employee: null, department: null }))).toEqual({
      code: ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
      status: 422,
      details: ['requester:noEmployee'],
    });
  });

  it('an employee with no branch, or no department: 422, requester · unplaced', () => {
    for (const facts of [
      { employee: employee({ branchId: null }), department: { branchId: BRANCH, open: true } },
      { employee: employee(), department: null },
    ]) {
      expect(answer(requesterRefusal(facts))?.details).toEqual(['requester:unplaced']);
    }
  });

  it('a closed copy, or a copy in a closed branch, is no department to file on: 422, requester · unplaced, before exited and placementMismatch (the owner’s answer of 2026-11-29)', () => {
    for (const facts of [
      { employee: employee(), department: { branchId: BRANCH, open: false } },
      { employee: employee({ status: 'exited' }), department: { branchId: BRANCH, open: false } },
      { employee: employee(), department: { branchId: OTHER_BRANCH, open: false } },
    ]) {
      expect(answer(requesterRefusal(facts))).toEqual({
        code: ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
        status: 422,
        details: ['requester:unplaced'],
      });
    }
  });

  it('an employee who has left: 422 ADMINISTRATION_EMPLOYEE_EXITED, requester · exited', () => {
    expect(
      answer(
        requesterRefusal({
          employee: employee({ status: 'exited' }),
          department: { branchId: BRANCH, open: true },
        }),
      ),
    ).toEqual({
      code: ErrorCodes.ADMINISTRATION_EMPLOYEE_EXITED,
      status: 422,
      details: ['requester:exited'],
    });
  });

  it('an employee whose branch is not their copy’s: 422, requester · placementMismatch', () => {
    expect(
      answer(
        requesterRefusal({
          employee: employee(),
          department: { branchId: OTHER_BRANCH, open: true },
        }),
      )?.details,
    ).toEqual(['requester:placementMismatch']);
  });
});

describe('a draft is its requester’s (P2 plan §1.2 item 22)', () => {
  it('compares the login ids, whatever their type', () => {
    expect(isRequester({ requesterUserId: REQUESTER }, REQUESTER)).toBe(true);
    expect(isRequester({ requesterUserId: { toString: () => REQUESTER } }, REQUESTER)).toBe(true);
    expect(isRequester({ requesterUserId: REQUESTER }, COLLEAGUE)).toBe(false);
  });
});

describe('a draft edit’s lines and status', () => {
  it('names each unknown line id by its index: 422, lines.<i>.lineId · unknownLine', () => {
    expect(unknownLinesRefusal([])).toBeNull();
    expect(answer(unknownLinesRefusal([1, 3]))).toEqual({
      code: ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
      status: 422,
      details: ['lines.1.lineId:unknownLine', 'lines.3.lineId:unknownLine'],
    });
  });

  it('names each retired item named anew: 422 REFERENCE_INACTIVE, lines.<i>.itemId · inactive', () => {
    expect(inactiveItemsRefusal([])).toBeNull();
    expect(answer(inactiveItemsRefusal([0]))).toEqual({
      code: ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE,
      status: 422,
      details: ['lines.0.itemId:inactive'],
    });
  });

  it('a status that does not allow the act: 422 INVALID_TRANSITION, status · the status', () => {
    expect(answer(invalidTransition('pendingApproval'))).toEqual({
      code: ErrorCodes.ADMINISTRATION_INVALID_TRANSITION,
      status: 422,
      details: ['status:pendingApproval'],
    });
  });
});

describe('the pairs, as the record reads them (OD-21 B)', () => {
  const request = {
    requesterUserId: REQUESTER,
    createdBy: REQUESTER,
    submittedBy: null,
    approvalSteps: [{ deciderUserId: APPROVER }, { deciderUserId: null }],
  };

  it('A1 names the requester, the creator and the submitter', () => {
    expect(inPairA1(request, REQUESTER)).toBe(true);
    expect(inPairA1({ ...request, submittedBy: COLLEAGUE }, COLLEAGUE)).toBe(true);
    expect(inPairA1({ ...request, createdBy: COLLEAGUE }, COLLEAGUE)).toBe(true);
    expect(inPairA1(request, APPROVER)).toBe(false);
  });

  it('A1’s set is the three ids, each once, as strings — and none for a role nobody has yet', () => {
    // A draft not yet submitted has no submitter; on a purchase request the three are one person.
    expect(pairA1Of(request)).toEqual([REQUESTER]);
    // The submission names its caller as the submitter before it asks who may decide (P2 plan §8.2).
    expect(pairA1Of({ ...request, submittedBy: REQUESTER })).toEqual([REQUESTER]);
    // Should the three ever differ, each is barred.
    expect(
      pairA1Of({ requesterUserId: REQUESTER, createdBy: COLLEAGUE, submittedBy: APPROVER }),
    ).toEqual([REQUESTER, COLLEAGUE, APPROVER]);
    expect(
      pairA1Of({
        requesterUserId: { toString: () => REQUESTER },
        createdBy: undefined,
        submittedBy: null,
      }),
    ).toEqual([REQUESTER]);
  });

  it('B1 names whoever decided a rung of the current round, and nobody for an empty one', () => {
    expect(inPairB1(request, APPROVER)).toBe(true);
    expect(inPairB1(request, COLLEAGUE)).toBe(false);
    expect(inPairB1({ ...request, approvalSteps: [] }, APPROVER)).toBe(false);
  });
});

describe('the acts a record offers (P2 plan §4.4)', () => {
  const VIEW = 'administrationPurchaseRequest.view';
  const CREATE = 'administrationPurchaseRequest.create';
  const EDIT = 'administrationPurchaseRequest.edit';
  const APPROVE = 'administrationPurchaseRequest.approve';
  const CANCEL = 'administrationPurchaseRequest.cancel';
  const OVERRIDE = 'approval.override';

  const facts = (
    over: Partial<ActionFacts> & {
      keys?: string[];
      uncovered?: string[];
      unloaded?: string[];
    } = {},
  ) => {
    const { keys = [VIEW, CREATE, EDIT], uncovered = [], unloaded = [], ...rest } = over;
    return {
      status: 'draft' as AdministrationPurchaseRequestStatus,
      userId: REQUESTER,
      requesterUserId: REQUESTER,
      createdBy: REQUESTER,
      submittedBy: null,
      approvalSteps: [],
      holds: (key: string) => keys.includes(key),
      covers: (key: string) => keys.includes(key) && !uncovered.includes(key),
      loads: (key: string) => !unloaded.includes(key),
      // `.view`'s scope finds the request wherever the reader holds it, unless the case says not.
      viewReads: keys.includes(VIEW),
      trail: null,
      ...rest,
    } satisfies ActionFacts;
  };
  const acts = (f: ActionFacts) =>
    purchaseRequestActions(f).map(
      (act) => `${act.key}:${act.permission}:${act.enabled ? 'on' : (act.reason ?? '?')}`,
    );

  it('a draft: its requester edits, submits and withdraws it', () => {
    expect(acts(facts())).toEqual([
      `edit:${EDIT}:on`,
      `submit:${CREATE}:on`,
      `withdraw:${VIEW}:on`,
    ]);
  });

  it('a draft: a colleague holding the same keys is shown both acts disabled, notRequester, and no withdrawal', () => {
    expect(acts(facts({ userId: COLLEAGUE }))).toEqual([
      `edit:${EDIT}:notRequester`,
      `submit:${CREATE}:notRequester`,
    ]);
  });

  it('a draft: a key that does not cover the Unit says outOfReach, before ownership', () => {
    expect(acts(facts({ uncovered: [EDIT], userId: COLLEAGUE }))).toEqual([
      `edit:${EDIT}:outOfReach`,
      `submit:${CREATE}:notRequester`,
    ]);
  });

  it('a draft: a covering key whose scope the top bar narrows away from the request says outOfReach — its route would 404', () => {
    expect(acts(facts({ unloaded: [EDIT, CREATE] }))).toEqual([
      `edit:${EDIT}:outOfReach`,
      `submit:${CREATE}:outOfReach`,
      `withdraw:${VIEW}:on`,
    ]);
    // The cancel is loaded under `.view`, never under its own key's scope: the key's cover is its
    // authority (P2 plan §7.4).
    expect(acts(facts({ keys: [VIEW, CANCEL], unloaded: [CANCEL], userId: COLLEAGUE }))).toEqual([
      `cancel:${CANCEL}:on`,
    ]);
  });

  it('a draft: a `.view` whose scope does not find the request puts the cancel and the withdrawal out of reach — their route loads under it (P2.5)', () => {
    // The top bar narrows it away, or it reads another copy or its holder's own requests only —
    // though its selector still names the request's branch, which is all `loads` asks.
    expect(acts(facts({ keys: [VIEW, CANCEL], viewReads: false }))).toEqual([
      `cancel:${CANCEL}:outOfReach`,
      `withdraw:${VIEW}:outOfReach`,
    ]);
  });

  it('a draft: a cancel holder without `.view` meets the route’s gate, whatever their key covers (P2.5)', () => {
    expect(acts(facts({ keys: [APPROVE, CANCEL], userId: COLLEAGUE }))).toEqual([
      `cancel:${CANCEL}:outOfReach`,
    ]);
  });

  it('a draft: nothing is listed under a key the reader does not hold', () => {
    expect(acts(facts({ keys: [VIEW], userId: COLLEAGUE }))).toEqual([]);
    expect(acts(facts({ keys: [] }))).toEqual([]);
  });

  it('a draft: a cancel holder is offered the cancel where the key covers the Unit (P2.5)', () => {
    expect(acts(facts({ keys: [VIEW, CANCEL], userId: COLLEAGUE }))).toEqual([
      `cancel:${CANCEL}:on`,
    ]);
    expect(acts(facts({ keys: [VIEW, CANCEL], uncovered: [CANCEL], userId: COLLEAGUE }))).toEqual([
      `cancel:${CANCEL}:outOfReach`,
    ]);
  });

  describe('pendingApproval', () => {
    const pending = (over: Partial<ActionFacts> & { keys?: string[]; unloaded?: string[] } = {}) =>
      facts({ status: 'pendingApproval', submittedBy: REQUESTER, ...over });

    it('the requester withdraws before the round’s first entry, and not after: decided', () => {
      expect(acts(pending())).toEqual([`withdraw:${VIEW}:on`]);
      expect(acts(pending({ approvalSteps: [{ deciderUserId: APPROVER }] }))).toEqual([
        `withdraw:${VIEW}:decided`,
      ]);
    });

    it('a reader who opened it through `.approve`, whose `.view` does not find it: the cancel is out of reach though `.cancel` covers the Unit, and so is the requester’s withdrawal (P2.5)', () => {
      expect(
        acts(pending({ keys: [VIEW, APPROVE, CANCEL], viewReads: false, userId: COLLEAGUE })),
      ).toEqual([
        `decide:${APPROVE}:notYourStep`,
        `return:${APPROVE}:notYourStep`,
        `cancel:${CANCEL}:outOfReach`,
      ]);
      // A requester HR moved to another copy, who reads their request through `.approve`.
      expect(acts(pending({ keys: [VIEW], viewReads: false }))).toEqual([
        `withdraw:${VIEW}:outOfReach`,
      ]);
    });

    it('an approver on the live rung decides and returns', () => {
      expect(
        acts(
          pending({
            userId: APPROVER,
            keys: [VIEW, APPROVE],
            trail: { viewerMayDecide: true, viewerMayOverride: false },
          }),
        ),
      ).toEqual([`decide:${APPROVE}:on`, `return:${APPROVE}:on`]);
    });

    it('an approve holder on no rung of the chain: notYourStep; with no trail at all, the same', () => {
      for (const trail of [{ viewerMayDecide: false, viewerMayOverride: false }, null]) {
        expect(acts(pending({ userId: APPROVER, keys: [APPROVE], trail }))).toEqual([
          `decide:${APPROVE}:notYourStep`,
          `return:${APPROVE}:notYourStep`,
        ]);
      }
    });

    it('an override within reach decides under the override key', () => {
      expect(
        acts(
          pending({
            userId: APPROVER,
            keys: [OVERRIDE],
            trail: { viewerMayDecide: false, viewerMayOverride: true },
          }),
        ),
      ).toEqual([`decide:${OVERRIDE}:on`, `return:${OVERRIDE}:on`]);
    });

    it('a request neither deciding key’s narrowed scope still reads: outOfReach on both, before the pairs — the route would 404', () => {
      const onChain = { viewerMayDecide: true, viewerMayOverride: true };
      expect(
        acts(
          pending({
            userId: APPROVER,
            keys: [VIEW, APPROVE, OVERRIDE],
            unloaded: [APPROVE, OVERRIDE],
            trail: onChain,
          }),
        ),
      ).toEqual([`decide:${APPROVE}:outOfReach`, `return:${APPROVE}:outOfReach`]);
      // Either key whose scope still reads it is enough: the route tries both.
      expect(
        acts(
          pending({
            userId: APPROVER,
            keys: [APPROVE, OVERRIDE],
            unloaded: [APPROVE],
            trail: onChain,
          }),
        ),
      ).toEqual([`decide:${APPROVE}:on`, `return:${APPROVE}:on`]);
      // The route's load comes before the pairs, so the requester out of reach reads outOfReach.
      expect(acts(pending({ keys: [APPROVE], unloaded: [APPROVE], trail: onChain }))).toEqual([
        `decide:${APPROVE}:outOfReach`,
        `return:${APPROVE}:outOfReach`,
      ]);
    });

    it('pair A1 keeps the requester off both, even on a rung: separationOfDuties', () => {
      expect(
        acts(
          pending({
            keys: [APPROVE],
            trail: { viewerMayDecide: true, viewerMayOverride: false },
          }),
        ),
      ).toEqual([`decide:${APPROVE}:separationOfDuties`, `return:${APPROVE}:separationOfDuties`]);
    });

    it('pair B1 keeps a rung’s decider off the next decision, and not off a return', () => {
      expect(
        acts(
          pending({
            userId: APPROVER,
            keys: [APPROVE],
            approvalSteps: [{ deciderUserId: APPROVER }],
            trail: { viewerMayDecide: true, viewerMayOverride: false },
          }),
        ),
      ).toEqual([`decide:${APPROVE}:separationOfDuties`, `return:${APPROVE}:on`]);
    });
  });

  it('approved: only a cancel holder’s cancel; no edit, no withdrawal', () => {
    expect(acts(facts({ status: 'approved', keys: [VIEW, EDIT, CANCEL] }))).toEqual([
      `cancel:${CANCEL}:on`,
    ]);
  });

  it.each(['rejected', 'cancelled', 'closed'] as const)(
    '%s: nothing, whatever the reader holds',
    (status) => {
      expect(
        acts(
          facts({
            status,
            keys: [VIEW, CREATE, EDIT, APPROVE, CANCEL, OVERRIDE],
            trail: { viewerMayDecide: true, viewerMayOverride: true },
          }),
        ),
      ).toEqual([]);
    },
  );
});

describe('the cancel and the withdrawal (OD-28 A, OD-28.4 (i); P2 plan §7.4; P2.5)', () => {
  const NUMBER = 'PR-2026-000007';
  const decidedRound = [{ deciderUserId: APPROVER }];

  /**
   * What the service answers one cancel, the authority's refusals first, then — the version being
   * current — the act's rules: `ok`, or the refusal's code, status and details.
   */
  const verdict = (cancel: {
    status: AdministrationPurchaseRequestStatus;
    coversCancel?: boolean;
    requester?: boolean;
    number?: string | null;
    approvalSteps?: { deciderUserId: string }[];
    reason?: string;
  }) => {
    const authority = cancelAuthorityOf({
      coversCancel: cancel.coversCancel ?? false,
      requester: cancel.requester ?? false,
    });
    const first = cancelAuthorityRefusal(cancel.status, authority);
    if (first !== null || authority === null) return answer(first);
    return (
      answer(
        cancelRuleRefusal({
          status: cancel.status,
          authority,
          number: cancel.number ?? null,
          approvalSteps: cancel.approvalSteps ?? [],
          reason: cancel.reason,
        }),
      ) ?? 'ok'
    );
  };
  const forbidden = { code: ErrorCodes.FORBIDDEN, status: 403, details: undefined };
  const reasonRequired = {
    code: ErrorCodes.ADMINISTRATION_REASON_REQUIRED,
    status: 422,
    details: ['reason:required'],
  };
  const decided = {
    code: ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
    status: 422,
    details: ['approvalSteps:decided'],
  };
  const holder = { coversCancel: true };
  const own = { requester: true };

  it('rows 6 to 8 are the cancel’s, and no other status has one', () => {
    expect(
      ADMINISTRATION_PURCHASE_REQUEST_STATUSES.filter((status) => cancelRowOf(status) !== null),
    ).toEqual(['draft', 'pendingApproval', 'approved']);
  });

  it('the right: a covering holder of the key, else the requester, else nobody — the key’s holder winning when one caller is both', () => {
    expect(cancelAuthorityOf({ coversCancel: true, requester: false })).toBe('cancel');
    expect(cancelAuthorityOf({ coversCancel: true, requester: true })).toBe('cancel');
    expect(cancelAuthorityOf({ coversCancel: false, requester: true })).toBe('withdrawal');
    expect(cancelAuthorityOf({ coversCancel: false, requester: false })).toBeNull();
  });

  it('row 6, a draft that never took a number: the holder and the requester end it without a reason', () => {
    expect(verdict({ status: 'draft', ...holder })).toBe('ok');
    expect(verdict({ status: 'draft', ...own })).toBe('ok');
  });

  it('row 6, a draft that carries a number — a returned request: a reason, from either', () => {
    for (const who of [holder, own]) {
      expect(verdict({ status: 'draft', number: NUMBER, ...who })).toEqual(reasonRequired);
      expect(verdict({ status: 'draft', number: NUMBER, reason: '   ', ...who })).toEqual(
        reasonRequired,
      );
      expect(verdict({ status: 'draft', number: NUMBER, reason: 'لم يعد مطلوبًا', ...who })).toBe(
        'ok',
      );
    }
  });

  it('row 7: the holder, with a reason, before or after the round’s first entry', () => {
    const at = { status: 'pendingApproval' as const, number: NUMBER, ...holder };
    expect(verdict(at)).toEqual(reasonRequired);
    expect(verdict({ ...at, reason: 'اشتُري خارجيًا' })).toBe('ok');
    expect(verdict({ ...at, reason: 'اشتُري خارجيًا', approvalSteps: decidedRound })).toBe('ok');
  });

  it('row 7: the requester withdraws, with a reason, only before the round’s first entry — after it, 422 approvalSteps · decided', () => {
    const at = { status: 'pendingApproval' as const, number: NUMBER, ...own };
    expect(verdict({ ...at, reason: 'لم يعد مطلوبًا' })).toBe('ok');
    expect(verdict(at)).toEqual(reasonRequired);
    expect(verdict({ ...at, reason: 'لم يعد مطلوبًا', approvalSteps: decidedRound })).toEqual(
      decided,
    );
    // The withdrawal's own rule comes before its reason: a reason would not help.
    expect(verdict({ ...at, approvalSteps: decidedRound })).toEqual(decided);
  });

  it('row 8, approved: the holder with a reason; the requester is 403 — an approved request is no withdrawal', () => {
    const at = { status: 'approved' as const, number: NUMBER };
    expect(verdict({ ...at, ...holder })).toEqual(reasonRequired);
    expect(verdict({ ...at, ...holder, reason: 'اشتُري خارجيًا' })).toBe('ok');
    expect(verdict({ ...at, ...own, reason: 'اشتُري خارجيًا' })).toEqual(forbidden);
  });

  it('a caller who is neither is 403 at every status, before the status is said', () => {
    for (const status of ADMINISTRATION_PURCHASE_REQUEST_STATUSES) {
      expect(verdict({ status, number: NUMBER, reason: 'سبب' }), status).toEqual(forbidden);
    }
  });

  it.each(['rejected', 'cancelled', 'closed'] as const)(
    '%s defines no cancel: 422 INVALID_TRANSITION · its status, to the holder and the requester alike',
    (status) => {
      for (const who of [holder, own]) {
        expect(verdict({ status, number: NUMBER, reason: 'سبب', ...who })).toEqual({
          code: ErrorCodes.ADMINISTRATION_INVALID_TRANSITION,
          status: 422,
          details: [`status:${status}`],
        });
      }
    },
  );

  it('“before a decision” is before the current round’s first entry — a return starts the next one empty', () => {
    expect(beforeDecision({ approvalSteps: [] })).toBe(true);
    expect(beforeDecision({ approvalSteps: [{ deciderUserId: null }] })).toBe(false);
    expect(beforeDecision({ approvalSteps: decidedRound })).toBe(false);
  });
});

describe('the pairs’ refusal (OD-21 B; design §6.6; P2.4)', () => {
  const SECOND = '64a0000000000000000000a4';
  const entry = (deciderUserId: string | null) => ({ deciderUserId });
  const request = (approvalSteps: { deciderUserId: string | null }[] = []) => ({
    requesterUserId: REQUESTER,
    createdBy: REQUESTER,
    submittedBy: REQUESTER,
    approvalSteps,
  });
  const decide = { pairB1: true };
  const returning = { pairB1: false };

  it('A1 refuses the requester a decision and a return, on any round, holding any key: 403 actor · A1', () => {
    for (const steps of [[], [entry(APPROVER)], [entry(null), entry(SECOND)]]) {
      for (const act of [decide, returning]) {
        expect(answer(separationOfDutiesRefusal(request(steps), REQUESTER, act))).toEqual({
          code: ErrorCodes.ADMINISTRATION_SEPARATION_OF_DUTIES,
          status: 403,
          details: ['actor:A1'],
        });
      }
    }
  });

  it('A1 names the creator and the submitter too, should they ever differ from the requester', () => {
    const odd = { ...request(), createdBy: COLLEAGUE, submittedBy: SECOND };
    expect(answer(separationOfDutiesRefusal(odd, COLLEAGUE, decide))?.details).toEqual([
      'actor:A1',
    ]);
    expect(answer(separationOfDutiesRefusal(odd, SECOND, returning))?.details).toEqual([
      'actor:A1',
    ]);
  });

  it('B1 refuses a decision to whoever decided another rung of this round: 403 actor · B1', () => {
    // Rung 0's decider on rung 1, as a rung holder, an override holder or a delegate alike: the
    // pairs read the login, never the key it acts under.
    expect(answer(separationOfDutiesRefusal(request([entry(APPROVER)]), APPROVER, decide))).toEqual(
      { code: ErrorCodes.ADMINISTRATION_SEPARATION_OF_DUTIES, status: 403, details: ['actor:B1'] },
    );
    // A rung passed below a decision (skipped, covered) names nobody.
    expect(separationOfDutiesRefusal(request([entry(null)]), APPROVER, decide)).toBeNull();
    expect(separationOfDutiesRefusal(request([entry(APPROVER)]), SECOND, decide)).toBeNull();
  });

  it('B1 binds an override’s decisions on an unstaffed chain: who settled one empty rung settles no second (PRQ-4)', () => {
    // The override's first empty rung is its entry; the next empty rung is refused to the same
    // login, so k empty rungs need k different override holders.
    const settled = request([entry(APPROVER), entry(SECOND)]);
    expect(answer(separationOfDutiesRefusal(settled, SECOND, decide))?.details).toEqual([
      'actor:B1',
    ]);
    expect(separationOfDutiesRefusal(settled, COLLEAGUE, decide)).toBeNull();
  });

  it('B1 does not bind a return, which decides no rung', () => {
    expect(separationOfDutiesRefusal(request([entry(APPROVER)]), APPROVER, returning)).toBeNull();
  });

  it('B1 reads the current round alone: after a return, a decider of the archived round decides again', () => {
    // A return empties `approvalSteps` into `approvalRounds`, which the pairs do not read.
    const next = { ...request([]), approvalRounds: [{ steps: [entry(APPROVER)] }] };
    expect(separationOfDutiesRefusal(next, APPROVER, decide)).toBeNull();
  });
});

describe('a rejection’s reason (P2 plan §7.2)', () => {
  it('a rejection without a comment, or with a blank one: 422 REASON_REQUIRED, comment · required', () => {
    for (const comment of [null, '', '   ']) {
      expect(answer(rejectionReasonRefusal({ decision: 'rejected', comment }))).toEqual({
        code: ErrorCodes.ADMINISTRATION_REASON_REQUIRED,
        status: 422,
        details: ['comment:required'],
      });
    }
  });

  it('a rejection with its reason, and an approval with or without a comment, pass', () => {
    expect(rejectionReasonRefusal({ decision: 'rejected', comment: 'خارج الخطة' })).toBeNull();
    expect(rejectionReasonRefusal({ decision: 'approved', comment: null })).toBeNull();
    expect(rejectionReasonRefusal({ decision: 'approved', comment: '' })).toBeNull();
  });
});

describe('an approver’s cuts (OD-17 (ii); P2 plan §7.3)', () => {
  const L1 = '64a000000000000000000011';
  const L2 = '64a000000000000000000012';
  const lines = [
    { _id: L1, qty: 5, orderedQty: 0, cancelledQty: 1 },
    { _id: L2, qty: 2, orderedQty: 0, cancelledQty: 0 },
  ];

  it('a cut from 1 to the line’s open quantity passes, one that takes a line to 0 included', () => {
    expect(cutsRefusal(lines, [])).toBeNull();
    expect(cutsRefusal(lines, [{ lineId: L1, qty: 1 }])).toBeNull();
    // Open is qty − cancelled: 4 of the first line's 5.
    expect(cutsRefusal(lines, [{ lineId: L1, qty: 4 }])).toBeNull();
    expect(cutsRefusal(lines, [{ lineId: L2.toUpperCase(), qty: 2 }])).toBeNull();
  });

  it('above the open quantity: 422 TRANSITION_BLOCKED, cuts.<i>.qty · cutTooLarge', () => {
    expect(
      answer(
        cutsRefusal(lines, [
          { lineId: L2, qty: 1 },
          { lineId: L1, qty: 5 },
        ]),
      ),
    ).toEqual({
      code: ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
      status: 422,
      details: ['cuts.1.qty:cutTooLarge'],
    });
  });

  it('a line the request does not have: cuts.<i>.lineId · unknownLine, each failed cut named', () => {
    expect(
      answer(
        cutsRefusal(lines, [
          { lineId: '64a0000000000000000000ff', qty: 1 },
          { lineId: L2, qty: 3 },
        ]),
      )?.details,
    ).toEqual(['cuts.0.lineId:unknownLine', 'cuts.1.qty:cutTooLarge']);
  });

  it('never every line at 0: cuts · nothingLeft — the approver rejects such a request instead', () => {
    expect(
      answer(
        cutsRefusal(lines, [
          { lineId: L1, qty: 4 },
          { lineId: L2, qty: 2 },
        ]),
      ),
    ).toEqual({
      code: ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
      status: 422,
      details: ['cuts:nothingLeft'],
    });
    // One line already cut to nothing by an earlier rung, the other cut to nothing now.
    const earlier = [{ ...lines[0], cancelledQty: 5 }, lines[1]] as typeof lines;
    expect(answer(cutsRefusal(earlier, [{ lineId: L2, qty: 2 }]))?.details).toEqual([
      'cuts:nothingLeft',
    ]);
  });

  it('adds each cut to its line’s cancelled quantity, and leaves the other lines as they are', () => {
    expect(linesAfterCuts(lines, [{ lineId: L2, qty: 2 }])).toEqual([
      lines[0],
      { ...lines[1], cancelledQty: 2 },
    ]);
  });
});

describe('a return folds the cuts into the quantities (PRQ-1, option 1; P2 plan §7.3)', () => {
  const line = (itemCode: string, qty: number, cancelledQty: number) => ({
    _id: itemCode,
    itemCode,
    qty,
    orderedQty: 0,
    cancelledQty,
  });

  it('each cut line comes back at what the approvers left, its cut 0; a line cut to nothing goes', () => {
    const { lines, folded } = foldCuts([
      line('ITM-00001', 5, 2),
      line('ITM-00002', 3, 0),
      line('ITM-00003', 4, 4),
    ]);
    expect(lines).toEqual([line('ITM-00001', 3, 0), line('ITM-00002', 3, 0)]);
    // Every line of a returned draft asks for 1 or more (design §2.1, Quantities).
    expect(lines.every((l) => l.qty >= 1)).toBe(true);
    expect(folded).toEqual([
      { itemCode: 'ITM-00001', from: 5, to: 3 },
      { itemCode: 'ITM-00003', from: 4, to: 0 },
    ]);
  });

  it('a round with no cut folds nothing, and keeps every line as it was', () => {
    const uncut = [line('ITM-00001', 5, 0)];
    expect(foldCuts(uncut)).toEqual({ lines: uncut, folded: [] });
  });
});

describe('who hears of a request nobody can decide (PRQ-2 (b); P2 plan §8.6)', () => {
  const rungs = (...levels: ('unit' | 'department' | 'branch' | 'organization')[]) =>
    levels.map((level) => ({ level }));

  it('the branch’s audience when every rung left is a unit or a branch rung', () => {
    for (const [chain, firstUnsettled] of [
      [rungs('unit', 'branch'), 1],
      [rungs('unit', 'branch'), 0],
      // A department rung already settled is no rung left.
      [rungs('department', 'unit'), 1],
    ] as const) {
      expect(stuckAudienceOf({ branchId: BRANCH, chain, firstUnsettled })).toEqual({
        scope: 'branch',
        branchId: BRANCH,
      });
    }
  });

  it('the organization’s when a department or an organization rung is left — counted from the first unsettled rung', () => {
    for (const [chain, firstUnsettled] of [
      [rungs('unit', 'organization'), 1],
      [rungs('unit', 'department', 'branch'), 1],
      // The empty rungs below a live rung count too, though the live rung is the one decided next.
      [rungs('unit', 'department', 'unit'), 1],
    ] as const) {
      expect(stuckAudienceOf({ branchId: OTHER_BRANCH, chain, firstUnsettled })).toEqual({
        scope: 'organization',
      });
    }
  });
});
