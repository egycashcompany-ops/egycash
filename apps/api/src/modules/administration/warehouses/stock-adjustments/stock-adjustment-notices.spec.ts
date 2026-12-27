// Who a stock adjustment tells, and what it says (P5 plan §11.1; P5.11a): each notice's template, audience,
// one variable and record, whole, so that none carries the store, an item, a quantity or a reason; nothing
// told of one never numbered, or to nobody; every act's send swallowed when anything of it fails, so the act
// it follows stands, while the daily sweep's two throw, for its run to fail. The platform is mocked: who
// holds a key at a scope is the integration suite's.
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationStockAdjustmentDoc } from './stock-adjustment.model';

const mocks = vi.hoisted(() => ({ notify: vi.fn(), holders: vi.fn() }));
vi.mock('../../../../platform/notifications', () => ({
  notificationsService: { notify: mocks.notify },
}));
vi.mock('../../../../platform/rbac', () => ({
  rbacService: { listUserIdsWithPermission: mocks.holders },
}));
vi.mock('../../../../platform/audit', () => ({ auditService: { record: vi.fn() } }));
vi.mock('../../../../platform/realtime', () => ({ publishAuditedChange: vi.fn() }));

const {
  notifyApproved,
  notifyAwaitingDecision,
  notifyCancelled,
  notifyRejected,
  notifyReturned,
  notifyStuck,
  sendReminder,
  sendStuck,
} = await import('./stock-adjustment-notices');

const ADJUSTMENT = '64a0000000000000000000f9';
const WRITER = '64a0000000000000000000a1';
const SUBMITTER = '64a0000000000000000000a2';
const DECIDER = '64a0000000000000000000a3';
const APPROVER = '64a0000000000000000000a4';
const DIRECTOR = '64a0000000000000000000a5';
const BRANCH = '64a0000000000000000000b1';
const DEPARTMENT = '64a0000000000000000000d1';
const NUMBER = 'ADJ-2026-000001';
const [VIEW, APPROVE] = [
  'administrationStockAdjustment.view',
  'administrationStockAdjustment.approve',
];

const id = (value: string): Types.ObjectId => new Types.ObjectId(value);
const rung = (level: 'unit' | 'branch' | 'organization') => ({
  permissionKey: APPROVE,
  level,
  label: null,
});

/** An adjustment past its first rung, with what a notice must leave out: the store, a line and the notes. */
const adjustment = (
  over: Partial<Record<keyof AdministrationStockAdjustmentDoc, unknown>> = {},
): AdministrationStockAdjustmentDoc =>
  ({
    _id: id(ADJUSTMENT),
    number: NUMBER,
    branchId: id(BRANCH),
    departmentId: id(DEPARTMENT),
    warehouse: { code: 'WH-1', name: { ar: 'مخزن المطبوعات', en: 'Stationery warehouse' } },
    lines: [{ itemCode: 'ITM-00001', qty: 7, reason: 'تلف' }],
    notes: 'بعد جرد الشهر',
    createdBy: id(WRITER),
    submittedBy: id(SUBMITTER),
    approvalChainShape: [rung('branch'), rung('organization')],
    approvalSteps: [{ stepIndex: 0, deciderUserId: id(DECIDER) }],
    ...over,
  }) as unknown as AdministrationStockAdjustmentDoc;

const said = {
  data: { number: NUMBER },
  entityRef: { moduleId: 'administration', entityType: 'stockAdjustment', entityId: ADJUSTMENT },
};
const STOP = { firstUnsettled: 1, cairoDay: '2026-12-24' };

/** Who holds `key`, at organization scope or over the adjustment's branch. */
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
    await tell(adjustment(), [APPROVER, DECIDER]);
    expect(mocks.notify.mock.calls).toEqual([
      [
        {
          template: `administration.stockAdjustment.${template}`,
          to: { userIds: [APPROVER, DECIDER] },
          ...said,
        },
      ],
    ]);
    // Never a key's holders, who are every rung's.
    expect(mocks.holders).not.toHaveBeenCalled();
  });

  it('the daily reminder, under its stop’s key: the adjustment, the rung and the day', async () => {
    await sendReminder(adjustment(), [APPROVER], STOP);
    expect(mocks.notify.mock.calls).toEqual([
      [
        {
          template: 'administration.stockAdjustment.reminder',
          to: { userIds: [APPROVER] },
          ...said,
        },
        { idempotencyKey: `administration.stockAdjustment.reminder:${ADJUSTMENT}:1:2026-12-24` },
      ],
    ]);
  });
});

describe('whoever wrote it', () => {
  it.each([
    ['approved', notifyApproved],
    ['rejected', notifyRejected],
    ['returned', notifyReturned],
  ])('%s: the writer alone, by login, and not whoever sent it for them', async (template, tell) => {
    await tell(adjustment());
    expect(mocks.notify.mock.calls).toEqual([
      [
        {
          template: `administration.stockAdjustment.${template}`,
          to: { userIds: [WRITER] },
          ...said,
        },
      ],
    ]);
    // No key's holders beside them: nothing of a posted adjustment is left to do.
    expect(mocks.holders).not.toHaveBeenCalled();
  });
});

describe('nobody can decide it', () => {
  it('tells the override’s holders who can open it, less whoever wrote or sent it; a decider of the round is told, for they may still return it', async () => {
    holding({
      'approval.override organization': [WRITER, SUBMITTER, DECIDER, APPROVER, DIRECTOR],
      // Either key opens it; one of the override's holders has neither.
      [`${VIEW} organization`]: [WRITER, SUBMITTER, DECIDER],
      [`${APPROVE} organization`]: [DIRECTOR, WRITER],
    });
    await sendStuck(adjustment(), STOP);
    expect(mocks.notify.mock.calls).toEqual([
      [
        {
          template: 'administration.stockAdjustment.stuck',
          to: { userIds: [DECIDER, DIRECTOR] },
          ...said,
        },
        { idempotencyKey: `administration.stockAdjustment.stuck:${ADJUSTMENT}:1:2026-12-24` },
      ],
    ]);
  });

  it('asks the branch’s holders when every rung left is the branch’s, the settled ones aside', async () => {
    holding({
      [`approval.override branch ${BRANCH}`]: [APPROVER],
      [`${VIEW} branch ${BRANCH}`]: [APPROVER],
    });
    await sendStuck(
      adjustment({ approvalChainShape: [rung('organization'), rung('unit'), rung('branch')] }),
      STOP,
    );
    expect(mocks.notify.mock.calls.map(([input]) => (input as { to: unknown }).to)).toEqual([
      { userIds: [APPROVER] },
    ]);
    expect(new Set(mocks.holders.mock.calls.map(([, scope]) => scope as string))).toEqual(
      new Set(['branch']),
    );
  });

  it('of a store that names no department, asks the organization’s holders while a department’s rung is left, and the branch’s once only the branch’s is', async () => {
    holding({
      [`approval.override branch ${BRANCH}`]: [APPROVER],
      [`${VIEW} branch ${BRANCH}`]: [APPROVER],
      'approval.override organization': [DIRECTOR],
      [`${VIEW} organization`]: [DIRECTOR],
    });
    const chain = [rung('unit'), rung('branch')];
    for (const firstUnsettled of [0, 1]) {
      await sendStuck(adjustment({ departmentId: null, approvalChainShape: chain }), {
        ...STOP,
        firstUnsettled,
      });
    }
    expect(mocks.notify.mock.calls.map(([input]) => (input as { to: unknown }).to)).toEqual([
      { userIds: [DIRECTOR] },
      { userIds: [APPROVER] },
    ]);
  });

  it('sends nothing when none of them is left to tell', async () => {
    holding({
      'approval.override organization': [WRITER, APPROVER],
      [`${VIEW} organization`]: [WRITER],
    });
    await sendStuck(adjustment(), STOP);
    expect(mocks.notify).not.toHaveBeenCalled();
  });
});

describe('what never undoes an act, and what fails a run', () => {
  const acts: [string, () => Promise<void>][] = [
    ['awaiting', () => notifyAwaitingDecision(adjustment(), [APPROVER])],
    ['cancelled', () => notifyCancelled(adjustment(), [APPROVER])],
    ['approved', () => notifyApproved(adjustment())],
    ['rejected', () => notifyRejected(adjustment())],
    ['returned', () => notifyReturned(adjustment())],
    ['stuck', () => notifyStuck(adjustment(), STOP)],
  ];
  beforeEach(() => {
    holding({
      'approval.override organization': [APPROVER],
      [`${VIEW} organization`]: [APPROVER],
    });
  });

  it.each(acts)('%s: a send that fails is swallowed', async (_, tell) => {
    mocks.notify.mockRejectedValueOnce(new Error('notifications unavailable'));
    await expect(tell()).resolves.toBeUndefined();
    expect(mocks.notify).toHaveBeenCalledOnce();
  });

  it('so is an audience that cannot be read, after a decision', async () => {
    mocks.holders.mockRejectedValue(new Error('permissions unavailable'));
    await expect(notifyStuck(adjustment(), STOP)).resolves.toBeUndefined();
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it('the daily sweep’s two throw, their audience unread or their send failed, for its run to fail and be retried', async () => {
    mocks.notify.mockRejectedValue(new Error('notifications unavailable'));
    await expect(sendReminder(adjustment(), [APPROVER], STOP)).rejects.toThrow('unavailable');
    await expect(sendStuck(adjustment(), STOP)).rejects.toThrow('notifications unavailable');
    mocks.holders.mockRejectedValue(new Error('permissions unavailable'));
    await expect(sendStuck(adjustment(), STOP)).rejects.toThrow('permissions unavailable');
  });

  it('one with no number, or nobody to tell, sends nothing', async () => {
    const draft = adjustment({ number: null });
    await notifyAwaitingDecision(draft, [APPROVER]);
    await notifyCancelled(draft, [APPROVER]);
    await notifyApproved(draft);
    await notifyRejected(draft);
    await notifyReturned(draft);
    await sendReminder(draft, [APPROVER], STOP);
    await sendStuck(draft, STOP);
    await notifyAwaitingDecision(adjustment(), []);
    await notifyCancelled(adjustment(), []);
    await sendReminder(adjustment(), [], STOP);
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it('one the system wrote has nobody to tell of what became of it', async () => {
    for (const tell of [notifyApproved, notifyRejected, notifyReturned]) {
      await tell(adjustment({ createdBy: null }));
    }
    expect(
      mocks.notify.mock.calls.flatMap(
        ([input]) => (input as { to: { userIds: string[] } }).to.userIds,
      ),
    ).toEqual([]);
  });
});
