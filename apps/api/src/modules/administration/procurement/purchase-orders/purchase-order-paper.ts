// The purchase order's paper (P4 plan §8.3) — «أمر شراء» — as data; the browser composes and prints it.
// PURE — no database and no clock: a paper is what the order stored and what was decided of it, and the
// service hands a draft's the signatories in force.
import {
  fromMinorUnits,
  scaleMinorUnits,
  sumMinorUnits,
  type AdministrationPurchaseOrderPaperDto,
  type AdministrationSignatoryDto,
} from '@ecms/contracts';
import {
  toAdministrationPurchaseOrderWarehouseDto,
  toAdministrationSupplierPartyDto,
} from '../../administration.mappers';
import type { AdministrationPurchaseOrderDoc } from './purchase-order.model';

const dayOf = (at: Date | null): string | null => at?.toISOString().slice(0, 10) ?? null;

/** The paper, over `signatories`; `printNumber` is null on a preview. */
export const purchaseOrderPaper = (
  doc: AdministrationPurchaseOrderDoc,
  signatories: readonly AdministrationSignatoryDto[],
  printNumber: number | null,
): AdministrationPurchaseOrderPaperDto => ({
  number: doc.number,
  businessDate: dayOf(doc.businessDate),
  status: doc.status,
  printNumber,
  rfqNumber: doc.rfqNumber,
  supplierQuoteRef: doc.supplierQuoteRef,
  supplier: toAdministrationSupplierPartyDto(doc),
  lines: doc.lines.map((line) => ({
    itemCode: line.itemCode,
    itemName: line.itemName,
    unitName: line.unitName ?? null,
    qty: line.qty,
    unitPrice: fromMinorUnits(line.unitPriceMinor),
    lineTotal: fromMinorUnits(line.lineTotalMinor),
    cancelledQty: line.cancelledQty,
    warehouse: toAdministrationPurchaseOrderWarehouseDto(line.deliveryWarehouse),
  })),
  currency: doc.currency,
  netTotal: fromMinorUnits(doc.totalMinor),
  adjustment: fromMinorUnits(doc.adjustmentMinor),
  adjustmentNote: doc.adjustmentNote,
  tax: fromMinorUnits(doc.taxMinor),
  finalTotal: fromMinorUnits(doc.finalTotalMinor),
  cancelledTotal: fromMinorUnits(
    sumMinorUnits(
      doc.lines.map(({ unitPriceMinor, cancelledQty }) =>
        scaleMinorUnits(unitPriceMinor, cancelledQty),
      ),
    ),
  ),
  expectedDeliveryAt: dayOf(doc.expectedDeliveryAt),
  deliveryTerms: doc.deliveryTerms,
  paymentTerms: doc.paymentTerms,
  notes: doc.notes,
  // A rung nobody stood on, or that a higher one answered for, has no decider to name.
  approvals: doc.approvalSteps.flatMap(({ outcome, stepLabel, deciderName, decidedAt }) =>
    outcome === 'approved'
      ? [{ stepLabel: stepLabel ?? null, deciderName, decidedAt: decidedAt.toISOString() }]
      : [],
  ),
  signatories: signatories.map(({ role, title, name }) => ({ role, title, name })),
  cancelledAt: doc.cancelledAt?.toISOString() ?? null,
});
