// The HR manager's home page, `/hr-dashboard` (docs/12-planning/hr-dashboard.md): what the HR lists
// already show their reader, counted. Nothing here names a figure its reader could not open.
//
// One answer per grant, never one for the page: a panel whose key the reader does not hold is not
// asked for, and a panel that fails says so without taking the others with it.
import { z } from 'zod';
import { listQuery, objectId, type LocalizedString } from '../common/index.js';
import { type AttendanceDayStatus } from './hr-attendance.js';
import {
  EMPLOYEE_EXIT_TYPES,
  type EmployeeAttentionFilter,
  type EmployeeExitType,
  type EmployeeServiceBand,
} from './hr-employee.js';
import { type EmployeeActionType } from './hr-employee-actions.js';
import { type StageCountDto } from './hr-recruitment-workflow.js';

/** One department, sent as every branch copy of it — the same ids the employees list is asked for. */
export const HrDashboardQuerySchema = z
  .object({ departmentId: listQuery(objectId(), 500) })
  .strict();
export type HrDashboardQuery = z.infer<typeof HrDashboardQuerySchema>;

/** How many movements the page lists. */
export const HR_DASHBOARD_MOVES = 6;

/** What the page lists as a movement: who came, who moved, who left, and who was confirmed. */
export const HR_DASHBOARD_MOVE_TYPES = [
  'hire',
  'rehire',
  'transfer',
  'probationConfirm',
  // Ends the employment, as a termination.
  'probationFail',
  ...EMPLOYEE_EXIT_TYPES,
] as const satisfies readonly EmployeeActionType[];
export type HrDashboardMoveType = (typeof HR_DASHBOARD_MOVE_TYPES)[number];

/**
 * How a day's statuses fall into the page's four parts, every status in one. The figures are counted
 * by it and the daily sheet is opened by it, so a figure and its list are the same people. `came` and
 * «due» are the company-wide screens' own (`attendanceByBranch`), and so is the rate.
 */
export const HR_DAY_PARTS = {
  came: ['present', 'checkedIn', 'checkedOut', 'late', 'earlyLeave', 'lateAndEarly', 'mission'],
  notCome: ['pending', 'absent', 'noRecord', 'incomplete'],
  off: ['weekend', 'holiday', 'dayOff', 'substituteDay', 'onLeave', 'other'],
  noSchedule: ['noSchedule'],
} as const satisfies Record<string, readonly AttendanceDayStatus[]>;
export type HrDayPart = keyof typeof HR_DAY_PARTS;

/** The Cairo days a period covers, both included ('YYYY-MM-DD'): what the lists are opened with. */
export interface HrDashboardPeriodDto {
  from: string;
  to: string;
}

/**
 * One branch's day. Everybody on its sheet is in exactly one of `came`, `notCome`, `unregistered`,
 * `off` and `noSchedule`; `late` is some of those who came and `onLeave` some of those off.
 */
export interface HrDashboardDayDto {
  /** They checked in, or were on a mission. */
  came: number;
  late: number;
  /** Due today, have a way to check in, and have not. */
  notCome: number;
  /** Due today and have not come, with no fingerprint on a machine and no phone registered. */
  unregistered: number;
  /** A day off, a holiday, a leave. */
  off: number;
  onLeave: number;
  /** Nobody gave them hours: neither due nor off. Only while working times are in force. */
  noSchedule: number;
}

export interface HrDashboardBranchDayDto extends HrDashboardDayDto {
  branchId: string;
  name: LocalizedString | null;
}

export interface HrDashboardTodayDto {
  /** The Cairo day, 'YYYY-MM-DD'. */
  date: string;
  asOf: string;
  /** Somebody's working day has not started or ended yet, so whoever has not come still may. */
  stillExpected: boolean;
  /** Hours are in force, so somebody can be late. */
  measured: boolean;
  total: HrDashboardDayDto;
  branches: HrDashboardBranchDayDto[];
}

export interface HrDashboardBranchPeopleDto {
  branchId: string;
  name: LocalizedString | null;
  employees: number;
  hired: number;
  left: number;
}

export interface HrDashboardPeopleDto {
  /** This month so far: what `hired` and `left` cover. */
  month: HrDashboardPeriodDto;
  employees: number;
  hired: number;
  left: number;
  branches: HrDashboardBranchPeopleDto[];
  attention: Record<EmployeeAttentionFilter, number>;
}

export interface HrDashboardMonthDto {
  /** 'YYYY-MM'. */
  month: string;
  hired: number;
  left: number;
}

export interface HrDashboardTurnoverDto {
  /** The twelve calendar months ending with this one, up to today. */
  period: HrDashboardPeriodDto;
  months: HrDashboardMonthDto[];
  /** People, each once: somebody hired twice in the period is one person here and two in `months`. */
  hired: number;
  left: number;
  employees: number;
  reasons: { type: EmployeeExitType; people: number }[];
  service: { band: EmployeeServiceBand; people: number }[];
  /** Every department with somebody in it or gone from it, per branch copy. */
  departments: { departmentId: string; employees: number; left: number }[];
}

export const HR_DASHBOARD_WAITING = [
  'leaveRequests',
  'jobOffers',
  'regularizations',
  'employeeLoans',
  'jobRequisitions',
] as const;
export type HrDashboardWaitingKey = (typeof HR_DASHBOARD_WAITING)[number];

export interface HrDashboardWaitingRowDto {
  key: HrDashboardWaitingKey;
  count: number;
  /** When the one waiting longest was filed; null when nobody waits. */
  oldestAt: string | null;
}

/** Only the queues the reader may decide or read: a row left out is one they have no part in. */
export interface HrDashboardWaitingDto {
  rows: HrDashboardWaitingRowDto[];
}

export interface HrDashboardStageDto extends Pick<
  StageCountDto,
  'key' | 'kind' | 'refId' | 'name' | 'route' | 'count'
> {
  oldestAt: string | null;
}

export interface HrDashboardRecruitmentDto {
  month: HrDashboardPeriodDto;
  stages: HrDashboardStageDto[];
  /** Null when the reader may not list applicants. */
  newApplicants: number | null;
}

export interface HrDashboardMoveDto {
  id: string;
  type: HrDashboardMoveType;
  employeeId: string;
  code: string;
  fullNameAr: string;
  /** The day it took effect. */
  date: string;
  jobTitle: LocalizedString | null;
  /** The branch they are in now. */
  branch: LocalizedString | null;
  /** A transfer's own words: the branch, or else the department, they left and the one they went to. */
  moved: { from: LocalizedString | null; to: LocalizedString | null } | null;
}

/** Ids on the machines that no employee is linked to, as the devices page lists them. */
export interface HrDashboardUnknownFingerprintsDto {
  count: number;
}
