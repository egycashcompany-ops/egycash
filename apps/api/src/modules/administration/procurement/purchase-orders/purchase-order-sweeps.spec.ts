// The orders' daily sweep (P4 plan §11.2; P4.8), over the platform mocked and its own adapter, pairs and
// notices as they are: a reminder to whom the order waits on, once its wait began on an earlier Cairo
// date, less those its pairs keep off a decision — its buyer and submitter, the round's deciders and
// whoever chose its offer; the stuck notice when nobody is left; what it hands the engine, its band's
// request type and the chain pinned at submission; one it cannot sweep failing the run once the rest are
// swept; and nothing written. The paging is the shared read's (`purchase-request-sweeps.spec.ts`), and
// what the notification service does with a key it has seen, the integration suite's.
import { readFileSync } from 'node:fs';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationPurchaseOrderDoc } from './purchase-order.model';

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

vi.mock('./purchase-order.repository', () => ({
  // One method: a sweep that wrote would call another, which is not there.
  administrationPurchaseOrderRepository: { pendingApprovalAfter: mocks.after },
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
// Each index loads its whole feature; the order's audit file asks one signal of each.
vi.mock('../purchase-requests/index', () => ({ signalPurchaseRequest: vi.fn() }));
vi.mock('../rfqs/index', () => ({ signalRfq: vi.fn() }));
vi.mock('../../../../platform/audit', () => ({ auditService: { record: mocks.record } }));
vi.mock('../../../../platform/realtime', () => ({ publishAuditedChange: mocks.publish }));
vi.mock('../../../../infrastructure/logging/logger', () => ({
  logger: { warn: mocks.warn, info: mocks.info, error: vi.fn(), debug: vi.fn() },
}));

const { purchaseOrderSweeps } = await import('./purchase-order-sweeps');

const BRANCH = new Types.ObjectId('64a0000000000000000000b1');
const COPY = new Types.ObjectId('64a0000000000000000000d1');
const WORKFLOW = '64a0000000000000000000f9';
const BUYER = '64a0000000000000000000a1';
const SUBMITTER = '64a0000000000000000000a2';
const AWARDER = '64a0000000000000000000a3';
const APPROVER = '64a0000000000000000000a4';
const SECOND = '64a0000000000000000000a5';
const TYPE = 'administration.purchaseOrder.2';
const RUNG = {
  permissionKey: 'administrationPurchaseOrder.approve',
  level: 'organization' as const,
  label: null,
};

/** 08:00 in Cairo on 2026-12-24 (UTC+2 in December): the run's one instant. */
const NOW = new Date('2026-12-24T06:00:00.000Z');
const TODAY = '2026-12-24';
const REMINDER = 'administration.purchaseOrder.reminder';
const STUCK = 'administration.purchaseOrder.stuck';

let serial = 0;
/** An order waiting on its chain since the 20th, unless a case says when. */
const waiting = (
  over: Partial<Record<keyof AdministrationPurchaseOrderDoc, unknown>> = {},
): AdministrationPurchaseOrderDoc => {
  serial += 1;
  return {
    _id: new Types.ObjectId((0x1000 + serial).toString(16).padStart(24, '0')),
    number: `PO-2026-${String(serial).padStart(6, '0')}`,
    status: 'pendingApproval',
    branchId: BRANCH,
    departmentId: COPY,
    createdBy: new Types.ObjectId(BUYER),
    submittedBy: new Types.ObjectId(SUBMITTER),
    awardedByUserId: new Types.ObjectId(AWARDER),
    submittedAt: new Date('2026-12-20T08:00:00.000Z'),
    approvalRequestType: TYPE,
    approvalWorkflowId: new Types.ObjectId(WORKFLOW),
    approvalChainShape: [RUNG, RUNG],
    approvalSteps: [],
    ...over,
  } as unknown as AdministrationPurchaseOrderDoc;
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
const pageOf = (...docs: AdministrationPurchaseOrderDoc[]) => mocks.after.mockResolvedValue(docs);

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
  mocks.findDepartment.mockResolvedValue({ _id: COPY, branchId: BRANCH, catalogId: null });
  mocks.currentApprovers.mockResolvedValue([BUYER, APPROVER, SUBMITTER, SECOND, AWARDER]);
  mocks.notify.mockResolvedValue([]);
  mocks.holders.mockResolvedValue([BUYER, SECOND, AWARDER]);
});

describe('a run', () => {
  it('reminds whom the order waits on once its wait has crossed a Cairo day, never its buyer, its submitter, its awarder or a decider of the round', async () => {
    const yesterday = waiting({ submittedAt: new Date('2026-12-23T21:59:59.000Z') });
    const today = waiting({ submittedAt: new Date('2026-12-23T22:00:00.000Z') });
    const movedOnToday = waiting(settled(SECOND, '2026-12-24T05:00:00.000Z'));
    const movedOnBefore = waiting(settled(SECOND, '2026-12-23T10:00:00.000Z'));
    pageOf(yesterday, today, movedOnToday, movedOnBefore);

    await purchaseOrderSweeps.run(NOW);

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
    // Its own band's type and Unit, and the chain pinned at its submission.
    expect(mocks.currentApprovers).toHaveBeenNthCalledWith(1, {
      requestType: TYPE,
      unit: { branchId: String(BRANCH), departmentId: String(COPY), departmentCatalogId: null },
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
      'the purchase-order sweep is done',
    );
  });

  it('reports an order nobody can decide, whatever day its wait began: a rung held by its buyer and awarder alone is nobody', async () => {
    const stuck = waiting({ submittedAt: new Date('2026-12-24T05:00:00.000Z') });
    pageOf(stuck);
    mocks.currentApprovers.mockResolvedValue([BUYER, AWARDER]);

    await purchaseOrderSweeps.run(NOW);

    expect(sent()).toEqual([
      // The override's holders who may open it, less its buyer and its awarder.
      { template: STUCK, to: [SECOND], key: `${STUCK}:${String(stuck._id)}:0:${TODAY}` },
    ]);
  });

  it('passes over an order whose department left its branch, and says so: no act on it goes through', async () => {
    const moved = waiting();
    pageOf(moved);
    mocks.findDepartment.mockResolvedValue({
      _id: COPY,
      branchId: new Types.ObjectId('64a0000000000000000000b2'),
      catalogId: null,
    });
    await purchaseOrderSweeps.run(NOW);
    expect(mocks.notify).not.toHaveBeenCalled();
    expect(mocks.warn).toHaveBeenCalledWith(
      { module: 'administration', purchaseOrderId: String(moved._id) },
      expect.any(String),
    );
    expect(mocks.info).toHaveBeenCalledWith(
      expect.objectContaining({ swept: 1, copyMoved: 1, stuck: 0 }),
      expect.any(String),
    );
  });

  it('sweeps the rest when one fails — its send, or the read of who to tell — and then fails, for the scheduler to retry', async () => {
    const unsent = waiting();
    const unread = waiting();
    const told = waiting();
    pageOf(unsent, unread, told);
    mocks.notify.mockRejectedValueOnce(new Error('notifications unavailable'));
    mocks.currentApprovers
      .mockResolvedValueOnce([APPROVER])
      .mockRejectedValueOnce(new Error('engine unavailable'));

    await expect(purchaseOrderSweeps.run(NOW)).rejects.toThrow(/could not sweep 2 order\(s\)/);

    expect(sent().map(({ key }) => key.split(':')[1])).toEqual([
      String(unsent._id),
      String(told._id),
    ]);
    for (const { _id } of [unsent, unread]) {
      expect(mocks.warn).toHaveBeenCalledWith(
        expect.objectContaining({ purchaseOrderId: String(_id) }),
        expect.any(String),
      );
    }
  });

  it('writes nothing: it only notifies', async () => {
    pageOf(waiting());
    await purchaseOrderSweeps.run(NOW);
    expect(mocks.notify).toHaveBeenCalledOnce();
    expect(mocks.record).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();
  });
});

it('reads the orders waiting on a chain, and no others', () => {
  const source = readFileSync(new URL('purchase-order.repository.ts', import.meta.url), 'utf8');
  expect(source).toContain('awaitingDecision = statusesWhere(PO_APPROVAL_PENDING)');
});
