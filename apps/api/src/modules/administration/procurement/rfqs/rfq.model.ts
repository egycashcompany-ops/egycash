// Requests for quotation (design §2.5, §5.5; P3 plan §6.1) — «طلب عرض أسعار»: lines of approved
// purchase requests, from any department and branch, combined and sent to several suppliers
// (OD-25 A). Drafted from chosen lines, numbered at its issue, and never deleted: it ends awarded
// or cancelled.
//
// THE BUYER'S BRANCH, FOR GOOD. `branchId` is the branch of the department copy its creator worked
// in when they drafted it (OD-22 A; design §7.5) — the one scope field, written once. No
// department: the departments its lines came from are their purchase requests'. The creator is
// `createdBy`.
//
// SNAPSHOTS, NOT LOOKUPS (design §2.1). The branch, each line's item and each invited supplier are
// copied and rewritten from live data on every draft save, and once more by the issue; frozen from
// there, since the suppliers hold that paper.
//
// EVERY FIELD OF THE PLAN AT ONCE: the draft's and the cancel's are written from P3.2, the number,
// the signatories and the issue's and the close's stamps from P3.3, and the award with its figures
// from P3.6.
import { Schema, model, type Types } from 'mongoose';
import {
  ADMINISTRATION_RFQ_STATUSES,
  type AdministrationRfqStatus,
  type AdministrationSignatoryRole,
  type LocalizedString,
} from '@ecms/contracts';
import {
  baseFields,
  baseSchemaOptions,
  type BaseDocFields,
} from '../../../../shared/base/base.model';
// `import type`: the mappers read this model's document, so a runtime import here would load the
// purchase requests' whole feature under everything that maps a document.
import type { AdministrationPurchaseRequestBranchSnap } from '../purchase-requests/index';
import type { RfqInvalidity } from './rfq-comparison';

/** Where part of a line's quantity came from: one line of one purchase request. */
export interface AdministrationRfqSourceSub {
  purchaseRequestId: Types.ObjectId;
  /** The request's number as it was cited; every request that may be cited holds one. */
  purchaseRequestNumber: string | null;
  prLineId: Types.ObjectId;
  qty: number;
}

/**
 * One line the suppliers price: the item its sources share, that item's snapshot and base unit, and
 * the sum of the sources' quantities — each the server's. Its `_id` is what a quotation's line and
 * the award cite.
 */
export interface AdministrationRfqLineSub {
  _id: Types.ObjectId;
  sources: AdministrationRfqSourceSub[];
  itemId: Types.ObjectId;
  itemCode: string;
  itemName: LocalizedString;
  unitId: Types.ObjectId;
  unitName: LocalizedString | null;
  stockTracked: boolean;
  qty: number;
  notes: string | null;
}

/** A supplier the RFQ is sent to, as the paper names them. */
export interface AdministrationRfqSupplierSub {
  supplierId: Types.ObjectId;
  code: string;
  name: LocalizedString;
}

/** The offer the award chose for one line, whole; a line in no award went to nobody. */
export interface AdministrationRfqAwardSub {
  rfqLineId: Types.ObjectId;
  quotationId: Types.ObjectId;
  quotationLineId: Types.ObjectId;
  supplierId: Types.ObjectId;
  /** Always there when the offer was not the lowest; kept as given when it was. */
  justification: string | null;
}

/** A live quotation the award did not count, and why, as it was judged then (P3 plan §7.6). */
export interface AdministrationRfqInvalidQuotationSub {
  quotationId: Types.ObjectId;
  /** Never empty, in `INVALIDITIES`' order. */
  reasons: RfqInvalidity[];
}

/** Who signs the paper, as the settings named them at the issue (P3 plan §8.3). */
export interface AdministrationRfqSignatorySub {
  role: AdministrationSignatoryRole;
  title: string;
  name: string | null;
}

/** A stored file as a document links it (design §2.1, `FileLink`). */
export interface AdministrationRfqFileLinkSub {
  fileId: Types.ObjectId;
  fileName: string;
  mime: string;
  size: number;
  uploadedAt: Date;
}

export interface AdministrationRfqDoc extends BaseDocFields {
  /** «RFQ-2026-000001», taken by the issue; null on a draft and on one cancelled as a draft. */
  number: string | null;
  /** The Cairo date of the issue, at UTC midnight: the number's year (OD-57 A). */
  businessDate: Date | null;
  status: AdministrationRfqStatus;
  /** The buyer's branch: the scope anchor. */
  branchId: Types.ObjectId;
  branch: AdministrationPurchaseRequestBranchSnap;
  subject: string | null;
  notes: string | null;
  /** The instant offers are due by. */
  responseDueAt: Date | null;
  invitedSuppliers: AdministrationRfqSupplierSub[];
  lines: AdministrationRfqLineSub[];
  awards: AdministrationRfqAwardSub[];
  /**
   * What the award was judged on, kept because a later change of the policy, a file or a supplier
   * must not alter the record (design §12.7). Money is in minor units.
   */
  awardedTotalMinor: number | null;
  currency: string | null;
  requiredQuotations: number | null;
  validQuotationIds: Types.ObjectId[];
  /**
   * The live quotations that did not count. Absent on an RFQ stored before P3.7, whose comparison
   * then names no file or supplier as the reason (P3 plan §7.6).
   */
  invalidQuotations?: AdministrationRfqInvalidQuotationSub[];
  shortfallReason: string | null;
  signatories: AdministrationRfqSignatorySub[];
  awardSignedCopy: AdministrationRfqFileLinkSub | null;
  issuedAt: Date | null;
  issuedByUserId: Types.ObjectId | null;
  biddingClosedAt: Date | null;
  biddingClosedByUserId: Types.ObjectId | null;
  awardedAt: Date | null;
  awardedByUserId: Types.ObjectId | null;
  cancelledAt: Date | null;
  cancelledByUserId: Types.ObjectId | null;
  /** Null only on a draft's cancel that gave none. */
  cancelReason: string | null;
}

/** A localized copy that is always there. */
const localized = () => ({
  ar: { type: String, required: true },
  en: { type: String, required: true },
});

const sourceSchema = new Schema<AdministrationRfqSourceSub>(
  {
    purchaseRequestId: { type: Schema.Types.ObjectId, required: true },
    purchaseRequestNumber: { type: String, default: null },
    prLineId: { type: Schema.Types.ObjectId, required: true },
    qty: { type: Number, required: true, min: 1 },
  },
  { _id: false },
);

const lineSchema = new Schema<AdministrationRfqLineSub>({
  sources: { type: [sourceSchema], required: true },
  itemId: { type: Schema.Types.ObjectId, required: true },
  itemCode: { type: String, required: true },
  itemName: localized(),
  unitId: { type: Schema.Types.ObjectId, required: true },
  // Null only for a unit no longer on file, as on the purchase request's line.
  unitName: { ar: { type: String }, en: { type: String } },
  stockTracked: { type: Boolean, required: true },
  qty: { type: Number, required: true, min: 1 },
  notes: { type: String, default: null },
});

const supplierSchema = new Schema<AdministrationRfqSupplierSub>(
  {
    supplierId: { type: Schema.Types.ObjectId, required: true },
    code: { type: String, required: true },
    name: localized(),
  },
  { _id: false },
);

const awardSchema = new Schema<AdministrationRfqAwardSub>(
  {
    rfqLineId: { type: Schema.Types.ObjectId, required: true },
    quotationId: { type: Schema.Types.ObjectId, required: true },
    quotationLineId: { type: Schema.Types.ObjectId, required: true },
    supplierId: { type: Schema.Types.ObjectId, required: true },
    justification: { type: String, default: null },
  },
  { _id: false },
);

const invalidQuotationSchema = new Schema<AdministrationRfqInvalidQuotationSub>(
  {
    quotationId: { type: Schema.Types.ObjectId, required: true },
    reasons: { type: [String], required: true },
  },
  { _id: false },
);

const signatorySchema = new Schema<AdministrationRfqSignatorySub>(
  {
    role: { type: String, required: true },
    title: { type: String, required: true },
    name: { type: String, default: null },
  },
  { _id: false },
);

const fileLinkSchema = new Schema<AdministrationRfqFileLinkSub>(
  {
    fileId: { type: Schema.Types.ObjectId, required: true },
    fileName: { type: String, required: true },
    mime: { type: String, required: true },
    size: { type: Number, required: true, min: 0 },
    uploadedAt: { type: Date, required: true },
  },
  { _id: false },
);

const rfqSchema = new Schema<AdministrationRfqDoc>(
  {
    number: { type: String, default: null },
    businessDate: { type: Date, default: null },
    status: { type: String, enum: ADMINISTRATION_RFQ_STATUSES, required: true, default: 'draft' },
    branchId: { type: Schema.Types.ObjectId, required: true },
    branch: { code: { type: String, required: true }, name: localized() },
    subject: { type: String, default: null },
    notes: { type: String, default: null },
    responseDueAt: { type: Date, default: null },
    invitedSuppliers: { type: [supplierSchema], required: true, default: [] },
    lines: { type: [lineSchema], required: true, default: [] },
    awards: { type: [awardSchema], required: true, default: [] },
    awardedTotalMinor: { type: Number, default: null },
    currency: { type: String, default: null },
    requiredQuotations: { type: Number, default: null },
    validQuotationIds: { type: [Schema.Types.ObjectId], required: true, default: [] },
    invalidQuotations: { type: [invalidQuotationSchema], required: true, default: [] },
    shortfallReason: { type: String, default: null },
    signatories: { type: [signatorySchema], required: true, default: [] },
    awardSignedCopy: { type: fileLinkSchema, default: null },
    issuedAt: { type: Date, default: null },
    issuedByUserId: { type: Schema.Types.ObjectId, default: null },
    biddingClosedAt: { type: Date, default: null },
    biddingClosedByUserId: { type: Schema.Types.ObjectId, default: null },
    awardedAt: { type: Date, default: null },
    awardedByUserId: { type: Schema.Types.ObjectId, default: null },
    cancelledAt: { type: Date, default: null },
    cancelledByUserId: { type: Schema.Types.ObjectId, default: null },
    cancelReason: { type: String, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);

// The number's own uniqueness (design §2.1, Indexes): partial on its type, so drafts never collide,
// and over deleted rows too, since a number is never reused.
rfqSchema.index(
  { number: 1 },
  { name: 'ux_number', unique: true, partialFilterExpression: { number: { $type: 'string' } } },
);
// The register, newest first, within a branch reach.
rfqSchema.index({ branchId: 1, status: 1, createdAt: -1 }, { name: 'ix_branch_status_created' });
// Which RFQs cite a purchase request: the queue's hint and that request's cancel (P3 plan §7.8).
rfqSchema.index({ 'lines.sources.purchaseRequestId': 1 }, { name: 'ix_pr' });

export const AdministrationRfqModel = model<AdministrationRfqDoc>(
  'AdministrationRfq',
  rfqSchema,
  'administration_rfqs',
);
