// Raw punches (v1.1 §2, D1/D9) — the record of truth. IMMUTABLE: no update path exists in the
// service, no soft delete applies (the row is evidence), and a wrong punch is superseded by a
// new one via `supersededBy` with the original retained. Day records are derived from these and
// are always recomputable; these are never derived from anything.
//
// A PHONE PUNCH (D13, source `mobile`) carries its evidence on the row itself: the work date it was
// written for, the area it was accepted in, the registered phone that signed it, and the position
// the phone reported. All four are optional — an approved correction carries the work date too, no
// other source has any, and rows written before D13 do not carry the fields at all. One check-in and one check-out a work date from the phone is
// a database rule (`ux_mobile_employee_workDate_direction`), not a read-then-write.
import { Schema, model, type Types } from 'mongoose';
import {
  type AttendancePunchDirection,
  type AttendancePunchSource,
} from '@ecms/contracts';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../../shared/base/base.model';

export interface AttendancePunchDoc extends BaseDocFields {
  employeeId: Types.ObjectId;
  at: Date;
  direction: AttendancePunchDirection;
  source: AttendancePunchSource;
  deviceId: string | null;
  /** Where the punch physically happened (D8) — evidence; the payroll axis is the employee's branch. */
  branchIdAtPunch: Types.ObjectId | null;
  /**
   * The EMPLOYEE's branch at the moment of the punch — the reader's axis, and nothing else.
   *
   * Split out in AT-D1 because D12.7 made `branchIdAtPunch` mean what it always said it meant:
   * the DEVICE's location. Until then the two were the same value, so this repository could scope
   * on the evidence field and nobody noticed the conflation. Once they diverge, scoping on
   * evidence would answer a different question than the one a reader is asking — a manager would
   * see punches made ON their wall by other branches' people, and LOSE their own employee's punch
   * made at head office. Reach follows the person; evidence records the place.
   *
   * Nullable only so documents written before AT-D1 still load; the migration backfills them and
   * every write path sets it.
   */
  employeeBranchId: Types.ObjectId | null;
  importBatchId: string | null;
  /** D9: set once when a later record supersedes this one; the only field that ever changes. */
  supersededBy: Types.ObjectId | null;
  note: string | null;
  recordedBy: Types.ObjectId | null;
  /**
   * D13 — phone punches, and an approved correction's. The D3 work date (UTC-midnight date-only) the
   * punch was written for: a night shift's check-out belongs to the day it started. On the phone's
   * it is the key of the one-a-day rule. Corrections approved before 23 December 2026 have none.
   */
  workDate?: Date | null;
  /** D13 — the attendance area the phone punch was accepted inside. */
  areaId?: Types.ObjectId | null;
  /** D13 — the registered phone (`hr_attendance_mobile_devices`) whose key signed the punch. */
  mobileDeviceId?: Types.ObjectId | null;
  /** D13 — where the phone said it was, as it signed it. Evidence; never re-read for arithmetic. */
  geo?: PunchGeo | null;
}

/** A phone punch's position: the 6-decimal point, accuracy in metres, the phone's fix time. */
export interface PunchGeo {
  lat: number;
  lng: number;
  accuracyMeters: number;
  fixedAt: Date;
}

const punchGeoSchema = new Schema<PunchGeo>(
  {
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
    accuracyMeters: { type: Number, required: true },
    fixedAt: { type: Date, required: true },
  },
  { _id: false },
);

const punchSchema = new Schema<AttendancePunchDoc>(
  {
    employeeId: { type: Schema.Types.ObjectId, required: true },
    at: { type: Date, required: true },
    direction: { type: String, required: true, default: 'unknown' },
    source: { type: String, required: true },
    deviceId: { type: String, default: null },
    branchIdAtPunch: { type: Schema.Types.ObjectId, default: null },
    employeeBranchId: { type: Schema.Types.ObjectId, default: null },
    importBatchId: { type: String, default: null },
    supersededBy: { type: Schema.Types.ObjectId, default: null },
    note: { type: String, default: null },
    recordedBy: { type: Schema.Types.ObjectId, default: null },
    workDate: { type: Date, default: null },
    areaId: { type: Schema.Types.ObjectId, default: null },
    mobileDeviceId: { type: Schema.Types.ObjectId, default: null },
    geo: { type: punchGeoSchema, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);

punchSchema.index({ employeeId: 1, at: 1 }, { name: 'ix_employee_at' });
// The reader's axis (AT-D1) — list reads narrow on it, so it is indexed with the instant beside it.
punchSchema.index({ employeeBranchId: 1, at: 1 }, { name: 'ix_employeeBranch_at' });
punchSchema.index({ importBatchId: 1 }, { name: 'ix_importBatch' });
// Import idempotency (§3): a device row re-imported is a duplicate, not a second punch.
punchSchema.index(
  { deviceId: 1, at: 1, employeeId: 1 },
  {
    unique: true,
    name: 'ux_device_at_employee',
    partialFilterExpression: { deviceId: { $type: 'string' } },
  },
);
// D13 — one check-in and one check-out a work date FROM THE PHONE, held by the database: a double
// tap, or two requests racing, is refused with E11000, which the phone punch service answers as
// «already recorded» (idempotent), never as an error. A superseded row leaves the rule (the null
// equality is the open-interval precedent in shift-assignment.model.ts): a phone punch HR has
// corrected no longer holds the day's slot. Other sources are untouched: the device may punch as
// often as it likes, and the counting rule (`countedPunches`) decides what counts.
punchSchema.index(
  { employeeId: 1, workDate: 1, direction: 1 },
  {
    unique: true,
    name: 'ux_mobile_employee_workDate_direction',
    partialFilterExpression: { source: 'mobile', supersededBy: null },
  },
);
// D13 — «punches here in the last 30 days» on the areas page: one aggregate over the phone punches.
punchSchema.index(
  { areaId: 1, at: 1 },
  { name: 'ix_mobile_area_at', partialFilterExpression: { source: 'mobile' } },
);
// AT-D2's reclassification, which runs on EVERY start (`reclassifyRegularizationPunches`,
// attendance.migration.ts): `{ source: 'manual', note: /^regularization / }`. No index led with
// either field, so each start read every punch — the device imports included — to find what is,
// once the first start after AT-D2 has run, nothing (Atlas Performance Advisor, 2026-12-13,
// `{source, note}`). Partial on the manual punches, so it holds only the few HR typed in and costs
// the device and phone writes nothing; the anchored pattern is one range of it.
punchSchema.index(
  { note: 1 },
  { name: 'ix_manual_note', partialFilterExpression: { source: 'manual' } },
);

export const AttendancePunchModel = model<AttendancePunchDoc>(
  'AttendancePunch',
  punchSchema,
  'hr_attendance_punches',
);
