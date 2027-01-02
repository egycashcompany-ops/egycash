// What a stock issue's writes leave behind, after the write (design §10.1–§10.2; P6 plan §10.1, §10.2): one
// audit row per act, then one `update` signal WITH its store's branch — the audit row announces itself to the
// organization-wide room only, since it names no branch, and a keeper whose key is a branch's joins that
// branch's room. The goods receipt's shape. A draft signals its REQUEST too: it holds back that request's
// cancel, and the request's page lists it. It is no event and no notice. What a posting leaves on its request is
// the request's own to write (`auditMaterialRequestIssued`). A print and a signed copy change nothing that the
// request's page says, so they signal the issue alone.
import { type AuditChange } from '@ecms/contracts';
import { auditService } from '../../../../platform/audit';
import { publishAuditedChange } from '../../../../platform/realtime';
import { diffChanges } from '../../../../shared/utils/diff';
import {
  signalMaterialRequest,
  type AdministrationMaterialRequestDoc,
} from '../material-requests/index';
import type { AdministrationStockIssueDoc } from './stock-issue.model';

/** The audited issue — a LITERAL pair, so the realtime registry's scan can classify it. */
export const stockIssueEntityRef = (id: string) => ({
  moduleId: 'administration',
  entityType: 'stockIssue',
  entityId: id,
});

/**
 * The issue's facts as the trail compares them (design §10.1: lines summarized): the request it answers, whom
 * it is for, by their id, and each line as the request's line that it gives out, by its id, for a request can
 * ask one item twice; its item's code, the unit, by its id, its quantity and its note. The snapshots' names
 * are left out: they are the store's, the department's and HR's, whose permanent delete never rewrites the
 * trail.
 */
export const stockIssueSnapshot = (doc: AdministrationStockIssueDoc): Record<string, unknown> => ({
  number: doc.number,
  status: doc.status,
  branchId: String(doc.branchId),
  warehouse: doc.warehouse.code,
  materialRequest: doc.materialRequestNumber,
  recipientEmployeeId: String(doc.recipientEmployeeId),
  notes: doc.notes,
  lines: doc.lines.map(({ mrLineId, itemCode, unitId, qty, notes }) => ({
    mrLineId: String(mrLineId),
    itemCode,
    unitId: String(unitId),
    qty,
    notes,
  })),
});

/** The issue's topic, WITH its branch: the organization room and that branch's room both. */
export const signalStockIssue = (id: string, branchId: string): void => {
  publishAuditedChange({
    entityRef: stockIssueEntityRef(id),
    action: 'update',
    at: new Date().toISOString(),
    branchId,
  });
};

/**
 * The issue's topic and its request's, which is of one branch with it: an act on a draft, and a return posted
 * of an issue, change what both their pages say (P6 plan §10.1).
 */
export const signalStockIssueAndRequest = ({
  _id,
  branchId,
  materialRequestId,
}: Pick<AdministrationStockIssueDoc, '_id' | 'branchId' | 'materialRequestId'>): void => {
  signalStockIssue(String(_id), String(branchId));
  signalMaterialRequest(String(materialRequestId), String(branchId));
};

/** One row of an act, then the issue's own signal. */
const recordAct = async (
  after: AdministrationStockIssueDoc,
  action: 'assign' | 'update' | 'administrationPrint',
  changes: AuditChange[],
): Promise<void> => {
  const id = String(after._id);
  await auditService.record({ entityRef: stockIssueEntityRef(id), action, changes });
  signalStockIssue(id, String(after.branchId));
};

/**
 * Goods went out (P6 plan §10.2): one `assign` row, with the number the posting gave, the store, the request it
 * answers and how much of that was issued after it, who took the goods, by their id, their code and their
 * department's id, and of each line what went out. Then the issue's own signal: its request tells of itself.
 */
export const auditStockIssuePosted = async (
  before: AdministrationStockIssueDoc,
  after: AdministrationStockIssueDoc,
  { issueStatus }: Pick<AdministrationMaterialRequestDoc, 'issueStatus'>,
): Promise<void> => {
  const { employeeCode, departmentId } = after.recipient;
  await recordAct(after, 'assign', [
    ...diffChanges({ status: before.status }, { status: after.status }),
    { field: 'number', old: before.number, new: after.number },
    { field: 'warehouse', old: null, new: after.warehouse.code },
    { field: 'materialRequest', old: null, new: after.materialRequestNumber },
    { field: 'issueStatus', old: null, new: issueStatus },
    { field: 'recipientEmployeeId', old: null, new: String(after.recipientEmployeeId) },
    { field: 'recipientCode', old: null, new: employeeCode },
    {
      field: 'recipientDepartmentId',
      old: null,
      new: departmentId === null ? null : String(departmentId),
    },
    {
      field: 'lines',
      old: null,
      new: after.lines.map(({ mrLineId, itemCode, qty }) => ({
        mrLineId: String(mrLineId),
        itemCode,
        qty,
      })),
    },
  ]);
};

/**
 * A paper of record printed (design §10.3): one `administrationPrint` row — which paper, and which print of
 * it. A preview writes none.
 */
export const auditStockIssuePrinted = async (doc: AdministrationStockIssueDoc): Promise<void> => {
  await recordAct(doc, 'administrationPrint', [
    { field: 'paper', old: null, new: 'stockIssue' },
    { field: 'printNumber', old: null, new: doc.printCount },
  ]);
};

/** The signed copy filed, replaced or withdrawn: one `update` row, its file's id old and new. */
export const auditStockIssueSignedCopy = async (
  before: AdministrationStockIssueDoc,
  after: AdministrationStockIssueDoc,
): Promise<void> => {
  const fileId = ({ signedCopy }: AdministrationStockIssueDoc): string | null =>
    signedCopy === null ? null : String(signedCopy.fileId);
  await recordAct(after, 'update', [
    { field: 'signedCopy', old: fileId(before), new: fileId(after) },
  ]);
};

/** One row of an act on a draft, then its signals. */
const recordDraftAct = async (
  after: AdministrationStockIssueDoc,
  action: 'create' | 'update' | 'cancel',
  changes: AuditChange[],
): Promise<void> => {
  const entityRef = stockIssueEntityRef(String(after._id));
  await auditService.record({ entityRef, action, changes });
  signalStockIssueAndRequest(after);
};

export const auditStockIssueCreated = async (doc: AdministrationStockIssueDoc): Promise<void> => {
  await recordDraftAct(doc, 'create', diffChanges({}, stockIssueSnapshot(doc)));
};

/**
 * A draft edited: one `update` row and its signals — and nothing at all when the facts the trail compares
 * did not change (design §10.2), a save that only refreshed a name.
 */
export const auditStockIssueEdited = async (
  before: AdministrationStockIssueDoc,
  after: AdministrationStockIssueDoc,
): Promise<void> => {
  const changes = diffChanges(stockIssueSnapshot(before), stockIssueSnapshot(after));
  if (changes.length > 0) await recordDraftAct(after, 'update', changes);
};

/** A draft cancelled: one `cancel` row. It gives no reason, for a draft has told nobody. */
export const auditStockIssueCancelled = async (
  before: AdministrationStockIssueDoc,
  after: AdministrationStockIssueDoc,
): Promise<void> => {
  await recordDraftAct(
    after,
    'cancel',
    diffChanges({ status: before.status }, { status: after.status }),
  );
};
