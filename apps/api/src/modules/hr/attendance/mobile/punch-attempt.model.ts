// Refused phone punches (D13) — «محاولات الحضور المرفوضة»: every attempt that was turned down,
// kept for HR to review («outside → refused, and EVERY refused attempt is stored»).
//
// NEVER IN `hr_attendance_punches`. The engine reads every punch in a window as evidence of
// presence; a refused attempt is evidence of the opposite, and one stored beside the punches would
// be counted the first time anybody forgot to filter it out. So it has a collection of its own,
// append-only: nothing updates an attempt, and nothing but time removes one.
//
// Kept for `PUNCH_ATTEMPT_RETENTION_DAYS` (a TTL on `at`): a position is personal data (Law
// 151/2020), and a refused attempt older than a year answers no question HR still has. `at` is the
// SERVER's time, never the phone's.
import { Schema, model, type Types } from 'mongoose';
import {
  PUNCH_ATTEMPT_RETENTION_DAYS,
  type MobilePunchKind,
  type MobilePunchRefusal,
} from '@ecms/contracts';
import {
  baseFields,
  baseSchemaOptions,
  type BaseDocFields,
} from '../../../../shared/base/base.model';

/** What the phone reported, when it reported a position at all. */
export interface PunchAttemptPosition {
  lat: number;
  lng: number;
  accuracyMeters: number;
  /** When the phone took the fix — the phone's clock. */
  fixedAt: Date;
}

/** The closest active area at the moment of the attempt, and how far the point was from its edge. */
export interface PunchAttemptNearestArea {
  id: Types.ObjectId;
  name: string;
  distanceMeters: number;
}

export interface PunchAttemptDoc extends BaseDocFields {
  employeeId: Types.ObjectId;
  userId: Types.ObjectId;
  /** The employee's branch at the attempt — the reader's axis, as on a punch. */
  employeeBranchId: Types.ObjectId;
  /** Server time of the attempt. The TTL runs from it. */
  at: Date;
  kind: MobilePunchKind;
  reason: MobilePunchRefusal;
  position: PunchAttemptPosition | null;
  nearestArea: PunchAttemptNearestArea | null;
  /**
   * The person's registered phone — only when the attempt came FROM it (it named that phone's
   * key) and was not a `deviceMismatch`. Otherwise null, and `keyId`/`ip`/`userAgent` are the
   * evidence of which phone tried.
   */
  deviceId: Types.ObjectId | null;
  deviceLabel: string | null;
  /** The key the phone named — another phone's key is exactly what `deviceMismatch` records. */
  keyId: string | null;
  ip: string | null;
  userAgent: string | null;
}

export const PUNCH_ATTEMPT_RETENTION_SECONDS = PUNCH_ATTEMPT_RETENTION_DAYS * 24 * 60 * 60;

const positionSchema = new Schema<PunchAttemptPosition>(
  {
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
    accuracyMeters: { type: Number, required: true },
    fixedAt: { type: Date, required: true },
  },
  { _id: false },
);

const nearestAreaSchema = new Schema<PunchAttemptNearestArea>(
  {
    id: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true },
    distanceMeters: { type: Number, required: true },
  },
  // `id` is a stored path here (the area's id), not mongoose's string virtual of `_id`.
  { _id: false, id: false },
);

const punchAttemptSchema = new Schema<PunchAttemptDoc>(
  {
    employeeId: { type: Schema.Types.ObjectId, required: true },
    userId: { type: Schema.Types.ObjectId, required: true },
    employeeBranchId: { type: Schema.Types.ObjectId, required: true },
    at: { type: Date, required: true },
    kind: { type: String, enum: ['in', 'out'], required: true },
    reason: { type: String, required: true },
    position: { type: positionSchema, default: null },
    nearestArea: { type: nearestAreaSchema, default: null },
    deviceId: { type: Schema.Types.ObjectId, default: null },
    deviceLabel: { type: String, default: null },
    keyId: { type: String, default: null },
    ip: { type: String, default: null },
    userAgent: { type: String, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);

// The retention, and the date-range reads of the review page beside it.
punchAttemptSchema.index(
  { at: 1 },
  { name: 'ttl_at', expireAfterSeconds: PUNCH_ATTEMPT_RETENTION_SECONDS },
);
// The review page for a branch reader, newest first.
punchAttemptSchema.index({ employeeBranchId: 1, at: -1 }, { name: 'ix_employeeBranch_at' });
// One person's attempts, and the «one client report per kind and reason per 10 minutes» check.
punchAttemptSchema.index({ employeeId: 1, at: -1 }, { name: 'ix_employee_at' });
punchAttemptSchema.index({ reason: 1, at: -1 }, { name: 'ix_reason_at' });

export const PunchAttemptModel = model<PunchAttemptDoc>(
  'AttendancePunchAttempt',
  punchAttemptSchema,
  'hr_attendance_punch_attempts',
);
