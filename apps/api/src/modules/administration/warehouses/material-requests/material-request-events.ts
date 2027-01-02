// What a material request tells the rest of the system (design §8; P6 plan §10.3): one helper for each
// event, an in-process emit after the act's commit, its payload an object literal with one key on a line,
// the form the platform's publisher scan reads. Facts only: ids, the number, the store, a count; no name, no
// free text. Nothing that happens to a draft is an event, and neither is a rung that does not settle the
// chain, nor a return, nor an issue that leaves something to issue: that one is the stock issue's own.
import { AdministrationEvents } from '@ecms/contracts';
import { emit } from '../../../../platform/kernel/event-bus';
import type { AdministrationMaterialRequestDoc } from './material-request.model';

/** A draft left for its chain, numbered. */
export const announceMaterialRequestSubmitted = async (
  doc: AdministrationMaterialRequestDoc,
): Promise<void> => {
  await emit(AdministrationEvents.MaterialRequestSubmitted, {
    materialRequestId: String(doc._id),
    number: doc.number,
    branchId: String(doc.branchId),
    lineCount: doc.lines.length,
    departmentId: String(doc.departmentId),
    requesterUserId: String(doc.requesterUserId),
    requesterEmployeeId: String(doc.requesterEmployeeId),
    warehouseId: String(doc.warehouseId),
    issueStatus: doc.issueStatus,
    status: doc.status,
  });
};

/** The chain approved it: its store may give it out. */
export const announceMaterialRequestApproved = async (
  doc: AdministrationMaterialRequestDoc,
): Promise<void> => {
  await emit(AdministrationEvents.MaterialRequestApproved, {
    materialRequestId: String(doc._id),
    number: doc.number,
    branchId: String(doc.branchId),
    lineCount: doc.lines.length,
    departmentId: String(doc.departmentId),
    requesterUserId: String(doc.requesterUserId),
    requesterEmployeeId: String(doc.requesterEmployeeId),
    warehouseId: String(doc.warehouseId),
    issueStatus: doc.issueStatus,
    status: doc.status,
  });
};

/** The chain rejected it, for good. */
export const announceMaterialRequestRejected = async (
  doc: AdministrationMaterialRequestDoc,
): Promise<void> => {
  await emit(AdministrationEvents.MaterialRequestRejected, {
    materialRequestId: String(doc._id),
    number: doc.number,
    branchId: String(doc.branchId),
    lineCount: doc.lines.length,
    departmentId: String(doc.departmentId),
    requesterUserId: String(doc.requesterUserId),
    requesterEmployeeId: String(doc.requesterEmployeeId),
    warehouseId: String(doc.warehouseId),
    issueStatus: doc.issueStatus,
    status: doc.status,
  });
};

/** Nothing is left to issue of it. */
export const announceMaterialRequestClosed = async (
  doc: AdministrationMaterialRequestDoc,
): Promise<void> => {
  await emit(AdministrationEvents.MaterialRequestClosed, {
    materialRequestId: String(doc._id),
    number: doc.number,
    branchId: String(doc.branchId),
    lineCount: doc.lines.length,
    departmentId: String(doc.departmentId),
    requesterUserId: String(doc.requesterUserId),
    requesterEmployeeId: String(doc.requesterEmployeeId),
    warehouseId: String(doc.warehouseId),
    issueStatus: doc.issueStatus,
    status: doc.status,
  });
};

/** One past draft cancelled, or withdrawn by whoever asked for it. */
export const announceMaterialRequestCancelled = async (
  doc: AdministrationMaterialRequestDoc,
): Promise<void> => {
  await emit(AdministrationEvents.MaterialRequestCancelled, {
    materialRequestId: String(doc._id),
    number: doc.number,
    branchId: String(doc.branchId),
    lineCount: doc.lines.length,
    departmentId: String(doc.departmentId),
    requesterUserId: String(doc.requesterUserId),
    requesterEmployeeId: String(doc.requesterEmployeeId),
    warehouseId: String(doc.warehouseId),
    issueStatus: doc.issueStatus,
    status: doc.status,
  });
};
