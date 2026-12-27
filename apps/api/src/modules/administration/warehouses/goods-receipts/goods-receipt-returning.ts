// What a supplier return reads of the receipt it cites (P5 plan §4.2, §7.9): the receipt itself, whole. The
// one file through which a return meets a receipt, as `purchase-order-receiving.ts` is for a receipt and
// its order; what a return may take back of it is `returningProblems`, the receipts' own rule.
import type { ScopeSelector } from '../../../../shared/types';
import type { AdministrationGoodsReceiptDoc } from './goods-receipt.model';
import { administrationGoodsReceiptRepository as repository } from './goods-receipt.repository';

/** The receipt where `scope` finds it, or null: what a return is begun on, under the returns' own key. */
export const goodsReceiptWithin = async (
  id: string,
  scope: ScopeSelector,
): Promise<AdministrationGoodsReceiptDoc | null> => repository.findById(id, scope);

/**
 * The receipt of a return that is already written, or null. NO SCOPE: the return was reached by its own
 * branch, which is its receipt's.
 */
export const goodsReceiptForReturn = async (
  id: string,
): Promise<AdministrationGoodsReceiptDoc | null> => repository.findById(id);
