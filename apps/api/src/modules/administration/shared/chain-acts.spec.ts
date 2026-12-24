// What a record offers of a decision and a return (design §5.1.4, §5.2; P4.5a), as every document on a
// chain asks it: who is shown the act at all, under which key, and the one reason it is not offered —
// reach, then the pairs, then the rung, the order its route refuses them in. Pure.
import { describe, expect, it } from 'vitest';
import { APPROVAL_OVERRIDE, judgeChainAct } from './chain-acts';

const APPROVE = 'administrationPurchaseOrder.approve';
const [BUYER, AWARDER, DECIDER, APPROVER] = ['buyer', 'awarder', 'decider', 'approver'];
const document = {
  createdBy: BUYER,
  submittedBy: BUYER,
  awardedByUserId: AWARDER,
  approvalSteps: [{ deciderUserId: DECIDER }],
};
const [ON_RUNG, STEPS_IN, NOWHERE] = [
  { viewerMayDecide: true, viewerMayOverride: false },
  { viewerMayDecide: false, viewerMayOverride: true },
  { viewerMayDecide: false, viewerMayOverride: false },
];

type Reader = Parameters<typeof judgeChainAct>[1];
const judged = (
  act: Parameters<typeof judgeChainAct>[0],
  held: string[],
  {
    loaded = held,
    ...over
  }: Partial<Pick<Reader, 'place' | 'userId'>> & { loaded?: string[] } = {},
) => {
  const answer = judgeChainAct(act, {
    document,
    userId: APPROVER,
    approve: APPROVE,
    holds: (key) => held.includes(key),
    loads: (key) => loaded.includes(key),
    place: ON_RUNG,
    ...over,
  });
  return answer && [answer.permission, answer.enabled ? 'enabled' : answer.reason];
};

describe('a decision and a return, as a record offers them', () => {
  it('are nothing to whoever holds neither the document’s `.approve` nor the platform’s override', () => {
    expect(judged('decide', [])).toBeNull();
    expect(judged('return', ['administrationPurchaseOrder.view'])).toBeNull();
  });

  it('run under `.approve` for whoever stands on a rung, and under the override for whoever steps in', () => {
    expect(judged('decide', [APPROVE])).toEqual([APPROVE, 'enabled']);
    expect(judged('decide', [APPROVE, APPROVAL_OVERRIDE])).toEqual([APPROVE, 'enabled']);
    expect(judged('return', [APPROVAL_OVERRIDE], { place: STEPS_IN })).toEqual([
      APPROVAL_OVERRIDE,
      'enabled',
    ]);
    expect(judged('decide', [APPROVE, APPROVAL_OVERRIDE], { place: STEPS_IN })).toEqual([
      APPROVAL_OVERRIDE,
      'enabled',
    ]);
  });

  it('are out of reach where neither held key’s scope reads the document, whatever the chain says', () => {
    expect(judged('decide', [APPROVE], { loaded: [] })).toEqual([APPROVE, 'outOfReach']);
    // Either key is enough, and a key that is not held is not asked.
    expect(judged('decide', [APPROVE, APPROVAL_OVERRIDE], { loaded: [APPROVAL_OVERRIDE] })).toEqual(
      [APPROVE, 'enabled'],
    );
    expect(judged('decide', [APPROVE], { loaded: [APPROVAL_OVERRIDE] })).toEqual([
      APPROVE,
      'outOfReach',
    ]);
    // Reach is said before the pairs.
    expect(judged('decide', [APPROVE], { loaded: [], userId: BUYER })).toEqual([
      APPROVE,
      'outOfReach',
    ]);
  });

  it('are kept from the pairs’ people: a decision from all of them, a return from pair A1 alone', () => {
    const barred = (userId: string) => [
      judged('decide', [APPROVE], { userId })?.[1],
      judged('return', [APPROVE], { userId })?.[1],
    ];
    expect(barred(BUYER)).toEqual(['separationOfDuties', 'separationOfDuties']);
    expect(barred(DECIDER)).toEqual(['separationOfDuties', 'enabled']);
    expect(barred(AWARDER)).toEqual(['separationOfDuties', 'enabled']);
    // The pairs are said before the rung.
    expect(judged('decide', [APPROVE], { userId: BUYER, place: NOWHERE })?.[1]).toBe(
      'separationOfDuties',
    );
  });

  it('are not the reader’s step where the chain offers them no rung, or there is no chain', () => {
    expect(judged('decide', [APPROVE], { place: NOWHERE })).toEqual([APPROVE, 'notYourStep']);
    expect(judged('return', [APPROVE], { place: null })).toEqual([APPROVE, 'notYourStep']);
    expect(judged('return', [APPROVAL_OVERRIDE], { place: NOWHERE })).toEqual([
      APPROVAL_OVERRIDE,
      'notYourStep',
    ]);
  });
});
