// What an RFQ's writes leave behind, after the write (design §10.1–§10.2; P3 plan §10): one audit row
// per act, then one `update` signal WITH the RFQ's branch — the audit row announces itself to the
// organization-wide room only, since it names no branch, and a buyer whose key is a branch's joins
// that branch's room. The purchase request's shape.
import { auditService } from '../../../../platform/audit';
import { publishAuditedChange } from '../../../../platform/realtime';
import { diffChanges } from '../../../../shared/utils/diff';
import { type AdministrationRfqDoc } from './rfq.model';

/** The audited RFQ — a LITERAL pair, so the realtime registry's scan can classify it. */
export const rfqEntityRef = (id: string) => ({
  moduleId: 'administration',
  entityType: 'rfq',
  entityId: id,
});

/**
 * The RFQ's facts as the trail compares them (design §10.1: lines summarized): each line as its
 * item's code, its quantity, its notes and what it cites, each invited supplier by its code. The
 * snapshots' names are left out: they are the item's, the supplier's and the branch's.
 */
export const rfqSnapshot = (doc: AdministrationRfqDoc): Record<string, unknown> => ({
  number: doc.number,
  status: doc.status,
  branchId: String(doc.branchId),
  subject: doc.subject,
  notes: doc.notes,
  responseDueAt: doc.responseDueAt?.toISOString() ?? null,
  suppliers: doc.invitedSuppliers.map((supplier) => supplier.code),
  lines: doc.lines.map((line) => ({
    itemCode: line.itemCode,
    qty: line.qty,
    notes: line.notes,
    sources: line.sources.map((source) => ({
      purchaseRequest: source.purchaseRequestNumber ?? String(source.purchaseRequestId),
      prLineId: String(source.prLineId),
      qty: source.qty,
    })),
  })),
});

/** The RFQ's topic, WITH its branch: the organization room and that branch's room both. */
export const signalRfq = (id: string, branchId: string): void => {
  publishAuditedChange({
    entityRef: rfqEntityRef(id),
    action: 'update',
    at: new Date().toISOString(),
    branchId,
  });
};

/** A draft created: one `create` row, then its signal. */
export const auditRfqCreated = async (doc: AdministrationRfqDoc): Promise<void> => {
  const id = String(doc._id);
  await auditService.record({
    entityRef: rfqEntityRef(id),
    action: 'create',
    changes: diffChanges({}, rfqSnapshot(doc)),
  });
  signalRfq(id, String(doc.branchId));
};

/**
 * A draft edited: one `update` row and its signal — and nothing at all when the facts the trail
 * compares did not change (design §10.2), a save that only refreshed the snapshots.
 */
export const auditRfqEdited = async (
  before: AdministrationRfqDoc,
  after: AdministrationRfqDoc,
): Promise<void> => {
  const changes = diffChanges(rfqSnapshot(before), rfqSnapshot(after));
  if (changes.length === 0) return;
  const id = String(after._id);
  await auditService.record({ entityRef: rfqEntityRef(id), action: 'update', changes });
  signalRfq(id, String(after.branchId));
};

/**
 * An RFQ issued, or its bidding closed: one `statusChange` row — the status's move and, on the
 * issue, the number it took — then its signal.
 */
export const auditRfqStatusChanged = async (
  before: AdministrationRfqDoc,
  after: AdministrationRfqDoc,
): Promise<void> => {
  const id = String(after._id);
  await auditService.record({
    entityRef: rfqEntityRef(id),
    action: 'statusChange',
    changes: diffChanges(
      { status: before.status, number: before.number },
      { status: after.status, number: after.number },
    ),
  });
  signalRfq(id, String(after.branchId));
};

/**
 * An RFQ awarded: one `statusChange` row — the status's move, the quotations chosen, the
 * justifications that were given, each with its line, and the shortfall's reason — then its signal.
 */
export const auditRfqAwarded = async (
  before: AdministrationRfqDoc,
  after: AdministrationRfqDoc,
): Promise<void> => {
  const id = String(after._id);
  const justified = after.awards.filter(({ justification }) => justification !== null);
  await auditService.record({
    entityRef: rfqEntityRef(id),
    action: 'statusChange',
    changes: diffChanges(
      { status: before.status, quotationIds: [], justifications: [], shortfallReason: null },
      {
        status: after.status,
        quotationIds: [...new Set(after.awards.map(({ quotationId }) => String(quotationId)))],
        justifications: justified.map(({ rfqLineId, justification }) => ({
          rfqLineId: String(rfqLineId),
          justification,
        })),
        shortfallReason: after.shortfallReason,
      },
    ),
  });
  signalRfq(id, String(after.branchId));
};

/** The signed award sheet filed, replaced or withdrawn: one `update` row, its file's id old and new. */
export const auditRfqSignedCopy = async (
  before: AdministrationRfqDoc,
  after: AdministrationRfqDoc,
): Promise<void> => {
  const id = String(after._id);
  const fileId = ({ awardSignedCopy }: AdministrationRfqDoc): string | null =>
    awardSignedCopy === null ? null : String(awardSignedCopy.fileId);
  await auditService.record({
    entityRef: rfqEntityRef(id),
    action: 'update',
    changes: [{ field: 'signedCopy', old: fileId(before), new: fileId(after) }],
  });
  signalRfq(id, String(after.branchId));
};

/** An RFQ cancelled: one `cancel` row — the status's move, and the reason where one was given. */
export const auditRfqCancelled = async (
  before: AdministrationRfqDoc,
  after: AdministrationRfqDoc,
): Promise<void> => {
  const id = String(after._id);
  await auditService.record({
    entityRef: rfqEntityRef(id),
    action: 'cancel',
    changes: diffChanges(
      { status: before.status, reason: null },
      { status: after.status, reason: after.cancelReason },
    ),
  });
  signalRfq(id, String(after.branchId));
};
