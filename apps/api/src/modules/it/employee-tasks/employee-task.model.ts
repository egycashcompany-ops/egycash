// `it_employee_tasks` and `it_employee_task_events` — «مهمات الموظفين» (FR-23;
// docs/12-planning/it-employee-tasks-design.md §6).
//
// ONE TASK, SEVERAL ASSIGNEES, EACH ON THEIR OWN STEP. The task's `status` is derived from the
// steps (`deriveItEmployeeTaskStatus`, the contracts' only copy) until a manager confirms or
// cancels it; both are final.
//
// Each assignee carries their PLACEMENT, copied from their login when they were assigned
// (`user.organization`) — the placement ECMS builds every caller's scope from, so the board's
// filter and the coverage test read one source. The repository scopes on `assignees.*`, which is
// what makes a task visible to anyone whose key reaches at least one of its assignees (§5.1). A
// transferred assignee stays under their old unit on that task (§9).
//
// The task stores NO `employeeId`: it names users, so the workforce reset has nothing to classify
// here, as for vehicle checks.
//
// The thread is IT's shared append-only timeline (`buildItTimelineModel`), as a ticket's is: the
// history and the conversation in one stream. Its typed columns are the facts a row needs to read
// on its own after the task has moved on — a removed assignee's name, a removed image's id.
import { Schema, model, type Types } from 'mongoose';
import {
  IT_EMPLOYEE_TASK_CREATOR_SCOPES,
  IT_EMPLOYEE_TASK_EVENT_TYPES,
  IT_EMPLOYEE_TASK_STATUSES,
  IT_EMPLOYEE_TASK_STEPS,
  type ItEmployeeTaskCreatorScope,
  type ItEmployeeTaskEventType,
  type ItEmployeeTaskStatus,
  type ItEmployeeTaskStep,
  type LocalizedString,
} from '@ecms/contracts';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';
import { buildItTimelineModel, type ItTimelineDoc } from '../shared/timeline.model';

/** One assignee: who, where they sat when assigned, and the step they report. */
export interface ItEmployeeTaskAssigneeSub {
  userId: Types.ObjectId;
  /** The login's name when assigned (`user.profile`). */
  name: LocalizedString;
  /** The employee code — the login's username — so two people of one name can be told apart. */
  code: string | null;
  /** `user.organization` when assigned: the scope anchor (§5.1) and what coverage reads (§5.2). */
  branchId: Types.ObjectId | null;
  departmentId: Types.ObjectId | null;
  sectionId: Types.ObjectId | null;
  step: ItEmployeeTaskStep;
  note: string | null;
  stepAt: Date | null;
}

/** One image — Files owns the bytes, the task owns the link. `commentId` null: the post's. */
export interface ItEmployeeTaskImageSub {
  fileId: Types.ObjectId;
  commentId: Types.ObjectId | null;
  fileName: string;
  mime: string;
  size: number;
  uploadedBy: Types.ObjectId;
  uploadedAt: Date;
  /** Made by the browser per image, so a retried upload whose answer was lost adds nothing. */
  clientFileId: string;
  /** Set once removed: the entry stays, so its place reads «أُزيلت الصورة». */
  removedAt: Date | null;
  removedBy: Types.ObjectId | null;
}

export interface ItEmployeeTaskProgramSub {
  id: Types.ObjectId;
  name: string;
  publisher: string | null;
}

export interface ItEmployeeTaskDoc extends BaseDocFields {
  /** `TSK-00001` — global, permanent, never reused. */
  code: string;
  /** Made once per create form; unique WITH `createdBy`, so another user's id never collides. */
  clientRequestId: string;
  title: string;
  description: string | null;
  /** `YYYY-MM-DD`, a Cairo calendar day, or null. */
  dueDate: string | null;
  /** A snapshot of the software product when saved: every reader sees the name, no grant needed. */
  program: ItEmployeeTaskProgramSub | null;
  status: ItEmployeeTaskStatus;
  /** The creator's assign key's HELD scope at creation — the level a stand-in must reach (§5.2). */
  creatorScope: ItEmployeeTaskCreatorScope;
  assignees: ItEmployeeTaskAssigneeSub[];
  images: ItEmployeeTaskImageSub[];
  createdByName: LocalizedString;
  confirmedBy: Types.ObjectId | null;
  confirmedByName: LocalizedString | null;
  confirmedAt: Date | null;
  confirmNote: string | null;
  cancelledBy: Types.ObjectId | null;
  cancelledByName: LocalizedString | null;
  cancelledAt: Date | null;
  cancelNote: string | null;
  commentCount: number;
  /** The sort within a board column. */
  lastActivityAt: Date;
}

// Not `required`: Mongoose refuses '' for a required string, and a context with no identity (a
// synthetic one) snapshots an empty name — the IT timeline's `actorName` rule.
const localized = {
  ar: { type: String, default: '' },
  en: { type: String, default: '' },
};

const localizedSchema = new Schema<LocalizedString>(localized, { _id: false });

const assigneeSchema = new Schema<ItEmployeeTaskAssigneeSub>(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    name: { type: localizedSchema, required: true },
    code: { type: String, default: null },
    branchId: { type: Schema.Types.ObjectId, default: null },
    departmentId: { type: Schema.Types.ObjectId, default: null },
    sectionId: { type: Schema.Types.ObjectId, default: null },
    step: { type: String, enum: IT_EMPLOYEE_TASK_STEPS, required: true, default: 'pending' },
    note: { type: String, default: null },
    stepAt: { type: Date, default: null },
  },
  { _id: false },
);

const imageSchema = new Schema<ItEmployeeTaskImageSub>(
  {
    fileId: { type: Schema.Types.ObjectId, required: true },
    commentId: { type: Schema.Types.ObjectId, default: null },
    fileName: { type: String, required: true },
    mime: { type: String, required: true },
    size: { type: Number, required: true },
    uploadedBy: { type: Schema.Types.ObjectId, required: true },
    uploadedAt: { type: Date, required: true },
    clientFileId: { type: String, required: true },
    removedAt: { type: Date, default: null },
    removedBy: { type: Schema.Types.ObjectId, default: null },
  },
  { _id: false },
);

const programSchema = new Schema<ItEmployeeTaskProgramSub>(
  {
    id: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true },
    publisher: { type: String, default: null },
  },
  { _id: false },
);

const employeeTaskSchema = new Schema<ItEmployeeTaskDoc>(
  {
    code: { type: String, required: true },
    clientRequestId: { type: String, required: true },
    title: { type: String, required: true },
    description: { type: String, default: null },
    dueDate: { type: String, default: null },
    program: { type: programSchema, default: null },
    status: { type: String, enum: IT_EMPLOYEE_TASK_STATUSES, required: true, default: 'new' },
    creatorScope: { type: String, enum: IT_EMPLOYEE_TASK_CREATOR_SCOPES, required: true },
    assignees: { type: [assigneeSchema], default: [] },
    images: { type: [imageSchema], default: [] },
    createdByName: { type: localizedSchema, required: true },
    confirmedBy: { type: Schema.Types.ObjectId, default: null },
    confirmedByName: { type: localizedSchema, default: null },
    confirmedAt: { type: Date, default: null },
    confirmNote: { type: String, default: null },
    cancelledBy: { type: Schema.Types.ObjectId, default: null },
    cancelledByName: { type: localizedSchema, default: null },
    cancelledAt: { type: Date, default: null },
    cancelNote: { type: String, default: null },
    commentCount: { type: Number, required: true, default: 0 },
    lastActivityAt: { type: Date, required: true },
    ...baseFields,
  },
  baseSchemaOptions,
);

employeeTaskSchema.index({ code: 1 }, { unique: true, name: 'ux_code' });
// A double tap on «حفظ» creates one task: the same creator's repeated request id finds it.
employeeTaskSchema.index(
  { createdBy: 1, clientRequestId: 1 },
  { unique: true, name: 'ux_creator_request' },
);
// «المسندة إليّ» and the `own` part of the read rule.
employeeTaskSchema.index({ 'assignees.userId': 1, status: 1 }, { name: 'ix_assignee_status' });
// «التي أسندتها».
employeeTaskSchema.index({ createdBy: 1, status: 1 }, { name: 'ix_creator_status' });
// The board: a column, newest activity first.
employeeTaskSchema.index({ status: 1, lastActivityAt: -1 }, { name: 'ix_status_activity' });

export const ItEmployeeTaskModel = model<ItEmployeeTaskDoc>(
  'ItEmployeeTask',
  employeeTaskSchema,
  'it_employee_tasks',
);

/** One row of the thread. Every column beyond the shared shape is null where it does not apply. */
export interface ItEmployeeTaskEventDoc extends ItTimelineDoc {
  type: ItEmployeeTaskEventType;
  /** The actor's name in both languages — the shared `actorName` is one string. */
  actorNames: LocalizedString | null;
  /** The assignee a step, an addition, a removal or a return is about. */
  assigneeUserId: Types.ObjectId | null;
  /** Kept here: a removed person is no longer in `assignees[]`. */
  assigneeNames: LocalizedString | null;
  fromStep: ItEmployeeTaskStep | null;
  toStep: ItEmployeeTaskStep | null;
  /** A comment's text. */
  body: string | null;
  /** The image an `imageRemoved` row is about. */
  fileId: Types.ObjectId | null;
  /** A comment's request id: the same author's repeat is the same comment. */
  clientRequestId: string | null;
}

export const ItEmployeeTaskEventModel = buildItTimelineModel<ItEmployeeTaskEventDoc>({
  modelName: 'ItEmployeeTaskEvent',
  collection: 'it_employee_task_events',
  types: IT_EMPLOYEE_TASK_EVENT_TYPES,
  extraFields: {
    actorNames: { type: localizedSchema, default: null },
    assigneeUserId: { type: Schema.Types.ObjectId, default: null },
    assigneeNames: { type: localizedSchema, default: null },
    fromStep: { type: String, enum: [...IT_EMPLOYEE_TASK_STEPS, null], default: null },
    toStep: { type: String, enum: [...IT_EMPLOYEE_TASK_STEPS, null], default: null },
    body: { type: String, default: null },
    fileId: { type: Schema.Types.ObjectId, default: null },
    clientRequestId: { type: String, default: null },
  },
  extraIndexes: [
    // The same author's repeated comment is stored once; another author's id never collides.
    [
      { subjectId: 1, actorUserId: 1, clientRequestId: 1 },
      {
        unique: true,
        name: 'ux_subject_actor_request',
        partialFilterExpression: { clientRequestId: { $type: 'string' } },
      },
    ],
    // The tasks a person commented on — the photo route's last check (§13.2).
    [{ actorUserId: 1, type: 1, subjectId: 1 }, { name: 'ix_actor_type_subject' }],
  ],
});
