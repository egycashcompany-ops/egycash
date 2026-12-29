// Status officers — «مسؤولو المواقف» (docs/12-planning/attendance-status-officers-design.md).
//
// A GROUP names the people who settle a day nobody punched for, and the employees whose days they
// settle. The owner: «ومنها اقدر اختار مسئول مجموعة .. وبعدين اقدر افلتر على مجموعة موظفين .. يكونوا
// تحته لو مبصموش وملهومش موقف واضح … وممكن عادى يكون فى اكتر من مسئول لنفس المجموعة».
//
// Members are COMPUTED, never stored: the filter selects (AND across criteria, OR within one, as an
// announcement filter does), the include list adds, the exclude list removes, and only employees
// who have not exited count. A new hire who matches is a member from the next request.
//
// SINCE P-ORG-4 a group is an EXCEPTION to the org chart (reporting-lines-design.md §4.7): the chart
// says who settles everybody else's days. A group names its officers by JOB TITLE («أنا عايز أحدد
// مسميات وظيفيه مش أشخاص»), whoever holds it; people named before stay until somebody removes them,
// and no new ones are added. It may also cover leave requests, instead of the manager.
//
// An OFFICER reads the unsettled days of their groups' members and records an outcome for one
// (design §4.3, §4.5) — the second half of this file.
import { z } from 'zod';
import {
  firstCheckedOption,
  integer,
  utf16Max,
  utf16Min,
  validBeforeTransform,
  zod3CoercedNumber,
  zod3Number,
} from '../common/zod-compat.js';
import {
  addDaysYmd,
  cairoWallClockInstant,
  cairoYmd,
  isYmd,
  listQuery,
  MAX_PAGE_SIZE,
  objectId,
  ymdOf,
} from '../common/index.js';
import { type LocalizedString } from '../common/localized.js';
import { type AttendanceDayStatus, type AttendanceDecisionDto } from './hr-attendance.js';

/** How many officers — job titles, and people — one group may name, and how many members one by one. */
export const STATUS_OFFICER_GROUP_LIMITS = {
  officers: 20,
  namedEmployees: 500,
  idsPerCriterion: 200,
} as const;

const idList = (max: number = STATUS_OFFICER_GROUP_LIMITS.idsPerCriterion) =>
  z
    .array(objectId())
    .max(max)
    .check(validBeforeTransform())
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
  name: z.string().trim().check(utf16Min(2)).check(utf16Max(120)),
  /**
   * The officers, as JOB TITLES: whoever holds one is an officer, from the day they hold it. For each
   * member they are the holders in the branch the member works in; with none there, all of them when
   * they work in one branch. Absent on an edit, the titles stay as they are.
   */
  officerJobTitleIds: idList(STATUS_OFFICER_GROUP_LIMITS.officers).optional(),
  /**
   * The people named as officers before groups named titles, as EMPLOYEES. A save may keep or remove
   * them and may not add one. Each acts through whichever login is linked to them, while it is active.
   */
  officerEmployeeIds: idList(STATUS_OFFICER_GROUP_LIMITS.officers).default([]),
  /**
   * «تشمل طلبات الإجازة»: the group's officers decide its members' leave instead of their manager.
   * Absent on an edit, it stays as it is; on a new group it is off.
   */
  coversLeave: z.boolean().optional(),
  filter: StatusOfficerGroupFilterSchema,
  includeEmployeeIds: idList(STATUS_OFFICER_GROUP_LIMITS.namedEmployees),
  excludeEmployeeIds: idList(STATUS_OFFICER_GROUP_LIMITS.namedEmployees),
  isActive: z.boolean(),
};

/** The rules every saved group keeps, whichever write produced it. */
const checkGroup = (
  group: {
    officerJobTitleIds?: string[] | undefined;
    officerEmployeeIds: string[];
    filter: StatusOfficerGroupFilter;
    includeEmployeeIds: string[];
  },
  ctx: z.RefinementCtx,
): void => {
  // Absent titles are an edit that leaves them alone: the server knows whether there are any.
  if (group.officerEmployeeIds.length === 0 && group.officerJobTitleIds?.length === 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['officerJobTitleIds'],
      message: 'a group needs at least one job title, or one of the people already named',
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
    officerJobTitleIds: idList(STATUS_OFFICER_GROUP_LIMITS.officers).default([]),
    coversLeave: z.boolean().default(false),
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
    version: zod3Number().check(integer()).min(0),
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

/**
 * A login as the managers picker shows it — the direct manager an employee's file names is a login
 * (`employment.managerId`), never an employee file.
 */
export interface StatusOfficerPersonDto {
  userId: string;
  name: LocalizedString;
  username: string | null;
  /**
   * The job title on the employee file the login is linked to, as the organization catalogue names
   * it — shown with the name («عايز أزود المسمي الوظيفى لكل أسم بيظهر»). Null when the login is
   * linked to no employee, the file holds no title, or the record is gone.
   */
  jobTitle: LocalizedString | null;
  /** False for a login suspended since it was chosen — still shown, marked, until removed. */
  isActive: boolean;
}

/**
 * An officer as the officers picker and a group show them: an EMPLOYEE, and whether they can act.
 */
export interface StatusOfficerOfficerDto {
  employeeId: string;
  code: string;
  name: LocalizedString;
  /**
   * The job title HR placed them in, as the organization catalogue names it — shown with the name
   * («عايز أزود المسمي الوظيفى لكل أسم بيظهر»). Null when none is on file, or the record is gone.
   */
  jobTitle: LocalizedString | null;
  /**
   * True while a login linked to the employee is active — how an officer signs in and settles days.
   * False with no login, one not yet activated, or one suspended: they stay on the group and act
   * once the account is active.
   */
  hasActiveAccount: boolean;
  /**
   * True while the employee is on probation, at work or on leave (§0). False once suspended or
   * gone: still shown, marked, until removed; such an officer settles nobody's days.
   */
  isServing: boolean;
}

/**
 * A job title as the officers picker and a group show it: who holds it now, and whether they can act.
 */
export interface StatusOfficerJobTitleDto {
  jobTitleId: string;
  name: LocalizedString;
  /** False for a title stopped since it was chosen: still shown, and its holders still act. */
  isActive: boolean;
  /** The employed people who hold it, in any branch. */
  holderCount: number;
  /** Those of them who can settle a day now: at work, with an active account. */
  ableCount: number;
  /** The first of them, those who can act first. */
  holders: StatusOfficerTitleHolderDto[];
}

export interface StatusOfficerTitleHolderDto {
  employeeId: string;
  name: LocalizedString;
  /** Where they work: the operating branch. */
  branch: LocalizedString | null;
  /** The two an officer needs, as `StatusOfficerOfficerDto` says them: without either, they settle nothing. */
  hasActiveAccount: boolean;
  isServing: boolean;
}

/** An employee named on a group's include or exclude list. */
export interface StatusOfficerNamedEmployeeDto {
  id: string;
  code: string;
  name: LocalizedString;
  /** The job title HR placed them in, as the catalogue names it; null when none is on file. */
  jobTitle: LocalizedString | null;
}

export interface StatusOfficerGroupDto {
  id: string;
  name: string;
  /** The officers, as the job titles named. */
  officerJobTitles: StatusOfficerJobTitleDto[];
  officerEmployeeIds: string[];
  /** The people named one by one, by name, resolved on read — whatever their status now. */
  officers: StatusOfficerOfficerDto[];
  /** «تشمل طلبات الإجازة»: they decide the members' leave too, instead of the manager. */
  coversLeave: boolean;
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
  /**
   * The group's unsettled days over the listing range up to yesterday, every member's included —
   * an officer's own too (§4.8). Null where it is not counted: on an inactive group, and in the
   * answer of a single read or a save, which do not pay for a range scan.
   */
  unsettledDayCount: number | null;
  /** How many members have no working hours today (E-6); null wherever `unsettledDayCount` is. */
  noWorkingHoursCount: number | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface StatusOfficerGroupPreviewDto {
  memberCount: number;
  /** The first members by code, for the editor to show who the draft selects. */
  sample: StatusOfficerNamedEmployeeDto[];
}

/**
 * A job employed people hold, and where: one row per branch, department, section and job title
 * found together on their files. Once branches are chosen, the group editor offers only the jobs
 * those branches have — the ones the structure places in their departments and sections, and the
 * ones somebody there holds (design §4.1).
 */
export interface StatusOfficerJobHoldingDto {
  branchId: string;
  departmentId: string | null;
  sectionId: string | null;
  jobTitleId: string;
}

/** The settings tab's two searches: the managers (logins) and the employees (include, exclude). */
export const ListStatusOfficerPeopleQuerySchema = z
  .object({
    search: z.string().trim().check(utf16Max(100)).optional(),
    page: zod3CoercedNumber().check(integer()).min(1).default(1),
    pageSize: zod3CoercedNumber().check(integer()).min(1).max(50).default(20),
  })
  .strict();
export type ListStatusOfficerPeopleQuery = z.infer<typeof ListStatusOfficerPeopleQuerySchema>;

// ── The officer's side (design §4.3, §4.5) ──────────────────────────────────────────────────────

/**
 * The first day the officer's page lists: the 1st of the previous Cairo month, for `todayYmd`, the
 * Cairo date of today ('2026-12-14' → '2026-11-01'). Long enough that a month closed late is still
 * in reach; short of payroll's earlier months, most of which are frozen anyway.
 */
export const statusOfficerListingFrom = (todayYmd: string): string => {
  if (!isYmd(todayYmd)) {
    throw new RangeError(`today must be a real 'YYYY-MM-DD' date, got '${todayYmd}'`);
  }
  const firstOfMonth = (ymd: string): string => `${ymd.slice(0, 8)}01`;
  // The day before this month's 1st is in the previous month, whatever its length or year.
  return firstOfMonth(addDaysYmd(firstOfMonth(todayYmd), -1));
};

/**
 * What an officer records for an unsettled day (D-SO-1): «حاضر», «غياب بدون إذن», «راحة», «بدل»,
 * «مأمورية», «إجازة» and «أخرى». All but «إجازة» are recorded as a decision; which decision type is
 * the server's business and never goes on the wire. «إجازة» (`leave`) is recorded as a leave request
 * the officer approves (§4.6). «أخرى» (`other`) is whatever none of the rest says, and its reason is
 * what says it (owner, 2026-12-29).
 */
export const STATUS_OFFICER_OUTCOMES = [
  'present',
  'absent',
  'rest',
  'substitute',
  'mission',
  'leave',
  'other',
] as const;
export const StatusOfficerOutcomeSchema = z.enum(STATUS_OFFICER_OUTCOMES);
export type StatusOfficerOutcome = z.infer<typeof StatusOfficerOutcomeSchema>;

/** The outcomes recorded as a decision: every one but «إجازة», which is recorded as a leave. */
export type StatusOfficerDecisionOutcome = Exclude<StatusOfficerOutcome, 'leave'>;

/**
 * The latest departure «حاضر» may record: 12:00 Cairo on the day after `workDate`. Null when either
 * day is not a 'YYYY-MM-DD' calendar date (a year before 100 or after 9999): the Cairo helpers throw
 * a RangeError there, and a refinement that throws answers a 500 instead of a 400.
 */
const latestDepartureOf = (workDate: Date): Date | null => {
  const day = ymdOf(workDate);
  if (!isYmd(day)) return null;
  const next = addDaysYmd(day, 1);
  return isYmd(next) ? cairoWallClockInstant(next, 12) : null;
};

/**
 * An officer's outcome for one employee-day. A REASON IS ALWAYS REQUIRED, as on every decision.
 *
 * The times belong to «حاضر» alone. The arrival falls on the work date's Cairo day; the departure
 * is optional, after the arrival, and no later than 12:00 on the next Cairo day — a night shift
 * ends the morning after, and nothing later can honestly belong to the same day. That bound is
 * this path's own: `CreateAttendanceDecisionSchema` is unchanged.
 *
 * `substituteFor` is the day a «بدل» replaces: required on `substitute`, refused on every other
 * outcome, and never the work date itself (E-7).
 *
 * `leaveTypeId` is the type of a «إجازة»: required on `leave`, refused on every other outcome. Which
 * types are offered, and that the day is inside the direct window (E-5), the server decides: both
 * depend on the employee, whom this body does not describe.
 */
export const RecordStatusOfficerOutcomeSchema = z
  .object({
    employeeId: objectId(),
    workDate: z.coerce.date(),
    outcome: StatusOfficerOutcomeSchema,
    inAt: z.coerce.date().optional(),
    outAt: z.coerce.date().optional(),
    // A date string or a Date, as on the manager's decision: coercing `null` or `0` would name
    // 1 January 1970, a replaced day nobody chose.
    substituteFor: z
      .union([z.string(), z.date()])
      .check(firstCheckedOption())
      .pipe(z.coerce.date())
      .optional(),
    leaveTypeId: objectId().optional(),
    reason: z.string().trim().check(utf16Min(3)).check(utf16Max(500)),
  })
  .strict()
  .refine((v) => isYmd(ymdOf(v.workDate)), {
    path: ['workDate'],
    message: 'the work date must be a calendar date between the years 100 and 9999',
  })
  .refine((v) => v.outcome === 'present' || (v.inAt === undefined && v.outAt === undefined), {
    path: ['inAt'],
    message: 'only «حاضر» records times — the other outcomes decide the day, not describe it',
  })
  .refine((v) => v.outcome !== 'present' || v.inAt !== undefined, {
    path: ['inAt'],
    message: 'an arrival time is required',
  })
  .refine((v) => v.inAt === undefined || cairoYmd(v.inAt) === ymdOf(v.workDate), {
    path: ['inAt'],
    message: 'the arrival must fall on the work date (Cairo time)',
  })
  .refine((v) => v.outAt === undefined || v.inAt === undefined || v.outAt > v.inAt, {
    path: ['outAt'],
    message: 'the departure must be after the arrival',
  })
  .refine(
    (v) => {
      if (v.outAt === undefined) return true;
      // No bound to hold it to: an impossible work date is refused above, and 9999-12-31 is a
      // future day, which the server refuses.
      const latest = latestDepartureOf(v.workDate);
      return latest === null || v.outAt <= latest;
    },
    {
      path: ['outAt'],
      message: 'the departure can be no later than 12:00 on the day after the work date',
    },
  )
  .refine((v) => v.outcome !== 'substitute' || v.substituteFor !== undefined, {
    path: ['substituteFor'],
    message: 'a substitute day names the day it replaces',
  })
  .refine((v) => v.outcome === 'substitute' || v.substituteFor === undefined, {
    path: ['substituteFor'],
    message: 'only a substitute day names a day it replaces',
  })
  .refine((v) => v.substituteFor === undefined || ymdOf(v.substituteFor) !== ymdOf(v.workDate), {
    path: ['substituteFor'],
    message: 'a day cannot stand in for itself',
  })
  .refine((v) => v.outcome !== 'leave' || v.leaveTypeId !== undefined, {
    path: ['leaveTypeId'],
    message: 'a leave names its type',
  })
  .refine((v) => v.outcome === 'leave' || v.leaveTypeId === undefined, {
    path: ['leaveTypeId'],
    message: 'only a leave names a leave type',
  });
export type RecordStatusOfficerOutcome = z.infer<typeof RecordStatusOfficerOutcomeSchema>;

/**
 * The officer's page. `from` and `to` are CLAMPED by the server to the listing range —
 * `statusOfficerListingFrom(today)` to today — never refused; `from` after `to` is an empty page.
 * `groupId` narrows to members of any of the groups named, each of which must be one of the
 * reader's own. No sort: the order is fixed, the newest date first, then the employee code.
 */
export const ListStatusOfficerDaysQuerySchema = z
  .object({
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    groupId: listQuery(objectId()),
    /** Name or code, matched the way the daily sheet matches them. */
    search: z.string().trim().min(1).check(utf16Max(100)).optional(),
    page: zod3CoercedNumber().check(integer()).min(1).default(1),
    pageSize: zod3CoercedNumber().check(integer()).min(1).max(MAX_PAGE_SIZE).default(25),
  })
  .strict();
export type ListStatusOfficerDaysQuery = z.infer<typeof ListStatusOfficerDaysQuerySchema>;

/**
 * The leave types the dialog may offer for one employee on one day (§4.3). The server answers an
 * empty list for a day outside the direct window (E-5), where «إجازة» is not offered.
 */
export const ListStatusOfficerLeaveTypesQuerySchema = z
  .object({
    date: z.coerce.date(),
  })
  .strict()
  .refine((v) => isYmd(ymdOf(v.date)), {
    path: ['date'],
    message: 'the date must be a calendar date between the years 100 and 9999',
  });
export type ListStatusOfficerLeaveTypesQuery = z.infer<
  typeof ListStatusOfficerLeaveTypesQuerySchema
>;

/**
 * A leave type the officer may record (E-9): active, drawing on a balance, not changing the
 * employee's status, needing no attachment and open to the employee's gender. The filtering is the
 * server's, so neither the employee's gender nor a balance figure goes on the wire.
 */
export interface StatusOfficerLeaveTypeDto {
  id: string;
  code: string;
  name: LocalizedString;
}

/** One of the reader's live, active groups, for the page's group filter. */
export interface StatusOfficerMyGroupDto {
  id: string;
  name: string;
  /** The members whose days are the reader's to settle: never their own. */
  memberCount: number;
}

/**
 * One unsettled day of a member (§4.3). It says who, where they sit, and what was expected of
 * them — never a punch, a balance or anything from the employee file (§6).
 */
export interface StatusOfficerDayDto {
  employeeId: string;
  employeeCode: string;
  /** The plain Arabic name the attendance screens show. */
  employeeName: string;
  employeeBranch: LocalizedString | null;
  employeeDepartment: LocalizedString | null;
  employeeSection: LocalizedString | null;
  employeeJobTitle: LocalizedString | null;
  /** 'YYYY-MM-DD'. */
  date: string;
  status: Extract<AttendanceDayStatus, 'noRecord' | 'absent'>;
  expectedStartAt: string | null;
  expectedEndAt: string | null;
  /**
   * The date is outside the direct window for the employee's branch, so an outcome recorded for
   * it waits for HR (`pendingHr`), as any decision on an older day does.
   */
  landsPendingHr: boolean;
  /**
   * The reader settles this employee's days as their manager on the org chart, not through a group: a
   * «إجازة» they record waits for HR's final approval.
   */
  leaveNeedsHr: boolean;
}

/**
 * What recording an outcome answers. For the decision outcomes, the decision it wrote; the
 * page tells «saved» from «sent to HR» by the decision's status.
 */
export interface StatusOfficerDecisionResultDto {
  outcome: StatusOfficerDecisionOutcome;
  decision: AttendanceDecisionDto;
}

/**
 * For «إجازة», the leave request it recorded. A group officer's is approved in the same call,
 * completed at once for a past day and tonight for today, and stands as any approved past-day leave
 * does (E-8). A manager's waits for HR (`awaitsHr`), and the day leaves the page meanwhile.
 */
export interface StatusOfficerLeaveResultDto {
  outcome: 'leave';
  leaveRequestId: string;
  awaitsHr: boolean;
}
export type StatusOfficerOutcomeResultDto =
  StatusOfficerDecisionResultDto | StatusOfficerLeaveResultDto;
