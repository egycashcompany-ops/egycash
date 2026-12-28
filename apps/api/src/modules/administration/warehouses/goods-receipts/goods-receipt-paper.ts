// The goods receipt's paper (P5 plan §8.1) — «إذن استلام» — as data; the browser composes and prints it.
// PURE — no database and no clock: a paper is what the receipt stored, its names those of the day it was
// posted, and it says no price, for a keeper signs it (P5 plan §9.3).
import { type AdministrationGoodsReceiptPaperDto } from '@ecms/contracts';
import { dayOrNull } from '../../administration.mappers';
// `import type`: the model loads the database.
import type { AdministrationGoodsReceiptDoc } from './goods-receipt.model';

/** The paper; `printNumber` is null on a preview, whose draft has no number, day or name of its own. */
export const goodsReceiptPaper = (
  doc: AdministrationGoodsReceiptDoc,
  printNumber: number | null,
): AdministrationGoodsReceiptPaperDto => ({
  number: doc.number,
  businessDate: dayOrNull(doc.businessDate),
  status: doc.status,
  printNumber,
  purchaseOrderNumber: doc.purchaseOrderNumber,
  deliveryNoteNo: doc.deliveryNoteNo,
  supplier: { code: doc.supplier.code, name: doc.supplier.name },
  warehouse: { code: doc.warehouse.code, name: doc.warehouse.name, branchName: doc.branch.name },
  lines: doc.lines.map((line) => ({
    itemCode: line.itemCode,
    itemName: line.itemName,
    unitName: line.unitName ?? null,
    deliveredQty: line.qty,
    acceptedQty: line.acceptedQty,
    rejectedQty: line.rejectedQty,
    reasonCode: line.reasonCode,
    reason: line.reason,
  })),
  notes: doc.notes,
  keeperName: doc.keeperName,
  postedByName: doc.postedByName,
});
