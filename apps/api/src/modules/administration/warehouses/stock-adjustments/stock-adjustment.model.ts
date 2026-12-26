// Stock adjustments (P5 plan §6.7, §7.3) — «التسوية المخزنية»: what puts a store's figures right, goods
// found or lost, a wrong entry, a write-off. Written as a draft, approved, and posted by its last
// approval. Numbered at its first submission, and never deleted: it ends posted, rejected or cancelled.
//
// THE STORE'S, FOR GOOD. `warehouseId` is named at the create and never changes, and `branchId` is that
// store's branch: the one scope field. `departmentId` is the store's department, kept for the Unit its
// approval is read by, and no selector scopes by it.
//
// SNAPSHOTS, NOT LOOKUPS (design §2.1). The store and each line's item are copied, and rewritten from
// live data on every draft save. What is approved is what was submitted, so from there they are frozen.
//
// EVERY FIELD OF THE PLAN AT ONCE: the draft's and its cancel's are written from P5.3a, the approval's,
// the posting's and the signed copy's from P5.3b.
import { Schema, model, type Types } from 'mongoose';
import {
  ADMINISTRATION_STOCK_ADJUSTMENT_KINDS,
  ADMINISTRATION_STOCK_ADJUSTMENT_REASON_CODES,
  ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES,
  type AdministrationStockAdjustmentKind,
  type AdministrationStockAdjustmentReason,
  type AdministrationStockAdjustmentStatus,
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
import {
  attachmentSchema,
  fileLinkSchema,
  type AdministrationAttachmentSub,
  type AdministrationFileLinkSub,
} from '../../shared/file-link';
// `import type`: the mappers read this model's document, so a runtime import here would load the
// warehouses' whole feature under everything that maps a document.
import type { AdministrationWarehouseSnap } from '../warehouses/index';

/**
 * One item put right one way, for one reason. Its `_id` is the `lineId` an edit keeps it by, since an
 * item may stand on several lines. Its unit is the one its quantity was written in: the item's own at that
 * moment (OD-07), and kept when the item's changes, until the line is sent in the new one (`itemCopyOf`).
 */
export interface AdministrationStockAdjustmentLineSub {
  _id: Types.ObjectId;
  kind: AdministrationStockAdjustmentKind;
  itemId: Types.ObjectId;
  itemCode: string;
  itemName: LocalizedString;
  unitId: Types.ObjectId;
  unitName: LocalizedString | null;
  qty: number;
  reasonCode: AdministrationStockAdjustmentReason;
  reason: string | null;
  notes: string | null;
}

export interface AdministrationStockAdjustmentDoc extends BaseDocFields {
  /** «ADJ-2026-000001», taken by the first submission; kept by a return and on every end. */
  number: string | null;
  /** The Cairo date of the first submission, at UTC midnight: the number's year (OD-57 A). */
  businessDate: Date | null;
  status: AdministrationStockAdjustmentStatus;
  warehouseId: Types.ObjectId;
  warehouse: AdministrationWarehouseSnap;
  /** The store's branch: the scope anchor. */
  branchId: Types.ObjectId;
  branch: { code: string; name: LocalizedString };
  /** Reference-only: the store's department as the create, then each submission, read it. */
  departmentId: Types.ObjectId | null;
  notes: string | null;
  lines: AdministrationStockAdjustmentLineSub[];
  /** The evidence (OD-76 A), linked only while the adjustment is a draft. */
  attachments: AdministrationAttachmentSub[];
  signedCopy: AdministrationFileLinkSub | null;
  approvalRequestType: string | null;
  /** The engine's pin (ADR-041 decision 4): written by each submission, cleared by a return. */
  approvalWorkflowId: Types.ObjectId | null;
  approvalChainShape: ApprovalStep[];
  /** The current round's entries. */
  approvalSteps: AdministrationApprovalEntrySub[];
  approvalRounds: AdministrationApprovalRoundSub[];
  submittedAt: Date | null;
  submittedBy: Types.ObjectId | null;
  /** For the paper, as they were called at the submission. HR's permanent delete rewrites both names. */
  submittedByName: string | null;
  keeperEmployeeId: Types.ObjectId | null;
  keeperName: string | null;
  postedAt: Date | null;
  postedByUserId: Types.ObjectId | null;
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
}

/** A localized copy that is always there. */
const localized = () => ({
  ar: { type: String, required: true },
  en: { type: String, required: true },
});

/** A localized copy that may be null: a unit no longer on file, a branch that could not be named. */
const optionalLocalized = () => ({ ar: { type: String }, en: { type: String } });

const warehouseSnapSchema = new Schema<AdministrationWarehouseSnap>(
  {
    code: { type: String, required: true },
    name: localized(),
    branchName: optionalLocalized(),
  },
  { _id: false },
);

const lineSchema = new Schema<AdministrationStockAdjustmentLineSub>({
  kind: { type: String, enum: ADMINISTRATION_STOCK_ADJUSTMENT_KINDS, required: true },
  itemId: { type: Schema.Types.ObjectId, required: true },
  itemCode: { type: String, required: true },
  itemName: localized(),
  unitId: { type: Schema.Types.ObjectId, required: true },
  unitName: optionalLocalized(),
  qty: { type: Number, required: true, min: 1 },
  reasonCode: { type: String, enum: ADMINISTRATION_STOCK_ADJUSTMENT_REASON_CODES, required: true },
  reason: { type: String, default: null },
  notes: { type: String, default: null },
});

const stockAdjustmentSchema = new Schema<AdministrationStockAdjustmentDoc>(
  {
    number: { type: String, default: null },
    businessDate: { type: Date, default: null },
    status: {
      type: String,
      enum: ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES,
      required: true,
      default: 'draft',
    },
    warehouseId: { type: Schema.Types.ObjectId, required: true },
    warehouse: { type: warehouseSnapSchema, required: true },
    branchId: { type: Schema.Types.ObjectId, required: true },
    branch: { code: { type: String, required: true }, name: localized() },
    departmentId: { type: Schema.Types.ObjectId, default: null },
    notes: { type: String, default: null },
    lines: { type: [lineSchema], required: true, default: [] },
    attachments: { type: [attachmentSchema], required: true, default: [] },
    signedCopy: { type: fileLinkSchema, default: null },
    approvalRequestType: { type: String, default: null },
    // Declared by the engine, so a pinned rung is validated as a chain row's own rung is.
    ...approvalPinFields,
    approvalSteps: { type: [approvalEntrySchema], required: true, default: [] },
    approvalRounds: { type: [approvalRoundSchema], required: true, default: [] },
    submittedAt: { type: Date, default: null },
    submittedBy: { type: Schema.Types.ObjectId, default: null },
    submittedByName: { type: String, default: null },
    keeperEmployeeId: { type: Schema.Types.ObjectId, default: null },
    keeperName: { type: String, default: null },
    postedAt: { type: Date, default: null },
    postedByUserId: { type: Schema.Types.ObjectId, default: null },
    rejectedAt: { type: Date, default: null },
    rejectedByUserId: { type: Schema.Types.ObjectId, default: null },
    returnedAt: { type: Date, default: null },
    returnedByUserId: { type: Schema.Types.ObjectId, default: null },
    returnReason: { type: String, default: null },
    cancelledAt: { type: Date, default: null },
    cancelledByUserId: { type: Schema.Types.ObjectId, default: null },
    cancelReason: { type: String, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);

// The number's own uniqueness (design §2.1, Indexes): partial on its type, so drafts never collide,
// and over deleted rows too, since a number is never reused.
stockAdjustmentSchema.index(
  { number: 1 },
  { name: 'ux_number', unique: true, partialFilterExpression: { number: { $type: 'string' } } },
);
// The register, newest first, within a branch reach; and what awaits a decision there.
stockAdjustmentSchema.index(
  { branchId: 1, status: 1, createdAt: -1 },
  { name: 'ix_branch_status_created' },
);
// What was posted in one store.
stockAdjustmentSchema.index({ warehouseId: 1, postedAt: -1 }, { name: 'ix_warehouse_posted' });

export const AdministrationStockAdjustmentModel = model<AdministrationStockAdjustmentDoc>(
  'AdministrationStockAdjustment',
  stockAdjustmentSchema,
  'administration_stock_adjustments',
);
