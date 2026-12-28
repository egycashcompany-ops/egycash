// The receipts of one order, as its own page lists them (P5 plan §1.3, §4.1, §9.3): for whoever reads or
// approves orders, who need no key of receipts. The order is found as its record finds it, within the reach
// of either key and under the top bar's choice (ADR-028), and is otherwise answered as one that does not
// exist. Its receipts are then read whatever their branch, for it may deliver to stores of several.
//
// A RECEIPT OUT OF REACH TELLS MORE HERE THAN ELSEWHERE. The register leaves it out, and a draft under the
// same note's number is told its number and its status alone. Whoever reads an order is owed what became of
// it, and its lines name its stores already, so here a receipt says its store, its writer and its day, and
// holds back its id alone. No price is told to anybody, though the reader may see the order's.
import type { AdministrationOrderGoodsReceiptDto } from '@ecms/contracts';
import { directoryProfileService } from '../../../../platform/directory';
import { NotFoundError } from '../../../../shared/errors';
import type { AuthContext } from '../../../../shared/types';
import { purchaseOrderWithin } from '../../procurement/purchase-orders/index';
import { findsBranchOf } from '../../shared/branch-scope';
import { RETURN_VIEW, VIEW } from './goods-receipt-lifecycle';
import { goodsReceiptReturnsOf } from './goods-receipt-returns';
import { receiptOnOrderOf, returnOf } from './goods-receipt-rules';
import { administrationGoodsReceiptRepository as repository } from './goods-receipt.repository';

/** The drafts and the posted receipts of an order, the first begun first; none of those cancelled. */
export const receiptsOfOrder = async (
  purchaseOrderId: string,
  ctx: AuthContext,
): Promise<AdministrationOrderGoodsReceiptDto[]> => {
  if ((await purchaseOrderWithin(purchaseOrderId, ctx)) === null) {
    throw new NotFoundError('purchase order not found');
  }
  const refs = await repository.standingOn(purchaseOrderId);
  // One read of the returns and one of the names, for the whole list.
  const [returns, writers] = await Promise.all([
    goodsReceiptReturnsOf(refs.map(({ _id }) => String(_id))),
    directoryProfileService.resolve(refs.map(({ createdBy }) => String(createdBy))),
  ]);
  const opens = findsBranchOf(ctx, VIEW);
  const opensReturn = findsBranchOf(ctx, RETURN_VIEW);
  return refs.map((ref) =>
    receiptOnOrderOf(
      ref,
      writers,
      opens(ref.branchId),
      (returns.get(String(ref._id)) ?? []).map((sent) =>
        returnOf(sent, opensReturn(sent.branchId)),
      ),
    ),
  );
};
