// What a purchase request's writes leave behind, after the write (design §9.1, §10.1–§10.2): one
// audit row per act under its §10.2 verb — a decision's under `approvalDecision` (OD-82 A, P2.4) —
// and, after EVERY act, whatever its verb, one `update` signal WITH the request's branch.
//
// Why a signal after every act: the audit row announces itself to the organization-wide room only
// (it names no branch), and a requester holds `.view` at department scope, which joins only their
// branch's room (OD-16 A). Without the branch signal, a draft saved, a decision taken or a request
// cancelled in their branch would refresh nobody's screen there. Later verbs — `statusChange`,
// `approvalDecision`, `cancel` — are not all broadcast, so the signal is what carries them (P2 plan
// §10.1). IT's `signalConsumable` precedent, as the warehouse's.
import { type AuditChange } from '@ecms/contracts';
import { auditService } from '../../../../platform/audit';
import { publishAuditedChange } from '../../../../platform/realtime';
import { diffChanges } from '../../../../shared/utils/diff';
import type { FoldedLine } from '../../shared/line-cuts';
import { NOBODY } from '../../shared/nobody';
import type { AdministrationPurchaseRequestDoc } from './purchase-request.model';

/** The audited request — a LITERAL pair, so the realtime registry's scan can classify it. */
export const purchaseRequestEntityRef = (id: string) => ({
  moduleId: 'administration',
  entityType: 'purchaseRequest',
  entityId: id,
});

/** A stored date-only value as its Cairo day, 'YYYY-MM-DD'. */
const dayOf = (date: Date | null): string | null =>
  date === null ? null : date.toISOString().slice(0, 10);

/**
 * The request's facts as the trail compares them (design §10.1: lines summarized). Ids for the
 * references and the requester — the trail is a security record HR's permanent delete never
 * rewrites, so it copies no person's name, only the id the request already holds — and each line
 * as its item's code, its quantity and its notes: what a reader of the trail asks of a draft's
 * edit. The snapshots' names are left out; they are the item's and the branch's, read from them.
 */
export const purchaseRequestSnapshot = (
  doc: AdministrationPurchaseRequestDoc,
): Record<string, unknown> => ({
  number: doc.number,
  status: doc.status,
  orderStatus: doc.orderStatus,
  branchId: String(doc.branchId),
  departmentId: String(doc.departmentId),
  requesterUserId: String(doc.requesterUserId),
  requesterEmployeeId: String(doc.requesterEmployeeId),
  neededBy: dayOf(doc.neededBy),
  justification: doc.justification,
  notes: doc.notes,
  lines: doc.lines.map((line) => ({ itemCode: line.itemCode, qty: line.qty, notes: line.notes })),
});

/** The request's topic, WITH its branch: the organization room and that branch's room both. */
export const signalPurchaseRequest = (id: string, branchId: string): void => {
  publishAuditedChange({
    entityRef: purchaseRequestEntityRef(id),
    action: 'update',
    at: new Date().toISOString(),
    branchId,
  });
};

/** A draft created: one `create` row, then its signal. */
export const auditPurchaseRequestCreated = async (
  doc: AdministrationPurchaseRequestDoc,
): Promise<void> => {
  const id = String(doc._id);
  await auditService.record({
    entityRef: purchaseRequestEntityRef(id),
    action: 'create',
    changes: diffChanges({}, purchaseRequestSnapshot(doc)),
  });
  signalPurchaseRequest(id, String(doc.branchId));
};

/**
 * A draft edited: one `update` row and its signal — and nothing at all when the facts the trail
 * compares did not change (design §10.2), a save that only refreshed the snapshots.
 */
export const auditPurchaseRequestEdited = async (
  before: AdministrationPurchaseRequestDoc,
  after: AdministrationPurchaseRequestDoc,
): Promise<void> => {
  const changes = diffChanges(purchaseRequestSnapshot(before), purchaseRequestSnapshot(after));
  if (changes.length === 0) return;
  const id = String(after._id);
  await auditService.record({
    entityRef: purchaseRequestEntityRef(id),
    action: 'update',
    changes,
  });
  signalPurchaseRequest(id, String(after.branchId));
};

/**
 * A draft submitted to its chain (design §10.2): one `statusChange` row — the status's move, and
 * the number when this submission took it; a returned request's next submission takes none — then
 * its signal, so the requester's room and the branch's see it leave draft.
 */
export const auditPurchaseRequestSubmitted = async (
  before: AdministrationPurchaseRequestDoc,
  after: AdministrationPurchaseRequestDoc,
): Promise<void> => {
  const id = String(after._id);
  await auditService.record({
    entityRef: purchaseRequestEntityRef(id),
    action: 'statusChange',
    changes: diffChanges(
      { status: before.status, number: before.number },
      { status: after.status, number: after.number },
    ),
  });
  signalPurchaseRequest(id, String(after.branchId));
};

/**
 * A decision on a rung, any rung (OD-82 A; design §10.2): one `approvalDecision` row on the request,
 * after its commit — the type registers `{ audit: 'host' }`, so the engine wrote none and a refused
 * write left none (ADR-041 decision 7). Its changes: the status's move when the decision settled
 * the chain; the engine's own changes as it returned them — `decision`, `step`, `level`,
 * `permissionKey`, `overriddenWith` on an override only, `covers` on an early decision only (P2
 * plan §1.2 item 23); then the request type, the comment, and the cuts as each line's item code
 * and the amount removed. Every rung the decision settled, skipped ones included, is in the
 * request's `approvalSteps`. Then the branch signal: `approvalDecision` is not a broadcast verb, so
 * the signal is what refreshes the record (design §9.1).
 */
export const auditPurchaseRequestDecided = async (
  before: AdministrationPurchaseRequestDoc,
  after: AdministrationPurchaseRequestDoc,
  decision: {
    auditChanges: readonly AuditChange[];
    requestType: string;
    comment: string | null;
    cuts: readonly { itemCode: string; qty: number }[];
  },
): Promise<void> => {
  const id = String(after._id);
  await auditService.record({
    entityRef: purchaseRequestEntityRef(id),
    action: 'approvalDecision',
    changes: [
      ...diffChanges({ status: before.status }, { status: after.status }),
      ...decision.auditChanges,
      { field: 'requestType', old: null, new: decision.requestType },
      { field: 'comment', old: null, new: decision.comment },
      ...(decision.cuts.length === 0
        ? []
        : [{ field: 'cuts', old: null, new: decision.cuts.map((cut) => ({ ...cut })) }]),
    ],
  });
  signalPurchaseRequest(id, String(after.branchId));
};

/**
 * A return for amendment (OD-72 B; design §10.2): one `statusChange` row — back to draft, the
 * reason, the round it archived and, where approvers had cut a line, each folded line as its item
 * code and its quantity before and after, 0 for a line removed (PRQ-1) — then the branch signal.
 */
export const auditPurchaseRequestReturned = async (
  before: AdministrationPurchaseRequestDoc,
  after: AdministrationPurchaseRequestDoc,
  returned: { reason: string; round: number; folded: readonly FoldedLine[] },
): Promise<void> => {
  const id = String(after._id);
  await auditService.record({
    entityRef: purchaseRequestEntityRef(id),
    action: 'statusChange',
    changes: [
      ...diffChanges({ status: before.status }, { status: after.status }),
      { field: 'reason', old: null, new: returned.reason },
      { field: 'round', old: null, new: returned.round },
      ...(returned.folded.length === 0
        ? []
        : [{ field: 'folded', old: null, new: returned.folded.map((line) => ({ ...line })) }]),
    ],
  });
  signalPurchaseRequest(id, String(after.branchId));
};

/**
 * A cancel or a withdrawal (OD-28 A; design §10.2; P2.5): one `cancel` row — the status's move and
 * the reason, where the cancel gave one; a person ends a draft that never took a number without —
 * then the branch signal: `cancel` is not a broadcast verb, so the signal is what refreshes the
 * screens. One that a scheduled task did names that task as its `source`, and no person as its actor
 * (P6 plan §7.10).
 */
export const auditPurchaseRequestCancelled = async (
  before: Pick<AdministrationPurchaseRequestDoc, 'status'>,
  after: AdministrationPurchaseRequestDoc,
  source: string | null = null,
): Promise<void> => {
  const id = String(after._id);
  await auditService.record({
    entityRef: purchaseRequestEntityRef(id),
    action: 'cancel',
    changes: [
      ...diffChanges({ status: before.status }, { status: after.status }),
      ...(after.cancelReason === null
        ? []
        : [{ field: 'reason', old: null, new: after.cancelReason }]),
      ...(source === null ? [] : [{ field: 'source', old: null, new: source }]),
    ],
    ...(source === null ? {} : { actor: NOBODY }),
  });
  signalPurchaseRequest(id, String(after.branchId));
};

// ── A request's files (P2.6; design §11.4, §10.2) ───────────────────────────

/** The `attachment` pseudo-field's value: the category the file was filed under, and its label. */
const attachmentFieldValue = (entry: { categoryKey: string; label: string }): string =>
  `${entry.categoryKey}:${entry.label}`;

/** A file linked to a draft: one `update` row, `attachment` from nothing to it, then the signal. */
export const auditPurchaseRequestAttachmentAdded = async (
  doc: AdministrationPurchaseRequestDoc,
  entry: { categoryKey: string; label: string },
): Promise<void> => {
  const id = String(doc._id);
  await auditService.record({
    entityRef: purchaseRequestEntityRef(id),
    action: 'update',
    changes: [{ field: 'attachment', old: null, new: attachmentFieldValue(entry) }],
  });
  signalPurchaseRequest(id, String(doc.branchId));
};

/** A file's link removed: one `update` row, `attachment` from it to nothing, then the signal. */
export const auditPurchaseRequestAttachmentRemoved = async (
  doc: AdministrationPurchaseRequestDoc,
  entry: { categoryKey: string; label: string },
): Promise<void> => {
  const id = String(doc._id);
  await auditService.record({
    entityRef: purchaseRequestEntityRef(id),
    action: 'update',
    changes: [{ field: 'attachment', old: attachmentFieldValue(entry), new: null }],
  });
  signalPurchaseRequest(id, String(doc.branchId));
};

/**
 * A cancel of what is left (P4 plan §7.7; P4.3): one `cancel` row that says its scope, since the
 * request itself is not cancelled — each line as its item's code and the quantity cancelled, the
 * reason, `orderStatus` where the cancel left nothing open, and the status where that closed the
 * request — then the branch signal.
 */
export const auditPurchaseRequestRemainderCancelled = async (
  before: AdministrationPurchaseRequestDoc,
  after: AdministrationPurchaseRequestDoc,
  cancelled: { reason: string; cuts: readonly { itemCode: string; qty: number }[] },
): Promise<void> => {
  const id = String(after._id);
  await auditService.record({
    entityRef: purchaseRequestEntityRef(id),
    action: 'cancel',
    changes: [
      { field: 'scope', old: null, new: 'remainder' },
      {
        field: 'lines',
        old: null,
        new: cancelled.cuts.map(({ itemCode, qty }) => ({ itemCode, qty })),
      },
      ...diffChanges(
        { status: before.status, orderStatus: before.orderStatus },
        { status: after.status, orderStatus: after.orderStatus },
      ),
      { field: 'reason', old: null, new: cancelled.reason },
    ],
  });
  signalPurchaseRequest(id, String(after.branchId));
};

/**
 * A request that closed as the last order holding some of it did (P5 plan §10.2): one `complete` row
 * that names that order. The signal is not sent here: the order's act sends one to every request it
 * cites, those that stay open among them.
 */
export const auditPurchaseRequestClosed = async (
  after: AdministrationPurchaseRequestDoc,
  { purchaseOrder }: { purchaseOrder: { id: string; number: string | null } },
): Promise<void> => {
  await auditService.record({
    entityRef: purchaseRequestEntityRef(String(after._id)),
    action: 'complete',
    changes: [
      { field: 'status', old: 'approved', new: after.status },
      { field: 'purchaseOrder', old: null, new: { ...purchaseOrder } },
    ],
  });
};
