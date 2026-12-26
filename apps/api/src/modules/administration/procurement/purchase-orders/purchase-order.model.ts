// Purchase orders (design §2.5, §5.6; P4 plan §6.1) — «أمر الشراء»: what the company buys of one
// supplier, written from an RFQ's award at the award's prices (OD-27 A). Numbered at its first
// submission, and never deleted: it ends closed, rejected or cancelled.
//
// THE BUYER'S BRANCH, FOR GOOD. `branchId` is the branch of the department copy its creator worked in
// when they drafted it (OD-22 A) — the one scope field, written once. `departmentId` is that copy,
// kept for the Unit its approval chain is read by, and no selector scopes by it. The creator is
// `createdBy`.
//
// SNAPSHOTS, NOT LOOKUPS (design §2.1). The branch, the supplier, each line's item and warehouse are
// copied and rewritten from live data on every draft save, and once more by the submission; frozen
// from there, since what is approved is what the supplier is sent. The prices are the award's, whose
// quotation never changes again.
//
// WHAT ARRIVED (P5 plan §7.8). `receivedQty` is written by `purchase-order-receiving.ts` alone, as goods
// receipts and returns are posted, and `receiptStatus` with it; an order that ends short is stored as
// received in full, since nothing more is to come.
import { Schema, model, type Types } from 'mongoose';
import {
  ADMINISTRATION_PURCHASE_ORDER_RECEIPT_STATUSES,
  ADMINISTRATION_PURCHASE_ORDER_STATUSES,
  type AdministrationPurchaseOrderReceiptStatus,
  type AdministrationPurchaseOrderStatus,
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
import { fileLinkSchema, type AdministrationFileLinkSub } from '../../shared/file-link';
import { signatorySchema, type AdministrationSignatorySub } from '../../shared/signatory-snapshot';
// `import type`: the mappers read this model's document, so a runtime import here would load whole
// features under everything that maps a document.
import type { AdministrationWarehouseSnap } from '../../warehouses/warehouses/index';
import type { AdministrationPurchaseRequestBranchSnap } from '../purchase-requests/index';
import type { AdministrationSupplierPartySnap } from '../suppliers/index';

/** Where part of a line's quantity came from: one line of one purchase request. */
export interface AdministrationPurchaseOrderSourceSub {
  purchaseRequestId: Types.ObjectId;
  /** Copied for the paper; only an approved request is cited, and its number never changes. */
  purchaseRequestNumber: string | null;
  prLineId: Types.ObjectId;
  qty: number;
}

/**
 * One line: a line the award gave this supplier, or part of it. Its `_id` is the `lineId` an edit
 * keeps it by, and what a goods receipt cites. The quantity is its sources' together.
 */
export interface AdministrationPurchaseOrderLineSub {
  _id: Types.ObjectId;
  quotationLineId: Types.ObjectId;
  rfqLineId: Types.ObjectId;
  /** The oldest request first, by when each was approved (OD-25): what is cancelled leaves the last. */
  sources: AdministrationPurchaseOrderSourceSub[];
  itemId: Types.ObjectId;
  itemCode: string;
  itemName: LocalizedString;
  unitId: Types.ObjectId;
  unitName: LocalizedString | null;
  stockTracked: boolean;
  qty: number;
  unitPriceMinor: number;
  lineTotalMinor: number;
  /** Null only on a draft that has not said where the line is delivered. */
  deliveryWarehouseId: Types.ObjectId | null;
  /** The warehouse's branch, which may be another than the buyer's: one department buys for all. */
  deliveryBranchId: Types.ObjectId | null;
  deliveryWarehouse: AdministrationWarehouseSnap | null;
  receivedQty: number;
  cancelledQty: number;
  notes: string | null;
}

export interface AdministrationPurchaseOrderDoc extends BaseDocFields {
  /** «PO-2026-000001», taken by the first submission; kept by a return and on every end. */
  number: string | null;
  /** The Cairo date of the first submission, at UTC midnight: the number's year (OD-57 A). */
  businessDate: Date | null;
  status: AdministrationPurchaseOrderStatus;
  receiptStatus: AdministrationPurchaseOrderReceiptStatus;
  /** The buyer's branch: the scope anchor. */
  branchId: Types.ObjectId;
  branch: AdministrationPurchaseRequestBranchSnap;
  /** Reference-only: the buyer's department copy, for the Unit of the approval. It scopes nothing. */
  departmentId: Types.ObjectId | null;
  departmentName: LocalizedString | null;
  /** The award behind it; null together on an order that no award was behind, which P4 never writes. */
  rfqId: Types.ObjectId | null;
  rfqNumber: string | null;
  quotationId: Types.ObjectId | null;
  supplierQuoteRef: string | null;
  /** The last Cairo day the supplier's offer holds, at UTC midnight. */
  offerValidUntil: Date | null;
  /** Who chose the offer, and so may not approve what is bought by it (OD-21, B3). */
  awardedByUserId: Types.ObjectId | null;
  supplierId: Types.ObjectId;
  supplier: AdministrationSupplierPartySnap;
  /** A Cairo date at UTC midnight. */
  expectedDeliveryAt: Date | null;
  deliveryTerms: string | null;
  paymentTerms: string | null;
  notes: string | null;
  currency: string;
  /** The lines alone: what the band and its chain are picked by (OD-18 A). Money is in minor units. */
  totalMinor: number;
  /** Signed: a charge above the lines, or a discount below them. */
  adjustmentMinor: number;
  adjustmentNote: string | null;
  taxMinor: number;
  finalTotalMinor: number;
  /** That the supplier still holds the price of an offer whose last day has passed. */
  expiredOfferNote: string | null;
  lines: AdministrationPurchaseOrderLineSub[];
  /** The band's request type, stamped by each submission. */
  approvalRequestType: string | null;
  /** The engine's pin (ADR-041 decision 4): written by each submission, cleared by a return. */
  approvalWorkflowId: Types.ObjectId | null;
  approvalChainShape: ApprovalStep[];
  /** The current round's entries. */
  approvalSteps: AdministrationApprovalEntrySub[];
  approvalRounds: AdministrationApprovalRoundSub[];
  /** Copied by the submission, so the paper names later who signed on that day. */
  signatories: AdministrationSignatorySub[];
  signedCopy: AdministrationFileLinkSub | null;
  printCount: number;
  lastPrintedAt: Date | null;
  submittedAt: Date | null;
  submittedBy: Types.ObjectId | null;
  approvedAt: Date | null;
  approvedByUserId: Types.ObjectId | null;
  /** The rejection's reason is its entry's `comment`. */
  rejectedAt: Date | null;
  rejectedByUserId: Types.ObjectId | null;
  /** The latest return; earlier ones are in the audit trail. */
  returnedAt: Date | null;
  returnedByUserId: Types.ObjectId | null;
  returnReason: string | null;
  issuedAt: Date | null;
  issuedByUserId: Types.ObjectId | null;
  cancelledAt: Date | null;
  cancelledByUserId: Types.ObjectId | null;
  /** Null only on a cancelled draft that never took a number. */
  cancelReason: string | null;
  /**
   * When it closed; and who ended it short, and why, null together on one that a goods receipt closed.
   * Absent, all three, on an order saved before P5.5.
   */
  closedAt?: Date | null;
  closedByUserId?: Types.ObjectId | null;
  closeReason?: string | null;
  /** The latest cancel of what was left; earlier ones are in the audit trail. */
  remainderCancelledAt: Date | null;
  remainderCancelledByUserId: Types.ObjectId | null;
  remainderCancelReason: string | null;
}

/** A localized copy that is always there. */
const localized = () => ({
  ar: { type: String, required: true },
  en: { type: String, required: true },
});

/** A localized copy that may be null: a unit no longer on file, a warehouse's branch. */
const optionalLocalized = () => ({ ar: { type: String }, en: { type: String } });

const sourceSchema = new Schema<AdministrationPurchaseOrderSourceSub>(
  {
    purchaseRequestId: { type: Schema.Types.ObjectId, required: true },
    purchaseRequestNumber: { type: String, default: null },
    prLineId: { type: Schema.Types.ObjectId, required: true },
    qty: { type: Number, required: true, min: 1 },
  },
  { _id: false },
);

const warehouseSnapSchema = new Schema<AdministrationWarehouseSnap>(
  {
    code: { type: String, required: true },
    name: localized(),
    branchName: optionalLocalized(),
  },
  { _id: false },
);

const lineSchema = new Schema<AdministrationPurchaseOrderLineSub>({
  quotationLineId: { type: Schema.Types.ObjectId, required: true },
  rfqLineId: { type: Schema.Types.ObjectId, required: true },
  sources: { type: [sourceSchema], required: true },
  itemId: { type: Schema.Types.ObjectId, required: true },
  itemCode: { type: String, required: true },
  itemName: localized(),
  unitId: { type: Schema.Types.ObjectId, required: true },
  unitName: optionalLocalized(),
  stockTracked: { type: Boolean, required: true },
  qty: { type: Number, required: true, min: 1 },
  unitPriceMinor: { type: Number, required: true, min: 0 },
  lineTotalMinor: { type: Number, required: true, min: 0 },
  deliveryWarehouseId: { type: Schema.Types.ObjectId, default: null },
  deliveryBranchId: { type: Schema.Types.ObjectId, default: null },
  deliveryWarehouse: { type: warehouseSnapSchema, default: null },
  receivedQty: { type: Number, required: true, min: 0, default: 0 },
  cancelledQty: { type: Number, required: true, min: 0, default: 0 },
  notes: { type: String, default: null },
});

const purchaseOrderSchema = new Schema<AdministrationPurchaseOrderDoc>(
  {
    number: { type: String, default: null },
    businessDate: { type: Date, default: null },
    status: {
      type: String,
      enum: ADMINISTRATION_PURCHASE_ORDER_STATUSES,
      required: true,
      default: 'draft',
    },
    receiptStatus: {
      type: String,
      enum: ADMINISTRATION_PURCHASE_ORDER_RECEIPT_STATUSES,
      required: true,
      default: 'notReceived',
    },
    branchId: { type: Schema.Types.ObjectId, required: true },
    branch: { code: { type: String, required: true }, name: localized() },
    departmentId: { type: Schema.Types.ObjectId, default: null },
    departmentName: optionalLocalized(),
    rfqId: { type: Schema.Types.ObjectId, default: null },
    rfqNumber: { type: String, default: null },
    quotationId: { type: Schema.Types.ObjectId, default: null },
    supplierQuoteRef: { type: String, default: null },
    offerValidUntil: { type: Date, default: null },
    awardedByUserId: { type: Schema.Types.ObjectId, default: null },
    supplierId: { type: Schema.Types.ObjectId, required: true },
    supplier: {
      code: { type: String, required: true },
      name: localized(),
      taxNumber: { type: String, default: null },
      commercialRegistry: { type: String, default: null },
      address: { type: String, default: null },
    },
    expectedDeliveryAt: { type: Date, default: null },
    deliveryTerms: { type: String, default: null },
    paymentTerms: { type: String, default: null },
    notes: { type: String, default: null },
    currency: { type: String, required: true },
    totalMinor: { type: Number, required: true, min: 0 },
    adjustmentMinor: { type: Number, required: true, default: 0 },
    adjustmentNote: { type: String, default: null },
    taxMinor: { type: Number, required: true, min: 0 },
    finalTotalMinor: { type: Number, required: true, min: 0 },
    expiredOfferNote: { type: String, default: null },
    lines: { type: [lineSchema], required: true, default: [] },
    approvalRequestType: { type: String, default: null },
    // Declared by the engine, so a pinned rung is validated as a chain row's own rung is.
    ...approvalPinFields,
    approvalSteps: { type: [approvalEntrySchema], required: true, default: [] },
    approvalRounds: { type: [approvalRoundSchema], required: true, default: [] },
    signatories: { type: [signatorySchema], required: true, default: [] },
    signedCopy: { type: fileLinkSchema, default: null },
    printCount: { type: Number, required: true, min: 0, default: 0 },
    lastPrintedAt: { type: Date, default: null },
    submittedAt: { type: Date, default: null },
    submittedBy: { type: Schema.Types.ObjectId, default: null },
    approvedAt: { type: Date, default: null },
    approvedByUserId: { type: Schema.Types.ObjectId, default: null },
    rejectedAt: { type: Date, default: null },
    rejectedByUserId: { type: Schema.Types.ObjectId, default: null },
    returnedAt: { type: Date, default: null },
    returnedByUserId: { type: Schema.Types.ObjectId, default: null },
    returnReason: { type: String, default: null },
    issuedAt: { type: Date, default: null },
    issuedByUserId: { type: Schema.Types.ObjectId, default: null },
    cancelledAt: { type: Date, default: null },
    cancelledByUserId: { type: Schema.Types.ObjectId, default: null },
    cancelReason: { type: String, default: null },
    closedAt: { type: Date, default: null },
    closedByUserId: { type: Schema.Types.ObjectId, default: null },
    closeReason: { type: String, default: null },
    remainderCancelledAt: { type: Date, default: null },
    remainderCancelledByUserId: { type: Schema.Types.ObjectId, default: null },
    remainderCancelReason: { type: String, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);

// The number's own uniqueness (design §2.1, Indexes): partial on its type, so drafts never collide,
// and over deleted rows too, since a number is never reused.
purchaseOrderSchema.index(
  { number: 1 },
  { name: 'ux_number', unique: true, partialFilterExpression: { number: { $type: 'string' } } },
);
// The register, newest first, within a branch reach.
purchaseOrderSchema.index(
  { branchId: 1, status: 1, createdAt: -1 },
  { name: 'ix_branch_status_created' },
);
// The register, by supplier.
purchaseOrderSchema.index({ supplierId: 1, status: 1 }, { name: 'ix_supplier_status' });
// Which orders buy for a purchase request: its record, the queue's hint and its cancel's answer.
purchaseOrderSchema.index({ 'lines.sources.purchaseRequestId': 1 }, { name: 'ix_pr' });
// What is on its way to a branch's stores (P5 plan §7.14).
purchaseOrderSchema.index(
  { 'lines.deliveryBranchId': 1, status: 1, receiptStatus: 1 },
  { name: 'ix_delivery_receipt' },
);
// Every order of one award: what is ordered of its offers, and what they carry together.
purchaseOrderSchema.index(
  { rfqId: 1 },
  { name: 'ix_rfq', partialFilterExpression: { rfqId: { $type: 'objectId' } } },
);

export const AdministrationPurchaseOrderModel = model<AdministrationPurchaseOrderDoc>(
  'AdministrationPurchaseOrder',
  purchaseOrderSchema,
  'administration_purchase_orders',
);
