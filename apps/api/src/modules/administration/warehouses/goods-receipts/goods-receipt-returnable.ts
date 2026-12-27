// What is left to return of one posted receipt (P5 plan §4.1, §7.9): what a supplier return starts from.
// Asked by whoever reads receipts and by whoever writes returns, each within the reach of that key alone:
// one key's reach is never lent to the other. It says no price, whatever else the reader may open (§9.3).
import {
  ErrorCodes,
  type AdministrationReturnableLinesDto,
  type AdministrationReturnableLinesQuery,
} from '@ecms/contracts';
import type { Types } from 'mongoose';
import { AppError, InternalError, NotFoundError } from '../../../../shared/errors';
import { hasPermission, scopeSelector, type AuthContext } from '../../../../shared/types';
import { purchaseOrderForReceipt, returnOutcomeOf } from '../../procurement/purchase-orders/index';
import { RETURN, VIEW } from './goods-receipt-lifecycle';
import { returnableOf, returningProblems } from './goods-receipt-rules';
import { goodsReceiptWithin } from './goods-receipt-returning';
import type {
  AdministrationGoodsReceiptDoc,
  AdministrationGoodsReceiptLineSub,
} from './goods-receipt.model';

/** What a return of one receipt starts from. */
export interface ReturnableReceipt {
  goodsReceiptId: Types.ObjectId;
  number: string;
  /** What would become of the quantity on the order as it stands. */
  outcome: AdministrationReturnableLinesDto['outcome'];
  /** The lines with something left, in the receipt's order. */
  lines: (AdministrationGoodsReceiptLineSub & { returnable: number })[];
}

/** The receipt as one of the reader's keys finds it: the first that does. */
const receiptFor = async (id: string, ctx: AuthContext): Promise<AdministrationGoodsReceiptDoc> => {
  for (const key of [VIEW, RETURN]) {
    if (!hasPermission(ctx, key)) continue;
    const found = await goodsReceiptWithin(id, scopeSelector(ctx, key));
    if (found !== null) return found;
  }
  throw new NotFoundError('goods receipt not found');
};

export const returnableLinesOf = async (
  { goodsReceiptId }: AdministrationReturnableLinesQuery,
  ctx: AuthContext,
): Promise<ReturnableReceipt> => {
  const receipt = await receiptFor(goodsReceiptId, ctx);
  const details = returningProblems(receipt, []);
  if (details.length > 0) {
    throw new AppError(
      ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
      422,
      'nothing goes back of this goods receipt',
      { details },
    );
  }
  const order = await purchaseOrderForReceipt(String(receipt.purchaseOrderId));
  if (order === null || receipt.number === null) {
    throw new InternalError(
      new Error(`goods receipt ${String(receipt._id)} is posted without its order or its number`),
    );
  }
  const left = returnableOf(receipt);
  return {
    goodsReceiptId: receipt._id,
    number: receipt.number,
    outcome: returnOutcomeOf(order),
    lines: receipt.lines.flatMap((line) => {
      const returnable = left.get(String(line._id)) ?? 0;
      return returnable > 0 ? [{ ...line, returnable }] : [];
    }),
  };
};
