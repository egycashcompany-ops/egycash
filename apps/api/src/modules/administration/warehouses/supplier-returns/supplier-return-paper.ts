// The supplier return's paper (P5 plan §8.1) — «مرتجع مشتريات» — as data; the browser composes and prints it.
// PURE — no database and no clock: a paper is what the return stored, its names those of the day it was
// posted, and it says no price, for whoever takes the goods signs it.
import { type AdministrationSupplierReturnPaperDto } from '@ecms/contracts';
import { dayOrNull } from '../../administration.mappers';
// `import type`: the model loads the database.
import type { AdministrationSupplierReturnDoc } from './supplier-return.model';

/** The paper of a posted return. */
export const supplierReturnPaper = (
  doc: AdministrationSupplierReturnDoc,
): AdministrationSupplierReturnPaperDto => ({
  number: doc.number,
  businessDate: dayOrNull(doc.businessDate),
  goodsReceiptNumber: doc.goodsReceiptNumber,
  purchaseOrderNumber: doc.purchaseOrderNumber,
  supplier: { code: doc.supplier.code, name: doc.supplier.name },
  warehouse: { code: doc.warehouse.code, name: doc.warehouse.name, branchName: doc.branch.name },
  lines: doc.lines.map((line) => ({
    itemCode: line.itemCode,
    itemName: line.itemName,
    unitName: line.unitName ?? null,
    qty: line.qty,
    reasonCode: line.reasonCode,
    reason: line.reason,
  })),
  notes: doc.notes,
  keeperName: doc.keeperName,
  postedByName: doc.postedByName,
});
