// Quotations (design §2.5, §5.5; P3 plan §6.2) — «عرض سعر المورد»: what one supplier answers an RFQ
// with, typed by the buyer from the supplier's own paper, whose file is always there (OD-76 A).
// Never deleted: it is withdrawn, or settled when its RFQ is awarded or cancelled.
//
// A CHILD OF ITS RFQ. It has no route and no reach of its own: `branchId` is the RFQ's, copied at
// the recording, and every read starts from the RFQ (P3 plan §6.7). Its lines cite the RFQ's lines,
// whose ids are fixed from the issue on.
//
// MONEY IS IN PIASTERS, whole (OD-29 B, OD-30 A). The unit price, the adjustment, the tax and the
// total are the paper's; a line's total is the server's own product, and the four are refused unless
// they make the paper's total.
//
// THE SUPPLIER IS COPIED at the recording, with the registrations and the address a paper prints: a
// later change of the register does not change what they offered.
import { Schema, model, type Types } from 'mongoose';
import {
  ADMINISTRATION_QUOTATION_CURRENCY,
  ADMINISTRATION_QUOTATION_STATUSES,
  QUOTATION_LIVE,
  type AdministrationQuotationStatus,
} from '@ecms/contracts';
import {
  baseFields,
  baseSchemaOptions,
  type BaseDocFields,
} from '../../../../shared/base/base.model';
import { statusesWhere } from '../../shared/lifecycle';
// `import type`: the mappers read this model's document, so a runtime import here would load the
// suppliers' whole feature under everything that maps a document.
import type { AdministrationSupplierPartySnap } from '../suppliers/index';

/** What one supplier offers for one line of the RFQ; a line they do not offer has no row. */
export interface AdministrationQuotationLineSub {
  _id: Types.ObjectId;
  rfqLineId: Types.ObjectId;
  /** At most the RFQ line's; below it, a partial offer. */
  offeredQty: number;
  unitPriceMinor: number;
  /** The server's product of the two above. */
  lineTotalMinor: number;
  leadTimeDays: number | null;
  notes: string | null;
}

/** The supplier's paper in Files (design §2.1, `FileLink`), its facts read from Files. */
export interface AdministrationQuotationFileSub {
  fileId: Types.ObjectId;
  fileName: string;
  mime: string;
  size: number;
  uploadedAt: Date;
}

export interface AdministrationQuotationDoc extends BaseDocFields {
  rfqId: Types.ObjectId;
  /** The RFQ's number; every RFQ that takes quotations holds one. */
  rfqNumber: string | null;
  branchId: Types.ObjectId;
  supplierId: Types.ObjectId;
  supplier: AdministrationSupplierPartySnap;
  /** The supplier's own number on the paper. */
  supplierQuoteRef: string | null;
  /** The last Cairo day the offer holds, at UTC midnight. */
  validUntil: Date;
  deliveryTerms: string | null;
  paymentTerms: string | null;
  notes: string | null;
  receivedAt: Date;
  receivedByUserId: Types.ObjectId;
  currency: string;
  /** Signed: what the paper adds or takes off between its lines and its tax. */
  adjustmentMinor: number;
  taxMinor: number;
  totalMinor: number;
  lines: AdministrationQuotationLineSub[];
  quotationFile: AdministrationQuotationFileSub;
  status: AdministrationQuotationStatus;
  withdrawnAt: Date | null;
  withdrawnByUserId: Types.ObjectId | null;
  withdrawReason: string | null;
  /** When the RFQ's end settled it. */
  settledAt: Date | null;
}

const lineSchema = new Schema<AdministrationQuotationLineSub>({
  rfqLineId: { type: Schema.Types.ObjectId, required: true },
  offeredQty: { type: Number, required: true, min: 1 },
  unitPriceMinor: { type: Number, required: true, min: 0 },
  lineTotalMinor: { type: Number, required: true, min: 0 },
  leadTimeDays: { type: Number, default: null },
  notes: { type: String, default: null },
});

const fileSchema = new Schema<AdministrationQuotationFileSub>(
  {
    fileId: { type: Schema.Types.ObjectId, required: true },
    fileName: { type: String, required: true },
    mime: { type: String, required: true },
    size: { type: Number, required: true, min: 0 },
    uploadedAt: { type: Date, required: true },
  },
  { _id: false },
);

const quotationSchema = new Schema<AdministrationQuotationDoc>(
  {
    rfqId: { type: Schema.Types.ObjectId, required: true },
    rfqNumber: { type: String, default: null },
    branchId: { type: Schema.Types.ObjectId, required: true },
    supplierId: { type: Schema.Types.ObjectId, required: true },
    supplier: {
      code: { type: String, required: true },
      name: { ar: { type: String, required: true }, en: { type: String, required: true } },
      taxNumber: { type: String, default: null },
      commercialRegistry: { type: String, default: null },
      address: { type: String, default: null },
    },
    supplierQuoteRef: { type: String, default: null },
    validUntil: { type: Date, required: true },
    deliveryTerms: { type: String, default: null },
    paymentTerms: { type: String, default: null },
    notes: { type: String, default: null },
    receivedAt: { type: Date, required: true },
    receivedByUserId: { type: Schema.Types.ObjectId, required: true },
    currency: { type: String, required: true, default: ADMINISTRATION_QUOTATION_CURRENCY },
    adjustmentMinor: { type: Number, required: true, default: 0 },
    taxMinor: { type: Number, required: true, min: 0 },
    totalMinor: { type: Number, required: true, min: 0 },
    lines: { type: [lineSchema], required: true },
    quotationFile: { type: fileSchema, required: true },
    status: {
      type: String,
      enum: ADMINISTRATION_QUOTATION_STATUSES,
      required: true,
      default: 'received',
    },
    withdrawnAt: { type: Date, default: null },
    withdrawnByUserId: { type: Schema.Types.ObjectId, default: null },
    withdrawReason: { type: String, default: null },
    settledAt: { type: Date, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);

// One quotation that stands per supplier per RFQ, and one that stands per file. Both live by status,
// from the guard set: a withdrawn one makes room for the supplier's next, and for its file.
quotationSchema.index(
  { rfqId: 1, supplierId: 1 },
  {
    name: 'ux_rfq_supplier',
    unique: true,
    partialFilterExpression: { status: { $in: statusesWhere(QUOTATION_LIVE) } },
  },
);
quotationSchema.index(
  { 'quotationFile.fileId': 1 },
  {
    name: 'ux_quotation_file',
    unique: true,
    partialFilterExpression: {
      status: { $in: statusesWhere(QUOTATION_LIVE) },
      'quotationFile.fileId': { $type: 'objectId' },
    },
  },
);
// An RFQ's quotations: its list, and those a cancel settles.
quotationSchema.index({ rfqId: 1, status: 1 }, { name: 'ix_rfq_status' });

export const AdministrationQuotationModel = model<AdministrationQuotationDoc>(
  'AdministrationQuotation',
  quotationSchema,
  'administration_quotations',
);
