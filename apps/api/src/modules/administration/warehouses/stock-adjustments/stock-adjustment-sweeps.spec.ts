// The adjustments' daily sweep (P5 plan §11.2; P5.11a), over the platform mocked and its own adapter, pairs
// and notices as they are: a reminder to whom an adjustment waits on, once its wait began on an earlier
// Cairo date, less those its pairs keep off a decision, whoever wrote it and whoever sent it, and the
// round's deciders; the stuck notice when nobody is left; what it hands the engine, a store that names no
// department among them; one it cannot sweep failing the run once the rest are swept; and nothing written.
// What the four ends of a document are is `shared/approval-sweep.spec.ts`'s, and what the notification
// service does with a key it has seen the integration suite's.
import { readFileSync } from 'node:fs';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationStockAdjustmentDoc } from './stock-adjustment.model';

const mocks = vi.hoisted(() => ({
  after: vi.fn(),
  currentApprovers: vi.fn(),
  findDepartment: vi.fn(),
  notify: vi.fn(),
  holders: vi.fn(),
  record: vi.fn(),
  publish: vi.fn(),
  warn: vi.fn(),
  info: vi.fn(),
}));

vi.mock('./stock-adjustment.repository', () => ({
  // One method: a sweep that wrote would call another, which is not there.
  administrationStockAdjustmentRepository: { pendingApprovalAfter: mocks.after },
}));
vi.mock('../../../../platform/approvals', () => ({
  registerApprovalRequestType: vi.fn(),
  approvalService: { currentApprovers: mocks.currentApprovers },
  readApprovalPin: (doc: { approvalWorkflowId: unknown; approvalChainShape: unknown[] }) => ({
    workflowId: String(doc.approvalWorkflowId),
    steps: doc.approvalChainShape,
  }),
}));
vi.mock('../../../../platform/organization', () => ({
  departmentRepository: { findById: mocks.findDepartment },
}));
vi.mock('../../../../platform/notifications', () => ({
  notificationsService: { notify: mocks.notify },
}));
vi.mock('../../../../platform/rbac', () => ({
  rbacService: { listUserIdsWithPermission: mocks.holders },
}));
vi.mock('../../../../platform/audit', () => ({ auditService: { record: mocks.record } }));
vi.mock('../../../../platform/realtime', () => ({ publishAuditedChange: mocks.publish }));
vi.mock('../../../../infrastructure/logging/logger', () => ({
  logger: { warn: mocks.warn, info: mocks.info, error: vi.fn(), debug: vi.fn() },
}));

const { stockAdjustmentSweeps } = await import('./stock-adjustment-sweeps');

const BRANCH = new Types.ObjectId('64a0000000000000000000b1');
const COPY = new Types.ObjectId('64a0000000000000000000d1');
const CATALOG = new Types.ObjectId('64a0000000000000000000c1');
const WORKFLOW = '64a0000000000000000000f9';
const WRITER = '64a0000000000000000000a1';
const SUBMITTER = '64a0000000000000000000a2';
const APPROVER = '64a0000000000000000000a4';
const SECOND = '64a0000000000000000000a5';
const TYPE = 'administration.stockAdjustment';
const RUNG = {
  permissionKey: 'administrationStockAdjustment.approve',
  level: 'organization' as const,
  label: null,
};

/** 08:00 in Cairo on 2026-12-24 (UTC+2 in December): the run's one instant. */
const NOW = new Date('2026-12-24T06:00:00.000Z');
const TODAY = '2026-12-24';
const REMINDER = 'administration.stockAdjustment.reminder';
const STUCK = 'administration.stockAdjustment.stuck';

let serial = 0;
/** An adjustment waiting on its chain since the 20th, unless a case says when. */
const waiting = (
  over: Partial<Record<keyof AdministrationStockAdjustmentDoc, unknown>> = {},
): AdministrationStockAdjustmentDoc => {
  serial += 1;
  return {
    _id: new Types.ObjectId((0x1000 + serial).toString(16).padStart(24, '0')),
    number: `ADJ-2026-${String(serial).padStart(6, '0')}`,
    status: 'pendingApproval',
    branchId: BRANCH,
    departmentId: COPY,
    createdBy: new Types.ObjectId(WRITER),
    submittedBy: new Types.ObjectId(SUBMITTER),
    submittedAt: new Date('2026-12-20T08:00:00.000Z'),
    approvalRequestType: TYPE,
    approvalWorkflowId: new Types.ObjectId(WORKFLOW),
    approvalChainShape: [RUNG, RUNG],
    approvalSteps: [],
    ...over,
  } as unknown as AdministrationStockAdjustmentDoc;
};
/** The round's first rung, settled by `by` at `at`. */
const settled = (by: string, at: string) => ({
  approvalSteps: [
    {
      stepIndex: 0,
      outcome: 'approved',
      deciderUserId: new Types.ObjectId(by),
      decidedAt: new Date(at),
      comment: null,
      overriddenWith: null,
    },
  ],
});
const pageOf = (...docs: AdministrationStockAdjustmentDoc[]) => mocks.after.mockResolvedValue(docs);

const sent = () =>
  mocks.notify.mock.calls.map((call) => {
    const [input, options] = call as [
      { template: string; to: { userIds: string[] } },
      { idempotencyKey: string },
    ];
    return { template: input.template, to: input.to.userIds, key: options.idempotencyKey };
  });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.findDepartment.mockResolvedValue({ _id: COPY, branchId: BRANCH, catalogId: CATALOG });
  mocks.currentApprovers.mockResolvedValue([WRITER, APPROVER, SUBMITTER, SECOND]);
  mocks.notify.mockResolvedValue([]);
  mocks.holders.mockResolvedValue([WRITER, SECOND, SUBMITTER]);
});

describe('a run', () => {
  it('reminds whom an adjustment waits on once its wait has crossed a Cairo day, never whoever wrote it, whoever sent it or a decider of the round', async () => {
    const yesterday = waiting({ submittedAt: new Date('2026-12-23T21:59:59.000Z') });
    const today = waiting({ submittedAt: new Date('2026-12-23T22:00:00.000Z') });
    const movedOnToday = waiting(settled(SECOND, '2026-12-24T05:00:00.000Z'));
    const movedOnBefore = waiting(settled(SECOND, '2026-12-23T10:00:00.000Z'));
    pageOf(yesterday, today, movedOnToday, movedOnBefore);

    await stockAdjustmentSweeps.run(NOW);

    expect(sent()).toEqual([
      {
        template: REMINDER,
        to: [APPROVER, SECOND],
        key: `${REMINDER}:${String(yesterday._id)}:0:${TODAY}`,
      },
      {
        template: REMINDER,
        to: [APPROVER],
        key: `${REMINDER}:${String(movedOnBefore._id)}:1:${TODAY}`,
      },
    ]);
    // Its own type and Unit, and the chain pinned at its submission.
    expect(mocks.currentApprovers).toHaveBeenNthCalledWith(1, {
      requestType: TYPE,
      unit: {
        branchId: String(BRANCH),
        departmentId: String(COPY),
        departmentCatalogId: String(CATALOG),
      },
      decisions: [],
      pin: { workflowId: WORKFLOW, steps: [RUNG, RUNG] },
    });
    expect(mocks.info).toHaveBeenCalledWith(
      {
        module: 'administration',
        swept: 4,
        reminded: 2,
        stuck: 0,
        notDue: 2,
        copyMoved: 0,
        failed: 0,
      },
      'the stock-adjustment sweep is done',
    );
  });

  it('reminds of one whose store names no department, in its branch: it has lost none', async () => {
    const [plain, other] = [waiting({ departmentId: null }), waiting()];
    pageOf(plain, other);
    await stockAdjustmentSweeps.run(NOW);
    expect(
      mocks.currentApprovers.mock.calls.map(([asked]) => (asked as { unit: unknown }).unit),
    ).toEqual([
      { branchId: String(BRANCH), departmentId: null, departmentCatalogId: null },
      expect.objectContaining({ departmentId: String(COPY) }),
    ]);
    expect(sent().map(({ key }) => key.split(':')[1])).toEqual([
      String(plain._id),
      String(other._id),
    ]);
    // The directory is asked of the one that names a department alone.
    expect(mocks.findDepartment.mock.calls).toEqual([[String(COPY)]]);
  });

  it('reports one that nobody can decide, whatever day its wait began: a rung held by its writer alone is nobody', async () => {
    const stuck = waiting({ submittedAt: new Date('2026-12-24T05:00:00.000Z') });
    pageOf(stuck);
    mocks.currentApprovers.mockResolvedValue([WRITER]);

    await stockAdjustmentSweeps.run(NOW);

    expect(sent()).toEqual([
      // The override's holders who may open it, less whoever wrote it and whoever sent it.
      { template: STUCK, to: [SECOND], key: `${STUCK}:${String(stuck._id)}:0:${TODAY}` },
    ]);
  });

  it('passes over one whose department left its branch, and says so: no act on it goes through', async () => {
    const moved = waiting();
    pageOf(moved);
    mocks.findDepartment.mockResolvedValue({
      _id: COPY,
      branchId: new Types.ObjectId('64a0000000000000000000b2'),
      catalogId: null,
    });
    await stockAdjustmentSweeps.run(NOW);
    expect(mocks.notify).not.toHaveBeenCalled();
    expect(mocks.warn.mock.calls).toEqual([
      [
        { module: 'administration', stockAdjustmentId: String(moved._id) },
        'the department of a waiting stock adjustment no longer lies in its branch',
      ],
    ]);
    expect(mocks.info).toHaveBeenCalledWith(
      expect.objectContaining({ swept: 1, copyMoved: 1, stuck: 0 }),
      expect.any(String),
    );
  });

  it('sweeps the rest when one fails, its send or the read of who to tell, and then fails, for the scheduler to retry', async () => {
    const [unsent, unread, told] = [waiting(), waiting(), waiting()];
    pageOf(unsent, unread, told);
    mocks.notify.mockRejectedValueOnce(new Error('notifications unavailable'));
    mocks.currentApprovers
      .mockResolvedValueOnce([APPROVER])
      .mockRejectedValueOnce(new Error('engine unavailable'));

    await expect(stockAdjustmentSweeps.run(NOW)).rejects.toThrow(
      'the stock-adjustment sweep could not sweep 2 adjustment(s)',
    );

    expect(sent().map(({ key }) => key.split(':')[1])).toEqual([
      String(unsent._id),
      String(told._id),
    ]);
    for (const { _id } of [unsent, unread]) {
      expect(mocks.warn).toHaveBeenCalledWith(
        expect.objectContaining({ stockAdjustmentId: String(_id) }),
        expect.any(String),
      );
    }
  });

  it('writes nothing: it only notifies', async () => {
    pageOf(waiting());
    await stockAdjustmentSweeps.run(NOW);
    expect(mocks.notify).toHaveBeenCalledOnce();
    expect(mocks.record).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();

    // And by source: one call of the repository, the page's read, and no audit reached for.
    const source = readFileSync(new URL('stock-adjustment-sweeps.ts', import.meta.url), 'utf8');
    expect([...source.matchAll(/repository\.(\w+)\(/g)].map(([, name]) => name)).toEqual([
      'pendingApprovalAfter',
    ]);
    expect(source).not.toMatch(/stock-adjustment-audit|platform\/audit|unitOfWork/);
  });
});

it('reads the adjustments waiting on a chain, and no others', () => {
  const source = readFileSync(new URL('stock-adjustment.repository.ts', import.meta.url), 'utf8');
  expect(source).toContain('awaitingDecision = statusesWhere(ADJ_APPROVAL_PENDING)');
});
