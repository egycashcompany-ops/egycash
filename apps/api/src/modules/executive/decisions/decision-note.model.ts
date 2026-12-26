// What the secretariat wrote for the general manager beside a request that waits on them. The
// request itself is its own module's and is never copied here: a note points at it.
import { Schema, model, type Types } from 'mongoose';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

export interface ExecutiveDecisionNoteDoc extends BaseDocFields {
  /** The name of the desk the request waits on (`platform/approvals/decision-desk.ts`). */
  requestType: string;
  /** The request's id in its own module. */
  subjectId: Types.ObjectId;
  note: string;
  /** The writer's name as it read that day. */
  byName: string;
}

const decisionNoteSchema = new Schema<ExecutiveDecisionNoteDoc>(
  {
    ...baseFields,
    requestType: { type: String, required: true },
    subjectId: { type: Schema.Types.ObjectId, required: true },
    note: { type: String, required: true },
    byName: { type: String, required: true },
  },
  baseSchemaOptions,
);

// The notes of the requests on one page, newest first.
decisionNoteSchema.index({ subjectId: 1, createdAt: -1 });

export const ExecutiveDecisionNoteModel = model<ExecutiveDecisionNoteDoc>(
  'ExecutiveDecisionNote',
  decisionNoteSchema,
  'executive_decision_notes',
);
