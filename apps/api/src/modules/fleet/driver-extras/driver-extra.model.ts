// «إضافي السائقين» — one row per driver per day they worked an extra shift, and what it was on
// («التمام», a catalog item of kind `extraShiftDuty`). The driver is an HR employee read through the
// directory seam; nothing about the person is copied here.
import { Schema, model, type Types } from 'mongoose';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

export interface FleetDriverExtraDoc extends BaseDocFields {
  employeeId: Types.ObjectId;
  /** The calendar day, as UTC midnight — the pair (employeeId, date) is identity. */
  date: Date;
  dutyId: Types.ObjectId;
  notes: string | null;
}

const driverExtraSchema = new Schema<FleetDriverExtraDoc>(
  {
    employeeId: { type: Schema.Types.ObjectId, required: true },
    date: { type: Date, required: true },
    dutyId: { type: Schema.Types.ObjectId, required: true },
    notes: { type: String, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);

// «إضافي واحد بس في اليوم» (owner, 2026-12-08): the rule is the database's, so two clerks saving the
// same driver's day at once cannot both win. Partial on live rows, so a deleted record frees its day.
driverExtraSchema.index(
  { employeeId: 1, date: 1 },
  { unique: true, name: 'ux_driver_day', partialFilterExpression: { isDeleted: false } },
);
// The register opens newest first; `_id` is the tie-break `BaseRepository.list` appends.
driverExtraSchema.index({ isDeleted: 1, date: -1, _id: -1 }, { name: 'ix_list_date' });
// The period summary: a date range, grouped by driver.
driverExtraSchema.index({ date: 1, employeeId: 1 }, { name: 'ix_date_driver' });

export const FleetDriverExtraModel = model<FleetDriverExtraDoc>(
  'FleetDriverExtra',
  driverExtraSchema,
  'fleet_driver_extras',
);
