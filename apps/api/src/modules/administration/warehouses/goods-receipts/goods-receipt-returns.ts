// "Which returns were posted of these receipts?" (P5 plan §6.12, §7.9) — asked by a receipt's record, which
// says what became of the goods it took in.
//
// The supplier returns import the receipts and never the other way round, so the question is inverted as
// "what stands on this order?" is (`purchase-order-receipts.ts`): this file holds the reader that the
// returns register at module load, and answers "none" while nobody has.
import type { AdministrationSupplierReturnReason } from '@ecms/contracts';

/** A posted return, as the record of its receipt names it. */
export interface GoodsReceiptReturnRef {
  id: string;
  number: string;
  postedAt: Date;
  /** Its store's branch, by which a reader's key of returns opens it. */
  branchId: string;
  gaveBack: boolean;
  /** Its lines' reasons. */
  reasonCodes: readonly AdministrationSupplierReturnReason[];
}

/** The posted returns of many receipts at once, by the receipt's id, each receipt's the oldest first. */
export type GoodsReceiptReturnReader = (
  goodsReceiptIds: readonly string[],
) => Promise<ReadonlyMap<string, readonly GoodsReceiptReturnRef[]>>;

let read: GoodsReceiptReturnReader = () => Promise.resolve(new Map());

/** Called once, at module load, by the feature that posts supplier returns. */
export const registerGoodsReceiptReturnReader = (reader: GoodsReceiptReturnReader): void => {
  read = reader;
};

/** What was returned of these receipts. A reader that fails, fails the read: it is never "none". */
export const goodsReceiptReturnsOf: GoodsReceiptReturnReader = (goodsReceiptIds) =>
  read(goodsReceiptIds);
