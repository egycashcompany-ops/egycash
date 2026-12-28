// What a goods receipt's writes leave behind, after the write (design §10.1–§10.2; P5 plan §10): one audit
// row per act, then one `update` signal WITH its store's branch — the audit row announces itself to the
// organization-wide room only, since it names no branch, and a keeper whose key is a branch's joins that
// branch's room. The opening balance's shape. A draft begun, or let go of, signals its order too, whose
// record says by it which act ends the order. What a posting did to that order the orders' own file tells,
// its signal among it, the posting's event is `goods-receipt-events.ts`'s, and whom it tells
// `goods-receipt-notices.ts`'s.
import { type AdministrationPurchaseOrderReceiptStatus, type AuditChange } from '@ecms/contracts';
import { auditService } from '../../../../platform/audit';
import { publishAuditedChange } from '../../../../platform/realtime';
import { diffChanges } from '../../../../shared/utils/diff';
import { signalPurchaseOrder } from '../../procurement/purchase-orders/index';
import type { AdministrationGoodsReceiptDoc } from './goods-receipt.model';

/** The audited receipt — a LITERAL pair, so the realtime registry's scan can classify it. */
export const goodsReceiptEntityRef = (id: string) => ({
  moduleId: 'administration',
  entityType: 'goodsReceipt',
  entityId: id,
});

/**
 * The receipt's facts as the trail compares them (design §10.1: lines summarized): each line as the order's
 * line that it brings, by its id, for an order can hold two of one item; its item's code, the order's unit,
 * by its id, what was delivered and accepted, and why the rest was refused. What was refused is the
 * difference, so it is not said twice, and no price is said at all: the trail is read by more than those who
 * see one (§9.3). The snapshots' names are left out: they are the store's, the supplier's and the order's.
 */
export const goodsReceiptSnapshot = (
  doc: AdministrationGoodsReceiptDoc,
): Record<string, unknown> => ({
  number: doc.number,
  status: doc.status,
  branchId: String(doc.branchId),
  warehouse: doc.warehouse.code,
  purchaseOrder: doc.purchaseOrderNumber,
  deliveryNoteNo: doc.deliveryNoteNo,
  notes: doc.notes,
  lines: doc.lines.map((line) => ({
    poLineId: String(line.poLineId),
    itemCode: line.itemCode,
    unitId: String(line.unitId),
    qty: line.qty,
    acceptedQty: line.acceptedQty,
    reasonCode: line.reasonCode,
    reason: line.reason,
    notes: line.notes,
  })),
});

/** The receipt's topic, WITH its branch: the organization room and that branch's room both. */
export const signalGoodsReceipt = (id: string, branchId: string): void => {
  publishAuditedChange({
    entityRef: goodsReceiptEntityRef(id),
    action: 'update',
    at: new Date().toISOString(),
    branchId,
  });
};

/** One row of an act, then its signal. */
const recordAct = async (
  after: AdministrationGoodsReceiptDoc,
  action: 'create' | 'update' | 'receive' | 'cancel' | 'administrationPrint',
  changes: AuditChange[],
): Promise<void> => {
  const id = String(after._id);
  await auditService.record({ entityRef: goodsReceiptEntityRef(id), action, changes });
  signalGoodsReceipt(id, String(after.branchId));
};

/**
 * The order's own topic, on its buyer's branch: a draft that comes to stand on it, or stands no more,
 * changes whether it may be cancelled or closed (P5 plan §7.10), and whoever may do so can be of another
 * branch, or read no receipt. An edit and a file change nothing of that.
 */
const signalItsOrder = (doc: AdministrationGoodsReceiptDoc): void => {
  signalPurchaseOrder(String(doc.purchaseOrderId), String(doc.purchaseOrderBranchId));
};

export const auditGoodsReceiptCreated = async (
  doc: AdministrationGoodsReceiptDoc,
): Promise<void> => {
  await recordAct(doc, 'create', diffChanges({}, goodsReceiptSnapshot(doc)));
  signalItsOrder(doc);
};

/**
 * A draft edited: one `update` row and its signal — and nothing at all when the facts the trail compares
 * did not change (design §10.2), a save that only refreshed the store's name.
 */
export const auditGoodsReceiptEdited = async (
  before: AdministrationGoodsReceiptDoc,
  after: AdministrationGoodsReceiptDoc,
): Promise<void> => {
  const changes = diffChanges(goodsReceiptSnapshot(before), goodsReceiptSnapshot(after));
  if (changes.length > 0) await recordAct(after, 'update', changes);
};

/**
 * A receipt posted: one `receive` row — its number, what came to which store on which order, what of it was
 * accepted and why the rest was not, each line by the order's line that it brings; and how far the order
 * has come with it, `receiptStatus`. No price, as in every row of a receipt.
 */
export const auditGoodsReceiptPosted = async (
  before: AdministrationGoodsReceiptDoc,
  after: AdministrationGoodsReceiptDoc,
  receiptStatus: AdministrationPurchaseOrderReceiptStatus,
): Promise<void> => {
  await recordAct(after, 'receive', [
    ...diffChanges({ status: before.status }, { status: after.status }),
    { field: 'number', old: before.number, new: after.number },
    { field: 'warehouse', old: null, new: after.warehouse.code },
    {
      field: 'purchaseOrder',
      old: null,
      new: { number: after.purchaseOrderNumber, receiptStatus },
    },
    {
      field: 'lines',
      old: null,
      new: after.lines.map(
        ({ poLineId, itemCode, qty, acceptedQty, rejectedQty, reasonCode, reason }) => ({
          poLineId: String(poLineId),
          itemCode,
          deliveredQty: qty,
          acceptedQty,
          rejectedQty,
          reasonCode,
          reason,
        }),
      ),
    },
  ]);
};

/** A draft cancelled: one `cancel` row. It gives no reason, for a draft has told nobody. */
export const auditGoodsReceiptCancelled = async (
  before: AdministrationGoodsReceiptDoc,
  after: AdministrationGoodsReceiptDoc,
): Promise<void> => {
  await recordAct(
    after,
    'cancel',
    diffChanges({ status: before.status }, { status: after.status }),
  );
  signalItsOrder(after);
};

/**
 * A paper of record printed (design §10.3): one `administrationPrint` row — which paper, and which print of
 * it. A preview writes none. Its order is not told: a print changes nothing of whether it may end.
 */
export const auditGoodsReceiptPrinted = async (
  doc: AdministrationGoodsReceiptDoc,
): Promise<void> => {
  await recordAct(doc, 'administrationPrint', [
    { field: 'paper', old: null, new: 'goodsReceipt' },
    { field: 'printNumber', old: null, new: doc.printCount },
  ]);
};

/** The `attachment` pseudo-field's value: the category the file was filed under, and its label. */
const attachmentFieldValue = (entry: { categoryKey: string; label: string }): string =>
  `${entry.categoryKey}:${entry.label}`;

/** A file linked to a draft, or taken off it: one `update` row, `attachment` from or to nothing. */
export const auditGoodsReceiptAttachmentAdded = async (
  doc: AdministrationGoodsReceiptDoc,
  entry: { categoryKey: string; label: string },
): Promise<void> => {
  await recordAct(doc, 'update', [
    { field: 'attachment', old: null, new: attachmentFieldValue(entry) },
  ]);
};

export const auditGoodsReceiptAttachmentRemoved = async (
  doc: AdministrationGoodsReceiptDoc,
  entry: { categoryKey: string; label: string },
): Promise<void> => {
  await recordAct(doc, 'update', [
    { field: 'attachment', old: attachmentFieldValue(entry), new: null },
  ]);
};

/** The signed copy filed, replaced or withdrawn: one `update` row, its file's id old and new. */
export const auditGoodsReceiptSignedCopy = async (
  before: AdministrationGoodsReceiptDoc,
  after: AdministrationGoodsReceiptDoc,
): Promise<void> => {
  const fileId = ({ signedCopy }: AdministrationGoodsReceiptDoc): string | null =>
    signedCopy === null ? null : String(signedCopy.fileId);
  await recordAct(after, 'update', [
    { field: 'signedCopy', old: fileId(before), new: fileId(after) },
  ]);
};
