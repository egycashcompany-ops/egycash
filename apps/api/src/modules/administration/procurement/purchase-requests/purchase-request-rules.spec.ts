// A purchase request's pure rules (P2 plan §4.2, §4.4, §12.1; P2.2's share): who may raise one and
// each refusal's detail, a draft being its requester's alone, an edit's unknown and retired lines,
// and the acts the record offers each reader at each status — every `enabled` and every `reason`.
// P2.4: a cut's bounds, a cut to 0 and never every line at 0; and the return's fold, a line cut to
// nothing removed. P2.5: the cancel table of §7.4 — who may end a request at each status, "before a
// decision" for the requester's withdrawal, the reason where a row needs one, and the order those
// refusals come in — and the record's cancel and withdrawal agreeing with what the route allows.
// P3.2: the RFQs that still hold a request, each named in the refusal of its cancel. P4.3: what is
// left of a request that is partly ordered, what may be cancelled of it, and one of the two cancels
// on the record, or neither. The pairs, a
// rejection's reason and who hears of a stuck round are every approval document's, specified beside
// them in `shared/` (P4.1).
import {
  ADMINISTRATION_PURCHASE_REQUEST_STATUSES,
  ErrorCodes,
  type AdministrationPurchaseRequestStatus,
  type AdministrationRfqStatus,
} from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import { type AppError } from '../../../../shared/errors';
import { requesterRefusal } from '../../people/index';
import { cutsRefusal, foldCuts, linesAfterCuts } from '../../shared/line-cuts';
import { inactiveItemsRefusal, isRequester, unknownLinesRefusal } from '../../shared/refusals';
import { beforeDecision, cancelAuthorityOf } from '../../shared/withdrawal';
import {
  cancelAuthorityRefusal,
  cancelRowOf,
  cancelRuleRefusal,
  citedRefusal,
  invalidTransition,
  purchaseRequestActions,
  remainderOf,
  remainderRefusal,
  type ActionFacts,
} from './purchase-request-rules';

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
  // Which placement has which problem is the people's rule, shared with the RFQs since P3.2
  // (`people/placement.spec.ts`); here, each problem in a request's own words.
  it.each(['noEmployee', 'unplaced', 'placementMismatch'] as const)(
    '%s: 422 TRANSITION_BLOCKED on the requester',
    (problem) => {
      expect(answer(requesterRefusal(problem, 'purchase request'))).toEqual({
        code: ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
        status: 422,
        details: [`requester:${problem}`],
      });
    },
  );

  it('an employee who has left: 422 ADMINISTRATION_EMPLOYEE_EXITED, requester · exited', () => {
    expect(answer(requesterRefusal('exited', 'purchase request'))).toEqual({
      code: ErrorCodes.ADMINISTRATION_EMPLOYEE_EXITED,
      status: 422,
      details: ['requester:exited'],
    });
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
    expect(unknownLinesRefusal([], 'purchase request')).toBeNull();
    expect(answer(unknownLinesRefusal([1, 3], 'purchase request'))).toEqual({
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
      lines: [{ qty: 5, orderedQty: 0, cancelledQty: 0 }],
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

  describe('approved, once something is ordered (P4.3; P4 plan §7.7)', () => {
    const partly = [
      { qty: 5, orderedQty: 5, cancelledQty: 0 },
      { qty: 4, orderedQty: 1, cancelledQty: 1 },
    ];
    const approved = (over: Parameters<typeof facts>[0] = {}) =>
      facts({ status: 'approved', keys: [VIEW, CANCEL], lines: partly, ...over });

    it('the cancel of what is left, and not the cancel', () => {
      expect(acts(approved())).toEqual([`cancelRemainder:${CANCEL}:on`]);
      expect(acts(approved({ keys: [VIEW] }))).toEqual([]);
    });

    it('neither, once every line is ordered or cancelled in full', () => {
      const lines = [
        { qty: 5, orderedQty: 5, cancelledQty: 0 },
        { qty: 4, orderedQty: 1, cancelledQty: 3 },
      ];
      expect(acts(approved({ lines }))).toEqual([]);
    });

    it('its route loads under the cancel key’s own scope: out of reach where that does not cover or does not find it, whatever `.view` reads', () => {
      const outOfReach = [`cancelRemainder:${CANCEL}:outOfReach`];
      expect(acts(approved({ uncovered: [CANCEL] }))).toEqual(outOfReach);
      expect(acts(approved({ unloaded: [CANCEL] }))).toEqual(outOfReach);
      expect(acts(approved({ viewReads: false }))).toEqual([`cancelRemainder:${CANCEL}:on`]);
    });

    it('its requester is offered nothing: what is left is no withdrawal', () => {
      expect(acts(approved({ keys: [VIEW, CREATE, EDIT] }))).toEqual([]);
    });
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

describe('the RFQs that hold an approved request (OD-28.3; P3 plan §7.8)', () => {
  const cited = (rfqId: string, status: AdministrationRfqStatus, number: string | null = null) => ({
    rfqId,
    status,
    number,
  });

  it('names each once, by its number or as a draft: 422 TRANSITION_BLOCKED, rfqs.<id> · cited', () => {
    const refusal = citedRefusal([
      cited('r1', 'draft'),
      cited('r2', 'issued', 'RFQ-2026-000001'),
      // A second line of the same RFQ cites the request too.
      cited('r2', 'issued', 'RFQ-2026-000001'),
      cited('r3', 'evaluating', 'RFQ-2026-000002'),
    ]);
    expect(answer(refusal)).toEqual({
      code: ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
      status: 422,
      details: ['rfqs.r1:cited', 'rfqs.r2:cited', 'rfqs.r3:cited'],
    });
    expect(refusal?.details?.map((detail) => detail.message)).toEqual([
      'draft',
      'RFQ-2026-000001',
      'RFQ-2026-000002',
    ]);
  });

  it('an awarded or a cancelled one holds nothing, and neither does none', () => {
    expect(citedRefusal([])).toBeNull();
    expect(
      citedRefusal([
        cited('r1', 'awarded', 'RFQ-2026-000001'),
        cited('r2', 'cancelled', 'RFQ-2026-000002'),
      ]),
    ).toBeNull();
  });
});

describe('what is left of a request, and its cancel (OD-28 A; P4 plan §4.4, §7.7; P4.3)', () => {
  const ONE = '64a0000000000000000000d1';
  const TWO = '64a0000000000000000000d2';
  const THREE = '64a0000000000000000000d3';
  const line = (_id: string, qty: number, orderedQty: number, cancelledQty = 0) => ({
    _id,
    qty,
    orderedQty,
    cancelledQty,
  });
  /** 3 left of the first, nothing of the second, 4 of the third. */
  const lines = [line(ONE, 5, 2), line(TWO, 6, 4, 2), line(THREE, 5, 0, 1)];

  it('takes every line’s whole open quantity when no line is named, and no line that has none', () => {
    expect(remainderOf(lines, undefined)).toEqual([
      { lineId: ONE, qty: 3 },
      { lineId: THREE, qty: 4 },
    ]);
    expect(remainderRefusal(lines, undefined, [])).toBeNull();
  });

  it('or the lines named, up to what each has open, its id as the database spells it', () => {
    const sent = [{ lineId: THREE.toUpperCase(), qty: 4 }];
    expect(remainderOf(lines, sent)).toEqual([{ lineId: THREE, qty: 4 }]);
    expect(remainderRefusal(lines, sent, [])).toBeNull();
  });

  it('while nothing is ordered it is refused, for that is the cancel: lines · nothingOrdered', () => {
    const untouched = [line(ONE, 5, 0), line(TWO, 5, 0, 5)];
    for (const sent of [undefined, [{ lineId: ONE, qty: 1 }]]) {
      expect(answer(remainderRefusal(untouched, sent, []))).toEqual({
        code: ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
        status: 422,
        details: ['lines:nothingOrdered'],
      });
    }
  });

  it('with every line ordered or cancelled in full there is nothing to cancel: lines · nothingOpen', () => {
    const full = [line(ONE, 5, 5), line(TWO, 6, 4, 2), line(THREE, 5, 0, 5)];
    for (const sent of [undefined, [{ lineId: ONE, qty: 1 }]]) {
      expect(answer(remainderRefusal(full, sent, []))?.details).toEqual(['lines:nothingOpen']);
    }
  });

  it('names every line sent that fails, by its place in what was sent, and how much is open', () => {
    const sent = [
      { lineId: ONE, qty: 4 },
      { lineId: '64a0000000000000000000d9', qty: 1 },
      { lineId: THREE, qty: 4 },
      { lineId: THREE, qty: 1 },
      { lineId: TWO, qty: 1 },
    ];
    const refusal = remainderRefusal(lines, sent, []);
    expect(answer(refusal)).toEqual({
      code: ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
      status: 422,
      details: [
        'lines.0.qty:qtyTooLarge',
        'lines.1.lineId:unknownLine',
        'lines.3.lineId:duplicateLine',
        'lines.4.qty:qtyTooLarge',
      ],
    });
    expect(refusal?.details?.[0]?.message).toBe('3');
    expect(refusal?.details?.[3]?.message).toBe('0');
  });

  it('in the same answer, the RFQs that hold a line it takes, and none that holds another (OD-28.3)', () => {
    const cites = (rfqId: string, prLineId: string, status: AdministrationRfqStatus = 'draft') => ({
      rfqId,
      prLineId,
      status,
      number: status === 'draft' ? null : 'RFQ-2026-000004',
    });
    const citations = [
      cites('r1', THREE),
      cites('r2', ONE, 'issued'),
      cites('r3', ONE, 'awarded'),
      cites('r4', TWO),
    ];
    const both = remainderRefusal(lines, [{ lineId: ONE, qty: 4 }], citations);
    expect(answer(both)?.details).toEqual(['lines.0.qty:qtyTooLarge', 'rfqs.r2:cited']);
    expect(both?.details?.map((detail) => detail.message)).toEqual(['3', 'RFQ-2026-000004']);
    // With no line named it takes what is open: nothing of the second.
    expect(answer(remainderRefusal(lines, undefined, citations))?.details).toEqual([
      'rfqs.r1:cited',
      'rfqs.r2:cited',
    ]);
    // What the request itself refuses is said alone.
    const untouched = [line(ONE, 5, 0)];
    expect(answer(remainderRefusal(untouched, undefined, citations))?.details).toEqual([
      'lines:nothingOrdered',
    ]);
  });
});
