// Opening balances (P5 plan §6.6, §7.2) — «رصيد افتتاحي»: what a store held before its ledger began, as
// it was counted on one day. Written as a draft and posted by somebody who neither wrote nor edited it.
// Numbered as it is posted, and never deleted: it ends posted or cancelled.
//
// THE STORE'S, FOR GOOD. `warehouseId` is named at the create and never changes, and `branchId` is that
// store's branch: the one scope field.
//
// SNAPSHOTS, NOT LOOKUPS (design §2.1). The store and each line's item are copied, and rewritten from
// live data on every draft save. From the posting they are frozen.
//
// NO PAPER. The counted sheet is among its attachments (OD-59), so nobody's name is kept for a print.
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
import { attachmentSchema, type AdministrationAttachmentSub } from '../../shared/file-link';
// `import type`: the mappers read this model's document, so a runtime import here would load the
// warehouses' whole feature under everything that maps a document.
import type { AdministrationWarehouseSnap } from '../warehouses/index';

/** One item as it was counted, once in its document. Its unit is the item's own, never the client's (OD-07). */
export interface AdministrationOpeningBalanceLineSub {
  _id: Types.ObjectId;
  itemId: Types.ObjectId;
  itemCode: string;
  itemName: LocalizedString;
  unitId: Types.ObjectId;
  unitName: LocalizedString | null;
  qty: number;
  /** What one unit cost before tax, in piasters (OD-29 B). Null when nobody knows it (OD-63 A). */
  unitCostMinor: number | null;
  notes: string | null;
}

export interface AdministrationOpeningBalanceDoc extends BaseDocFields {
  /** «OB-2026-000001», taken by the posting. */
  number: string | null;
  /** The Cairo date of the posting, at UTC midnight: the number's year (OD-57 A). */
  businessDate: Date | null;
  status: AdministrationPostingStatus;
  warehouseId: Types.ObjectId;
  warehouse: AdministrationWarehouseSnap;
  /** The store's branch: the scope anchor. */
  branchId: Types.ObjectId;
  branch: { code: string; name: LocalizedString };
  /** The Cairo day the stock was counted, at UTC midnight. Its movements are dated by the posting (OD-74 A). */
  asOfDate: Date;
  currency: string;
  /** Whoever wrote or edited it, its writer first: none of them posts it (`OB1`). */
  preparedByUserIds: Types.ObjectId[];
  notes: string | null;
  lines: AdministrationOpeningBalanceLineSub[];
  /** The counted sheet, linked only while the opening is a draft. */
  attachments: AdministrationAttachmentSub[];
  postedAt: Date | null;
  postedByUserId: Types.ObjectId | null;
  cancelledAt: Date | null;
  cancelledByUserId: Types.ObjectId | null;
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

const lineSchema = new Schema<AdministrationOpeningBalanceLineSub>({
  itemId: { type: Schema.Types.ObjectId, required: true },
  itemCode: { type: String, required: true },
  itemName: localized(),
  unitId: { type: Schema.Types.ObjectId, required: true },
  unitName: optionalLocalized(),
  qty: { type: Number, required: true, min: 1 },
  unitCostMinor: { type: Number, min: 0, default: null },
  notes: { type: String, default: null },
});

const openingBalanceSchema = new Schema<AdministrationOpeningBalanceDoc>(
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
    asOfDate: { type: Date, required: true },
    currency: { type: String, required: true },
    preparedByUserIds: { type: [Schema.Types.ObjectId], required: true },
    notes: { type: String, default: null },
    lines: { type: [lineSchema], required: true, default: [] },
    attachments: { type: [attachmentSchema], required: true, default: [] },
    postedAt: { type: Date, default: null },
    postedByUserId: { type: Schema.Types.ObjectId, default: null },
    cancelledAt: { type: Date, default: null },
    cancelledByUserId: { type: Schema.Types.ObjectId, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);

// The number's own uniqueness (design §2.1, Indexes): partial on its type, so drafts never collide,
// and over deleted rows too, since a number is never reused.
openingBalanceSchema.index(
  { number: 1 },
  { name: 'ux_number', unique: true, partialFilterExpression: { number: { $type: 'string' } } },
);
// The register, newest first, within a branch reach.
openingBalanceSchema.index(
  { branchId: 1, status: 1, createdAt: -1 },
  { name: 'ix_branch_status_created' },
);
// What was posted in one store. Nothing keeps a store to one opening (OD-63 A).
openingBalanceSchema.index({ warehouseId: 1, postedAt: -1 }, { name: 'ix_warehouse_posted' });

export const AdministrationOpeningBalanceModel = model<AdministrationOpeningBalanceDoc>(
  'AdministrationOpeningBalance',
  openingBalanceSchema,
  'administration_opening_balances',
);
