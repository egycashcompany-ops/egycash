// What an order's writes leave behind, after the write (design §10.1–§10.2; P4 plan §10): one audit
// row per act, then one `update` signal WITH the order's branch — the audit row announces itself to
// the organization-wide room only, since it names no branch, and a buyer whose key is a branch's
// joins that branch's room. The RFQ's shape.
import { auditService } from '../../../../platform/audit';
import { publishAuditedChange } from '../../../../platform/realtime';
import { diffChanges } from '../../../../shared/utils/diff';
import type { AdministrationPurchaseOrderDoc } from './purchase-order.model';

/** The audited order — a LITERAL pair, so the realtime registry's scan can classify it. */
export const purchaseOrderEntityRef = (id: string) => ({
  moduleId: 'administration',
  entityType: 'purchaseOrder',
  entityId: id,
});

/** A Cairo date, stored at UTC midnight, as its 'YYYY-MM-DD'. */
const day = (at: Date | null): string | null => at?.toISOString().slice(0, 10) ?? null;

/**
 * The order's facts as the trail compares them (design §10.1: lines summarized): each line as its
 * item's code, its quantity and price, its warehouse's code, its notes and what it buys for. The
 * snapshots' names are left out: they are the item's, the supplier's, the warehouse's and the
 * branch's. Money is in minor units, as it is stored.
 */
export const purchaseOrderSnapshot = (
  doc: AdministrationPurchaseOrderDoc,
): Record<string, unknown> => ({
  number: doc.number,
  status: doc.status,
  branchId: String(doc.branchId),
  rfq: doc.rfqNumber ?? (doc.rfqId === null ? null : String(doc.rfqId)),
  supplier: doc.supplier.code,
  expectedDeliveryAt: day(doc.expectedDeliveryAt),
  deliveryTerms: doc.deliveryTerms,
  paymentTerms: doc.paymentTerms,
  notes: doc.notes,
  totalMinor: doc.totalMinor,
  adjustmentMinor: doc.adjustmentMinor,
  adjustmentNote: doc.adjustmentNote,
  taxMinor: doc.taxMinor,
  finalTotalMinor: doc.finalTotalMinor,
  expiredOfferNote: doc.expiredOfferNote,
  lines: doc.lines.map((line) => ({
    itemCode: line.itemCode,
    qty: line.qty,
    unitPriceMinor: line.unitPriceMinor,
    deliveryWarehouse: line.deliveryWarehouse?.code ?? null,
    notes: line.notes,
    sources: line.sources.map((source) => ({
      purchaseRequest: source.purchaseRequestNumber ?? String(source.purchaseRequestId),
      prLineId: String(source.prLineId),
      qty: source.qty,
    })),
  })),
});

/** The order's topic, WITH its branch: the organization room and that branch's room both. */
export const signalPurchaseOrder = (id: string, branchId: string): void => {
  publishAuditedChange({
    entityRef: purchaseOrderEntityRef(id),
    action: 'update',
    at: new Date().toISOString(),
    branchId,
  });
};

/** A draft created: one `create` row, then its signal. */
export const auditPurchaseOrderCreated = async (
  doc: AdministrationPurchaseOrderDoc,
): Promise<void> => {
  const id = String(doc._id);
  await auditService.record({
    entityRef: purchaseOrderEntityRef(id),
    action: 'create',
    changes: diffChanges({}, purchaseOrderSnapshot(doc)),
  });
  signalPurchaseOrder(id, String(doc.branchId));
};

/**
 * A draft edited: one `update` row and its signal — and nothing at all when the facts the trail
 * compares did not change (design §10.2), a save that only refreshed the snapshots.
 */
export const auditPurchaseOrderEdited = async (
  before: AdministrationPurchaseOrderDoc,
  after: AdministrationPurchaseOrderDoc,
): Promise<void> => {
  const changes = diffChanges(purchaseOrderSnapshot(before), purchaseOrderSnapshot(after));
  if (changes.length === 0) return;
  const id = String(after._id);
  await auditService.record({ entityRef: purchaseOrderEntityRef(id), action: 'update', changes });
  signalPurchaseOrder(id, String(after.branchId));
};

/** An order cancelled: one `cancel` row — the status's move and the reason — then its signal. */
export const auditPurchaseOrderCancelled = async (
  before: AdministrationPurchaseOrderDoc,
  after: AdministrationPurchaseOrderDoc,
): Promise<void> => {
  const id = String(after._id);
  await auditService.record({
    entityRef: purchaseOrderEntityRef(id),
    action: 'cancel',
    changes: diffChanges(
      { status: before.status, reason: null },
      { status: after.status, reason: after.cancelReason },
    ),
  });
  signalPurchaseOrder(id, String(after.branchId));
};
