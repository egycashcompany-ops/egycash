// «Points at something» — the partial-index condition for a gold custody rule that only means
// something between rows that hold a reference: a drawer's cell and number are unique among the
// drawers of a VAULT, a key is out once per DRAWER.
//
// `{ $gte: ObjectId('000000000000000000000000') }` matches every ObjectId and nothing else. MongoDB
// compares a value only with values of its own BSON type (type bracketing), and the all-zero id is
// the smallest ObjectId there is, so a missing field, a null, and a value of any other type all fall
// outside it. A unique index without it reads every row that has no reference as one shared null
// and holds them all to the rule — which is what kept `ux_cell`, `ux_number` and
// `ux_active_key_per_drawer` from ever being built in production (see the models).
//
// WHY `$gte` AND NOT `$type: 'objectId'`, which says the same thing more plainly. A partial index
// serves only a query the server can prove implies its filter. It proves `{ vaultId: <ObjectId> }`
// implies `$gte` of a smaller ObjectId; it does not prove it implies `$type`. So under `$type` every
// read would have to restate the condition (as `byProviderMessageId` does for the ATM mail
// tickets), and even restated, mongod 8.0.4 sorted the vault board in memory rather than read it in
// drawer order from the index. Under `$gte`, the plain equality every repository method already
// sends reads the index, in order, on 7.0 and 8.0 alike. Measured on 7.0.24 and 8.0.4 (2026-12-13);
// tests/integration/gold-drawer-key-indexes.spec.ts pins it on whichever server it runs on.
import { Types } from 'mongoose';

const SMALLEST_OBJECT_ID = '000000000000000000000000';

/** `{ $gte: <the smallest ObjectId> }` — fresh per call, so no declaration shares another's. */
export const anObjectId = (): { $gte: Types.ObjectId } => ({
  $gte: new Types.ObjectId(SMALLEST_OBJECT_ID),
});
