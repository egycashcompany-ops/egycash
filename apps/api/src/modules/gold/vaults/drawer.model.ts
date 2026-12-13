// One physical drawer inside a vault (gold `models/Drawer.js`).
//
// `barsCount` / `totalWeight` are DENORMALIZED counters, recomputed from the bars that physically
// sit in the drawer after every operation that could move one. They exist because the visual board
// draws a fill bar for every drawer in the building at once; they are never the source of truth.
import { Schema, model, type Types } from 'mongoose';
import { GOLD_DRAWER_STATUSES, type GoldDrawerStatus } from '@ecms/contracts';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';
import { anObjectId } from '../shared/reference-filter';

export interface GoldDrawerDoc extends BaseDocFields {
  vaultId: Types.ObjectId;
  branchId: Types.ObjectId | null;
  row: number;
  col: number;
  /** Operator-facing sequence number produced by the numbering engine. */
  number: number;
  label: string;
  status: GoldDrawerStatus;
  barsCount: number;
  totalWeight: number;
  weightLimit: number;
}

const drawerSchema = new Schema<GoldDrawerDoc>(
  {
    vaultId: { type: Schema.Types.ObjectId, required: true },
    branchId: { type: Schema.Types.ObjectId, default: null },
    row: { type: Number, required: true },
    col: { type: Number, required: true },
    number: { type: Number, required: true },
    label: { type: String, required: true },
    status: { type: String, enum: GOLD_DRAWER_STATUSES, required: true, default: 'empty' },
    barsCount: { type: Number, required: true, default: 0 },
    totalWeight: { type: Number, required: true, default: 0 },
    weightLimit: { type: Number, required: true, default: 0 },
    ...baseFields,
  },
  baseSchemaOptions,
);

// A physical cell, and a printed number, are each unique within their vault — among the drawers
// that ARE in a vault: partial on `vaultId` holding an ObjectId (`anObjectId`, see
// shared/reference-filter.ts). That is exactly the set a vault read can return — the board, the
// drawer count and reshape all ask for one vault by its id (`findForVault`, `countForVault`) — and
// nothing else is filtered out: not `isDeleted`, which no drawer read looks at (drawers opt out of
// soft delete, drawer.repository.ts).
//
// UNTIL 2026-12-13 these were `ux_cell` and `ux_number`, over every row. A unique index takes a
// missing `vaultId` for null, so those read every drawer in NO vault as the drawers of one vault
// called null and held them to a rule no screen can show them breaking. Production's deploy step
// refused both on every deploy — on rows whose ids date from 2026-06-24 and 2026-07-07, before this
// module (2026-08-19) or this repository (2026-07-08) existed — so neither was ever built there.
// If those rows are in no vault, these build over them; if some are real duplicates inside a
// vault, these are refused as well, and the boot report (gold-integrity.ts) names each group with
// what points at it. One reading the log cannot rule out builds over them too: rows naming their
// vault by its id as a STRING, which no index here covers (and no vault read returns) — the boot
// report names those groups apart, as duplicates these indexes do not see. Either way no row is
// changed here.
//
// RENAMED rather than redefined under the old names. The deploy step builds by name and never
// rewrites an index: wherever the old ones WERE built (a development database, any copy whose
// data was clean), a new definition under an old name would be reported as drift on every deploy
// and never built. Under new names the new ones build beside the old, which are stricter (every
// row) and so harmless, and can be dropped by hand. Production has neither old name, so nothing is
// left behind there.
drawerSchema.index(
  { vaultId: 1, row: 1, col: 1 },
  { unique: true, name: 'ux_vault_cell', partialFilterExpression: { vaultId: anObjectId() } },
);
// Also the vault board's read: one vault's drawers in number order (`findForVault`), from the index.
drawerSchema.index(
  { vaultId: 1, number: 1 },
  { unique: true, name: 'ux_vault_number', partialFilterExpression: { vaultId: anObjectId() } },
);

export const GoldDrawerModel = model<GoldDrawerDoc>('GoldDrawer', drawerSchema, 'gold_drawers');
