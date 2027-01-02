// Stock returns (P6 plan §6.3, §7.7) — «مرتجع صرف»: goods of one posted issue that came back to the store which
// had given them out. Written as a draft that moves nothing and holds nothing of the issue, numbered as it is
// posted, and never deleted: it ends posted or cancelled. The whole document ships at once (P6.4a), and the
// slices after it fill what its posting and its signed paper write.
//
// THE ISSUE'S, FOR GOOD. The issue is named at the create and never changes, and with it the store and the
// department that had asked. `branchId` is the store's branch, the one scope field. `department.departmentId`
// and the returner's are reference-only: no selector scopes by either.
//
// SNAPSHOTS, NOT LOOKUPS (design §2.1). The store is copied, and rewritten from live data on every draft save;
// the returner is copied as the save that names them finds them in HR, and again as the posting does. A line's
// item and its unit are the ISSUE'S line, whatever the item has become since: what went out is what comes back.
// From the posting all of it is frozen.
import { Schema, model, type Types } from 'mongoose';
import {
  ADMINISTRATION_POSTING_STATUSES,
  ADMINISTRATION_STOCK_RETURN_CONDITIONS,
  ADMINISTRATION_STOCK_RETURN_REASONS,
  type AdministrationPostingStatus,
  type AdministrationStockReturnCondition,
  type AdministrationStockReturnReason,
  type LocalizedString,
} from '@ecms/contracts';
import {
  baseFields,
  baseSchemaOptions,
  type BaseDocFields,
} from '../../../../shared/base/base.model';
import {
  attachmentSchema,
  fileLinkSchema,
  type AdministrationAttachmentSub,
  type AdministrationFileLinkSub,
} from '../../shared/file-link';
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

/** What came back of one line of the issue, once in its document. Its `_id` is what a movement cites. */
export interface AdministrationStockReturnLineSub {
  _id: Types.ObjectId;
  /** The issue's line, by which an edit keeps this one. */
  issueLineId: Types.ObjectId;
  itemId: Types.ObjectId;
  itemCode: string;
  itemName: LocalizedString;
  unitId: Types.ObjectId;
  unitName: LocalizedString | null;
  qty: number;
  /** Either goes back on the balance (OD-43 A): what is damaged leaves it by an approved write-off. */
  condition: AdministrationStockReturnCondition;
  reasonCode: AdministrationStockReturnReason;
  reason: string | null;
  notes: string | null;
}

export interface AdministrationStockReturnDoc extends BaseDocFields {
  /** «RTN-2026-000001», taken by the posting. */
  number: string | null;
  /** The Cairo date of the posting, at UTC midnight: the number's year (OD-57 A). */
  businessDate: Date | null;
  status: AdministrationPostingStatus;
  warehouseId: Types.ObjectId;
  warehouse: AdministrationWarehouseSnap;
  /** The store's branch: the scope anchor. */
  branchId: Types.ObjectId;
  branch: { code: string; name: LocalizedString };
  /** The issue, always, from the create and for good. */
  stockIssueId: Types.ObjectId;
  stockIssueNumber: string;
  /** The department that had asked, as the issue names it. Reference-only: it scopes nothing. */
  department: { departmentId: Types.ObjectId; departmentName: LocalizedString | null };
  /** Who handed the goods back, and who may have left since (OD-44 A). */
  returnedByEmployeeId: Types.ObjectId;
  returnedByName: string;
  returnedBy: AdministrationRequesterSnap;
  notes: string | null;
  lines: AdministrationStockReturnLineSub[];
  /** Photographs of what came back, linked while it is a draft. */
  attachments: AdministrationAttachmentSub[];
  /** Its paper as it was signed, once it is posted. */
  signedCopy: AdministrationFileLinkSub | null;
  postedAt: Date | null;
  postedByUserId: Types.ObjectId | null;
  /** Whoever posted it, and whoever keeps the store, as they were called that day: its paper names both. */
  postedByName: string | null;
  keeperEmployeeId: Types.ObjectId | null;
  keeperName: string | null;
  cancelledAt: Date | null;
  cancelledByUserId: Types.ObjectId | null;
}

const lineSchema = new Schema<AdministrationStockReturnLineSub>({
  issueLineId: { type: Schema.Types.ObjectId, required: true },
  itemId: { type: Schema.Types.ObjectId, required: true },
  itemCode: { type: String, required: true },
  itemName: localized(),
  unitId: { type: Schema.Types.ObjectId, required: true },
  unitName: optionalLocalized(),
  qty: { type: Number, required: true, min: 1 },
  condition: { type: String, enum: ADMINISTRATION_STOCK_RETURN_CONDITIONS, required: true },
  reasonCode: { type: String, enum: ADMINISTRATION_STOCK_RETURN_REASONS, required: true },
  reason: { type: String, default: null },
  notes: { type: String, default: null },
});

const stockReturnSchema = new Schema<AdministrationStockReturnDoc>(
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
    stockIssueId: { type: Schema.Types.ObjectId, required: true },
    stockIssueNumber: { type: String, required: true },
    department: {
      departmentId: { type: Schema.Types.ObjectId, required: true },
      departmentName: optionalLocalized(),
    },
    returnedByEmployeeId: { type: Schema.Types.ObjectId, required: true },
    returnedByName: { type: String, required: true },
    returnedBy: requesterSnap(),
    notes: { type: String, default: null },
    lines: { type: [lineSchema], required: true, default: [] },
    attachments: { type: [attachmentSchema], required: true, default: [] },
    signedCopy: { type: fileLinkSchema, default: null },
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
stockReturnSchema.index(
  { number: 1 },
  { name: 'ux_number', unique: true, partialFilterExpression: { number: { $type: 'string' } } },
);
// The register, newest first, within a branch reach.
stockReturnSchema.index(
  { branchId: 1, status: 1, createdAt: -1 },
  { name: 'ix_branch_status_created' },
);
// What was posted in one store.
stockReturnSchema.index({ warehouseId: 1, postedAt: -1 }, { name: 'ix_warehouse_posted' });
// What came back of one issue, which its record says.
stockReturnSchema.index({ stockIssueId: 1 }, { name: 'ix_issue' });

export const AdministrationStockReturnModel = model<AdministrationStockReturnDoc>(
  'AdministrationStockReturn',
  stockReturnSchema,
  'administration_stock_returns',
);
