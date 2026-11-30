// Attendance areas (D13) — «مناطق الحضور»: where a phone punch is accepted.
//
// HR draws them on a map: an outline traced point by point, or a centre and a radius for a single
// building. Any employee may punch from inside any ACTIVE area, so an area belongs to no branch —
// the collection is organization-wide, and its repository declares no branch axis on purpose
// (`attendance-scope-guards.spec.ts` holds that decision in place).
//
// Points are stored as the contracts' `GeoPointSchema` rounds them (6 decimals, DM-48), the same
// numbers the browser checked before it saved them. A polygon carries `points` and no centre; a
// circle carries `center` and `radiusMeters` and no points. Soft-deleted, never removed: a refused
// attempt or an accepted punch may still name the area it was measured against.
import { Schema, model } from 'mongoose';
import { type AttendanceAreaShape, type GeoPoint } from '@ecms/contracts';
import {
  baseFields,
  baseSchemaOptions,
  type BaseDocFields,
} from '../../../../shared/base/base.model';

export interface AttendanceAreaDoc extends BaseDocFields {
  name: string;
  shape: AttendanceAreaShape;
  /** The outline (polygon), unclosed — the last point joins the first. Empty for a circle. */
  points: GeoPoint[];
  /** The centre (circle); null for a polygon. */
  center: GeoPoint | null;
  /** The radius on the ground, in whole metres (circle); null for a polygon. */
  radiusMeters: number | null;
  isActive: boolean;
  note: string | null;
}

const geoPointSchema = new Schema<GeoPoint>(
  {
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
  },
  { _id: false },
);

const attendanceAreaSchema = new Schema<AttendanceAreaDoc>(
  {
    name: { type: String, required: true, trim: true },
    shape: { type: String, enum: ['polygon', 'circle'], required: true },
    points: { type: [geoPointSchema], default: [] },
    center: { type: geoPointSchema, default: null },
    radiusMeters: { type: Number, default: null },
    isActive: { type: Boolean, required: true, default: true },
    note: { type: String, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);

// The punch reads every live, active area; the page lists every live one by name.
attendanceAreaSchema.index({ isDeleted: 1, isActive: 1, name: 1 }, { name: 'ix_live_active_name' });

export const AttendanceAreaModel = model<AttendanceAreaDoc>(
  'AttendanceArea',
  attendanceAreaSchema,
  'hr_attendance_areas',
);
