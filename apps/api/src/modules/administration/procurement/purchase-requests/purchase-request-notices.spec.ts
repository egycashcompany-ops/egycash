// What a requester hears once their request is approved (P4 plan §11.1; P4.8): an order issued that
// holds items of it, that order cancelled, and what was left of it cancelled. One notice per request,
// however many of its lines the order holds, to its requester's login alone; it names the request,
// never the order, which they may not open. Each apart from the others and swallowed, so the act it
// follows stands. The submission's, the decision's and the sweep's are `administration.seed.spec.ts`'s
// and the integration suite's.
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationPurchaseRequestDoc } from './purchase-request.model';

const mocks = vi.hoisted(() => ({ notify: vi.fn(), findByIds: vi.fn() }));
vi.mock('../../../../platform/notifications', () => ({
  notificationsService: { notify: mocks.notify },
}));
vi.mock('../../../../platform/rbac', () => ({ rbacService: {} }));
vi.mock('../../../../platform/audit', () => ({ auditService: { record: vi.fn() } }));
vi.mock('../../../../platform/realtime', () => ({ publishAuditedChange: vi.fn() }));
vi.mock('./purchase-request.repository', () => ({
  administrationPurchaseRequestRepository: { findByIds: mocks.findByIds },
}));

const { notifyOrderCancelled, notifyOrdered, notifyRemainderCancelled } =
  await import('./purchase-request-notices');

const FIRST = '64a0000000000000000000f1';
const SECOND = '64a0000000000000000000f2';
const REQUESTER = '64a0000000000000000000a1';
const COLLEAGUE = '64a0000000000000000000a2';

const request = (id: string, requester: string, number: string | null = `PR-${id.slice(-2)}`) =>
  ({
    _id: new Types.ObjectId(id),
    number,
    requesterUserId: new Types.ObjectId(requester),
    createdBy: new Types.ObjectId(COLLEAGUE),
    purpose: 'ورق تصوير',
  }) as unknown as AdministrationPurchaseRequestDoc;

const said = (kind: string, id: string, requester: string) => [
  {
    template: `administration.purchaseRequest.${kind}`,
    to: { userId: requester },
    data: { number: `PR-${id.slice(-2)}` },
    entityRef: { moduleId: 'administration', entityType: 'purchaseRequest', entityId: id },
  },
];

beforeEach(() => {
  vi.resetAllMocks();
  mocks.notify.mockResolvedValue([]);
  mocks.findByIds.mockResolvedValue([request(FIRST, REQUESTER), request(SECOND, COLLEAGUE)]);
});

describe.each([
  ['ordered', notifyOrdered],
  ['orderCancelled', notifyOrderCancelled],
])('an order that holds items of a request: %s', (kind, tell) => {
  it('tells each request’s requester once, however many of its lines the order holds', async () => {
    await tell([FIRST, SECOND, FIRST]);
    expect(mocks.findByIds.mock.calls).toEqual([[[FIRST, SECOND]]]);
    expect(mocks.notify.mock.calls).toEqual([
      said(kind, FIRST, REQUESTER),
      said(kind, SECOND, COLLEAGUE),
    ]);
  });

  it('tells the others when one cannot be told, and waits for them; undoes nothing when none can', async () => {
    const told = vi.fn();
    mocks.notify
      .mockRejectedValueOnce(new Error('notifications unavailable'))
      .mockImplementationOnce(() => new Promise((sent) => setTimeout(sent, 5)).then(told));
    await expect(tell([FIRST, SECOND])).resolves.toBeUndefined();
    expect(mocks.notify).toHaveBeenCalledTimes(2);
    expect(told).toHaveBeenCalledOnce();
    mocks.findByIds.mockRejectedValueOnce(new Error('the database is unavailable'));
    await expect(tell([FIRST])).resolves.toBeUndefined();
  });

  it('reads nothing for an order that holds nothing', async () => {
    await tell([]);
    expect(mocks.findByIds).not.toHaveBeenCalled();
    expect(mocks.notify).not.toHaveBeenCalled();
  });
});

describe('what was left of a request cancelled', () => {
  it('tells its requester, whoever wrote it, and is swallowed when it cannot be sent', async () => {
    await notifyRemainderCancelled(request(FIRST, REQUESTER));
    expect(mocks.notify.mock.calls).toEqual([said('remainderCancelled', FIRST, REQUESTER)]);
    mocks.notify.mockRejectedValueOnce(new Error('notifications unavailable'));
    await expect(notifyRemainderCancelled(request(FIRST, REQUESTER))).resolves.toBeUndefined();
  });
});

it('a request never numbered tells nobody', async () => {
  mocks.findByIds.mockResolvedValue([request(FIRST, REQUESTER, null)]);
  await notifyOrdered([FIRST]);
  await notifyRemainderCancelled(request(FIRST, REQUESTER, null));
  expect(mocks.notify).not.toHaveBeenCalled();
});
