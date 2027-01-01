// What a material request's writes leave behind, after the write (design §10.1–§10.2; P6 plan §10.1,
// §10.2): one audit row per act, then one `update` signal WITH its branch. The audit row announces itself to
// the organization-wide room only, since it names no branch, and a requester or a keeper whose key is a
// branch's joins that branch's room. The purchase request's shape.
import { type AuditChange } from '@ecms/contracts';
import { auditService } from '../../../../platform/audit';
import { publishAuditedChange } from '../../../../platform/realtime';
import { diffChanges } from '../../../../shared/utils/diff';
import type { AdministrationMaterialRequestDoc } from './material-request.model';

/** The audited request — a LITERAL pair, so the realtime registry's scan can classify it. */
export const materialRequestEntityRef = (id: string) => ({
  moduleId: 'administration',
  entityType: 'materialRequest',
  entityId: id,
});

/**
 * The request's facts as the trail compares them (design §10.1: lines summarized): whom it is for, by
 * their ids, the store it asks, and each line as its item's code, the unit it is counted in, by its id,
 * its quantity and its note. The snapshots' names are left out: they are the item's, the store's, the
 * branch's and HR's, whose permanent delete never rewrites the trail.
 */
export const materialRequestSnapshot = (
  doc: AdministrationMaterialRequestDoc,
): Record<string, unknown> => ({
  number: doc.number,
  status: doc.status,
  issueStatus: doc.issueStatus,
  branchId: String(doc.branchId),
  departmentId: String(doc.departmentId),
  requesterUserId: String(doc.requesterUserId),
  requesterEmployeeId: String(doc.requesterEmployeeId),
  warehouse: doc.warehouse.code,
  notes: doc.notes,
  lines: doc.lines.map(({ itemCode, unitId, qty, notes }) => ({
    itemCode,
    unitId: String(unitId),
    qty,
    notes,
  })),
});

/** The request's topic, WITH its branch: the organization room and that branch's room both. */
export const signalMaterialRequest = (id: string, branchId: string): void => {
  publishAuditedChange({
    entityRef: materialRequestEntityRef(id),
    action: 'update',
    at: new Date().toISOString(),
    branchId,
  });
};

/** One row of an act, then its signal. */
const recordAct = async (
  doc: AdministrationMaterialRequestDoc,
  action: 'create' | 'update' | 'cancel',
  changes: AuditChange[],
): Promise<void> => {
  const id = String(doc._id);
  await auditService.record({ entityRef: materialRequestEntityRef(id), action, changes });
  signalMaterialRequest(id, String(doc.branchId));
};

export const auditMaterialRequestCreated = async (
  doc: AdministrationMaterialRequestDoc,
): Promise<void> => {
  await recordAct(doc, 'create', diffChanges({}, materialRequestSnapshot(doc)));
};

/**
 * A draft edited: one `update` row and its signal — and nothing at all when the facts the trail compares
 * did not change (design §10.2), a save that only refreshed the snapshots.
 */
export const auditMaterialRequestEdited = async (
  before: AdministrationMaterialRequestDoc,
  after: AdministrationMaterialRequestDoc,
): Promise<void> => {
  const changes = diffChanges(materialRequestSnapshot(before), materialRequestSnapshot(after));
  if (changes.length > 0) await recordAct(after, 'update', changes);
};

/**
 * A cancel or a withdrawal (OD-28 A): one `cancel` row — the status's move and the reason, where the cancel
 * gave one; a draft that never took a number is ended without.
 */
export const auditMaterialRequestCancelled = async (
  before: AdministrationMaterialRequestDoc,
  after: AdministrationMaterialRequestDoc,
): Promise<void> => {
  await recordAct(after, 'cancel', [
    ...diffChanges({ status: before.status }, { status: after.status }),
    ...(after.cancelReason === null
      ? []
      : [{ field: 'reason', old: null, new: after.cancelReason }]),
  ]);
};

/** The `attachment` pseudo-field's value: the category the file was filed under, and its label. */
const attachmentFieldValue = (entry: { categoryKey: string; label: string }): string =>
  `${entry.categoryKey}:${entry.label}`;

/** A file linked to a draft: `attachment` from nothing to it. */
export const auditMaterialRequestAttachmentAdded = async (
  doc: AdministrationMaterialRequestDoc,
  entry: { categoryKey: string; label: string },
): Promise<void> => {
  await recordAct(doc, 'update', [
    { field: 'attachment', old: null, new: attachmentFieldValue(entry) },
  ]);
};

/** A file's link removed: `attachment` from it to nothing. */
export const auditMaterialRequestAttachmentRemoved = async (
  doc: AdministrationMaterialRequestDoc,
  entry: { categoryKey: string; label: string },
): Promise<void> => {
  await recordAct(doc, 'update', [
    { field: 'attachment', old: attachmentFieldValue(entry), new: null },
  ]);
};
