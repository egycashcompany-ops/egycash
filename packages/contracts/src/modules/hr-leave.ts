// Leave Management contracts (frozen design docs/12-planning/leave-management-design.md).
// Law and policy are DATA: every entitlement amount, approval shape, counting mode and pay
// tier lives on the Leave Type catalog — seeded with Egyptian Labor Law defaults that HR
// verifies before production (decision L4). The balance ledger is append-only truth; the
// balance row is a rebuildable cache and the atomic reservation gate (R1).
import { z } from 'zod';
import {
  integer,
  partialKeepAbsent,
  utf16Max,
  utf16Min,
  zod3CoercedNumber,
  zod3Number,
} from '../common/zod-compat.js';
import { type ApprovalTrailDto } from '../platform/approvals.js';
import { type ScanStatus } from '../platform/files.js';
import { booleanQuery, listQuery, objectId } from '../common/index.js';
import { cairoYmd, isYmd } from '../common/cairo-date.js';
import { LocalizedStringSchema, type LocalizedString } from '../common/localized.js';

// ── Leave Types (the policy catalog, §2 of the frozen design) ───────────────

export const LEAVE_PAY_MODELS = ['paid', 'unpaid', 'tiered'] as const;
export const LeavePayModelSchema = z.enum(LEAVE_PAY_MODELS);
export type LeavePayModel = z.infer<typeof LeavePayModelSchema>;

/** Ordered partial-pay tiers (sick leave): first `days` at `payRate`%, then the next tier. */
export const LeavePayTierSchema = z
  .object({
    days: zod3Number().check(integer()).min(1).max(730),
    payRate: zod3Number().min(0).max(100),
  })
  .strict();
export type LeavePayTier = z.infer<typeof LeavePayTierSchema>;

/**
 * Whose balance a request consumes (R11/C5): `self` = the type's own banked entitlement,
 * `otherType` = another type's balance (casual → annual), `none` = untracked (validated from
 * history — sick/maternity/Hajj/unpaid).
 */
export const LEAVE_BALANCE_SOURCES = ['self', 'otherType', 'none'] as const;
export const LeaveBalanceSourceSchema = z.enum(LEAVE_BALANCE_SOURCES);
export type LeaveBalanceSource = z.infer<typeof LeaveBalanceSourceSchema>;

export const LEAVE_COUNTING_MODES = ['workdays', 'calendarDays'] as const;
export const LeaveCountingModeSchema = z.enum(LEAVE_COUNTING_MODES);
export type LeaveCountingMode = z.infer<typeof LeaveCountingModeSchema>;

export const LEAVE_APPROVAL_SHAPES = ['managerOnly', 'managerThenHr'] as const;
export const LeaveApprovalShapeSchema = z.enum(LEAVE_APPROVAL_SHAPES);
export type LeaveApprovalShape = z.infer<typeof LeaveApprovalShapeSchema>;

export const LEAVE_ATTACHMENT_STAGES = ['beforeApproval', 'atSubmission'] as const;
export const LeaveAttachmentStageSchema = z.enum(LEAVE_ATTACHMENT_STAGES);
export type LeaveAttachmentStage = z.infer<typeof LeaveAttachmentStageSchema>;

export const LEAVE_CARRYOVER_MODES = ['carryAll', 'cap', 'none'] as const;
export const LeaveCarryoverModeSchema = z.enum(LEAVE_CARRYOVER_MODES);
export type LeaveCarryoverMode = z.infer<typeof LeaveCarryoverModeSchema>;

/** Service-years entitlement step: from `afterServiceYears` onward the grant is `days`. */
export const LeaveEntitlementStepSchema = z
  .object({
    afterServiceYears: zod3Number().check(integer()).min(1).max(50),
    days: zod3Number().min(0).max(365),
  })
  .strict();
export type LeaveEntitlementStep = z.infer<typeof LeaveEntitlementStepSchema>;

const leaveTypeConfigFields = {
  payModel: LeavePayModelSchema.default('paid'),
  payTiers: z.array(LeavePayTierSchema).max(10).default([]),
  balanceSource: LeaveBalanceSourceSchema.default('self'),
  /** Required when balanceSource = otherType: the type whose balance is consumed. */
  balanceTypeId: objectId().nullable().default(null),
  /** Banked grant per leave-year; null for untracked types. */
  baseDays: zod3Number().min(0).max(365).nullable().default(null),
  entitlementSteps: z.array(LeaveEntitlementStepSchema).max(10).default([]),
  /** Age-based step (annual: 30 days at age 50 — Egyptian law). */
  ageStepAge: zod3Number().check(integer()).min(18).max(70).nullable().default(null),
  ageStepDays: zod3Number().min(0).max(365).nullable().default(null),
  minServiceMonths: zod3Number().check(integer()).min(0).max(240).default(0),
  gender: z.enum(['male', 'female']).nullable().default(null),
  /** Lifetime cap across the whole service (Hajj 1, maternity 3); null = unlimited. */
  maxPerService: zod3Number().check(integer()).min(1).max(20).nullable().default(null),
  allowedDuringProbation: z.boolean().default(true),
  maxConsecutiveDays: zod3Number().check(integer()).min(1).max(730).nullable().default(null),
  requiresAttachment: z.boolean().default(false),
  attachmentStage: LeaveAttachmentStageSchema.default('beforeApproval'),
  allowHalfDay: z.boolean().default(false),
  countingMode: LeaveCountingModeSchema.default('workdays'),
  affectsEmployeeStatus: z.boolean().default(false),
  /** For unpaid leave: only spans LONGER than this drive the employee to onLeave. */
  statusThresholdDays: zod3Number().check(integer()).min(0).max(365).nullable().default(null),
  approvalShape: LeaveApprovalShapeSchema.default('managerOnly'),
  carryoverMode: LeaveCarryoverModeSchema.default('carryAll'),
  carryoverCapDays: zod3Number().min(0).max(365).nullable().default(null),
  carryoverExpiryMonths: zod3Number().check(integer()).min(1).max(24).nullable().default(null),
  /** L5: how far below zero the balance may go. Default 0 = never negative. */
  negativeCapDays: zod3Number().min(0).max(90).default(0),
  sortOrder: zod3Number().check(integer()).min(0).max(1000).default(0),
};

/** R13 + structural coherence for the catalog. */
const leaveTypeCoherent = (v: {
  affectsEmployeeStatus: boolean;
  allowHalfDay: boolean;
  balanceSource: LeaveBalanceSource;
  balanceTypeId: string | null;
  baseDays: number | null;
  payModel: LeavePayModel;
  payTiers: LeavePayTier[];
}): boolean => {
  if (v.affectsEmployeeStatus && v.allowHalfDay) return false;
  if (v.balanceSource === 'otherType' && v.balanceTypeId === null) return false;
  if (v.balanceSource === 'self' && v.baseDays === null) return false;
  if (v.payModel === 'tiered' && v.payTiers.length === 0) return false;
  return true;
};
const leaveTypeError = {
  message:
    'incoherent type: status-affecting types cannot allow half-days; otherType needs balanceTypeId; banked types need baseDays; tiered pay needs tiers',
};

const LeaveTypeConfigSchema = z.object(leaveTypeConfigFields);

export const CreateLeaveTypeSchema = z
  .object({
    code: z.string().regex(/^[A-Z0-9][A-Z0-9-]{1,19}$/, 'uppercase code, e.g. ANNUAL'),
    name: LocalizedStringSchema,
    ...leaveTypeConfigFields,
  })
  .strict()
  .refine(leaveTypeCoherent, leaveTypeError);
export type CreateLeaveType = z.infer<typeof CreateLeaveTypeSchema>;

/** Partial config update; the SERVICE re-validates coherence on the merged result. */
export const UpdateLeaveTypeSchema = partialKeepAbsent(LeaveTypeConfigSchema)
  .extend({
    name: LocalizedStringSchema.optional(),
    active: z.boolean().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateLeaveType = z.infer<typeof UpdateLeaveTypeSchema>;

export interface LeaveTypeDto {
  id: string;
  code: string;
  name: { ar: string; en: string };
  payModel: LeavePayModel;
  payTiers: LeavePayTier[];
  balanceSource: LeaveBalanceSource;
  balanceTypeId: string | null;
  baseDays: number | null;
  entitlementSteps: LeaveEntitlementStep[];
  ageStepAge: number | null;
  ageStepDays: number | null;
  minServiceMonths: number;
  gender: 'male' | 'female' | null;
  maxPerService: number | null;
  allowedDuringProbation: boolean;
  maxConsecutiveDays: number | null;
  requiresAttachment: boolean;
  attachmentStage: LeaveAttachmentStage;
  allowHalfDay: boolean;
  countingMode: LeaveCountingMode;
  affectsEmployeeStatus: boolean;
  statusThresholdDays: number | null;
  approvalShape: LeaveApprovalShape;
  carryoverMode: LeaveCarryoverMode;
  carryoverCapDays: number | null;
  carryoverExpiryMonths: number | null;
  negativeCapDays: number;
  active: boolean;
  sortOrder: number;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * «إجازة سنوية» is the balance «اعتيادي» and «عارضة» are taken from, never a leave somebody asks
 * for (owner, 2026-12-23: «لأن السنوية هما (الإعتيادي + العارضة) معاً»). The type stays active: the
 * yearly grant and the carryover run on it, and requests filed as «سنوية» before that keep it.
 */
export const ANNUAL_LEAVE_CODE = 'ANNUAL';
export const isRequestableLeaveType = (type: Pick<LeaveTypeDto, 'code'>): boolean =>
  type.code !== ANNUAL_LEAVE_CODE;

/**
 * The leaves whose request names a substitute, «البديل», where HR asked for one (owner, 2026-12-23:
 * «وهو بيقدم الأعتيادى والعارضة يختار من إدارته فى فرعه مين البديل»): regular and casual leave.
 */
export const SUBSTITUTE_LEAVE_CODES: readonly string[] = ['REGULAR', 'CASUAL'];
export const leaveTypeNamesSubstitute = (type: Pick<LeaveTypeDto, 'code'>): boolean =>
  SUBSTITUTE_LEAVE_CODES.includes(type.code);

// ── The leave year ──────────────────────────────────────────────────────────

/**
 * Leave year N runs from 25 December N−1 to 24 December N (owner, 2026-12-23: «رصيد السنة بيبدأ من
 * يوم ٢٥/١٢»). These take and return UTC-midnight date-only values, as leave stores them.
 */
export const leaveYearOf = (dateOnly: Date): number =>
  dateOnly.getUTCFullYear() + (dateOnly.getUTCMonth() === 11 && dateOnly.getUTCDate() >= 25 ? 1 : 0);
export const leaveYearStart = (year: number): Date => new Date(Date.UTC(year - 1, 11, 25));
export const leaveYearEnd = (year: number): Date => new Date(Date.UTC(year, 11, 24));

// ── «مقترح الإجازات السنوية» (§19) ───────────────────────────────────────────

/**
 * The days an employee means to take from what is left of the running leave year's annual balance
 * (owner, 2026-12-31: «كل دا زى مقترح مش بيقلل فعلى .. ولا يتنفذ تلقائي»). It is sent whole each time;
 * no days withdraws it. Nothing is reserved or filed by it.
 */
export const SaveLeavePlanSchema = z
  .object({
    dates: z
      .array(z.string().refine(isYmd, { message: "must be a real 'YYYY-MM-DD' date" }))
      .max(366),
  })
  .strict();
export type SaveLeavePlan = z.infer<typeof SaveLeavePlanSchema>;

/** Days are `YYYY-MM-DD` and working days alone, in order. */
export interface LeavePlanDto {
  /** The leave year's first and last day. */
  from: string;
  to: string;
  /** What is left of the annual balance now. The proposal never changes it. */
  available: number;
  /** The proposed days still ahead: one that passed, or that a leave was filed on, is no longer here. */
  dates: string[];
  /** The days a filed leave of any type takes: waiting, approved or taken. */
  taken: string[];
}

/** One of the people whose leave the reader decides. */
export interface TeamLeavePlanDto extends Pick<LeavePlanDto, 'available' | 'dates' | 'taken'> {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  jobTitle: LocalizedString | null;
  /** Where they work: the operating branch. */
  branch: LocalizedString | null;
  /** When the proposal was last saved; null when there is none. */
  proposedAt: string | null;
}

export interface TeamLeavePlansDto extends Pick<LeavePlanDto, 'from' | 'to'> {
  people: TeamLeavePlanDto[];
}

// ── Work calendar (shared with future Attendance) ───────────────────────────

export const CreateHolidaySchema = z
  .object({ date: z.coerce.date(), name: LocalizedStringSchema })
  .strict();
export type CreateHoliday = z.infer<typeof CreateHolidaySchema>;

export const UpdateHolidaySchema = z
  .object({
    date: z.coerce.date().optional(),
    name: LocalizedStringSchema.optional(),
    active: z.boolean().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateHoliday = z.infer<typeof UpdateHolidaySchema>;

export interface HolidayDto {
  id: string;
  /** Date-only ISO (yyyy-mm-dd) on the Africa/Cairo business calendar (R10). */
  date: string;
  name: { ar: string; en: string };
  /** Switched off, it stays on the list and is an ordinary day everywhere else. */
  active: boolean;
  version: number;
}

export const WorkCalendarQuerySchema = z
  .object({ from: z.coerce.date(), to: z.coerce.date() })
  .strict()
  .refine((v) => v.from <= v.to, { message: 'from must be ≤ to', path: ['to'] });
export type WorkCalendarQuery = z.infer<typeof WorkCalendarQuerySchema>;

export interface WorkCalendarDto {
  /** ISO weekday numbers that are weekly rest days (Mon=1 … Sun=7); Egypt default Fri+Sat = [5,6]. */
  weekendDays: number[];
  /** The ones in force: a holiday switched off is on `GET /hr/holidays` alone. */
  holidays: HolidayDto[];
}

// ── Leave requests (§3 — final status enum C3) ──────────────────────────────

/**
 * `pendingApproval` is the one the ENGINE uses, and the reason it is one word where the other two
 * are two.
 *
 * `pendingManager` and `pendingHr` name the desk a request is sitting on, which only works while
 * there are exactly two desks with those names. A configured chain can run «مدير حركة الفرع ←
 * مدير عام الحركة ← الموارد البشرية», or one rung, or five, and no status word can keep up with
 * that — the rung a request is waiting on is read from its trail, where it is a fact rather than
 * a guess. The two older words stay valid and untouched: requests filed before a chain was written,
 * and requests on a chain nobody staffs, take the manager and HR path and finish on it, which is
 * why this change migrates no rows at all. A request on a chain that nobody can take further goes
 * to `pendingHr` (leave design §16.2).
 */
export const LEAVE_REQUEST_STATUSES = [
  'pendingManager',
  'pendingHr',
  'pendingApproval',
  'approved',
  'active',
  'completed',
  'rejected',
  'cancelled',
] as const;
export const LeaveRequestStatusSchema = z.enum(LEAVE_REQUEST_STATUSES);
export type LeaveRequestStatus = z.infer<typeof LeaveRequestStatusSchema>;

export const LEAVE_PENDING_STATUSES = ['pendingManager', 'pendingHr', 'pendingApproval'] as const;
/** Requests that occupy days (overlap checks + reservation): everything not terminalized. */
export const LEAVE_BLOCKING_STATUSES = [
  'pendingManager',
  'pendingHr',
  'pendingApproval',
  'approved',
  'active',
] as const;

export const CreateLeaveRequestSchema = z
  .object({
    /** Only with `leave.requestForOthers`; omitted = the caller's own employee record. */
    employeeId: objectId().optional(),
    typeId: objectId(),
    startDate: z.coerce.date(),
    endDate: z.coerce.date(),
    /** First day is a half-day (type must allow half-days — R13 keeps these off status-affecting types). */
    halfDayStart: z.boolean().default(false),
    /** Last day is a half-day. */
    halfDayEnd: z.boolean().default(false),
    reason: z.string().check(utf16Max(1000)).optional(),
    /** The colleague who covers, where HR asks for one (`LeaveEligibilityDto.substitute`). */
    substituteEmployeeId: objectId().optional(),
  })
  .strict()
  .refine((v) => v.startDate <= v.endDate, {
    message: 'startDate must be ≤ endDate',
    path: ['endDate'],
  })
  .refine(
    (v) => !(v.halfDayStart && v.halfDayEnd && v.startDate.getTime() === v.endDate.getTime()),
    {
      message: 'a single day cannot be two half-days',
      path: ['halfDayEnd'],
    },
  );
export type CreateLeaveRequest = z.infer<typeof CreateLeaveRequestSchema>;

export const DecideLeaveRequestSchema = z
  .object({
    comment: z.string().check(utf16Max(1000)).optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type DecideLeaveRequest = z.infer<typeof DecideLeaveRequestSchema>;

/** HR hands a request that waits at its step to the employee's manager (leave design §18). */
export const HandLeaveToManagerSchema = z
  .object({ version: zod3Number().check(integer()).min(0) })
  .strict();
export type HandLeaveToManager = z.infer<typeof HandLeaveToManagerSchema>;

export const CancelLeaveRequestSchema = z
  .object({
    reason: z.string().check(utf16Max(500)).optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type CancelLeaveRequest = z.infer<typeof CancelLeaveRequestSchema>;

export const ReturnLeaveRequestSchema = z
  .object({ actualReturnDate: z.coerce.date(), version: zod3Number().check(integer()).min(0) })
  .strict();
export type ReturnLeaveRequest = z.infer<typeof ReturnLeaveRequestSchema>;

// ── The substitute, «البديل» (leave design §17) ─────────────────────────────

/**
 * Where a request's substitute stands.
 *
 * - `missing`: HR asks for one and none was named, because nobody was available or HR filed the leave
 *   without one. The manager names one.
 * - `pending`: the employee chose, and the colleague has not answered.
 * - `accepted` / `declined`: the colleague's answer. After a refusal the manager names another.
 * - `assigned`: the manager named them, which needs no answer.
 *
 * None of them holds the leave back: an approval stands whatever the substitute said.
 */
export const LEAVE_SUBSTITUTE_STATES = [
  'missing',
  'pending',
  'accepted',
  'declined',
  'assigned',
] as const;
export type LeaveSubstituteState = (typeof LEAVE_SUBSTITUTE_STATES)[number];

/** The request's substitute. `employee*` are null only while it is `missing`. */
export interface LeaveSubstituteDto {
  state: LeaveSubstituteState;
  employeeId: string | null;
  employeeCode: string | null;
  employeeName: string | null;
  /** What the colleague wrote with their answer. */
  comment: string | null;
  answeredAt: string | null;
}

/**
 * A colleague who may be named, with no leave on those days: of the employee's department in their
 * branch when the employee chooses, of the whole branch when the manager names one.
 */
export interface LeaveSubstituteCandidateDto {
  employeeId: string;
  code: string;
  name: string;
  jobTitle: { ar: string; en: string } | null;
  department: { ar: string; en: string } | null;
}

/** The colleague's own answer to being named. */
export const AnswerLeaveSubstituteSchema = z
  .object({ accept: z.boolean(), comment: z.string().check(utf16Max(1000)).optional() })
  .strict();
export type AnswerLeaveSubstitute = z.infer<typeof AnswerLeaveSubstituteSchema>;

/**
 * The manager names the substitute, or another one, while the request is pending. `state` is where
 * the substitute stood on the page they read: the colleague's answer does not move the version, and
 * a refusal nobody has seen is not written over.
 */
export const AssignLeaveSubstituteSchema = z
  .object({
    employeeId: objectId(),
    state: z.enum(LEAVE_SUBSTITUTE_STATES),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type AssignLeaveSubstitute = z.infer<typeof AssignLeaveSubstituteSchema>;

/** Who of a department names a substitute: nobody (the default), everybody, or the jobs chosen. */
export const LEAVE_SUBSTITUTE_CHOOSERS = ['nobody', 'everybody', 'jobs'] as const;
export type LeaveSubstituteChoosers = (typeof LEAVE_SUBSTITUTE_CHOOSERS)[number];

export const UpdateLeaveSubstituteDepartmentSchema = z
  .object({
    choosers: z.enum(LEAVE_SUBSTITUTE_CHOOSERS),
    /** The jobs that name one; given with `jobs` and only then. */
    jobTitleIds: z.array(objectId()).max(200).default([]),
  })
  .strict()
  .refine((v) => (v.choosers === 'jobs') === v.jobTitleIds.length > 0, {
    message: 'jobTitleIds are given with choosers = jobs, and only then',
    path: ['jobTitleIds'],
  });
export type UpdateLeaveSubstituteDepartment = z.infer<typeof UpdateLeaveSubstituteDepartmentSchema>;

/** One company department on «البديل في الإجازات», in every branch that has it. */
export interface LeaveSubstituteDepartmentDto {
  departmentCatalogId: string;
  name: { ar: string; en: string };
  choosers: LeaveSubstituteChoosers;
  jobTitleIds: string[];
  /** The jobs to choose from: the department's own, the ones held in it, and the ones chosen. */
  jobs: { id: string; name: { ar: string; en: string } }[];
}
export interface LeaveSubstituteDepartmentsDto {
  rows: LeaveSubstituteDepartmentDto[];
}

/** What the reader of a request's page may do on it now. */
export interface LeaveRequestViewerDto {
  /**
   * `substitute` opens the request only because they were named on it. They are sent who, which leave
   * and which days, and not the reason, the files or the approvals.
   */
  as: 'reader' | 'substitute';
  /** The step the request waits on is theirs to decide. Never on their own leave. */
  mayDecide: boolean;
  mayAnswerSubstitute: boolean;
  mayAssignSubstitute: boolean;
  /**
   * Who HR would hand the request to (§18): the people who decide for the employee now, by name.
   * Empty when nobody does; null when handing it over is not this reader's to do, or not possible.
   */
  handsTo: LocalizedString[] | null;
}

export const ListLeaveRequestsQuerySchema = z
  .object({
    page: zod3CoercedNumber().check(integer()).min(1).default(1),
    pageSize: zod3CoercedNumber().check(integer()).min(1).max(100).default(20),
    /** Status and type are LISTS — «هنخلي كل الفلترز multi» — each ORed; one value still parses. */
    status: listQuery(LeaveRequestStatusSchema),
    typeId: listQuery(objectId()),
    employeeId: objectId().optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    sortBy: z.enum(['createdAt', 'startDate']).optional(),
    sortDir: z.enum(['asc', 'desc']).optional(),
  })
  .strict();
export type ListLeaveRequestsQuery = z.infer<typeof ListLeaveRequestsQuerySchema>;

export const LeaveCalendarQuerySchema = WorkCalendarQuerySchema;
export type LeaveCalendarQuery = WorkCalendarQuery;

/**
 * Who decided a step of the two-desk record (`approvals`). `officer` is the status officer who
 * records «إجازة» for a day nobody punched and approves it in the same call (status officers
 * design §4.6); it is never a step a request waits on, so `pendingStep` does not take it.
 */
export const LEAVE_APPROVAL_STEP_NAMES = ['manager', 'hr', 'officer'] as const;
export type LeaveApprovalStepName = (typeof LEAVE_APPROVAL_STEP_NAMES)[number];

/**
 * Who recorded a request on the employee's behalf by a path of its own, the absences page: a status
 * officer, whose record is final, or the manager, whose waits for HR. Null on every request filed
 * through the leave form, the employee's own and HR's on-behalf filing alike.
 */
export const LEAVE_RECORDED_BY = ['statusOfficer', 'manager'] as const;
export type LeaveRecordedBy = (typeof LEAVE_RECORDED_BY)[number];

/** One decided approval step — the ADR-011 workflow-instance history shape. */
export interface LeaveApprovalStepDto {
  step: LeaveApprovalStepName;
  deciderUserId: string;
  decision: 'approved' | 'rejected';
  comment: string | null;
  at: string;
}

/** R5 — outcome of driving leaveStart/leaveEnd for status-affecting types. */
export const LEAVE_STATUS_DRIVE_OUTCOMES = ['pending', 'applied', 'failed', 'skipped'] as const;
export type LeaveStatusDriveOutcome = (typeof LEAVE_STATUS_DRIVE_OUTCOMES)[number];

export interface LeaveRequestDto {
  id: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  branchId: string | null;
  departmentId: string | null;
  sectionId: string | null;
  typeId: string;
  typeCode: string;
  status: LeaveRequestStatus;
  startDate: string;
  endDate: string;
  halfDayStart: boolean;
  halfDayEnd: boolean;
  /** Frozen at submission (R7): calendar/type edits never recompute a request. */
  days: number;
  reason: string | null;
  attachments: string[];
  approvals: LeaveApprovalStepDto[];
  /**
   * The step the request is waiting on — the two-desk machine's own word.
   *
   * Null while the ENGINE is running a request, where the question has no two-word answer: read
   * `approvalTrail.currentStep` instead, which names an index into a chain the company configured.
   * A request the chain handed to HR reads `hr`.
   */
  pendingStep: 'manager' | 'hr' | null;
  /**
   * The configured chain and how far it has got — null when the request has no engine entries
   * and is not on the chain.
   *
   * Carries what THIS reader may do about it, which is why it is on the request's own DTO rather
   * than a second call: a screen that had to ask twice would draw the buttons a moment after the
   * request, and the gap is where a reader clicks a button that was never his.
   */
  approvalTrail: ApprovalTrailDto | null;
  actualReturnDate: string | null;
  statusDriveOutcome: LeaveStatusDriveOutcome | null;
  cancelReason: string | null;
  /** Null unless the request was recorded by a path of its own (`LEAVE_RECORDED_BY`). */
  recordedBy: LeaveRecordedBy | null;
  /** Null when HR asks for no substitute on this leave. */
  substitute: LeaveSubstituteDto | null;
  /** On the request's own page, and in the answers of its two substitute routes; null elsewhere. */
  viewer: LeaveRequestViewerDto | null;
  createdBy: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * A request filed after its first day, which carries a note saying so (owner, 2026-12-23: «يقدر يقدم
 * على أجازة بفترة سابقة عادي (بس تتكتبله كملحوظة)»). Read from the two dates; nothing is stored.
 */
export const isPastPeriodLeave = (span: { startDate: string; filedAt: string }): boolean =>
  span.startDate < cairoYmd(new Date(span.filedAt));

// ── Balances & ledger (§4) ──────────────────────────────────────────────────

export const LEAVE_LEDGER_KINDS = [
  'grant',
  'carryover',
  'reserve',
  'consume',
  'release',
  'adjust',
  'expire',
] as const;
export const LeaveLedgerKindSchema = z.enum(LEAVE_LEDGER_KINDS);
export type LeaveLedgerKind = z.infer<typeof LeaveLedgerKindSchema>;

/** Frozen Payroll read contract (R7): pay split of consumed days, snapshotted at consumption. */
export interface LeavePaidBreakdownDto {
  days: number;
  payRate: number;
}

export interface LeaveLedgerEntryDto {
  id: string;
  employeeId: string;
  /** What the absence was (reporting). */
  typeId: string;
  /** Whose balance it hits (accounting, R11); null for untracked consumption. */
  balanceTypeId: string | null;
  year: number;
  kind: LeaveLedgerKind;
  days: number;
  requestId: string | null;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  paidBreakdown: LeavePaidBreakdownDto[];
  note: string | null;
  by: string | null;
  createdAt: string;
}

export interface LeaveBalanceDto {
  typeId: string;
  typeCode: string;
  year: number;
  granted: number;
  carriedOver: number;
  adjusted: number;
  reserved: number;
  consumed: number;
  available: number;
}

export const AdjustLeaveBalanceSchema = z
  .object({
    typeId: objectId(),
    year: zod3Number().check(integer()).min(2000).max(2100),
    /** Signed, half-day granularity. */
    days: zod3Number()
      .refine((d) => d !== 0 && Number.isInteger(d * 2), {
        message: 'non-zero, in half-day steps',
      }),
    reason: z.string().check(utf16Min(3)).check(utf16Max(500)),
  })
  .strict();
export type AdjustLeaveBalance = z.infer<typeof AdjustLeaveBalanceSchema>;

export const LeaveBalancesQuerySchema = z
  .object({ year: zod3CoercedNumber().check(integer()).min(2000).max(2100).optional() })
  .strict();
export type LeaveBalancesQuery = z.infer<typeof LeaveBalancesQuerySchema>;

export const LeaveLedgerQuerySchema = z
  .object({
    typeId: objectId().optional(),
    year: zod3CoercedNumber().check(integer()).min(2000).max(2100).optional(),
    page: zod3CoercedNumber().check(integer()).min(1).default(1),
    pageSize: zod3CoercedNumber().check(integer()).min(1).max(100).default(20),
  })
  .strict();
export type LeaveLedgerQuery = z.infer<typeof LeaveLedgerQuerySchema>;

// ── Eligibility preflight (powers live wizard validation) ───────────────────

export const LeaveEligibilityQuerySchema = z
  .object({
    typeId: objectId(),
    start: z.coerce.date(),
    end: z.coerce.date(),
    // `booleanQuery`, not `z.coerce.boolean()`: the request form always sends both flags, and
    // coercion read `false` as true — a "half-days not allowed" refusal on every type without them.
    halfDayStart: booleanQuery().optional(),
    halfDayEnd: booleanQuery().optional(),
  })
  .strict()
  .refine((v) => v.start <= v.end, { message: 'start must be ≤ end', path: ['end'] });
export type LeaveEligibilityQuery = z.infer<typeof LeaveEligibilityQuerySchema>;

export interface LeaveRuleViolationDto {
  rule: string;
  /** Hard rules always block; soft rules block self-service but HR on-behalf may override (L8). */
  severity: 'hard' | 'soft';
  detail: string | null;
}

export interface LeaveEligibilityDto {
  days: number;
  /** Balance figures for banked sources; null for untracked types. */
  available: number | null;
  balanceAfter: number | null;
  violations: LeaveRuleViolationDto[];
  /**
   * The colleagues to choose the substitute from, or null when this employee names none for this
   * leave. An empty list is «nobody is available», and the manager names one.
   */
  substitute: { candidates: LeaveSubstituteCandidateDto[] } | null;
}

/** Migration §12 ③ — an employee left `onLeave` by manual actions, with no leave request. */
export interface UnreconciledLeaveDto {
  employeeId: string;
  code: string;
  fullNameAr: string;
}

// ── Events (ADR-008 `<module>.<entity>.<event>`) ────────────────────────────

export const HrLeaveEvents = {
  Requested: 'hr.leave.requested',
  Decided: 'hr.leave.decided',
  Cancelled: 'hr.leave.cancelled',
  Started: 'hr.leave.started',
  Ended: 'hr.leave.ended',
  BalanceAdjusted: 'hr.leave.balanceAdjusted',
} as const;
export type HrLeaveEventName = (typeof HrLeaveEvents)[keyof typeof HrLeaveEvents];

export const HrHolidayEvents = {
  /** Which dates are public holidays changed: one added, moved, switched on or off, or removed. */
  Changed: 'hr.holiday.changed',
} as const;
export type HrHolidayEventName = (typeof HrHolidayEvents)[keyof typeof HrHolidayEvents];

/** `dates`: each date that became a holiday or stopped being one, date-only ISO (yyyy-mm-dd). */
export const HolidayChangedPayloadV1 = z.object({
  holidayId: objectId(),
  dates: z.array(z.string()),
});

export const LeaveRequestedPayloadV1 = z.object({
  requestId: objectId(),
  employeeId: objectId(),
  code: z.string(),
  typeId: objectId(),
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
});

export const LeaveDecidedPayloadV1 = z.object({
  requestId: objectId(),
  employeeId: objectId(),
  // `officer` was added within V1: a new value is additive (event catalog, explicit versioning).
  step: z.enum(LEAVE_APPROVAL_STEP_NAMES),
  decision: z.enum(['approved', 'rejected']),
});

/** The Attendance feed: dated absence span with half-day detail. */
export const LeaveSpanPayloadV1 = z.object({
  requestId: objectId(),
  employeeId: objectId(),
  code: z.string(),
  typeId: objectId(),
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
  halfDayStart: z.boolean(),
  halfDayEnd: z.boolean(),
});

/** Fires on EVERY transition to `cancelled` — user/HR cancellation and exit settlement alike. */
export const LeaveCancelledPayloadV1 = z.object({
  requestId: objectId(),
  employeeId: objectId(),
});

/** Manual balance correction (`leave.adjustBalances`); `days` is signed. */
export const LeaveBalanceAdjustedPayloadV1 = z.object({
  employeeId: objectId(),
  typeId: objectId(),
  year: zod3Number().check(integer()),
  days: zod3Number(),
});

// ── Notification templates (§9) ─────────────────────────────────────────────

/** Files-service category leave attachments (medical certificates, …) live under. */
export const LEAVE_ATTACHMENTS_FILE_CATEGORY = 'hr-leave-attachments';

/** What that category takes: a scanned or saved PDF, or a photo of the paper. */
export const LEAVE_ATTACHMENT_MIMES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;
export const LEAVE_ATTACHMENT_MAX_MB = 10;

/**
 * One file on a leave request (a medical certificate, a supporting paper), as
 * `GET /hr/leave-requests/:id/attachments` lists it for whoever may open the request. Its bytes are
 * `GET /hr/leave-requests/:id/attachments/:fileId`; a file still being scanned or found infected
 * (`scanStatus` pending | blocked) is not served.
 */
export interface LeaveAttachmentDto {
  id: string;
  name: string;
  mime: string;
  size: number;
  uploadedAt: string;
  scanStatus: ScanStatus;
}

// ── Declared settings (C2 — calendar facts are org-level configuration) ─────

export const HrLeaveSettingKeys = {
  /** ISO weekdays (Mon=1…Sun=7) that are weekly rest days. Egypt default: [5, 6] (Fri+Sat). */
  WeekendDays: 'hr.workCalendar.weekendDays',
  /** Days a request may sit pending before the daily reminder nudges its approver. */
  ApprovalReminderDays: 'hr.leave.approvalReminderDays',
  /** Entitlement service-years count TOTAL employed service across employment periods (§4). */
  ServiceAcrossPeriods: 'hr.leave.serviceAcrossPeriods',
} as const;

export const HrLeaveTemplates = {
  RequestSubmitted: 'hr.leave.requestSubmitted',
  RequestApproved: 'hr.leave.requestApproved',
  RequestRejected: 'hr.leave.requestRejected',
  RequestCancelled: 'hr.leave.requestCancelled',
  ApprovalReminder: 'hr.leave.approvalReminder',
  ReturnDue: 'hr.leave.returnDue',
  LongLeaveStarted: 'hr.leave.longLeaveStarted',
  BalanceAdjusted: 'hr.leave.balanceAdjusted',
  SubstituteRequested: 'hr.leave.substituteRequested',
  SubstituteAssigned: 'hr.leave.substituteAssigned',
  SubstituteDeclined: 'hr.leave.substituteDeclined',
  SubstituteConfirmed: 'hr.leave.substituteConfirmed',
  SubstituteReleased: 'hr.leave.substituteReleased',
} as const;
export type HrLeaveTemplateKey = (typeof HrLeaveTemplates)[keyof typeof HrLeaveTemplates];
