// The stock return's paper (P6 plan §8) — «مرتجع صرف» — as data; the browser composes and prints it. PURE — no
// database and no clock: a paper is what the return stored, its names those of the day it was posted, and it
// says no price, for whoever brought the goods signs it. No id is printed.
import { type AdministrationStockReturnPaperDto } from '@ecms/contracts';
import { dayOrNull } from '../../administration.mappers';
// `import type`: the model loads the database.
import type { AdministrationStockReturnDoc } from './stock-return.model';

/** The paper of a posted return. */
export const stockReturnPaper = (
  doc: AdministrationStockReturnDoc,
): AdministrationStockReturnPaperDto => ({
  number: doc.number,
  businessDate: dayOrNull(doc.businessDate),
  stockIssueNumber: doc.stockIssueNumber,
  departmentName: doc.department.departmentName ?? null,
  warehouse: { code: doc.warehouse.code, name: doc.warehouse.name, branchName: doc.branch.name },
  returnedByName: doc.returnedByName,
  lines: doc.lines.map((line) => ({
    itemCode: line.itemCode,
    itemName: line.itemName,
    unitName: line.unitName ?? null,
    qty: line.qty,
    condition: line.condition,
    reasonCode: line.reasonCode,
    reason: line.reason,
  })),
  notes: doc.notes,
  keeperName: doc.keeperName,
  postedByName: doc.postedByName,
});
