// Whom a supplier return tells, itself (P5 plan §11.1; P5.11b): the buyer of the order its goods came on,
// of every return posted, whether the order receives them again or has ended. The notice names the order
// and opens it, never the return, which a buyer may not open. Whose requests lose by it is the order's to
// find (`purchase-order-notices.ts`), for a return knows none.
//
// It goes after the posting's commit, best-effort: a notice must never undo a return that was rightly
// posted. The module's seed spec keeps its template seeded (RK-22).
import { AdministrationTemplates } from '@ecms/contracts';
import { notificationsService } from '../../../../platform/notifications';
import {
  buyerOf,
  purchaseOrderEntityRef,
  type AdministrationPurchaseOrderDoc,
} from '../../procurement/purchase-orders/index';
import { aboutDocument, numbered } from '../../shared/notices';

export const notifyBuyerReturned = async (order: AdministrationPurchaseOrderDoc): Promise<void> => {
  if (!numbered(order)) return;
  await notificationsService
    .notify({
      template: AdministrationTemplates.PurchaseOrderGoodsReturned,
      to: { userIds: buyerOf(order) },
      ...aboutDocument(order, purchaseOrderEntityRef),
    })
    .catch(() => undefined);
};
