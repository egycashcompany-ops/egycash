// Violations (fleet design §2.9) — ONE collection, two discriminated shapes. Vehicle rows are
// bulk yearly statement entries where the YEAR is the stored fact (H8's fate: the legacy
// synthesized a fake date from it, which is exactly how its rollups went wrong); driver rows
// are per-event. `amount` is SERVER-computed for vehicle rows (FR-9) and entered for driver
// rows. The per-(vehicle, year) grievance figure lives in its own single-row collection —
// H9's fate: the legacy stamped it redundantly onto every violation row via updateMany.
import { Schema, model, type Types } from 'mongoose';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';
import { FLEET_VIOLATION_KINDS, type FleetViolationKind } from '@ecms/contracts';

export interface FleetViolationDoc extends BaseDocFields {
  kind: FleetViolationKind;
  /** `null` ONLY on a row from the old book for a car the registry never had — see the odometer log. */
  vehicleId: Types.ObjectId | null;
  /** The old book's car code, set only where `vehicleId` is null. */
  vehicleCode: string | null;
  violationTypeId: Types.ObjectId;
  amount: number;
  /** vehicle shape */
  year: number | null;
  count: number | null;
  unitValue: number | null;
  /** driver shape */
  date: Date | null;
  /**
   * The year-block this fine is COUNTED in, when that is not its own date's.
   *
   * `null` on every row nobody has moved — which is almost all of them — and on every `vehicle`
   * row, since a statement row already stores its year. See the DTO for the whole argument; the
   * short of it is that `date` stays true and this answers a different question.
   */
  filedYear: number | null;
  /**
   * The car this fine came from, while it is being carried on another one's statement.
   *
   * `vehicleId` really does become the other car — the board lists the fine there, and that is
   * what the drop is for. This is what makes the drop UNDOABLE: without it, pressing the badge
   * cleared the year and left the fine on a car it was never committed on. Written on the FIRST
   * carry only, so 150 → 151 → 152 still goes home to 150; cleared on the way back.
   */
  homeVehicleId: Types.ObjectId | null;
  driverEmployeeId: Types.ObjectId | null;
  /** The driver's NAME as the old book wrote it, where HR has no employee — see the odometer log. */
  driverName: string | null;
  /** The money is in. Set by a person, never derived — see the DTO for why it is its own fact. */
  collected: boolean;
  /**
   * Written by the go-live import from the old system's `car_violations` book, not typed here.
   *
   * «وكل اللى فى الملف ضيفه ويكون الصف لونه اخضر» — the boards paint these rows green. It is also
   * the import's own «have I written this row already?» answer: `existingByKey` counts ONLY rows
   * carrying `true`, so a row the reload soft-deleted, or one a person typed with the same facts,
   * is never mistaken for a book row that already landed (`go-live/violations-reload.ts`).
   *
   * Absent on every row stored before the field existed — `default` only fills a NEW document —
   * which is why every reader asks `=== true` and never trusts the key to be there.
   */
  fromOldBook: boolean;
  /**
   * Who named the driver of this fine while it was «مجهول», and when (owner, 2026-12-14, B2).
   *
   * Set ONLY by «حدد السائق» (`PATCH /:id/driver`). A full edit that changes the driver clears
   * both. Optional: the rows stored before the fields existed have no key, and there is no
   * backfill, so every reader asks `?? null`.
   */
  driverNamedBy?: Types.ObjectId | null;
  driverNamedAt?: Date | null;
}

const violationSchema = new Schema<FleetViolationDoc>(
  {
    kind: { type: String, enum: FLEET_VIOLATION_KINDS, required: true },
    vehicleId: { type: Schema.Types.ObjectId, default: null },
    vehicleCode: { type: String, default: null },
    violationTypeId: { type: Schema.Types.ObjectId, required: true },
    amount: { type: Number, required: true, min: 0 },
    year: { type: Number, default: null },
    count: { type: Number, default: null },
    unitValue: { type: Number, default: null },
    date: { type: Date, default: null },
    filedYear: { type: Number, default: null },
    homeVehicleId: { type: Schema.Types.ObjectId, default: null },
    driverEmployeeId: { type: Schema.Types.ObjectId, default: null },
    driverName: { type: String, default: null },
    collected: { type: Boolean, required: true, default: false },
    // NOT `required`: the rows written before this field existed have no key, and a required
    // path would fail validation wherever one of them is ever saved whole. `false` is only what a
    // NEW row starts as; the import is the one writer that sets `true`.
    fromOldBook: { type: Boolean, default: false },
    // «حدد السائق» (B2). No index: the narrow list is already bounded by its cars and its kind.
    driverNamedBy: { type: Schema.Types.ObjectId, default: null },
    driverNamedAt: { type: Date, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);

violationSchema.index({ vehicleId: 1, year: 1 }, { name: 'ix_vehicle_year' });
violationSchema.index({ vehicleId: 1, date: -1 }, { name: 'ix_vehicle_date' });
// The moved rows, found by the block they were carried onto. Sparse: almost no row has one, and a
// full index over a column that is null everywhere is a page of nulls the planner reads for
// nothing. Partial rather than `sparse: true` — the modern spelling, and the one the odometer's
// own partial indexes use.
violationSchema.index(
  { filedYear: 1, vehicleId: 1 },
  { name: 'ix_filed_year', partialFilterExpression: { filedYear: { $type: 'number' } } },
);
violationSchema.index({ driverEmployeeId: 1, date: -1 }, { name: 'ix_driver_date' });
// The drivers' fines of a PERIOD across every car — the fleet dashboard's «مخالفات السائقين في
// الفترة» and the register's «من / إلى» — read by kind and day, newest first. Declared here; the
// fleet index step builds it beside the others (no data changes).
violationSchema.index({ kind: 1, date: -1 }, { name: 'ix_kind_date' });

export const FleetViolationModel = model<FleetViolationDoc>(
  'FleetViolation',
  violationSchema,
  'fleet_violations',
);

export interface FleetGrievanceDoc extends BaseDocFields {
  vehicleId: Types.ObjectId;
  year: number;
  totalBeforeGrievance: number;
}

const grievanceSchema = new Schema<FleetGrievanceDoc>(
  {
    vehicleId: { type: Schema.Types.ObjectId, required: true },
    year: { type: Number, required: true },
    totalBeforeGrievance: { type: Number, required: true, min: 0 },
    ...baseFields,
  },
  baseSchemaOptions,
);

// ONE figure per (vehicle, year) — the collection's whole reason to exist.
grievanceSchema.index(
  { vehicleId: 1, year: 1 },
  { unique: true, name: 'ux_vehicle_year', partialFilterExpression: { isDeleted: false } },
);

export const FleetGrievanceModel = model<FleetGrievanceDoc>(
  'FleetViolationGrievance',
  grievanceSchema,
  'fleet_violation_grievances',
);
