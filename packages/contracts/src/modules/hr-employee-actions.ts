// HR / Employee Management — Personnel Actions (the spine of the frozen design,
// docs/12-planning/employee-module-design.md §3). Every change to employment is an append-only
// Personnel Action: typed, effective-dated (past applies immediately, future is scheduled and
// applied by the scheduler strictly in effective-date order), audited, and immutable once
// written — a scheduled action can only be CANCELLED (append-only status change), never edited.
// `to` values are captured at creation; the authoritative `from` values are captured at
// APPLICATION time so scheduled actions never record stale state (C1). The employee document
// holds only the current snapshot; the action log IS the employment history.
//
// Transport note: the four create endpoints are grouped BY PERMISSION (F5):
//   /actions/employment    → employee.manageActions
//   /actions/compensation  → employee.manageCompensation
//   /actions/exit          → employee.exit (and /actions/exit/correction, for one already recorded)
//   /actions/rehire        → employee.rehire (+ employee.rehireOverride when the exit said no)
import { z } from 'zod';
import { firstCheckedOption, integer, utf16Max, zod3Number } from '../common/zod-compat.js';
import { objectId, PaginationQuerySchema } from '../common/index.js';
import { AllowanceSchema, MoneySchema } from './hr-job-offer.js';
import { DirectEmploymentTermsSchema, EmployeeExitTypeSchema } from './hr-employee.js';

// ── Closed vocabularies ─────────────────────────────────────────────────────

export const EMPLOYEE_ACTION_TYPES = [
  'hire',
  'probationConfirm',
  'probationExtend',
  'probationFail',
  'promotion',
  'transfer',
  'salaryChange',
  'managerChange',
  'suspend',
  'reinstate',
  'leaveStart',
  'leaveEnd',
  'resignation',
  'termination',
  'endOfContract',
  'retirement',
  'death',
  'rehire',
  'dataCorrection',
  'operatingBranchChange',
  'exitCorrection',
] as const;
export const EmployeeActionTypeSchema = z.enum(EMPLOYEE_ACTION_TYPES);
export type EmployeeActionType = z.infer<typeof EmployeeActionTypeSchema>;

/**
 * `pendingApproval` is RESERVED for the ADR-011 approval-workflow seam — nothing sets it yet.
 * `failed` marks a scheduled action whose application-time validation failed (org referent
 * deactivated, illegal transition by then, …) — recorded, notified, never silently applied.
 */
export const EMPLOYEE_ACTION_STATUSES = [
  'scheduled',
  'applied',
  'cancelled',
  'failed',
  'pendingApproval',
] as const;
export const EmployeeActionStatusSchema = z.enum(EMPLOYEE_ACTION_STATUSES);
export type EmployeeActionStatus = z.infer<typeof EmployeeActionStatusSchema>;

// ── Attachments (HR3-C) ──────────────────────────────────────────────────────
//
// The design lists `attachmentFileId` among an action's fields with "files category
// `hr-employee-actions`". Both names are shared with the frontend, so both live here.

/** The Files-service category personnel-action documents are uploaded into. */
export const EMPLOYEE_ACTION_ATTACHMENTS_FILE_CATEGORY = 'hr-employee-actions';

/**
 * The entity type those files are OWNED by (ADR-023), and it is the EMPLOYEE they name, not the
 * action.
 *
 * It has to be: the file is uploaded before the action it will belong to exists, so the action's
 * id cannot be its owner. A type of its own — rather than reusing `employee` — is what keeps the
 * authorizer this phase registers from silently changing the rules for any file already filed
 * against an employee.
 */
export const EMPLOYEE_ACTION_ATTACHMENT_ENTITY_TYPE = 'employeeActionAttachment';

/**
 * Action types that carry salary data and therefore obey compensation redaction — and whose
 * `employment.salary` change entries payroll walks back to price a past period (PY-8).
 *
 * `transfer` is here because one that names a job moves pay that follows the job (P-HR-22). Left
 * out, payroll would never see that change and would price the months before it at the new pay.
 */
export const SALARY_BEARING_ACTION_TYPES: readonly EmployeeActionType[] = [
  'salaryChange',
  'promotion',
  'transfer',
  'hire',
  'rehire',
];

// ── Create schemas (grouped by permission route) ────────────────────────────

const base = {
  /** The date the change takes business effect. Defaults to now; past applies immediately; future ⇒ scheduled. */
  effectiveDate: z.coerce.date().optional(),
  note: z.string().check(utf16Max(1000)).optional(),
  /**
   * The supporting document — a resignation letter, a signed raise approval (HR3-C).
   *
   * Supplied at CREATION, never after, because an action is immutable once written (§3): a
   * scheduled one can only be cancelled, and adding a document to a written record would restate
   * it. Upload through `POST /hr/employees/:id/actions/attachment` FIRST — that endpoint owns the
   * category and the entity reference — then pass the id it returns.
   */
  attachmentFileId: objectId().optional(),
  /** Optimistic concurrency on the EMPLOYEE aggregate (API Standards §6). */
  version: zod3Number().check(integer()).min(0),
};

// What happens to a manager's people (P-ORG-4 §4.5, reporting-lines-design.md) — «يجب أن تظهر رساله».
// Asked of whoever changes the job, place or working branch of somebody others answer to, or records
// their leaving. Only the people with no other direct manager are counted and moved.

const reportsToEmployee = z.object({ toEmployeeId: objectId() }).strict();
const reportsStayVacant = z.object({ leaveVacant: z.literal(true) }).strict();

/** On an exit: another employee takes them, or they stay with the job, vacant. */
export const LeaverReportsDecisionSchema = z
  .union([reportsToEmployee, reportsStayVacant])
  .check(firstCheckedOption());
export type LeaverReportsDecision = z.infer<typeof LeaverReportsDecisionSchema>;

/** On a move they may also follow: «تنتقل معه». */
export const ReportsDecisionSchema = z
  .union([z.object({ follow: z.literal(true) }).strict(), reportsToEmployee, reportsStayVacant])
  .check(firstCheckedOption());
export type ReportsDecision = z.infer<typeof ReportsDecisionSchema>;

/**
 * Required server-side when the person has such reports and the action moves them or ends their
 * service (`REPORTS_DECISION_REQUIRED`); ignored when there is nothing to decide.
 */
const reports = ReportsDecisionSchema.optional();

// Employment group — employee.manageActions
// (a promotion carrying a salary additionally requires employee.manageCompensation server-side).

const PromotionSchema = z
  .object({
    type: z.literal('promotion'),
    jobTitleId: objectId(),
    /** Optional salary revision folded into the promotion. */
    salary: MoneySchema.nullish(),
    reports,
    reason: z.string().check(utf16Max(500)).optional(),
    ...base,
  })
  .strict();

const TransferSchema = z
  .object({
    type: z.literal('transfer'),
    branchId: objectId().optional(),
    departmentId: objectId().optional(),
    /** null clears the section (a department-level placement). */
    sectionId: objectId().nullish(),
    /** null clears the manager. Omitted = unchanged. */
    managerId: objectId().nullish(),
    /**
     * The job the employee holds in the new placement — «فى الإجراءات (نقل) على الموظف إمكانية
     * تعديل المسمي الوظيفي أيضاً». Omitted = unchanged. A move into another department is often a
     * move into another job, and recording it as a transfer plus a promotion would call it a
     * promotion when nobody was promoted. No salary is stated on a transfer; pay that follows the
     * job follows the new one, exactly as on a promotion (P-HR-22), and pay set by hand stays.
     */
    jobTitleId: objectId().optional(),
    reports,
    reason: z.string().check(utf16Max(500)).optional(),
    ...base,
  })
  .strict();
// NOTE: "a transfer must change at least one placement field" is enforced in the service —
// a refined schema cannot be a discriminated-union member (zod v3).

/**
 * «تغيير فرع التشغيل»: the branch the employee works at day to day, apart from the branch they are
 * appointed to (`branchId`, which this never moves). null = back to the appointment branch
 * («نفس فرع التعيين»). Design: docs/12-planning/operating-branch-design.md §5.
 */
const OperatingBranchChangeSchema = z
  .object({
    type: z.literal('operatingBranchChange'),
    operatingBranchId: objectId().nullable(),
    reports,
    reason: z.string().check(utf16Max(500)).optional(),
    ...base,
  })
  .strict();

const ManagerChangeSchema = z
  .object({
    type: z.literal('managerChange'),
    /**
     * «تبعية خاصة»: the one employee this person answers to, whatever the org chart says; null for
     * «الرجوع إلى تبعية الشجرة». Exactly one of this and `managerId` (enforced in the service).
     */
    managerEmployeeId: objectId().nullable().optional(),
    /** The same, naming the manager's login: actions scheduled before the chart had lines. */
    managerId: objectId().nullable().optional(),
    reason: z.string().check(utf16Max(500)).optional(),
    ...base,
  })
  .strict();

const ProbationConfirmSchema = z.object({ type: z.literal('probationConfirm'), ...base }).strict();

const ProbationExtendSchema = z
  .object({
    type: z.literal('probationExtend'),
    newEndDate: z.coerce.date(),
    reason: z.string().check(utf16Max(500)).optional(),
    ...base,
  })
  .strict();

/** Failing probation exits the employee (termination-typed exit; D2 default: not rehirable). */
const ProbationFailSchema = z
  .object({
    type: z.literal('probationFail'),
    reason: z.string().trim().min(1).check(utf16Max(500)),
    eligibleForRehire: z.boolean().default(false),
    reports: LeaverReportsDecisionSchema.optional(),
    ...base,
  })
  .strict();

const SuspendSchema = z
  .object({
    type: z.literal('suspend'),
    reason: z.string().trim().min(1).check(utf16Max(500)),
    /** D6 — checked by default in the UI; HR may untick. */
    disableLogin: z.boolean().default(true),
    ...base,
  })
  .strict();

const ReinstateSchema = z
  .object({
    type: z.literal('reinstate'),
    /** Re-enable a login disabled by the suspension. */
    enableLogin: z.boolean().default(true),
    reason: z.string().check(utf16Max(500)).optional(),
    ...base,
  })
  .strict();

const LeaveStartSchema = z
  .object({
    type: z.literal('leaveStart'),
    reason: z.string().check(utf16Max(500)).optional(),
    ...base,
  })
  .strict();

const LeaveEndSchema = z.object({ type: z.literal('leaveEnd'), ...base }).strict();

/** Correction of an employment FACT (not personal data — those are plain audited edits). */
const DataCorrectionSchema = z
  .object({
    type: z.literal('dataCorrection'),
    /** The only correctable fact for now; extend deliberately. */
    hiringDate: z.coerce.date(),
    reason: z.string().trim().min(1).check(utf16Max(500)),
    ...base,
  })
  .strict();

export const EmploymentActionSchema = z.discriminatedUnion('type', [
  PromotionSchema,
  TransferSchema,
  ManagerChangeSchema,
  ProbationConfirmSchema,
  ProbationExtendSchema,
  ProbationFailSchema,
  SuspendSchema,
  ReinstateSchema,
  LeaveStartSchema,
  LeaveEndSchema,
  DataCorrectionSchema,
  OperatingBranchChangeSchema,
]);
export type EmploymentAction = z.infer<typeof EmploymentActionSchema>;

// Compensation group — employee.manageCompensation

export const CompensationActionSchema = z
  .object({
    type: z.literal('salaryChange'),
    /** null clears the salary (rare; kept symmetric with the offer contract). */
    salary: MoneySchema.nullish(),
    allowances: z.array(AllowanceSchema).max(30).optional(),
    benefits: z
      .array(z.string().min(1).check(utf16Max(200)))
      .max(50)
      .optional(),
    reason: z.string().check(utf16Max(500)).optional(),
    ...base,
  })
  .strict()
  .refine((v) => v.salary !== undefined || v.allowances !== undefined || v.benefits !== undefined, {
    message: 'a salary change must change salary, allowances or benefits',
  });
export type CompensationAction = z.infer<typeof CompensationActionSchema>;

// Exit group — employee.exit

/** The exit's older answer: still read, so an exit scheduled with it applies. New ones send `reports`. */
export const DirectReportsDecisionSchema = z
  .union([
    z.object({ reassignToEmployeeId: objectId() }).strict(),
    z.object({ leaveUnassigned: z.literal(true) }).strict(),
  ])
  .check(firstCheckedOption());
export type DirectReportsDecision = z.infer<typeof DirectReportsDecisionSchema>;

export const ExitActionSchema = z
  .object({
    type: EmployeeExitTypeSchema,
    reason: z.string().check(utf16Max(500)).optional(),
    /** The explicit rehire-eligibility decision recorded at exit (D2). */
    eligibleForRehire: z.boolean(),
    reports: LeaverReportsDecisionSchema.optional(),
    directReports: DirectReportsDecisionSchema.optional(),
    ...base,
  })
  .strict()
  .refine((v) => v.reports === undefined || v.directReports === undefined, {
    path: ['reports'],
    message: 'answer once what happens to the direct reports',
  })
  .refine(
    (v) => v.type !== 'termination' || (v.reason !== undefined && v.reason.trim().length > 0),
    {
      path: ['reason'],
      message: 'a reason is required when terminating an employee',
    },
  );
export type ExitAction = z.infer<typeof ExitActionSchema>;

/**
 * «تعديل» on the profile's «انتهاء الخدمة»: how somebody who has already left was recorded as
 * leaving. It states the three as they should read; what differs is what changes. No effective date:
 * a leaving is not true from a day on, so the correction is always made now.
 */
export const ExitCorrectionSchema = z
  .object({
    type: z.literal('exitCorrection'),
    exitType: EmployeeExitTypeSchema,
    /** Their last day. Not a day still to come, and not before the hire date of that employment. */
    exitDate: z.coerce.date(),
    /** Null when none is stated; a termination always states one. */
    exitReason: z.string().trim().check(utf16Max(500)).nullable(),
    version: base.version,
  })
  .strict()
  .refine((v) => v.exitType !== 'termination' || (v.exitReason ?? '') !== '', {
    path: ['exitReason'],
    message: 'a reason is required when terminating an employee',
  });
export type ExitCorrection = z.infer<typeof ExitCorrectionSchema>;

// Rehire group — employee.rehire (+ employee.rehireOverride when exit said not eligible)

export const RehireActionSchema = z
  .object({
    type: z.literal('rehire'),
    /** Source the new terms from an ACCEPTED offer (returning through a fresh recruitment cycle). */
    jobOfferId: objectId().optional(),
    /** Or supply the terms directly. Exactly one of jobOfferId/terms must be present. */
    terms: DirectEmploymentTermsSchema.optional(),
    /** Defaults to now when omitted. */
    hiringDate: z.coerce.date().optional(),
    /** Reactivate the previous login account (if any) instead of leaving it suspended. */
    reactivateLogin: z.boolean().default(false),
    reason: z.string().check(utf16Max(500)).optional(),
    ...base,
  })
  .strict()
  .refine((v) => (v.jobOfferId === undefined) !== (v.terms === undefined), {
    message: 'provide either jobOfferId or terms (exactly one)',
  });
export type RehireAction = z.infer<typeof RehireActionSchema>;

// Cancel a scheduled action (append-only: status → cancelled).

export const CancelEmployeeActionSchema = z
  .object({
    reason: z.string().check(utf16Max(500)).optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type CancelEmployeeAction = z.infer<typeof CancelEmployeeActionSchema>;

// ── List ─────────────────────────────────────────────────────────────────────

export const ListEmployeeActionsQuerySchema = PaginationQuerySchema.extend({
  type: EmployeeActionTypeSchema.optional(),
  status: EmployeeActionStatusSchema.optional(),
}).strict();
export type ListEmployeeActionsQuery = z.infer<typeof ListEmployeeActionsQuerySchema>;

// ── DTOs ─────────────────────────────────────────────────────────────────────

/**
 * One changed field. `from` is null until the action APPLIES (captured at application time —
 * C1); values are JSON snapshots (ids, money objects, dates as ISO strings).
 */
export interface EmployeeActionChangeDto {
  field: string;
  from: unknown;
  to: unknown;
}

export interface EmployeeActionDto {
  id: string;
  employeeId: string;
  employeeCode: string;
  /** Per-employee monotonic sequence — the total order of the employment history. */
  seq: number;
  type: EmployeeActionType;
  status: EmployeeActionStatus;
  effectiveDate: string;
  /** When the action was actually applied to the snapshot (null while scheduled/cancelled/failed). */
  appliedAt: string | null;
  changes: EmployeeActionChangeDto[];
  reason: string | null;
  note: string | null;
  attachmentFileId: string | null;
  /** Why a scheduled action failed application-time validation. */
  failureReason: string | null;
  /** true when salary-bearing values were redacted (caller lacks employee.viewCompensation). */
  redacted: boolean;
  by: string | null;
  createdAt: string;
  updatedAt: string;
}

// ── Overlap warning (C1) ─────────────────────────────────────────────────────
//
// The design's rule: *"creating an action touching fields a pending scheduled action also
// touches surfaces a WARNING; application order remains strict effective-date order."*
//
// A WARNING, never a refusal — and the distinction is the whole point. A raise scheduled for the
// first and a promotion for the fifteenth both write `employment.salary` and are both perfectly
// ordinary; what is not ordinary is scheduling the second without knowing the first is there.
// The server answers "what would this collide with", the caller decides.
//
// This asks about an action that does NOT exist yet, so the query carries the intended TYPE
// rather than an id.

export const ActionOverlapsQuerySchema = z.object({ type: EmployeeActionTypeSchema }).strict();
export type ActionOverlapsQuery = z.infer<typeof ActionOverlapsQuerySchema>;

/** One pending scheduled action the intended one would meet, and where they meet. */
export interface ActionOverlapDto {
  actionId: string;
  type: EmployeeActionType;
  effectiveDate: string;
  /** The employee fields BOTH write. Never empty — a row with nothing shared is not an overlap. */
  fields: string[];
}
