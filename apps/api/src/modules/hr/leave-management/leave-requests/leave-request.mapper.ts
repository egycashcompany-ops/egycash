// Doc → DTO. The pending step is DERIVED from the status (the chain stores decided steps
// only — R9b dynamic manager binding).
//
// The configured chain's trail is PASSED IN rather than resolved here, and the mapper stays
// synchronous because of it. Resolving a chain costs a fan-out across roles, assignments and
// delegations per request, which a list of fifty would pay fifty times over for a column nobody
// reads; only the detail route asks for it.
import {
  type ApprovalTrailDto,
  type LeaveAttachmentDto,
  type LeaveRequestDto,
  type LeaveRequestViewerDto,
  type LeaveSubstituteDto,
} from '@ecms/contracts';
import { type FileDoc } from '../../../../platform/files';
import { dateOnlyIso } from '../../shared/business-date';
import { type LeaveRequestDoc, type LeaveSubstitute } from './leave-request.model';

const toSubstituteDto = (substitute: LeaveSubstitute): LeaveSubstituteDto => ({
  state: substitute.state,
  employeeId: substitute.employeeId === null ? null : String(substitute.employeeId),
  employeeCode: substitute.employeeCode,
  employeeName: substitute.employeeName,
  comment: substitute.comment,
  answeredAt: substitute.answeredAt === null ? null : substitute.answeredAt.toISOString(),
});

export const toLeaveRequestDto = (
  doc: LeaveRequestDoc,
  approvalTrail: ApprovalTrailDto | null = null,
  viewer: LeaveRequestViewerDto | null = null,
): LeaveRequestDto => ({
  id: String(doc._id),
  employeeId: String(doc.employeeId),
  employeeCode: doc.employeeCode,
  employeeName: doc.employeeName,
  branchId: doc.branchId === null ? null : String(doc.branchId),
  departmentId: doc.departmentId === null ? null : String(doc.departmentId),
  sectionId: doc.sectionId === null ? null : String(doc.sectionId),
  typeId: String(doc.typeId),
  typeCode: doc.typeCode,
  status: doc.status,
  startDate: dateOnlyIso(doc.startDate),
  endDate: dateOnlyIso(doc.endDate),
  halfDayStart: doc.halfDayStart,
  halfDayEnd: doc.halfDayEnd,
  days: doc.days,
  reason: doc.reason,
  attachments: doc.attachments.map(String),
  approvals: doc.approvals.map((a) => ({
    step: a.step,
    deciderUserId: String(a.deciderUserId),
    decision: a.decision,
    comment: a.comment,
    at: a.at.toISOString(),
  })),
  pendingStep: doc.status === 'pendingManager' ? 'manager' : doc.status === 'pendingHr' ? 'hr' : null,
  approvalTrail,
  actualReturnDate: doc.actualReturnDate === null ? null : dateOnlyIso(doc.actualReturnDate),
  statusDriveOutcome: doc.statusDriveOutcome,
  cancelReason: doc.cancelReason,
  recordedBy: doc.recordedBy ?? null,
  substitute: doc.substitute == null ? null : toSubstituteDto(doc.substitute),
  viewer,
  createdBy: doc.createdBy === null ? '' : String(doc.createdBy),
  version: doc.__v,
  createdAt: doc.createdAt.toISOString(),
  updatedAt: doc.updatedAt.toISOString(),
});

/**
 * The request as its substitute is sent it (leave design §17): who, which leave and which days.
 * The reason, the files, the approvals and what was written with them are between the employee and
 * whoever decides.
 */
export const toSubstituteLeaveRequestDto = (
  doc: LeaveRequestDoc,
  viewer: LeaveRequestViewerDto | null = null,
): LeaveRequestDto => ({
  ...toLeaveRequestDto(doc, null, viewer),
  reason: null,
  attachments: [],
  approvals: [],
  statusDriveOutcome: null,
  cancelReason: null,
});

/** A file on the request, named as it was uploaded. */
export const toLeaveAttachmentDto = (file: FileDoc): LeaveAttachmentDto => ({
  id: String(file._id),
  name: file.originalName,
  mime: file.mime,
  size: file.size,
  uploadedAt: file.uploadedAt.toISOString(),
  scanStatus: file.scanStatus,
});
