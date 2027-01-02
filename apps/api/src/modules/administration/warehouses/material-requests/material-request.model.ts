// Material requests (design §2.6; P6 plan §6.1), «طلب صرف»: what a department asks a store of its own
// branch for. Drafted by its department's focal point, numbered when it first leaves draft (OD-58 A),
// decided at its requester's department as a purchase request is, and then given out by the store in one
// issue or several. Never deleted: it ends in a terminal status and keeps its number.
//
// FILED WHERE ITS REQUESTER WORKED, FOR GOOD. `branchId` and `departmentId` are where they worked when they
// filed it, the department as that branch's copy; nothing writes them again. The store is always one of that
// branch, so whoever keeps it reads the request by its branch.
//
// SNAPSHOTS, NOT LOOKUPS (design §2.1): every draft's save copies the requester, the branch, the store and
// each line's item again. The localized copies are plain nested objects, never subschemas, for HR's census
// of name copies tests every path against /name$/.
//
// THE COUNTERS say how far the store has come with a line: what it gave out, and what was cut from it.
// `issueStatus` is worked out of them in the write that moves them, and kept, so that a store's list of
// what is still to give out needs no line to be read.
import { Schema, model, type Types } from 'mongoose';
import {
  ADMINISTRATION_MATERIAL_REQUEST_ISSUE_STATUSES,
  ADMINISTRATION_MATERIAL_REQUEST_REMAINDER_DOORS,
  ADMINISTRATION_MATERIAL_REQUEST_STATUSES,
  type AdministrationMaterialRequestIssueStatus,
  type AdministrationMaterialRequestRemainderDoor,
  type AdministrationMaterialRequestStatus,
  type ApprovalStep,
  type LocalizedString,
} from '@ecms/contracts';
import { approvalPinFields } from '../../../../platform/approvals';
import {
  baseFields,
  baseSchemaOptions,
  type BaseDocFields,
} from '../../../../shared/base/base.model';
import {
  approvalEntrySchema,
  approvalRoundSchema,
  type AdministrationApprovalEntrySub,
  type AdministrationApprovalRoundSub,
} from '../../shared/approval-trail';
import { attachmentSchema, type AdministrationAttachmentSub } from '../../shared/file-link';
import {
  localized,
  optionalLocalized,
  requesterSnap,
  type AdministrationBranchSnap,
  type AdministrationRequesterSnap,
} from '../../shared/snapshot-schemas';

/** One line (P6 plan §6.1). Its `_id` is the `lineId` an edit keeps it by, and what an issue cites. */
export interface AdministrationMaterialRequestLineSub {
  _id: Types.ObjectId;
  itemId: Types.ObjectId;
  itemCode: string;
  itemName: LocalizedString;
  /** The unit its quantity was written in: the item's own on the day of the save. */
  unitId: Types.ObjectId;
  unitName: LocalizedString | null;
  qty: number;
  /** What the store gave out of it. A return of goods does not lower it (OD-43 (i)). */
  issuedQty: number;
  /** What the approvers cut of it, and what was left of it when the request was ended. */
  cancelledQty: number;
  notes: string | null;
}

export interface AdministrationMaterialRequestDoc extends BaseDocFields {
  /** «MR-2027-000001», taken by the first submission; kept by a return and on every end. */
  number: string | null;
  status: AdministrationMaterialRequestStatus;
  issueStatus: AdministrationMaterialRequestIssueStatus;
  /** The scope's anchor: the requester's branch, which is the store's too. */
  branchId: Types.ObjectId;
  /** That branch's copy of the requester's department: the scope's second axis, and the approval's Unit. */
  departmentId: Types.ObjectId;
  branch: AdministrationBranchSnap;
  /** Always the caller of the create: the repository's owner field. */
  requesterUserId: Types.ObjectId;
  requesterEmployeeId: Types.ObjectId;
  requesterName: string;
  requester: AdministrationRequesterSnap;
  warehouseId: Types.ObjectId;
  /** The store as the last save copied it. Its branch's name is the request's own branch's. */
  warehouse: { code: string; name: LocalizedString };
  notes: string | null;
  /** The Cairo date of the first submission, at UTC midnight: the number's year (OD-57 A). */
  businessDate: Date | null;
  lines: AdministrationMaterialRequestLineSub[];
  attachments: AdministrationAttachmentSub[];
  /** The approval type it was submitted under. */
  approvalRequestType: string | null;
  /** The engine's pin (ADR-041 decision 4): written by each submission, cleared by a return. */
  approvalWorkflowId: Types.ObjectId | null;
  approvalChainShape: ApprovalStep[];
  approvalSteps: AdministrationApprovalEntrySub[];
  approvalRounds: AdministrationApprovalRoundSub[];
  submittedBy: Types.ObjectId | null;
  submittedAt: Date | null;
  approvedAt: Date | null;
  approvedByUserId: Types.ObjectId | null;
  rejectedAt: Date | null;
  rejectedByUserId: Types.ObjectId | null;
  returnedAt: Date | null;
  returnedByUserId: Types.ObjectId | null;
  returnReason: string | null;
  cancelledAt: Date | null;
  cancelledByUserId: Types.ObjectId | null;
  cancelReason: string | null;
  /** The latest cancel of what was left, and on whose behalf: the department's or the store's. */
  remainderCancelledAt: Date | null;
  remainderCancelledByUserId: Types.ObjectId | null;
  remainderCancelReason: string | null;
  remainderCancelledAs: AdministrationMaterialRequestRemainderDoor | null;
  closedAt: Date | null;
}

const lineSchema = new Schema<AdministrationMaterialRequestLineSub>({
  itemId: { type: Schema.Types.ObjectId, required: true },
  itemCode: { type: String, required: true },
  itemName: localized(),
  unitId: { type: Schema.Types.ObjectId, required: true },
  unitName: optionalLocalized(),
  qty: { type: Number, required: true, min: 1 },
  issuedQty: { type: Number, required: true, min: 0, default: 0 },
  cancelledQty: { type: Number, required: true, min: 0, default: 0 },
  notes: { type: String, default: null },
});

const materialRequestSchema = new Schema<AdministrationMaterialRequestDoc>(
  {
    number: { type: String, default: null },
    status: {
      type: String,
      enum: ADMINISTRATION_MATERIAL_REQUEST_STATUSES,
      required: true,
      default: 'draft',
    },
    issueStatus: {
      type: String,
      enum: ADMINISTRATION_MATERIAL_REQUEST_ISSUE_STATUSES,
      required: true,
      default: 'notIssued',
    },
    branchId: { type: Schema.Types.ObjectId, required: true },
    departmentId: { type: Schema.Types.ObjectId, required: true },
    branch: { code: { type: String, required: true }, name: localized() },
    requesterUserId: { type: Schema.Types.ObjectId, required: true },
    requesterEmployeeId: { type: Schema.Types.ObjectId, required: true },
    requesterName: { type: String, required: true },
    requester: requesterSnap(),
    warehouseId: { type: Schema.Types.ObjectId, required: true },
    warehouse: { code: { type: String, required: true }, name: localized() },
    notes: { type: String, default: null },
    businessDate: { type: Date, default: null },
    lines: { type: [lineSchema], required: true, default: [] },
    attachments: { type: [attachmentSchema], required: true, default: [] },
    approvalRequestType: { type: String, default: null },
    // Declared by the engine, so a pinned rung is validated as a chain row's own rung is.
    ...approvalPinFields,
    approvalSteps: { type: [approvalEntrySchema], required: true, default: [] },
    approvalRounds: { type: [approvalRoundSchema], required: true, default: [] },
    submittedBy: { type: Schema.Types.ObjectId, default: null },
    submittedAt: { type: Date, default: null },
    approvedAt: { type: Date, default: null },
    approvedByUserId: { type: Schema.Types.ObjectId, default: null },
    rejectedAt: { type: Date, default: null },
    rejectedByUserId: { type: Schema.Types.ObjectId, default: null },
    returnedAt: { type: Date, default: null },
    returnedByUserId: { type: Schema.Types.ObjectId, default: null },
    returnReason: { type: String, default: null },
    cancelledAt: { type: Date, default: null },
    cancelledByUserId: { type: Schema.Types.ObjectId, default: null },
    cancelReason: { type: String, default: null },
    remainderCancelledAt: { type: Date, default: null },
    remainderCancelledByUserId: { type: Schema.Types.ObjectId, default: null },
    remainderCancelReason: { type: String, default: null },
    remainderCancelledAs: {
      type: String,
      enum: [...ADMINISTRATION_MATERIAL_REQUEST_REMAINDER_DOORS, null],
      default: null,
    },
    closedAt: { type: Date, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);

// A number is taken once and never used again: unique across every row that holds one, and partial on its
// type so the drafts' nulls never meet.
materialRequestSchema.index(
  { number: 1 },
  { unique: true, name: 'ux_number', partialFilterExpression: { number: { $type: 'string' } } },
);
// The register: a branch's requests by status, newest first.
materialRequestSchema.index(
  { branchId: 1, status: 1, createdAt: -1 },
  { name: 'ix_branch_status_created' },
);
// A department's reader.
materialRequestSchema.index({ departmentId: 1, status: 1 }, { name: 'ix_department_status' });
// What one person asked for, newest first.
materialRequestSchema.index(
  { requesterUserId: 1, createdAt: -1 },
  { name: 'ix_requester_created' },
);
// What a store has still to give out, and whether it may retire.
materialRequestSchema.index(
  { warehouseId: 1, status: 1, issueStatus: 1 },
  { name: 'ix_warehouse_issue' },
);
// The company's: the daily reminder, senior management's page, the integrity report.
materialRequestSchema.index({ status: 1, issueStatus: 1 }, { name: 'ix_status_issue' });

export const AdministrationMaterialRequestModel = model<AdministrationMaterialRequestDoc>(
  'AdministrationMaterialRequest',
  materialRequestSchema,
  'administration_material_requests',
);
