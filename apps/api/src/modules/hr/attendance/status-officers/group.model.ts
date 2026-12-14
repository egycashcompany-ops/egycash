// A status-officer group — «مجموعة» on «مسؤولو المواقف» (design §4.1).
//
// The officers are USER ids (people who sign in); the named employees are EMPLOYEE ids. Members are
// never stored: `members.ts` computes them from the filter and the two lists on every read, so a
// new hire who matches is a member at once and a transfer moves them between groups with nobody
// editing anything here.
import { Schema, model, type Types } from 'mongoose';
import {
  baseFields,
  baseSchemaOptions,
  type BaseDocFields,
} from '../../../../shared/base/base.model';

export interface StatusOfficerGroupFilterDoc {
  branchIds: Types.ObjectId[];
  departmentIds: Types.ObjectId[];
  sectionIds: Types.ObjectId[];
  jobTitleIds: Types.ObjectId[];
  managerIds: Types.ObjectId[];
}

export interface StatusOfficerGroupDoc extends BaseDocFields {
  name: string;
  /** `name` folded (`foldOrgUnitName`) — two live groups may not read the same. */
  nameKey: string;
  officerUserIds: Types.ObjectId[];
  filter: StatusOfficerGroupFilterDoc;
  includeEmployeeIds: Types.ObjectId[];
  excludeEmployeeIds: Types.ObjectId[];
  isActive: boolean;
}

const ids = { type: [Schema.Types.ObjectId], default: [] };

const statusOfficerGroupSchema = new Schema<StatusOfficerGroupDoc>(
  {
    name: { type: String, required: true, trim: true },
    nameKey: { type: String, required: true },
    officerUserIds: ids,
    filter: {
      branchIds: ids,
      departmentIds: ids,
      sectionIds: ids,
      jobTitleIds: ids,
      managerIds: ids,
    },
    includeEmployeeIds: ids,
    excludeEmployeeIds: ids,
    isActive: { type: Boolean, required: true, default: true },
    ...baseFields,
  },
  // `optimisticConcurrency` guards any `save()`; the edit path is a `findOneAndUpdate` on `__v`
  // in the repository, because the client sends the version it read.
  { ...baseSchemaOptions, optimisticConcurrency: true },
);

// "My groups": every officer read and write starts from the caller's live, active groups.
statusOfficerGroupSchema.index(
  { officerUserIds: 1, isActive: 1, isDeleted: 1 },
  { name: 'ix_officer_active' },
);
statusOfficerGroupSchema.index(
  { nameKey: 1 },
  { unique: true, name: 'ux_name_key', partialFilterExpression: { isDeleted: false } },
);

export const StatusOfficerGroupModel = model<StatusOfficerGroupDoc>(
  'HrAttendanceStatusOfficerGroup',
  statusOfficerGroupSchema,
  'hr_attendance_status_officer_groups',
);
