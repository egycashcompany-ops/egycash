// The orders' daily sweeps, each a task of its own, so that a failure in one holds back nothing of another.
//
// THE ORDERS WAITING ON THEIR CHAINS (P4 plan §11.2; OD-61 A; ADR-041 decision 3): the module's scheduled
// task `administration.purchaseOrderApprovals`, declared in the manifest. It is the sweep every document
// on a chain shares (`shared/approval-sweep.ts`), over the orders.
//
// THE LATE DELIVERIES (P5 plan §11.2; P5.11b): an order whose delivery date has passed with something still
// to come, told once to its buyer and to whoever receives at the stores it is to come to. The module's
// scheduled task `administration.lateDeliveries`, armed with the key that records a receipt (P5.12): before
// receipts were recorded every order past its date would have been called late, and its one notice used up.
//
// THE LATE ONE IS JUDGED TWICE, as the RFQs' sweep judges its own: its pages are read ahead of their sends,
// and the notice says that something is still to come, so an order found late is read once more just before
// it is told of. It only notifies, and its notices' keys name no day of the run, so a retry or a later
// morning sends nothing again, and a morning no run took place is made good by the next.
import { PO_RECEIVABLE } from '@ecms/contracts';
import { sweepApprovals } from '../../shared/approval-sweep';
import { cairoYmd, isExpired } from '../../shared/cairo-day';
import { runDailySweep } from '../../shared/daily-sweep';
import { purchaseOrderApprovers } from './purchase-order-approval';
import {
  sendDeliveryDueLate,
  sendDeliveryLate,
  sendReminder,
  sendStuck,
} from './purchase-order-notices';
import { toCome } from './purchase-order-rules';
import type { AdministrationPurchaseOrderDoc } from './purchase-order.model';
import {
  LATE_ORDER_PAGE,
  administrationPurchaseOrderRepository as repository,
} from './purchase-order.repository';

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

/**
 * Whether the order's delivery date is over on the Cairo day `today`, 'YYYY-MM-DD': from the day after it,
 * as the list of what is due at a store marks it. An order with no date is never late.
 */
export const deliveryLate = (
  { expectedDeliveryAt }: Pick<AdministrationPurchaseOrderDoc, 'expectedDeliveryAt'>,
  today: string,
): boolean => expectedDeliveryAt !== null && isExpired(expectedDeliveryAt, today);

/** What one order's sweep did: `late`, told now or by an earlier run, or why nobody was. */
type Swept = 'late' | 'notDue' | 'movedOn';

class LateDeliverySweeps {
  /** One run over every order that is still to bring something by a date, at `now`: one Cairo day. */
  async run(now: Date = new Date()): Promise<void> {
    const today = cairoYmd(now);
    await runDailySweep<AdministrationPurchaseOrderDoc, Swept>({
      name: 'the late-delivery sweep',
      noun: 'order',
      idField: 'purchaseOrderId',
      counts: { late: 0, notDue: 0, movedOn: 0 },
      pageSize: LATE_ORDER_PAGE,
      pageAfter: (lastId) => repository.datedAfter(lastId),
      sweep: (doc) => this.sweep(doc, today),
    });
  }

  private async sweep(doc: AdministrationPurchaseOrderDoc, today: string): Promise<Swept> {
    if (!deliveryLate(doc, today)) return 'notDue';
    const current = await repository.findById(String(doc._id));
    if (current === null || !PO_RECEIVABLE[current.status] || !deliveryLate(current, today)) {
      return 'movedOn';
    }
    const waiting = current.lines.filter((line) => toCome(line) > 0);
    if (waiting.length === 0) return 'movedOn';
    const branchIds = waiting.flatMap(({ deliveryBranchId }) =>
      deliveryBranchId === null ? [] : [String(deliveryBranchId)],
    );
    // Both are tried before either's failure fails the order: the buyer's template may be switched off, and
    // the keepers would never hear.
    const sends = [
      sendDeliveryLate(current),
      sendDeliveryDueLate(current, [...new Set(branchIds)]),
    ];
    await Promise.allSettled(sends);
    await Promise.all(sends);
    return 'late';
  }
}

export const lateDeliverySweeps = new LateDeliverySweeps();
