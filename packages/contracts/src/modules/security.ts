// Security Administration — contracts (design docs/12-planning/security-module-design.md, SEC-1).
//
// SEC-1 ships ONE surface: «بيانات الموظف الرئيسية», the security department's read of an
// employee. It stores nothing. Every fact below is HR's, read through the platform directory
// seam, which is why there is no create/update schema here and no `SecurityEmployeeDoc`.
//
// The weapon column the owner's sheet shows («موقف السلاح») is deliberately ABSENT: it is answered
// by `security_weapon_licenses`, which SEC-3 introduces. A column that always says «—» is a column
// that teaches the reader to ignore it, so it arrives when it has an answer.
import { z } from 'zod';
import { PaginationQuerySchema, objectId } from '../common/index.js';
import type { EducationLevel, MilitaryStatus } from './hr-recruitment.js';

/**
 * Which employees the register lists. `all` is the default because the security file of somebody
 * who has LEFT is the one most often asked for — a licence issued in the company's name outlives
 * the employment that justified it.
 */
export const SECURITY_EMPLOYEE_STATUSES = ['employed', 'exited', 'all'] as const;
export const SecurityEmployeeStatusSchema = z.enum(SECURITY_EMPLOYEE_STATUSES);
export type SecurityEmployeeStatus = z.infer<typeof SecurityEmployeeStatusSchema>;

export const ListSecurityEmployeesQuerySchema = PaginationQuerySchema.extend({
  /** The code or the name, matched the way HR's own register matches them. */
  search: z.string().trim().max(100).optional(),
  status: SecurityEmployeeStatusSchema.default('all'),
  branchId: objectId().optional(),
  sortBy: z.enum(['name', 'code']).default('name'),
  sortDir: z.enum(['asc', 'desc']).default('asc'),
}).strict();
export type ListSecurityEmployeesQuery = z.infer<typeof ListSecurityEmployeesQuerySchema>;

export const SecurityEmployeeIdParamSchema = z.object({ employeeId: objectId() }).strict();

/**
 * One row of «بيانات الموظف الرئيسية».
 *
 * `nationalId` is MASKED unless the reader holds `securityEmployee.viewSensitive`
 * (Security Architecture §3). The flag travels with the row rather than being inferred by the
 * screen, because a screen that has to remember to ask is a screen one refactor away from
 * printing fourteen digits.
 */
export interface SecurityEmployeeDto {
  employeeId: string;
  /** كود الموظف */
  code: string;
  /** إسم الموظف */
  fullNameAr: string;
  /** HR's employment status — `exited` is what every security screen marks as «ترك الخدمة». */
  status: 'probation' | 'active' | 'onLeave' | 'suspended' | 'exited';
  branchId: string | null;
  departmentId: string | null;
  /** الوظيفة — by id; the NAME is the organization catalogue's. */
  jobTitleId: string | null;
  /** العنوان — as HR prints it: the official address first, the current one behind it. */
  address: string | null;
  /** الرقم القومى — masked (`298*******4567`) unless `nationalIdUnmasked` is true. */
  nationalId: string | null;
  /** True only when the reader holds `securityEmployee.viewSensitive` AND a value exists. */
  nationalIdUnmasked: boolean;
  /** تاريخ الميلاد — a Cairo calendar day, `YYYY-MM-DD`. */
  birthDate: string | null;
  /** المؤهل العلمى */
  educationLevel: EducationLevel | null;
  /** الموقف التجنيدى */
  militaryStatus: MilitaryStatus | null;
}
