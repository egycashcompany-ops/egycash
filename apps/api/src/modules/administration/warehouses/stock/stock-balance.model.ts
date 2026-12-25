// What each store holds of each item (P5 plan §6.2; design §2.4.3; ADR-050 decision 2): one row per
// store and item, the ledger's projection. Only the transaction that inserts a movement moves it, so
// the two always agree, and it can be rebuilt from the ledger.
//
// It is also what two postings meet on. A quantity that goes out is subtracted by a write that matches
// only while the row holds that much, so neither can take the last unit twice (decision 3).
//
// Bookkeeping, not business data: no `baseFields`, no delete and no version, since nobody edits a row.
// So it has a data file (`stock-balance.data.ts`) in place of a `BaseRepository`, as HR's leave balances
// do.
import { Schema, model, type Types } from 'mongoose';

export interface AdministrationStockBalanceDoc {
  _id: Types.ObjectId;
  warehouseId: Types.ObjectId;
  itemId: Types.ObjectId;
  /** The store's, for a reader's scope. */
  branchId: Types.ObjectId;
  onHandQty: number;
  /**
   * The latest `at` of its movements. Null: the row was made before its first use and never moved, so
   * it takes an opening balance, holds no store and stands in no list.
   */
  lastMovementAt: Date | null;
  /** How many movements it has had. Each one stores what this became. */
  moveSeq: number;
  createdAt: Date;
  updatedAt: Date;
}

const balanceSchema = new Schema<AdministrationStockBalanceDoc>(
  {
    warehouseId: { type: Schema.Types.ObjectId, required: true },
    itemId: { type: Schema.Types.ObjectId, required: true },
    branchId: { type: Schema.Types.ObjectId, required: true },
    onHandQty: { type: Number, required: true, default: 0, min: 0 },
    lastMovementAt: { type: Date, default: null },
    moveSeq: { type: Number, required: true, default: 0, min: 0 },
  },
  { timestamps: true, strict: true, versionKey: false },
);

// One row per pair, over the whole collection: with two, a store would hold two answers for one item.
balanceSchema.index({ warehouseId: 1, itemId: 1 }, { unique: true, name: 'ux_warehouse_item' });
// An item's stock in every store.
balanceSchema.index({ itemId: 1 }, { name: 'ix_item' });
// The stock list, in the reader's branches.
balanceSchema.index({ branchId: 1, itemId: 1 }, { name: 'ix_branch_item' });

export const AdministrationStockBalanceModel = model<AdministrationStockBalanceDoc>(
  'AdministrationStockBalance',
  balanceSchema,
  'administration_stock_balances',
);
