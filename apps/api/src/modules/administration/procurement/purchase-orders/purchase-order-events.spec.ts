// What a purchase order emits (P4 plan §10.3, §12.1; design §8.4): each helper's payload parses
// against its `…PayloadV1` and carries exactly the catalog's keys — the backstop of the one key per
// line rule, which the platform's publisher scan reads only where each key starts a line. P4.5: the
// submission, the approval, the rejection and the cancel; P4.6: the issue; P5.5: the close, short or by
// the last goods receipt; P5.8: what a goods receipt did to its order. The bus is mocked, and the requests'
// own helper; the catalog is the contracts' own.
import {
  AdministrationEvents,
  AdministrationPurchaseOrderApprovedPayloadV1,
  AdministrationPurchaseOrderCancelledPayloadV1,
  AdministrationPurchaseOrderClosedPayloadV1,
  AdministrationPurchaseOrderIssuedPayloadV1,
  AdministrationPurchaseOrderRejectedPayloadV1,
  AdministrationPurchaseOrderSubmittedPayloadV1,
  eventCatalogEntry,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationPurchaseOrderDoc } from './purchase-order.model';
import type { ReceivedOrder } from './purchase-order-receiving';

const mocks = vi.hoisted(() => ({ emit: vi.fn(), closedRequest: vi.fn() }));
vi.mock('../../../../platform/kernel/event-bus', () => ({ emit: mocks.emit }));
// The index loads its whole feature; the event of a request that closed is all that is asked of it here.
vi.mock('../purchase-requests/index', () => ({
  announcePurchaseRequestClosed: mocks.closedRequest,
}));

const {
  announcePurchaseOrderApproved,
  announcePurchaseOrderCancelled,
  announcePurchaseOrderClosed,
  announcePurchaseOrderIssued,
  announcePurchaseOrderReceived,
  announcePurchaseOrderRejected,
  announcePurchaseOrderSubmitted,
} = await import('./purchase-order-events');

const [ORDER, BRANCH, ELSEWHERE, SUPPLIER, STORE, OTHER_STORE] = [
  '64a0000000000000000000f1',
  '64a0000000000000000000b1',
  '64a0000000000000000000b2',
  '64a0000000000000000000c1',
  '64a0000000000000000000d1',
  '64a0000000000000000000d2',
].map((id) => new Types.ObjectId(id)) as [
  Types.ObjectId,
  Types.ObjectId,
  Types.ObjectId,
  Types.ObjectId,
  Types.ObjectId,
  Types.ObjectId,
];

const order = (status: string): AdministrationPurchaseOrderDoc =>
  ({
    _id: ORDER,
    number: 'PO-2026-000001',
    status,
    branchId: BRANCH,
    supplierId: SUPPLIER,
    supplier: { name: { ar: 'مكتبة النخيل', en: 'Palm Stationers' } },
    finalTotalMinor: 27_930,
    cancelReason: 'اعتذر المورد',
    receiptStatus: 'notReceived',
    lines: [
      { deliveryWarehouseId: STORE, deliveryBranchId: BRANCH },
      { deliveryWarehouseId: OTHER_STORE, deliveryBranchId: ELSEWHERE },
      { deliveryWarehouseId: STORE, deliveryBranchId: BRANCH },
      { deliveryWarehouseId: null, deliveryBranchId: null },
    ].map((line) => ({ ...line, qty: 5, cancelledQty: 2 })),
  }) as unknown as AdministrationPurchaseOrderDoc;

/** The one emit a helper made: its name and its payload. */
const emitted = (): { name: unknown; payload: Record<string, unknown> } => {
  expect(mocks.emit).toHaveBeenCalledTimes(1);
  const [name, payload] = mocks.emit.mock.calls[0] ?? [];
  return { name, payload: payload as Record<string, unknown> };
};
const catalogKeys = (name: string): string[] =>
  (eventCatalogEntry(name)?.fields ?? [])
    .filter((field) => !field.path.includes('.'))
    .map((field) => field.path)
    .sort();

const FACTS = {
  purchaseOrderId: String(ORDER),
  number: 'PO-2026-000001',
  branchId: String(BRANCH),
  lineCount: 4,
  supplierId: String(SUPPLIER),
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.emit.mockResolvedValue(undefined);
});

describe('what a purchase order emits', () => {
  it.each([
    [
      AdministrationEvents.PurchaseOrderSubmitted,
      'pendingApproval',
      announcePurchaseOrderSubmitted,
      AdministrationPurchaseOrderSubmittedPayloadV1,
    ],
    [
      AdministrationEvents.PurchaseOrderApproved,
      'approved',
      announcePurchaseOrderApproved,
      AdministrationPurchaseOrderApprovedPayloadV1,
    ],
    [
      AdministrationEvents.PurchaseOrderRejected,
      'rejected',
      announcePurchaseOrderRejected,
      AdministrationPurchaseOrderRejectedPayloadV1,
    ],
  ] as const)('%s: the facts and the status it reached', async (name, status, announce, schema) => {
    await announce(order(status));
    const sent = emitted();
    expect(sent).toEqual({ name, payload: { ...FACTS, status } });
    expect(schema.parse(sent.payload)).toEqual(sent.payload);
    expect(Object.keys(sent.payload).sort()).toEqual(catalogKeys(name));
  });

  it('an issue: the warehouses its goods go to and their branches, each once (phase-4 §10.3)', async () => {
    await announcePurchaseOrderIssued(order('issued'));
    const sent = emitted();
    expect(sent).toEqual({
      name: AdministrationEvents.PurchaseOrderIssued,
      payload: {
        ...FACTS,
        deliveryWarehouseIds: [String(STORE), String(OTHER_STORE)],
        deliveryBranchIds: [String(BRANCH), String(ELSEWHERE)],
      },
    });
    expect(AdministrationPurchaseOrderIssuedPayloadV1.parse(sent.payload)).toEqual(sent.payload);
    expect(Object.keys(sent.payload).sort()).toEqual(
      catalogKeys(AdministrationEvents.PurchaseOrderIssued),
    );
  });

  it('a cancel: each delivery branch once, what had arrived, and never closed short', async () => {
    await announcePurchaseOrderCancelled(order('cancelled'));
    const sent = emitted();
    expect(sent).toEqual({
      name: AdministrationEvents.PurchaseOrderCancelled,
      payload: {
        ...FACTS,
        deliveryBranchIds: [String(BRANCH), String(ELSEWHERE)],
        receiptStatus: 'notReceived',
        shortClosed: false,
      },
    });
    expect(AdministrationPurchaseOrderCancelledPayloadV1.parse(sent.payload)).toEqual(sent.payload);
    expect(Object.keys(sent.payload).sort()).toEqual(
      catalogKeys(AdministrationEvents.PurchaseOrderCancelled),
    );
  });

  it('a short-close: the branches its goods were to go to before it, what the order now reads, and that it ended short', async () => {
    const before = order('issued');
    const after = {
      ...order('closed'),
      receiptStatus: 'fullyReceived' as const,
      closeReason: 'توقف المورد',
      // The other branch's line was cut whole by the close itself.
      lines: before.lines.map((line) =>
        line.deliveryWarehouseId === OTHER_STORE ? { ...line, cancelledQty: 5 } : line,
      ),
    };
    await announcePurchaseOrderClosed(before, after);
    const sent = emitted();
    expect(sent).toEqual({
      name: AdministrationEvents.PurchaseOrderClosed,
      payload: {
        ...FACTS,
        deliveryBranchIds: [String(BRANCH), String(ELSEWHERE)],
        receiptStatus: 'fullyReceived',
        shortClosed: true,
      },
    });
    expect(AdministrationPurchaseOrderClosedPayloadV1.parse(sent.payload)).toEqual(sent.payload);
    expect(Object.keys(sent.payload).sort()).toEqual(
      catalogKeys(AdministrationEvents.PurchaseOrderClosed),
    );
  });

  it('a close by the last goods receipt, which gives no reason, did not end short', async () => {
    const closed = { ...order('closed'), receiptStatus: 'fullyReceived' as const };
    await announcePurchaseOrderClosed(order('issued'), { ...closed, closeReason: null });
    expect(emitted().payload).toMatchObject({ receiptStatus: 'fullyReceived', shortClosed: false });
  });

  it('a goods receipt: nothing of an order with more to come; of one it completed, the close, and then each request that closed with it, in order', async () => {
    const closedRequests = ['r1', 'r2'].map((_id) => ({ _id }));
    const received = (status: string, requests: object[] = []) =>
      ({
        order: { ...order(status), receiptStatus: 'fullyReceived', closeReason: null },
        closed: status === 'closed',
        requests: [],
        closedRequests: requests,
      }) as unknown as ReceivedOrder;
    await announcePurchaseOrderReceived(received('issued'));
    expect(mocks.emit).not.toHaveBeenCalled();
    expect(mocks.closedRequest).not.toHaveBeenCalled();

    await announcePurchaseOrderReceived(received('closed', closedRequests));
    const sent = emitted();
    expect(sent).toEqual({
      name: AdministrationEvents.PurchaseOrderClosed,
      payload: {
        ...FACTS,
        deliveryBranchIds: [String(BRANCH), String(ELSEWHERE)],
        receiptStatus: 'fullyReceived',
        shortClosed: false,
      },
    });
    expect(AdministrationPurchaseOrderClosedPayloadV1.parse(sent.payload)).toEqual(sent.payload);
    expect(mocks.closedRequest.mock.calls).toEqual(closedRequests.map((request) => [request]));
    expect(mocks.emit.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.closedRequest.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('names no warehouse and no branch whose lines were cancelled whole before then', async () => {
    const cut = order('issued');
    for (const line of cut.lines)
      if (line.deliveryWarehouseId === OTHER_STORE) line.cancelledQty = 5;
    await announcePurchaseOrderIssued(cut);
    expect(emitted().payload).toMatchObject({
      deliveryWarehouseIds: [String(STORE)],
      deliveryBranchIds: [String(BRANCH)],
    });
    mocks.emit.mockClear();
    await announcePurchaseOrderCancelled({ ...cut, status: 'cancelled' });
    expect(emitted().payload).toMatchObject({ deliveryBranchIds: [String(BRANCH)] });
  });

  it('says no name, no amount and no word of anyone’s', async () => {
    await announcePurchaseOrderSubmitted(order('pendingApproval'));
    await announcePurchaseOrderApproved(order('approved'));
    await announcePurchaseOrderRejected(order('rejected'));
    await announcePurchaseOrderIssued(order('issued'));
    await announcePurchaseOrderCancelled(order('cancelled'));
    await announcePurchaseOrderClosed(order('issued'), {
      ...order('closed'),
      closeReason: 'توقف المورد',
    });
    expect(mocks.emit).toHaveBeenCalledTimes(6);
    const said = JSON.stringify(mocks.emit.mock.calls);
    for (const kept of ['مكتبة النخيل', '27930', 'اعتذر', 'توقف']) expect(said).not.toContain(kept);
  });
});
