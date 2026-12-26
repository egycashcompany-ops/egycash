// The stock ledger (P5 plan §6.1; design §2.4.1; ADR-050): one row for each quantity that came into a
// store or went out of it — «حركات المخزون». What a store holds is the sum of its rows.
//
// APPEND-ONLY. A row is inserted by the posting of a document and never changed or deleted: a mistake is
// corrected by a later document, whose rows stand beside the first ones. Its repository refuses every
// other write.
//
// `qty` is always positive, and `direction` says which way it went. The direction follows from the kind
// and the bucket (`directionOf`), so no caller can say one thing and mean the other.
//
// `at` is the instant it was posted, never a date somebody chose (OD-74 A), and `moveSeq` its place in
// the order in which its store and item moved. Two processes' clocks can disagree; the sequence cannot,
// so a card of one store follows it (design §2.4.7).
//
// It names no person: `byUserId` is a login, resolved when a list is read, and who a thing was for is
// the document's to say. So neither the workforce reset nor HR's permanent delete has a line for it.
import { Schema, model, type Types } from 'mongoose';
import {
  ADMINISTRATION_STOCK_BUCKETS,
  ADMINISTRATION_STOCK_DIRECTIONS,
  ADMINISTRATION_STOCK_DOCUMENT_KINDS,
  ADMINISTRATION_STOCK_MOVEMENT_KINDS,
  type AdministrationStockBucket,
  type AdministrationStockDirection,
  type AdministrationStockDocumentKind,
  type AdministrationStockMovementKind,
} from '@ecms/contracts';
import {
  baseFields,
  baseSchemaOptions,
  type BaseDocFields,
} from '../../../../shared/base/base.model';

/** The document whose posting wrote the row, and the line of it. */
export interface StockMovementSource {
  docType: AdministrationStockDocumentKind;
  docId: Types.ObjectId;
  docNumber: string;
  lineId: Types.ObjectId;
}

export interface AdministrationStockMovementDoc extends BaseDocFields {
  /** With the item, the balance row it moved. */
  warehouseId: Types.ObjectId;
  itemId: Types.ObjectId;
  /** Copied from the store, so the ledger is scoped without a join. A store never changes branch. */
  branchId: Types.ObjectId;
  kind: AdministrationStockMovementKind;
  bucket: AdministrationStockBucket;
  direction: AdministrationStockDirection;
  /** In the item's unit: a whole number from 1. */
  qty: number;
  source: StockMovementSource;
  /** When it was posted, one instant for every row of an attempt. `createdAt`: when it was stored. */
  at: Date;
  /** The balance row's sequence after this movement: 1 is the item's first in the store. */
  moveSeq: number;
  /** Who posted it; on an adjustment, who decided its last step. */
  byUserId: Types.ObjectId;
  /** The line's, on a return and an adjustment. Null on a receipt and an opening. */
  reasonCode: string | null;
  reason: string | null;
  /**
   * What one unit cost as it came in, in minor units with its currency: on a receipt the order line's
   * price, on an opening what was typed. Null together otherwise. Nothing sums them (OD-37 A).
   */
  unitCostMinor: number | null;
  currency: string | null;
}

/** A row nobody can correct is checked once more before it is written. */
const whole = { validator: Number.isInteger, message: '{PATH} takes a whole number' };
/** Of a field that may hold nothing: a validator is asked of null too. */
const wholeOrNull = {
  validator: (value: number | null) => value === null || Number.isInteger(value),
  message: '{PATH} takes a whole number',
};

const movementSchema = new Schema<AdministrationStockMovementDoc>(
  {
    warehouseId: { type: Schema.Types.ObjectId, required: true },
    itemId: { type: Schema.Types.ObjectId, required: true },
    branchId: { type: Schema.Types.ObjectId, required: true },
    kind: { type: String, enum: ADMINISTRATION_STOCK_MOVEMENT_KINDS, required: true },
    bucket: { type: String, enum: ADMINISTRATION_STOCK_BUCKETS, required: true },
    direction: { type: String, enum: ADMINISTRATION_STOCK_DIRECTIONS, required: true },
    qty: { type: Number, required: true, min: 1, max: 1_000_000, validate: whole },
    source: {
      docType: { type: String, enum: ADMINISTRATION_STOCK_DOCUMENT_KINDS, required: true },
      docId: { type: Schema.Types.ObjectId, required: true },
      docNumber: { type: String, required: true },
      lineId: { type: Schema.Types.ObjectId, required: true },
    },
    at: { type: Date, required: true },
    moveSeq: { type: Number, required: true, min: 1, validate: whole },
    byUserId: { type: Schema.Types.ObjectId, required: true },
    reasonCode: { type: String, default: null },
    reason: { type: String, default: null },
    unitCostMinor: { type: Number, default: null, min: 0, validate: wholeOrNull },
    currency: { type: String, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);

// The card of an item in one store, in the order in which it moved.
movementSchema.index({ warehouseId: 1, itemId: 1, moveSeq: 1 }, { name: 'ix_warehouse_item_seq' });
// What a card opens with, a store's card, and the integrity report.
movementSchema.index(
  { warehouseId: 1, itemId: 1, at: 1, _id: 1 },
  { name: 'ix_warehouse_item_at' },
);
// An item's card over several stores, which share no sequence; whether anything of an item ever moved.
movementSchema.index({ itemId: 1, at: 1 }, { name: 'ix_item_at' });
// The list of movements, in the reader's branches.
movementSchema.index({ branchId: 1, at: -1 }, { name: 'ix_branch_at' });
// The same list for a reader of the whole company, whom no branch narrows.
movementSchema.index({ at: -1, _id: -1 }, { name: 'ix_at' });
// What one document moved. Not unique: a second posting is refused by its document's own status, in the
// transaction that writes these rows (design §2.4.1).
movementSchema.index({ 'source.docType': 1, 'source.docId': 1 }, { name: 'ix_source' });

export const AdministrationStockMovementModel = model<AdministrationStockMovementDoc>(
  'AdministrationStockMovement',
  movementSchema,
  'administration_stock_movements',
);
