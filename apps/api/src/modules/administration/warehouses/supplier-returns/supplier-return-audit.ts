// What a supplier return's writes leave behind, after the write (design §10.1–§10.2; P5 plan §10): one audit
// row per act, then one `update` signal WITH its store's branch — the audit row announces itself to the
// organization-wide room only, since it names no branch, and a keeper whose key is a branch's joins that
// branch's room. The goods receipt's shape. A draft signals nothing else: it holds nothing of its receipt
// and changes nothing of its order, so neither has anything new to say. What a posting moved beside the
// return is signalled by the service, its event is `supplier-return-events.ts`'s, and whom it tells
// `supplier-return-notices.ts`'s.
import { type AuditChange } from '@ecms/contracts';
import { auditService } from '../../../../platform/audit';
import { publishAuditedChange } from '../../../../platform/realtime';
import { diffChanges } from '../../../../shared/utils/diff';
import type { GivenBackOrder } from '../../procurement/purchase-orders/index';
import type { AdministrationSupplierReturnDoc } from './supplier-return.model';

/** The audited return — a LITERAL pair, so the realtime registry's scan can classify it. */
export const supplierReturnEntityRef = (id: string) => ({
  moduleId: 'administration',
  entityType: 'supplierReturn',
  entityId: id,
});

/**
 * The return's facts as the trail compares them (design §10.1: lines summarized): each line as the receipt's
 * line that it gives back, by its id, for a receipt can hold two of one item; its item's code, the receipt's
 * unit, by its id, its quantity and why it goes back. No price is said at all: the trail is read by more than
 * those who see one (§9.3). The snapshots' names are left out: they are the store's, the supplier's and the
 * receipt's.
 */
export const supplierReturnSnapshot = (
  doc: AdministrationSupplierReturnDoc,
): Record<string, unknown> => ({
  number: doc.number,
  status: doc.status,
  branchId: String(doc.branchId),
  warehouse: doc.warehouse.code,
  goodsReceipt: doc.goodsReceiptNumber,
  notes: doc.notes,
  lines: doc.lines.map(({ grnLineId, itemCode, unitId, qty, reasonCode, reason, notes }) => ({
    grnLineId: String(grnLineId),
    itemCode,
    unitId: String(unitId),
    qty,
    reasonCode,
    reason,
    notes,
  })),
});

/** The return's topic, WITH its branch: the organization room and that branch's room both. */
export const signalSupplierReturn = (id: string, branchId: string): void => {
  publishAuditedChange({
    entityRef: supplierReturnEntityRef(id),
    action: 'update',
    at: new Date().toISOString(),
    branchId,
  });
};

/** One row of an act, then its signal. */
const recordAct = async (
  after: AdministrationSupplierReturnDoc,
  action: 'create' | 'update' | 'return' | 'cancel',
  changes: AuditChange[],
): Promise<void> => {
  const id = String(after._id);
  await auditService.record({ entityRef: supplierReturnEntityRef(id), action, changes });
  signalSupplierReturn(id, String(after.branchId));
};

export const auditSupplierReturnCreated = async (
  doc: AdministrationSupplierReturnDoc,
): Promise<void> => {
  await recordAct(doc, 'create', diffChanges({}, supplierReturnSnapshot(doc)));
};

/**
 * A draft edited: one `update` row and its signal — and nothing at all when the facts the trail compares
 * did not change (design §10.2), a save that only refreshed the store's name.
 */
export const auditSupplierReturnEdited = async (
  before: AdministrationSupplierReturnDoc,
  after: AdministrationSupplierReturnDoc,
): Promise<void> => {
  const changes = diffChanges(supplierReturnSnapshot(before), supplierReturnSnapshot(after));
  if (changes.length > 0) await recordAct(after, 'update', changes);
};

/**
 * A return posted: one `return` row — its number, what left which store against which receipt, and why, and
 * whether the order got it back. An order that had ended short handed the quantity on to its requests, so
 * each line says which, as `sources` found them.
 */
export const auditSupplierReturnPosted = async (
  before: AdministrationSupplierReturnDoc,
  after: AdministrationSupplierReturnDoc,
  sources: GivenBackOrder['sources'],
): Promise<void> => {
  const givenBackOf = (poLineId: string) =>
    sources
      .filter((source) => source.poLineId === poLineId)
      .map(({ purchaseRequestId, purchaseRequestNumber, prLineId, qty }) => ({
        purchaseRequest: purchaseRequestNumber ?? purchaseRequestId,
        prLineId,
        qty,
      }));
  await recordAct(after, 'return', [
    ...diffChanges({ status: before.status }, { status: after.status }),
    { field: 'number', old: before.number, new: after.number },
    { field: 'warehouse', old: null, new: after.warehouse.code },
    { field: 'goodsReceipt', old: null, new: after.goodsReceiptNumber },
    { field: 'gaveBack', old: before.gaveBack, new: after.gaveBack },
    {
      field: 'lines',
      old: null,
      new: after.lines.map(({ grnLineId, poLineId, itemCode, qty, reasonCode, reason }) => ({
        grnLineId: String(grnLineId),
        itemCode,
        qty,
        reasonCode,
        reason,
        ...(sources.length > 0 && { givenBack: givenBackOf(String(poLineId)) }),
      })),
    },
  ]);
};

/** A draft cancelled: one `cancel` row. It gives no reason, for a draft has told nobody. */
export const auditSupplierReturnCancelled = async (
  before: AdministrationSupplierReturnDoc,
  after: AdministrationSupplierReturnDoc,
): Promise<void> => {
  await recordAct(
    after,
    'cancel',
    diffChanges({ status: before.status }, { status: after.status }),
  );
};

/** The `attachment` pseudo-field's value: the category the file was filed under, and its label. */
const attachmentFieldValue = (entry: { categoryKey: string; label: string }): string =>
  `${entry.categoryKey}:${entry.label}`;

/** A file linked to a draft, or taken off it: one `update` row, `attachment` from or to nothing. */
export const auditSupplierReturnAttachmentAdded = async (
  doc: AdministrationSupplierReturnDoc,
  entry: { categoryKey: string; label: string },
): Promise<void> => {
  await recordAct(doc, 'update', [
    { field: 'attachment', old: null, new: attachmentFieldValue(entry) },
  ]);
};

export const auditSupplierReturnAttachmentRemoved = async (
  doc: AdministrationSupplierReturnDoc,
  entry: { categoryKey: string; label: string },
): Promise<void> => {
  await recordAct(doc, 'update', [
    { field: 'attachment', old: attachmentFieldValue(entry), new: null },
  ]);
};

/** The signed copy filed, replaced or withdrawn: one `update` row, its file's id old and new. */
export const auditSupplierReturnSignedCopy = async (
  before: AdministrationSupplierReturnDoc,
  after: AdministrationSupplierReturnDoc,
): Promise<void> => {
  const fileId = ({ signedCopy }: AdministrationSupplierReturnDoc): string | null =>
    signedCopy === null ? null : String(signedCopy.fileId);
  await recordAct(after, 'update', [
    { field: 'signedCopy', old: fileId(before), new: fileId(after) },
  ]);
};
