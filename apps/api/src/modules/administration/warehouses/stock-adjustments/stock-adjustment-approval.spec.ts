// A stock adjustment on its chain (P5 plan §7.3; P5.3b): the Unit of a store that names a department and
// of one that names none, which is never asked of the shared adapter; the subject it is decided as; the
// trail its record shows: none without a pin, none when the department left the branch, and an ended one
// that offers nobody anything; and whom it waits on (P5.11a). The adapter mocked: its own answers are
// `shared/approvals.spec.ts`'s.
import type { ApprovalTrailDto } from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InternalError } from '../../../../shared/errors';
import type { AuthContext } from '../../../../shared/types';
import type { AdministrationStockAdjustmentDoc } from './stock-adjustment.model';

const mocks = vi.hoisted(() => ({
  unitOf: vi.fn(),
  unitIfFiled: vi.fn(),
  subjectOf: vi.fn(),
  trail: vi.fn(),
  settled: vi.fn(),
  eligible: vi.fn(),
}));
vi.mock('../../shared/approvals', () => ({
  approvalUnitOf: mocks.unitOf,
  approvalUnitIfFiled: mocks.unitIfFiled,
  approvalSubjectOf: mocks.subjectOf,
  trailOnChain: mocks.trail,
  settledTrail: mocks.settled,
  eligibleApproversOf: mocks.eligible,
}));

const {
  stockAdjustmentApprovers,
  stockAdjustmentSubject,
  stockAdjustmentTrail,
  stockAdjustmentUnit,
} = await import('./stock-adjustment-approval');

const [BRANCH, DEPARTMENT] = [new Types.ObjectId(), new Types.ObjectId()];
const FILED = {
  branchId: String(BRANCH),
  departmentId: String(DEPARTMENT),
  departmentCatalogId: 'c1',
};
const NOBODYS = { branchId: String(BRANCH), departmentId: null, departmentCatalogId: null };
const TYPE = 'administration.stockAdjustment';
const reader = { userId: 'u1' } as AuthContext;
const live = { viewerMayDecide: true } as ApprovalTrailDto;
const over = { viewerMayDecide: false } as ApprovalTrailDto;

const adjustment = (changes: object = {}): AdministrationStockAdjustmentDoc =>
  ({
    _id: new Types.ObjectId(),
    status: 'pendingApproval',
    branchId: BRANCH,
    departmentId: DEPARTMENT,
    approvalRequestType: TYPE,
    approvalWorkflowId: new Types.ObjectId(),
    approvalChainShape: [],
    approvalSteps: [],
    ...changes,
  }) as unknown as AdministrationStockAdjustmentDoc;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.unitOf.mockResolvedValue(FILED);
  mocks.unitIfFiled.mockResolvedValue(FILED);
  mocks.subjectOf.mockImplementation((requestType: string, unit: object) => ({
    requestType,
    unit,
  }));
  mocks.trail.mockResolvedValue(live);
  mocks.settled.mockReturnValue(over);
});

describe('the Unit an adjustment is decided in', () => {
  it('is its branch and the department it stored, as the adapter reads that department now', async () => {
    const filed = { branchId: BRANCH, departmentId: DEPARTMENT };
    expect(await stockAdjustmentUnit(filed)).toEqual(FILED);
    expect(mocks.unitOf).toHaveBeenCalledWith(filed);
  });

  it('is its branch alone for a store that names no department, which no adapter is asked about', async () => {
    expect(await stockAdjustmentUnit({ branchId: BRANCH, departmentId: null })).toEqual(NOBODYS);
    expect(mocks.unitOf).not.toHaveBeenCalled();
  });
});

describe('what the engine is asked of it', () => {
  it('is the type it was submitted under, its Unit and its own round', async () => {
    const doc = adjustment();
    expect(await stockAdjustmentSubject(doc)).toEqual({ requestType: TYPE, unit: FILED });
    expect(mocks.subjectOf).toHaveBeenCalledWith(TYPE, FILED, doc);
  });

  it('refuses with the adapter when its department has left the branch, and blames us for a missing type', async () => {
    const moved = new Error('copyMoved');
    mocks.unitOf.mockRejectedValueOnce(moved);
    await expect(stockAdjustmentSubject(adjustment())).rejects.toBe(moved);
    await expect(
      stockAdjustmentSubject(adjustment({ approvalRequestType: null })),
    ).rejects.toBeInstanceOf(InternalError);
  });
});

describe('the trail its record shows', () => {
  it('is none while it holds no pin, a draft that was returned among them, and nobody is asked', async () => {
    const draft = adjustment({
      status: 'draft',
      approvalWorkflowId: null,
      approvalRequestType: null,
    });
    expect(await stockAdjustmentTrail(draft, reader)).toBeNull();
    expect(mocks.trail).not.toHaveBeenCalled();
    expect(mocks.unitIfFiled).not.toHaveBeenCalled();
  });

  it('is the engine’s for this reader while it waits, in the Unit it was filed in', async () => {
    expect(await stockAdjustmentTrail(adjustment(), reader)).toBe(live);
    expect(mocks.trail).toHaveBeenLastCalledWith({ requestType: TYPE, unit: FILED }, reader);
    expect(await stockAdjustmentTrail(adjustment({ departmentId: null }), reader)).toBe(live);
    expect(mocks.trail).toHaveBeenLastCalledWith({ requestType: TYPE, unit: NOBODYS }, reader);
    expect(mocks.settled).not.toHaveBeenCalled();
  });

  it('offers nobody anything once it has ended', async () => {
    for (const status of ['posted', 'rejected', 'cancelled']) {
      expect(await stockAdjustmentTrail(adjustment({ status }), reader), status).toBe(over);
    }
    expect(mocks.settled).toHaveBeenCalledWith(live);
  });

  it('is none, and not a refusal, when its department has left the branch: the record still opens', async () => {
    mocks.unitIfFiled.mockResolvedValue(null);
    expect(await stockAdjustmentTrail(adjustment(), reader)).toBeNull();
    expect(mocks.trail).not.toHaveBeenCalled();
  });
});

describe('whom it waits on', () => {
  const [WRITER, SUBMITTER, DECIDER] = [
    new Types.ObjectId(),
    new Types.ObjectId(),
    new Types.ObjectId(),
  ];
  const waiting = (changes: object = {}) =>
    adjustment({
      createdBy: WRITER,
      submittedBy: SUBMITTER,
      approvalSteps: [{ stepIndex: 0, deciderUserId: DECIDER }],
      ...changes,
    });

  beforeEach(() => {
    mocks.eligible.mockResolvedValue(['u7']);
  });

  it('is its live rung’s holders, less whoever wrote or submitted it and whoever decided a rung of the round', async () => {
    expect(await stockAdjustmentApprovers(waiting())).toEqual(['u7']);
    expect(mocks.eligible).toHaveBeenCalledWith({ requestType: TYPE, unit: FILED }, [
      String(WRITER),
      String(SUBMITTER),
      String(DECIDER),
    ]);
  });

  it('is asked in its branch alone for a store that names no department', async () => {
    expect(await stockAdjustmentApprovers(waiting({ departmentId: null }))).toEqual(['u7']);
    expect(mocks.eligible).toHaveBeenCalledWith(
      { requestType: TYPE, unit: NOBODYS },
      expect.any(Array),
    );
    expect(mocks.unitIfFiled).not.toHaveBeenCalled();
  });

  it('is null, and nobody is looked for, when its department has left the branch', async () => {
    mocks.unitIfFiled.mockResolvedValue(null);
    expect(await stockAdjustmentApprovers(waiting())).toBeNull();
    expect(mocks.eligible).not.toHaveBeenCalled();
  });
});
