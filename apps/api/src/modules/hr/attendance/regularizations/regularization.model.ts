// Regularization requests (v1.1 §2/§7) — the ONLY channel that changes a day, and it changes it
// the ADR-027 way: on final approval the proposal becomes `regularization` punches (AT-D2 — its
// own source, so an approved correction is not mistaken for a hand entry), the old punches are
// superseded, and the day is recomputed. A request against a frozen day is still recorded and
// stamped `postFreeze`, and the frozen row never moves. NOTHING outside attendance reads that
// stamp today: there is no retro engine in this repository, and the only built way such a
// correction reaches pay is a payroll adjustment somebody records by hand for a later month
// (P-HR-04) — no code makes that hop.
import { Schema, model, type Types } from 'mongoose';
import { type AttendanceRegularizationStatus } from '@ecms/contracts';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../../shared/base/base.model';
import { buildDeclaredIndex } from '../../../../shared/base/index-plan';

export interface AttendanceRegularizationDoc extends BaseDocFields {
  employeeId: Types.ObjectId;
  workDate: Date;
  proposedInAt: Date;
  proposedOutAt: Date;
  reason: string;
  status: AttendanceRegularizationStatus;
  /** Stamped at FINAL approval when the day was frozen (§7) — the forward-adjustment marker. */
  postFreeze: boolean;
  /** D7 HR direct edit: filed and applied by HR in one act, mandatory reason audited. */
  direct: boolean;
  managerDecidedBy: Types.ObjectId | null;
  managerDecidedAt: Date | null;
  managerComment: string | null;
  hrDecidedBy: Types.ObjectId | null;
  hrDecidedAt: Date | null;
  hrComment: string | null;
  cancelledAt: Date | null;
  branchId: Types.ObjectId | null;
  /**
   * The id the filer's form made for this request (offline-mode design §3.11): a send repeated
   * with it is answered with this request, never a second one. Null on a filing without one — a
   * direct edit, and every row written before it existed.
   */
  clientRequestId: string | null;
}

const regularizationSchema = new Schema<AttendanceRegularizationDoc>(
  {
    employeeId: { type: Schema.Types.ObjectId, required: true },
    workDate: { type: Date, required: true },
    proposedInAt: { type: Date, required: true },
    proposedOutAt: { type: Date, required: true },
    reason: { type: String, required: true },
    status: { type: String, required: true },
    postFreeze: { type: Boolean, required: true, default: false },
    direct: { type: Boolean, required: true, default: false },
    managerDecidedBy: { type: Schema.Types.ObjectId, default: null },
    managerDecidedAt: { type: Date, default: null },
    managerComment: { type: String, default: null },
    hrDecidedBy: { type: Schema.Types.ObjectId, default: null },
    hrDecidedAt: { type: Date, default: null },
    hrComment: { type: String, default: null },
    cancelledAt: { type: Date, default: null },
    branchId: { type: Schema.Types.ObjectId, default: null },
    clientRequestId: { type: String, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);

regularizationSchema.index({ employeeId: 1, workDate: 1 }, { name: 'ix_employee_workDate' });
regularizationSchema.index({ status: 1 }, { name: 'ix_status' });

/** The rule a repeated filing stands on (offline-mode design §3.11). */
export const REGULARIZATION_CLIENT_REQUEST_INDEX = 'ux_clientRequestId';

// One request per client request id, over every row (a repeat is answered with the request it
// filed, whoever asks and whatever was decided since). Partial on strings: the rows with none — a
// direct edit, and every row written before the field existed — are outside the rule.
regularizationSchema.index(
  { clientRequestId: 1 },
  {
    unique: true,
    name: REGULARIZATION_CLIENT_REQUEST_INDEX,
    partialFilterExpression: { clientRequestId: { $type: 'string' } },
  },
);

/**
 * The filter that finds the request a client request id filed, by `ux_clientRequestId`. It names
 * the index's own `$type` condition: MongoDB uses a partial index only for a query that implies its
 * filter, and an equality alone does not imply `$type: 'string'`, so `{ clientRequestId: id }`
 * would scan the whole collection (checked with `explain` on mongod 7).
 */
export const byClientRequestId = (
  clientRequestId: string,
): { clientRequestId: { $eq: string; $type: 'string' } } => ({
  clientRequestId: { $eq: clientRequestId, $type: 'string' },
});

export const AttendanceRegularizationModel = model<AttendanceRegularizationDoc>(
  'AttendanceRegularization',
  regularizationSchema,
  'hr_attendance_regularizations',
);

let indexesReady: Promise<void> | null = null;

/**
 * `ux_clientRequestId`, built before the first filing that carries an id.
 *
 * `autoIndex` is off in production and the deploy's index sync only reports, so without this the
 * rule might never exist and a repeat racing its first send would go in as a second request. Only
 * this ONE index is built: the others are older and are the index sync's to report (the phone
 * punch's precedent, `mobile-indexes.ts`). Once per process; a failure is forgotten, so the next
 * filing tries again instead of inheriting the error forever.
 */
export const regularizationIndexesReady = async (): Promise<void> => {
  indexesReady ??= buildDeclaredIndex(
    AttendanceRegularizationModel,
    REGULARIZATION_CLIENT_REQUEST_INDEX,
  ).then(
    () => undefined,
    (error: unknown) => {
      indexesReady = null;
      throw error;
    },
  );
  await indexesReady;
};
