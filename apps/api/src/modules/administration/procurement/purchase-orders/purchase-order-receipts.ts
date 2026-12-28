// "Was a goods receipt ever posted on this order, and is one in draft?" (P5 plan §7.10) — asked by the
// acts that end an order, since a cancel is for one that nothing was received on and a short-close for
// the others, and by the record, which offers one of the two.
//
// The goods receipts import the orders and never the other way round, so the question is inverted as
// "which orders buy for this request?" is (`purchase-request-orders.ts`): this file holds the reader
// that the goods receipts register at module load, and answers "never, and none" while nobody has.
import type { ClientSession } from 'mongoose';

/** What stands on an order. Never read from `receivedQty`: a receipt wholly refused leaves it at 0. */
export interface PurchaseOrderReceipts {
  /** The number of the latest posted receipt, one reversed since among them; null when none ever was. */
  posted: string | null;
  /** Each draft by its store's code, whoever wrote it, and the Cairo day it was written. */
  drafts: readonly { warehouseCode: string; writtenBy: string; day: string }[];
}

/** An act that writes on the answer asks inside its transaction; the record asks without one. */
export type PurchaseOrderReceiptReader = (
  purchaseOrderId: string,
  session?: ClientSession,
) => Promise<PurchaseOrderReceipts>;

export const NO_RECEIPTS: PurchaseOrderReceipts = { posted: null, drafts: [] };

let read: PurchaseOrderReceiptReader = () => Promise.resolve(NO_RECEIPTS);

/** Called once, at module load, by the feature that posts goods receipts. */
export const registerPurchaseOrderReceiptReader = (reader: PurchaseOrderReceiptReader): void => {
  read = reader;
};

/** What stands on the order now. A reader that fails, fails the act: it is never read as "none". */
export const purchaseOrderReceiptsOf: PurchaseOrderReceiptReader = (purchaseOrderId, session) =>
  read(purchaseOrderId, session);
