// What a goods receipt tells the rest of the system (P5 plan §10.3): one event, an in-process emit after its
// posting's commit, its payload written as an object literal, one key per line — the form the platform's
// publisher scan reads its keys in (design §8.1). Ids, the number, a count, the instant and how far its
// order has come: no name, no word, no quantity and no price. Nothing that happens to a draft is an event;
// that the order closed with it is the orders' own to tell, after this one.
import {
  AdministrationEvents,
  type AdministrationPurchaseOrderReceiptStatus,
} from '@ecms/contracts';
import { emit } from '../../../../platform/kernel/event-bus';
import type { AdministrationGoodsReceiptDoc } from './goods-receipt.model';

/** Goods came into a store, or were all refused at its door (§7.2). */
export const announceGoodsReceiptPosted = async (
  doc: AdministrationGoodsReceiptDoc,
  receiptStatus: AdministrationPurchaseOrderReceiptStatus,
): Promise<void> => {
  await emit(AdministrationEvents.GoodsReceiptPosted, {
    goodsReceiptId: String(doc._id),
    number: doc.number,
    branchId: String(doc.branchId),
    lineCount: doc.lines.length,
    warehouseId: String(doc.warehouseId),
    supplierId: String(doc.supplierId),
    purchaseOrderId: String(doc.purchaseOrderId),
    purchaseOrderReceiptStatus: receiptStatus,
    at: doc.postedAt?.toISOString() ?? null,
  });
};
