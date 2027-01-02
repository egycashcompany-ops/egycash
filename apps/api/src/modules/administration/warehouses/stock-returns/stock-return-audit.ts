// What a stock return's writes leave behind, after the write (design §10.1–§10.2; P6 plan §10.1, §10.2): one
// audit row per act, then one `update` signal WITH its store's branch — the audit row announces itself to the
// organization-wide room only, since it names no branch, and a keeper whose key is a branch's joins that
// branch's room. The supplier return's shape. A draft signals nothing else: it holds nothing of its issue and
// changes nothing of the request behind it, so neither has anything new to say. A posting's other signals, and
// its event, are its service's. Nobody is sent a notice.
import { type AuditChange } from '@ecms/contracts';
import { auditService } from '../../../../platform/audit';
import { publishAuditedChange } from '../../../../platform/realtime';
import { diffChanges } from '../../../../shared/utils/diff';
import type { AdministrationStockReturnDoc } from './stock-return.model';

/** The audited return — a LITERAL pair, so the realtime registry's scan can classify it. */
export const stockReturnEntityRef = (id: string) => ({
  moduleId: 'administration',
  entityType: 'stockReturn',
  entityId: id,
});

/**
 * The return's facts as the trail compares them (design §10.1: lines summarized): the issue it cites, who
 * handed the goods back, by their id, and each line as the issue's line that it brings back, by its id, for
 * an issue can hold two of one item; its item's code, the unit, by its id, its quantity, in what condition it
 * came and why. The snapshots' names are left out: they are the store's, the department's and HR's, whose
 * permanent delete never rewrites the trail.
 */
export const stockReturnSnapshot = (
  doc: AdministrationStockReturnDoc,
): Record<string, unknown> => ({
  number: doc.number,
  status: doc.status,
  branchId: String(doc.branchId),
  warehouse: doc.warehouse.code,
  stockIssue: doc.stockIssueNumber,
  returnedByEmployeeId: String(doc.returnedByEmployeeId),
  notes: doc.notes,
  lines: doc.lines.map(
    ({ issueLineId, itemCode, unitId, qty, condition, reasonCode, reason, notes }) => ({
      issueLineId: String(issueLineId),
      itemCode,
      unitId: String(unitId),
      qty,
      condition,
      reasonCode,
      reason,
      notes,
    }),
  ),
});

/** The return's topic, WITH its branch: the organization room and that branch's room both. */
export const signalStockReturn = (id: string, branchId: string): void => {
  publishAuditedChange({
    entityRef: stockReturnEntityRef(id),
    action: 'update',
    at: new Date().toISOString(),
    branchId,
  });
};

/** One row of an act, then its signal. */
const recordAct = async (
  after: AdministrationStockReturnDoc,
  action: 'create' | 'update' | 'cancel' | 'return',
  changes: AuditChange[],
): Promise<void> => {
  const id = String(after._id);
  await auditService.record({ entityRef: stockReturnEntityRef(id), action, changes });
  signalStockReturn(id, String(after.branchId));
};

export const auditStockReturnCreated = async (doc: AdministrationStockReturnDoc): Promise<void> => {
  await recordAct(doc, 'create', diffChanges({}, stockReturnSnapshot(doc)));
};

/**
 * A draft edited: one `update` row and its signal — and nothing at all when the facts the trail compares
 * did not change (design §10.2), a save that only refreshed a name.
 */
export const auditStockReturnEdited = async (
  before: AdministrationStockReturnDoc,
  after: AdministrationStockReturnDoc,
): Promise<void> => {
  const changes = diffChanges(stockReturnSnapshot(before), stockReturnSnapshot(after));
  if (changes.length > 0) await recordAct(after, 'update', changes);
};

/** A draft cancelled: one `cancel` row. It gives no reason, for a draft has told nobody. */
export const auditStockReturnCancelled = async (
  before: AdministrationStockReturnDoc,
  after: AdministrationStockReturnDoc,
): Promise<void> => {
  await recordAct(
    after,
    'cancel',
    diffChanges({ status: before.status }, { status: after.status }),
  );
};

/**
 * Goods came back (P6 plan §10.2): one `return` row, with the number the posting gave, the store, the issue
 * they came back of, who handed them back, by their id, and of each line what came, in what condition and why.
 */
export const auditStockReturnPosted = async (
  before: AdministrationStockReturnDoc,
  after: AdministrationStockReturnDoc,
): Promise<void> => {
  await recordAct(after, 'return', [
    ...diffChanges({ status: before.status }, { status: after.status }),
    { field: 'number', old: before.number, new: after.number },
    { field: 'warehouse', old: null, new: after.warehouse.code },
    { field: 'stockIssue', old: null, new: after.stockIssueNumber },
    { field: 'returnedByEmployeeId', old: null, new: String(after.returnedByEmployeeId) },
    {
      field: 'lines',
      old: null,
      new: after.lines.map(({ issueLineId, itemCode, qty, condition, reasonCode, reason }) => ({
        issueLineId: String(issueLineId),
        itemCode,
        qty,
        condition,
        reasonCode,
        reason,
      })),
    },
  ]);
};

/** The `attachment` pseudo-field's value: the category the file was filed under, and its label. */
const attachmentFieldValue = (entry: { categoryKey: string; label: string }): string =>
  `${entry.categoryKey}:${entry.label}`;

/** A file linked to a draft, or taken off it: one `update` row, `attachment` from or to nothing. */
export const auditStockReturnAttachmentAdded = async (
  doc: AdministrationStockReturnDoc,
  entry: { categoryKey: string; label: string },
): Promise<void> => {
  await recordAct(doc, 'update', [
    { field: 'attachment', old: null, new: attachmentFieldValue(entry) },
  ]);
};

export const auditStockReturnAttachmentRemoved = async (
  doc: AdministrationStockReturnDoc,
  entry: { categoryKey: string; label: string },
): Promise<void> => {
  await recordAct(doc, 'update', [
    { field: 'attachment', old: attachmentFieldValue(entry), new: null },
  ]);
};

/** The signed copy filed, replaced or withdrawn: one `update` row, its file's id old and new. */
export const auditStockReturnSignedCopy = async (
  before: AdministrationStockReturnDoc,
  after: AdministrationStockReturnDoc,
): Promise<void> => {
  const fileId = ({ signedCopy }: AdministrationStockReturnDoc): string | null =>
    signedCopy === null ? null : String(signedCopy.fileId);
  await recordAct(after, 'update', [
    { field: 'signedCopy', old: fileId(before), new: fileId(after) },
  ]);
};
