// What a stock issue tells the rest of the system (P6 plan §10.3): one event, an in-process emit after its
// posting's commit, its payload written as an object literal, one key per line — the form the platform's
// publisher scan reads its keys in (design §8.1). Ids, the number, a count and the instant: no name, no item
// and no quantity. Nothing that happens to a draft is an event.
import { AdministrationEvents } from '@ecms/contracts';
import { emit } from '../../../../platform/kernel/event-bus';
import type { AdministrationStockIssueDoc } from './stock-issue.model';

/** Goods went out of a store, for the department that had asked, into somebody's hands. */
export const announceStockIssuePosted = async (doc: AdministrationStockIssueDoc): Promise<void> => {
  const { departmentId } = doc.recipient;
  await emit(AdministrationEvents.StockIssuePosted, {
    stockIssueId: String(doc._id),
    number: doc.number,
    branchId: String(doc.branchId),
    lineCount: doc.lines.length,
    warehouseId: String(doc.warehouseId),
    materialRequestId: String(doc.materialRequestId),
    departmentId: String(doc.department.departmentId),
    recipientEmployeeId: String(doc.recipientEmployeeId),
    recipientDepartmentId: departmentId === null ? null : String(departmentId),
    at: doc.postedAt?.toISOString() ?? null,
  });
};
