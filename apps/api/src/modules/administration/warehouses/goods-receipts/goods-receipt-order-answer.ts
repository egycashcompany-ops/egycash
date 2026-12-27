// The receipts' answer to their order: "was one ever posted on you, and is one in draft?" (P5 plan §7.10).
// An order that something was received on is ended short, never cancelled, and none is ended over a draft
// that somebody may still post.
//
// A READ THAT FAILS, FAILS THE ACT that asked. "None" would let an order be cancelled over goods that are
// in the store.
import { directoryProfileService } from '../../../../platform/directory';
import {
  registerPurchaseOrderReceiptReader,
  type PurchaseOrderReceiptReader,
} from '../../procurement/purchase-orders/index';
import { standingOnOrder } from './goods-receipt-rules';
import { administrationGoodsReceiptRepository as repository } from './goods-receipt.repository';

/**
 * What stands on an order now, read on the caller's session when an act asks inside its transaction. The
 * names are read outside it, for nothing is decided on a name. Exported for the tests, which wrap it.
 */
export const goodsReceiptsOnOrder: PurchaseOrderReceiptReader = async (
  purchaseOrderId,
  session,
) => {
  const refs = await repository.standingOn(purchaseOrderId, session);
  const writers = refs.map(({ createdBy }) => String(createdBy));
  return standingOnOrder(refs, await directoryProfileService.resolve(writers));
};

registerPurchaseOrderReceiptReader(goodsReceiptsOnOrder);
