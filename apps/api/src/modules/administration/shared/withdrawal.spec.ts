// The cancel of a request and its requester's own withdrawal, over a table that is not the purchase
// request's (P6.0). The purchase request's own specs hold every rule over its table; this one holds that
// the shared file reads the table it is given: its statuses, its pending one and its refusal.
import { ErrorCodes } from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import { AppError } from '../../../shared/errors';
import type { TransitionTable } from './lifecycle';
import { beforeDecision, cancelAuthorityOf, cancelRulesOf } from './withdrawal';

type Status = 'draft' | 'waiting' | 'agreed' | 'dropped';
const TABLE: TransitionTable<Status, 'submit' | 'cancel'> = [
  { from: 'draft', to: 'waiting', action: 'submit', permission: 'k.create' },
  { from: 'draft', to: 'dropped', action: 'cancel', permission: 'k.cancel', ownWithdrawal: true },
  {
    from: 'waiting',
    to: 'dropped',
    action: 'cancel',
    permission: 'k.cancel',
    ownWithdrawal: true,
    requiresReason: true,
  },
  { from: 'agreed', to: 'dropped', action: 'cancel', permission: 'k.cancel', requiresReason: true },
];
const { cancelRowOf, cancelAuthorityRefusal, cancelRuleRefusal } = cancelRulesOf({
  table: TABLE,
  cancelled: 'dropped',
  pending: { draft: false, waiting: true, agreed: false, dropped: false },
  invalidTransition: (status: Status) =>
    new AppError(ErrorCodes.ADMINISTRATION_INVALID_TRANSITION, 422, `not from ${status}`),
});
const facts = {
  status: 'waiting' as Status,
  authority: 'withdrawal' as const,
  number: 'MR-2027-000001',
  approvalSteps: [] as unknown[],
  reason: 'لم نعد نحتاجه' as string | undefined,
};

describe('who may end a request', () => {
  it('the key’s holder before the requester, and nobody else', () => {
    expect(cancelAuthorityOf({ coversCancel: true, requester: true })).toBe('cancel');
    expect(cancelAuthorityOf({ coversCancel: false, requester: true })).toBe('withdrawal');
    expect(cancelAuthorityOf({ coversCancel: false, requester: false })).toBeNull();
    expect(cancelAuthorityRefusal('draft', null)?.httpStatus).toBe(403);
  });

  it('from the rows its own table has', () => {
    expect(cancelRowOf('dropped')).toBeNull();
    expect(cancelAuthorityRefusal('dropped', 'cancel')?.message).toBe('not from dropped');
    expect(cancelAuthorityRefusal('agreed', 'cancel')).toBeNull();
    expect(cancelAuthorityRefusal('agreed', 'withdrawal')?.httpStatus).toBe(403);
  });
});

describe('a cancel as it was sent', () => {
  it('a requester withdraws only before the round’s first decision', () => {
    expect(beforeDecision(facts)).toBe(true);
    expect(cancelRuleRefusal(facts)).toBeNull();
    const decided = { ...facts, approvalSteps: [{}] };
    expect(cancelRuleRefusal(decided)?.details).toMatchObject([
      { field: 'approvalSteps', code: 'decided' },
    ]);
    expect(cancelRuleRefusal({ ...decided, authority: 'cancel' })).toBeNull();
  });

  it('needs its reason where the row says so, and of a draft that carries a number', () => {
    const silent = { ...facts, reason: '  ' };
    expect(cancelRuleRefusal(silent)?.code).toBe(ErrorCodes.ADMINISTRATION_REASON_REQUIRED);
    expect(cancelRuleRefusal({ ...silent, status: 'draft' })?.code).toBe(
      ErrorCodes.ADMINISTRATION_REASON_REQUIRED,
    );
    expect(cancelRuleRefusal({ ...silent, status: 'draft', number: null })).toBeNull();
  });
});
