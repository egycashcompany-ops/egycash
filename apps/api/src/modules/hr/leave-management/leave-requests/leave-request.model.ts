// Leave Request aggregate (frozen design §3/§6). Placement fields are denormalized for the
// platform's declarative scoping; `employeeUserId` is the own-scope owner field (C1-R),
// backfilled by the loginLinked subscriber for requests filed before a login existed.
// `days` is FROZEN at submission (R7). `approvals` stores decided steps only — the pending
// step is derived from the status; the manager binding is dynamic (R9b).
import { Schema, type Types, model } from 'mongoose';
import {
  type ApprovalStep,
  type LeaveApprovalStepName,
  type LeaveRecordedBy,
  type LeaveRequestStatus,
  type LeaveStatusDriveOutcome,
  type LeaveSubstituteState,
} from '@ecms/contracts';
import { approvalPinFields } from '../../../../platform/approvals';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../../shared/base/base.model';

export interface LeaveApprovalStep {
  step: LeaveApprovalStepName;
  deciderUserId: Types.ObjectId;
  decision: 'approved' | 'rejected';
  comment: string | null;
  at: Date;
}

/**
 * One rung of a CONFIGURED chain, exactly as the platform engine hands it back.
 *
 * A second list beside `approvals` rather than a widening of it, and deliberately so. The old list
 * is the two-desk machine's record and every row in it means «manager or HR decided»; this one
 * means «rung N of the chain this request's department configured». Folding them together would
 * make every existing row need a rung index it never had, and would make the reader of a
 * four-year-old request guess which shape he was looking at.
 *
 * A request starts with one list or the other, and which one is settled at submission. A request
 * the chain handed to HR after engine decisions carries both: the engine's entries up to the
 * hand-over here, then HR's decision in `approvals` (leave design §16.2 item 4).
 */
export interface LeaveApprovalEntry {
  stepIndex: number;
  outcome: 'approved' | 'rejected' | 'skipped' | 'covered' | 'unreached';
  deciderUserId: Types.ObjectId | null;
  decidedAt: Date;
  comment: string | null;
  overriddenWith: string | null;
}

/**
 * «البديل» (leave design §17): the one colleague named to cover, and where that stands. Their code
 * and name are copied as the employee's are. The manager naming another replaces it whole; the
 * audit trail keeps who came before.
 */
export interface LeaveSubstitute {
  state: LeaveSubstituteState;
  /** Null only while the state is `missing`, as the code and the name are. */
  employeeId: Types.ObjectId | null;
  employeeCode: string | null;
  employeeName: string | null;
  comment: string | null;
  answeredAt: Date | null;
}

export interface LeaveRequestDoc extends BaseDocFields {
  employeeId: Types.ObjectId;
  employeeUserId: Types.ObjectId | null;
  employeeCode: string;
  employeeName: string;
  branchId: Types.ObjectId | null;
  departmentId: Types.ObjectId | null;
  sectionId: Types.ObjectId | null;
  typeId: Types.ObjectId;
  typeCode: string;
  status: LeaveRequestStatus;
  startDate: Date;
  endDate: Date;
  halfDayStart: boolean;
  halfDayEnd: boolean;
  days: number;
  reason: string | null;
  attachments: Types.ObjectId[];
  approvals: LeaveApprovalStep[];
  /**
   * The engine's trail. Empty on a request the two-desk machine is running, a request that took
   * that path at submission because nobody staffed its chain included.
   */
  approvalSteps: LeaveApprovalEntry[];
  /**
   * The chain a request on the engine was submitted on (ADR-041 decision 4): the row's id, and
   * its rungs in order with their captions. Written in the create that stamps `pendingApproval` and
   * never again, because a leave request has one round. Optional because a request submitted
   * before leave pinned has neither, and reads its chain live; a two-desk request has them empty,
   * a request routed off a chain nobody staffs included. A request handed to HR keeps its own.
   */
  approvalWorkflowId?: Types.ObjectId | null;
  approvalChainShape?: ApprovalStep[];
  actualReturnDate: Date | null;
  statusDriveOutcome: LeaveStatusDriveOutcome | null;
  cancelReason: string | null;
  /**
   * Who recorded the request by a path of its own (status officers design §4.6); null for the
   * leave form. Optional because a lean read of a row written before the field returns undefined.
   */
  recordedBy?: LeaveRecordedBy | null;
  /**
   * Null when HR asks for no substitute on this leave. Optional because a lean read of a row
   * written before the field returns undefined.
   */
  substitute?: LeaveSubstitute | null;
}

const approvalStepSchema = new Schema<LeaveApprovalStep>(
  {
    step: { type: String, required: true },
    deciderUserId: { type: Schema.Types.ObjectId, required: true },
    decision: { type: String, required: true },
    comment: { type: String, default: null },
    at: { type: Date, required: true },
  },
  { _id: false },
);

const approvalEntrySchema = new Schema<LeaveApprovalEntry>(
  {
    stepIndex: { type: Number, required: true },
    outcome: { type: String, required: true },
    deciderUserId: { type: Schema.Types.ObjectId, default: null },
    decidedAt: { type: Date, required: true },
    comment: { type: String, default: null },
    overriddenWith: { type: String, default: null },
  },
  { _id: false },
);

const substituteSchema = new Schema<LeaveSubstitute>(
  {
    state: { type: String, required: true },
    employeeId: { type: Schema.Types.ObjectId, default: null },
    employeeCode: { type: String, default: null },
    employeeName: { type: String, default: null },
    comment: { type: String, default: null },
    answeredAt: { type: Date, default: null },
  },
  { _id: false },
);

const leaveRequestSchema = new Schema<LeaveRequestDoc>(
  {
    employeeId: { type: Schema.Types.ObjectId, required: true },
    employeeUserId: { type: Schema.Types.ObjectId, default: null },
    employeeCode: { type: String, required: true },
    employeeName: { type: String, required: true },
    branchId: { type: Schema.Types.ObjectId, default: null },
    departmentId: { type: Schema.Types.ObjectId, default: null },
    sectionId: { type: Schema.Types.ObjectId, default: null },
    typeId: { type: Schema.Types.ObjectId, required: true },
    typeCode: { type: String, required: true },
    status: { type: String, required: true },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    halfDayStart: { type: Boolean, required: true, default: false },
    halfDayEnd: { type: Boolean, required: true, default: false },
    days: { type: Number, required: true },
    reason: { type: String, default: null },
    attachments: { type: [Schema.Types.ObjectId], default: [] },
    approvals: { type: [approvalStepSchema], default: [] },
    approvalSteps: { type: [approvalEntrySchema], default: [] },
    // Declared by the engine, so a pinned rung is validated as a chain row's own rung is.
    ...approvalPinFields,
    actualReturnDate: { type: Date, default: null },
    statusDriveOutcome: { type: String, default: null },
    cancelReason: { type: String, default: null },
    recordedBy: { type: String, default: null },
    substitute: { type: substituteSchema, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);

leaveRequestSchema.index({ employeeId: 1, status: 1, startDate: 1 }, { name: 'ix_employee_status_start' });
leaveRequestSchema.index({ status: 1, startDate: 1 }, { name: 'ix_status_start' });
leaveRequestSchema.index({ branchId: 1, status: 1, startDate: 1 }, { name: 'ix_branch_status_start' });
leaveRequestSchema.index({ employeeUserId: 1, startDate: 1 }, { name: 'ix_owner_start' });
leaveRequestSchema.index(
  { 'substitute.employeeId': 1, 'substitute.state': 1 },
  { name: 'ix_substitute_state' },
);

export const LeaveRequestModel = model<LeaveRequestDoc>(
  'LeaveRequest',
  leaveRequestSchema,
  'hr_leave_requests',
);

/** Hydrated (save-able) request for the lifecycle paths. */
export type LeaveRequestEntity = ReturnType<(typeof LeaveRequestModel)['hydrate']>;
