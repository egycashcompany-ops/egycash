import { describe, expect, it } from 'vitest';
import { Types } from 'mongoose';
import {
  canHandToManager,
  initialStatusFor,
  statusAfterChainDecision,
} from './leave-request.routing';

// Leave's answer to each answer of the engine (leave design §16.2, PXQ-1): a chain nobody staffs
// takes the manager and HR path at submission, and a decision that leaves nobody on the rungs that
// remain hands the request to HR's step.
describe('initialStatusFor (leave design §16.2 item 1)', () => {
  it('puts a request on the chain when a rung of it is staffed, with or without a manager', () => {
    expect(initialStatusFor('pending', true)).toBe('pendingApproval');
    expect(initialStatusFor('pending', false)).toBe('pendingApproval');
  });

  it('sends a chain nobody staffs down the manager and HR path, as no chain does', () => {
    expect(initialStatusFor('unstaffed', true)).toBe('pendingManager');
    expect(initialStatusFor('unstaffed', false)).toBe('pendingHr');
    expect(initialStatusFor('noChain', true)).toBe('pendingManager');
    expect(initialStatusFor('noChain', false)).toBe('pendingHr');
  });

  it('sends approved and rejected, which cannot come back before any decision, down that path too', () => {
    for (const status of ['approved', 'rejected'] as const) {
      expect(initialStatusFor(status, true)).toBe('pendingManager');
      expect(initialStatusFor(status, false)).toBe('pendingHr');
    }
  });
});

describe('statusAfterChainDecision (leave design §16.2 item 2)', () => {
  it('keeps approved, rejected and pending as the engine answers them', () => {
    expect(statusAfterChainDecision('approved')).toBe('approved');
    expect(statusAfterChainDecision('rejected')).toBe('rejected');
    expect(statusAfterChainDecision('pending')).toBe('pendingApproval');
  });

  it('hands a request with nobody left on its remaining rungs to HR’s step', () => {
    expect(statusAfterChainDecision('unstaffed')).toBe('pendingHr');
    expect(statusAfterChainDecision('noChain')).toBe('pendingHr');
  });
});

describe('canHandToManager (leave design §18)', () => {
  type Request = Parameters<typeof canHandToManager>[0];
  const waiting: Request = {
    status: 'pendingHr',
    approvals: [],
    approvalSteps: [],
    approvalWorkflowId: null,
    recordedBy: null,
  };
  const at = new Date('2026-12-29T08:00:00.000Z');

  it('is a request at HR’s step that nobody has seen before HR', () => {
    expect(canHandToManager(waiting)).toBe(true);
    // A row written before the two fields existed reads as undefined.
    const older: Request = { status: 'pendingHr', approvals: [], approvalSteps: [] };
    expect(canHandToManager(older)).toBe(true);
  });

  it('is no request at another step, or decided', () => {
    for (const status of ['pendingManager', 'pendingApproval', 'approved', 'cancelled'] as const) {
      expect(canHandToManager({ ...waiting, status }), status).toBe(false);
    }
  });

  it('is none the manager has passed: they approved it, or recorded it themselves', () => {
    const approvals: Request['approvals'] = [
      {
        step: 'manager',
        deciderUserId: new Types.ObjectId(),
        decision: 'approved',
        comment: null,
        at,
      },
    ];
    expect(canHandToManager({ ...waiting, approvals })).toBe(false);
    expect(canHandToManager({ ...waiting, recordedBy: 'manager' })).toBe(false);
  });

  it('is none the configured chain handed to HR (§16.2 item 2)', () => {
    expect(canHandToManager({ ...waiting, approvalWorkflowId: new Types.ObjectId() })).toBe(false);
    expect(
      canHandToManager({
        ...waiting,
        approvalSteps: [
          {
            stepIndex: 0,
            outcome: 'approved',
            deciderUserId: null,
            decidedAt: at,
            comment: null,
            overriddenWith: null,
          },
        ],
      }),
    ).toBe(false);
  });
});
