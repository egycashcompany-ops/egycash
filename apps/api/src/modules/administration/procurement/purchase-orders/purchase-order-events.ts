// What a purchase order tells the rest of the system (P4 plan §10.3): one emitting helper per event,
// each an in-process emit after the act's commit, its payload written as an object literal, one key
// per line — the form the platform's publisher scan reads its keys in (design §8.1). Ids, the number
// and a count: no name, no word and no amount. Nothing that happens to a draft is an event, nor is a
// return, a decision that does not settle the chain, or a cancel of a remainder that ends nothing.
import { AdministrationEvents } from '@ecms/contracts';
import { emit } from '../../../../platform/kernel/event-bus';
import { endedShort } from './purchase-order-rules';
import type { AdministrationPurchaseOrderDoc } from './purchase-order.model';

/** An order sent to its band's chain, its quantities claimed (design §5.6 row 2). */
export const announcePurchaseOrderSubmitted = async (
  doc: AdministrationPurchaseOrderDoc,
): Promise<void> => {
  await emit(AdministrationEvents.PurchaseOrderSubmitted, {
    purchaseOrderId: String(doc._id),
    number: doc.number,
    branchId: String(doc.branchId),
    lineCount: doc.lines.length,
    supplierId: String(doc.supplierId),
    status: doc.status,
  });
};

/** Its chain approved the order (design §5.6 row 3). */
export const announcePurchaseOrderApproved = async (
  doc: AdministrationPurchaseOrderDoc,
): Promise<void> => {
  await emit(AdministrationEvents.PurchaseOrderApproved, {
    purchaseOrderId: String(doc._id),
    number: doc.number,
    branchId: String(doc.branchId),
    lineCount: doc.lines.length,
    supplierId: String(doc.supplierId),
    status: doc.status,
  });
};

/** Its chain rejected the order (row 4), whose quantities went back to its requests. */
export const announcePurchaseOrderRejected = async (
  doc: AdministrationPurchaseOrderDoc,
): Promise<void> => {
  await emit(AdministrationEvents.PurchaseOrderRejected, {
    purchaseOrderId: String(doc._id),
    number: doc.number,
    branchId: String(doc.branchId),
    lineCount: doc.lines.length,
    supplierId: String(doc.supplierId),
    status: doc.status,
  });
};

/**
 * Where an order's goods are to go: the warehouses its lines name, or their branches, each once. A
 * line cancelled in full before then brings nothing anywhere.
 */
const deliveredTo = (
  { lines }: AdministrationPurchaseOrderDoc,
  field: 'deliveryWarehouseId' | 'deliveryBranchId',
): string[] => [
  ...new Set(
    lines.flatMap(({ [field]: id, qty, cancelledQty }) =>
      id === null || cancelledQty >= qty ? [] : [String(id)],
    ),
  ),
];

/** An approved order sent to its supplier (row 6), and where its goods are to go. */
export const announcePurchaseOrderIssued = async (
  doc: AdministrationPurchaseOrderDoc,
): Promise<void> => {
  await emit(AdministrationEvents.PurchaseOrderIssued, {
    purchaseOrderId: String(doc._id),
    number: doc.number,
    branchId: String(doc.branchId),
    lineCount: doc.lines.length,
    supplierId: String(doc.supplierId),
    deliveryWarehouseIds: deliveredTo(doc, 'deliveryWarehouseId'),
    deliveryBranchIds: deliveredTo(doc, 'deliveryBranchId'),
  });
};

/** An order cancelled once it had been submitted (rows 10 to 12), and where its goods were to go. */
export const announcePurchaseOrderCancelled = async (
  doc: AdministrationPurchaseOrderDoc,
): Promise<void> => {
  await emit(AdministrationEvents.PurchaseOrderCancelled, {
    purchaseOrderId: String(doc._id),
    number: doc.number,
    branchId: String(doc.branchId),
    lineCount: doc.lines.length,
    supplierId: String(doc.supplierId),
    deliveryBranchIds: deliveredTo(doc, 'deliveryBranchId'),
    receiptStatus: doc.receiptStatus,
    // An order that ends short is closed, never cancelled.
    shortClosed: false,
  });
};

/**
 * An issued order closed (rows 7 and 8), by the goods receipt that completed it or short, and where its
 * goods were to go, read from the order before that act: what an end cuts goes nowhere after it.
 */
export const announcePurchaseOrderClosed = async (
  before: AdministrationPurchaseOrderDoc,
  after: AdministrationPurchaseOrderDoc,
): Promise<void> => {
  await emit(AdministrationEvents.PurchaseOrderClosed, {
    purchaseOrderId: String(after._id),
    number: after.number,
    branchId: String(after.branchId),
    lineCount: after.lines.length,
    supplierId: String(after.supplierId),
    deliveryBranchIds: deliveredTo(before, 'deliveryBranchId'),
    receiptStatus: after.receiptStatus,
    shortClosed: endedShort(after),
  });
};
