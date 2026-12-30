// HR / Employee Management — the employee registry. Originally Stage 5 of the recruitment
// workflow (an applicant whose Job Offer was Accepted becomes an Employee), now the system of
// record for the whole post-hire lifecycle per the frozen design
// (docs/12-planning/employee-module-design.md): probation-first entry, a single `exited`
// terminal status with typed exits, personal data owned by the employee after a one-time copy
// from the applicant, employment periods that survive rehires on the SAME employee number, and
// the Personnel Actions engine (see hr-employee-actions.ts) as the only writer of employment
// facts. Recruitment references stay preserved for pipeline hires and are null for direct
// registrations (go-live workforce onboarding).
import { z } from 'zod';
import {
  integer,
  partialKeepAbsent,
  utf16Max,
  utf16Min,
  zod3Number,
} from '../common/zod-compat.js';
import {
  type CompensationEffectsDto,
  type PayrollAdjustmentKind,
  type PayrollAdjustmentStatus,
} from './hr-payroll.js';
import {
  asciiDigits,
  booleanQuery,
  objectId,
  AddressSchema,
  LocaleSchema,
  LocalizedStringSchema,
  type LocalizedString,
  PaginationQuerySchema,
  PhoneNumberSchema,
  type Address,
  listQuery,
  arabicName,
} from '../common/index.js';
import { isYmd } from '../common/cairo-date.js';
import { type EmployeeReportingDto } from './hr-reporting-lines.js';
import { UsernameSchema, type AccountStatus, type UserDto } from '../platform/users.js';
import { type CredentialsDeliveryResultDto } from '../platform/auth.js';
import {
  AllowanceSchema,
  EmploymentTypeSchema,
  MoneySchema,
  type EmploymentType,
  type OfferAllowanceDto,
} from './hr-job-offer.js';
import {
  ContactInputSchema,
  DrivingLicenseSchema,
  EducationSchema,
  ExperienceEntrySchema,
  IdentityInputSchema,
  MilitaryServiceSchema,
  ReferenceSchema,
  type ApplicantChannelContact,
  type EducationLevel,
  type Gender,
  type MaritalStatus,
  type MilitaryStatus,
} from './hr-recruitment.js';

// ── Closed vocabularies ─────────────────────────────────────────────────────

/**
 * Employee lifecycle status. Every new hire starts in `probation` (D1; 0 probation months
 * skips straight to `active`). `exited` is the SINGLE terminal status — the exit *type*
 * (resignation, termination, …) is data on the exit record, not a status. `exited → probation`
 * happens only through a Rehire action, which reopens the SAME employee (same number, same file).
 */
export const EMPLOYEE_STATUSES = ['probation', 'active', 'onLeave', 'suspended', 'exited'] as const;
export const EmployeeStatusSchema = z.enum(EMPLOYEE_STATUSES);
export type EmployeeStatus = z.infer<typeof EmployeeStatusSchema>;

/** How an employment ended. Retirement is an exit type only (D5 — no age automation yet). */
export const EMPLOYEE_EXIT_TYPES = [
  'resignation',
  'termination',
  'endOfContract',
  'retirement',
  'death',
] as const;
export const EmployeeExitTypeSchema = z.enum(EMPLOYEE_EXIT_TYPES);
export type EmployeeExitType = z.infer<typeof EmployeeExitTypeSchema>;

/**
 * How the employee entered the registry. Recruitment refs are null for `direct` and `external`.
 *
 * `external` is a person the company did NOT hire — «موظفين خارجيين .. يعني تعيين خارجى». They are
 * in the registry for one reason: the company hands them things (IT custody above all), and
 * everything that hands a person something names an employee. So they carry a name, a branch, a
 * department, a job title and a code, and nothing else: no national ID, no salary, no login.
 *
 * THEY ARE NOT PAID. Anything that pays, or counts, the workforce must exclude them by this field
 * — the payslip run does (see `payslip.service.ts`). A new batch that walks every employee has to
 * decide the same question.
 */
export const EMPLOYEE_ORIGINS = ['recruitment', 'direct', 'external'] as const;
export const EmployeeOriginSchema = z.enum(EMPLOYEE_ORIGINS);
export type EmployeeOrigin = z.infer<typeof EmployeeOriginSchema>;

/**
 * Allowed employee status transitions — the single source of truth shared by the API (which
 * enforces them) and the web (which offers only the valid actions). A transition to the same
 * status is never allowed (guarded separately). Leaving `onLeave`/`suspended` returns to the
 * employee's BASE status (see {@link employeeBaseStatus}) — the table lists both candidates;
 * the service picks the base. `exited → probation` is reachable through Rehire ONLY.
 */
export const EMPLOYEE_STATUS_TRANSITIONS = {
  probation: ['active', 'onLeave', 'suspended', 'exited'],
  active: ['onLeave', 'suspended', 'exited'],
  onLeave: ['probation', 'active', 'suspended', 'exited'],
  suspended: ['probation', 'active', 'exited'],
  exited: ['probation'],
} as const satisfies Record<EmployeeStatus, readonly EmployeeStatus[]>;

/** True when `to` is a legal next status for an employee currently in `from`. */
export const canTransitionEmployeeStatus = (from: EmployeeStatus, to: EmployeeStatus): boolean =>
  from !== to && (EMPLOYEE_STATUS_TRANSITIONS[from] as readonly EmployeeStatus[]).includes(to);

/**
 * The status an employee returns to when leaving `onLeave`/`suspended`: `probation` while
 * their probation was never confirmed (and did not fail), else `active` — a suspension during
 * probation must never skip probation (frozen design F4).
 */
export const employeeBaseStatus = (
  probation: { confirmedAt: string | Date | null; failed: boolean } | null,
): 'probation' | 'active' =>
  probation !== null && probation.confirmedAt === null && !probation.failed
    ? 'probation'
    : 'active';

/** Statuses that count as "employed" (the Employees list default view). */
export const EMPLOYED_STATUSES: readonly EmployeeStatus[] = [
  'probation',
  'active',
  'onLeave',
  'suspended',
];

/**
 * Statuses of somebody SERVING: at work, on probation, or on leave from work. Unlike "employed", not
 * suspended: a suspension may keep the login, and the person decides nothing for others meanwhile.
 */
export const SERVING_STATUSES: readonly EmployeeStatus[] = ['probation', 'active', 'onLeave'];

// ── Personal data (owned by the employee AFTER hire) ────────────────────────
// Copied ONCE from the applicant at hire (snapshot-then-own — the applicant record stays
// immutable pre-hire history), or supplied directly for direct registrations. The building
// blocks are the applicant's own schemas — one shape, no drift.

export const EmployeePersonalSchema = z
  .object({
    identity: IdentityInputSchema,
    contact: ContactInputSchema,
    officialAddress: AddressSchema.optional(),
    currentAddress: AddressSchema.optional(),
    military: MilitaryServiceSchema.optional(),
    education: EducationSchema.optional(),
    experience: z.array(ExperienceEntrySchema).max(30).default([]),
    drivingLicenses: z.array(DrivingLicenseSchema).max(10).default([]),
    certifications: z
      .array(z.string().check(utf16Max(200)))
      .max(50)
      .default([]),
    references: z.array(ReferenceSchema).max(20).default([]),
  })
  .strict();
export type EmployeePersonal = z.infer<typeof EmployeePersonalSchema>;

/**
 * Post-hire personal-data edits (audited field-by-field; NOT a personnel action — frozen
 * design I4). Groups are replaced whole when present; identity/contact accept partial sets.
 */
export const UpdateEmployeePersonalSchema = z
  .object({
    identity: partialKeepAbsent(IdentityInputSchema).optional(),
    contact: ContactInputSchema.partial().optional(),
    officialAddress: AddressSchema.nullish(),
    currentAddress: AddressSchema.nullish(),
    military: MilitaryServiceSchema.nullish(),
    education: EducationSchema.nullish(),
    experience: z.array(ExperienceEntrySchema).max(30).optional(),
    drivingLicenses: z.array(DrivingLicenseSchema).max(10).optional(),
    certifications: z
      .array(z.string().check(utf16Max(200)))
      .max(50)
      .optional(),
    references: z.array(ReferenceSchema).max(20).optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateEmployeePersonal = z.infer<typeof UpdateEmployeePersonalSchema>;

// ── Social insurance (التأمينات الاجتماعية) ─────────────────────────────────
//
// The employee's file with the national social-insurance authority. It is deliberately NOT part of
// `employment`, and the wages here are deliberately NOT `employment.salary`.
//
// WHY THAT SEPARATION IS THE WHOLE POINT. `اجر الاشتراك` and `الاجر الأساسي` are STATUTORY BRACKET
// FIGURES — the workforce this was built for shows six distinct values of `الاجر الأساسي` across
// all its employees. They are what contributions are computed on,
// not what anybody is paid. Writing them into `salary` would state a false fact about somebody's
// pay in the field payroll reads, so the two never touch.

/** Whether the employee is registered with the insurance authority (`الحالة التأمينية`). */
export const INSURANCE_STATUSES = ['insured', 'notInsured'] as const;
export const InsuranceStatusSchema = z.enum(INSURANCE_STATUSES);
export type InsuranceStatus = z.infer<typeof InsuranceStatusSchema>;

/**
 * A wage figure on the insurance file. Non-negative, and capped well above any real bracket so a
 * mistyped figure is rejected rather than stored.
 */
const insuranceWage = zod3Number().nonnegative().max(10_000_000);

export const EmployeeInsuranceSchema = z
  .object({
    /** `الرقم التاميني` — the authority's own number for this person. */
    insuranceNumber: z.string().trim().min(1).check(utf16Max(32)).nullish(),
    /** `المهنة` — the occupation AS FILED, which is not always the ECMS job title. */
    occupation: z.string().trim().min(1).check(utf16Max(120)).nullish(),
    /** `كود المهنة` — the authority's occupation code, e.g. `110510`. */
    occupationCode: z.string().trim().min(1).check(utf16Max(32)).nullish(),
    /** `الاجر الشامل`. */
    grossWage: insuranceWage.nullish(),
    /** `اجر الاشتراك` — the wage contributions are computed on. */
    contributionWage: insuranceWage.nullish(),
    /** `الاجر الأساسي` — a statutory bracket, NOT the employee's basic pay. */
    basicWage: insuranceWage.nullish(),
    /**
     * `حصة الشركة` / `حصة العامل`. Stored AS FILED rather than computed, even though they are
     * ordinarily `contributionWage × 0.1875` and `× 0.11`: in the go-live data three rows disagree
     * with the formula, and those three are data the company filed. A computed field would erase
     * the discrepancy instead of surfacing it.
     */
    employerShare: insuranceWage.nullish(),
    employeeShare: insuranceWage.nullish(),
    status: InsuranceStatusSchema.nullish(),
  })
  .strict();
export type EmployeeInsurance = z.infer<typeof EmployeeInsuranceSchema>;

/**
 * Changing an Employee Code BY HAND — «عايزك تعمل إمكانية تغيير كود الموظف».
 *
 * ADR-017 freezes the code against the SYSTEM: a transfer or a rehire never re-derives it, because
 * a code rewritten as a side effect renames somebody silently. This is the other thing — a person
 * holding `employee.changeCode`, typing the new code, and saying why. Nothing composes it; nothing
 * changes it on the way past.
 *
 * The shape is the company's own: a 3-digit branch prefix and at least four digits of number, all
 * digits — `9910004`. Anything else would be refused by the roster import the next time the file
 * is uploaded, so it is refused here first.
 */
export const EMPLOYEE_CODE_PATTERN = /^\d{3}\d{4,9}$/;

/**
 * An EXTERNAL person's code — «زود فى الموظف الخارجى دا كود .. واسمح ان الكود يتكتب فيه حروف
 * انجليزي». Latin letters, digits and a hyphen; 2 to 20 characters.
 *
 * It is a SEPARATE pattern on purpose, and `EMPLOYEE_CODE_PATTERN` is untouched. An employee's code
 * is `<branch prefix><employee number>` and the system reads both halves out of it: the prefix
 * names the hiring branch, and the digits after it ARE the global employee number, which is why
 * `employeeCodeSerial` can turn a code back into a number and the counter can be raised past a
 * typed one. Letting a letter into that shape would make both meaningless — `Number('EX01')` is
 * `NaN` — and would do it to all 2,699 real codes, not just to external people.
 *
 * So an external code is just a NAME, unique among employees and nothing more. The person draws
 * NO number from the company's counter: their `employeeNumber` is the code itself. A drawn number
 * was never shown, yet it held the company code with that number — «99200042 … مسجَّل بالفعل
 * للموظف C2». Nothing reads a branch or a number out of an external code, and nothing should:
 * `findHighestNumberedCode` and `findHoldingNumber` skip external people by `origin` — an
 * all-digit external code included — so `EX-2900` neither reaches the hint the ordinary
 * registration screen shows nor holds employee number 2900.
 */
export const EXTERNAL_EMPLOYEE_CODE_PATTERN = /^[A-Za-z0-9-]{2,20}$/;

/** The branch part of a code: its first three digits (`9972862` → `997`). */
export const employeeCodeBranchPrefix = (code: string): string => code.slice(0, 3);

/**
 * The employee's NUMBER inside a code, as a number: everything after the branch prefix
 * (`9972862` → 2862). Two codes with the same number are the same employee number whatever branch
 * prefix they wear — «مينفعش أكتب نفس الكود حتى لو لفرع تاني».
 */
export const employeeCodeSerial = (code: string): number => Number(code.slice(3));

/** A code with its branch hidden, the way the register screen states the last one: `xxx2862`. */
export const maskEmployeeCodeBranch = (code: string): string => `xxx${code.slice(3)}`;

/** The parts of the shortest employee code (`EMPLOYEE_CODE_PATTERN`). */
const BRANCH_DIGITS = 3;
const NUMBER_DIGITS = 4;

/**
 * What a person TYPED for their employee code, read the way they know it. When the whole staff
 * activated their accounts (2026-12-22), one in three was refused first, mostly over how the code
 * was written.
 *
 * - A whole `code`. Any keyboard's digits count, and what is written between them does not:
 *   «٠١٠٢٨١٥» and `01-02815` are `0102815`. Five or six digits are a code that lost its leading
 *   zeros, which is how a fingerprint machine shows it: `102815` is `0102815`.
 * - Only the `number`, when there are four digits or fewer: `2815`, without the branch in front. No
 *   two employees share one (`employeeCodeSerial`), though an old record may have kept it.
 *
 * Text with a Latin letter in it is an external person's code or not a code at all, and is given
 * back as it was typed.
 */
export type TypedEmployeeCode =
  { code: string; number?: undefined } | { number: string; code?: undefined };

export const typedEmployeeCode = (typed: string): TypedEmployeeCode => {
  const digits = asciiDigits(typed).replace(/[^0-9]/g, '');
  if (digits === '' || /[a-z]/i.test(typed)) return { code: typed.trim() };
  return digits.length > NUMBER_DIGITS
    ? { code: digits.padStart(BRANCH_DIGITS + NUMBER_DIGITS, '0') }
    : { number: digits.padStart(NUMBER_DIGITS, '0') };
};

/**
 * One name for every way of typing one employee's code, for a limit counted per employee: were the
 * spellings counted apart, each would give a guesser another set of attempts. By the four digits of
 * the number where they can stand for the code; a longer run of digits, a mobile number used as a
 * username among them, is its own.
 */
export const employeeCodeKey = (typed: string): string => {
  const { code, number } = typedEmployeeCode(typed);
  if (code === undefined) return number;
  return /^\d{7}$/.test(code) ? code.slice(BRANCH_DIGITS) : code.toLowerCase();
};

/**
 * The code an employee may be given by hand: the company's digits for everybody, and an external
 * person's own name for an external person — «لما باجي أغير كود الموظف (تعيين خارجي) مش بيسمح
 * بكتابه حروف … وخلى بالك دا للتعيين الخارجي فقط».
 *
 * Pure, so the change dialog and the service apply the same rule. The boundary below admits either
 * shape because it cannot see whose code it is; the service, which can, holds each person to theirs.
 */
export const employeeCodePatternFor = (origin: EmployeeOrigin): RegExp =>
  origin === 'external' ? EXTERNAL_EMPLOYEE_CODE_PATTERN : EMPLOYEE_CODE_PATTERN;

export const ChangeEmployeeCodeSchema = z
  .object({
    code: z
      .string()
      .trim()
      .refine(
        (code) => EMPLOYEE_CODE_PATTERN.test(code) || EXTERNAL_EMPLOYEE_CODE_PATTERN.test(code),
        { message: 'an employee code is digits, or an external code of letters, digits and a hyphen' },
      ),
    reason: z.string().trim().check(utf16Min(3)).check(utf16Max(500)),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type ChangeEmployeeCode = z.infer<typeof ChangeEmployeeCodeSchema>;

/** Said back after a change: whether the employee's sign-in name followed the code. */
export interface ChangeEmployeeCodeMeta {
  loginUsernameChanged: boolean;
}

/**
 * «مسح نهائي» — permanently delete one employee.
 *
 * THE CODE IS TYPED BACK, and that is the whole body. A permanent delete has no undo, so the one
 * thing the request carries is proof that whoever sent it knew WHICH person it was for: the server
 * refuses unless `confirmCode` matches the employee's own code. An id alone — copied from a URL,
 * left over in a tab, repeated by a script — is not enough to erase somebody.
 */
export const PurgeEmployeeSchema = z
  .object({ confirmCode: z.string().trim().min(1).check(utf16Max(32)) })
  .strict();
export type PurgeEmployee = z.infer<typeof PurgeEmployeeSchema>;

/**
 * What the erasure took, said back so it can be read once and never again.
 *
 * `namesScrubbed` and `keptCollections` are the half people do not expect: a gold receipt, a
 * traffic violation and the consumables ledger are records in their own right and are NOT deleted
 * with the person — their copy of the name is rewritten instead.
 */
export interface EmployeePurgeReportDto {
  code: string;
  fullNameAr: string;
  rowsDeleted: number;
  namesScrubbed: number;
  filesRemoved: number;
  /** Files whose bytes could not be removed; each needs a hand. Empty on a clean run. */
  fileFailures: { id: string; reason: string }[];
  /** Collections left standing on purpose, with the person's name rewritten on them. */
  keptCollections: string[];
}

export const UpdateEmployeeInsuranceSchema = EmployeeInsuranceSchema.extend({
  version: zod3Number().check(integer()).min(0),
}).strict();
export type UpdateEmployeeInsurance = z.infer<typeof UpdateEmployeeInsuranceSchema>;

export interface EmployeeInsuranceDto {
  insuranceNumber: string | null;
  occupation: string | null;
  occupationCode: string | null;
  grossWage: number | null;
  contributionWage: number | null;
  basicWage: number | null;
  employerShare: number | null;
  employeeShare: number | null;
  status: InsuranceStatus | null;
}

// ── Officer & armed-security profile (بيانات الضباط) ────────────────────────
//
// Retired-officer and armed-guard facts, which a cash-in-transit company must hold and which have
// no home anywhere else: a weapon licence and its expiry, a military rank, whether the profession
// licence was issued, and the date of referral to pension. Sparse by nature — around a tenth of the
// workforce carries any of it — so the whole block is null for everybody else rather than a row of
// empty fields on every employee.

/**
 * `رخصة السلاح` — FROZEN (SEC-3b, ADR-042), removed in SEC-3c.
 *
 * The authoritative store is `security_weapon_licenses`; these types describe the old copy on the
 * employee document, which is read for display and by the migration and written by nothing.
 * `motorcycle` is in the enum because one row in the live data carries it — a data-entry slip the
 * owner confirmed on 2026-11-30 — and the value leaves with the field.
 */
export const WEAPON_LICENSE_TYPES = ['personal', 'company', 'motorcycle'] as const;
export const WeaponLicenseTypeSchema = z.enum(WEAPON_LICENSE_TYPES);
export type WeaponLicenseType = z.infer<typeof WeaponLicenseTypeSchema>;

export const WeaponLicenseSchema = z
  .object({
    type: WeaponLicenseTypeSchema,
    /** `تاريخ انتهاء رخصة السلاح` — null when the licence carries no recorded expiry. */
    expiry: z.coerce.date().nullish(),
  })
  .strict();
export type WeaponLicense = z.infer<typeof WeaponLicenseSchema>;

/**
 * THE OFFICER BLOCK AS HR MAY WRITE IT — and `weaponLicense` is no longer in it (SEC-3b, ADR-042).
 *
 * The weapon licence moved to the Security module's own register in SEC-3, and this is the step
 * that stops HR accepting writes to the old copy. The schema is `.strict()`, so a client still
 * sending the field gets a 400 naming it rather than a write that quietly disagrees with the
 * register.
 *
 * The FIELD itself is still on the employee document and still on `EmployeeOfficerDto` below:
 * frozen, not removed. SEC-3c removes it. Until then the backfill can still read it, a rollback to
 * SEC-3 needs no database rollback, and HR's officer card shows the stored value read-only with a
 * pointer to the register — which is the honest thing to show somebody who remembers typing it.
 */
export const EmployeeOfficerSchema = z
  .object({
    /** `ظابط احتياط` — a reserve officer. */
    reserveOfficer: z.boolean().default(false),
    /** `الرتبة` — the military rank as recorded, e.g. `عميد`, `عقيد`. Free text: the rank
     *  vocabulary is the armed forces', not ours, and a closed enum here would reject reality. */
    rank: z.string().trim().min(1).check(utf16Max(80)).nullish(),
    /** `مزاولة المهنة` — the profession-practice licence has been issued. */
    professionPractice: z.boolean().default(false),
    /** `تاريخ الاحالة للمعاش للظباط` — referral to pension. */
    retirementDate: z.coerce.date().nullish(),
  })
  .strict();
export type EmployeeOfficer = z.infer<typeof EmployeeOfficerSchema>;

export const UpdateEmployeeOfficerSchema = EmployeeOfficerSchema.extend({
  version: zod3Number().check(integer()).min(0),
}).strict();
export type UpdateEmployeeOfficer = z.infer<typeof UpdateEmployeeOfficerSchema>;

export interface WeaponLicenseDto {
  type: WeaponLicenseType;
  expiry: string | null;
}

export interface EmployeeOfficerDto {
  reserveOfficer: boolean;
  rank: string | null;
  /** READ-ONLY from SEC-3b: the frozen copy, shown with a pointer to the Security register. */
  weaponLicense: WeaponLicenseDto | null;
  professionPractice: boolean;
  retirementDate: string | null;
}

// ── Create from an Accepted Job Offer (recruitment hire path) ───────────────

/**
 * Create an Employee from an Accepted Job Offer. The employment terms are NOT supplied by the
 * caller — they are copied server-side from the offer's immutable Accepted Snapshot, and the
 * personal data is copied once from the applicant. Entry status is `probation` (D1). If the
 * applicant's national id matches an EXITED employee the server refuses and routes to Rehire;
 * a match on an employed one is a hard block (frozen design F2).
 */
export const CreateEmployeeSchema = z
  .object({
    jobOfferId: objectId(),
    /** Defaults to now when omitted. */
    hiringDate: z.coerce.date().optional(),
  })
  .strict();
export type CreateEmployee = z.infer<typeof CreateEmployeeSchema>;

// ── Direct registration (D4 — go-live workforce onboarding / walk-in hire) ──

/** Employment terms supplied directly (no offer). Same shape the offer snapshot provides. */
export const DirectEmploymentTermsSchema = z
  .object({
    jobTitleId: objectId(),
    departmentId: objectId(),
    sectionId: objectId().nullish(),
    branchId: objectId(),
    managerId: objectId().nullish(),
    employmentType: EmploymentTypeSchema,
    salary: MoneySchema.nullish(),
    allowances: z.array(AllowanceSchema).max(30).default([]),
    benefits: z
      .array(z.string().min(1).check(utf16Max(200)))
      .max(50)
      .default([]),
    probationMonths: zod3Number().check(integer()).min(0).max(24),
    startDate: z.coerce.date(),
  })
  .strict();
export type DirectEmploymentTerms = z.infer<typeof DirectEmploymentTermsSchema>;

export const DirectRegisterEmployeeSchema = z
  .object({
    personal: EmployeePersonalSchema,
    employment: DirectEmploymentTermsSchema,
    /** Defaults to now when omitted. */
    hiringDate: z.coerce.date().optional(),
    /** Tenured staff being backfilled may start straight at `active`. */
    entryStatus: z.enum(['probation', 'active']).default('probation'),
    /**
     * Optional at registration, and both need their own permission to supply — a caller holding
     * only `employee.registerDirect` may not write a wage bracket or a weapon licence in passing.
     * Omitted leaves the block null, which is the honest state for "nobody has filed this yet".
     */
    insurance: EmployeeInsuranceSchema.optional(),
    officer: EmployeeOfficerSchema.optional(),
    /**
     * The Employee Code, typed by HR — «عايز أول حاجة قبل الاسم الكامل تبقي كود الموظف». Its first
     * three digits name the hiring branch and must be `employment.branchId`'s code; its number may
     * not be held by anybody under ANY branch prefix. Omitted, the code is composed from the
     * branch and the next number on the counter, as it always was.
     */
    code: z.string().trim().regex(EMPLOYEE_CODE_PATTERN).optional(),
  })
  .strict();
export type DirectRegisterEmployee = z.infer<typeof DirectRegisterEmployeeSchema>;

/**
 * Registering an EXTERNAL person — «موظفين خارجيين .. يعني تعيين خارجى .. بالتالى ملهمش كود عندنا
 * ولا بيانات .. محتاج أسجل بس أسمهم والإدارة والوظيفة بتاعتهم عشان أقدر أسلملهم عهده فى الـ IT».
 *
 * Deliberately the smallest payload in this file. It is NOT a hire: there is no national ID, no
 * contact, no salary, no employment type, no probation and no login — asking for any of them would
 * be asking the company to invent facts about somebody it did not employ.
 *
 * The branch is here although the owner listed only three fields, and it earns its place twice: the
 * code's first three digits ARE the hiring branch (ADR-017), and the branch is how scope decides
 * who may see the person — without it a branch-scoped IT user could not find the very person they
 * are handing a laptop to. The code itself is never typed: the server composes it from that branch
 * and the next number on the global counter, exactly as it does for anyone else.
 */
export const RegisterExternalEmployeeSchema = z
  .object({
    /**
     * Typed by HR, not composed: an external person's code is the company's own name for them, and
     * the screen states the last one issued underneath the box so the next can follow it.
     */
    code: z.string().trim().regex(EXTERNAL_EMPLOYEE_CODE_PATTERN),
    fullNameAr: arabicName(z.string().trim().check(utf16Min(2)).check(utf16Max(200))),
    branchId: objectId(),
    departmentId: objectId(),
    sectionId: objectId().nullish(),
    jobTitleId: objectId(),
    /** «الرقم التأميني» — the one personal number asked for, and never required (owner, 2026-12-30). */
    insuranceNumber: z.string().trim().min(1).check(utf16Max(32)).nullish(),
  })
  .strict();
export type RegisterExternalEmployee = z.infer<typeof RegisterExternalEmployeeSchema>;

/** «تكتب تحته آخر كود موجود»: the code holding the highest number, any branch, any state. */
export interface LastEmployeeCodeDto {
  /** Null on an empty system. */
  code: string | null;
}

export const EmployeeCodeCheckQuerySchema = z
  .object({ code: z.string().trim().regex(EMPLOYEE_CODE_PATTERN) })
  .strict();
export type EmployeeCodeCheckQuery = z.infer<typeof EmployeeCodeCheckQuerySchema>;

/** What a typed code means before it is submitted: whose branch it names, and whether it is free. */
export interface EmployeeCodeCheckDto {
  code: string;
  /** The active branch whose code is the prefix, or null when no branch carries it. */
  branchId: string | null;
  /** The code of the employee already holding this NUMBER (under any prefix), or null when free. */
  takenBy: string | null;
}

export const JobTitlePlacementQuerySchema = z.object({ branchId: objectId() }).strict();
export type JobTitlePlacementQuery = z.infer<typeof JobTitlePlacementQuerySchema>;

/**
 * Where people with a job title work in one branch, read off the employees already there: the
 * department and section MOST of them sit in. «لو أخترت المسمي الوظيفي يختار على طول الإدارة والقسم».
 * A suggestion the screen fills in, never a rule the server holds anybody to.
 */
export interface JobTitlePlacementDto {
  jobTitleId: string;
  departmentId: string;
  sectionId: string | null;
  /** Employees holding the title in this branch — how much evidence the suggestion stands on. */
  employees: number;
}

// ── Status-change ALIAS (deprecated — superseded by the actions engine) ─────
/**
 * Thin alias kept for one release over the Personnel Actions engine: suspension, leave and
 * return are translated to the equivalent actions. Exits are REFUSED here (an exit needs a
 * typed exit + an explicit `eligibleForRehire` decision — use the exit actions endpoint).
 */
export const ChangeEmployeeStatusSchema = z
  .object({
    status: EmployeeStatusSchema,
    effectiveDate: z.coerce.date().optional(),
    reason: z.string().trim().min(1).check(utf16Max(500)).optional(),
    version: zod3Number().check(integer()).nonnegative(),
  })
  .strict()
  .refine((v) => v.status !== 'suspended' || (v.reason !== undefined && v.reason.length > 0), {
    path: ['reason'],
    message: 'a reason is required when suspending an employee',
  });
export type ChangeEmployeeStatus = z.infer<typeof ChangeEmployeeStatusSchema>;

// ── Login account for an Employee (ADR-017) ─────────────────────────────────
// Every login belongs to one Employee. The organizational placement (branch/department/section/
// job title) is copied from the Employee, never supplied here. `username` defaults to the Employee
// Code when omitted.
//
// The email is OPTIONAL, and this schema was the last place in the platform that insisted on one.
// An account needs a login IDENTIFIER, not an email — `CreateUserSchema` has said so for as long as
// it has existed, the administrator's own account form offers email and username as alternatives,
// and the auto-provisioning path at hire already creates accounts for the many employees whose
// record carries no email. On THIS path an identifier is never in doubt: the username falls back to
// the Employee Code, which every employee has. Requiring an email here only forced HR to invent one
// for a person who does not have one — a fake address on a real account, and one more thing that
// can be wrong. When given it is still validated, and still a login identifier.
export const CreateEmployeeLoginSchema = z
  .object({
    email: z.string().email().optional(),
    username: UsernameSchema.optional(),
    firstName: LocalizedStringSchema,
    lastName: LocalizedStringSchema,
    phone: PhoneNumberSchema.optional(),
    locale: LocaleSchema.default('ar'),
  })
  .strict();
export type CreateEmployeeLogin = z.infer<typeof CreateEmployeeLoginSchema>;

export interface EmployeeLoginDto {
  user: UserDto;
  /** Returned once at creation — used to build the activation link (dev: logged). */
  activationToken: string;
  /** Echo of the Employee Code the username defaulted from. */
  employeeCode: string;
}

/**
 * Attach an EXISTING login to this employee (SA-2 / decision E1).
 *
 * The sibling of `CreateEmployeeLoginSchema`: that one makes a new account for an employee who has
 * none, this one adopts an account that already exists — the case of someone who was a
 * non-employee user first and has now been hired. Both live in HR because HR owns the employee ↔
 * login relationship (ADR-017); System Administration invokes this endpoint rather than writing
 * `user.employeeId`, which would make it a second, unowned writer of the same fact.
 */
export const LinkEmployeeUserSchema = z.object({ userId: objectId() }).strict();
export type LinkEmployeeUser = z.infer<typeof LinkEmployeeUserSchema>;

// ── List ─────────────────────────────────────────────────────────────────────

/** The ID card filter's two answers. */
/**
 * `received` — handed at least one card (HR confirmed the signed receipt); `never` — never handed
 * one; `awaiting` — a card printed, its receipt not printed yet; `receipt` — card and receipt
 * printed, waiting for the employee to sign and take the card.
 */
export const EMPLOYEE_ID_CARD_FILTERS = ['received', 'never', 'awaiting', 'receipt'] as const;
export type EmployeeIdCardFilter = (typeof EMPLOYEE_ID_CARD_FILTERS)[number];

/** What the list's «حساب» column says, and so what its filter asks (owner, 2026-12-28). */
export const EMPLOYEE_ACCOUNT_FILTERS = ['hasAccount', 'noAccount'] as const;
export type EmployeeAccountFilter = (typeof EMPLOYEE_ACCOUNT_FILTERS)[number];

/** The same for «التفعيل». Somebody without an account has a dash there: neither answer finds them. */
export const EMPLOYEE_ACTIVATION_FILTERS = ['activated', 'notActivated'] as const;
export type EmployeeActivationFilter = (typeof EMPLOYEE_ACTIVATION_FILTERS)[number];

/**
 * «يحتاج متابعة»: what somebody has to act on in an employee's file, each counted on the HR home page
 * and opened as this list. Days are Cairo days, and both ends of a window are in it.
 *
 * `idExpired` — the national ID card's date has passed; `idEnding` — it passes within
 * `EMPLOYEE_ID_ENDING_DAYS`; `probationEnding` — an open probation whose end is within
 * `EMPLOYEE_PROBATION_ENDING_DAYS` or already behind us with no decision; `turning60` — the 60th
 * birthday is within a year; `noPhoto` — no photo on the file.
 */
export const EMPLOYEE_ATTENTION_FILTERS = [
  'idExpired',
  'idEnding',
  'probationEnding',
  'turning60',
  'noPhoto',
] as const;
export type EmployeeAttentionFilter = (typeof EMPLOYEE_ATTENTION_FILTERS)[number];
export const EMPLOYEE_ID_ENDING_DAYS = 60;
export const EMPLOYEE_PROBATION_ENDING_DAYS = 30;

/** How long somebody had served when they left, counted in calendar months. */
export const EMPLOYEE_SERVICE_BANDS = ['under3Months', 'under1Year', 'over1Year'] as const;
export type EmployeeServiceBand = (typeof EMPLOYEE_SERVICE_BANDS)[number];

const ymdQuery = z.string().refine(isYmd, 'must be a real YYYY-MM-DD date');

export const ListEmployeesQuerySchema = PaginationQuerySchema.extend({
  /**
   * Status, origin and the ID card are LISTS too — «هنخلي كل الفلترز multi». The picks of one are
   * ORed. A single value still parses as a one-item list, so every existing caller is unchanged.
   */
  status: listQuery(EmployeeStatusSchema),
  /**
   * true → only employed statuses (probation/active/onLeave/suspended); false → exited only.
   * `booleanQuery`, not `z.coerce.boolean`: the screen sends the text «false» for its exited view,
   * which a coercion reads as true, and the view listed the people still employed.
   */
  employed: booleanQuery().optional(),
  origin: listQuery(EmployeeOriginSchema),
  applicantId: objectId().optional(),
  jobOfferId: objectId().optional(),
  branchId: listQuery(objectId()),
  /** The operating branch («فرع التشغيل»), a list like `branchId`. */
  operatingBranchId: listQuery(objectId()),
  /**
   * LISTS, like `branchId`. A department is one record per branch, so «الأمن» company-wide is
   * eight ids — the screen folds them to one name and sends all eight. A single id still parses as
   * a one-item list, so every existing caller is unchanged.
   */
  //
  // Several picks of a company department expand to EVERY branch copy of each (eight per department
  // here), so the cap is the job offers' own 500, not the default 50 — seven departments picked
  // company-wide would otherwise be refused.
  departmentId: listQuery(objectId(), 500),
  sectionId: listQuery(objectId(), 500),
  /**
   * The seats asked about, ORed — like `branchId` above and for the same reason a consumer
   * eventually needs: a caller whose question is «people holding ANY of these titles» would
   * otherwise have to ask once per title and merge the pages, and merging capped pages is how a
   * filter starts lying. One value still parses (`listQuery` splits on commas), so every existing
   * caller sends exactly what it always sent.
   */
  jobTitleId: listQuery(objectId()),
  managerId: objectId().optional(),
  employmentType: EmploymentTypeSchema.optional(),
  /** Free-text over the employee number (`code`), applicant code and full name (partial). */
  search: z.string().check(utf16Max(100)).optional(),
  /**
   * Governorate of the employee's address, matched the way the address is READ: the official one
   * when there is one, the current one otherwise. Matching either would return people whose
   * displayed governorate is not the one asked for.
   */
  governorate: z.string().trim().min(1).check(utf16Max(100)).optional(),
  /**
   * The street address, matched the same way `governorate` is: against the address that is READ —
   * the official one when there is one, the current one otherwise — and across the two parts every
   * screen renders together, `line1` and `city`. Someone searching «المعادي» is looking at the
   * address as it is printed, and has no way to know which of the two fields carries it.
   */
  address: z.string().trim().min(1).check(utf16Max(200)).optional(),
  /** Partial match on the PRIMARY phone — the number every screen displays. */
  phone: z.string().trim().min(1).check(utf16Max(30)).optional(),
  /** The company ID card's states asked about, ORed (`EMPLOYEE_ID_CARD_FILTERS`). */
  idCard: listQuery(z.enum(EMPLOYEE_ID_CARD_FILTERS)),
  /** Is there a login (`EMPLOYEE_ACCOUNT_FILTERS`), and was it activated — each ORed in itself. */
  account: listQuery(z.enum(EMPLOYEE_ACCOUNT_FILTERS)),
  activation: listQuery(z.enum(EMPLOYEE_ACTIVATION_FILTERS)),
  /** What has to be followed up in their file (`EMPLOYEE_ATTENTION_FILTERS`), ORed. */
  attention: listQuery(z.enum(EMPLOYEE_ATTENTION_FILTERS)),
  /**
   * WHO CAME AND WHO WENT, by Cairo days, both ends included and either alone. Read off every
   * employment period, not only the latest: somebody hired in January who left and came back in June
   * was hired in both.
   */
  joinedFrom: ymdQuery.optional(),
  joinedTo: ymdQuery.optional(),
  leftFrom: ymdQuery.optional(),
  leftTo: ymdQuery.optional(),
  /** Why they left and after how long: of the same leaving the days above ask about. */
  exitType: listQuery(EmployeeExitTypeSchema),
  service: listQuery(z.enum(EMPLOYEE_SERVICE_BANDS)),
}).strict();
export type ListEmployeesQuery = z.infer<typeof ListEmployeesQuerySchema>;

/** The Excel export: the list's own filters and sort, and no paging — the file holds every match. */
export const ExportEmployeesQuerySchema = ListEmployeesQuerySchema.omit({
  page: true,
  pageSize: true,
}).strict();
export type ExportEmployeesQuery = z.infer<typeof ExportEmployeesQuerySchema>;

/** The most people one export returns. Past it the export is refused, never cut short. */
export const EMPLOYEE_EXPORT_MAX_ROWS = 10_000;

/** Look up exited employees matching a national id (powers the Rehire prompt). */
export const RehireCheckQuerySchema = z
  .object({ nationalId: z.string().check(utf16Min(5)).check(utf16Max(30)) })
  .strict();
export type RehireCheckQuery = z.infer<typeof RehireCheckQuerySchema>;

// ── DTOs ─────────────────────────────────────────────────────────────────────

/**
 * Where a value on an employee CAME FROM — the job's default, or a human (P-HR-22, D-JOB-4).
 *
 * WHY IT EXISTS. "Preserve employee overrides" is unanswerable without it. Comparing the stored
 * figure against the job's current default cannot tell the two apart: the default may have moved
 * since it was copied, and two people may hold the same number by coincidence. Provenance is a
 * fact about how the row was written, so it is recorded when it is written.
 *
 * WHY `manual` IS THE DEFAULT. Every row that predates this field reads as `manual`, which means
 * a future re-apply treats the entire existing population as overrides and cannot disturb one of
 * them. Failing safe here costs nothing; failing open would silently rewrite salaries.
 */
export const JOB_VALUE_SOURCES = ['jobDefault', 'manual'] as const;
export const JobValueSourceSchema = z.enum(JOB_VALUE_SOURCES);
export type JobValueSource = z.infer<typeof JobValueSourceSchema>;

/** The employment terms snapshot (from the Accepted Offer or direct registration). */
export interface EmploymentDetailsDto {
  jobTitleId: string;
  departmentId: string;
  /** Section within the department; null when none was specified. */
  sectionId: string | null;
  branchId: string;
  /** Reporting manager — null when none is set. */
  managerId: string | null;
  employmentType: EmploymentType;
  /**
   * Compensation — null when none was set OR when the caller lacks
   * `employee.viewCompensation` (see {@link EmployeeDto.compensationVisible}).
   */
  salary: { amount: number; currency: string } | null;
  /**
   * Whether {@link salary} was copied from the job's `fixedSalary` or set by a human (D-JOB-4).
   *
   * Reported even when the salary itself is redacted: knowing that a figure follows the job is
   * not knowing the figure, and the distinction is what tells an administrator whether editing
   * the job would ever reach this person.
   */
  salarySource: JobValueSource;
  allowances: OfferAllowanceDto[];
  benefits: string[];
  probationMonths: number;
  startDate: string;
}

/** Personal data owned by the employee (masked NID by default — Security Architecture §3). */
export interface EmployeePersonalDto {
  fullNameAr: string;
  fullNameEn: string | null;
  nationalIdMasked: string | null;
  birthDate: string | null;
  gender: Gender | null;
  nationality: string;
  placeOfBirth: string | null;
  photoFileId: string | null;
  maritalStatus: MaritalStatus | null;
  religion: string | null;
  nationalIdExpiry: string | null;
  dependentsCount: number | null;
  contact: ApplicantChannelContact;
  officialAddress: Address | null;
  currentAddress: Address | null;
  military: { status: MilitaryStatus; certificateRef?: string; completedAt?: string } | null;
  education: {
    level: EducationLevel;
    institution?: string;
    specialization?: string;
    graduationYear?: number;
    grade?: string;
  } | null;
  experience: {
    employer: string;
    position?: string;
    from?: string;
    to?: string;
    leavingReason?: string;
  }[];
  drivingLicenses: { class: string; expiry?: string }[];
  certifications: string[];
  references: { name: string; relationship?: string; phone?: string }[];
}

/** Probation state (null when the employee never entered probation, e.g. migrated actives). */
export interface EmployeeProbationDto {
  /** null when probationMonths was 0 (entered straight as active). */
  endDate: string | null;
  confirmedAt: string | null;
  confirmedBy: string | null;
  /** Set when HR extended the probation (replaces endDate as the operative deadline). */
  extendedTo: string | null;
  failed: boolean;
}

/** How the current (last) employment ended. null while employed. */
export interface EmployeeExitDto {
  type: EmployeeExitType;
  reason: string | null;
  effectiveDate: string;
  /** Recorded at exit; rehiring against `false` needs `employee.rehireOverride` (D2). */
  eligibleForRehire: boolean;
  by: string | null;
}

/** One hire→exit span. DERIVED from hire/rehire/exit actions — rebuildable, never hand-edited. */
export interface EmploymentPeriodDto {
  hiredAt: string;
  exitedAt: string | null;
  exitType: EmployeeExitType | null;
}

/**
 * One entry in an employee's LEGACY status trail (frozen at migration — history is read from
 * the Personnel Actions since; `actionId` links entries the migration could attribute).
 */
export interface EmployeeStatusEventDto {
  from: EmployeeStatus | null;
  to: EmployeeStatus;
  reason: string | null;
  /** The date the change takes business effect (ISO date-time). */
  effectiveDate: string;
  /** When the change was recorded (ISO date-time). */
  at: string;
  /** The user who made the change, or null for a system/seed action. */
  by: string | null;
  /** The personnel action this entry corresponds to, when attributable. */
  actionId: string | null;
}

/** One org unit, named — what a list needs to SHOW a placement without a second request. */
export interface EmployeePlacementUnitDto {
  id: string;
  code: string;
  name: { ar: string; en: string };
}

/**
 * The employee's current placement, resolved to names.
 *
 * `employment` carries the ids and is the mutable snapshot personnel actions write; this is the
 * read-side companion, resolved once per page by the server so a 2,600-row registry does not send
 * the client to four catalogues. A unit is `null` when the id does not resolve — a section that
 * was hard-deleted, or an employee with no section at all.
 */
export interface EmployeePlacementDto {
  /** The appointment branch («فرع التعيين») — `employment.branchId`. */
  branch: EmployeePlacementUnitDto | null;
  department: EmployeePlacementUnitDto | null;
  section: EmployeePlacementUnitDto | null;
  jobTitle: EmployeePlacementUnitDto | null;
  /**
   * The operating branch («فرع التشغيل»): where the employee works day to day. The same unit as
   * `branch` unless they are seconded to another branch (operating-branch design §4).
   */
  operatingBranch: EmployeePlacementUnitDto | null;
}

/**
 * The signed-in person's own card for the welcome page (`GET /hr/employees/me/summary`): who they
 * are, where they sit, and the one personal date the page shows — nothing else of the record.
 * `birthDate` is a Cairo calendar day, `YYYY-MM-DD`.
 */
export interface MyEmployeeSummaryDto {
  employeeId: string;
  code: string;
  fullNameAr: string;
  fullNameEn: string | null;
  birthDate: string | null;
  hasPhoto: boolean;
  /** The current photo's file — a new photo is a new id, so a cached picture never outlives it. */
  photoFileId: string | null;
  jobTitle: LocalizedString | null;
  department: LocalizedString | null;
  branch: LocalizedString | null;
  /** Where they work day to day — null unless it differs from `branch` (a secondment). */
  operatingBranch: LocalizedString | null;
}

// ── The employee's personal photo ───────────────────────────────────────────

/**
 * The entity type an employee's photo is filed under with the Files service (entityId = the
 * employee id). Its own type, so the Files service asks HR's photo rule before serving or changing
 * one: reading takes `employee.view` within scope, or being that employee; writing and removing
 * take `employee.editPersonal` within scope.
 */
export const EMPLOYEE_PHOTO_ENTITY_TYPE = 'employeePhoto';
/** The Files-service category that holds the "an image, and small" rule for employee photos. */
export const EMPLOYEE_PHOTO_FILE_CATEGORY = 'hr-employee-photo';
/** What `POST /hr/employees/:id/photo` accepts: a JPEG, PNG or WebP image… */
export const EMPLOYEE_PHOTO_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
/** …of at most this many megabytes. */
export const EMPLOYEE_PHOTO_MAX_MB = 5;

/**
 * «عندى صور الموظفين كلهم عايز أرفعهم دفع واحده متسمى كل صورة بالكود + أسم الموظف»: the bulk photo
 * upload reads an employee code out of each file's name and asks which employees hold those codes.
 *
 * `POST /hr/employees/codes/lookup` (`employee.editPersonal`, within its scope — the photo write's own
 * authority). A code nobody in the caller's reach holds is simply absent from the answer, so it
 * reads as «no such employee» rather than leaking that one exists elsewhere. Each photo is then sent
 * through `POST /hr/employees/:id/photo`, one at a time, exactly as the profile sends one.
 */
export const EMPLOYEE_CODE_LOOKUP_MAX = 5000;
export const LookupEmployeeCodesSchema = z
  .object({
    codes: z
      .array(z.string().trim().min(1).check(utf16Max(30)))
      .min(1)
      .max(EMPLOYEE_CODE_LOOKUP_MAX),
  })
  .strict();
export type LookupEmployeeCodes = z.infer<typeof LookupEmployeeCodesSchema>;

/** One employee a looked-up code belongs to: enough to show the match and whether a photo exists. */
export interface EmployeeCodeMatchDto {
  id: string;
  code: string;
  fullNameAr: string;
  fullNameEn: string | null;
  status: EmployeeStatus;
  /** The current photo's file, or null — a new one replaces it (the owner's choice). */
  photoFileId: string | null;
  /**
   * When the current photo was uploaded (ISO), or null with no photo. The bulk upload skips the
   * people whose photo went up recently, so a second pick of the same folder sends nothing twice.
   */
  photoUploadedAt: string | null;
}

/**
 * Whether an employee has a login, and whether they activated it (owner, 2026-12-28).
 *
 * `noAccount`    — there is no login for them.
 * `notActivated` — the login exists and has no password yet, or HR reset it and it waits for one.
 * `activated`    — the person chose a password from the activation link, so the login works.
 */
export const EMPLOYEE_ACCOUNT_STATES = ['noAccount', 'notActivated', 'activated'] as const;
export const EmployeeAccountStateSchema = z.enum(EMPLOYEE_ACCOUNT_STATES);
export type EmployeeAccountState = z.infer<typeof EmployeeAccountStateSchema>;

export interface EmployeeAccountDto {
  state: EmployeeAccountState;
  /** Can they sign in now, and if not, why (`userService.accountStatusOf`); null with no login. */
  accountStatus: AccountStatus | null;
}

export interface EmployeeDto {
  id: string;
  /** Permanent identity: the Global Employee Number, e.g. `0125` — never changes (ADR-017). */
  employeeNumber: string;
  /**
   * The Employee Code, `<BranchCodeAtHire><employeeNumber>` (e.g. `9910004`) — composed once at
   * hire and frozen (ADR-017). It is NOT a projection of the employee's current branch: someone
   * hired in `991` and since transferred still reads `991…`. Never re-derive it for comparison.
   */
  code: string;
  status: EmployeeStatus;
  origin: EmployeeOrigin;
  personal: EmployeePersonalDto;
  probation: EmployeeProbationDto | null;
  exit: EmployeeExitDto | null;
  employmentPeriods: EmploymentPeriodDto[];
  /** Legacy pre-actions status trail, oldest first (frozen at migration). */
  statusHistory: EmployeeStatusEventDto[];
  /** The linked login account, or null when the employee has no login yet (ADR-017). */
  userId: string | null;
  /** What became of that login. Filled by the list (`GET /hr/employees`), absent everywhere else. */
  account?: EmployeeAccountDto;
  // Preserved recruitment references — null for direct registrations.
  applicantId: string | null;
  applicantCode: string | null;
  /** null when the source applicant had no linked Job Request (direct intake). */
  jobRequisitionId: string | null;
  jobOfferId: string | null;
  offerCode: string | null;
  /** The offer revision that was accepted (from the Accepted Snapshot). */
  acceptedOfferRevision: number | null;
  // Employment snapshot (mutated ONLY by applied personnel actions).
  employment: EmploymentDetailsDto;
  /** The placement above, resolved to names — see {@link EmployeePlacementDto}. */
  placement: EmployeePlacementDto;
  /**
   * Who this employee answers to (P-ORG-4). Filled by the profile reads and the people inquiry; null
   * on a list, after a write, and for somebody who has left.
   */
  reporting: EmployeeReportingDto | null;
  /** false when salary/allowances were redacted for the caller (no `employee.viewCompensation`). */
  compensationVisible: boolean;
  /**
   * The social-insurance file, or null. Null is ambiguous on its own — "not filed" and "you may not
   * see it" look identical — so `insuranceVisible` disambiguates, exactly as `compensationVisible`
   * does for salary. Redacted for callers without `employee.viewInsurance`.
   */
  insurance: EmployeeInsuranceDto | null;
  insuranceVisible: boolean;
  /** The officer/armed-security profile, or null. Redacted without `employee.viewOfficer`. */
  officer: EmployeeOfficerDto | null;
  officerVisible: boolean;
  /** The company ID card's print counters. Optional only so older fixtures still type-check. */
  idCard?: EmployeeIdCardSummaryDto;
  hiredAt: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * The company ID card for one employee. Two counts, on purpose: PRINTING is only paper — reprints,
 * a jammed printer, a second try — so it never counts as a card. A card COUNTS when HR confirms the
 * employee signed the receipt (إقرار الاستلام) and took it: `receivedCount`.
 */
export interface EmployeeIdCardSummaryDto {
  /** Cards the employee has actually received — the number the list shows, filters and sorts on. */
  receivedCount: number;
  firstReceivedAt: string | null;
  lastReceivedAt: string | null;
  /** The user who confirmed the last handover. */
  lastReceivedBy: string | null;
  /** A card printed since the last handover, waiting for HR to confirm it was received. */
  awaitingHandover: boolean;
  /** When the receipt (إقرار الاستلام) for the waiting card was printed — the employee's turn. */
  receiptPrintedAt: string | null;
  /** Every print, reprints and spoiled ones included — for the record, never as a card. */
  printCount: number;
  firstPrintedAt: string | null;
  lastPrintedAt: string | null;
  /** The user who printed it last. */
  lastPrintedBy: string | null;
}

/**
 * One person in the employees' Excel export (`GET /hr/employees/export`, `employee.export`).
 *
 * THE NATIONAL ID IS WHOLE HERE (the owner's choice, 2026-12-23), as on the company ID card and
 * nowhere else in this module; every export is audited. No pay, insurance or officer data: those
 * keep their own keys. Days are `YYYY-MM-DD`; the words for the enums are the screen's.
 */
export interface EmployeeExportRowDto {
  code: string;
  fullNameAr: string;
  branch: LocalizedString | null;
  operatingBranch: LocalizedString | null;
  department: LocalizedString | null;
  section: LocalizedString | null;
  jobTitle: LocalizedString | null;
  hiredAt: string;
  status: EmployeeStatus;
  origin: EmployeeOrigin;
  nationalId: string | null;
  primaryPhone: string | null;
  /** The current address, or the official one when no current address is on file. */
  address: Address | null;
  gender: Gender | null;
  birthDate: string | null;
  maritalStatus: MaritalStatus | null;
  educationLevel: EducationLevel | null;
  militaryStatus: MilitaryStatus | null;
}

export interface EmployeesExportDto {
  rows: EmployeeExportRowDto[];
}

/**
 * Everything printed on the company ID card, the national ID unmasked among it — it is printed on
 * the card — behind `employee.editPersonal`, and every read is audited. The only other DTO that
 * carries it whole is {@link EmployeeExportRowDto}.
 */
export interface EmployeeIdCardDataDto {
  employeeId: string;
  code: string;
  employeeNumber: string;
  fullNameAr: string;
  jobTitle: { ar: string; en: string } | null;
  nationalId: string | null;
  hasPhoto: boolean;
  summary: EmployeeIdCardSummaryDto;
}

/** One print of the card, and — once HR confirmed it — its handover. */
export interface EmployeeIdCardPrintDto {
  id: string;
  /** The print's own number: 1, 2, 3 … every print counted. */
  printNumber: number;
  printedAt: string;
  printedBy: string | null;
  withPhoto: boolean;
  /** Set on the print that was handed over: the card's number among those RECEIVED (1, 2, …). */
  receivedNumber: number | null;
  receivedAt: string | null;
  receivedBy: string | null;
}

// ── The ID card's signature and signer («إعدادات الكارنيه») ─────────────────

/**
 * The entity type the card's signature is filed under with the Files service — ONE file for the
 * whole company (entityId {@link ID_CARD_SIGNATURE_ENTITY_ID}). Its own type, so the Files service
 * asks HR before it serves, replaces or removes it: reading takes the card's print grant
 * (`employee.editPersonal`, any scope — whoever may print a card may print it signed); writing and
 * removing take that grant company-wide (`employee.editPersonal` at organization scope).
 *
 * The signature is never part of the public web assets: the card's artwork ships unsigned, and the
 * signature is drawn onto the card only in a session holding the print grant.
 */
export const ID_CARD_SIGNATURE_ENTITY_TYPE = 'idCardSignature';
/** The one owner every signature file is filed under. */
export const ID_CARD_SIGNATURE_ENTITY_ID = 'company';
/** The Files-service category that holds the "an image, and small" rule for the signature. */
export const ID_CARD_SIGNATURE_FILE_CATEGORY = 'hr-id-card-signature';
/** What `POST /hr/id-card/signature` accepts: a PNG (best: a transparent one), JPEG or WebP… */
export const ID_CARD_SIGNATURE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
/** …of at most this many megabytes. */
export const ID_CARD_SIGNATURE_MAX_MB = 2;
/** The longest signer name and title the card's boxes are asked to carry. */
export const ID_CARD_SIGNER_NAME_MAX = 80;
export const ID_CARD_SIGNER_TITLE_MAX = 60;

/**
 * `PUT /hr/id-card/settings` — the signer printed under the signature. Either may be empty: an
 * empty line is simply not printed. `version` is the one the screen read (absent before the first
 * save), so two people saving at once cannot overwrite each other unseen.
 */
export const SaveIdCardSettingsSchema = z
  .object({
    signerName: z.string().trim().check(utf16Max(ID_CARD_SIGNER_NAME_MAX)),
    signerTitle: z.string().trim().check(utf16Max(ID_CARD_SIGNER_TITLE_MAX)),
    version: zod3Number().check(integer()).min(0).optional(),
  })
  .strict();
export type SaveIdCardSettings = z.infer<typeof SaveIdCardSettingsSchema>;

/**
 * The card's settings as the print screen reads them (`GET /hr/id-card/settings`, behind the print
 * grant). The signature's bytes are NOT here: they are read from `GET /hr/id-card/signature` only
 * when `hasSignature` is true.
 */
export interface IdCardSettingsDto {
  /** Printed under the signature; '' prints nothing. */
  signerName: string;
  signerTitle: string;
  hasSignature: boolean;
  /** When the current signature was uploaded (ISO) — also what keys its picture in the cache. */
  signatureUploadedAt: string | null;
  /** The row's version for the next save; null before anybody saved. */
  version: number | null;
  /** May this caller change them (the print grant company-wide)? The server decides again. */
  canEdit: boolean;
}

/** Exited-employee match for a national id (the Rehire prompt / duplicate guard). */
/** Auto-provisioned login (frozen auth design 4.1) — present on the CREATING response only. */
export interface EmployeeLoginProvisionDto {
  username: string;
  /** Per-channel credential-delivery outcomes (design §12 R3) — never the password itself. */
  delivery: CredentialsDeliveryResultDto[];
}

export interface RehireCheckResultDto {
  employeeId: string;
  employeeNumber: string;
  code: string;
  fullNameAr: string;
  status: EmployeeStatus;
  exit: EmployeeExitDto | null;
}

// ── Composed timeline (file milestones + personnel actions + audited edits) ─

export interface EmployeeTimelineItemDto {
  at: string;
  /**
   * Where the entry comes from: an Employee File entry, a personnel action, a file note, an
   * audited personal edit, or leave. `recruitment` means the hiring handoff the file records —
   * the candidate's recruitment history itself is NOT here, it is on the recruitment timeline (I5).
   */
  source: 'recruitment' | 'action' | 'note' | 'personal' | 'leave';
  /** Entry/action type token (e.g. `hiringDocumentsCompleted`, `transfer`, `note`). */
  type: string;
  refType: string | null;
  refId: string | null;
  detail: string | null;
  by: string | null;
}

// ── Events (ADR-008 naming `<module>.<entity>.<event>`) ─────────────────────

export const HrEmployeeEvents = {
  EmployeeCreated: 'hr.employee.created',
  EmployeeStatusChanged: 'hr.employee.statusChanged',
  EmployeeActionApplied: 'hr.employee.actionApplied',
  EmployeeTransferred: 'hr.employee.transferred',
  /**
   * Where the employee works day to day changed: the «تغيير فرع التشغيل» action, or a transfer,
   * rehire or roster import that moved the appointment branch and so ended a secondment.
   */
  EmployeeOperatingBranchChanged: 'hr.employee.operatingBranchChanged',
  EmployeeExited: 'hr.employee.exited',
  EmployeeRehired: 'hr.employee.rehired',
  /** C1-R: a login was linked to an employee — own-scope owner-field backfill hook. */
  EmployeeLoginLinked: 'hr.employee.loginLinked',
  /**
   * A login stopped being an employee's. A module that granted the login something AS that
   * employee's (Compliance's folder reader, attendance's status officer) re-checks it.
   */
  EmployeeLoginUnlinked: 'hr.employee.loginUnlinked',
  /**
   * An uploaded roster wrote its changes, once for the whole file: it records moves and exits as
   * state, with no personnel action of their own, and who manages whom may have changed with them.
   */
  EmployeeRosterApplied: 'hr.employee.rosterApplied',
  /**
   * People were given back to the org chart, or lost a manager who was erased, with no personnel action
   * of their own: who decides for them has changed.
   */
  ManagerLinesChanged: 'hr.employee.managerLinesChanged',
} as const;
export type HrEmployeeEventName = (typeof HrEmployeeEvents)[keyof typeof HrEmployeeEvents];

export const EmployeeCreatedPayloadV1 = z.object({
  employeeId: objectId(),
  code: z.string(),
  applicantId: objectId().nullable(),
  jobOfferId: objectId().nullable(),
  origin: EmployeeOriginSchema,
});

export const EmployeeStatusChangedPayloadV1 = z.object({
  employeeId: objectId(),
  code: z.string(),
  from: EmployeeStatusSchema,
  to: EmployeeStatusSchema,
});

export const EmployeeActionAppliedPayloadV1 = z.object({
  employeeId: objectId(),
  actionId: objectId(),
  code: z.string(),
  type: z.string(),
});

/**
 * Emitted on branch transfers so downstream modules (badges, payroll keys) can re-key on the
 * employee's new placement — `branchId` is the field that carries the move.
 *
 * `oldCode`/`newCode` are RETAINED, EQUAL, AND DEPRECATED. The Employee Code is frozen at hire
 * (ADR-017): a transfer no longer renames anybody, so both fields carry the employee's unchanged
 * code. They stay in the payload because the event catalogue is a published surface and automations
 * may already read them; do not build anything new on them, and do not read a rename out of them.
 */
export const EmployeeTransferredPayloadV1 = z.object({
  employeeId: objectId(),
  /** @deprecated Always equal to `newCode` — the code does not change on transfer. */
  oldCode: z.string(),
  /** @deprecated Always equal to `oldCode` — the code does not change on transfer. */
  newCode: z.string(),
  branchId: objectId().nullable(),
});

/** C1-R: consumed by employee-subject modules to backfill their denormalized owner field. */
export const EmployeeLoginLinkedPayloadV1 = z.object({
  employeeId: objectId(),
  userId: objectId(),
  code: z.string(),
});

/** The employee and the login that is no longer theirs; the account itself is untouched. */
export const EmployeeLoginUnlinkedPayloadV1 = z.object({
  employeeId: objectId(),
  userId: objectId(),
  code: z.string(),
});

/** Who uploaded it; what it wrote is on each employee's own trail. */
export const EmployeeRosterAppliedPayloadV1 = z.object({ actorId: objectId() });

/** Who did it; each of the people concerned has it on their own trail. */
export const ManagerLinesChangedPayloadV1 = z.object({ actorId: objectId() });

/**
 * `effectiveDate` is the day the exit takes business effect, as a date-only ISO string.
 *
 * It is on the payload rather than left to a consumer to look up, and that is not a convenience:
 * this event is emitted from inside the exit's application, BEFORE the employee document is saved,
 * so a consumer that re-read the employee to find the date would read the state from before the
 * exit. An event that announces somebody has left has to say when.
 */
export const EmployeeExitedPayloadV1 = z.object({
  employeeId: objectId(),
  code: z.string(),
  exitType: EmployeeExitTypeSchema,
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'a date is YYYY-MM-DD'),
});

/**
 * Emitted on the reliable tier AFTER the employee is saved, so a consumer that re-reads the
 * employee sees the new operating branch. `effectiveDate` is the first day worked at `to`
 * (date-only ISO); a back-dated change names a day in the past.
 */
export const EmployeeOperatingBranchChangedPayloadV1 = z.object({
  employeeId: objectId(),
  from: objectId(),
  to: objectId(),
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'a date is YYYY-MM-DD'),
});

export const EmployeeRehiredPayloadV1 = z.object({
  employeeId: objectId(),
  code: z.string(),
});

// ── Notification template keys (seeded at boot by the HR module) ────────────

export const HrEmployeeTemplates = {
  Created: 'hr.employeeCreated',
  ProbationEnding: 'hr.employeeProbationEnding',
  /** The same news for the direct manager, who decides nothing about it. */
  ProbationEndingForManager: 'hr.employeeProbationEndingForManager',
  ScheduledActionApplied: 'hr.employeeScheduledActionApplied',
  ScheduledActionFailed: 'hr.employeeScheduledActionFailed',
  Exited: 'hr.employeeExited',
  Rehired: 'hr.employeeRehired',
  /** A job was filled again, and the people under it had been given to somebody else (P-ORG-4 §4.5). */
  ReportsMayReturn: 'hr.employeeReportsMayReturn',
} as const;

// ── Final settlement (P-HR-11) ──────────────────────────────────────────────
//
// A SUMMARY, not a calculation. Every figure below is quoted from the service that already owns it:
// the exit month's pay from the compensation engine, the loan balance from the loans feature, the
// leave balances from the leave ledger. Nothing here computes, and nothing here is stored — so this
// shape cannot disagree with its sources, because it has no opinion of its own to disagree with.
//
// WHAT IT DELIBERATELY DOES NOT CARRY. No end-of-service gratuity, no leave encashment, no notice
// pay. Each needs a legal rule this repository has not been given, and a field with no rule behind
// it is an invitation to fill it with a guess. `unresolved` names them instead, so an incomplete
// settlement reads as incomplete rather than as a total.
export const SETTLEMENT_UNRESOLVED_ITEMS = [
  /** Service-length gratuity — the formula, the wage base and which exit types qualify. */
  'endOfServiceGratuity',
  /** Whether unused leave is paid out. Today the balances are EXPIRED at exit, not encashed. */
  'leaveEncashment',
  /** Length and pay-in-lieu. The only one whose data does not exist either — see the design note. */
  'noticePeriod',
] as const;
export const SettlementUnresolvedItemSchema = z.enum(SETTLEMENT_UNRESOLVED_ITEMS);
export type SettlementUnresolvedItem = z.infer<typeof SettlementUnresolvedItemSchema>;

/** One loan still owing when the employee left — at most one, because D3 allows one live loan. */
export interface SettlementLoanDto {
  loanId: string;
  type: string;
  status: string;
  /** DERIVED live by the loans feature, never snapshotted here. */
  remaining: number;
  remainingMinor: number;
  repaid: number;
  currency: string;
}

/**
 * One `expire` entry the exit wrote into the leave ledger.
 *
 * Read from the LEDGER rather than from the balance, and that is not a detail: the exit zeroes the
 * balance, so by the time anybody settles, the balance says nothing was lost. The ledger is where
 * the days that were given up still exist.
 */
export interface SettlementLeaveBalanceDto {
  typeId: string;
  year: number;
  /** Days that were available at the moment of exit — expired, not paid (see `unresolved`). */
  expiredDays: number;
}

/**
 * The settlement queue's filters (P-HR-17) — every one of them already supported.
 *
 * Deliberately a SUBSET of the employees list's: search, branch and department, because those are
 * what the employee repository already filters on and this phase adds no filter of its own. There
 * is no `exitType` here for exactly that reason — it would mean widening a query the employees
 * feature owns, for a screen that is only a read over it.
 */
export const ListSettlementQueueQuerySchema = PaginationQuerySchema.extend({
  search: z.string().check(utf16Max(100)).optional(),
  branchId: objectId().optional(),
  departmentId: objectId().optional(),
}).strict();
export type ListSettlementQueueQuery = z.infer<typeof ListSettlementQueueQuerySchema>;

/**
 * One leaver waiting to be settled.
 *
 * NO AMOUNT ANYWHERE, and that is the row's whole discipline: not the balance, not the final pay,
 * not a total. A queue exists to say WHO and WHY; the figures are one click away on the settlement
 * screen, behind the same key, and restating them here would be a second place for the same money
 * to be read — and a second thing that could disagree.
 */
export interface SettlementQueueRowDto {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  exitType: EmployeeExitType;
  effectiveDate: string;
  exitPeriod: string;
  /** Money was still owed when they left (D8) — a fact somebody must act on outside this system. */
  hasOutstandingLoan: boolean;
  /** The exit month's run is not frozen, so its figures can still change. */
  finalPeriodOpen: boolean;
}

/**
 * An adjustment on the exit month that NOBODY HAS DECIDED YET.
 *
 * Only the undecided ones, and that is the whole point of the field. An approved adjustment is
 * already priced into `finalPeriod` as a line, so repeating it here would invite somebody to add
 * the same money twice. An undecided one is the opposite problem: it is real, it is about this
 * month, and it is in nobody's total — so a settlement computed today could be wrong tomorrow for
 * a reason the screen never showed.
 */
export interface SettlementPendingAdjustmentDto {
  adjustmentId: string;
  kind: PayrollAdjustmentKind;
  status: PayrollAdjustmentStatus;
  amount: number;
  currency: string;
  reason: string;
}

export interface EmployeeSettlementDto {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  exitType: EmployeeExitType;
  /** The last day of employment — what every span, batch and proration in the system clips to. */
  effectiveDate: string;
  /** The Cairo month the exit fell in; the period the final pay belongs to. */
  exitPeriod: string;
  /**
   * The exit month's pay, exactly as the payroll engine reports it.
   *
   * NOT a separate final-pay calculation: `employedDuring` already puts a leaver in that month's
   * batch and `employmentSpansOf` already prorates to the exit day, so a second answer here would
   * be a second opinion about somebody's last salary.
   */
  finalPeriod: CompensationEffectsDto;
  /** Whether that month's payroll run is frozen — a settled figure rather than a moving one. */
  finalPeriodFrozen: boolean;
  outstandingLoan: SettlementLoanDto | null;
  expiredLeave: SettlementLeaveBalanceDto[];
  /** Undecided adjustments on the exit month — NOT included in `finalPeriod`. */
  pendingAdjustments: SettlementPendingAdjustmentDto[];
  /** The amounts that need a policy decision before they can exist. Never zero — absent. */
  unresolved: SettlementUnresolvedItem[];
}

// ── Workforce roster import (the upload button on the employees list) ────────

/**
 * ONE VALUE IN THE PREVIEW, typed so the screen can render it in the reader's language.
 *
 * The preview used to carry `from`/`to` as strings, and three things went wrong with that at once:
 * an ObjectId was shown where a department name belongs; a whole insurance block collapsed to its
 * first field, so nine wages read as `0`; and `bachelor` was shown in English on an Arabic screen.
 * A string cannot say what it is, so the screen could not know how to show it. This can:
 *
 *   · `text` — a number, a date, a phone, a name as typed. Shown as-is.
 *   · `named` — an org entity (branch, department, section, job title), by its bilingual name.
 *     `isNew` marks one the file would CREATE; the preview says so instead of showing a token.
 *   · `enum` — a closed vocabulary the UI already labels (`bachelor`, `notInsured`, `personal`).
 *     `family` names which label table applies; the value is the token, never a translation.
 *   · `absent` — nothing on record, the «—» of the table.
 */
export type RosterValueDto =
  | { kind: 'text'; text: string }
  | { kind: 'named'; name: LocalizedString; isNew: boolean }
  | { kind: 'enum'; family: RosterEnumFamily; value: string }
  | { kind: 'absent' };

/** The label tables the UI holds. Closed: a family the screen cannot label is a build error. */
export const ROSTER_ENUM_FAMILIES = [
  'educationLevel',
  'insuranceStatus',
  'weaponLicenseType',
  'maritalStatus',
  'militaryStatus',
  'employeeStatus',
  'exitType',
] as const;
export type RosterEnumFamily = (typeof ROSTER_ENUM_FAMILIES)[number];

/** One field an uploaded roster would change, in the reader's terms rather than the schema's. */
export interface RosterFieldChangeDto {
  /** The dotted document path, e.g. `personal.contact.primaryPhone`. Labelled by the UI. */
  path: string;
  /** What the record reads as now, and what the file would make it. Never a whole address. */
  from: RosterValueDto;
  to: RosterValueDto;
}

export interface RosterPersonUpdateDto {
  code: string;
  name: string;
  changes: RosterFieldChangeDto[];
}

/** A change the file asks for that the importer refuses, with the reason a reader can act on. */
export interface RosterRefusedChangeDto {
  code: string;
  path: string;
  from: RosterValueDto;
  to: RosterValueDto;
  /** Bilingual, chosen by the reader's locale: an Arabic screen never shows an English reason. */
  reason: LocalizedString;
}

/** Which workbook sheet a row came from. Closed, so the UI labels it instead of echoing it. */
export const ROSTER_SHEETS = ['master', 'resignation'] as const;
export type RosterSheet = (typeof ROSTER_SHEETS)[number];

export interface RosterRejectedRowDto {
  sheet: RosterSheet;
  rowNumber: number;
  code: string | null;
  reason: LocalizedString;
}

/**
 * Repeated rows of one person that did NOT say the same thing. The person was not held back — one
 * copy was kept — and this names the kept row and the rows set aside, so a wrong pick is visible
 * before it is applied. Copies that agree on every cell are not listed.
 */
export interface RosterDisagreeingCopiesDto {
  code: string;
  name: string;
  kept: { sheet: RosterSheet; rowNumber: number };
  dropped: { sheet: RosterSheet; rowNumber: number }[];
}

/** What part of the org structure a note is about. Closed, labelled by the UI. */
export const ROSTER_ORG_SUBJECTS = ['branch', 'department', 'section', 'jobTitle'] as const;
export type RosterOrgSubject = (typeof ROSTER_ORG_SUBJECTS)[number];

/**
 * What an upload did, or — in preview — what it would do.
 *
 * `mode` is the load-bearing field: a `preview` report has touched nothing, and the screen must not
 * report success from one. The counts are always the whole truth; `updates` and `additions` are a
 * bounded sample of the detail, because 2,600 rows of it is not a preview anybody reads.
 */
/**
 * The kinds of write an upload can make, each agreed to separately on the screen.
 *
 * `added` is somebody new and on duty (Master sheet); `addedExited` is somebody new who has already
 * left (Resignation sheet) and is created exited. Two numbers and two switches, because one of each
 * read as 81 new employees against a Master sheet of 76.
 *
 * `fromRecruitment` is somebody new and on duty whose recruitment file is still open: adding them is a
 * hire, which also closes that file, so it is a decision of its own.
 *
 * `history` is somebody the registry already holds, on duty or gone, with an employment it has no record
 * of. That employment is added. Nobody's service ends, and nothing else about somebody on duty changes.
 */
export const ROSTER_IMPORT_ACTIONS = [
  'added',
  'fromRecruitment',
  'addedExited',
  'updated',
  'exited',
  'history',
] as const;
export type RosterImportAction = (typeof ROSTER_IMPORT_ACTIONS)[number];

/** Somebody the file says has left, who the registry still has on the books. */
export interface RosterExitDto {
  code: string;
  name: string;
  /** The last day of service, as the Resignation sheet records it (ISO date). */
  effectiveDate: string;
  reason: string | null;
}

/** Somebody already in the registry whose earlier employment the file adds to their history. */
export interface RosterHistoryDto {
  /** Their code in the registry, which is not the file's when they came back under a new one. */
  code: string;
  name: string;
  /** On duty today: their service goes on. */
  serving: boolean;
  /** The employments to be added, oldest first (ISO dates). */
  periods: { from: string; to: string }[];
}

/** Somebody on the Master sheet whose recruitment file is still open: the upload hires them. */
export interface RosterRecruitmentHireDto {
  code: string;
  name: string;
  applicantCode: string;
  /** The name on the recruitment file, only when it is not the workbook's. */
  applicantName: string | null;
}

export interface RosterImportReportDto {
  mode: 'preview' | 'applied';
  /** Which kinds of write actually happened. Empty on a preview. */
  applied: RosterImportAction[];
  counts: {
    rowsRead: number;
    people: number;
    /** People newly added to the registry — on duty and already exited alike. */
    imported: number;
    /** The part of `imported` from the Resignation sheet: new to the registry, created exited. */
    importedExited: number;
    /** New, on duty and still in recruitment — hired by the upload. Not part of `imported`. */
    fromRecruitment: number;
    /** Leavers whose exit the registry already holds — nothing new to record for them. */
    alreadyExited: number;
    /** Already in the registry, with an earlier employment to add to their history. */
    history: number;
    /**
     * Everybody the file says has left, however the registry stands on them. «اللي تم إخلاء طرفهم
     * مفروض 60»: the number to check against the Resignation sheet, which no write count is.
     */
    leavers: number;
    /** Already present and identical to the file — read, compared, left alone. */
    unchanged: number;
    /** Already present and differing — the file's values were written. */
    updated: number;
    /** On the Resignation sheet and still on the books here — their exit is waiting to be recorded. */
    exits: number;
    failed: number;
    branchesCreated: number;
    departmentsCreated: number;
    sectionsCreated: number;
    jobTitlesCreated: number;
  };
  /** Whether `updates`/`additions` were cut short — the counts above still hold. */
  sampled: boolean;
  updates: RosterPersonUpdateDto[];
  /**
   * People the file is newly adding. `serving` is false for somebody added straight from the
   * Resignation sheet — a record of a person who worked here, already exited, rather than a
   * colleague starting on Monday. The screen says which, because the employees list hides exited
   * people by default and a reader who is not told will go looking for them and not find them.
   */
  additions: { code: string; name: string; serving: boolean }[];
  recruitmentHires: RosterRecruitmentHireDto[];
  exits: RosterExitDto[];
  history: RosterHistoryDto[];
  refused: RosterRefusedChangeDto[];
  rejected: RosterRejectedRowDto[];
  orgProblems: { what: RosterOrgSubject; detail: LocalizedString }[];
  disagreeingCopies: RosterDisagreeingCopiesDto[];
}
