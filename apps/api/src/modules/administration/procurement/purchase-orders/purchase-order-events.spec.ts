// What a purchase order emits (P4 plan §10.3, §12.1; design §8.4): each helper's payload parses
// against its `…PayloadV1` and carries exactly the catalog's keys — the backstop of the one key per
// line rule, which the platform's publisher scan reads only where each key starts a line. P4.5: the
// submission, the approval, the rejection and the cancel; P4.6: the issue. The bus is mocked; the
// catalog is the contracts' own.
import {
  AdministrationEvents,
  AdministrationPurchaseOrderApprovedPayloadV1,
  AdministrationPurchaseOrderCancelledPayloadV1,
  AdministrationPurchaseOrderIssuedPayloadV1,
  AdministrationPurchaseOrderRejectedPayloadV1,
  AdministrationPurchaseOrderSubmittedPayloadV1,
  eventCatalogEntry,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationPurchaseOrderDoc } from './purchase-order.model';

const mocks = vi.hoisted(() => ({ emit: vi.fn() }));
vi.mock('../../../../platform/kernel/event-bus', () => ({ emit: mocks.emit }));

const {
  announcePurchaseOrderApproved,
  announcePurchaseOrderCancelled,
  announcePurchaseOrderIssued,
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

  it('a cancel: each delivery branch once, what had arrived, and never closed short in P4', async () => {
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
    const said = JSON.stringify(mocks.emit.mock.calls);
    for (const kept of ['مكتبة النخيل', '27930', 'اعتذر']) expect(said).not.toContain(kept);
  });
});
