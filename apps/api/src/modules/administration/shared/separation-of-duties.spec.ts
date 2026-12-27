// The separation-of-duties pairs (OD-21 B; design §6.6): pair A1's set and everybody the pairs of a chain
// keep off an act, which a submission takes off the live rung's holders, whom each pair names, and their
// refusal over every round shape, B1 refusing an override's second empty rung, and B3 the awarder of an
// order. Moved with the functions from the purchase request's rules (P4.1). And the refusals of a posting,
// which no chain asks: OB1's (P5.4) and A2's (P5.8).
import { ErrorCodes } from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import { type AppError } from '../../../shared/errors';
import {
  barredFrom,
  pairA1Of,
  pairBarring,
  postingPairRefusal,
  separationOfDutiesRefusal,
  type ChainAct,
} from './separation-of-duties';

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

describe('the pairs, as the record reads them (OD-21 B)', () => {
  const request = {
    requesterUserId: REQUESTER,
    createdBy: REQUESTER,
    submittedBy: null,
    approvalSteps: [{ deciderUserId: APPROVER }, { deciderUserId: null }],
  };

  it('A1 names the requester, the creator and the submitter', () => {
    expect(pairA1Of(request)).toContain(REQUESTER);
    expect(pairA1Of({ ...request, submittedBy: COLLEAGUE })).toContain(COLLEAGUE);
    expect(pairA1Of({ ...request, createdBy: COLLEAGUE })).toContain(COLLEAGUE);
    expect(pairA1Of(request)).not.toContain(APPROVER);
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
    expect(pairBarring(request, APPROVER, 'decide')).toBe('B1');
    expect(pairBarring(request, COLLEAGUE, 'decide')).toBeNull();
    expect(pairBarring({ ...request, approvalSteps: [] }, APPROVER, 'decide')).toBeNull();
  });

  it('B3 names whoever chose the offer an order buys, for its decision alone', () => {
    // An order has no requester; a request has no awarder, and an award without one names nobody.
    const order = { createdBy: REQUESTER, submittedBy: REQUESTER, approvalSteps: [] };
    const bought = { ...order, awardedByUserId: { toString: () => COLLEAGUE } };
    expect(pairBarring(bought, COLLEAGUE, 'decide')).toBe('B3');
    expect(pairBarring(bought, COLLEAGUE, 'return')).toBeNull();
    expect(pairBarring(bought, APPROVER, 'decide')).toBeNull();
    expect(pairBarring({ ...order, awardedByUserId: null }, 'null', 'decide')).toBeNull();
    expect(pairBarring(order, 'undefined', 'decide')).toBeNull();
  });

  it('everybody barred from an act: each pair’s that binds it, each once (P4 plan §6.6)', () => {
    const order = {
      createdBy: REQUESTER,
      submittedBy: REQUESTER,
      awardedByUserId: { toString: () => COLLEAGUE },
      approvalSteps: [] as { deciderUserId: string | null }[],
    };
    expect(barredFrom(order, 'decide')).toEqual([REQUESTER, COLLEAGUE]);
    // Whoever chose the offer may still send the order back.
    expect(barredFrom(order, 'return')).toEqual([REQUESTER]);
    expect(barredFrom({ ...order, awardedByUserId: REQUESTER }, 'decide')).toEqual([REQUESTER]);
    const decided = { ...order, approvalSteps: [{ deciderUserId: APPROVER }] };
    expect(barredFrom(decided, 'decide')).toEqual([REQUESTER, APPROVER, COLLEAGUE]);
  });

  it('whoever two pairs bar is told the first: A1, then B1, then B3', () => {
    const all = {
      createdBy: COLLEAGUE,
      submittedBy: COLLEAGUE,
      awardedByUserId: COLLEAGUE,
      approvalSteps: [{ deciderUserId: COLLEAGUE }],
    };
    expect(pairBarring(all, COLLEAGUE, 'decide')).toBe('A1');
    expect(pairBarring({ ...all, createdBy: null, submittedBy: null }, COLLEAGUE, 'decide')).toBe(
      'B1',
    );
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
  const decide: ChainAct = 'decide';
  const returning: ChainAct = 'return';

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

  it('B3 refuses the awarder a decision of the order that buys their choice, never its return', () => {
    const order = { ...request([entry(APPROVER)]), awardedByUserId: SECOND };
    expect(answer(separationOfDutiesRefusal(order, SECOND, decide))).toEqual({
      code: ErrorCodes.ADMINISTRATION_SEPARATION_OF_DUTIES,
      status: 403,
      details: ['actor:B3'],
    });
    expect(separationOfDutiesRefusal(order, SECOND, returning)).toBeNull();
  });

  it('B1 reads the current round alone: after a return, a decider of the archived round decides again', () => {
    // A return empties `approvalSteps` into `approvalRounds`, which the pairs do not read.
    const next = { ...request([]), approvalRounds: [{ steps: [entry(APPROVER)] }] };
    expect(separationOfDutiesRefusal(next, APPROVER, decide)).toBeNull();
  });
});

describe('the refusal of a posting by a second person (P5 plan §7.12; P5.4)', () => {
  const prepared = [REQUESTER, { toString: () => COLLEAGUE }];

  it('OB1 refuses whoever wrote the opening and whoever edited it, holding any key: 403 actor · OB1', () => {
    for (const userId of [REQUESTER, COLLEAGUE]) {
      const refusal = postingPairRefusal('OB1', prepared, userId);
      expect(answer(refusal), userId).toEqual({
        code: ErrorCodes.ADMINISTRATION_SEPARATION_OF_DUTIES,
        status: 403,
        details: ['actor:OB1'],
      });
      expect(refusal?.message).toBe('whoever wrote or edited an opening balance never posts it');
    }
  });

  it('…and nobody else, a place that names nobody among them', () => {
    expect(postingPairRefusal('OB1', prepared, APPROVER)).toBeNull();
    expect(postingPairRefusal('OB1', [], REQUESTER)).toBeNull();
    expect(postingPairRefusal('OB1', [null, undefined], 'null')).toBeNull();
  });

  it('A2 refuses whoever approved the order its goods receipt, holding any key, and nobody else: 403 actor · A2 (P5.8)', () => {
    // `approversOf` names them, by login, over every round of the order.
    const approvers = [APPROVER, COLLEAGUE];
    for (const userId of approvers) {
      const refusal = postingPairRefusal('A2', approvers, userId);
      expect(answer(refusal), userId).toEqual({
        code: ErrorCodes.ADMINISTRATION_SEPARATION_OF_DUTIES,
        status: 403,
        details: ['actor:A2'],
      });
      expect(refusal?.message).toBe('whoever approved an order never posts its goods receipt');
    }
    expect(postingPairRefusal('A2', approvers, REQUESTER)).toBeNull();
    expect(postingPairRefusal('A2', [], APPROVER)).toBeNull();
  });

  it('is asked of no decision and no return: a document on a chain names nobody by it', () => {
    const odd = {
      createdBy: null,
      submittedBy: null,
      approvalSteps: [],
      preparedByUserIds: prepared,
    };
    for (const act of ['decide', 'return'] as const) {
      expect(pairBarring(odd, REQUESTER, act), act).toBeNull();
      expect(barredFrom(odd, act), act).toEqual([]);
    }
  });
});
