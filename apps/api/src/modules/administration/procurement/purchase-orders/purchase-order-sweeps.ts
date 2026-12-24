// The daily sweep of the orders waiting on their chains (P4 plan §11.2; OD-61 A; ADR-041 decision 3):
// the module's scheduled task `administration.purchaseOrderApprovals`, declared in the manifest. It is
// the purchase requests' sweep over the orders (`purchase-request-sweeps.ts`), a task of its own so that
// a failure in either holds back nothing of the other: whom an order waits on is reminded once its wait
// has crossed a Cairo day, and an order nobody can decide is reported.
//
// IT ONLY NOTIFIES: no order is written and no audit row recorded. The notices' keys name the order, the
// round's first unsettled rung and the Cairo date, so a rerun that day, a retry of a failed run, or the
// decision's stuck notice earlier that day sends nothing again.
import { logger } from '../../../../infrastructure/logging/logger';
import { PENDING_APPROVAL_PAGE } from '../../shared/approval-host';
import { remindsOn } from '../../shared/approval-trail';
import { firstUnsettledRung } from '../../shared/approvals';
import { cairoYmd } from '../../shared/cairo-day';
import { runDailySweep } from '../../shared/daily-sweep';
import { purchaseOrderApprovers } from './purchase-order-approval';
import { sendReminder, sendStuck } from './purchase-order-notices';
import type { AdministrationPurchaseOrderDoc } from './purchase-order.model';
import { administrationPurchaseOrderRepository as repository } from './purchase-order.repository';

/** What one order's sweep did: whom it told, or why nobody. */
type Swept = 'reminded' | 'stuck' | 'notDue' | 'copyMoved';

class PurchaseOrderSweeps {
  /** One run over every order waiting on its chain, at `now`: one instant, so one Cairo date. */
  async run(now: Date = new Date()): Promise<void> {
    const today = cairoYmd(now);
    await runDailySweep<AdministrationPurchaseOrderDoc, Swept>({
      name: 'the purchase-order sweep',
      noun: 'order',
      idField: 'purchaseOrderId',
      counts: { reminded: 0, stuck: 0, notDue: 0, copyMoved: 0 },
      pageSize: PENDING_APPROVAL_PAGE,
      pageAfter: (lastId) => repository.pendingApprovalAfter(lastId),
      sweep: (doc) => this.sweep(doc, today),
    });
  }

  /** One order: its approvers reminded, or, with none, the stuck notice — or nothing. */
  private async sweep(doc: AdministrationPurchaseOrderDoc, today: string): Promise<Swept> {
    const approvers = await purchaseOrderApprovers(doc);
    if (approvers === null) {
      // Every act on it is refused `copyMoved` until an operator's fix (design §7.6): nobody to tell.
      logger.warn(
        { module: 'administration', purchaseOrderId: String(doc._id) },
        'the department copy of a waiting purchase order no longer lies in its branch',
      );
      return 'copyMoved';
    }
    const stop = { firstUnsettled: firstUnsettledRung(doc.approvalSteps), cairoDay: today };
    if (approvers.length === 0) {
      await sendStuck(doc, stop);
      return 'stuck';
    }
    if (!remindsOn(doc, today)) return 'notDue';
    await sendReminder(doc, approvers, stop);
    return 'reminded';
  }
}

export const purchaseOrderSweeps = new PurchaseOrderSweeps();
