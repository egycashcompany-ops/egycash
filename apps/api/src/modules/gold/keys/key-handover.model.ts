// Handing a drawer's key to a customer's delegate (gold `models/KeyHandover.js`).
// One key per drawer: a drawer with a live handover cannot have its key handed over again until
// it is returned, and that rule is enforced both here (index) and in the service.
import { Schema, model, type Types } from 'mongoose';
import { GOLD_KEY_STATUSES, type GoldKeyStatus } from '@ecms/contracts';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';
import { anObjectId } from '../shared/reference-filter';

export interface GoldKeyHandoverDoc extends BaseDocFields {
  companyId: Types.ObjectId;
  representativeId: Types.ObjectId;
  vaultId: Types.ObjectId;
  drawerId: Types.ObjectId;
  handedOverByUserId: Types.ObjectId | null;
  handoverDate: Date;
  status: GoldKeyStatus;
  returnedAt: Date | null;
  returnedByUserId: Types.ObjectId | null;
  branchId: Types.ObjectId | null;
  notes: string | null;
}

const keySchema = new Schema<GoldKeyHandoverDoc>(
  {
    companyId: { type: Schema.Types.ObjectId, required: true },
    representativeId: { type: Schema.Types.ObjectId, required: true },
    vaultId: { type: Schema.Types.ObjectId, required: true },
    drawerId: { type: Schema.Types.ObjectId, required: true },
    handedOverByUserId: { type: Schema.Types.ObjectId, default: null },
    handoverDate: { type: Date, required: true, default: Date.now },
    status: { type: String, enum: GOLD_KEY_STATUSES, required: true, default: 'active' },
    returnedAt: { type: Date, default: null },
    returnedByUserId: { type: Schema.Types.ObjectId, default: null },
    branchId: { type: Schema.Types.ObjectId, default: null },
    notes: { type: String, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);

// The DB half of "one key per drawer": at most one live, un-returned handover per drawer — per
// handover that NAMES a drawer (`drawerId` holding an ObjectId: `anObjectId`, see
// shared/reference-filter.ts). That is exactly the set the service's check reads
// (`findActiveForDrawer` asks for one drawer by its id), and it is what lets the check and this
// index answer the same question; this is also the index that check reads through.
//
// UNTIL 2026-12-13 this was `ux_active_key_per_drawer`, without the `drawerId` condition, so every
// live handover naming NO drawer counted as a key of one drawer called null. Production's deploy
// step refused it on every deploy — one group of live handovers, ids from 2026-06-24 07:48:43, the
// same second as the drawers no ECMS code created (drawer.model.ts) — so it was never built there,
// and the service's check-then-insert was the whole rule. Renamed rather than redefined in place,
// for the reason the drawer indexes give. Keys on no drawer — or on one named by its id as a
// string, which neither this index nor the check sees — stay as they are and are named by the boot
// report (gold-integrity.ts); the Keys page still lists them, to be returned or removed there.
keySchema.index(
  { drawerId: 1 },
  {
    unique: true,
    name: 'ux_drawer_active_key',
    partialFilterExpression: { isDeleted: false, status: 'active', drawerId: anObjectId() },
  },
);
keySchema.index({ branchId: 1, status: 1 }, { name: 'ix_branch_status' });
keySchema.index({ vaultId: 1 }, { name: 'ix_vault' });

export const GoldKeyHandoverModel = model<GoldKeyHandoverDoc>(
  'GoldKeyHandover',
  keySchema,
  'gold_key_handovers',
);
