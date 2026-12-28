// Whom a supplier return tells, itself (P5 plan §11.1; P5.11b): its order's buyer alone, by login, of the
// order, which the notice opens and names by its number and nothing else; nobody of an order that the system
// wrote, or that has no number; and nothing undone when it cannot be sent. When it is told, and that it is
// once, is the service's.
import { Types } from 'mongoose';
import { beforeEach, expect, it, vi } from 'vitest';
import type { AdministrationPurchaseOrderDoc } from '../../procurement/purchase-orders/index';

const mocks = vi.hoisted(() => ({ notify: vi.fn() }));
vi.mock('../../../../platform/notifications', () => ({
  notificationsService: { notify: mocks.notify },
}));

const { notifyBuyerReturned } = await import('./supplier-return-notices');

const ORDER = '64a0000000000000000000f9';
const [BUYER, SUBMITTER] = ['64a0000000000000000000a1', '64a0000000000000000000a2'];

/** The order as the posting left it, with what a notice must leave out: a supplier and what it comes to. */
const order = (over: object = {}): AdministrationPurchaseOrderDoc =>
  ({
    _id: new Types.ObjectId(ORDER),
    number: 'PO-2026-000001',
    supplier: { code: 'SUP-00001', name: { ar: 'النور', en: 'Al Nour' } },
    finalTotalMinor: 1_250_000,
    createdBy: new Types.ObjectId(BUYER),
    submittedBy: new Types.ObjectId(SUBMITTER),
    ...over,
  }) as unknown as AdministrationPurchaseOrderDoc;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.notify.mockResolvedValue([]);
});

it('tells the buyer, and opens the order', async () => {
  await notifyBuyerReturned(order());
  expect(mocks.notify.mock.calls).toEqual([
    [
      {
        template: 'administration.purchaseOrder.goodsReturned',
        to: { userIds: [BUYER] },
        data: { number: 'PO-2026-000001' },
        entityRef: { moduleId: 'administration', entityType: 'purchaseOrder', entityId: ORDER },
      },
    ],
  ]);
});

it('tells nobody of an order that the system wrote', async () => {
  await notifyBuyerReturned(order({ createdBy: null }));
  expect(mocks.notify.mock.calls.map(([input]) => (input as { to: unknown }).to)).toEqual([
    { userIds: [] },
  ]);
});

it('tells nobody of an order with no number, which the notice could not name', async () => {
  await notifyBuyerReturned(order({ number: null }));
  expect(mocks.notify).not.toHaveBeenCalled();
});

it('undoes nothing when it cannot be sent', async () => {
  mocks.notify.mockRejectedValueOnce(new Error('notifications unavailable'));
  await expect(notifyBuyerReturned(order())).resolves.toBeUndefined();
});
