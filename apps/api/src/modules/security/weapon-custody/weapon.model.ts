// `security_weapons` — «عهدة السلاح», the company's weapons and where each one is (SEC-7).
//
// THE SERIAL IS THE IDENTITY, and the unique index says so. The owner's «كشف بالقادة المخصص لهم
// السلاح» carries 38 weapons and 38 distinct serials, so the key is the data's own, not one this
// module imposed on it. A partial index over the live rows only, so a deleted weapon's number can
// be entered again — which is what happens when a serial was mistyped and the row withdrawn.
//
// CUSTODY IS THE `handovers` ARRAY AND NOTHING ELSE. There is no `holderId` field: the current
// holder is the one entry with `returnedAt: null`, derived on read. A denormalized holder would be
// a second place for the same truth, and the one that stops agreeing with the history beside it
// the first time a handover is corrected. The array is small by nature — a weapon changes hands a
// handful of times in its life — which is why it is embedded rather than a collection of its own.
//
// `employeeCode` IS DENORMALIZED at handover, the bargain `security_weapon_licenses` already
// takes: the employee lives in HR's collection and this module may not reach it (ADR-003). The
// NAME is not stored — it is resolved per page through the platform directory, so a man who
// changes his name on his record does not keep an old one on a weapon register.
import { Schema, model, type Types } from 'mongoose';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

/** One hand → hand → back span. `returnedAt` null means the person still has it. */
export interface SecurityWeaponHandover {
  employeeId: Types.ObjectId;
  employeeCode: string;
  at: Date;
  returnedAt: Date | null;
  note: string | null;
  returnNote: string | null;
}

export interface SecurityWeaponDoc extends BaseDocFields {
  /** رقم السلاح — unique among the live rows. */
  serial: string;
  /** البيان, as the armourer writes it. Free text; see the contracts' header. */
  model: string;
  branchId: Types.ObjectId | null;
  notes: string | null;
  /** Oldest first — the weapon's life in order. At most one entry has `returnedAt: null`. */
  handovers: SecurityWeaponHandover[];
}

const handoverSchema = new Schema<SecurityWeaponHandover>(
  {
    employeeId: { type: Schema.Types.ObjectId, required: true },
    employeeCode: { type: String, required: true },
    at: { type: Date, required: true },
    returnedAt: { type: Date, default: null },
    note: { type: String, default: null },
    returnNote: { type: String, default: null },
  },
  { _id: false },
);

const weaponSchema = new Schema<SecurityWeaponDoc>(
  {
    ...baseFields,
    serial: { type: String, required: true, trim: true },
    model: { type: String, required: true, trim: true },
    branchId: { type: Schema.Types.ObjectId, default: null, index: true },
    notes: { type: String, default: null },
    handovers: { type: [handoverSchema], default: [] },
  },
  baseSchemaOptions,
);

// The register's own key. PARTIAL over the live rows: withdrawing a weapon frees its number, which
// is the only way a mistyped serial can ever be corrected (the serial itself is not editable).
weaponSchema.index(
  { serial: 1 },
  { name: 'ux_weapon_serial_live', unique: true, partialFilterExpression: { isDeleted: false } },
);
// «فلان ماسك إيه؟» — everything one person currently holds, straight off the open handover.
weaponSchema.index({ 'handovers.employeeId': 1, 'handovers.returnedAt': 1 });
// The register's default order.
weaponSchema.index({ isDeleted: 1, serial: 1 });

export const SecurityWeaponModel = model<SecurityWeaponDoc>(
  'SecurityWeapon',
  weaponSchema,
  'security_weapons',
);
