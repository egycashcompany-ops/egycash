// Stock issues (P6 plan §6.2, §7.2) — «إذن صرف»: what a store gives out of one approved material request, into
// one person's hands. Written as a draft that moves nothing and holds nothing of the request, numbered as it
// is posted, and never deleted: it ends posted or cancelled. The whole document ships at once (P6.3), and the
// slices after it fill what its posting, its paper and its returns write.
//
// THE REQUEST'S, FOR GOOD. The request is named at the create and never changes, and with it the store and the
// department that asked. `branchId` is the store's branch, the one scope field. `department.departmentId` and
// the recipient's are reference-only: no selector scopes by either.
//
// SNAPSHOTS, NOT LOOKUPS (design §2.1). The store is copied, and rewritten from live data on every draft save;
// the recipient is copied as the save that names them finds them in HR, and again as the posting does. A
// line's item and its unit are the REQUEST'S line, whatever the item has become since: what was approved is
// what goes out. From the posting all of it is frozen.
import { Schema, model, type Types } from 'mongoose';
import {
  ADMINISTRATION_POSTING_STATUSES,
  type AdministrationPostingStatus,
  type LocalizedString,
} from '@ecms/contracts';
import {
  baseFields,
  baseSchemaOptions,
  type BaseDocFields,
} from '../../../../shared/base/base.model';
import { fileLinkSchema, type AdministrationFileLinkSub } from '../../shared/file-link';
import {
  localized,
  optionalLocalized,
  requesterSnap,
  warehouseSnapSchema,
  type AdministrationRequesterSnap,
} from '../../shared/snapshot-schemas';
// `import type`: the mappers read this model's document, so a runtime import here would load a whole
// feature under everything that maps a document.
import type { AdministrationWarehouseSnap } from '../warehouses/index';

/** What goes out of one line of the request, once in its document. Its `_id` is what a movement cites. */
export interface AdministrationStockIssueLineSub {
  _id: Types.ObjectId;
  /** The request's line, by which an edit keeps this one. */
  mrLineId: Types.ObjectId;
  itemId: Types.ObjectId;
  itemCode: string;
  itemName: LocalizedString;
  unitId: Types.ObjectId;
  unitName: LocalizedString | null;
  qty: number;
  /** What its returns brought back: 0 until the first of them is posted. */
  returnedQty: number;
  notes: string | null;
}

export interface AdministrationStockIssueDoc extends BaseDocFields {
  /** «ISS-2026-000001», taken by the posting. */
  number: string | null;
  /** The Cairo date of the posting, at UTC midnight: the number's year (OD-57 A). */
  businessDate: Date | null;
  status: AdministrationPostingStatus;
  warehouseId: Types.ObjectId;
  warehouse: AdministrationWarehouseSnap;
  /** The store's branch: the scope anchor. */
  branchId: Types.ObjectId;
  branch: { code: string; name: LocalizedString };
  /** The request, always, from the create and for good. */
  materialRequestId: Types.ObjectId;
  materialRequestNumber: string;
  /** The department that asked, as its request names it. Reference-only: it scopes nothing. */
  department: { departmentId: Types.ObjectId; departmentName: LocalizedString | null };
  /** Who takes the goods: the keeper's choice, anybody their key reaches. */
  recipientEmployeeId: Types.ObjectId;
  recipientName: string;
  recipient: AdministrationRequesterSnap;
  notes: string | null;
  lines: AdministrationStockIssueLineSub[];
  /** Its paper as it was signed, once it is posted. */
  signedCopy: AdministrationFileLinkSub | null;
  /** The prints of its paper of record; a preview counts for none. */
  printCount: number;
  lastPrintedAt: Date | null;
  postedAt: Date | null;
  postedByUserId: Types.ObjectId | null;
  /** Whoever posted it, and whoever keeps the store, as they were called that day: its paper names both. */
  postedByName: string | null;
  keeperEmployeeId: Types.ObjectId | null;
  keeperName: string | null;
  cancelledAt: Date | null;
  cancelledByUserId: Types.ObjectId | null;
}

const lineSchema = new Schema<AdministrationStockIssueLineSub>({
  mrLineId: { type: Schema.Types.ObjectId, required: true },
  itemId: { type: Schema.Types.ObjectId, required: true },
  itemCode: { type: String, required: true },
  itemName: localized(),
  unitId: { type: Schema.Types.ObjectId, required: true },
  unitName: optionalLocalized(),
  qty: { type: Number, required: true, min: 1 },
  returnedQty: { type: Number, required: true, default: 0, min: 0 },
  notes: { type: String, default: null },
});

const stockIssueSchema = new Schema<AdministrationStockIssueDoc>(
  {
    number: { type: String, default: null },
    businessDate: { type: Date, default: null },
    status: {
      type: String,
      enum: ADMINISTRATION_POSTING_STATUSES,
      required: true,
      default: 'draft',
    },
    warehouseId: { type: Schema.Types.ObjectId, required: true },
    warehouse: { type: warehouseSnapSchema, required: true },
    branchId: { type: Schema.Types.ObjectId, required: true },
    branch: { code: { type: String, required: true }, name: localized() },
    materialRequestId: { type: Schema.Types.ObjectId, required: true },
    materialRequestNumber: { type: String, required: true },
    department: {
      departmentId: { type: Schema.Types.ObjectId, required: true },
      departmentName: optionalLocalized(),
    },
    recipientEmployeeId: { type: Schema.Types.ObjectId, required: true },
    recipientName: { type: String, required: true },
    recipient: requesterSnap(),
    notes: { type: String, default: null },
    lines: { type: [lineSchema], required: true, default: [] },
    signedCopy: { type: fileLinkSchema, default: null },
    printCount: { type: Number, required: true, default: 0, min: 0 },
    lastPrintedAt: { type: Date, default: null },
    postedAt: { type: Date, default: null },
    postedByUserId: { type: Schema.Types.ObjectId, default: null },
    postedByName: { type: String, default: null },
    keeperEmployeeId: { type: Schema.Types.ObjectId, default: null },
    keeperName: { type: String, default: null },
    cancelledAt: { type: Date, default: null },
    cancelledByUserId: { type: Schema.Types.ObjectId, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);

// The number's own uniqueness (design §2.1, Indexes): partial on its type, so drafts never collide,
// and over deleted rows too, since a number is never reused.
stockIssueSchema.index(
  { number: 1 },
  { name: 'ux_number', unique: true, partialFilterExpression: { number: { $type: 'string' } } },
);
// The register, newest first, within a branch reach.
stockIssueSchema.index(
  { branchId: 1, status: 1, createdAt: -1 },
  { name: 'ix_branch_status_created' },
);
// What was posted in one store.
stockIssueSchema.index({ warehouseId: 1, postedAt: -1 }, { name: 'ix_warehouse_posted' });
// What stands on a request: asked by its page, and by the acts that end it (P6 plan §7.5).
stockIssueSchema.index({ materialRequestId: 1 }, { name: 'ix_mr' });
// What one person received, and what one department was given.
stockIssueSchema.index({ recipientEmployeeId: 1, postedAt: -1 }, { name: 'ix_recipient' });
stockIssueSchema.index({ 'department.departmentId': 1, postedAt: -1 }, { name: 'ix_department' });

export const AdministrationStockIssueModel = model<AdministrationStockIssueDoc>(
  'AdministrationStockIssue',
  stockIssueSchema,
  'administration_stock_issues',
);
