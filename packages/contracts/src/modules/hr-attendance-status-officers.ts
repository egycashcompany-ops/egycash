// Status officers — «مسؤولو المواقف» (docs/12-planning/attendance-status-officers-design.md).
//
// A GROUP names the people who settle a day nobody punched for, and the employees whose days they
// settle. The owner: «ومنها اقدر اختار مسئول مجموعة .. وبعدين اقدر افلتر على مجموعة موظفين .. يكونوا
// تحته لو مبصموش وملهومش موقف واضح … وممكن عادى يكون فى اكتر من مسئول لنفس المجموعة».
//
// Members are COMPUTED, never stored: the filter selects (AND across criteria, OR within one, as an
// announcement filter does), the include list adds, the exclude list removes, and only employees
// who have not exited count. A new hire who matches is a member from the next request.
import { z } from 'zod';
import { objectId } from '../common/index.js';
import { type LocalizedString } from '../common/localized.js';

/** How many officers one group may name, and how many people it may name one by one. */
export const STATUS_OFFICER_GROUP_LIMITS = {
  officers: 20,
  namedEmployees: 500,
  idsPerCriterion: 200,
} as const;

const idList = (max: number = STATUS_OFFICER_GROUP_LIMITS.idsPerCriterion) =>
  z
    .array(objectId())
    .max(max)
    .transform((ids) => [...new Set(ids.map((id) => id.toLowerCase()))]);

/**
 * Who the filter selects. Every criterion given must hold; within one, any value qualifies.
 *
 * A department or section id stands for the same COMPANY department or section in every branch —
 * the server widens it by the catalog (`expandOrgUnitSelection`), so a group made for «العمليات»
 * covers a branch that adds «العمليات» tomorrow.
 *
 * `managerIds` are USER ids: the direct manager an employee's file names (`employment.managerId`).
 *
 * AN EMPTY FILTER SELECTS NOBODY, not everybody. A company-wide group ticks every branch, which is
 * visible on the page; an empty filter quietly meaning "everyone" is not.
 */
export const StatusOfficerGroupFilterSchema = z
  .object({
    branchIds: idList().default([]),
    departmentIds: idList().default([]),
    sectionIds: idList().default([]),
    jobTitleIds: idList().default([]),
    managerIds: idList().default([]),
  })
  .strict();
export type StatusOfficerGroupFilter = z.infer<typeof StatusOfficerGroupFilterSchema>;

/** True when the filter names at least one criterion value. */
export const statusOfficerFilterHasCriteria = (filter: StatusOfficerGroupFilter): boolean =>
  filter.branchIds.length > 0 ||
  filter.departmentIds.length > 0 ||
  filter.sectionIds.length > 0 ||
  filter.jobTitleIds.length > 0 ||
  filter.managerIds.length > 0;

const groupShape = {
  name: z.string().trim().min(2).max(120),
  officerUserIds: idList(STATUS_OFFICER_GROUP_LIMITS.officers),
  filter: StatusOfficerGroupFilterSchema,
  includeEmployeeIds: idList(STATUS_OFFICER_GROUP_LIMITS.namedEmployees),
  excludeEmployeeIds: idList(STATUS_OFFICER_GROUP_LIMITS.namedEmployees),
  isActive: z.boolean(),
};

/** The rules every saved group keeps, whichever write produced it. */
const checkGroup = (
  group: {
    officerUserIds: string[];
    filter: StatusOfficerGroupFilter;
    includeEmployeeIds: string[];
  },
  ctx: z.RefinementCtx,
): void => {
  if (group.officerUserIds.length === 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['officerUserIds'],
      message: 'a group needs at least one officer',
    });
  }
  if (!statusOfficerFilterHasCriteria(group.filter) && group.includeEmployeeIds.length === 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['filter'],
      message: 'a group selects nobody: choose a criterion or name at least one employee',
    });
  }
};

export const CreateStatusOfficerGroupSchema = z
  .object({
    ...groupShape,
    includeEmployeeIds: groupShape.includeEmployeeIds.default([]),
    excludeEmployeeIds: groupShape.excludeEmployeeIds.default([]),
    isActive: groupShape.isActive.default(true),
  })
  .strict()
  .superRefine(checkGroup);
export type CreateStatusOfficerGroup = z.infer<typeof CreateStatusOfficerGroupSchema>;

/**
 * An edit sends the WHOLE group and the version it read. A group is small, and a partial patch of
 * two lists whose meaning depends on each other (include and exclude) is a way to save a group
 * nobody looked at.
 */
export const UpdateStatusOfficerGroupSchema = z
  .object({
    ...groupShape,
    version: z.number().int().min(0),
  })
  .strict()
  .superRefine(checkGroup);
export type UpdateStatusOfficerGroup = z.infer<typeof UpdateStatusOfficerGroupSchema>;

/** A draft, checked without saving: who it would select. Officers and name are not needed. */
export const PreviewStatusOfficerGroupSchema = z
  .object({
    filter: StatusOfficerGroupFilterSchema,
    includeEmployeeIds: groupShape.includeEmployeeIds.default([]),
    excludeEmployeeIds: groupShape.excludeEmployeeIds.default([]),
  })
  .strict();
export type PreviewStatusOfficerGroup = z.infer<typeof PreviewStatusOfficerGroupSchema>;

/** A person as the officer and manager pickers show them: a login, never an employee file. */
export interface StatusOfficerPersonDto {
  userId: string;
  name: LocalizedString;
  username: string | null;
  /** False for a login suspended since it was chosen — still shown, marked, until removed. */
  isActive: boolean;
}

/** An employee named on a group's include or exclude list. */
export interface StatusOfficerNamedEmployeeDto {
  id: string;
  code: string;
  name: LocalizedString;
}

export interface StatusOfficerGroupDto {
  id: string;
  name: string;
  officerUserIds: string[];
  /** The officers by name, resolved on read — whatever their status now. */
  officers: StatusOfficerPersonDto[];
  filter: StatusOfficerGroupFilter;
  includeEmployeeIds: string[];
  excludeEmployeeIds: string[];
  /** The named employees by name, resolved on read. */
  includeEmployees: StatusOfficerNamedEmployeeDto[];
  excludeEmployees: StatusOfficerNamedEmployeeDto[];
  /** The managers the filter names, by name, resolved on read. */
  managers: StatusOfficerPersonDto[];
  isActive: boolean;
  /** How many employees the group selects right now. */
  memberCount: number;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface StatusOfficerGroupPreviewDto {
  memberCount: number;
  /** The first members by code, for the editor to show who the draft selects. */
  sample: StatusOfficerNamedEmployeeDto[];
}

/** The settings tab's two searches: the logins (officers, managers) and the employees (include, exclude). */
export const ListStatusOfficerPeopleQuerySchema = z
  .object({
    search: z.string().trim().max(100).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();
export type ListStatusOfficerPeopleQuery = z.infer<typeof ListStatusOfficerPeopleQuerySchema>;
