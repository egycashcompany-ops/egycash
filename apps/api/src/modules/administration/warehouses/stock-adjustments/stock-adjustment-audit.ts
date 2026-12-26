// What an adjustment's writes leave behind, after the write (design §10.1–§10.2; P5 plan §10): one audit
// row per act, then one `update` signal WITH its store's branch — the audit row announces itself to the
// organization-wide room only, since it names no branch, and a keeper whose key is a branch's joins that
// branch's room. The purchase order's shape.
import { type AuditChange } from '@ecms/contracts';
import { auditService } from '../../../../platform/audit';
import { publishAuditedChange } from '../../../../platform/realtime';
import { diffChanges } from '../../../../shared/utils/diff';
import type { AdministrationStockAdjustmentDoc } from './stock-adjustment.model';

/** The audited adjustment — a LITERAL pair, so the realtime registry's scan can classify it. */
export const stockAdjustmentEntityRef = (id: string) => ({
  moduleId: 'administration',
  entityType: 'stockAdjustment',
  entityId: id,
});

/**
 * The adjustment's facts as the trail compares them (design §10.1: lines summarized): each line as its
 * item's code, what it does to the stock, its quantity and its reason. The snapshots' names are left
 * out: they are the item's, the store's and the branch's.
 */
export const stockAdjustmentSnapshot = (
  doc: AdministrationStockAdjustmentDoc,
): Record<string, unknown> => ({
  number: doc.number,
  status: doc.status,
  branchId: String(doc.branchId),
  warehouse: doc.warehouse.code,
  notes: doc.notes,
  lines: doc.lines.map(({ itemCode, kind, qty, reasonCode, reason, notes }) => ({
    itemCode,
    kind,
    qty,
    reasonCode,
    reason,
    notes,
  })),
});

/** The adjustment's topic, WITH its branch: the organization room and that branch's room both. */
export const signalStockAdjustment = (id: string, branchId: string): void => {
  publishAuditedChange({
    entityRef: stockAdjustmentEntityRef(id),
    action: 'update',
    at: new Date().toISOString(),
    branchId,
  });
};

/** One row of an act, then its signal. */
const recordAct = async (
  after: AdministrationStockAdjustmentDoc,
  action: 'create' | 'update' | 'cancel',
  changes: AuditChange[],
): Promise<void> => {
  const id = String(after._id);
  await auditService.record({ entityRef: stockAdjustmentEntityRef(id), action, changes });
  signalStockAdjustment(id, String(after.branchId));
};

export const auditStockAdjustmentCreated = async (
  doc: AdministrationStockAdjustmentDoc,
): Promise<void> => {
  await recordAct(doc, 'create', diffChanges({}, stockAdjustmentSnapshot(doc)));
};

/**
 * A draft edited: one `update` row and its signal — and nothing at all when the facts the trail compares
 * did not change (design §10.2), a save that only refreshed the snapshots.
 */
export const auditStockAdjustmentEdited = async (
  before: AdministrationStockAdjustmentDoc,
  after: AdministrationStockAdjustmentDoc,
): Promise<void> => {
  const changes = diffChanges(stockAdjustmentSnapshot(before), stockAdjustmentSnapshot(after));
  if (changes.length > 0) await recordAct(after, 'update', changes);
};

/** An adjustment cancelled: one `cancel` row — the status's move and the reason. */
export const auditStockAdjustmentCancelled = async (
  before: AdministrationStockAdjustmentDoc,
  after: AdministrationStockAdjustmentDoc,
): Promise<void> => {
  await recordAct(
    after,
    'cancel',
    diffChanges(
      { status: before.status, reason: null },
      { status: after.status, reason: after.cancelReason },
    ),
  );
};

/** The `attachment` pseudo-field's value: the category the file was filed under, and its label. */
const attachmentFieldValue = (entry: { categoryKey: string; label: string }): string =>
  `${entry.categoryKey}:${entry.label}`;

/** A file linked to a draft, or taken off it: one `update` row, `attachment` from or to nothing. */
export const auditStockAdjustmentAttachmentAdded = async (
  doc: AdministrationStockAdjustmentDoc,
  entry: { categoryKey: string; label: string },
): Promise<void> => {
  await recordAct(doc, 'update', [
    { field: 'attachment', old: null, new: attachmentFieldValue(entry) },
  ]);
};

export const auditStockAdjustmentAttachmentRemoved = async (
  doc: AdministrationStockAdjustmentDoc,
  entry: { categoryKey: string; label: string },
): Promise<void> => {
  await recordAct(doc, 'update', [
    { field: 'attachment', old: attachmentFieldValue(entry), new: null },
  ]);
};
