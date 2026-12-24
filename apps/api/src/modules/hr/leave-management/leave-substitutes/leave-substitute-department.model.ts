// «البديل في الإجازات» (leave design §17): one row per company department whose people name a
// substitute on their regular and casual leave. A department with no row names none. A row of its
// own rather than one shared setting, so two people editing two departments never overwrite each
// other.
import { Schema, type Types, model } from 'mongoose';
import { type LeaveSubstituteChoosers } from '@ecms/contracts';
import {
  baseFields,
  baseSchemaOptions,
  type BaseDocFields,
} from '../../../../shared/base/base.model';

export interface LeaveSubstituteDepartmentDoc extends BaseDocFields {
  /** The company-wide department (ADR-031): one choice for every branch that has it. */
  departmentCatalogId: Types.ObjectId;
  choosers: LeaveSubstituteChoosers;
  /** The jobs that name a substitute, when `choosers` is `jobs`; empty otherwise. */
  jobTitleIds: Types.ObjectId[];
}

const leaveSubstituteDepartmentSchema = new Schema<LeaveSubstituteDepartmentDoc>(
  {
    departmentCatalogId: { type: Schema.Types.ObjectId, required: true },
    choosers: { type: String, required: true },
    jobTitleIds: { type: [Schema.Types.ObjectId], default: [] },
    ...baseFields,
  },
  baseSchemaOptions,
);

leaveSubstituteDepartmentSchema.index(
  { departmentCatalogId: 1 },
  {
    unique: true,
    name: 'ux_department_catalog',
    partialFilterExpression: { isDeleted: false },
  },
);

export const LeaveSubstituteDepartmentModel = model<LeaveSubstituteDepartmentDoc>(
  'HrLeaveSubstituteDepartment',
  leaveSubstituteDepartmentSchema,
  'hr_leave_substitute_departments',
);
