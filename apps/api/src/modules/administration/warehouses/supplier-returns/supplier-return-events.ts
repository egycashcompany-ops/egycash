// What a supplier return tells the rest of the system (P5 plan §10.3): one event, an in-process emit after
// its posting's commit, its payload written as an object literal, one key per line — the form the
// platform's publisher scan reads its keys in (design §8.1). Ids, the number, a count, the instant and the
// reasons by their codes: no name, no word, no quantity and no price. Nothing that happens to a draft is an
// event, nor is an order that a correction opens again: `entryError` among the reasons says that.
import { AdministrationEvents } from '@ecms/contracts';
import { emit } from '../../../../platform/kernel/event-bus';
import type { AdministrationSupplierReturnDoc } from './supplier-return.model';

/** Goods went back to their supplier, or a receipt entered in error was put right (§7.2). */
export const announceSupplierReturnPosted = async (
  doc: AdministrationSupplierReturnDoc,
): Promise<void> => {
  await emit(AdministrationEvents.SupplierReturnPosted, {
    supplierReturnId: String(doc._id),
    number: doc.number,
    branchId: String(doc.branchId),
    lineCount: doc.lines.length,
    warehouseId: String(doc.warehouseId),
    supplierId: String(doc.supplierId),
    goodsReceiptId: String(doc.goodsReceiptId),
    purchaseOrderId: String(doc.purchaseOrderId),
    reasonCodes: [...new Set(doc.lines.map(({ reasonCode }) => reasonCode))],
    at: doc.postedAt?.toISOString() ?? null,
  });
};
