// The daily sweep of the orders waiting on their chains (P4 plan §11.2; OD-61 A; ADR-041 decision 3):
// the module's scheduled task `administration.purchaseOrderApprovals`, declared in the manifest. It is
// the sweep every document on a chain shares (`shared/approval-sweep.ts`), over the orders: a task of
// its own, so that a failure in one holds back nothing of another.
import { sweepApprovals } from '../../shared/approval-sweep';
import { purchaseOrderApprovers } from './purchase-order-approval';
import { sendReminder, sendStuck } from './purchase-order-notices';
import type { AdministrationPurchaseOrderDoc } from './purchase-order.model';
import { administrationPurchaseOrderRepository as repository } from './purchase-order.repository';

class PurchaseOrderSweeps {
  /** One run over every order waiting on its chain, at `now`: one instant, so one Cairo date. */
  async run(now: Date = new Date()): Promise<void> {
    await sweepApprovals<AdministrationPurchaseOrderDoc>(
      {
        name: 'the purchase-order sweep',
        noun: 'order',
        idField: 'purchaseOrderId',
        pageAfter: (lastId) => repository.pendingApprovalAfter(lastId),
        approversOf: purchaseOrderApprovers,
        movedMessage:
          'the department copy of a waiting purchase order no longer lies in its branch',
        remind: sendReminder,
        stuck: sendStuck,
      },
      now,
    );
  }
}

export const purchaseOrderSweeps = new PurchaseOrderSweeps();
