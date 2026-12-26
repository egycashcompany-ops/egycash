// The engine's service: R12's baseline, PX-1.1 of
// docs/12-planning/administration-module-phase-px1.md §7, and each fix's cases after it.
//
// PX-1.1 wrote it over the code as it stood. A case that pins a defect a later pull request fixes
// names it, so that pull request can show the case flip: PX-1.2 rewrote the R2 and R4 cases to the
// fixed behavior and added its own beside them, PX-1.4 added the pin's (R1), PX-1.5 set its 'host'
// cases beside the 'engine' default it keeps for leave (R5), and PX-1.6 rewrote the R9 cases to
// the fixed save, each naming the row it replaces (`basedOn`) as the body now must, and added the
// stored rungs on another key; the rest is behavior the fixes keep. The seams are mocked — the
// chain rows, the approver lookup, names, places, the permission registry and audit — while
// `approval-chain`, `approval-trail` and `override-reach` run for real, because the rules are
// theirs and this service only joins them to one request. A real leave request through the HTTP
// edge is `tests/integration/approvals.spec.ts`.
import { Schema, Types, model } from 'mongoose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ApprovalLevel, type ApprovalStep, type SetApprovalWorkflow } from '@ecms/contracts';
import {
  BusinessRuleError,
  ConflictError,
  NotFoundError,
  StaleDocumentError,
} from '../../shared/errors';
import { type AuthContext } from '../../shared/types';
import { type ChainStatus, type DecidedEntry } from './approval-trail';
import { type Unit } from './approver-level';
import { approvalPinFields, type ApprovalWorkflowDoc, type WorkflowStep } from './workflow.model';
import { clearApprovalRequestTypes, registerApprovalRequestType } from './request-type.registry';
import type { ApprovalChainPin } from './approval.service';

const mocks = vi.hoisted(() => ({
  findActiveForType: vi.fn(),
  findForPlace: vi.fn(),
  everWritten: vi.fn(),
  ensureCollection: vi.fn(),
  create: vi.fn(),
  updateById: vi.fn(),
  approversFor: vi.fn(),
  hasApprovers: vi.fn(),
  ownStepsOf: vi.fn(),
  findByIdsSystem: vi.fn(),
  departmentsNamed: vi.fn(),
  branchesNamed: vi.fn(),
  registeredPermissionKeys: vi.fn(),
  record: vi.fn(),
}));

vi.mock('./workflow.repository', () => ({
  approvalWorkflowRepository: {
    findActiveForType: mocks.findActiveForType,
    findForPlace: mocks.findForPlace,
    everWritten: mocks.everWritten,
    ensureCollection: mocks.ensureCollection,
    create: mocks.create,
    updateById: mocks.updateById,
  },
}));
vi.mock('./approver-lookup', () => ({
  approversFor: mocks.approversFor,
  hasApprovers: mocks.hasApprovers,
  ownStepsOf: mocks.ownStepsOf,
}));
vi.mock('../users/user.repository', () => ({
  userRepository: { findByIdsSystem: mocks.findByIdsSystem },
}));
vi.mock('../organization/department-catalog/department-catalog.repository', () => ({
  departmentCatalogRepository: { findByIdsSystem: mocks.departmentsNamed },
}));
vi.mock('../organization/branches/branch.repository', () => ({
  branchRepository: { findByIdsSystem: mocks.branchesNamed },
}));
vi.mock('../rbac/rbac.service', () => ({
  rbacService: { registeredPermissionKeys: mocks.registeredPermissionKeys },
}));
vi.mock('../audit', () => ({ auditService: { record: mocks.record } }));

const { approvalService, pinOf, readApprovalPin } = await import('./approval.service');
const { auditService } = await import('../audit');

const AT = new Date('2026-11-25T09:00:00.000Z');
const BRANCH = new Types.ObjectId();
const CATALOG = new Types.ObjectId();
const UNIT: Unit = {
  branchId: String(BRANCH),
  departmentCatalogId: String(CATALOG),
  departmentId: String(new Types.ObjectId()),
};

const rung = (level: ApprovalLevel, permissionKey = 'leave.approve'): WorkflowStep => ({
  permissionKey,
  level,
  label: null,
});
/** 0 مدير الإدارة في الفرع · 1 مدير عام الإدارة · 2 الموارد البشرية — leave's ladder. */
const LADDER = [rung('unit'), rung('department'), rung('organization')];

/** A chain row; the service reads none of the base fields but the id, `__v` and `updatedAt`. */
const row = (steps: WorkflowStep[], over: Partial<ApprovalWorkflowDoc> = {}) =>
  ({
    _id: new Types.ObjectId(),
    requestType: 'hr.leave',
    departmentCatalogId: null,
    branchId: null,
    steps,
    isActive: true,
    updatedAt: AT,
    __v: 0,
    ...over,
  }) as ApprovalWorkflowDoc;

/** The one chain row that applies, with only these levels held by anybody. */
const chain = (
  steps: WorkflowStep[],
  staffed: readonly ApprovalLevel[] = LADDER.map((s) => s.level),
) => {
  const written = row(steps);
  mocks.findActiveForType.mockResolvedValue([written]);
  mocks.hasApprovers.mockImplementation((_key: string, level: ApprovalLevel) =>
    Promise.resolve(staffed.includes(level)),
  );
  return written;
};

const entry = (
  stepIndex: number,
  outcome: DecidedEntry['outcome'],
  deciderUserId: string | null = 'u-earlier',
): DecidedEntry => ({
  stepIndex,
  outcome,
  deciderUserId,
  decidedAt: AT,
  comment: null,
  overriddenWith: null,
});
const ALL_APPROVED = [entry(0, 'approved'), entry(1, 'approved'), entry(2, 'approved')];

/** A request as its host hands it over; unpinned unless a case gives it the chain it pinned. */
const subject = (decisions: readonly DecidedEntry[] = [], pin: ApprovalChainPin | null = null) => ({
  requestType: 'hr.leave',
  unit: UNIT,
  decisions,
  pin,
});

const actor = (
  permissions: AuthContext['permissions'] = {},
  placement: Partial<Pick<AuthContext, 'branchId' | 'departmentId'>> = {},
): AuthContext => ({
  userId: 'u-actor',
  sessionId: 'spec',
  branchId: null,
  departmentId: null,
  sectionId: null,
  locale: 'ar',
  permissions,
  permissionVersion: 1,
  isPrivileged: false,
  ...placement,
});

/** Overrides by reach (ADR-041 decision 6): the company, the request's branch, another branch. */
const ORG_OVERRIDE = actor({ 'approval.override': 'organization' });
const BRANCH_OVERRIDE = actor({ 'approval.override': 'branch' }, { branchId: UNIT.branchId });
const OTHER_BRANCH_OVERRIDE = actor(
  { 'approval.override': 'branch' },
  { branchId: String(new Types.ObjectId()) },
);

const APPROVE = { decision: 'approved', comment: null } as const;

/** The key a refusal carries, once it is known to be the 422 a business rule answers. */
const refusalOf = async (pending: Promise<unknown>): Promise<string> => {
  const error = await pending.then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(BusinessRuleError);
  return (error as BusinessRuleError).message;
};

const auditedChanges = () => (mocks.record.mock.calls[0]?.[0] as { changes: unknown[] }).changes;

beforeEach(() => {
  vi.resetAllMocks();
  registerApprovalRequestType({
    key: 'hr.leave',
    moduleId: 'hr',
    name: { ar: 'طلبات الإجازة', en: 'Leave requests' },
    permissionKeys: ['leave.approve'],
  });
  mocks.findActiveForType.mockResolvedValue([]);
  mocks.ownStepsOf.mockResolvedValue([]);
  mocks.findByIdsSystem.mockResolvedValue([]);
  mocks.registeredPermissionKeys.mockReturnValue(['leave.approve', 'approval.configure']);
  mocks.record.mockResolvedValue(undefined);
});

afterEach(() => clearApprovalRequestTypes());

describe('which chain applies (chainFor)', () => {
  it('takes the most specific row that matches, each rung told whether anybody holds it', async () => {
    const exact = row([rung('unit'), rung('organization')], {
      departmentCatalogId: CATALOG,
      branchId: BRANCH,
    });
    mocks.findActiveForType.mockResolvedValue([
      row([rung('organization')]),
      row([rung('department')], { departmentCatalogId: CATALOG }),
      exact,
      row([rung('branch')], { departmentCatalogId: new Types.ObjectId(), branchId: BRANCH }),
    ]);
    mocks.hasApprovers.mockImplementation((_key: string, level: ApprovalLevel) =>
      Promise.resolve(level === 'unit'),
    );
    expect(await approvalService.chainFor('hr.leave', UNIT)).toEqual({
      workflowId: String(exact._id),
      steps: [
        { ...rung('unit'), staffed: true },
        { ...rung('organization'), staffed: false },
      ],
      status: 'pending',
    });
    expect(mocks.hasApprovers).toHaveBeenCalledWith('leave.approve', 'unit', UNIT);

    // No row for the request's place: no rungs, and nobody is asked about staffing.
    mocks.findActiveForType.mockResolvedValue([
      row([rung('unit')], { branchId: new Types.ObjectId() }),
    ]);
    mocks.hasApprovers.mockClear();
    expect(await approvalService.chainFor('hr.leave', UNIT)).toEqual({
      workflowId: null,
      steps: [],
      status: 'noChain',
    });
    expect(mocks.hasApprovers).not.toHaveBeenCalled();
  });

  it('R2: answers pending, unstaffed or noChain before anybody decides, never approved', async () => {
    // What a host reads at submission to apply its own policy (ADR-041 decision 3).
    chain(LADDER, ['organization']);
    expect((await approvalService.chainFor('hr.leave', UNIT)).status).toBe('pending');
    chain(LADDER, []);
    expect((await approvalService.chainFor('hr.leave', UNIT)).status).toBe('unstaffed');
    mocks.findActiveForType.mockResolvedValue([]);
    expect((await approvalService.chainFor('hr.leave', UNIT)).status).toBe('noChain');
  });

  it('asks staffing once per distinct key and level within a call, and afresh at the next call', async () => {
    // A rung repeated at one level gets past no save, but the memo must hold whatever a row says.
    chain([rung('unit'), rung('organization'), rung('unit')]);
    await approvalService.chainFor('hr.leave', UNIT);
    expect(mocks.hasApprovers).toHaveBeenCalledTimes(2);
    await approvalService.chainFor('hr.leave', UNIT);
    expect(mocks.hasApprovers).toHaveBeenCalledTimes(4);

    // Two keys at one level are two questions: a memo keyed by level alone would hand the second
    // rung the first one's answer. The type declares both keys, so no later key rule touches it.
    mocks.hasApprovers.mockReset();
    registerApprovalRequestType({
      key: 'spec.twoKeys',
      moduleId: 'spec',
      name: { ar: 'نوع اختبار بمفتاحين', en: 'Spec type with two keys' },
      permissionKeys: ['first.approve', 'second.approve'],
    });
    mocks.findActiveForType.mockResolvedValue([
      row([rung('unit', 'first.approve'), rung('unit', 'second.approve')], {
        requestType: 'spec.twoKeys',
      }),
    ]);
    mocks.hasApprovers.mockImplementation((key: string) =>
      Promise.resolve(key === 'first.approve'),
    );
    const mixed = await approvalService.chainFor('spec.twoKeys', UNIT);
    expect(mocks.hasApprovers).toHaveBeenCalledTimes(2);
    expect(mixed.steps.map((s) => s.staffed)).toEqual([true, false]);
  });
});

describe('deciding (decide)', () => {
  it('decides the waiting rung for its holder, and audits it itself before returning (R5: the engine default PX-1.5 keeps)', async () => {
    chain(LADDER);
    mocks.ownStepsOf.mockResolvedValue([0]);
    const outcome = await approvalService.decide(subject(), actor(), {
      decision: 'approved',
      comment: 'موافق',
    });
    expect(outcome.entries).toEqual([
      {
        stepIndex: 0,
        outcome: 'approved',
        deciderUserId: 'u-actor',
        decidedAt: expect.any(Date),
        comment: 'موافق',
        overriddenWith: null,
      },
    ]);
    // Matched rather than equal, so the `auditChanges` PX-1.5 adds to the result leaves this
    // 'engine' case standing; the row below is what it guards.
    expect(outcome).toMatchObject({ status: 'pending', stepIndex: 0 });
    expect(mocks.ownStepsOf).toHaveBeenCalledWith('u-actor', expect.any(Array), UNIT);
    // Written before the host's own write, so a host refusing afterwards leaves it behind. It names
    // the type and the rung, not the host's document; the HTTP request id is its only link.
    expect(mocks.record).toHaveBeenCalledTimes(1);
    expect(mocks.record).toHaveBeenCalledWith({
      entityRef: { moduleId: 'platform', entityType: 'approval', entityId: 'hr.leave:0' },
      action: 'update',
      changes: [
        { field: 'decision', old: null, new: 'approved' },
        { field: 'step', old: null, new: '0' },
        { field: 'level', old: null, new: 'unit' },
        { field: 'permissionKey', old: null, new: 'leave.approve' },
      ],
    });
  });

  it('lets a higher rung’s holder decide early, the waiting rungs below written covered or skipped', async () => {
    chain(LADDER, ['unit', 'organization']);
    mocks.ownStepsOf.mockResolvedValue([2]);
    const outcome = await approvalService.decide(subject(), actor(), APPROVE);
    expect(outcome.entries.map((e) => [e.stepIndex, e.outcome, e.deciderUserId])).toEqual([
      [0, 'covered', null],
      [1, 'skipped', null],
      [2, 'approved', 'u-actor'],
    ]);
    expect(outcome).toMatchObject({ status: 'approved', stepIndex: 2 });
    // The row names the rung decided, not the one that was waiting.
    expect(auditedChanges()).toEqual([
      { field: 'decision', old: null, new: 'approved' },
      { field: 'step', old: null, new: '2' },
      { field: 'level', old: null, new: 'organization' },
      { field: 'permissionKey', old: null, new: 'leave.approve' },
      { field: 'covers', old: null, new: '0,1' },
    ]);
  });

  it('refuses approvals.notYourStep to someone on no rung at or above the waiting one', async () => {
    chain(LADDER);
    expect(await refusalOf(approvalService.decide(subject(), actor(), APPROVE))).toBe(
      'approvals.notYourStep',
    );
    // A rung already passed is not a place on the chain.
    mocks.ownStepsOf.mockResolvedValue([0]);
    expect(
      await refusalOf(approvalService.decide(subject([entry(0, 'approved')]), actor(), APPROVE)),
    ).toBe('approvals.notYourStep');
    expect(mocks.record).not.toHaveBeenCalled();
  });

  it('refuses approvals.alreadyDecided once the chain is approved or rejected', async () => {
    chain(LADDER);
    mocks.ownStepsOf.mockResolvedValue([0, 1, 2]);
    for (const decisions of [ALL_APPROVED, [entry(0, 'rejected')]]) {
      for (const who of [actor(), ORG_OVERRIDE]) {
        expect(await refusalOf(approvalService.decide(subject(decisions), who, APPROVE))).toBe(
          'approvals.alreadyDecided',
        );
      }
    }
  });

  it('R2: no chain and no staffed rung are not approved, and neither is refused as already decided', async () => {
    // No chain: nothing to decide, for anybody. Before PX-1.2 both read approved, and both were
    // refused as already decided, so a request nobody could decide looked finished.
    expect(await approvalService.statusFor(subject())).toBe('noChain');
    expect(await refusalOf(approvalService.decide(subject(), ORG_OVERRIDE, APPROVE))).toBe(
      'approvals.nothingToDecide',
    );
    // No staffed rung: still waiting, so «not your step» to anyone without an override that
    // reaches the rung.
    chain(LADDER, []);
    expect(await approvalService.statusFor(subject())).toBe('unstaffed');
    expect(await refusalOf(approvalService.decide(subject(), actor(), APPROVE))).toBe(
      'approvals.notYourStep',
    );
    expect(mocks.record).not.toHaveBeenCalled();
  });

  it('answers each row of the refusal table, the chain’s status first and then the actor (R2, R4)', async () => {
    // docs/12-planning/administration-module-phase-px1.md §4. The waiting rung of LADDER is the
    // `unit` rung, which the request's branch reaches, and another branch does not. Each row: the
    // chain's status, which levels anybody holds (null: no chain), the host's entries, the actor,
    // the rungs the actor stands on, and the answer — a refusal key, or who decided.
    const ALL = LADDER.map((s) => s.level);
    const NOBODY: ApprovalLevel[] = [];
    const OWN_RUNG = 'own rung';
    type Row = [
      ChainStatus,
      readonly ApprovalLevel[] | null,
      readonly DecidedEntry[],
      AuthContext,
      number[],
      string,
    ];
    const rows: Row[] = [
      ['noChain', null, [], ORG_OVERRIDE, [0], 'approvals.nothingToDecide'],
      ['approved', ALL, ALL_APPROVED, ORG_OVERRIDE, [], 'approvals.alreadyDecided'],
      ['rejected', ALL, [entry(0, 'rejected')], ORG_OVERRIDE, [], 'approvals.alreadyDecided'],
      ['pending', ALL, [], actor(), [1], OWN_RUNG],
      ['pending', ALL, [], BRANCH_OVERRIDE, [], 'approval.override'],
      ['unstaffed', NOBODY, [], BRANCH_OVERRIDE, [], 'approval.override'],
      ['pending', ALL, [], actor(), [], 'approvals.notYourStep'],
      ['pending', ALL, [], OTHER_BRANCH_OVERRIDE, [], 'approvals.notYourStep'],
      ['unstaffed', NOBODY, [], actor(), [], 'approvals.notYourStep'],
      ['unstaffed', NOBODY, [], OTHER_BRANCH_OVERRIDE, [], 'approvals.notYourStep'],
      // Nobody stands on a rung an unstaffed chain has left, whatever the lookup says of a reader.
      ['unstaffed', NOBODY, [], actor(), [0], 'approvals.notYourStep'],
    ];
    for (const [status, staffed, decisions, who, ownSteps, answer] of rows) {
      if (staffed === null) mocks.findActiveForType.mockResolvedValue([]);
      else chain(LADDER, staffed);
      mocks.ownStepsOf.mockResolvedValue(ownSteps);
      expect(await approvalService.statusFor(subject(decisions)), status).toBe(status);
      const decided = approvalService.decide(subject(decisions), who, APPROVE);
      if (answer.startsWith('approvals.')) {
        expect(await refusalOf(decided), `${status}: ${answer}`).toBe(answer);
        continue;
      }
      const settled = (await decided).entries.at(-1);
      expect(settled?.overriddenWith ?? OWN_RUNG, status).toBe(answer);
      expect(settled?.stepIndex, status).toBe(answer === OWN_RUNG ? 1 : 0);
    }
  });

  it('R4: an override decides the waiting rung only where it reaches that rung’s level', async () => {
    // The waiting rung is the `unit` rung. `own` and `section` reach no Unit, and a branch-wide
    // override over another branch does not reach this one; before PX-1.2 any of them decided.
    chain(LADDER);
    for (const out of [
      actor({ 'approval.override': 'own' }),
      actor({ 'approval.override': 'section' }),
      OTHER_BRANCH_OVERRIDE,
    ]) {
      expect(await refusalOf(approvalService.decide(subject(), out, APPROVE))).toBe(
        'approvals.notYourStep',
      );
    }
    expect(mocks.record).not.toHaveBeenCalled();

    const outcome = await approvalService.decide(subject(), BRANCH_OVERRIDE, APPROVE);
    expect(outcome.entries.map((e) => [e.stepIndex, e.deciderUserId, e.overriddenWith])).toEqual([
      [0, 'u-actor', 'approval.override'],
    ]);
    expect(outcome.status).toBe('pending');
    expect(auditedChanges()).toContainEqual({
      field: 'overriddenWith',
      old: null,
      new: 'approval.override',
    });

    // On the `organization` rung the same branch-wide override reaches nothing.
    expect(
      await refusalOf(
        approvalService.decide(
          subject([entry(0, 'approved'), entry(1, 'approved')]),
          BRANCH_OVERRIDE,
          APPROVE,
        ),
      ),
    ).toBe('approvals.notYourStep');

    // One who also stands on a rung decides as themselves, however far their override reaches: the
    // rung, the rungs it covers and the third fact stay theirs, and nothing records an override.
    mocks.ownStepsOf.mockResolvedValue([1]);
    const own = await approvalService.decide(subject(), ORG_OVERRIDE, APPROVE);
    expect(own.entries.map((e) => [e.stepIndex, e.outcome, e.overriddenWith])).toEqual([
      [0, 'covered', null],
      [1, 'approved', null],
    ]);
    const ownChanges = (mocks.record.mock.calls.at(-1)?.[0] as { changes: { field: string }[] })
      .changes;
    expect(ownChanges.map((change) => change.field)).not.toContain('overriddenWith');
    expect(ownChanges).toContainEqual({ field: 'covers', old: null, new: '0' });
  });

  it('R2: an override within reach decides the first unsettled rung of an unstaffed chain, and settles nothing above it', async () => {
    chain(LADDER, []);
    const outcome = await approvalService.decide(subject(), BRANCH_OVERRIDE, APPROVE);
    expect(outcome.entries.map((e) => [e.stepIndex, e.outcome, e.overriddenWith])).toEqual([
      [0, 'approved', 'approval.override'],
    ]);
    expect(outcome).toMatchObject({ status: 'unstaffed', stepIndex: 0 });

    // The next rung asks for the department in every branch, which a branch-wide override does
    // not reach: it is not settled by the override below it, and not by this one either.
    expect(
      await refusalOf(approvalService.decide(subject(outcome.entries), BRANCH_OVERRIDE, APPROVE)),
    ).toBe('approvals.notYourStep');
  });

  it('an organization-scope override decides the waiting rung, not an empty rung below it', async () => {
    chain(LADDER, ['department', 'organization']);
    const outcome = await approvalService.decide(
      subject(),
      actor({ 'approval.override': 'organization' }),
      APPROVE,
    );
    expect(outcome.entries.map((e) => [e.stepIndex, e.outcome, e.overriddenWith])).toEqual([
      [0, 'skipped', null],
      [1, 'approved', 'approval.override'],
    ]);
    expect(outcome).toMatchObject({ status: 'pending', stepIndex: 1 });
  });

  it('R4: an override is read on the rung to decide, not on another rung of the chain it happens to reach', async () => {
    // Pending: the branch-wide override reaches the empty unit rung below, not the organization
    // rung that waits.
    chain([rung('unit'), rung('organization')], ['organization']);
    expect(await refusalOf(approvalService.decide(subject(), BRANCH_OVERRIDE, APPROVE))).toBe(
      'approvals.notYourStep',
    );
    expect(await approvalService.trailFor(subject(), BRANCH_OVERRIDE)).toMatchObject({
      currentStep: 1,
      viewerMayOverride: false,
    });

    // Unstaffed: the first unsettled rung is out of reach and the next is within it. Refused, and
    // nothing is written skipped below a rung the override does reach.
    chain([rung('department'), rung('branch')], []);
    expect(await refusalOf(approvalService.decide(subject(), BRANCH_OVERRIDE, APPROVE))).toBe(
      'approvals.notYourStep',
    );
    expect(await approvalService.trailFor(subject(), BRANCH_OVERRIDE)).toMatchObject({
      currentStep: 0,
      viewerMayOverride: false,
    });

    // Pending: the waiting rung is out of reach and a rung above it is within reach. An override
    // never decides early.
    chain([rung('branch'), rung('department')], ['branch', 'department']);
    const everywhere: AuthContext = {
      ...actor({ 'approval.override': 'department' }),
      keyReach: {
        'approval.override': { branchIds: [], departments: [], everywhere: [String(CATALOG)] },
      },
    };
    expect(await refusalOf(approvalService.decide(subject(), everywhere, APPROVE))).toBe(
      'approvals.notYourStep',
    );
    expect(mocks.record).not.toHaveBeenCalled();
  });
});

describe('who audits a decision (decide, R5)', () => {
  // docs/12-planning/administration-module-phase-px1.md §6.6; ADR-041 decision 7. The stub host is
  // the only host that opts in during PX-1: its type registers `audit: 'host'`, as P2's will, and it
  // does what such a host owes the engine — decide, commit its own write, and only then record the
  // decision on its own document. Its type declares the key its rungs name.
  const STUB_TYPE = 'spec.hostAudited';
  const STUB_LADDER = [rung('unit', 'stub.approve'), rung('organization', 'stub.approve')];
  const registerStub = (audit: 'engine' | 'host') =>
    registerApprovalRequestType(
      {
        key: STUB_TYPE,
        moduleId: 'spec',
        name: { ar: 'نوع اختبار يسجل مضيفه قيد التدقيق', en: 'Spec type audited by its host' },
        permissionKeys: ['stub.approve'],
      },
      { audit },
    );
  const stubSubject = (decisions: readonly DecidedEntry[] = []) => ({
    ...subject(decisions),
    requestType: STUB_TYPE,
  });

  const STUB_DOCUMENT = String(new Types.ObjectId());
  const stubHost = async (who: AuthContext, commit: (entries: DecidedEntry[]) => Promise<void>) => {
    const outcome = await approvalService.decide(stubSubject(), who, APPROVE);
    await commit(outcome.entries);
    await auditService.record({
      entityRef: { moduleId: 'spec', entityType: 'stubRequest', entityId: STUB_DOCUMENT },
      action: 'update',
      changes: outcome.auditChanges,
    });
    return outcome;
  };

  it('R5: a host type writes no row and hands back auditChanges, the facts the engine’s row carries', async () => {
    registerStub('host');
    // Early, over the rung below: the decision, its rung and the rungs it covers.
    chain(STUB_LADDER);
    mocks.ownStepsOf.mockResolvedValue([1]);
    const early = await approvalService.decide(stubSubject(), actor(), APPROVE);
    expect(early).toMatchObject({ status: 'approved', stepIndex: 1 });
    expect(early.auditChanges).toEqual([
      { field: 'decision', old: null, new: 'approved' },
      { field: 'step', old: null, new: '1' },
      { field: 'level', old: null, new: 'organization' },
      { field: 'permissionKey', old: null, new: 'stub.approve' },
      { field: 'covers', old: null, new: '0' },
    ]);

    // An override on a chain nobody staffs: the third fact, `overriddenWith`, comes back too.
    chain(STUB_LADDER, []);
    mocks.ownStepsOf.mockResolvedValue([]);
    const overridden = await approvalService.decide(stubSubject(), ORG_OVERRIDE, APPROVE);
    expect(overridden).toMatchObject({ status: 'unstaffed', stepIndex: 0 });
    expect(overridden.auditChanges).toEqual([
      { field: 'decision', old: null, new: 'approved' },
      { field: 'step', old: null, new: '0' },
      { field: 'level', old: null, new: 'unit' },
      { field: 'permissionKey', old: null, new: 'stub.approve' },
      { field: 'overriddenWith', old: null, new: 'approval.override' },
    ]);
    expect(mocks.record).not.toHaveBeenCalled();
  });

  it('R5: a stub host that commits and then records writes one row, naming its own document', async () => {
    registerStub('host');
    chain(STUB_LADDER);
    mocks.ownStepsOf.mockResolvedValue([0]);
    const order: string[] = [];
    mocks.record.mockImplementation(() => {
      order.push('record');
      return Promise.resolve();
    });

    await stubHost(actor(), () => {
      order.push('commit');
      return Promise.resolve();
    });
    expect(order).toEqual(['commit', 'record']);
    expect(mocks.record).toHaveBeenCalledTimes(1);
    expect(mocks.record).toHaveBeenCalledWith({
      entityRef: { moduleId: 'spec', entityType: 'stubRequest', entityId: STUB_DOCUMENT },
      action: 'update',
      changes: [
        { field: 'decision', old: null, new: 'approved' },
        { field: 'step', old: null, new: '0' },
        { field: 'level', old: null, new: 'unit' },
        { field: 'permissionKey', old: null, new: 'stub.approve' },
      ],
    });
  });

  it('R5: a stub host whose commit throws records nothing', async () => {
    // Leave's conditional write refuses this way when a second decision got there first; for a
    // host type the refused decision leaves no row behind.
    registerStub('host');
    chain(STUB_LADDER);
    mocks.ownStepsOf.mockResolvedValue([0]);
    const refused = stubHost(actor(), () =>
      Promise.reject(new ConflictError('the request was already decided')),
    );
    await expect(refused).rejects.toBeInstanceOf(ConflictError);
    expect(mocks.record).not.toHaveBeenCalled();
  });

  it('R5: an engine type, the default and leave’s, is recorded by the engine as today, with the same changes handed back', async () => {
    // `hr.leave` registers without the option (beforeEach), as leave does, and the stub type here
    // names `'engine'` outright: both are recorded before the host writes, as every type was.
    for (const [registered, who] of [
      ['hr.leave', subject()],
      [STUB_TYPE, stubSubject()],
    ] as const) {
      if (registered === STUB_TYPE) registerStub('engine');
      mocks.record.mockClear();
      chain(registered === STUB_TYPE ? STUB_LADDER : LADDER);
      mocks.ownStepsOf.mockResolvedValue([0]);
      const outcome = await approvalService.decide(who, actor(), APPROVE);
      expect(mocks.record, registered).toHaveBeenCalledTimes(1);
      expect(mocks.record, registered).toHaveBeenCalledWith({
        entityRef: { moduleId: 'platform', entityType: 'approval', entityId: `${registered}:0` },
        action: 'update',
        changes: outcome.auditChanges,
      });
      expect(outcome.auditChanges, registered).toContainEqual({
        field: 'decision',
        old: null,
        new: 'approved',
      });
    }
  });
});

describe('where a request stands (statusFor)', () => {
  it('reads the host’s entries against the chain', async () => {
    chain(LADDER);
    expect(await approvalService.statusFor(subject([entry(0, 'approved')]))).toBe('pending');
    expect(await approvalService.statusFor(subject(ALL_APPROVED))).toBe('approved');
    expect(await approvalService.statusFor(subject([entry(0, 'rejected')]))).toBe('rejected');
  });
});

describe('the trail and what its reader may do (trailFor)', () => {
  it('marks the waiting rung, names who decided, and offers the decision to a rung’s holder', async () => {
    const written = chain(LADDER);
    const decider = new Types.ObjectId();
    mocks.findByIdsSystem.mockResolvedValue([
      {
        _id: decider,
        email: 'unit@ecms.local',
        profile: { firstName: { ar: 'أحمد', en: 'Ahmed' }, lastName: { ar: 'علي', en: 'Ali' } },
      },
    ]);
    mocks.ownStepsOf.mockResolvedValue([1]);
    const decided = subject([entry(0, 'approved', String(decider))]);
    const trail = await approvalService.trailFor(decided, actor());
    expect(trail).toMatchObject({
      requestType: 'hr.leave',
      workflowId: String(written._id),
      currentStep: 1,
      viewerMayDecide: true,
      viewerStep: 1,
      viewerCovers: [],
      viewerMayOverride: false,
    });
    expect(trail.steps.map((s) => [s.level, s.outcome, s.decidedBy?.name ?? null])).toEqual([
      ['unit', 'approved', 'أحمد علي'],
      ['department', 'pending', null],
      ['organization', 'pending', null],
    ]);

    // The holder of a higher rung is offered the early decision, with what it would cover.
    mocks.ownStepsOf.mockResolvedValue([2]);
    expect(await approvalService.trailFor(subject(), actor())).toMatchObject({
      currentStep: 0,
      viewerStep: 2,
      viewerCovers: [0, 1],
    });
    expect(mocks.ownStepsOf).toHaveBeenLastCalledWith('u-actor', expect.any(Array), UNIT);

    // The waiting rung is the first STAFFED one: an empty rung below it is not where the request waits.
    chain(LADDER, ['department', 'organization']);
    mocks.ownStepsOf.mockResolvedValue([]);
    expect((await approvalService.trailFor(subject(), actor())).currentStep).toBe(1);
  });

  it('R4: offers the override only to a reader with no decision of their own whose override reaches the rung to decide, never on a finished chain', async () => {
    chain(LADDER);
    for (const out of [actor({ 'approval.override': 'own' }), OTHER_BRANCH_OVERRIDE]) {
      expect((await approvalService.trailFor(subject(), out)).viewerMayOverride).toBe(false);
    }
    expect(await approvalService.trailFor(subject(), BRANCH_OVERRIDE)).toMatchObject({
      viewerMayDecide: false,
      viewerStep: null,
      viewerMayOverride: true,
    });
    // A reader on a rung decides as themselves, however far their override reaches.
    mocks.ownStepsOf.mockResolvedValue([0]);
    expect(await approvalService.trailFor(subject(), ORG_OVERRIDE)).toMatchObject({
      viewerMayDecide: true,
      viewerMayOverride: false,
    });

    mocks.ownStepsOf.mockResolvedValue([]);
    const approved = await approvalService.trailFor(subject(ALL_APPROVED), ORG_OVERRIDE);
    expect(approved).toMatchObject({ currentStep: null, viewerMayOverride: false });
    const rejected = await approvalService.trailFor(subject([entry(0, 'rejected')]), ORG_OVERRIDE);
    expect(rejected).toMatchObject({ currentStep: null, viewerMayOverride: false });
    expect(rejected.steps.map((s) => s.outcome)).toEqual(['rejected', 'unreached', 'unreached']);
  });

  it('R2: with no staffed rung the trail marks the first unsettled rung, and offers it only to an override that reaches it', async () => {
    chain(LADDER, []);
    expect(await approvalService.trailFor(subject(), ORG_OVERRIDE)).toMatchObject({
      currentStep: 0,
      viewerMayDecide: false,
      viewerMayOverride: true,
    });
    const out = await approvalService.trailFor(subject(), OTHER_BRANCH_OVERRIDE);
    expect(out).toMatchObject({ currentStep: 0, viewerMayDecide: false, viewerMayOverride: false });
    expect(out.steps.map((s) => s.outcome)).toEqual(['pending', 'pending', 'pending']);
  });

  it('R2: on a chain with two empty rungs the rung to decide is the first, then the second, while the chain reads unstaffed', async () => {
    chain([rung('unit'), rung('organization')], []);
    expect((await approvalService.trailFor(subject(), ORG_OVERRIDE)).currentStep).toBe(0);

    const first = await approvalService.decide(subject(), ORG_OVERRIDE, APPROVE);
    expect(first).toMatchObject({ status: 'unstaffed', stepIndex: 0 });
    const after = await approvalService.trailFor(subject(first.entries), ORG_OVERRIDE);
    expect(after).toMatchObject({ currentStep: 1, viewerMayOverride: true });
    expect(after.steps.map((s) => s.outcome)).toEqual(['approved', 'pending']);
    expect(await approvalService.statusFor(subject(first.entries))).toBe('unstaffed');

    const second = await approvalService.decide(subject(first.entries), ORG_OVERRIDE, APPROVE);
    expect(second).toMatchObject({ status: 'approved', stepIndex: 1 });
  });
});

describe('who is told (currentApprovers)', () => {
  it('asks for the holders of the waiting rung, past an empty one, and nobody once nothing waits', async () => {
    chain(LADDER, ['unit', 'organization']);
    mocks.approversFor.mockResolvedValue(['u-hr-1', 'u-hr-2']);
    expect(await approvalService.currentApprovers(subject([entry(0, 'approved')]))).toEqual([
      'u-hr-1',
      'u-hr-2',
    ]);
    expect(mocks.approversFor).toHaveBeenCalledWith('leave.approve', 'organization', UNIT);

    mocks.approversFor.mockClear();
    expect(await approvalService.currentApprovers(subject(ALL_APPROVED))).toEqual([]);
    chain(LADDER, []);
    expect(await approvalService.currentApprovers(subject())).toEqual([]);
    expect(mocks.approversFor).not.toHaveBeenCalled();
  });
});

describe('the chain a request was submitted on (the pin, R1)', () => {
  const UNIT_MANAGER = { ar: 'مدير الإدارة في الفرع', en: 'Unit manager' };
  const HUMAN_RESOURCES = { ar: 'الموارد البشرية', en: 'Human resources' };
  /** Two rungs with their captions, as a chain row stores them and a pin copies them. */
  const CAPTIONED: ApprovalStep[] = [
    { ...rung('unit'), label: UNIT_MANAGER },
    { ...rung('organization'), label: HUMAN_RESOURCES },
  ];

  /** A host's schema with the two fields spread in, as leave's is. */
  const Host = model(
    'SpecApprovalPinHost',
    new Schema<{ approvalWorkflowId: Types.ObjectId | null; approvalChainShape: ApprovalStep[] }>({
      ...approvalPinFields,
    }),
  );

  it('pinOf is null with no row or no rungs, and keeps the row’s id and rungs without their staffing', async () => {
    expect(pinOf({ workflowId: null, steps: [], status: 'noChain' })).toBeNull();
    expect(
      pinOf({ workflowId: String(new Types.ObjectId()), steps: [], status: 'noChain' }),
    ).toBeNull();
    mocks.findActiveForType.mockResolvedValue([]);
    expect(pinOf(await approvalService.chainFor('hr.leave', UNIT))).toBeNull();

    const written = chain(CAPTIONED, ['unit']);
    const live = await approvalService.chainFor('hr.leave', UNIT);
    expect(live.steps.map((s) => s.staffed)).toEqual([true, false]);
    // Strict: no `staffed` left on a rung, because staffing is read afresh at every call.
    expect(pinOf(live)).toStrictEqual({ workflowId: String(written._id), steps: CAPTIONED });
  });

  it('readApprovalPin is null for a missing or null id, and hands back the stored rungs as plain objects', () => {
    expect(readApprovalPin({})).toBeNull();
    expect(readApprovalPin({ approvalWorkflowId: null, approvalChainShape: [] })).toBeNull();
    // The id decides whether a request is pinned; rungs beside a null id pin nothing.
    expect(readApprovalPin({ approvalWorkflowId: null, approvalChainShape: CAPTIONED })).toBeNull();

    const id = new Types.ObjectId();
    expect(
      readApprovalPin({ approvalWorkflowId: id, approvalChainShape: CAPTIONED }),
    ).toStrictEqual({
      workflowId: String(id),
      steps: CAPTIONED,
    });
    // Read from a host's hydrated document: a row from before its host pinned takes the schema's
    // defaults, and a pinned one's captions come back as plain objects rather than subdocuments.
    expect(readApprovalPin(Host.hydrate({ _id: new Types.ObjectId() }))).toBeNull();
    const stored = Host.hydrate({
      _id: new Types.ObjectId(),
      approvalWorkflowId: id,
      approvalChainShape: [...CAPTIONED, rung('branch')],
    });
    expect(readApprovalPin(stored)).toStrictEqual({
      workflowId: String(id),
      steps: [...CAPTIONED, rung('branch')],
    });
  });

  it('approvalPinFields declares both fields with their defaults, holds a pinned rung to the chain row’s rung schema, and refuses an id with no rungs', () => {
    const unpinned = new Host({});
    expect(unpinned.validateSync()).toBeUndefined();
    expect(unpinned.approvalWorkflowId).toBeNull();
    expect([...unpinned.approvalChainShape]).toEqual([]);

    const id = new Types.ObjectId();
    expect(
      new Host({ approvalWorkflowId: id, approvalChainShape: CAPTIONED }).validateSync(),
    ).toBeUndefined();
    const errorsOf = (doc: object): string[] =>
      Object.keys(new Host(doc).validateSync()?.errors ?? {});
    expect(errorsOf({ approvalWorkflowId: id, approvalChainShape: [] })).toEqual([
      'approvalWorkflowId',
    ]);
    expect(errorsOf({ approvalWorkflowId: id })).toEqual(['approvalWorkflowId']);
    expect(
      errorsOf({
        approvalWorkflowId: id,
        approvalChainShape: [{ permissionKey: 'leave.approve', level: 'everywhere' }],
      }),
    ).toEqual(['approvalChainShape.0.level']);
    expect(errorsOf({ approvalWorkflowId: id, approvalChainShape: [{ level: 'unit' }] })).toEqual([
      'approvalChainShape.0.permissionKey',
    ]);
  });

  it('decides a pinned request on its own rungs and captions when the row is edited, deactivated or deleted, and reads no chain row', async () => {
    // Pinned on a department's own chain, so that once it stops applying a wider one would.
    const specific = row(CAPTIONED, { departmentCatalogId: CATALOG });
    const pin: ApprovalChainPin = { workflowId: String(specific._id), steps: CAPTIONED };
    const since: [string, ApprovalWorkflowDoc[]][] = [
      // Edited in place: the same row, now one other rung under another caption.
      [
        'edited',
        [
          {
            ...specific,
            steps: [{ ...rung('branch'), label: { ar: 'مدير الفرع', en: 'Branch manager' } }],
            __v: 1,
          },
        ],
      ],
      // Deactivated: it no longer applies, and the company default falls in under it.
      ['deactivated', [row([rung('department')])]],
      // Deleted, with nothing wider to fall back to.
      ['deleted', []],
    ];

    // The staffing memo over pinned rungs, as over a row's: one question per distinct key and
    // level. A repeated rung gets past no save, but the memo must hold whatever a pin says.
    mocks.hasApprovers.mockResolvedValue(true);
    await approvalService.statusFor(
      subject([], {
        workflowId: pin.workflowId,
        steps: [rung('unit'), rung('organization'), rung('unit')],
      }),
    );
    expect(mocks.hasApprovers).toHaveBeenCalledTimes(2);

    for (const [what, rows] of since) {
      mocks.findActiveForType.mockReset();
      mocks.findActiveForType.mockResolvedValue(rows);
      mocks.hasApprovers.mockReset();
      mocks.hasApprovers.mockResolvedValue(true);
      mocks.record.mockClear();

      expect(await approvalService.statusFor(subject([], pin)), what).toBe('pending');
      // Staffing is asked of the two pinned rungs, not of whatever a row now holds.
      expect(mocks.hasApprovers, what).toHaveBeenCalledTimes(2);
      expect(mocks.hasApprovers, what).toHaveBeenCalledWith('leave.approve', 'unit', UNIT);

      mocks.ownStepsOf.mockResolvedValue([0]);
      const trail = await approvalService.trailFor(subject([], pin), actor());
      expect(trail, what).toMatchObject({
        workflowId: String(specific._id),
        currentStep: 0,
        viewerMayDecide: true,
        viewerStep: 0,
      });
      expect(
        trail.steps.map((s) => [s.level, s.label]),
        what,
      ).toEqual([
        ['unit', UNIT_MANAGER],
        ['organization', HUMAN_RESOURCES],
      ]);

      const first = await approvalService.decide(subject([], pin), actor(), APPROVE);
      expect(first, what).toMatchObject({ status: 'pending', stepIndex: 0 });
      expect(auditedChanges(), what).toContainEqual({ field: 'level', old: null, new: 'unit' });

      mocks.approversFor.mockResolvedValue(['u-hr']);
      expect(await approvalService.currentApprovers(subject(first.entries, pin)), what).toEqual([
        'u-hr',
      ]);
      expect(mocks.approversFor, what).toHaveBeenLastCalledWith(
        'leave.approve',
        'organization',
        UNIT,
      );

      mocks.ownStepsOf.mockResolvedValue([1]);
      const second = await approvalService.decide(subject(first.entries, pin), actor(), APPROVE);
      expect(second, what).toMatchObject({ status: 'approved', stepIndex: 1 });
      expect(mocks.findActiveForType, what).not.toHaveBeenCalled();
    }

    // Only the rungs are fixed. Who stands on them is read at each call, for the Unit handed over
    // then: the pinned organization rung that loses its holders reads unstaffed after rung 0.
    mocks.hasApprovers.mockImplementation((_key: string, level: ApprovalLevel) =>
      Promise.resolve(level === 'unit'),
    );
    expect(await approvalService.statusFor(subject([entry(0, 'approved')], pin))).toBe('unstaffed');
  });

  it('reads a pin with no rungs as noChain: refused for everybody, never approved, and its trail still readable', async () => {
    // Neither `pinOf` nor the host's schema lets one be stored; one written past both reads as any
    // chain without rungs does, and the row that would apply now is not read in its place.
    chain(LADDER);
    const empty = subject([], { workflowId: String(new Types.ObjectId()), steps: [] });
    expect(await approvalService.statusFor(empty)).toBe('noChain');
    mocks.ownStepsOf.mockResolvedValue([0]);
    for (const who of [actor(), ORG_OVERRIDE]) {
      expect(await refusalOf(approvalService.decide(empty, who, APPROVE))).toBe(
        'approvals.nothingToDecide',
      );
    }
    expect(await approvalService.trailFor(empty, ORG_OVERRIDE)).toMatchObject({
      workflowId: empty.pin?.workflowId,
      steps: [],
      currentStep: null,
      viewerMayDecide: false,
      viewerMayOverride: false,
    });
    expect(await approvalService.currentApprovers(empty)).toEqual([]);
    expect(mocks.findActiveForType).not.toHaveBeenCalled();
    expect(mocks.record).not.toHaveBeenCalled();
  });

  it('reads the current chain for a request with no pin (pin: null), and follows the row’s edits, as a pinned copy does not', async () => {
    // A host row from before its host pinned has neither field, so the host hands over null.
    const unpinned = readApprovalPin({});
    expect(unpinned).toBeNull();
    const written = chain(CAPTIONED);
    const pin: ApprovalChainPin = { workflowId: String(written._id), steps: CAPTIONED };
    const decided = [entry(0, 'approved')];
    expect(
      (await approvalService.trailFor(subject(decided, unpinned), actor())).steps,
    ).toHaveLength(2);

    // The row is edited in place to three rungs. The unpinned request now reads them, its rung-0
    // approval laid over the edited row's rung 0; the pinned one keeps the two it was submitted on.
    mocks.findActiveForType.mockResolvedValue([{ ...written, steps: LADDER, __v: 1 }]);
    mocks.findActiveForType.mockClear();
    const live = await approvalService.trailFor(subject(decided, unpinned), actor());
    expect(mocks.findActiveForType).toHaveBeenCalledTimes(1);
    expect(live.steps.map((s) => [s.level, s.outcome])).toEqual([
      ['unit', 'approved'],
      ['department', 'pending'],
      ['organization', 'pending'],
    ]);
    expect(live.currentStep).toBe(1);
    const kept = await approvalService.trailFor(subject(decided, pin), actor());
    expect(kept.steps.map((s) => [s.level, s.outcome])).toEqual([
      ['unit', 'approved'],
      ['organization', 'pending'],
    ]);
    expect(mocks.findActiveForType).toHaveBeenCalledTimes(1);
  });
});

describe('a stored rung on a key its type does not offer (R9)', () => {
  // ADR-041 decision 9. `approval.configure` is a registered key, and not one of `hr.leave`'s: a row
  // saved before the save checked the type's keys may carry it, and so may a pin taken from such a
  // row. The lookup answers that everybody holds every key, so what leaves the rung unstaffed is
  // its key alone.
  const OFF_TYPE = 'approval.configure';
  const WHERE = [
    ['on a chain row', false],
    ['on a pin', true],
  ] as const;

  /** The request, read on these rungs from the chain row that applies or from its own pin. */
  const on = (steps: WorkflowStep[], pinned: boolean) => {
    mocks.hasApprovers.mockResolvedValue(true);
    if (!pinned) {
      mocks.findActiveForType.mockResolvedValue([row(steps)]);
      return (decisions: readonly DecidedEntry[] = []) => subject(decisions);
    }
    const pin: ApprovalChainPin = { workflowId: String(new Types.ObjectId()), steps };
    return (decisions: readonly DecidedEntry[] = []) => subject(decisions, pin);
  };

  /** A reader whose grants hold `key` at every level, and no other key. */
  const holds = (key: string) =>
    mocks.ownStepsOf.mockImplementation((_user: string, steps: readonly WorkflowStep[]) =>
      Promise.resolve(steps.flatMap((step, index) => (step.permissionKey === key ? [index] : []))),
    );

  it.each(WHERE)(
    'R9: %s, it is unstaffed whoever holds its key, so it is passed on the way to the staffed rung above it',
    async (_where, pinned) => {
      const request = on([rung('unit', OFF_TYPE), rung('organization')], pinned);
      expect(await approvalService.statusFor(request())).toBe('pending');
      // Staffing is not asked about the rung: no holder of its key could count.
      expect(mocks.hasApprovers).toHaveBeenCalledTimes(1);
      expect(mocks.hasApprovers).toHaveBeenCalledWith('leave.approve', 'organization', UNIT);

      // HR waits on the organization rung itself, with nothing below it to cover, and its approval
      // writes the rung below `skipped`: nobody stood on it, rather than somebody passed over.
      holds('leave.approve');
      expect(await approvalService.trailFor(request(), actor())).toMatchObject({
        currentStep: 1,
        viewerMayDecide: true,
        viewerStep: 1,
        viewerCovers: [],
      });
      const decided = await approvalService.decide(request(), actor(), APPROVE);
      expect(decided.entries.map((e) => [e.stepIndex, e.outcome, e.deciderUserId])).toEqual([
        [0, 'skipped', null],
        [1, 'approved', 'u-actor'],
      ]);
      expect(decided.status).toBe('approved');
    },
  );

  it.each(WHERE)(
    'R9: %s, a holder of its key does not stand on it, and an override within reach decides it',
    async (_where, pinned) => {
      const request = on([rung('unit', OFF_TYPE)], pinned);
      expect(await approvalService.statusFor(request())).toBe('unstaffed');

      // The reader is measured against the type's own rungs only, so the key's holder is on none.
      holds(OFF_TYPE);
      expect(await approvalService.trailFor(request(), actor())).toMatchObject({
        currentStep: 0,
        viewerMayDecide: false,
        viewerStep: null,
        viewerMayOverride: false,
      });
      expect(mocks.ownStepsOf).toHaveBeenLastCalledWith('u-actor', [], UNIT);
      expect(await refusalOf(approvalService.decide(request(), actor(), APPROVE))).toBe(
        'approvals.notYourStep',
      );

      // Reach is read by the rung's level, not its key: an override over the request's branch
      // reaches this `unit` rung, and one over another branch does not. Holding the key as well
      // makes no difference to either.
      expect(
        await refusalOf(approvalService.decide(request(), OTHER_BRANCH_OVERRIDE, APPROVE)),
      ).toBe('approvals.notYourStep');
      expect(await approvalService.trailFor(request(), BRANCH_OVERRIDE)).toMatchObject({
        viewerMayDecide: false,
        viewerMayOverride: true,
      });
      const overridden = await approvalService.decide(request(), BRANCH_OVERRIDE, APPROVE);
      expect(overridden.entries.map((e) => [e.stepIndex, e.outcome, e.overriddenWith])).toEqual([
        [0, 'approved', 'approval.override'],
      ]);
      expect(overridden.status).toBe('approved');
      expect(mocks.hasApprovers).not.toHaveBeenCalled();
    },
  );

  it.each(WHERE)(
    'R9: %s, a holder of its key does not decide it early over the staffed rung below, and no approval finishes the chain over it',
    async (_where, pinned) => {
      // A staffed chain, so the reader's own rungs alone decide what they may do: measured against
      // every rung, a holder of the other key would stand on rung 1, above the waiting rung, and
      // decide it early, covering the unit rung and approving the request.
      const request = on([rung('unit'), rung('organization', OFF_TYPE)], pinned);
      expect(await approvalService.statusFor(request())).toBe('pending');
      holds(OFF_TYPE);
      expect(await approvalService.trailFor(request(), actor())).toMatchObject({
        currentStep: 0,
        viewerMayDecide: false,
        viewerStep: null,
        viewerCovers: [],
      });
      expect(await refusalOf(approvalService.decide(request(), actor(), APPROVE))).toBe(
        'approvals.notYourStep',
      );

      // The unit rung's own holder decides it, and the chain then waits on the rung nobody can
      // stand on, rather than reading approved past it.
      holds('leave.approve');
      const decided = await approvalService.decide(request(), actor(), APPROVE);
      expect(decided.entries.map((e) => [e.stepIndex, e.outcome])).toEqual([[0, 'approved']]);
      expect(decided.status).toBe('unstaffed');
    },
  );
});

describe('saving a chain (setWorkflow)', () => {
  const input = (over: Partial<SetApprovalWorkflow> = {}): SetApprovalWorkflow => ({
    requestType: 'hr.leave',
    departmentCatalogId: null,
    branchId: null,
    steps: [rung('unit'), rung('organization')],
    isActive: true,
    basedOn: null,
    ...over,
  });

  const PLACE = { departmentCatalogId: String(CATALOG), branchId: String(BRANCH) };

  /** Refused 409 `STALE_DOCUMENT`, the one code every stale save meets. */
  const staleOf = async (pending: Promise<unknown>): Promise<void> => {
    const error = await pending.then(
      () => null,
      (thrown: unknown) => thrown,
    );
    expect(error).toBeInstanceOf(StaleDocumentError);
  };

  it.each([
    ['approvals.unknownRequestType', { requestType: 'hr.unknown' }],
    ['approvals.unknownPermissionKey', { steps: [rung('unit', 'nobody.declares')] }],
    ['approvals.duplicateStep', { steps: [rung('unit'), rung('unit')] }],
  ])('refuses %s and writes nothing', async (key, over: Partial<SetApprovalWorkflow>) => {
    expect(await refusalOf(approvalService.setWorkflow(input(over), actor()))).toBe(key);
    expect(mocks.findForPlace).not.toHaveBeenCalled();
    expect(mocks.record).not.toHaveBeenCalled();
  });

  it('R9: refuses a key its request type does not offer, whether the permission registry holds it or is empty', async () => {
    // `approval.configure` is registered and is not one of `hr.leave`'s keys. Before PX-1.6 the
    // registry was the only check, so it was taken, and with the registry empty any key was.
    mocks.findForPlace.mockResolvedValue(null);
    mocks.create.mockImplementation((doc: { steps: WorkflowStep[] }) =>
      Promise.resolve(row(doc.steps)),
    );
    for (const [registered, key] of [
      [['leave.approve', 'approval.configure'], 'approval.configure'],
      [[], 'approval.configure'],
      [[], 'nobody.declares'],
    ] as const) {
      mocks.registeredPermissionKeys.mockReturnValue([...registered]);
      const save = approvalService.setWorkflow(
        input({ steps: [rung('unit'), rung('organization', key)] }),
        actor(),
      );
      expect(await refusalOf(save), `${key}, ${String(registered.length)} registered`).toBe(
        'approvals.unknownPermissionKey',
      );
    }
    expect(mocks.findForPlace).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.record).not.toHaveBeenCalled();

    // The type's own key is taken with the registry empty, as it was.
    await approvalService.setWorkflow(input(), actor());
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it('R9: creates a place’s first chain for a draft that saw none there, and answers its version', async () => {
    mocks.findForPlace.mockResolvedValue(null);
    mocks.create.mockImplementation((doc: { steps: WorkflowStep[] }) =>
      Promise.resolve(row(doc.steps)),
    );
    const dto = await approvalService.setWorkflow(input(), actor());
    expect(mocks.create).toHaveBeenCalledWith(
      {
        requestType: 'hr.leave',
        departmentCatalogId: null,
        branchId: null,
        steps: [rung('unit'), rung('organization')],
        isActive: true,
      },
      { by: 'u-actor' },
    );
    expect(dto).toMatchObject({
      requestType: 'hr.leave',
      department: null,
      branch: null,
      version: 0,
    });
    expect(mocks.record).toHaveBeenCalledWith(
      expect.objectContaining({
        entityRef: { moduleId: 'platform', entityType: 'approvalWorkflow', entityId: dto.id },
        action: 'create',
      }),
    );
  });

  it('R9: edits the place’s chain in place under the version its draft started from, and answers the next one', async () => {
    const existing = row(LADDER, { departmentCatalogId: CATALOG, branchId: BRANCH, __v: 3 });
    mocks.findForPlace.mockResolvedValue(existing);
    mocks.updateById.mockResolvedValue({ ...existing, steps: [rung('organization')], __v: 4 });
    // Read in any state: a place deleted since is still named, or its chain, which no Unit can
    // match, would read as the one that serves everybody.
    mocks.departmentsNamed.mockResolvedValue([
      { _id: CATALOG, name: { ar: 'الحركة', en: 'Fleet' }, isDeleted: true },
    ]);
    mocks.branchesNamed.mockResolvedValue([{ _id: BRANCH, name: { ar: 'المركز', en: 'HQ' } }]);

    const dto = await approvalService.setWorkflow(
      input({
        ...PLACE,
        steps: [rung('organization')],
        basedOn: { id: String(existing._id), version: 3 },
      }),
      actor(),
    );
    expect(mocks.findForPlace).toHaveBeenCalledWith(
      'hr.leave',
      PLACE.departmentCatalogId,
      PLACE.branchId,
    );
    expect(mocks.updateById).toHaveBeenCalledWith(
      String(existing._id),
      { steps: [rung('organization')], isActive: true },
      { by: 'u-actor', version: 3 },
    );
    expect(dto).toMatchObject({
      id: String(existing._id),
      department: { id: String(CATALOG), name: { ar: 'الحركة', en: 'Fleet' } },
      branch: { id: String(BRANCH), name: { ar: 'المركز', en: 'HQ' } },
      version: 4,
    });
    expect(mocks.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'update' }));
  });

  it('R9: takes a basis naming the place’s row in upper-case hex, which is the same row', async () => {
    // `objectId()` accepts either case of hex, and the row's own id prints in lower case.
    const existing = row(LADDER, { _id: new Types.ObjectId('64b7f0c2a1d3e4f5a6b7c8d9'), __v: 2 });
    mocks.findForPlace.mockResolvedValue(existing);
    mocks.updateById.mockResolvedValue({ ...existing, __v: 3 });
    const dto = await approvalService.setWorkflow(
      input({ basedOn: { id: '64B7F0C2A1D3E4F5A6B7C8D9', version: 2 } }),
      actor(),
    );
    expect(mocks.updateById).toHaveBeenCalledWith(
      '64b7f0c2a1d3e4f5a6b7c8d9',
      { steps: [rung('unit'), rung('organization')], isActive: true },
      { by: 'u-actor', version: 2 },
    );
    expect(dto).toMatchObject({ id: '64b7f0c2a1d3e4f5a6b7c8d9', version: 3 });
  });

  it('R9: refuses as stale a draft whose basis is not the place’s row as it stands, and writes nothing', async () => {
    const existing = row(LADDER, { departmentCatalogId: CATALOG, branchId: BRANCH, __v: 2 });
    const cases: [string, ApprovalWorkflowDoc | null, SetApprovalWorkflow['basedOn']][] = [
      ['a basis where no chain is', null, { id: String(new Types.ObjectId()), version: 0 }],
      ['no basis over a chain', existing, null],
      ['an older version of the chain', existing, { id: String(existing._id), version: 1 }],
      // Deleted and written again at the place: the new row starts at version 0 as the old did,
      // and only its id tells the two apart.
      [
        'a chain deleted and written again at the place',
        row(LADDER, { departmentCatalogId: CATALOG, branchId: BRANCH, __v: 0 }),
        { id: String(new Types.ObjectId()), version: 0 },
      ],
    ];
    // Either write would succeed: what refuses the save is the basis alone.
    mocks.create.mockImplementation((doc: { steps: WorkflowStep[] }) =>
      Promise.resolve(row(doc.steps)),
    );
    mocks.updateById.mockImplementation((id: string) =>
      Promise.resolve(row(LADDER, { _id: new Types.ObjectId(id), __v: 3 })),
    );
    for (const [what, there, basedOn] of cases) {
      mocks.findForPlace.mockResolvedValue(there);
      await staleOf(approvalService.setWorkflow(input({ ...PLACE, basedOn }), actor()));
      expect(mocks.findForPlace, what).toHaveBeenLastCalledWith(
        'hr.leave',
        PLACE.departmentCatalogId,
        PLACE.branchId,
      );
    }
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.updateById).not.toHaveBeenCalled();
    expect(mocks.record).not.toHaveBeenCalled();
  });

  it('R9: answers as stale a first save that meets the unique index and an update whose row was deleted or saved after the lookup', async () => {
    // Another first save at the place got in between the lookup and the create.
    mocks.findForPlace.mockResolvedValue(null);
    mocks.create.mockRejectedValue(new ConflictError('E11000 duplicate key'));
    await staleOf(approvalService.setWorkflow(input(), actor()));

    // The row the draft started from was deleted, or saved again, between the lookup and the update.
    const existing = row(LADDER, { __v: 2 });
    mocks.findForPlace.mockResolvedValue(existing);
    const basedOn = { id: String(existing._id), version: 2 };
    for (const raced of [new NotFoundError(), new StaleDocumentError()]) {
      mocks.updateById.mockRejectedValueOnce(raced);
      await staleOf(approvalService.setWorkflow(input({ basedOn }), actor()));
    }
    expect(mocks.updateById).toHaveBeenLastCalledWith(String(existing._id), expect.any(Object), {
      by: 'u-actor',
      version: 2,
    });

    // Any other failure is not a stale draft, and is not answered as one.
    const lost = new Error('connection lost');
    mocks.updateById.mockRejectedValueOnce(lost);
    await expect(approvalService.setWorkflow(input({ basedOn }), actor())).rejects.toBe(lost);
    expect(mocks.record).not.toHaveBeenCalled();
  });
});

describe('the chain a type starts with (ensureChain)', () => {
  const steps = [rung('organization'), rung('organization', 'leave.approveFinal')];
  const written = () => row(steps, { requestType: 'marketing.contract' });

  it('is written for the whole company, and audited, while no chain of the type ever was', async () => {
    mocks.everWritten.mockResolvedValue(false);
    mocks.create.mockResolvedValue(written());
    await approvalService.ensureChain('marketing.contract', steps);
    expect(mocks.ensureCollection.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.create.mock.invocationCallOrder[0] ?? 0,
    );
    expect(mocks.create).toHaveBeenCalledExactlyOnceWith(
      {
        requestType: 'marketing.contract',
        departmentCatalogId: null,
        branchId: null,
        steps,
        isActive: true,
      },
      { by: null },
    );
    expect(auditedChanges()).toContainEqual({
      field: 'steps',
      old: null,
      new: 'leave.approve@organization → leave.approveFinal@organization',
    });
  });

  it('is left as an administrator made it, edited or deleted', async () => {
    mocks.everWritten.mockResolvedValue(true);
    await approvalService.ensureChain('marketing.contract', steps);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.record).not.toHaveBeenCalled();
  });

  it('is written by one of two processes that start together; any other failure is thrown', async () => {
    mocks.everWritten.mockResolvedValue(false);
    mocks.create.mockRejectedValueOnce(new ConflictError('E11000 duplicate key'));
    await approvalService.ensureChain('marketing.contract', steps);
    expect(mocks.record).not.toHaveBeenCalled();

    const lost = new Error('connection lost');
    mocks.create.mockRejectedValueOnce(lost);
    await expect(approvalService.ensureChain('marketing.contract', steps)).rejects.toBe(lost);
  });
});
