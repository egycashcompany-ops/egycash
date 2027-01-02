// What a stock return tells the rest of the system (P6 plan §10.3): one event, an in-process emit after its
// posting's commit, its payload written as an object literal, one key per line — the form the platform's
// publisher scan reads its keys in (design §8.1). Ids, the number, a count and the instant: no name, no
// quantity, no condition and no reason. Nothing that happens to a draft is an event.
import { AdministrationEvents } from '@ecms/contracts';
import { emit } from '../../../../platform/kernel/event-bus';
// `import type`: the issues' index loads the database, and nothing here asks it.
import type { AdministrationStockIssueDoc } from '../stock-issues/index';
import type { AdministrationStockReturnDoc } from './stock-return.model';

/** Goods of a stock issue came back to its store. Whose department had them is the issue's to say. */
export const announceStockReturnPosted = async (
  doc: AdministrationStockReturnDoc,
  { recipient }: Pick<AdministrationStockIssueDoc, 'recipient'>,
): Promise<void> => {
  await emit(AdministrationEvents.StockReturnPosted, {
    stockReturnId: String(doc._id),
    number: doc.number,
    branchId: String(doc.branchId),
    lineCount: doc.lines.length,
    warehouseId: String(doc.warehouseId),
    stockIssueId: String(doc.stockIssueId),
    departmentId: String(doc.department.departmentId),
    recipientDepartmentId: recipient.departmentId === null ? null : String(recipient.departmentId),
    at: doc.postedAt?.toISOString() ?? null,
  });
};
