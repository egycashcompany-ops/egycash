// Goods receipts (P5 plan §6.4, §7.2) — «إذن استلام»: what a store took in of one purchase order, in one
// delivery. Written as a draft that moves nothing, numbered as it is posted, and never deleted: it ends
// posted or cancelled. The whole document ships at once (P5.6), and the slices after it fill what its
// posting, its returns and its paper write.
//
// THE ORDER'S AND THE STORE'S, FOR GOOD. Both are named at the create and never change. `branchId` is the
// store's branch, the one scope field; the buyer's, `purchaseOrderBranchId`, is kept for the order's signal
// (§10.1) and for whoever may see its prices (§9.3), and no selector scopes by it.
//
// SNAPSHOTS, NOT LOOKUPS (design §2.1). The store is copied, and rewritten from live data on every draft
// save. A line's item, its unit and its price are the ORDER'S line as it was sent to the supplier, not the
// item as it is named now: what arrives is held against what was ordered. From the posting all of it is
// frozen.
import { Schema, model, type Types } from 'mongoose';
import {
  ADMINISTRATION_POSTING_STATUSES,
  ADMINISTRATION_REJECTION_REASONS,
  type AdministrationPostingStatus,
  type AdministrationRejectionReason,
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
import { localized, optionalLocalized, warehouseSnapSchema } from '../../shared/snapshot-schemas';
// `import type`: the mappers read this model's document, so a runtime import here would load whole
// features under everything that maps a document.
import type { AdministrationSupplierPartySnap } from '../../procurement/suppliers/index';
import type { AdministrationWarehouseSnap } from '../warehouses/index';

/** One line of the order as it came, once in its document. Its `_id` is what movements and returns cite. */
export interface AdministrationGoodsReceiptLineSub {
  _id: Types.ObjectId;
  /** The order's line, by which an edit keeps this one. */
  poLineId: Types.ObjectId;
  itemId: Types.ObjectId;
  itemCode: string;
  itemName: LocalizedString;
  unitId: Types.ObjectId;
  unitName: LocalizedString | null;
  /** What was delivered: accepted and refused together. */
  qty: number;
  acceptedQty: number;
  rejectedQty: number;
  /** Why the rest was refused (OD-34 A). A draft may leave it unsaid. */
  reasonCode: AdministrationRejectionReason | null;
  reason: string | null;
  notes: string | null;
  /** What supplier returns took back of what was accepted. */
  returnedQty: number;
  /** The order's price of one unit, net of tax and of the order's own adjustment (P4 plan §1.2). */
  unitPriceMinor: number;
  /** Whether the posting wrote a movement of it; null until then. */
  movedStock: boolean | null;
}

export interface AdministrationGoodsReceiptDoc extends BaseDocFields {
  /** «GRN-2026-000001», taken by the posting. */
  number: string | null;
  /** The Cairo date of the posting, at UTC midnight: the number's year (OD-57 A). */
  businessDate: Date | null;
  status: AdministrationPostingStatus;
  warehouseId: Types.ObjectId;
  warehouse: AdministrationWarehouseSnap;
  /** The store's branch: the scope anchor. */
  branchId: Types.ObjectId;
  branch: { code: string; name: LocalizedString };
  /** The order, always (OD-33 A), and what it says of itself: all of it from the create, for good. */
  purchaseOrderId: Types.ObjectId;
  purchaseOrderNumber: string;
  /** The buyer's branch. Reference-only: it scopes nothing. */
  purchaseOrderBranchId: Types.ObjectId;
  supplierId: Types.ObjectId;
  supplier: AdministrationSupplierPartySnap;
  currency: string;
  /** The supplier's own number of the paper the goods came with. */
  deliveryNoteNo: string | null;
  notes: string | null;
  lines: AdministrationGoodsReceiptLineSub[];
  /** What came with the goods, linked only while the receipt is a draft. */
  attachments: AdministrationAttachmentSub[];
  /** Its form as it was signed, once it is posted. */
  signedCopy: AdministrationFileLinkSub | null;
  postedAt: Date | null;
  postedByUserId: Types.ObjectId | null;
  /** Whoever posted it, and whoever keeps the store, as they were called that day: its paper names both. */
  postedByName: string | null;
  keeperEmployeeId: Types.ObjectId | null;
  keeperName: string | null;
  printCount: number;
  lastPrintedAt: Date | null;
  cancelledAt: Date | null;
  cancelledByUserId: Types.ObjectId | null;
}

const lineSchema = new Schema<AdministrationGoodsReceiptLineSub>({
  poLineId: { type: Schema.Types.ObjectId, required: true },
  itemId: { type: Schema.Types.ObjectId, required: true },
  itemCode: { type: String, required: true },
  itemName: localized(),
  unitId: { type: Schema.Types.ObjectId, required: true },
  unitName: optionalLocalized(),
  qty: { type: Number, required: true, min: 1 },
  acceptedQty: { type: Number, required: true, min: 0 },
  rejectedQty: { type: Number, required: true, min: 0 },
  reasonCode: { type: String, enum: ADMINISTRATION_REJECTION_REASONS, default: null },
  reason: { type: String, default: null },
  notes: { type: String, default: null },
  returnedQty: { type: Number, required: true, min: 0, default: 0 },
  unitPriceMinor: { type: Number, required: true, min: 0 },
  movedStock: { type: Boolean, default: null },
});

const goodsReceiptSchema = new Schema<AdministrationGoodsReceiptDoc>(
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
    purchaseOrderId: { type: Schema.Types.ObjectId, required: true },
    purchaseOrderNumber: { type: String, required: true },
    purchaseOrderBranchId: { type: Schema.Types.ObjectId, required: true },
    supplierId: { type: Schema.Types.ObjectId, required: true },
    supplier: {
      code: { type: String, required: true },
      name: localized(),
      taxNumber: { type: String, default: null },
      commercialRegistry: { type: String, default: null },
      address: { type: String, default: null },
    },
    currency: { type: String, required: true },
    deliveryNoteNo: { type: String, default: null },
    notes: { type: String, default: null },
    lines: { type: [lineSchema], required: true, default: [] },
    attachments: { type: [attachmentSchema], required: true, default: [] },
    signedCopy: { type: fileLinkSchema, default: null },
    postedAt: { type: Date, default: null },
    postedByUserId: { type: Schema.Types.ObjectId, default: null },
    postedByName: { type: String, default: null },
    keeperEmployeeId: { type: Schema.Types.ObjectId, default: null },
    keeperName: { type: String, default: null },
    printCount: { type: Number, required: true, min: 0, default: 0 },
    lastPrintedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    cancelledByUserId: { type: Schema.Types.ObjectId, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);

// The number's own uniqueness (design §2.1, Indexes): partial on its type, so drafts never collide,
// and over deleted rows too, since a number is never reused.
goodsReceiptSchema.index(
  { number: 1 },
  { name: 'ux_number', unique: true, partialFilterExpression: { number: { $type: 'string' } } },
);
// The register, newest first, within a branch reach.
goodsReceiptSchema.index(
  { branchId: 1, status: 1, createdAt: -1 },
  { name: 'ix_branch_status_created' },
);
// What was posted in one store.
goodsReceiptSchema.index({ warehouseId: 1, postedAt: -1 }, { name: 'ix_warehouse_posted' });
// What stands on an order: asked by every act that ends one (P5 plan §7.10).
goodsReceiptSchema.index({ purchaseOrderId: 1 }, { name: 'ix_po' });
// The register, by supplier, and whatever else came under one of their notes' numbers.
goodsReceiptSchema.index({ supplierId: 1, postedAt: -1 }, { name: 'ix_supplier_posted' });

export const AdministrationGoodsReceiptModel = model<AdministrationGoodsReceiptDoc>(
  'AdministrationGoodsReceipt',
  goodsReceiptSchema,
  'administration_goods_receipts',
);
