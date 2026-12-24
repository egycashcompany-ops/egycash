// HR / Attendance — «الحسابات والبصمة»: the employees' logins, and who punched.
//
// The owner, 2026-12-24: «عايز شاشة للـ HR تظهر فيها مين عمل حساب ولسه مفعلش ومين عمل وفعل وكام واحد
// بصم وكام واحد مبصمش / وبيانات الحسابات دي بدون أى Action عليهم». So it only reads: no request
// here changes an account or a punch, and no field carries a password, a token or a link.
import { z } from 'zod';
import { utf16Max } from '../common/zod-compat.js';
import {
  listQuery,
  objectId,
  PaginationQuerySchema,
  type LocalizedString,
  type PageMeta,
} from '../common/index.js';
import { type AccountStatus } from '../platform/users.js';
import { type AttendancePunchSource } from './hr-attendance.js';

/**
 * `activated`    — the person chose a password from the activation link, so the login works.
 * `notActivated` — the login exists and has no password yet, or HR reset it and it waits for one.
 */
export const EMPLOYEE_ACCOUNT_STATES = ['notActivated', 'activated'] as const;
export const EmployeeAccountStateSchema = z.enum(EMPLOYEE_ACCOUNT_STATES);
export type EmployeeAccountState = z.infer<typeof EmployeeAccountStateSchema>;

/** Whether the person punched, themselves, on the day shown. */
export const EMPLOYEE_ACCOUNT_PUNCHES = ['punched', 'notPunched'] as const;
export const EmployeeAccountPunchSchema = z.enum(EMPLOYEE_ACCOUNT_PUNCHES);
export type EmployeeAccountPunch = z.infer<typeof EmployeeAccountPunchSchema>;

/**
 * A punch the person made: at the fingerprint device, on the phone, or on the web. A time HR typed
 * in and an approved correction are somebody else's word for it, so they do not count as «بصم».
 */
export const OWN_PUNCH_SOURCES = [
  'mobile',
  'device',
  'web',
] as const satisfies readonly AttendancePunchSource[];
export type OwnPunchSource = (typeof OWN_PUNCH_SOURCES)[number];

export const EMPLOYEE_ACCOUNT_SORTS = [
  'employee',
  'createdAt',
  'activatedAt',
  'lastLoginAt',
  'punchedAt',
] as const;
export const EmployeeAccountSortSchema = z.enum(EMPLOYEE_ACCOUNT_SORTS);
export type EmployeeAccountSort = z.infer<typeof EmployeeAccountSortSchema>;

/** `GET /hr/attendance/accounts` — the day defaults to today in Cairo, the newest account first. */
export const ListEmployeeAccountsQuerySchema = PaginationQuerySchema.extend({
  sortBy: EmployeeAccountSortSchema.default('createdAt'),
  day: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'a day as YYYY-MM-DD')
    .optional(),
  account: EmployeeAccountStateSchema.optional(),
  punch: EmployeeAccountPunchSchema.optional(),
  branchId: listQuery(objectId()),
  /** Name or code, matched the way the employee directory matches them. */
  search: z.string().trim().min(1).check(utf16Max(100)).optional(),
}).strict();
export type ListEmployeeAccountsQuery = z.infer<typeof ListEmployeeAccountsQuerySchema>;

export interface EmployeeAccountPunchesDto {
  /** How many times, before a second press is folded into the first. */
  count: number;
  firstAt: string;
  lastAt: string;
  /** Where from, each once, in the order of `OWN_PUNCH_SOURCES`. */
  sources: OwnPunchSource[];
}

export interface EmployeeAccountRowDto {
  employeeId: string;
  code: string;
  name: { ar: string; en: string | null };
  photoFileId: string | null;
  branch: LocalizedString | null;
  department: LocalizedString | null;
  jobTitle: LocalizedString | null;
  username: string | null;
  phone: string | null;
  state: EmployeeAccountState;
  /** Can they sign in now, and if not, why (`userService.accountStatusOf`). */
  accountStatus: AccountStatus;
  createdAt: string;
  /** Null while the login waits for a password, and on one activated before the date was kept. */
  activatedAt: string | null;
  lastLoginAt: string | null;
  /** The person's own punches on the day shown; null when there are none. */
  punches: EmployeeAccountPunchesDto | null;
}

export interface EmployeeAccountsDto {
  /** The day the punches are of, `YYYY-MM-DD` in Cairo. */
  day: string;
  today: boolean;
  /** Over everybody the branch and the search match, whatever `account` and `punch` ask for. */
  totals: {
    accounts: number;
    notActivated: number;
    activated: number;
    punched: number;
    notPunched: number;
  };
  rows: EmployeeAccountRowDto[];
  meta: PageMeta;
}
