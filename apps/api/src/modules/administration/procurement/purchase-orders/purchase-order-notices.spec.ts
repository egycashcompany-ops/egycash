// Who a purchase order tells, and what it says (P4 plan §11.1; P4.8): each notice's template, audience,
// one variable and record, whole; nothing told of an order never numbered, or to nobody; every act's
// send swallowed when anything of it fails, so the act it follows stands, while the daily sweeps' throw,
// for their run to fail. And of a delivery (P5 plan §11.1; P5.11b): its buyer and its stores' keepers once
// it is late, under a key that names its date and neither the run's day nor a branch, and which requests a
// posting has something to tell of. The platform is mocked: who holds a key at a scope is the integration
// suite's.
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationPurchaseOrderDoc } from './purchase-order.model';

const mocks = vi.hoisted(() => ({
  notify: vi.fn(),
  holders: vi.fn(),
  goodsReceived: vi.fn(),
  deliveryEnded: vi.fn(),
}));
vi.mock('../../../../platform/notifications', () => ({
  notificationsService: { notify: mocks.notify },
}));
vi.mock('../../../../platform/rbac', () => ({
  rbacService: { listUserIdsWithPermission: mocks.holders },
}));
// Each index loads its whole feature; the order's audit file asks one signal of each.
vi.mock('../purchase-requests/index', () => ({
  signalPurchaseRequest: vi.fn(),
  notifyGoodsReceived: mocks.goodsReceived,
  notifyDeliveryEnded: mocks.deliveryEnded,
}));
vi.mock('../rfqs/index', () => ({ signalRfq: vi.fn() }));
vi.mock('../../../../platform/audit', () => ({ auditService: { record: vi.fn() } }));
vi.mock('../../../../platform/realtime', () => ({ publishAuditedChange: vi.fn() }));
// The readers' rule sits beside the branches a screen is offered, and beside what a posting waits for,
// neither of which these ask anything of.
vi.mock('../../../../platform/organization', () => ({ branchService: {} }));
vi.mock('./purchase-order.repository', () => ({ administrationPurchaseOrderRepository: {} }));

const {
  notifyApproved,
  notifyAwaitingDecision,
  notifyCancelled,
  notifyRejected,
  notifyRequestersGivenBack,
  notifyRequestersReceived,
  notifyReturned,
  notifyStuck,
  sendDeliveryDueLate,
  sendDeliveryLate,
  sendReminder,
  sendStuck,
} = await import('./purchase-order-notices');

const ORDER = '64a0000000000000000000f9';
const BUYER = '64a0000000000000000000a1';
const SUBMITTER = '64a0000000000000000000a2';
const AWARDER = '64a0000000000000000000a3';
const ISSUER = '64a0000000000000000000a4';
const DECIDER = '64a0000000000000000000a5';
const BRANCH = '64a0000000000000000000b1';
const OTHER_BRANCH = '64a0000000000000000000b2';
const NUMBER = 'PO-2026-000001';
const APPROVE = 'administrationPurchaseOrder.approve';

const id = (value: string): Types.ObjectId => new Types.ObjectId(value);
const rung = (level: 'branch' | 'organization') => ({ permissionKey: APPROVE, level, label: null });

/** An order with what a notice must leave out: a supplier, a line and what it comes to. */
const order = (
  over: Partial<Record<keyof AdministrationPurchaseOrderDoc, unknown>> = {},
): AdministrationPurchaseOrderDoc =>
  ({
    _id: id(ORDER),
    number: NUMBER,
    branchId: id(BRANCH),
    supplier: { code: 'SUP-00001', name: { ar: 'مكتبة النخيل', en: 'Palm Stationers' } },
    finalTotalMinor: 1_250_000,
    createdBy: id(BUYER),
    submittedBy: id(SUBMITTER),
    awardedByUserId: id(AWARDER),
    approvalChainShape: [rung('branch'), rung('organization')],
    approvalSteps: [{ deciderUserId: id(DECIDER) }],
    ...over,
  }) as unknown as AdministrationPurchaseOrderDoc;

const said = {
  data: { number: NUMBER },
  entityRef: { moduleId: 'administration', entityType: 'purchaseOrder', entityId: ORDER },
};
const STOP = { firstUnsettled: 1, cairoDay: '2026-12-24' };

/** Who holds `key`, at organization scope or over the order's branch. */
const holding = (held: Record<string, string[]>): void => {
  mocks.holders.mockImplementation((key: string, scope: string, branchId = '') =>
    Promise.resolve(held[[key, scope, branchId].filter((part) => part !== '').join(' ')] ?? []),
  );
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.notify.mockResolvedValue([]);
  holding({});
});

describe('those it waits on, as the engine named them', () => {
  it.each([
    ['submitted, or moved on', 'awaitingDecision', notifyAwaitingDecision],
    ['cancelled while it waited', 'cancelled', notifyCancelled],
  ])('%s', async (_, template, tell) => {
    await tell(order(), [ISSUER, DECIDER]);
    expect(mocks.notify.mock.calls).toEqual([
      [
        {
          template: `administration.purchaseOrder.${template}`,
          to: { userIds: [ISSUER, DECIDER] },
          ...said,
        },
      ],
    ]);
    // Never a key's holders, who are every rung's.
    expect(mocks.holders).not.toHaveBeenCalled();
  });

  it('the daily reminder, under its stop’s key', async () => {
    await sendReminder(order(), [ISSUER], STOP);
    expect(mocks.notify.mock.calls).toEqual([
      [
        {
          template: 'administration.purchaseOrder.reminder',
          to: { userIds: [ISSUER] },
          ...said,
        },
        { idempotencyKey: `administration.purchaseOrder.reminder:${ORDER}:1:2026-12-24` },
      ],
    ]);
  });
});

describe('its buyer', () => {
  it.each([
    ['rejected', notifyRejected],
    ['returned', notifyReturned],
  ])('%s: whoever wrote it, by login, alone', async (template, tell) => {
    await tell(order());
    expect(mocks.notify.mock.calls).toEqual([
      [{ template: `administration.purchaseOrder.${template}`, to: { userIds: [BUYER] }, ...said }],
    ]);
    expect(mocks.holders).not.toHaveBeenCalled();
  });

  it('approved: the buyer, and whoever may issue it at organization scope and open it', async () => {
    holding({
      'administrationPurchaseOrder.issue organization': [BUYER, ISSUER, DECIDER, AWARDER],
      [`administrationPurchaseOrder.view branch ${BRANCH}`]: [ISSUER],
      [`administrationPurchaseOrder.approve branch ${BRANCH}`]: [DECIDER],
      // Issuing is central: a holder over the branch alone cannot issue it.
      [`administrationPurchaseOrder.issue branch ${BRANCH}`]: [SUBMITTER],
    });
    await notifyApproved(order());
    expect(mocks.notify.mock.calls).toEqual([
      [
        {
          template: 'administration.purchaseOrder.approved',
          to: { userIds: [BUYER, ISSUER, DECIDER] },
          ...said,
        },
      ],
    ]);
  });
});

describe('nobody can decide it', () => {
  const everyone = [BUYER, SUBMITTER, AWARDER, DECIDER, ISSUER];

  it('tells the override’s holders who can open it, less its buyer, its submitter and its awarder; a decider of the round is told, for they may still return it', async () => {
    holding({
      'approval.override organization': everyone,
      'administrationPurchaseOrder.view organization': [BUYER, SUBMITTER, AWARDER, DECIDER],
      'administrationPurchaseOrder.approve organization': [],
    });
    await sendStuck(order(), STOP);
    expect(mocks.notify.mock.calls).toEqual([
      [
        {
          template: 'administration.purchaseOrder.stuck',
          to: { userIds: [DECIDER] },
          ...said,
        },
        { idempotencyKey: `administration.purchaseOrder.stuck:${ORDER}:1:2026-12-24` },
      ],
    ]);
  });

  it('asks the branch’s holders when every rung left is the branch’s, and sends nothing when none is left to tell', async () => {
    await sendStuck(order({ approvalChainShape: [rung('organization'), rung('branch')] }), STOP);
    expect(new Set(mocks.holders.mock.calls.map(([, scope]) => scope as string))).toEqual(
      new Set(['branch']),
    );
    expect(mocks.notify).not.toHaveBeenCalled();
  });
});

describe('a delivery that is late (P5 plan §11.1; P5.11b)', () => {
  /** Due on the 23rd, which its key says; an order is told of once for that day. */
  const late = (over: object = {}) =>
    order({ expectedDeliveryAt: new Date('2026-12-23T00:00:00.000Z'), ...over });

  it('its buyer, who opens the order', async () => {
    await sendDeliveryLate(late());
    expect(mocks.notify.mock.calls).toEqual([
      [
        {
          template: 'administration.purchaseOrder.deliveryLate',
          to: { userIds: [BUYER] },
          ...said,
        },
        { idempotencyKey: `administration.purchaseOrder.deliveryLate:${ORDER}:2026-12-23` },
      ],
    ]);
  });

  it('whoever may record a receipt in each branch, who opens the lines due and not the order, under one key for all the branches', async () => {
    await sendDeliveryDueLate(late(), [BRANCH, OTHER_BRANCH]);
    expect(mocks.notify.mock.calls).toEqual(
      [BRANCH, OTHER_BRANCH].map((branchId) => [
        {
          template: 'administration.deliveryDue.late',
          to: { permission: 'administrationGoodsReceipt.create', scope: 'branch', branchId },
          data: { number: NUMBER },
          entityRef: { moduleId: 'administration', entityType: 'deliveryDue', entityId: ORDER },
        },
        { idempotencyKey: `administration.deliveryDue.late:${ORDER}:2026-12-23` },
      ]),
    );
  });

  it('one branch after another, so that a keeper of both is not written to twice at once', async () => {
    let told: () => void = () => undefined;
    mocks.notify.mockReturnValueOnce(new Promise<void>((resolve) => (told = resolve)));
    const sending = sendDeliveryDueLate(late(), [BRANCH, OTHER_BRANCH]);
    await new Promise((turn) => setTimeout(turn, 5));
    expect(mocks.notify).toHaveBeenCalledTimes(1);
    told();
    await sending;
    expect(mocks.notify).toHaveBeenCalledTimes(2);
  });

  it('nobody, of an order with no date or no number, and no keeper where it names no store', async () => {
    for (const none of [late({ expectedDeliveryAt: null }), late({ number: null })]) {
      await sendDeliveryLate(none);
      await sendDeliveryDueLate(none, [BRANCH]);
    }
    await sendDeliveryDueLate(late(), []);
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it('both throw, for the sweep’s run to fail and be retried', async () => {
    mocks.notify.mockRejectedValue(new Error('notifications unavailable'));
    await expect(sendDeliveryLate(late())).rejects.toThrow('unavailable');
    await expect(sendDeliveryDueLate(late(), [BRANCH])).rejects.toThrow('unavailable');
  });
});

describe('whose requests a posting has something to tell of (P5 plan §11.1; P5.11b)', () => {
  const [FIRST, SECOND] = ['64a0000000000000000000c1', '64a0000000000000000000c2'];
  const [PENS, PAPER] = ['64a0000000000000000000d1', '64a0000000000000000000d2'];
  const line = (lineId: string, receivedQty: number) => ({
    _id: id(lineId),
    qty: 10,
    receivedQty,
    sources: [
      { purchaseRequestId: id(FIRST), qty: 6 },
      { purchaseRequestId: id(SECOND), qty: 4 },
    ],
  });
  const accepted = (index: number, poLineId: string, acceptedQty: number) => ({
    index,
    poLineId,
    acceptedQty,
  });

  it('a receipt: those it brought goods for, by the order as it left it', async () => {
    const after = order({ lines: [line(PENS, 8), line(PAPER, 5)] });
    await notifyRequestersReceived(after, [accepted(0, PENS, 2), accepted(1, PAPER, 0)]);
    // The first request's six of the pens had come before, and nothing of the paper was accepted.
    expect(mocks.goodsReceived.mock.calls).toEqual([[[SECOND]]]);
    expect(mocks.deliveryEnded).not.toHaveBeenCalled();
  });

  it('a return: those it gave a quantity back to, which is none unless the order ended short', async () => {
    const source = (purchaseRequestId: string) => ({
      purchaseRequestId,
      purchaseRequestNumber: 'PR-2026-000001',
      prLineId: PENS,
      poLineId: PENS,
      itemCode: 'ITM-00001',
      qty: 1,
    });
    await notifyRequestersGivenBack({ sources: [source(FIRST), source(SECOND)] });
    await notifyRequestersGivenBack({ sources: [] });
    expect(mocks.deliveryEnded.mock.calls).toEqual([[[FIRST, SECOND]], [[]]]);
    expect(mocks.goodsReceived).not.toHaveBeenCalled();
  });
});

describe('what never undoes an act, and what fails a run', () => {
  const acts: [string, () => Promise<void>][] = [
    ['awaiting', () => notifyAwaitingDecision(order(), [ISSUER])],
    ['cancelled', () => notifyCancelled(order(), [ISSUER])],
    ['approved', () => notifyApproved(order())],
    ['rejected', () => notifyRejected(order())],
    ['returned', () => notifyReturned(order())],
    ['stuck', () => notifyStuck(order(), STOP)],
  ];
  beforeEach(() => {
    holding({
      'approval.override organization': [ISSUER],
      'administrationPurchaseOrder.view organization': [ISSUER],
    });
  });

  it.each(acts)('%s: a send that fails is swallowed', async (_, tell) => {
    mocks.notify.mockRejectedValueOnce(new Error('notifications unavailable'));
    await expect(tell()).resolves.toBeUndefined();
    expect(mocks.notify).toHaveBeenCalledOnce();
  });

  it('so is an audience that cannot be read', async () => {
    mocks.holders.mockRejectedValue(new Error('permissions unavailable'));
    await expect(notifyApproved(order())).resolves.toBeUndefined();
    await expect(notifyStuck(order(), STOP)).resolves.toBeUndefined();
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it('the daily sweep’s two throw, for its run to fail and be retried', async () => {
    mocks.notify.mockRejectedValue(new Error('notifications unavailable'));
    await expect(sendReminder(order(), [ISSUER], STOP)).rejects.toThrow('unavailable');
    await expect(sendStuck(order(), STOP)).rejects.toThrow('unavailable');
  });

  it('an order with no number, or nobody to tell, sends nothing', async () => {
    const draft = order({ number: null });
    await notifyAwaitingDecision(draft, [ISSUER]);
    await notifyCancelled(draft, [ISSUER]);
    await notifyApproved(draft);
    await notifyRejected(draft);
    await notifyReturned(draft);
    await sendReminder(draft, [ISSUER], STOP);
    await sendStuck(draft, STOP);
    await notifyAwaitingDecision(order(), []);
    await notifyCancelled(order(), []);
    await sendReminder(order(), [], STOP);
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it('an order the system wrote tells its issuers alone, and a return of it nobody', async () => {
    holding({
      'administrationPurchaseOrder.issue organization': [ISSUER],
      [`administrationPurchaseOrder.view branch ${BRANCH}`]: [ISSUER],
    });
    await notifyApproved(order({ createdBy: null }));
    await notifyReturned(order({ createdBy: null }));
    expect(mocks.notify.mock.calls.map(([input]) => (input as { to: unknown }).to)).toEqual([
      { userIds: [ISSUER] },
      { userIds: [] },
    ]);
  });
});
