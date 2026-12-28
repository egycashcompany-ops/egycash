// The orders' daily sweeps, over the platform mocked and their own adapter, pairs and notices as they are.
//
// The one of those waiting on their chains (P4 plan §11.2; P4.8): a reminder to whom the order waits on,
// once its wait began on an earlier Cairo date, less those its pairs keep off a decision — its buyer and
// submitter, the round's deciders and whoever chose its offer; the stuck notice when nobody is left; what
// it hands the engine, its band's request type and the chain pinned at submission; one it cannot sweep
// failing the run once the rest are swept; and nothing written. The paging is the shared read's
// (`purchase-request-sweeps.spec.ts`), and what the notification service does with a key it has seen, the
// integration suite's.
//
// And the one of the late deliveries (P5 plan §11.2; P5.11b), which no manifest runs yet
// (`administration.module.spec.ts`): which orders are late, and from which Cairo day; its buyer told, and the
// branches of what is still to come; what its second read passes over; its two sends, each tried whatever
// became of the other; its cursor and its counts; and nothing written.
import { readFileSync } from 'node:fs';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationPurchaseOrderDoc } from './purchase-order.model';

const mocks = vi.hoisted(() => ({
  after: vi.fn(),
  datedAfter: vi.fn(),
  findById: vi.fn(),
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
  LATE_ORDER_PAGE: 100,
  // Its reads alone: a sweep that wrote would call another method, which is not there.
  administrationPurchaseOrderRepository: {
    pendingApprovalAfter: mocks.after,
    datedAfter: mocks.datedAfter,
    findById: mocks.findById,
  },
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
// Each index loads its whole feature; the order's audit file asks one signal of each, and its notices two
// tellings that no sweep sends.
vi.mock('../purchase-requests/index', () => ({
  signalPurchaseRequest: vi.fn(),
  notifyDeliveryEnded: vi.fn(),
  notifyGoodsReceived: vi.fn(),
}));
vi.mock('../rfqs/index', () => ({ signalRfq: vi.fn() }));
// The orders' rules place a deputy by it, which no sweep asks.
vi.mock('../../people/index', () => ({ placementRefusal: vi.fn() }));
vi.mock('../../../../platform/audit', () => ({ auditService: { record: mocks.record } }));
vi.mock('../../../../platform/realtime', () => ({ publishAuditedChange: mocks.publish }));
vi.mock('../../../../infrastructure/logging/logger', () => ({
  logger: { warn: mocks.warn, info: mocks.info, error: vi.fn(), debug: vi.fn() },
}));

const { deliveryLate, lateDeliverySweeps, purchaseOrderSweeps } =
  await import('./purchase-order-sweeps');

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

describe('a run over the orders waiting on their chains', () => {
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

describe('when a delivery is late (P5 plan §11.2; P5Q-5)', () => {
  it.each([
    // A date is kept at the UTC midnight it begins.
    ['2026-12-23', '2026-12-24', true],
    ['2026-12-24', '2026-12-24', false],
    ['2026-12-25', '2026-12-24', false],
    ['2026-11-01', '2026-12-24', true],
  ])('one due on %s is late on %s: %s', (due, today, late) => {
    expect(deliveryLate({ expectedDeliveryAt: new Date(`${due}T00:00:00.000Z`) }, today)).toBe(
      late,
    );
  });

  it('one with no date never is', () => {
    expect(deliveryLate({ expectedDeliveryAt: null }, '2026-12-24')).toBe(false);
  });
});

describe('a run over the late deliveries (P5 plan §11.2; P5.11b)', () => {
  const [CAIRO, GIZA] = ['64a0000000000000000000b1', '64a0000000000000000000b2'];
  const LATE = 'administration.purchaseOrder.deliveryLate';
  const DUE = 'administration.deliveryDue.late';
  const day = (date: string) => new Date(`${date}T00:00:00.000Z`);
  /** A line of ten, all of it to come to Cairo's store unless a case says otherwise. */
  const line = (over: object = {}) => ({
    qty: 10,
    receivedQty: 0,
    cancelledQty: 0,
    deliveryBranchId: new Types.ObjectId(CAIRO),
    ...over,
  });
  /** An issued order that was due the day before this run's. */
  const issued = (over: object = {}): AdministrationPurchaseOrderDoc => ({
    ...waiting(),
    status: 'issued',
    expectedDeliveryAt: day('2026-12-23'),
    lines: [line()] as unknown as AdministrationPurchaseOrderDoc['lines'],
    ...over,
  });
  /** What both reads answer: the page, as it was read, and each order as `now` has it. */
  const storeOf = (docs: AdministrationPurchaseOrderDoc[], now: object = {}): void => {
    mocks.datedAfter.mockResolvedValue(docs);
    mocks.findById.mockImplementation(async (id: string) => {
      const found = docs.find((doc) => String(doc._id) === id);
      return found === undefined ? null : { ...found, ...now };
    });
  };
  const told = () =>
    mocks.notify.mock.calls.map((call) => {
      const [input, options] = call as [
        { template: string; to: { userIds?: string[]; branchId?: string } },
        { idempotencyKey: string },
      ];
      return [input.template, input.to.userIds ?? input.to.branchId, options.idempotencyKey];
    });
  const toldOf = (doc: AdministrationPurchaseOrderDoc, ...branches: string[]) => [
    [LATE, [BUYER], `${LATE}:${String(doc._id)}:2026-12-23`],
    ...branches.map((branch) => [DUE, branch, `${DUE}:${String(doc._id)}:2026-12-23`]),
  ];
  const counted = (counts: object) =>
    expect(mocks.info).toHaveBeenLastCalledWith(
      { module: 'administration', late: 0, notDue: 0, movedOn: 0, failed: 0, ...counts },
      'the late-delivery sweep is done',
    );

  it('tells the buyer, and the branch of each store that something is still to come to, once a branch', async () => {
    const late = issued({
      lines: [
        line(),
        // Of a second line to the same store, a part came; and all of the third, and none ever will of the
        // fourth, so neither of their stores waits for anything.
        line({ receivedQty: 4 }),
        line({ receivedQty: 10, deliveryBranchId: new Types.ObjectId(GIZA) }),
        line({ receivedQty: 3, cancelledQty: 7, deliveryBranchId: new Types.ObjectId(GIZA) }),
        // And one written before a line kept its store's branch.
        line({ deliveryBranchId: null }),
      ],
    });
    const both = issued({
      lines: [line(), line({ deliveryBranchId: new Types.ObjectId(GIZA) })],
    });
    const today = issued({ expectedDeliveryAt: day(TODAY) });
    storeOf([late, both, today]);
    await lateDeliverySweeps.run(NOW);
    expect(told()).toEqual([...toldOf(late, CAIRO), ...toldOf(both, CAIRO, GIZA)]);
    // Only a late one is read a second time.
    expect(mocks.findById.mock.calls).toEqual([[String(late._id)], [String(both._id)]]);
    counted({ swept: 3, late: 2, notDue: 1 });
  });

  it.each([
    // The day turns at Cairo's midnight: 22:00 UTC in winter, 21:00 in summer.
    ['2026-12-23', 'that morning', '2026-12-23T06:00:00.000Z', false],
    ['2026-12-23', 'at 23:59 of that day', '2026-12-23T21:59:00.000Z', false],
    ['2026-12-23', 'at 00:01 of the next', '2026-12-23T22:01:00.000Z', true],
    ['2026-07-14', 'at 23:59 of that day', '2026-07-14T20:59:00.000Z', false],
    ['2026-07-14', 'at 00:01 of the next', '2026-07-14T21:01:00.000Z', true],
    ['2026-12-23', 'the next morning', '2026-12-24T06:00:00.000Z', true],
    ['2026-12-23', 'a week after', '2026-12-30T06:00:00.000Z', true],
  ])('of one due on %s, run %s in Cairo, %s: late %s', async (due, _, at, late) => {
    storeOf([issued({ expectedDeliveryAt: day(due) })]);
    await lateDeliverySweeps.run(new Date(at));
    expect(mocks.notify).toHaveBeenCalledTimes(late ? 2 : 0);
    counted({ swept: 1, ...(late ? { late: 1 } : { notDue: 1 }) });
  });

  it('tells the buyer alone where all that is to come goes to a store whose branch no line kept', async () => {
    const doc = issued({ lines: [line({ deliveryBranchId: null })] });
    storeOf([doc]);
    await lateDeliverySweeps.run(NOW);
    expect(told()).toEqual(toldOf(doc));
    counted({ swept: 1, late: 1 });
  });

  it('tells of an order as it stands by then, not as its page read it: its stores, and its date', async () => {
    const giza = { deliveryBranchId: new Types.ObjectId(GIZA) };
    const doc = issued({ lines: [line(), line(giza)] });
    storeOf([doc], {
      expectedDeliveryAt: day('2026-12-22'),
      lines: [line({ receivedQty: 10 }), line({ ...giza, receivedQty: 9 })],
    });
    await lateDeliverySweeps.run(NOW);
    expect(told()).toEqual([
      [LATE, [BUYER], `${LATE}:${String(doc._id)}:2026-12-22`],
      [DUE, GIZA, `${DUE}:${String(doc._id)}:2026-12-22`],
    ]);
  });

  it('names no day of the run in its keys, so a rerun, a later morning and a missed one come to one notice each; another date is told of again', async () => {
    const late = issued();
    storeOf([late]);
    for (const at of [NOW, '2026-12-24T21:59:00Z', '2026-12-25T06:00:00Z', '2027-01-04T06:00:00Z'])
      await lateDeliverySweeps.run(new Date(at));
    expect(new Set(told().map(([, , key]) => key))).toEqual(
      new Set(toldOf(late, CAIRO).map(([, , key]) => key)),
    );
    expect(mocks.notify).toHaveBeenCalledTimes(8);
    mocks.notify.mockClear();
    storeOf([{ ...late, expectedDeliveryAt: day('2027-01-02') }]);
    await lateDeliverySweeps.run(new Date('2027-01-04T06:00:00Z'));
    expect(told().map(([, , key]) => key)).toEqual(
      [LATE, DUE].map((template) => `${template}:${String(late._id)}:2027-01-02`),
    );
  });

  it.each([
    ['was ended', { status: 'closed' }],
    ['was cancelled', { status: 'cancelled' }],
    ['came in full', { lines: [line({ receivedQty: 10 })] }],
    [
      'came in part, and the rest was cancelled',
      { lines: [line({ receivedQty: 4, cancelledQty: 6 })] },
    ],
    ['is to come later', { expectedDeliveryAt: day('2026-12-30') }],
    ['is to come on no date', { expectedDeliveryAt: null }],
  ])('one that %s since its page was read tells nobody', async (_, now) => {
    storeOf([issued()], now);
    await lateDeliverySweeps.run(NOW);
    expect(mocks.notify).not.toHaveBeenCalled();
    counted({ swept: 1, movedOn: 1 });
  });

  it('one no longer on file by then tells nobody either', async () => {
    storeOf([issued()]);
    mocks.findById.mockResolvedValue(null);
    await lateDeliverySweeps.run(NOW);
    expect(mocks.notify).not.toHaveBeenCalled();
    counted({ swept: 1, movedOn: 1 });
  });

  it.each([
    ['its buyer’s', LATE],
    ['its keepers’', DUE],
  ])(
    'one of whose notices, %s, cannot be sent has the other sent, the rest are told, and the run fails, for the scheduler to retry',
    async (_, broken) => {
      const [failing, after] = [issued(), issued()];
      storeOf([failing, after]);
      mocks.notify.mockImplementation(
        async ({ template, entityRef }: { template: string; entityRef: { entityId: string } }) => {
          if (template === broken && entityRef.entityId === String(failing._id)) {
            throw new Error('the template is switched off');
          }
          return [];
        },
      );
      await expect(lateDeliverySweeps.run(NOW)).rejects.toThrow(
        'the late-delivery sweep could not sweep 1 order(s)',
      );
      expect(told()).toEqual([...toldOf(failing, CAIRO), ...toldOf(after, CAIRO)]);
      expect(mocks.warn).toHaveBeenCalledWith(
        {
          module: 'administration',
          purchaseOrderId: String(failing._id),
          err: new Error('the template is switched off'),
        },
        'the late-delivery sweep could not sweep one order',
      );
      counted({ swept: 2, late: 1, failed: 1 });
    },
  );

  it('waits for the other of the two before it goes on, though one has failed', async () => {
    const [failing, after] = [issued(), issued()];
    storeOf([failing, after]);
    const turns: string[] = [];
    mocks.notify.mockImplementation(
      async ({ template, entityRef }: { template: string; entityRef: { entityId: string } }) => {
        const of = entityRef.entityId === String(failing._id) ? 'the first' : 'the next';
        if (template === LATE && of === 'the first') throw new Error('notifications unavailable');
        // Slow enough for the next order's to come before it, were it not waited for.
        if (of === 'the first') await new Promise((turn) => setTimeout(turn, 50));
        turns.push(`${of}, ${template}`);
        return [];
      },
    );
    await expect(lateDeliverySweeps.run(NOW)).rejects.toThrow('could not sweep 1 order(s)');
    expect(turns).toEqual([`the first, ${DUE}`, `the next, ${LATE}`, `the next, ${DUE}`]);
  });

  it('reads on from the last order of a full page', async () => {
    const orders = Array.from({ length: 101 }, () => issued({ expectedDeliveryAt: day(TODAY) }));
    mocks.datedAfter.mockImplementation(async (lastId: Types.ObjectId | null) =>
      lastId === null ? orders.slice(0, 100) : orders.slice(100),
    );
    await lateDeliverySweeps.run(NOW);
    expect(mocks.datedAfter.mock.calls).toEqual([[null], [orders[99]?._id]]);
    counted({ swept: 101, notDue: 101 });
  });

  it('writes nothing: it only notifies', async () => {
    storeOf([issued()]);
    await lateDeliverySweeps.run(NOW);
    expect(mocks.notify).toHaveBeenCalledTimes(2);
    expect(mocks.record).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();
  });
});
