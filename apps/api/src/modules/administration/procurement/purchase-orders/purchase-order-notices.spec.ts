// Who a purchase order tells, and what it says (P4 plan §11.1; P4.8): each notice's template, audience,
// one variable and record, whole; nothing told of an order never numbered, or to nobody; every act's
// send swallowed when anything of it fails, so the act it follows stands, while the daily sweep's two
// throw, for its run to fail. The platform is mocked: who holds a key at a scope is the integration
// suite's.
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationPurchaseOrderDoc } from './purchase-order.model';

const mocks = vi.hoisted(() => ({ notify: vi.fn(), holders: vi.fn() }));
vi.mock('../../../../platform/notifications', () => ({
  notificationsService: { notify: mocks.notify },
}));
vi.mock('../../../../platform/rbac', () => ({
  rbacService: { listUserIdsWithPermission: mocks.holders },
}));
// Each index loads its whole feature; the order's audit file asks one signal of each.
vi.mock('../purchase-requests/index', () => ({ signalPurchaseRequest: vi.fn() }));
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
  notifyReturned,
  notifyStuck,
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
