// Whom a goods receipt tells, itself (P5 plan §11.1; P5.11b): the buyer of its order, of every receipt
// posted on it, one that refused everything too, for its goods are still to come. The notice names the
// order and opens it, never the receipt, which a buyer may not open. Whose requests the goods were for is
// the order's to find (`purchase-order-notices.ts`), for a receipt knows none.
//
// It goes after the posting's commit, best-effort: a notice must never undo a receipt that was rightly
// posted. The module's seed spec keeps its template seeded (RK-22).
import { AdministrationTemplates } from '@ecms/contracts';
import { notificationsService } from '../../../../platform/notifications';
import {
  buyerOf,
  purchaseOrderEntityRef,
  type AdministrationPurchaseOrderDoc,
} from '../../procurement/purchase-orders/index';
import { aboutDocument, numbered } from '../../shared/notices';

export const notifyBuyerReceived = async (order: AdministrationPurchaseOrderDoc): Promise<void> => {
  if (!numbered(order)) return;
  await notificationsService
    .notify({
      template: AdministrationTemplates.PurchaseOrderGoodsReceived,
      to: { userIds: buyerOf(order) },
      ...aboutDocument(order, purchaseOrderEntityRef),
    })
    .catch(() => undefined);
};
