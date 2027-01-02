// The stock issue's paper (P6 plan §8) — «إذن صرف» — as data; the browser composes and prints it. PURE — no
// database and no clock: a paper is what the issue stored, its names those of the day it was posted, and it
// says no price, for whoever takes the goods signs it. No id is printed.
import { type AdministrationStockIssuePaperDto } from '@ecms/contracts';
import { dayOrNull } from '../../administration.mappers';
// `import type`: the model loads the database.
import type { AdministrationStockIssueDoc } from './stock-issue.model';

/** The paper; `printNumber` is null on a preview, whose draft has no number, day or poster of its own. */
export const stockIssuePaper = (
  doc: AdministrationStockIssueDoc,
  printNumber: number | null,
): AdministrationStockIssuePaperDto => ({
  number: doc.number,
  businessDate: dayOrNull(doc.businessDate),
  status: doc.status,
  printNumber,
  materialRequestNumber: doc.materialRequestNumber,
  departmentName: doc.department.departmentName ?? null,
  warehouse: { code: doc.warehouse.code, name: doc.warehouse.name, branchName: doc.branch.name },
  recipientName: doc.recipientName,
  recipient: {
    employeeCode: doc.recipient.employeeCode ?? null,
    jobTitle: doc.recipient.jobTitle ?? null,
    departmentName: doc.recipient.departmentName ?? null,
  },
  lines: doc.lines.map((line) => ({
    itemCode: line.itemCode,
    itemName: line.itemName,
    unitName: line.unitName ?? null,
    qty: line.qty,
    notes: line.notes,
  })),
  notes: doc.notes,
  keeperName: doc.keeperName,
  postedByName: doc.postedByName,
});
