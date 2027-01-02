// Who a material request tells, and what it says (P6 plan §11.1; P6.2): each notice's template, audience,
// one variable and record, whole, so that none carries the store, an item, a quantity or a reason; nothing
// told of one never numbered, or to nobody; every act's send swallowed when anything of it fails, so the act
// it follows stands, while the daily sweep's two throw, for its run to fail. The platform is mocked: who
// holds a key at a scope is the integration suite's.
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationMaterialRequestDoc } from './material-request.model';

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
  notifyIssued,
  notifyReadyToIssue,
  notifyRejected,
  notifyReturned,
  notifyStuck,
  notifyUnissuedCancelled,
  sendReminder,
  sendStuck,
} = await import('./material-request-notices');

const REQUEST = '64a0000000000000000000f9';
const ASKER = '64a0000000000000000000a1';
const DECIDER = '64a0000000000000000000a3';
const APPROVER = '64a0000000000000000000a4';
const DIRECTOR = '64a0000000000000000000a5';
const BRANCH = '64a0000000000000000000b1';
const DEPARTMENT = '64a0000000000000000000d1';
const NUMBER = 'MR-2026-000001';
const [VIEW, APPROVE] = [
  'administrationMaterialRequest.view',
  'administrationMaterialRequest.approve',
];

const id = (value: string): Types.ObjectId => new Types.ObjectId(value);
const rung = (level: 'unit' | 'branch' | 'organization') => ({
  permissionKey: APPROVE,
  level,
  label: null,
});

/** A request past its first rung, with what a notice must leave out: the store, a line and the reasons. */
const sent = (
  over: Partial<Record<keyof AdministrationMaterialRequestDoc, unknown>> = {},
): AdministrationMaterialRequestDoc =>
  ({
    _id: id(REQUEST),
    number: NUMBER,
    branchId: id(BRANCH),
    departmentId: id(DEPARTMENT),
    warehouse: { code: 'WH-1', name: { ar: 'مخزن المطبوعات', en: 'Stationery warehouse' } },
    lines: [{ itemCode: 'ITM-00001', qty: 7, notes: 'للمكتب الأمامي' }],
    notes: 'احتياج الشهر',
    cancelReason: 'لم نعد نحتاجه',
    requesterUserId: id(ASKER),
    requesterName: 'منى سالم',
    createdBy: id(ASKER),
    submittedBy: id(ASKER),
    approvalChainShape: [rung('branch'), rung('organization')],
    approvalSteps: [{ stepIndex: 0, deciderUserId: id(DECIDER) }],
    ...over,
  }) as unknown as AdministrationMaterialRequestDoc;

const said = {
  data: { number: NUMBER },
  entityRef: { moduleId: 'administration', entityType: 'materialRequest', entityId: REQUEST },
};
const STOP = { firstUnsettled: 1, cairoDay: '2026-12-24' };

/** Who holds `key`, at organization scope or over the request's branch. */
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
    await tell(sent(), [APPROVER, DECIDER]);
    expect(mocks.notify.mock.calls).toEqual([
      [
        {
          template: `administration.materialRequest.${template}`,
          to: { userIds: [APPROVER, DECIDER] },
          ...said,
        },
      ],
    ]);
    // Never a key's holders, who are every rung's.
    expect(mocks.holders).not.toHaveBeenCalled();
  });

  it('the daily reminder, under its stop’s key: the request, the rung and the day', async () => {
    await sendReminder(sent(), [APPROVER], STOP);
    expect(mocks.notify.mock.calls).toEqual([
      [
        {
          template: 'administration.materialRequest.reminder',
          to: { userIds: [APPROVER] },
          ...said,
        },
        { idempotencyKey: `administration.materialRequest.reminder:${REQUEST}:1:2026-12-24` },
      ],
    ]);
  });
});

describe('whoever asked for it', () => {
  it.each([
    ['approved', notifyApproved],
    ['issued', notifyIssued],
    ['rejected', notifyRejected],
    ['returned', notifyReturned],
  ])('%s: the requester alone, by login, whoever acted', async (template, tell) => {
    await tell(sent());
    expect(mocks.notify.mock.calls).toEqual([
      [
        {
          template: `administration.materialRequest.${template}`,
          to: { userIds: [ASKER] },
          ...said,
        },
      ],
    ]);
    // No key's holders beside them: what the store has to do of an approved one is another notice's.
    expect(mocks.holders).not.toHaveBeenCalled();
  });

  it('what was not issued of it cancelled by somebody else: the requester; by themselves: nobody', async () => {
    await notifyUnissuedCancelled(sent(), ASKER);
    expect(mocks.notify).not.toHaveBeenCalled();
    await notifyUnissuedCancelled(sent(), DIRECTOR);
    expect(mocks.notify.mock.calls).toEqual([
      [
        {
          template: 'administration.materialRequest.unissuedCancelled',
          to: { userIds: [ASKER] },
          ...said,
        },
      ],
    ]);
  });
});

describe('whoever gives it out (P6.3)', () => {
  it('approved: the issues’ key in its store’s branch, held in the platform’s own words, and nobody by name', async () => {
    await notifyReadyToIssue(sent());
    expect(mocks.notify.mock.calls).toEqual([
      [
        {
          template: 'administration.materialRequest.readyToIssue',
          // Not its department: a keeper is the branch's.
          to: { permission: 'administrationStockIssue.create', scope: 'branch', branchId: BRANCH },
          ...said,
        },
      ],
    ]);
    expect(mocks.holders).not.toHaveBeenCalled();
  });
});

describe('nobody can decide it', () => {
  it('tells the override’s holders who can open it, less whoever asked for it; a decider of the round is told, for they may still return it', async () => {
    holding({
      'approval.override organization': [ASKER, DECIDER, APPROVER, DIRECTOR],
      // Either key opens it; one of the override's holders has neither.
      [`${VIEW} organization`]: [ASKER, DECIDER],
      [`${APPROVE} organization`]: [DIRECTOR, ASKER],
    });
    await sendStuck(sent(), STOP);
    expect(mocks.notify.mock.calls).toEqual([
      [
        {
          template: 'administration.materialRequest.stuck',
          to: { userIds: [DECIDER, DIRECTOR] },
          ...said,
        },
        { idempotencyKey: `administration.materialRequest.stuck:${REQUEST}:1:2026-12-24` },
      ],
    ]);
  });

  it('asks the branch’s holders when every rung left is the branch’s, the settled ones aside', async () => {
    holding({
      [`approval.override branch ${BRANCH}`]: [APPROVER],
      [`${VIEW} branch ${BRANCH}`]: [APPROVER],
    });
    await sendStuck(
      sent({ approvalChainShape: [rung('organization'), rung('unit'), rung('branch')] }),
      STOP,
    );
    expect(mocks.notify.mock.calls.map(([input]) => (input as { to: unknown }).to)).toEqual([
      { userIds: [APPROVER] },
    ]);
    expect(new Set(mocks.holders.mock.calls.map(([, scope]) => scope as string))).toEqual(
      new Set(['branch']),
    );
  });

  it('sends nothing when none of them is left to tell', async () => {
    holding({
      'approval.override organization': [ASKER, APPROVER],
      [`${VIEW} organization`]: [ASKER],
    });
    await sendStuck(sent(), STOP);
    expect(mocks.notify).not.toHaveBeenCalled();
  });
});

describe('what never undoes an act, and what fails a run', () => {
  const acts: [string, () => Promise<void>][] = [
    ['awaiting', () => notifyAwaitingDecision(sent(), [APPROVER])],
    ['cancelled', () => notifyCancelled(sent(), [APPROVER])],
    ['approved', () => notifyApproved(sent())],
    ['ready to issue', () => notifyReadyToIssue(sent())],
    ['issued', () => notifyIssued(sent())],
    ['rejected', () => notifyRejected(sent())],
    ['returned', () => notifyReturned(sent())],
    ['cancelled unissued', () => notifyUnissuedCancelled(sent(), DIRECTOR)],
    ['stuck', () => notifyStuck(sent(), STOP)],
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
    await expect(notifyStuck(sent(), STOP)).resolves.toBeUndefined();
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it('the daily sweep’s two throw, their audience unread or their send failed, for its run to fail and be retried', async () => {
    mocks.notify.mockRejectedValue(new Error('notifications unavailable'));
    await expect(sendReminder(sent(), [APPROVER], STOP)).rejects.toThrow('unavailable');
    await expect(sendStuck(sent(), STOP)).rejects.toThrow('notifications unavailable');
    mocks.holders.mockRejectedValue(new Error('permissions unavailable'));
    await expect(sendStuck(sent(), STOP)).rejects.toThrow('permissions unavailable');
  });

  it('one with no number, or nobody to tell, sends nothing', async () => {
    const draft = sent({ number: null });
    await notifyAwaitingDecision(draft, [APPROVER]);
    await notifyCancelled(draft, [APPROVER]);
    await notifyApproved(draft);
    await notifyReadyToIssue(draft);
    await notifyIssued(draft);
    await notifyRejected(draft);
    await notifyReturned(draft);
    await notifyUnissuedCancelled(draft, DIRECTOR);
    await sendReminder(draft, [APPROVER], STOP);
    await sendStuck(draft, STOP);
    await notifyAwaitingDecision(sent(), []);
    await notifyCancelled(sent(), []);
    await sendReminder(sent(), [], STOP);
    expect(mocks.notify).not.toHaveBeenCalled();
  });
});
