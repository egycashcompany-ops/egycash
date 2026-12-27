// Supplier returns (P5 plan §6.5, §7.2) — «مرتجع مشتريات»: what goes back of one posted goods receipt, goods
// given to their supplier again or a line of it that was entered wrongly corrected. Written as a draft that
// moves nothing, numbered as it is posted, and never deleted: it ends posted or cancelled. The whole
// document ships at once (P5.7a), and the slices after it fill what its posting and its paper write.
//
// THE RECEIPT'S, FOR GOOD. The receipt is named at the create and never changes, and with it the store, the
// order, the supplier and the currency. `branchId` is the store's branch, the one scope field; the buyer's,
// `purchaseOrderBranchId`, is kept for whoever may see its prices (§9.3) and for the order's signal (§10.1),
// and no selector scopes by it.
//
// SNAPSHOTS, NOT LOOKUPS (design §2.1). The store is copied, and rewritten from live data on every draft
// save. A line's item, its unit, its price and whether it moved stock are the RECEIPT'S line, whatever the
// item has become since: what went in is what goes out. From the posting all of it is frozen.
import { Schema, model, type Types } from 'mongoose';
import {
  ADMINISTRATION_POSTING_STATUSES,
  ADMINISTRATION_SUPPLIER_RETURN_REASONS,
  type AdministrationPostingStatus,
  type AdministrationSupplierReturnReason,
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
  supplierSnapSchema,
  warehouseSnapSchema,
} from '../../shared/snapshot-schemas';
// `import type`: the mappers read this model's document, so a runtime import here would load whole
// features under everything that maps a document.
import type { AdministrationGoodsReceiptDoc } from '../goods-receipts/index';
import type { AdministrationWarehouseSnap } from '../warehouses/index';

/** What goes back of one line of the receipt, once in its document. Its `_id` is what a movement cites. */
export interface AdministrationSupplierReturnLineSub {
  _id: Types.ObjectId;
  /** The receipt's line, by which an edit keeps this one. */
  grnLineId: Types.ObjectId;
  /** The order's line that it received. */
  poLineId: Types.ObjectId;
  itemId: Types.ObjectId;
  itemCode: string;
  itemName: LocalizedString;
  unitId: Types.ObjectId;
  unitName: LocalizedString | null;
  qty: number;
  /** `entryError` stands on every line or on none (OD-84 B). */
  reasonCode: AdministrationSupplierReturnReason;
  reason: string | null;
  notes: string | null;
  /** The order's price of one unit, as the receipt took it. */
  unitPriceMinor: number;
  /** Whether the receipt's posting moved the stock of it: what moved none in moves none out. */
  movedStock: boolean;
}

export interface AdministrationSupplierReturnDoc extends BaseDocFields {
  /** «SRN-2026-000001», taken by the posting. */
  number: string | null;
  /** The Cairo date of the posting, at UTC midnight: the number's year (OD-57 A). */
  businessDate: Date | null;
  status: AdministrationPostingStatus;
  warehouseId: Types.ObjectId;
  warehouse: AdministrationWarehouseSnap;
  /** The store's branch: the scope anchor. */
  branchId: Types.ObjectId;
  branch: { code: string; name: LocalizedString };
  /** The receipt, always, and what it says of its order: all of it from the create, for good. */
  goodsReceiptId: Types.ObjectId;
  goodsReceiptNumber: string;
  purchaseOrderId: Types.ObjectId;
  purchaseOrderNumber: string;
  /** The buyer's branch. Reference-only: it scopes nothing. */
  purchaseOrderBranchId: Types.ObjectId;
  supplierId: Types.ObjectId;
  supplier: AdministrationGoodsReceiptDoc['supplier'];
  currency: string;
  notes: string | null;
  lines: AdministrationSupplierReturnLineSub[];
  /** What shows why the goods went back, linked only while the return is a draft. */
  attachments: AdministrationAttachmentSub[];
  /** Its form as it was signed, once it is posted. */
  signedCopy: AdministrationFileLinkSub | null;
  /** Whether the order got the quantity back; null until the posting. */
  gaveBack: boolean | null;
  postedAt: Date | null;
  postedByUserId: Types.ObjectId | null;
  /** Whoever posted it, and whoever keeps the store, as they were called that day: its paper names both. */
  postedByName: string | null;
  keeperEmployeeId: Types.ObjectId | null;
  keeperName: string | null;
  cancelledAt: Date | null;
  cancelledByUserId: Types.ObjectId | null;
}

const lineSchema = new Schema<AdministrationSupplierReturnLineSub>({
  grnLineId: { type: Schema.Types.ObjectId, required: true },
  poLineId: { type: Schema.Types.ObjectId, required: true },
  itemId: { type: Schema.Types.ObjectId, required: true },
  itemCode: { type: String, required: true },
  itemName: localized(),
  unitId: { type: Schema.Types.ObjectId, required: true },
  unitName: optionalLocalized(),
  qty: { type: Number, required: true, min: 1 },
  reasonCode: { type: String, enum: ADMINISTRATION_SUPPLIER_RETURN_REASONS, required: true },
  reason: { type: String, default: null },
  notes: { type: String, default: null },
  unitPriceMinor: { type: Number, required: true, min: 0 },
  movedStock: { type: Boolean, required: true },
});

const supplierReturnSchema = new Schema<AdministrationSupplierReturnDoc>(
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
    goodsReceiptId: { type: Schema.Types.ObjectId, required: true },
    goodsReceiptNumber: { type: String, required: true },
    purchaseOrderId: { type: Schema.Types.ObjectId, required: true },
    purchaseOrderNumber: { type: String, required: true },
    purchaseOrderBranchId: { type: Schema.Types.ObjectId, required: true },
    supplierId: { type: Schema.Types.ObjectId, required: true },
    supplier: { type: supplierSnapSchema, required: true },
    currency: { type: String, required: true },
    notes: { type: String, default: null },
    lines: { type: [lineSchema], required: true, default: [] },
    attachments: { type: [attachmentSchema], required: true, default: [] },
    signedCopy: { type: fileLinkSchema, default: null },
    gaveBack: { type: Boolean, default: null },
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
supplierReturnSchema.index(
  { number: 1 },
  { name: 'ux_number', unique: true, partialFilterExpression: { number: { $type: 'string' } } },
);
// The register, newest first, within a branch reach.
supplierReturnSchema.index(
  { branchId: 1, status: 1, createdAt: -1 },
  { name: 'ix_branch_status_created' },
);
// What was posted in one store.
supplierReturnSchema.index({ warehouseId: 1, postedAt: -1 }, { name: 'ix_warehouse_posted' });
// What went back of a receipt, which its record says (P5 plan §6.12).
supplierReturnSchema.index({ goodsReceiptId: 1 }, { name: 'ix_receipt' });
// What went back of an order: the integrity report's (P5.10).
supplierReturnSchema.index({ purchaseOrderId: 1 }, { name: 'ix_po' });

export const AdministrationSupplierReturnModel = model<AdministrationSupplierReturnDoc>(
  'AdministrationSupplierReturn',
  supplierReturnSchema,
  'administration_supplier_returns',
);
