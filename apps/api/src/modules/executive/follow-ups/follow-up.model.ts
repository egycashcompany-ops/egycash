// Follow-ups — who was asked to do what, by when (docs/12-planning/executive-module-design.md §6).
//
// «متأخر» is never stored: it is an open row past its day, so a follow-up becomes late at midnight
// without a job to say so.
import { Schema, model, type Types } from 'mongoose';
import {
  COMPANY_FIGURE_KEYS,
  EXECUTIVE_FOLLOW_UP_STATUSES,
  type CompanyFigureKey,
  type ExecutiveFollowUpStatus,
} from '@ecms/contracts';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

export interface ExecutiveFollowUpDoc extends BaseDocFields {
  title: string;
  /** The company's department catalogue, not one branch's copy of a department. */
  departmentId: Types.ObjectId;
  responsible: string | null;
  /** Cairo day, 'YYYY-MM-DD'. */
  dueOn: string;
  status: ExecutiveFollowUpStatus;
  completedAt: Date | null;
  source: { figure: CompanyFigureKey; branchId: Types.ObjectId | null } | null;
}

const sourceSchema = new Schema(
  {
    figure: { type: String, enum: [...COMPANY_FIGURE_KEYS], required: true },
    branchId: { type: Schema.Types.ObjectId, default: null },
  },
  { _id: false },
);

const followUpSchema = new Schema<ExecutiveFollowUpDoc>(
  {
    ...baseFields,
    title: { type: String, required: true },
    departmentId: { type: Schema.Types.ObjectId, required: true },
    responsible: { type: String, default: null },
    dueOn: { type: String, required: true },
    status: {
      type: String,
      enum: [...EXECUTIVE_FOLLOW_UP_STATUSES],
      required: true,
      default: 'notStarted',
    },
    completedAt: { type: Date, default: null },
    source: { type: sourceSchema, default: null },
  },
  baseSchemaOptions,
);

// Open work by its day; finished work by when it was finished.
followUpSchema.index({ status: 1, dueOn: 1 });

export const ExecutiveFollowUpModel = model<ExecutiveFollowUpDoc>(
  'ExecutiveFollowUp',
  followUpSchema,
  'executive_follow_ups',
);
