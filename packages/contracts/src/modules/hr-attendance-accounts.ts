// HR / Attendance — «الحسابات والبصمة»: who has a login, who activated it, and who punched.
//
// The owner, 2026-12-24: «عايز شاشة للـ HR تظهر فيها مين عمل حساب ولسه مفعلش ومين عمل وفعل وكام واحد
// بصم وكام واحد مبصمش / وبيانات الحسابات دي بدون أى Action عليهم». So it only reads: no request
// here changes an account or a punch, and no field carries a password, a token or a link.
//
// And on 2026-12-28: «عايزك تزود الناس اللى معملتش ومفعلتش». So everybody employed is here, and
// `EmployeeAccountState` (`hr-employee.ts`, which the employees list prints too) says who has none.
import { z } from 'zod';
import { utf16Max } from '../common/zod-compat.js';
import {
  listQuery,
  objectId,
  PaginationQuerySchema,
  type LocalizedString,
  type PageMeta,
} from '../common/index.js';
import { type AttendancePunchSource } from './hr-attendance.js';
import { EmployeeAccountStateSchema, type EmployeeAccountDto } from './hr-employee.js';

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

/** One employee and their login: without one, `state` says so and what is about it is null. */
export interface EmployeeAccountRowDto extends EmployeeAccountDto {
  employeeId: string;
  code: string;
  name: { ar: string; en: string | null };
  photoFileId: string | null;
  branch: LocalizedString | null;
  department: LocalizedString | null;
  jobTitle: LocalizedString | null;
  username: string | null;
  phone: string | null;
  createdAt: string | null;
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
  /**
   * Over everybody the branch and the search match, whatever `account` and `punch` ask for.
   * `accounts` is `notActivated` and `activated` together; with `noAccount` it is everybody.
   */
  totals: {
    accounts: number;
    notActivated: number;
    activated: number;
    noAccount: number;
    punched: number;
    notPunched: number;
  };
  rows: EmployeeAccountRowDto[];
  meta: PageMeta;
}
