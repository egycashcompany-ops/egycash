// Who may open an order (P4 plan §4.1, §12.1), as every list that names one asks it: `.view` or
// `.approve`, each over its own reach, narrowed by the top bar as the record's read is. And who approved
// one (P5 plan §7.12), as its goods receipts ask it.
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import type { AuthContext } from '../../../../shared/types';
import { findsBranchOf } from '../../shared/branch-scope';
import { PURCHASE_ORDER_READ_KEYS, approversOf, opensOrdersOf } from './purchase-order-readers';

const [VIEW, APPROVE] = PURCHASE_ORDER_READ_KEYS;
const [HERE, THERE] = ['64a0000000000000000000b1', '64a0000000000000000000b2'];

/** A caller by the keys they hold and what each spans, with the branches they may work in. */
const caller = (
  permissions: Record<string, 'organization' | 'branch' | 'own'>,
  over: Partial<AuthContext> = {},
): AuthContext =>
  ({
    userId: '64a0000000000000000000a1',
    roles: [],
    permissions,
    branches: [HERE],
    branchId: HERE,
    ...over,
  }) as unknown as AuthContext;

describe('who opens an order', () => {
  it('is whoever holds `.view` or `.approve`, and nobody else', () => {
    expect([...PURCHASE_ORDER_READ_KEYS]).toEqual([
      'administrationPurchaseOrder.view',
      'administrationPurchaseOrder.approve',
    ]);
    for (const key of PURCHASE_ORDER_READ_KEYS) {
      expect(opensOrdersOf(caller({ [key]: 'organization' }))(THERE), key).toBe(true);
    }
    const buyer = opensOrdersOf(caller({ 'administrationPurchaseOrder.edit': 'organization' }));
    expect(buyer(HERE)).toBe(false);
  });

  it('is over each key’s own reach: a branch’s grant opens that branch’s orders alone', () => {
    const opens = opensOrdersOf(caller({ [VIEW]: 'branch' }));
    expect([opens(HERE), opens(THERE)]).toEqual([true, false]);
    // The two keys are asked apart, and either is enough.
    const both = opensOrdersOf(caller({ [VIEW]: 'branch', [APPROVE]: 'organization' }));
    expect([both(HERE), both(THERE)]).toEqual([true, true]);
  });

  it('is narrowed to the branch the top bar chose, as the record’s read is', () => {
    const under = (activeBranchId: string) =>
      opensOrdersOf(caller({ [VIEW]: 'organization' }, { activeBranchId }));
    expect([under(HERE)(HERE), under(HERE)(THERE)]).toEqual([true, false]);
    expect([under(THERE)(HERE), under(THERE)(THERE)]).toEqual([false, true]);
  });

  it('is nobody by a grant that names their own documents', () => {
    expect(opensOrdersOf(caller({ [VIEW]: 'own' }))(HERE)).toBe(false);
  });

  it('is asked of one key alone where an act loads under that key', () => {
    const reader = caller({ [VIEW]: 'organization', [APPROVE]: 'branch' });
    const by = (key: string) => [
      findsBranchOf(reader, key)(HERE),
      findsBranchOf(reader, key)(THERE),
    ];
    expect(by(APPROVE)).toEqual([true, false]);
    expect(by(VIEW)).toEqual([true, true]);
    expect(by('approval.override')).toEqual([false, false]);
  });
});

describe('who approved an order (design §6.6, A2)', () => {
  const [FIRST, SECOND, OTHER] = [
    '64a0000000000000000000a1',
    '64a0000000000000000000a2',
    '64a0000000000000000000a3',
  ];
  type Entry = Parameters<typeof approversOf>[0]['approvalSteps'][number];
  const step = (deciderUserId: string | null, outcome: Entry['outcome'] = 'approved'): Entry => ({
    outcome,
    deciderUserId: deciderUserId === null ? null : new Types.ObjectId(deciderUserId),
  });

  it('is whoever decided a rung for it, in the round that stands and in every one before it, each once', () => {
    expect(
      approversOf({
        approvalRounds: [{ steps: [step(FIRST)] }, { steps: [step(SECOND), step(FIRST)] }],
        approvalSteps: [step(OTHER), step(SECOND)],
      }),
    ).toEqual([FIRST, SECOND, OTHER]);
    expect(approversOf({ approvalRounds: [], approvalSteps: [] })).toEqual([]);
  });

  it('is nobody who refused it or was passed over, and nobody at all where a rung was settled with no person', () => {
    expect(
      approversOf({
        approvalRounds: [{ steps: [step(FIRST, 'rejected'), step(null)] }],
        approvalSteps: [step(SECOND, 'rejected'), step(null)],
      }),
    ).toEqual([]);
    // Who refused it once and approved it later did approve it.
    expect(
      approversOf({
        approvalRounds: [{ steps: [step(FIRST, 'rejected')] }],
        approvalSteps: [step(FIRST)],
      }),
    ).toEqual([FIRST]);
  });
});
