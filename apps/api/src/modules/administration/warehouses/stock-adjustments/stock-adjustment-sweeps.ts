// The daily sweep of the adjustments waiting on their chains (P5 plan §11.2; OD-61 A; ADR-041 decision
// 3): the module's scheduled task `administration.stockAdjustmentApprovals`, declared in the manifest.
// It is the sweep every document on a chain shares (`shared/approval-sweep.ts`), over the adjustments.
import { sweepApprovals } from '../../shared/approval-sweep';
import { stockAdjustmentApprovers } from './stock-adjustment-approval';
import { sendReminder, sendStuck } from './stock-adjustment-notices';
import type { AdministrationStockAdjustmentDoc } from './stock-adjustment.model';
import { administrationStockAdjustmentRepository as repository } from './stock-adjustment.repository';

class StockAdjustmentSweeps {
  /** One run over every adjustment waiting on its chain, at `now`: one instant, so one Cairo date. */
  async run(now: Date = new Date()): Promise<void> {
    await sweepApprovals<AdministrationStockAdjustmentDoc>(
      {
        name: 'the stock-adjustment sweep',
        noun: 'adjustment',
        idField: 'stockAdjustmentId',
        pageAfter: (lastId) => repository.pendingApprovalAfter(lastId),
        approversOf: stockAdjustmentApprovers,
        movedMessage: 'the department of a waiting stock adjustment no longer lies in its branch',
        remind: sendReminder,
        stuck: sendStuck,
      },
      now,
    );
  }
}

export const stockAdjustmentSweeps = new StockAdjustmentSweeps();
