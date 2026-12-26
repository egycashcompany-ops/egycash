// What a purchase request tells the rest of the system (design §8; P2 plan §10.3): one emitting
// helper per event name, each an in-process emit after the act's commit with its payload written
// as an object literal, one key per line — the form the platform's publisher scan reads its keys
// in (design §8.1). Facts only: ids, the number, the scope a filter needs, a count; no names, no
// free text, no amounts. Nothing that happens to a draft is an event, and a return emits nothing
// (design §8.2), so the first fact is the submission; then the decision that settles the chain,
// approved or rejected (P2.4) — an intermediate rung's decision is no event — the cancel of a
// request past draft, by a holder of the cancel key or as its requester's withdrawal (P2.5), and its
// close (P5.5); a draft's cancel, numbered or not, is none.
import { AdministrationEvents } from '@ecms/contracts';
import { emit } from '../../../../platform/kernel/event-bus';
import type { AdministrationPurchaseRequestDoc } from './purchase-request.model';

/** A draft left for its chain, numbered (design §5.4 row 2): after the submission's commit. */
export const announcePurchaseRequestSubmitted = async (
  doc: AdministrationPurchaseRequestDoc,
): Promise<void> => {
  await emit(AdministrationEvents.PurchaseRequestSubmitted, {
    purchaseRequestId: String(doc._id),
    number: doc.number,
    branchId: String(doc.branchId),
    lineCount: doc.lines.length,
    departmentId: String(doc.departmentId),
    requesterUserId: String(doc.requesterUserId),
    requesterEmployeeId: String(doc.requesterEmployeeId),
  });
};

/** The chain approved the request (design §5.4 row 3): after the settling decision's commit. */
export const announcePurchaseRequestApproved = async (
  doc: AdministrationPurchaseRequestDoc,
): Promise<void> => {
  await emit(AdministrationEvents.PurchaseRequestApproved, {
    purchaseRequestId: String(doc._id),
    number: doc.number,
    branchId: String(doc.branchId),
    lineCount: doc.lines.length,
    departmentId: String(doc.departmentId),
    requesterUserId: String(doc.requesterUserId),
    requesterEmployeeId: String(doc.requesterEmployeeId),
    status: doc.status,
  });
};

/** The chain rejected the request (design §5.4 row 4): after the rejecting decision's commit. */
export const announcePurchaseRequestRejected = async (
  doc: AdministrationPurchaseRequestDoc,
): Promise<void> => {
  await emit(AdministrationEvents.PurchaseRequestRejected, {
    purchaseRequestId: String(doc._id),
    number: doc.number,
    branchId: String(doc.branchId),
    lineCount: doc.lines.length,
    departmentId: String(doc.departmentId),
    requesterUserId: String(doc.requesterUserId),
    requesterEmployeeId: String(doc.requesterEmployeeId),
    status: doc.status,
  });
};

/**
 * A request past draft cancelled (design §5.4 rows 7 and 8): after the cancel's commit, whoever
 * ended it — a holder of the cancel key, or its requester withdrawing it before a decision.
 */
export const announcePurchaseRequestCancelled = async (
  doc: AdministrationPurchaseRequestDoc,
): Promise<void> => {
  await emit(AdministrationEvents.PurchaseRequestCancelled, {
    purchaseRequestId: String(doc._id),
    number: doc.number,
    branchId: String(doc.branchId),
    lineCount: doc.lines.length,
    departmentId: String(doc.departmentId),
    requesterUserId: String(doc.requesterUserId),
    requesterEmployeeId: String(doc.requesterEmployeeId),
    status: doc.status,
    orderStatus: doc.orderStatus,
  });
};

/**
 * A request closed (design §5.4 row 9): after the commit of the act that settled the last of it, the
 * end of an order or the request's own cancel of what is left.
 */
export const announcePurchaseRequestClosed = async (
  doc: AdministrationPurchaseRequestDoc,
): Promise<void> => {
  await emit(AdministrationEvents.PurchaseRequestClosed, {
    purchaseRequestId: String(doc._id),
    number: doc.number,
    branchId: String(doc.branchId),
    lineCount: doc.lines.length,
    departmentId: String(doc.departmentId),
    requesterUserId: String(doc.requesterUserId),
    requesterEmployeeId: String(doc.requesterEmployeeId),
    status: doc.status,
    orderStatus: doc.orderStatus,
  });
};
