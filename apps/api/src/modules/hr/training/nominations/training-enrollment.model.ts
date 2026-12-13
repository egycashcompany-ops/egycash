// One person's seat in one session (P-HR-TRN D5, D6, D7).
//
// THE SEAT, not the request. It may exist with no nomination behind it — HR putting somebody in
// directly — which is why `nominationId` is nullable rather than required.
//
// THE STATUS VOCABULARY IS THE WHOLE ONE, and T3 can produce only `enrolled` and `cancelled`.
// `attended`, `absent` and `excused` are marked when the session runs, and `completed` is written
// by the session's completion act (D6, D7) — both T4. It is declared in full now so the badge, the
// mapper and the roster are written once against the shape the design froze.
//
// `occupiesSeat` IN THE RULES DECIDES WHICH OF THEM COUNTS against capacity, and only `cancelled`
// frees one: an absent seat was still taken, and counting it as free would let a session quietly
// overfill on the day it runs.
import { Schema, model, type Types } from 'mongoose';
import { TRAINING_ENROLLMENT_STATUSES, type TrainingEnrollmentStatus } from '@ecms/contracts';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../../shared/base/base.model';
import { SEAT_HOLDING_STATUSES } from './nomination-rules';

export interface TrainingEnrollmentDoc extends BaseDocFields {
  employeeId: Types.ObjectId;
  employeeCode: string;
  employeeName: string;
  sessionId: Types.ObjectId;
  sessionCode: string;
  courseKey: string;
  status: TrainingEnrollmentStatus;
  /** Null when HR put them in directly rather than through a request. */
  nominationId: Types.ObjectId | null;
  note: string | null;
  cancelledReason: string | null;
  enrolledAt: Date;
  branchId: Types.ObjectId | null;
  departmentId: Types.ObjectId | null;
}

const trainingEnrollmentSchema = new Schema<TrainingEnrollmentDoc>(
  {
    ...baseFields,
    employeeId: { type: Schema.Types.ObjectId, required: true },
    employeeCode: { type: String, required: true },
    employeeName: { type: String, required: true },
    sessionId: { type: Schema.Types.ObjectId, required: true },
    sessionCode: { type: String, required: true },
    courseKey: { type: String, required: true },
    status: {
      type: String,
      enum: TRAINING_ENROLLMENT_STATUSES,
      required: true,
      default: 'enrolled',
    },
    nominationId: { type: Schema.Types.ObjectId, default: null },
    note: { type: String, default: null },
    cancelledReason: { type: String, default: null },
    enrolledAt: { type: Date, required: true },
    branchId: { type: Schema.Types.ObjectId, default: null },
    departmentId: { type: Schema.Types.ObjectId, default: null },
  },
  baseSchemaOptions,
);

/**
 * A seat that still exists, as the database is asked it: one of the seat-holding statuses, and not
 * deleted. The unique index's partial filter AND the predicate of every read that must use that
 * index (`findLive`; `countOccupied` agrees with it) — one definition, because a partial index
 * serves only a query whose predicate implies its filter, and `status: { $ne: 'cancelled' }` does
 * not imply this (a row with no status matches it). A fresh object per call: Mongoose keeps the
 * options it is handed.
 *
 * `$in`, NOT `$ne`. Until 2026-12-13 this said `{ status: { $ne: 'cancelled' } }`, which MongoDB
 * refuses in a partial filter (CannotCreateIndex 67 — on 7.0 and 8.0 alike), so the index never
 * existed in production. Measured then on both: equality, `$in`, `$exists: true`, `$type`, the
 * comparisons, `$and` and `$or` are built; `$ne`, `$nin`, `$not`, `$exists: false`, `$regex` and
 * `$nor` are refused (`tests/integration/partial-index-filters.spec.ts`).
 *
 * A row with no status, or with one outside the list, is a seat to neither the index nor the
 * reads — never a state the app writes: `status` is required, from the enum, defaulting to
 * `enrolled`, on every write path since the collection was created.
 */
export const liveSeatFilter = (): {
  status: { $in: TrainingEnrollmentStatus[] };
  isDeleted: false;
} => ({ status: { $in: [...SEAT_HOLDING_STATUSES] }, isDeleted: false });

/**
 * ONE LIVE SEAT PER (person, session), and the partial filter is the whole guard.
 *
 * `cancelled` is excluded so somebody whose seat was taken back can be put in again — which is
 * ordinary, and the reason this is not a plain unique index. Every other status is a seat that
 * still exists, so a second one cannot be created while it does. Two requests seating the SAME
 * person in the same session at once — an approval and a direct enrollment, or one submitted
 * twice — both pass `findLive`, meet this index, and one of them loses cleanly rather than both
 * winning. It is keyed on the person, so it does not stop two DIFFERENT people taking the last
 * seat together; capacity is the count in the service.
 *
 * The name is the one the `$ne` declaration carried. That declaration was refused by every server,
 * so no database holds an index of this name, and the deploy step builds it as declared here.
 */
trainingEnrollmentSchema.index(
  { employeeId: 1, sessionId: 1 },
  {
    name: 'ux_live_employee_session',
    unique: true,
    partialFilterExpression: liveSeatFilter(),
  },
);
trainingEnrollmentSchema.index({ sessionId: 1, status: 1 }, { name: 'ix_session_status' });
trainingEnrollmentSchema.index({ employeeId: 1, enrolledAt: -1 }, { name: 'ix_employee_enrolledAt' });
trainingEnrollmentSchema.index({ branchId: 1, status: 1 }, { name: 'ix_branchId_status' });
trainingEnrollmentSchema.index({ departmentId: 1, status: 1 }, { name: 'ix_departmentId_status' });

export const TrainingEnrollmentModel = model<TrainingEnrollmentDoc>(
  'HrTrainingEnrollment',
  trainingEnrollmentSchema,
  'hr_training_enrollments',
);
