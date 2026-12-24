// A status-officer group — «مجموعة» on «مسؤولو المواقف والإجازات» (design §4.1, reporting lines §4.7).
//
// The officers are JOB TITLES, whoever holds them, and the EMPLOYEES named before there were titles;
// the named members are employees too. Members are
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
  /**
   * The officers, as EMPLOYEES — each acts through the login linked to them, from the day it is
   * active. (Until the officers picker listed every employee this held logins, `officerUserIds`;
   * the HR seed moves an old row over, `officer-migration.ts`.)
   */
  officerEmployeeIds: Types.ObjectId[];
  /** The officers, as job titles (P-ORG-4). Absent on a group from before them, which reads as none. */
  officerJobTitleIds?: Types.ObjectId[];
  /** The officers decide the members' leave too. Absent reads as false: nothing changed by itself. */
  coversLeave?: boolean;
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
    officerEmployeeIds: ids,
    officerJobTitleIds: ids,
    coversLeave: { type: Boolean, default: false },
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

statusOfficerGroupSchema.index(
  { nameKey: 1 },
  { unique: true, name: 'ux_name_key', partialFilterExpression: { isDeleted: false } },
);

export const StatusOfficerGroupModel = model<StatusOfficerGroupDoc>(
  'HrAttendanceStatusOfficerGroup',
  statusOfficerGroupSchema,
  'hr_attendance_status_officer_groups',
);
