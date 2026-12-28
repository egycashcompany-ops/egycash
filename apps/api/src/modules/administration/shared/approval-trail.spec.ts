// A document's approval trail as the module stores and reads it: when the wait for a decision began and
// the Cairo day it is reminded on, who hears of a round nobody can decide, and whose approval a paper
// names. The first two moved with their functions from the purchase request's sweep and rules (P4.1).
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import {
  approvalsOnPaper,
  remindsOn,
  stuckAudienceOf,
  waitBeganAt,
  type WaitFacts,
} from './approval-trail';

const BRANCH = '64a0000000000000000000b1';
const OTHER_BRANCH = '64a0000000000000000000b2';
const APPROVER = '64a0000000000000000000a2';
const SECOND = '64a0000000000000000000a3';

const entry = (rungIndex: number, decider: string, decidedAt: string) => ({
  rungIndex,
  outcome: 'approved',
  deciderUserId: new Types.ObjectId(decider),
  decidedAt: new Date(decidedAt),
});

describe('when a wait began (P2 plan §11.2)', () => {
  it('is the round’s latest decision, else the submission', () => {
    const submittedAt = new Date('2026-11-20T08:00:00.000Z');
    expect(waitBeganAt({ submittedAt, approvalSteps: [] })).toEqual(submittedAt);
    expect(
      waitBeganAt({
        submittedAt,
        approvalSteps: [
          entry(0, APPROVER, '2026-11-26T09:00:00.000Z'),
          entry(1, SECOND, '2026-11-27T09:00:00.000Z'),
        ],
      } as unknown as WaitFacts),
    ).toEqual(new Date('2026-11-27T09:00:00.000Z'));
    expect(waitBeganAt({ submittedAt: null, approvalSteps: [] })).toBeNull();
  });

  it.each([
    // Cairo is UTC+2 in November and UTC+3 in summer: the day turns at Cairo's midnight.
    ['2026-11-28T21:59:59.999Z', '2026-11-29', true],
    ['2026-11-28T22:00:00.000Z', '2026-11-29', false],
    ['2026-07-15T20:59:59.999Z', '2026-07-16', true],
    ['2026-07-15T21:00:00.000Z', '2026-07-16', false],
    ['2026-11-29T05:00:00.000Z', '2026-11-29', false],
  ])('a wait begun at %s is reminded on %s: %s', (at, today, reminded) => {
    expect(remindsOn({ submittedAt: new Date(at), approvalSteps: [] }, today)).toBe(reminded);
  });

  it('a request with no wait on record is never reminded', () => {
    expect(remindsOn({ submittedAt: null, approvalSteps: [] }, '2026-11-29')).toBe(false);
  });
});

describe('whose approval a paper names (P5 plan §8.1)', () => {
  const decidedAt = new Date('2026-12-21T10:15:00.000Z');
  const label = { ar: 'مدير الشئون الإدارية', en: 'Affairs manager' };
  type Step = Parameters<typeof approvalsOnPaper>[0][number];
  const step = (over: Partial<Step> = {}): Step => ({
    outcome: 'approved',
    stepLabel: label,
    deciderName: 'سالم تجريبي',
    decidedAt,
    ...over,
  });

  it('is each one given, in the chain’s order, by the step’s name and its decider’s as they were then', () => {
    const at = decidedAt.toISOString();
    expect(approvalsOnPaper([step(), step({ deciderName: 'منى تجريبي' })])).toEqual([
      { stepLabel: label, deciderName: 'سالم تجريبي', decidedAt: at },
      { stepLabel: label, deciderName: 'منى تجريبي', decidedAt: at },
    ]);
    // Neither name on file by then: the line stands, for somebody did approve.
    expect(approvalsOnPaper([step({ stepLabel: null, deciderName: null })])).toEqual([
      { stepLabel: null, deciderName: null, decidedAt: at },
    ]);
    expect(approvalsOnPaper([])).toEqual([]);
  });

  it('is of no rung that nobody stood on, that a higher one answered for, or that refused', () => {
    for (const outcome of ['skipped', 'covered', 'rejected'] as const) {
      expect(approvalsOnPaper([step({ outcome })]), outcome).toEqual([]);
    }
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

  it('of a document that names no department, a unit rung left is the organization’s; a branch rung stays the branch’s', () => {
    const [branch, organization] = [
      { scope: 'branch', branchId: BRANCH },
      { scope: 'organization' },
    ];
    for (const [chain, firstUnsettled, audience] of [
      [rungs('branch', 'unit'), 1, organization],
      [rungs('unit', 'branch'), 0, organization],
      [rungs('unit', 'branch'), 1, branch],
    ] as const) {
      expect(
        stuckAudienceOf({ branchId: BRANCH, departmentId: null, chain, firstUnsettled }),
      ).toEqual(audience);
    }
  });
});
