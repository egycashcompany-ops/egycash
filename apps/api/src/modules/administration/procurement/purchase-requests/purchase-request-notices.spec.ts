// What a requester hears once their request is approved (P4 plan §11.1; P4.8): an order issued that
// holds items of it, that order cancelled, and what was left of it cancelled; and of the goods, that they
// arrived or will not (P5 plan §11.1; P5.11b). One notice per request, however many of its lines the order
// holds, to its requester's login alone; it names the request, never the order, which they may not open.
// Each apart from the others and swallowed, so the act it follows stands. The submission's, the decision's
// and the sweep's are `administration.seed.spec.ts`'s and the integration suite's.
import { ADMINISTRATION_PURCHASE_REQUEST_STATUSES } from '@ecms/contracts';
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

const {
  notifyDeliveryEnded,
  notifyDeliveryEndedOfClosed,
  notifyGoodsReceived,
  notifyOrderCancelled,
  notifyOrdered,
  notifyRemainderCancelled,
} = await import('./purchase-request-notices');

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
  ['goodsReceived', notifyGoodsReceived],
  ['deliveryEnded', notifyDeliveryEnded],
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

  it('tells the requester of one that has closed too', async () => {
    mocks.findByIds.mockResolvedValueOnce([{ ...request(FIRST, REQUESTER), status: 'closed' }]);
    await tell([FIRST]);
    expect(mocks.notify.mock.calls).toEqual([said(kind, FIRST, REQUESTER)]);
  });

  it('reads nothing for an order that holds nothing', async () => {
    await tell([]);
    expect(mocks.findByIds).not.toHaveBeenCalled();
    expect(mocks.notify).not.toHaveBeenCalled();
  });
});

describe('what will not come of an order that a correction reopened, cancelled', () => {
  it('tells the requesters of the requests that have closed alone, for the others can be ordered again', async () => {
    const closed = { ...request(FIRST, REQUESTER), status: 'closed' as const };
    const open = { ...request(SECOND, COLLEAGUE), status: 'approved' as const };
    mocks.findByIds.mockResolvedValueOnce([open, closed]);
    await notifyDeliveryEndedOfClosed([SECOND, FIRST, FIRST]);
    expect(mocks.findByIds.mock.calls).toEqual([[[SECOND, FIRST]]]);
    expect(mocks.notify.mock.calls).toEqual([said('deliveryEnded', FIRST, REQUESTER)]);
  });

  it('tells nobody of any other, whatever became of it', async () => {
    for (const status of ADMINISTRATION_PURCHASE_REQUEST_STATUSES.filter((s) => s !== 'closed')) {
      mocks.findByIds.mockResolvedValueOnce([{ ...request(FIRST, REQUESTER), status }]);
      await notifyDeliveryEndedOfClosed([FIRST]);
      expect(mocks.notify, status).not.toHaveBeenCalled();
    }
  });

  it('undoes nothing when it cannot be sent, or the requests cannot be read', async () => {
    mocks.findByIds.mockResolvedValueOnce([{ ...request(FIRST, REQUESTER), status: 'closed' }]);
    mocks.notify.mockRejectedValueOnce(new Error('notifications unavailable'));
    await expect(notifyDeliveryEndedOfClosed([FIRST])).resolves.toBeUndefined();
    mocks.findByIds.mockRejectedValueOnce(new Error('the database is unavailable'));
    await expect(notifyDeliveryEndedOfClosed([FIRST])).resolves.toBeUndefined();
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
  await notifyGoodsReceived([FIRST]);
  await notifyDeliveryEnded([FIRST]);
  await notifyRemainderCancelled(request(FIRST, REQUESTER, null));
  expect(mocks.notify).not.toHaveBeenCalled();
});
