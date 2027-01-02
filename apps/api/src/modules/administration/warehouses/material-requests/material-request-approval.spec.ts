// A material request on its chain (P6 plan §7.2; P6.2): the subject it is decided as; the trail its record
// shows: none without a pin, none when its department left the branch, and an ended one that offers nobody
// anything; and whom it waits on. The adapter mocked: its own answers are `shared/approvals.spec.ts`'s.
import type { ApprovalTrailDto } from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InternalError } from '../../../../shared/errors';
import type { AuthContext } from '../../../../shared/types';
import type { AdministrationMaterialRequestDoc } from './material-request.model';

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

const { materialRequestApprovers, materialRequestSubject, materialRequestTrail } =
  await import('./material-request-approval');

const UNIT = { branchId: 'b1', departmentId: 'd1', departmentCatalogId: 'c1' };
const TYPE = 'administration.materialRequest';
const SUBJECT = { requestType: TYPE, unit: UNIT };
const reader = { userId: 'u1' } as AuthContext;
const live = { viewerMayDecide: true } as ApprovalTrailDto;
const over = { viewerMayDecide: false } as ApprovalTrailDto;

const sent = (changes: object = {}): AdministrationMaterialRequestDoc =>
  ({
    _id: new Types.ObjectId(),
    status: 'pendingApproval',
    branchId: new Types.ObjectId(),
    departmentId: new Types.ObjectId(),
    approvalRequestType: TYPE,
    approvalWorkflowId: new Types.ObjectId(),
    approvalChainShape: [],
    approvalSteps: [],
    ...changes,
  }) as unknown as AdministrationMaterialRequestDoc;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.unitOf.mockResolvedValue(UNIT);
  mocks.unitIfFiled.mockResolvedValue(UNIT);
  mocks.subjectOf.mockImplementation((requestType: string, unit: object) => ({
    requestType,
    unit,
  }));
  mocks.trail.mockResolvedValue(live);
  mocks.settled.mockReturnValue(over);
});

describe('what the engine is asked of it', () => {
  it('is the type it was submitted under, the Unit it was filed in and its own round', async () => {
    const doc = sent();
    expect(await materialRequestSubject(doc)).toEqual(SUBJECT);
    expect(mocks.unitOf).toHaveBeenCalledWith(doc);
    expect(mocks.subjectOf).toHaveBeenCalledWith(TYPE, UNIT, doc);
  });

  it('refuses with the adapter when its department has left the branch, and blames us for a missing type', async () => {
    const moved = new Error('copyMoved');
    mocks.unitOf.mockRejectedValueOnce(moved);
    await expect(materialRequestSubject(sent())).rejects.toBe(moved);
    await expect(
      materialRequestSubject(sent({ approvalRequestType: null })),
    ).rejects.toBeInstanceOf(InternalError);
  });
});

describe('the trail its record shows', () => {
  it('is none while it holds no pin, a draft that was returned among them, and nobody is asked', async () => {
    const draft = sent({ status: 'draft', approvalWorkflowId: null });
    expect(await materialRequestTrail(draft, reader)).toBeNull();
    expect(mocks.trail).not.toHaveBeenCalled();
    expect(mocks.unitIfFiled).not.toHaveBeenCalled();
  });

  it('is the engine’s for this reader while it waits', async () => {
    expect(await materialRequestTrail(sent(), reader)).toBe(live);
    expect(mocks.trail).toHaveBeenCalledWith(SUBJECT, reader);
    expect(mocks.settled).not.toHaveBeenCalled();
  });

  it('offers nobody anything once it no longer waits', async () => {
    for (const status of ['approved', 'rejected', 'cancelled', 'closed']) {
      expect(await materialRequestTrail(sent({ status }), reader), status).toBe(over);
    }
    expect(mocks.settled).toHaveBeenCalledWith(live);
  });

  it('is none, and not a refusal, when its department has left the branch: the record still opens', async () => {
    mocks.unitIfFiled.mockResolvedValue(null);
    expect(await materialRequestTrail(sent(), reader)).toBeNull();
    expect(mocks.trail).not.toHaveBeenCalled();
  });
});

describe('whom it waits on', () => {
  const [ASKER, DECIDER] = [new Types.ObjectId(), new Types.ObjectId()];
  const waiting = sent({
    requesterUserId: ASKER,
    createdBy: ASKER,
    submittedBy: ASKER,
    approvalSteps: [{ stepIndex: 0, deciderUserId: DECIDER }],
  });

  it('is its live rung’s holders, less whoever asked for it; the adapter leaves out the round’s deciders', async () => {
    mocks.eligible.mockResolvedValue(['u7']);
    expect(await materialRequestApprovers(waiting)).toEqual(['u7']);
    expect(mocks.eligible).toHaveBeenCalledWith(SUBJECT, [String(ASKER)]);
  });

  it('is null, and nobody is looked for, when its department has left the branch', async () => {
    mocks.unitIfFiled.mockResolvedValue(null);
    expect(await materialRequestApprovers(waiting)).toBeNull();
    expect(mocks.eligible).not.toHaveBeenCalled();
  });
});
