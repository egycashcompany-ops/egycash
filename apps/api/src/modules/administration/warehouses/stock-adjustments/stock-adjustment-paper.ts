// The stock adjustment's paper (P5 plan §8.1) — «تسوية مخزنية» — as data; the browser composes and prints it.
// PURE — no database and no clock: a paper is what the adjustment stored and what was decided of it, its
// names those of the day it was submitted. It says no price, as the adjustment itself holds none.
import { type AdministrationStockAdjustmentPaperDto } from '@ecms/contracts';
import { dayOrNull } from '../../administration.mappers';
import { approvalsOnPaper } from '../../shared/approval-trail';
// `import type`: the model loads the database.
import type { AdministrationStockAdjustmentDoc } from './stock-adjustment.model';

/** The paper of an adjustment that awaits its decision, or is posted. */
export const stockAdjustmentPaper = (
  doc: AdministrationStockAdjustmentDoc,
): AdministrationStockAdjustmentPaperDto => ({
  number: doc.number,
  businessDate: dayOrNull(doc.businessDate),
  status: doc.status,
  warehouse: { code: doc.warehouse.code, name: doc.warehouse.name, branchName: doc.branch.name },
  lines: doc.lines.map((line) => ({
    itemCode: line.itemCode,
    itemName: line.itemName,
    unitName: line.unitName ?? null,
    kind: line.kind,
    qty: line.qty,
    reasonCode: line.reasonCode,
    reason: line.reason,
  })),
  notes: doc.notes,
  // A return archived the round before it, so what it had approved is not on the paper.
  approvals: approvalsOnPaper(doc.approvalSteps),
  keeperName: doc.keeperName,
  submittedByName: doc.submittedByName,
});
