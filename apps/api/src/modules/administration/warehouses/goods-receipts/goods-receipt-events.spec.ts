// What the posting of a goods receipt tells (P5 plan §10.3): one event under its stable name, whose payload
// the contract takes whole, with no key that the catalog does not name. That it follows its commit
// and comes before what it did to its order, `goods-receipt-guards.spec.ts` holds.
import {
  AdministrationEvents,
  AdministrationGoodsReceiptPostedPayloadV1,
  eventCatalogEntry,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, expect, it, vi } from 'vitest';
import type { AdministrationGoodsReceiptDoc } from './goods-receipt.model';

const { emit } = vi.hoisted(() => ({ emit: vi.fn() }));
vi.mock('../../../../platform/kernel/event-bus', () => ({ emit }));

const { announceGoodsReceiptPosted } = await import('./goods-receipt-events');

const [RECEIPT, BRANCH, STORE, SUPPLIER, ORDER] = ['d9', 'b1', 'c1', 'e1', 'f1'].map(
  (end) => `64a0000000000000000000${end}`,
);
const AT = new Date('2026-12-27T21:30:00.000Z');
const posted = {
  _id: new Types.ObjectId(RECEIPT),
  number: 'GRN-2026-000012',
  branchId: new Types.ObjectId(BRANCH),
  warehouseId: new Types.ObjectId(STORE),
  supplierId: new Types.ObjectId(SUPPLIER),
  purchaseOrderId: new Types.ObjectId(ORDER),
  // One of them refused whole, which is a line of it all the same.
  lines: [
    { acceptedQty: 5, unitPriceMinor: 18_550 },
    { acceptedQty: 0, unitPriceMinor: 18_550 },
  ],
  postedAt: AT,
  // Written after it, as the posting stores which of its lines moved.
  updatedAt: new Date(AT.getTime() + 40),
} as unknown as AdministrationGoodsReceiptDoc;

beforeEach(() => {
  vi.resetAllMocks();
});

it('is one event: ids, the number, how many lines, how far its order has come, and the instant it was posted', async () => {
  await announceGoodsReceiptPosted(posted, 'partiallyReceived');
  const payload = {
    goodsReceiptId: RECEIPT,
    number: 'GRN-2026-000012',
    branchId: BRANCH,
    lineCount: 2,
    warehouseId: STORE,
    supplierId: SUPPLIER,
    purchaseOrderId: ORDER,
    purchaseOrderReceiptStatus: 'partiallyReceived',
    at: AT.toISOString(),
  };
  expect(emit.mock.calls).toEqual([[AdministrationEvents.GoodsReceiptPosted, payload]]);
  // The contract takes the whole of it, and the catalog names each key that it tells.
  expect(AdministrationGoodsReceiptPostedPayloadV1.parse(payload)).toEqual(payload);
  const { fields = [] } = eventCatalogEntry(AdministrationEvents.GoodsReceiptPosted) ?? {};
  expect(fields.map(({ path }) => path).sort()).toEqual(Object.keys(payload).sort());
});
