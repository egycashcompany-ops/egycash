// What an opening's writes leave behind, after the write (design §10.1–§10.2; P5 plan §10): one audit row
// per act, then one `update` signal WITH its store's branch — the audit row announces itself to the
// organization-wide room only, since it names no branch, and a keeper whose key is a branch's joins that
// branch's room. The stock adjustment's shape. A posting tells nobody else: it is no event and no notice.
import { type AuditChange } from '@ecms/contracts';
import { auditService } from '../../../../platform/audit';
import { publishAuditedChange } from '../../../../platform/realtime';
import { diffChanges } from '../../../../shared/utils/diff';
import type { AdministrationOpeningBalanceDoc } from './opening-balance.model';

/** The audited opening — a LITERAL pair, so the realtime registry's scan can classify it. */
export const openingBalanceEntityRef = (id: string) => ({
  moduleId: 'administration',
  entityType: 'openingBalance',
  entityId: id,
});

const countedOn = ({ asOfDate }: AdministrationOpeningBalanceDoc): string =>
  asOfDate.toISOString().slice(0, 10);

/**
 * The opening's facts as the trail compares them (design §10.1: lines summarized): each line as its item's
 * code, the unit it was counted in, by its id, its quantity and what a unit cost, in piasters as an order's.
 * The snapshots' names are left out: they are the item's, the store's and the branch's.
 */
export const openingBalanceSnapshot = (
  doc: AdministrationOpeningBalanceDoc,
): Record<string, unknown> => ({
  number: doc.number,
  status: doc.status,
  branchId: String(doc.branchId),
  warehouse: doc.warehouse.code,
  asOfDate: countedOn(doc),
  notes: doc.notes,
  lines: doc.lines.map(({ itemCode, unitId, qty, unitCostMinor, notes }) => ({
    itemCode,
    unitId: String(unitId),
    qty,
    unitCostMinor,
    notes,
  })),
});

/** The opening's topic, WITH its branch: the organization room and that branch's room both. */
export const signalOpeningBalance = (id: string, branchId: string): void => {
  publishAuditedChange({
    entityRef: openingBalanceEntityRef(id),
    action: 'update',
    at: new Date().toISOString(),
    branchId,
  });
};

/** One row of an act, then its signal. */
const recordAct = async (
  after: AdministrationOpeningBalanceDoc,
  action: 'create' | 'update' | 'receive' | 'cancel',
  changes: AuditChange[],
): Promise<void> => {
  const id = String(after._id);
  await auditService.record({ entityRef: openingBalanceEntityRef(id), action, changes });
  signalOpeningBalance(id, String(after.branchId));
};

export const auditOpeningBalanceCreated = async (
  doc: AdministrationOpeningBalanceDoc,
): Promise<void> => {
  await recordAct(doc, 'create', diffChanges({}, openingBalanceSnapshot(doc)));
};

/**
 * A draft edited: one `update` row and its signal — and nothing at all when the facts the trail compares
 * did not change (design §10.2), a save that only refreshed the names.
 */
export const auditOpeningBalanceEdited = async (
  before: AdministrationOpeningBalanceDoc,
  after: AdministrationOpeningBalanceDoc,
): Promise<void> => {
  const changes = diffChanges(openingBalanceSnapshot(before), openingBalanceSnapshot(after));
  if (changes.length > 0) await recordAct(after, 'update', changes);
};

/** An opening posted: one `receive` row — its number, and what entered which store, counted when. */
export const auditOpeningBalancePosted = async (
  before: AdministrationOpeningBalanceDoc,
  after: AdministrationOpeningBalanceDoc,
): Promise<void> => {
  await recordAct(after, 'receive', [
    ...diffChanges({ status: before.status }, { status: after.status }),
    { field: 'number', old: before.number, new: after.number },
    { field: 'warehouse', old: null, new: after.warehouse.code },
    { field: 'asOfDate', old: null, new: countedOn(after) },
    {
      field: 'lines',
      old: null,
      new: after.lines.map(({ itemCode, qty, unitCostMinor }) => ({
        itemCode,
        qty,
        unitCostMinor,
      })),
    },
  ]);
};

/** A draft cancelled: one `cancel` row. It gives no reason, for a draft has told nobody. */
export const auditOpeningBalanceCancelled = async (
  before: AdministrationOpeningBalanceDoc,
  after: AdministrationOpeningBalanceDoc,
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
export const auditOpeningBalanceAttachmentAdded = async (
  doc: AdministrationOpeningBalanceDoc,
  entry: { categoryKey: string; label: string },
): Promise<void> => {
  await recordAct(doc, 'update', [
    { field: 'attachment', old: null, new: attachmentFieldValue(entry) },
  ]);
};

export const auditOpeningBalanceAttachmentRemoved = async (
  doc: AdministrationOpeningBalanceDoc,
  entry: { categoryKey: string; label: string },
): Promise<void> => {
  await recordAct(doc, 'update', [
    { field: 'attachment', old: attachmentFieldValue(entry), new: null },
  ]);
};
