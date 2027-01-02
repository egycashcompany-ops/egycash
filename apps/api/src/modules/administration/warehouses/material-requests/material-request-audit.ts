// What a material request's writes leave behind, after the write (design §10.1–§10.2; P6 plan §10.1,
// §10.2): one audit row per act, then one `update` signal WITH its branch. The audit row announces itself to
// the organization-wide room only, since it names no branch, and a requester or a keeper whose key is a
// branch's joins that branch's room. The purchase request's shape.
import { type AuditChange } from '@ecms/contracts';
import { auditService } from '../../../../platform/audit';
import { publishAuditedChange } from '../../../../platform/realtime';
import { diffChanges } from '../../../../shared/utils/diff';
import { type Cut, type FoldedLine } from '../../shared/line-cuts';
import { NOBODY } from '../../shared/nobody';
import type { IssuedMaterialRequest } from './material-request-issuing';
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

/** One row of an act, by whoever asked for it unless `actor` says otherwise, then its signal. */
const recordAct = async (
  doc: AdministrationMaterialRequestDoc,
  action: 'create' | 'update' | 'statusChange' | 'approvalDecision' | 'cancel' | 'complete',
  changes: AuditChange[],
  actor?: typeof NOBODY,
): Promise<void> => {
  const id = String(doc._id);
  await auditService.record({
    ...{ entityRef: materialRequestEntityRef(id), action, changes },
    ...(actor === undefined ? {} : { actor }),
  });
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

/** A draft left for its chain: the status's move, and the number when this submission took it. */
export const auditMaterialRequestSubmitted = async (
  before: AdministrationMaterialRequestDoc,
  after: AdministrationMaterialRequestDoc,
): Promise<void> => {
  const facts = ({ status, number }: AdministrationMaterialRequestDoc) => ({ status, number });
  await recordAct(after, 'statusChange', diffChanges(facts(before), facts(after)));
};

/** What an act took of the request's lines, each as its item's code and the amount. */
const cutLines = (
  { lines }: AdministrationMaterialRequestDoc,
  cuts: readonly Cut[],
): { itemCode: string | undefined; qty: number }[] => {
  const codeOf = new Map(lines.map(({ _id, itemCode }) => [String(_id), itemCode]));
  return cuts.map(({ lineId, qty }) => ({ itemCode: codeOf.get(lineId.toLowerCase()), qty }));
};

/**
 * A decision on a rung, any rung (OD-82 A): the status's move when it settled the chain, the engine's own
 * changes as it returned them, for it wrote none itself (ADR-041 decision 7), then the type, the comment and
 * each cut as its line's item code and the amount removed. Every rung it settled is in `approvalSteps`.
 */
export const auditMaterialRequestDecided = async (
  before: AdministrationMaterialRequestDoc,
  after: AdministrationMaterialRequestDoc,
  decision: {
    auditChanges: readonly AuditChange[];
    requestType: string;
    comment: string | null;
    cuts: readonly Cut[];
  },
): Promise<void> => {
  const cuts = cutLines(before, decision.cuts);
  await recordAct(after, 'approvalDecision', [
    ...diffChanges({ status: before.status }, { status: after.status }),
    ...decision.auditChanges,
    { field: 'requestType', old: null, new: decision.requestType },
    { field: 'comment', old: null, new: decision.comment },
    ...(cuts.length === 0 ? [] : [{ field: 'cuts', old: null, new: cuts }]),
  ]);
};

/**
 * A return for amendment (OD-72 B): back to draft, the reason, the round it archived and, where approvers
 * had cut a line, its item's code with its quantity before and after, 0 for a line removed.
 */
export const auditMaterialRequestReturned = async (
  before: AdministrationMaterialRequestDoc,
  after: AdministrationMaterialRequestDoc,
  { reason, round, folded }: { reason: string; round: number; folded: readonly FoldedLine[] },
): Promise<void> => {
  await recordAct(after, 'statusChange', [
    ...diffChanges({ status: before.status }, { status: after.status }),
    { field: 'reason', old: null, new: reason },
    { field: 'round', old: null, new: round },
    ...(folded.length === 0 ? [] : [{ field: 'folded', old: null, new: [...folded] }]),
  ]);
};

/**
 * A cancel or a withdrawal (OD-28 A): one `cancel` row — the status's move and the reason, where the cancel
 * gave one; a person ends a draft that never took a number without. One that a scheduled task did names that
 * task as its `source`, and no person as its actor (P6 plan §7.10).
 */
export const auditMaterialRequestCancelled = async (
  before: Pick<AdministrationMaterialRequestDoc, 'status'>,
  after: AdministrationMaterialRequestDoc,
  source: string | null = null,
): Promise<void> => {
  await recordAct(
    after,
    'cancel',
    [
      ...diffChanges({ status: before.status }, { status: after.status }),
      ...(after.cancelReason === null
        ? []
        : [{ field: 'reason', old: null, new: after.cancelReason }]),
      ...(source === null ? [] : [{ field: 'source', old: null, new: source }]),
    ],
    source === null ? undefined : NOBODY,
  );
};

/**
 * A cancel of what is left of it (P6 plan §10.2): one `cancel` row that says its scope, since the request
 * itself is not cancelled; the key it was done under, which tells a department's cut from what its store
 * could not give; each line as its item's code and the quantity; what was issued of it and its status, where
 * nothing was left and that closed it; and the reason.
 */
export const auditMaterialRequestRemainderCancelled = async (
  before: AdministrationMaterialRequestDoc,
  after: AdministrationMaterialRequestDoc,
  { permission, cuts }: { permission: string; cuts: readonly Cut[] },
): Promise<void> => {
  const facts = ({ status, issueStatus }: AdministrationMaterialRequestDoc) => ({
    status,
    issueStatus,
  });
  await recordAct(after, 'cancel', [
    { field: 'scope', old: null, new: 'remainder' },
    { field: 'permission', old: null, new: permission },
    { field: 'lines', old: null, new: cutLines(before, cuts) },
    ...diffChanges(facts(before), facts(after)),
    { field: 'reason', old: null, new: after.remainderCancelReason },
  ]);
};

/**
 * What a posted stock issue leaves on its request, after its commit (P6 plan §10.1, §10.2). One that still has
 * something to issue takes no row: its status did not change, and the issue's own row says what went out. One
 * that the issue completed takes one `complete` row, with the issue's id and number. Its signal either way.
 */
export const auditMaterialRequestIssued = async (
  { request, closed }: IssuedMaterialRequest,
  stockIssue: { id: string; number: string },
): Promise<void> => {
  if (!closed) {
    signalMaterialRequest(String(request._id), String(request.branchId));
    return;
  }
  await recordAct(request, 'complete', [
    // Goods are issued of an approved request alone.
    { field: 'status', old: 'approved', new: request.status },
    { field: 'stockIssue', old: null, new: { ...stockIssue } },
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
