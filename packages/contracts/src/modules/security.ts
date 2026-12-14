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
import { utf16Max } from '../common/zod-compat.js';
import { PaginationQuerySchema, isYmd, listQuery, objectId } from '../common/index.js';
import {
  EducationLevelSchema,
  MilitaryStatusSchema,
  type EducationLevel,
  type MilitaryStatus,
} from './hr-recruitment.js';

/**
 * Which employees the register lists. `all` is the default because the security file of somebody
 * who has LEFT is the one most often asked for — a licence issued in the company's name outlives
 * the employment that justified it.
 */
export const SECURITY_EMPLOYEE_STATUSES = ['employed', 'exited', 'all'] as const;
export const SecurityEmployeeStatusSchema = z.enum(SECURITY_EMPLOYEE_STATUSES);
export type SecurityEmployeeStatus = z.infer<typeof SecurityEmployeeStatusSchema>;

/**
 * EVERY PLACEMENT AND IDENTITY FILTER IS A LIST, and the picks of one are ORed («المهندسين أو
 * طنطا») while the filters themselves are ANDed. The same shape HR's own register took — one
 * value still parses as a one-item list, so a link written before this keeps working.
 *
 * `status` is the ODD ONE OUT and stays a single value: it is three choices, one of which
 * («الجميع») already means every state, so a list of three ticks would offer the reader a way of
 * asking the same question twice.
 *
 * The national ID is deliberately NOT searchable. It is masked on this screen for everybody
 * without `securityEmployee.viewSensitive` (Security Architecture §3), and a search that matched
 * it would let a reader confirm a person's digits by trying prefixes — which is the whole value of
 * the mask, given away by a filter.
 */
/** A Cairo calendar day as the screen's date box sends it. Local, as every other module's is. */
const ymd = z.string().refine(isYmd, { message: "must be a real 'YYYY-MM-DD' date" });

export const ListSecurityEmployeesQuerySchema = PaginationQuerySchema.extend({
  /** The code or the name, matched the way HR's own register matches them. Never the national ID. */
  search: z.string().trim().check(utf16Max(100)).optional(),
  status: SecurityEmployeeStatusSchema.default('all'),
  branchId: listQuery(objectId()),
  /**
   * A company department is one record PER BRANCH, so «الصراف الآلى» company-wide is seven ids:
   * the screen folds them to one name and sends every copy. Hence the 500 cap rather than the
   * default 50 — the same reasoning, and the same number, as HR's register.
   */
  departmentId: listQuery(objectId(), 500),
  jobTitleId: listQuery(objectId()),
  educationLevel: listQuery(EducationLevelSchema),
  militaryStatus: listQuery(MilitaryStatusSchema),
  /**
   * «تاريخ التعيين من / إلى» (the owner, 2026-12-08) — a RANGE, not a list, because that is the
   * question: everybody hired in a span. BOTH BOUNDS ARE INCLUSIVE, and either may stand alone —
   * `hiredFrom` on its own is «from this day onwards», `hiredTo` on its own «up to this day».
   *
   * Named for what they bound rather than the bare `from`/`to` a register with one date uses: this
   * row also carries a birth date, and the next reader who wants to bound THAT must not find the
   * obvious name already taken by a different question.
   */
  hiredFrom: ymd.optional(),
  hiredTo: ymd.optional(),
  sortBy: z.enum(['name', 'code']).default('name'),
  sortDir: z.enum(['asc', 'desc']).default('asc'),
}).strict();
export type ListSecurityEmployeesQuery = z.infer<typeof ListSecurityEmployeesQuerySchema>;

/**
 * What each filter may be set to — ONLY the values the register actually holds.
 *
 * «على حسب بياناته اللي موجودة في الجدول» (the owner, 2026-12-08): a filter that offers a
 * qualification nobody on the register has, or a branch with no people in it, is a filter whose
 * every other pick returns an empty table — and the reader learns to distrust it rather than to
 * read it. So the lists are derived from the people in view, under the reader's own scope: a
 * branch manager is not offered another branch's departments.
 *
 * IDS, NOT NAMES. The screen already loads the organization's own catalogues to print these
 * columns, so it has the names; sending them again would be the same words twice on the wire, and
 * two places for them to disagree.
 */
export interface SecurityEmployeeFilterOptionsDto {
  branchIds: string[];
  /** Every branch copy present. The screen folds them to one name per company department. */
  departmentIds: string[];
  jobTitleIds: string[];
  educationLevels: EducationLevel[];
  militaryStatuses: MilitaryStatus[];
}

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
  /**
   * تاريخ التعيين — the CURRENT employment's start, as HR stores it: the open period for somebody
   * serving, the last one for somebody who left. A calendar day, `YYYY-MM-DD`.
   *
   * THE SAME DAY THE FILTER BOUNDS. The register prints this value and `hiredFrom`/`hiredTo`
   * compare against the field it is read from, so a row the reader can see at the edge of their
   * range is a row the range returns — a filter whose arithmetic disagreed with the column beside
   * it would look broken to the one person able to check it by eye.
   */
  hiredAt: string | null;
}
