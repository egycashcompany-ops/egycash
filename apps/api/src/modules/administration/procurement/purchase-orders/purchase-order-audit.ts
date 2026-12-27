// What an order's writes leave behind, after the write (design §10.1–§10.2; P4 plan §10): one audit
// row per act, then one `update` signal WITH the order's branch — the audit row announces itself to
// the organization-wide room only, since it names no branch, and a buyer whose key is a branch's
// joins that branch's room. The RFQ's shape. An act that claims or gives back also signals each request
// it wrote, on the request's own branch: its requester holds no key to orders, and nothing else would
// refresh what they see of it. A submission signals its RFQ too, whose version it raised. And an act that
// changes what an order sent is still to bring signals the branches of its stores (P5 plan §10.1), whose
// keepers hold no key to orders either. What a goods receipt brought to an order, and what a supplier
// return gave back to it, are told here too, for neither knows the order's stores or its requests.
import { PO_RECEIVABLE, type AuditChange } from '@ecms/contracts';
import { auditService } from '../../../../platform/audit';
import { publishAuditedChange } from '../../../../platform/realtime';
import { diffChanges } from '../../../../shared/utils/diff';
import {
  auditPurchaseRequestClosed,
  signalPurchaseRequest,
  signalPurchaseRequests,
  type MovedPurchaseRequest,
} from '../purchase-requests/index';
import { signalRfq } from '../rfqs/index';
import { citedRequestIds, deliveredTo, type HeldSource } from './purchase-order-progress';
import type { GivenBackOrder, ReceivedOrder } from './purchase-order-receiving';
import type { AdministrationPurchaseOrderDoc } from './purchase-order.model';

/** The audited order — a LITERAL pair, so the realtime registry's scan can classify it. */
export const purchaseOrderEntityRef = (id: string) => ({
  moduleId: 'administration',
  entityType: 'purchaseOrder',
  entityId: id,
});

/** A Cairo date, stored at UTC midnight, as its 'YYYY-MM-DD'. */
const day = (at: Date | null): string | null => at?.toISOString().slice(0, 10) ?? null;

/**
 * The order's facts as the trail compares them (design §10.1: lines summarized): each line as its
 * item's code, its quantity and price, its warehouse's code, its notes and what it buys for. The
 * snapshots' names are left out: they are the item's, the supplier's, the warehouse's and the
 * branch's. Money is in minor units, as it is stored.
 */
export const purchaseOrderSnapshot = (
  doc: AdministrationPurchaseOrderDoc,
): Record<string, unknown> => ({
  number: doc.number,
  status: doc.status,
  branchId: String(doc.branchId),
  rfq: doc.rfqNumber ?? (doc.rfqId === null ? null : String(doc.rfqId)),
  supplier: doc.supplier.code,
  expectedDeliveryAt: day(doc.expectedDeliveryAt),
  deliveryTerms: doc.deliveryTerms,
  paymentTerms: doc.paymentTerms,
  notes: doc.notes,
  totalMinor: doc.totalMinor,
  adjustmentMinor: doc.adjustmentMinor,
  adjustmentNote: doc.adjustmentNote,
  taxMinor: doc.taxMinor,
  finalTotalMinor: doc.finalTotalMinor,
  expiredOfferNote: doc.expiredOfferNote,
  lines: doc.lines.map((line) => ({
    itemCode: line.itemCode,
    qty: line.qty,
    unitPriceMinor: line.unitPriceMinor,
    deliveryWarehouse: line.deliveryWarehouse?.code ?? null,
    notes: line.notes,
    sources: line.sources.map((source) => ({
      purchaseRequest: source.purchaseRequestNumber ?? String(source.purchaseRequestId),
      prLineId: String(source.prLineId),
      qty: source.qty,
    })),
  })),
});

/** The order's topic, WITH its branch: the organization room and that branch's room both. */
export const signalPurchaseOrder = (id: string, branchId: string): void => {
  publishAuditedChange({
    entityRef: purchaseOrderEntityRef(id),
    action: 'update',
    at: new Date().toISOString(),
    branchId,
  });
};

/**
 * One signal to each of these branches, on the goods receipts' topic. No receipt is named, so the branch
 * stands for one, as in the stock's signal.
 */
const signalReceiptsOf = (branchIds: readonly string[]): void => {
  for (const branchId of branchIds) {
    publishAuditedChange({
      // A LITERAL pair, so the realtime registry's scan can classify it.
      entityRef: { moduleId: 'administration', entityType: 'goodsReceipt', entityId: branchId },
      action: 'update',
      at: new Date().toISOString(),
      branchId,
    });
  }
};

/**
 * What is due at an order's stores has changed (P5 plan §10.1): one signal to each branch its goods were
 * to go to, whose screens list them. It is read from the order as it was BEFORE the act, for a line cut
 * whole sends nothing anywhere after it, and its store is the one to tell. Whether anything was due, or is
 * now, is asked by whoever calls it.
 */
export const signalDeliveries = (before: AdministrationPurchaseOrderDoc): void => {
  signalReceiptsOf(deliveredTo(before, 'deliveryBranchId'));
};

/**
 * The goods closed an order, or a return gave some back to one that had ended: each branch its lines name
 * is told, that of a line cut whole before among them. Nothing is due there, but a draft begun before the
 * cut may stand, and what may be done to it follows the order.
 */
const signalStoresOfOrder = ({ lines }: AdministrationPurchaseOrderDoc): void => {
  signalReceiptsOf([
    ...new Set(lines.flatMap(({ deliveryBranchId: id }) => (id === null ? [] : [String(id)]))),
  ]);
};

/** A draft created: one `create` row, then its signal. */
export const auditPurchaseOrderCreated = async (
  doc: AdministrationPurchaseOrderDoc,
): Promise<void> => {
  const id = String(doc._id);
  await auditService.record({
    entityRef: purchaseOrderEntityRef(id),
    action: 'create',
    changes: diffChanges({}, purchaseOrderSnapshot(doc)),
  });
  signalPurchaseOrder(id, String(doc.branchId));
};

/**
 * A draft edited: one `update` row and its signal — and nothing at all when the facts the trail
 * compares did not change (design §10.2), a save that only refreshed the snapshots.
 */
export const auditPurchaseOrderEdited = async (
  before: AdministrationPurchaseOrderDoc,
  after: AdministrationPurchaseOrderDoc,
): Promise<void> => {
  const changes = diffChanges(purchaseOrderSnapshot(before), purchaseOrderSnapshot(after));
  if (changes.length === 0) return;
  const id = String(after._id);
  await auditService.record({ entityRef: purchaseOrderEntityRef(id), action: 'update', changes });
  signalPurchaseOrder(id, String(after.branchId));
};

/** What an act moved: what its order's sources hold, or held, and the requests that were written. */
export interface MovedQuantities {
  held: readonly HeldSource[];
  requests: readonly MovedPurchaseRequest[];
}

/** What was claimed or went back, by request, for the act's row; nothing when nothing moved. */
const movedChange = (field: 'claimed' | 'givenBack', { held }: MovedQuantities): AuditChange[] =>
  held.length === 0
    ? []
    : [
        {
          field,
          old: null,
          new: held.map(
            ({ purchaseRequestId, purchaseRequestNumber, prLineId, itemCode, qty }) => ({
              purchaseRequest: purchaseRequestNumber ?? purchaseRequestId,
              prLineId,
              itemCode,
              qty,
            }),
          ),
        },
      ];

/** One row of an act, what it moved included, then its signal and each written request's. */
const recordAct = async (
  after: AdministrationPurchaseOrderDoc,
  action:
    'approvalDecision' | 'statusChange' | 'administrationPrint' | 'update' | 'cancel' | 'complete',
  changes: AuditChange[],
  moved: MovedQuantities = { held: [], requests: [] },
  as: 'claimed' | 'givenBack' = 'givenBack',
): Promise<void> => {
  const id = String(after._id);
  await auditService.record({
    entityRef: purchaseOrderEntityRef(id),
    action,
    changes: [...changes, ...movedChange(as, moved)],
  });
  signalPurchaseOrder(id, String(after.branchId));
  for (const { id: requestId, branchId } of moved.requests) {
    signalPurchaseRequest(requestId, branchId);
  }
};

/**
 * A draft submitted: one `statusChange` row — the number it is approved by, one kept from before a
 * return among them; its band's type; the total the band is picked by and the one the supplier is
 * paid; the word on an offer that had expired; and what it claimed of each request. Then the signals,
 * and the RFQ's on its own branch: whoever has it open must read its new version.
 */
export const auditPurchaseOrderSubmitted = async (
  before: AdministrationPurchaseOrderDoc,
  after: AdministrationPurchaseOrderDoc,
  claimed: MovedQuantities,
  rfqBranchId: string,
): Promise<void> => {
  await recordAct(
    after,
    'statusChange',
    [
      ...diffChanges({ status: before.status }, { status: after.status }),
      { field: 'number', old: before.number, new: after.number },
      { field: 'requestType', old: null, new: after.approvalRequestType },
      { field: 'totalMinor', old: null, new: after.totalMinor },
      { field: 'finalTotalMinor', old: null, new: after.finalTotalMinor },
      ...(after.expiredOfferNote === null
        ? []
        : [{ field: 'expiredOfferNote', old: null, new: after.expiredOfferNote }]),
    ],
    claimed,
    'claimed',
  );
  signalRfq(String(after.rfqId), rfqBranchId);
};

/**
 * A decision (ADR-041 decision 7): one `approvalDecision` row, written by the order since its types
 * are registered `{ audit: 'host' }` — the status where the rung settled it, the engine's own changes,
 * the band's type and the comment.
 */
export const auditPurchaseOrderDecided = async (
  before: AdministrationPurchaseOrderDoc,
  after: AdministrationPurchaseOrderDoc,
  decision: { auditChanges: readonly AuditChange[]; comment: string | null },
  given: MovedQuantities,
): Promise<void> => {
  await recordAct(
    after,
    'approvalDecision',
    [
      ...diffChanges({ status: before.status }, { status: after.status }),
      ...decision.auditChanges,
      { field: 'requestType', old: null, new: before.approvalRequestType },
      { field: 'comment', old: null, new: decision.comment },
    ],
    given,
  );
};

/** A return: one `statusChange` row — why, and which round it ended. */
export const auditPurchaseOrderReturned = async (
  before: AdministrationPurchaseOrderDoc,
  after: AdministrationPurchaseOrderDoc,
  { reason, round }: { reason: string; round: number },
  given: MovedQuantities,
): Promise<void> => {
  await recordAct(
    after,
    'statusChange',
    [
      ...diffChanges({ status: before.status }, { status: after.status }),
      { field: 'reason', old: null, new: reason },
      { field: 'round', old: null, new: round },
    ],
    given,
  );
};

/**
 * An order sent to its supplier: one `statusChange` row — the status's move, and when. Its goods are due
 * from then on.
 */
export const auditPurchaseOrderIssued = async (
  before: AdministrationPurchaseOrderDoc,
  after: AdministrationPurchaseOrderDoc,
): Promise<void> => {
  await recordAct(
    after,
    'statusChange',
    diffChanges(
      { status: before.status, issuedAt: null },
      { status: after.status, issuedAt: after.issuedAt?.toISOString() ?? null },
    ),
  );
  signalDeliveries(before);
};

/**
 * A paper of record printed (design §10.3): one `administrationPrint` row — which paper, and which
 * print of it. A preview writes none.
 */
export const auditPurchaseOrderPrinted = async (
  doc: AdministrationPurchaseOrderDoc,
): Promise<void> => {
  await recordAct(doc, 'administrationPrint', [
    { field: 'paper', old: null, new: 'purchaseOrder' },
    { field: 'printNumber', old: null, new: doc.printCount },
  ]);
};

/** The signed copy filed, replaced or withdrawn: one `update` row, its file's id old and new. */
export const auditPurchaseOrderSignedCopy = async (
  before: AdministrationPurchaseOrderDoc,
  after: AdministrationPurchaseOrderDoc,
): Promise<void> => {
  const fileId = ({ signedCopy }: AdministrationPurchaseOrderDoc): string | null =>
    signedCopy === null ? null : String(signedCopy.fileId);
  await recordAct(after, 'update', [
    { field: 'signedCopy', old: fileId(before), new: fileId(after) },
  ]);
};

/** What was cut of a line, named as the trail names it: an item may be split by warehouse. */
export interface CutLine {
  itemCode: string;
  deliveryWarehouse: string | null;
  qty: number;
}

const cutsOf = (cuts: readonly CutLine[]): CutLine[] =>
  cuts.map(({ itemCode, deliveryWarehouse, qty }) => ({ itemCode, deliveryWarehouse, qty }));

/**
 * A cancel of what was left (P4 plan §10.2): one `cancel` row that says its scope, since the order's
 * status does not move — each line as its item's code, where it was to be delivered and the quantity
 * cut; the reason; and what went back to which request. Of an order not sent yet, nothing was due.
 */
export const auditPurchaseOrderRemainderCancelled = async (
  before: AdministrationPurchaseOrderDoc,
  after: AdministrationPurchaseOrderDoc,
  cancelled: { reason: string; cuts: readonly CutLine[] },
  given: MovedQuantities,
): Promise<void> => {
  await recordAct(
    after,
    'cancel',
    [
      { field: 'scope', old: null, new: 'remainder' },
      { field: 'lines', old: null, new: cutsOf(cancelled.cuts) },
      { field: 'reason', old: null, new: cancelled.reason },
    ],
    given,
  );
  if (PO_RECEIVABLE[before.status]) signalDeliveries(before);
};

/**
 * An order ended short (P5 plan §10.2): one `cancel` row, as a cancel of what was left, which also says
 * that it ended the order, with the status's move. Its act signals the requests: every one the order
 * cites, and not those alone that something went back to.
 */
export const auditPurchaseOrderShortClosed = async (
  before: AdministrationPurchaseOrderDoc,
  after: AdministrationPurchaseOrderDoc,
  cancelled: { reason: string; cuts: readonly CutLine[] },
  givenBack: readonly HeldSource[],
): Promise<void> => {
  await recordAct(
    after,
    'cancel',
    [
      { field: 'scope', old: null, new: 'remainder' },
      { field: 'shortClosed', old: null, new: true },
      ...diffChanges({ status: before.status }, { status: after.status }),
      { field: 'lines', old: null, new: cutsOf(cancelled.cuts) },
      { field: 'reason', old: null, new: cancelled.reason },
    ],
    { held: givenBack, requests: [] },
  );
  signalDeliveries(before);
};

/**
 * An order cancelled: one `cancel` row — the status's move and the reason. Of one never sent, nothing was
 * due.
 */
export const auditPurchaseOrderCancelled = async (
  before: AdministrationPurchaseOrderDoc,
  after: AdministrationPurchaseOrderDoc,
  given: MovedQuantities,
): Promise<void> => {
  await recordAct(
    after,
    'cancel',
    diffChanges(
      { status: before.status, reason: null },
      { status: after.status, reason: after.cancelReason },
    ),
    given,
  );
  if (PO_RECEIVABLE[before.status]) signalDeliveries(before);
};

/**
 * What a posted goods receipt leaves on its order, after its commit (P5 plan §10.1, §10.2). One that is
 * still to receive takes no row: its status did not change, and the receipt's own row says what came. One
 * that the receipt completed takes one `complete` row, with the receipt's id and number, and so does each
 * request that closed with it; then each branch its lines name is told, and every request it cites, for
 * `requests` names those written alone.
 */
export const auditPurchaseOrderReceived = async (
  { order, closed, closedRequests }: ReceivedOrder,
  goodsReceipt: { id: string; number: string },
): Promise<void> => {
  const id = String(order._id);
  if (!closed) {
    signalPurchaseOrder(id, String(order.branchId));
    return;
  }
  await recordAct(order, 'complete', [
    // Goods are received on an issued order alone.
    { field: 'status', old: 'issued', new: order.status },
    { field: 'goodsReceipt', old: null, new: { ...goodsReceipt } },
  ]);
  const purchaseOrder = { id, number: order.number };
  for (const request of closedRequests) {
    await auditPurchaseRequestClosed(request, { purchaseOrder });
  }
  signalStoresOfOrder(order);
  await signalPurchaseRequests(citedRequestIds(order.lines));
};

/**
 * What a posted supplier return leaves on the order its goods came on, after its commit (P5 plan §10.1,
 * §10.2). Its signal always, also where it got nothing back: the order's page names the returns of its
 * receipts, and its buyer may be in no other room that hears of one. A reopened order takes one
 * `statusChange` row, with the return's id and number; any other keeps its status, and the return's own
 * row says what it did. An order that had ended and got its quantity back also tells each branch its
 * lines name, and every request it cites, for `requests` names those written alone.
 */
export const auditReceivedLinesGivenBack = async (
  { before, order, gaveBack, reopened }: GivenBackOrder,
  supplierReturn: { id: string; number: string },
): Promise<void> => {
  if (reopened) {
    await recordAct(order, 'statusChange', [
      ...diffChanges({ status: before.status }, { status: order.status }),
      { field: 'supplierReturn', old: null, new: { ...supplierReturn } },
    ]);
  } else {
    signalPurchaseOrder(String(order._id), String(order.branchId));
  }
  if (!gaveBack || PO_RECEIVABLE[before.status]) return;
  signalStoresOfOrder(before);
  await signalPurchaseRequests(citedRequestIds(before.lines));
};
