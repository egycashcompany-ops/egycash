// What a supplier return reads of the receipt it cites (P5 plan §4.2, §7.9), the receipt itself, whole; and
// what it takes back of it as it is posted, `returnedQty`, which nothing else moves. The one file through
// which a return meets a receipt, as `purchase-order-receiving.ts` is for a receipt and its order. What a
// return may take back is `returningProblems`, the receipts' own rule.
import { Types, type ClientSession } from 'mongoose';
import type { ScopeSelector } from '../../../../shared/types';
import type { AdministrationGoodsReceiptDoc } from './goods-receipt.model';
import { administrationGoodsReceiptRepository as repository } from './goods-receipt.repository';

/** Awaited by a return's posting before it opens its transaction, where a first write may build no collection. */
export const goodsReceiptsReady = repository.ensureCollection;

/** The receipt where `scope` finds it, or null: what a return is begun on, under the returns' own key. */
export const goodsReceiptWithin = async (
  id: string,
  scope: ScopeSelector,
): Promise<AdministrationGoodsReceiptDoc | null> => repository.findById(id, scope);

/**
 * The receipt of a return that is already written, or null; as the return's own transaction sees it, when
 * it is asked with one. NO SCOPE: the return was reached by its own branch, which is its receipt's.
 */
export const goodsReceiptForReturn = async (
  id: string,
  session?: ClientSession,
): Promise<AdministrationGoodsReceiptDoc | null> =>
  session === undefined ? repository.findById(id) : repository.inTransaction(id, session);

/**
 * What a posted return takes back of its receipt, in the return's transaction (P5 plan §7.9): each line's
 * `returnedQty` up by its own, all of them or none. Null when nothing matched: more than is left was asked
 * of a line, for a posted receipt stays posted. Which line, and what is left of it, `returningProblems`
 * says of the receipt read again on the same session.
 */
export const takeBackReturned = async (
  id: string,
  lines: readonly { grnLineId: string; qty: number }[],
  by: { userId: string },
  session: ClientSession,
): Promise<AdministrationGoodsReceiptDoc | null> =>
  repository.moveReturned(
    id,
    lines.map(({ grnLineId, qty }) => ({ lineId: new Types.ObjectId(grnLineId), qty })),
    by.userId,
    session,
  );
