// Purchase requests (design §2.5; P2 plan §6.1): a department's need for items — «طلب شراء». The
// first document of the module: drafted by its department's focal point (OD-16 A), numbered when
// it first leaves draft (OD-58 A), decided on the platform engine at its Unit (OD-17 A), and never
// deleted — it ends in a terminal status and keeps its number.
//
// FILED ON THE REQUESTER'S DEPARTMENT COPY, FOR GOOD. `branchId` and `departmentId` are the copy
// the requester worked in at the create, and the branch that copy lies in (design §7.5); nothing
// writes them again, so moving the requester does not move the request.
//
// SNAPSHOTS, NOT LOOKUPS (design §2.1). The requester's name and facts, the branch and each line's
// item are copied onto the request and rewritten from live data on every draft save and once more
// by each submission; frozen while the request is out of draft, so what a round's approvers
// decided is what the record shows of it. The requester's department is the filing copy's, not
// whatever HR names later, so the register's department and the record's never part. The localized
// copies are declared as plain nested objects, never subschemas: HR's census of name
// copies tests every path against /name$/, and a nested `itemName` lists only its leaves,
// `itemName.ar` and `itemName.en`, which need no classification (P2 plan §6.4).
//
// THE APPROVAL FIELDS are the engine's pin, spread from the platform barrel so a pinned rung is
// held to exactly what a chain row's is (ADR-041 decision 4), and the module's own trail: the
// current round's entries and the rounds a return archived (design §2.1, §5.2).
import { Schema, model, type Types } from 'mongoose';
import {
  ADMINISTRATION_PURCHASE_REQUEST_ORDER_STATUSES,
  ADMINISTRATION_PURCHASE_REQUEST_STATUSES,
  type AdministrationPurchaseRequestOrderStatus,
  type AdministrationPurchaseRequestStatus,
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

/**
 * One line (P2 plan §6.1): the item it names, the item's snapshot, the item's base unit — never
 * the client's (OD-07) — and the counters. Its `_id` is the `lineId` an edit keeps it by and,
 * since P4.4, what an order's line and its claim cite.
 */
export interface AdministrationPurchaseRequestLineSub {
  _id: Types.ObjectId;
  itemId: Types.ObjectId;
  itemCode: string;
  itemName: LocalizedString;
  unitName: LocalizedString | null;
  unitId: Types.ObjectId;
  qty: number;
  /** What purchase orders claim of the line: moved by `purchase-request-progress.ts` alone. */
  orderedQty: number;
  /** What approvers cut (OD-17 (ii)), and what a remainder's cancel took since (P4 plan §7.7). */
  cancelledQty: number;
  notes: string | null;
  /**
   * The item's kind as the line copied it (OD-14 C; the owner's answer of 2026-11-29), for the
   * non-stock mark on the record and in the editor alone. Absent on a line saved before the copy
   * was kept, which reads as unknown — no default, so such a line is never stamped a stock one.
   * Nothing decides on it: P5's posting reads the item's live kind in its own transaction, never
   * the line's copy.
   */
  stockTracked?: boolean;
}

/** What is printed beside the requester's name (design §2.1, `PersonSnap`). */
export interface AdministrationPurchaseRequestPersonSnap {
  employeeCode: string | null;
  jobTitle: LocalizedString | null;
  /** Reference-only: the copy the name below was read for. It grants nothing. */
  departmentId: Types.ObjectId | null;
  departmentName: LocalizedString | null;
}

/** The filing branch as the record prints it (design §2.1, `BranchSnap`). */
export interface AdministrationPurchaseRequestBranchSnap {
  code: string;
  name: LocalizedString;
}

/**
 * One request file on the typed list (list B, design §11.4), linked only while the request is a
 * draft (P2.6).
 */
export interface AdministrationPurchaseRequestAttachmentSub {
  attachmentId: Types.ObjectId;
  fileId: Types.ObjectId;
  categoryKey: string;
  label: string;
  fileName: string;
  mime: string;
  size: number;
  addedByUserId: Types.ObjectId;
  addedAt: Date;
}

export interface AdministrationPurchaseRequestDoc extends BaseDocFields {
  /** «PR-2026-000001», taken by the first submission; kept by a return and on every end. */
  number: string | null;
  status: AdministrationPurchaseRequestStatus;
  orderStatus: AdministrationPurchaseRequestOrderStatus;
  /** The branch the requester's department copy lies in: the scope anchor. */
  branchId: Types.ObjectId;
  /** The requester's department copy: the scope's department axis and the approval Unit's. */
  departmentId: Types.ObjectId;
  /** Always the caller of the create (design §7.3): the repository's owner field. */
  requesterUserId: Types.ObjectId;
  requesterEmployeeId: Types.ObjectId;
  /** The directory's `fullNameAr` (D-22), beside its id so HR's permanent delete can reach it. */
  requesterName: string;
  requester: AdministrationPurchaseRequestPersonSnap;
  branch: AdministrationPurchaseRequestBranchSnap;
  /** A Cairo date at UTC midnight. */
  neededBy: Date | null;
  justification: string | null;
  notes: string | null;
  /** The Cairo date of the first submission, at UTC midnight: the number's year (OD-57 A). */
  businessDate: Date | null;
  lines: AdministrationPurchaseRequestLineSub[];
  attachments: AdministrationPurchaseRequestAttachmentSub[];
  /** `administration.purchaseRequest`, stamped by each submission. */
  approvalRequestType: string | null;
  /** The engine's pin (ADR-041 decision 4): written by each submission, cleared by a return. */
  approvalWorkflowId: Types.ObjectId | null;
  approvalChainShape: ApprovalStep[];
  /** The current round's entries. */
  approvalSteps: AdministrationApprovalEntrySub[];
  approvalRounds: AdministrationApprovalRoundSub[];
  submittedBy: Types.ObjectId | null;
  submittedAt: Date | null;
  approvedAt: Date | null;
  approvedByUserId: Types.ObjectId | null;
  /** The rejection's reason is its entry's `comment`. */
  rejectedAt: Date | null;
  rejectedByUserId: Types.ObjectId | null;
  /** The latest return; earlier ones are in the audit trail. */
  returnedAt: Date | null;
  returnedByUserId: Types.ObjectId | null;
  returnReason: string | null;
  cancelledAt: Date | null;
  cancelledByUserId: Types.ObjectId | null;
  /** Null only on a cancelled draft that never took a number. */
  cancelReason: string | null;
  /**
   * The latest cancel of what was left once something was ordered (P4 plan §7.7); earlier ones are
   * in the audit trail. Absent on a request saved before P4.3.
   */
  remainderCancelledAt?: Date | null;
  remainderCancelledByUserId?: Types.ObjectId | null;
  remainderCancelReason?: string | null;
}

/** A localized copy that is always there. */
const localized = () => ({
  ar: { type: String, required: true },
  en: { type: String, required: true },
});

/** A localized copy that may be null: a unit no longer on file, a person with no job title. */
const optionalLocalized = () => ({ ar: { type: String }, en: { type: String } });

const lineSchema = new Schema<AdministrationPurchaseRequestLineSub>({
  itemId: { type: Schema.Types.ObjectId, required: true },
  itemCode: { type: String, required: true },
  itemName: localized(),
  unitName: optionalLocalized(),
  unitId: { type: Schema.Types.ObjectId, required: true },
  qty: { type: Number, required: true, min: 1 },
  orderedQty: { type: Number, required: true, min: 0, default: 0 },
  cancelledQty: { type: Number, required: true, min: 0, default: 0 },
  notes: { type: String, default: null },
  stockTracked: { type: Boolean },
});

const attachmentSchema = new Schema<AdministrationPurchaseRequestAttachmentSub>(
  {
    attachmentId: { type: Schema.Types.ObjectId, required: true },
    fileId: { type: Schema.Types.ObjectId, required: true },
    categoryKey: { type: String, required: true },
    label: { type: String, required: true },
    fileName: { type: String, required: true },
    mime: { type: String, required: true },
    size: { type: Number, required: true, min: 0 },
    addedByUserId: { type: Schema.Types.ObjectId, required: true },
    addedAt: { type: Date, required: true },
  },
  { _id: false },
);

const purchaseRequestSchema = new Schema<AdministrationPurchaseRequestDoc>(
  {
    number: { type: String, default: null },
    status: {
      type: String,
      enum: ADMINISTRATION_PURCHASE_REQUEST_STATUSES,
      required: true,
      default: 'draft',
    },
    orderStatus: {
      type: String,
      enum: ADMINISTRATION_PURCHASE_REQUEST_ORDER_STATUSES,
      required: true,
      default: 'notOrdered',
    },
    branchId: { type: Schema.Types.ObjectId, required: true },
    departmentId: { type: Schema.Types.ObjectId, required: true },
    requesterUserId: { type: Schema.Types.ObjectId, required: true },
    requesterEmployeeId: { type: Schema.Types.ObjectId, required: true },
    requesterName: { type: String, required: true },
    requester: {
      employeeCode: { type: String, default: null },
      jobTitle: optionalLocalized(),
      departmentId: { type: Schema.Types.ObjectId, default: null },
      departmentName: optionalLocalized(),
    },
    branch: {
      code: { type: String, required: true },
      name: localized(),
    },
    neededBy: { type: Date, default: null },
    justification: { type: String, default: null },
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
    ...baseFields,
  },
  baseSchemaOptions,
);

// A number is taken once a request leaves draft, and never reused (design §2.1, Indexes): unique
// across every row that holds one, deleted or not, and partial on its type so the drafts' nulls
// never collide. The `$type` is also what the series' floor read matches (`highestNumberPipeline`),
// so the planner can use this index for the anchored prefix.
purchaseRequestSchema.index(
  { number: 1 },
  { unique: true, name: 'ux_number', partialFilterExpression: { number: { $type: 'string' } } },
);
// The register's reads, the scope anchor first: a branch's requests by status, newest first.
purchaseRequestSchema.index(
  { branchId: 1, status: 1, createdAt: -1 },
  { name: 'ix_branch_status_created' },
);
// A department reader's register: the copy's requests by status.
purchaseRequestSchema.index({ departmentId: 1, status: 1 }, { name: 'ix_department_status' });
// "Mine": the requester's own requests, newest first — and `own`'s reading.
purchaseRequestSchema.index(
  { requesterUserId: 1, createdAt: -1 },
  { name: 'ix_requester_created' },
);
// Status first, for P2's daily sweep over `pendingApproval`, then the order status, for P3's
// awaiting-sourcing queue (approved and not fully ordered).
purchaseRequestSchema.index({ status: 1, orderStatus: 1 }, { name: 'ix_sourcing' });

export const AdministrationPurchaseRequestModel = model<AdministrationPurchaseRequestDoc>(
  'AdministrationPurchaseRequest',
  purchaseRequestSchema,
  'administration_purchase_requests',
);
