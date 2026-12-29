// HR / Attendance — contracts for the frozen design (docs/12-planning/attendance-module-design.md,
// v1.1, decisions D1–D11 settled by the owner on 2026-08-12).
//
// Attendance answers one question per employee per day: were they where they were meant to be,
// for as long as they were meant to be? These contracts carry the vocabulary of that answer —
// QUANTITIES AND FACTS ONLY. Nothing here prices a minute: lateness tiers, overtime multipliers
// and every other monetary rule belong to Payroll (D4/D5), which reads frozen daily rows through
// the §15.1 feed contract and never re-derives attendance from punches (D10).
import { z } from 'zod';
import {
  firstCheckedOption,
  integer,
  partialKeepAbsent,
  utf16Max,
  utf16Min,
  validBeforeTransform,
  zod3CoercedNumber,
  zod3Number,
  zod3Record,
} from '../common/zod-compat.js';
import { listQuery, objectId, PaginationQuerySchema, ymdOf, type LocalizedString } from '../common/index.js';
// Provenance is one vocabulary across HR, declared where employment lives (P-HR-22, D-JOB-4).
// One direction only: employment knows nothing about attendance.
import { type JobValueSource } from './hr-employee.js';

// ── Closed vocabularies ─────────────────────────────────────────────────────

/**
 * One enum, one value per day (§2) — no parallel set of booleans.
 *
 * `checkedIn` IS A PRESENCE, and that is the whole point of it. The branch devices say that 70–90%
 * of employees scan once, when they arrive, and never scan out: on this payroll that is the normal
 * shape of a working day, not a fault. Those days used to derive as `incomplete`, which carried a
 * warning tone on screen and priced at nothing — so the common case looked like an error and the
 * month came out short. `checkedIn` records exactly what is known: the person was here, from this
 * time, and the hours are unknown. It counts as an attended day.
 *
 * `incomplete` STAYS, and nothing produces it any more. Rows written before this change carry it,
 * and a value that exists in the database must keep existing in the vocabulary that reads it —
 * dropping it would turn a year of stored days into values this enum cannot name. A recompute of
 * an unfrozen day rewrites it to `checkedIn`; a frozen one keeps it, and is deliberately priced
 * exactly as it was priced when the month closed (`attendance-quantities.ts`).
 *
 * `pending` IS THE DAY NOBODY HAS CONCLUDED YET. It is written only while a work date is still
 * being lived: an employee who was expected today and has not scanned is not absent at ten in the
 * morning, and a row that says `absent` at ten in the morning is a false statement that the
 * payroll feed would carry onward. `pending` says what is actually known — expected, nothing seen
 * so far — and it is PAYROLL-NEUTRAL BY CONSTRUCTION: it appears in no quantity group in
 * `attendance-quantities.ts`, so it contributes zero to every quantity, and a month cannot be
 * frozen until it has passed, by which time the nightly pass has written `absent`.
 *
 * `noSchedule` IS "NOBODY HAS SAID WHEN THIS PERSON WORKS", and it exists because that was being
 * reported as «يوم راحة». An employee with no shift assignment and no default pattern used to
 * derive `dayOff` on a Tuesday — a positive claim that the company owed them no work that day,
 * which nobody had made. It is a gap in the schedule, not a rest day, and HR can act on it only if
 * the screen says which one it is.
 *
 * A REST DAY HAS EXACTLY THREE SOURCES, and none of them is silence: the work calendar, which
 * yields `weekend` (for whoever did not scan on it) or `holiday`; a shift that genuinely does not run that day; and somebody who
 * DECIDED the day was one — a `markRest` decision («راحة»), which derives `dayOff` with the
 * `overriddenByManager` flag. That decision is the only thing that derives `dayOff`. A stored
 * `dayOff` without the flag is a row written before `noSchedule` existed, and it stays nameable for
 * the same reason `incomplete` does.
 *
 * It is payroll-neutral for the same reason `dayOff` was: in no quantity group, contributing zero.
 *
 * `pending` is never the FINAL answer for a date, and the read paths enforce that: once the work date is
 * in the past a stored `pending` reads as `absent`, because the day ended and nobody arrived. This
 * matters because the branch servers only recompute employees who scanned, so a no-show's row is
 * never rewritten during the day and sits at `pending` until the nightly pass — the resolution is
 * a read-time rule precisely so that gap is invisible to whoever is looking.
 *
 * `noRecord` IS "ECMS HAS NOTHING TO SAY ABOUT THIS PERSON ON THIS DAY", and it exists because the
 * alternative was to say nothing at all. A read path used to answer `null` for an employed person
 * with no stored row on a past date and the caller DROPPED THE LINE, so a daily sheet for any past
 * date listed only the handful of people a recompute happened to have run for — four or five names
 * out of a hundred — and every count beneath it counted those four or five. The people a sheet is
 * opened to find were the ones it could not show.
 *
 * It is NOT an absence, and that distinction is the reason it is its own value rather than
 * `absent`. An absence is a conclusion: the person was due and did not come. No row means the
 * engine never drew a conclusion — most often because the punches arrived but nothing re-derived
 * the days, which is exactly what a pending backfill looks like. Writing «غائب» there would put a
 * claim on screen that nobody made, against two years of history, and payroll would carry it.
 *
 * So it is payroll-neutral by construction, in no quantity group, contributing zero — and it is
 * NEVER STORED. The engine does not produce it; only the read-time resolution does, for a day it
 * found no row for. The moment a recompute concludes that day the row says what it really was.
 *
 */
export const ATTENDANCE_DAY_STATUSES = [
  'present',
  'checkedIn',
  /**
   * A check-out with no check-in before it that day — «انصراف فقط». The device said the person
   * pressed Check-out, so the scan is the DEPARTURE; reading it as an arrival (which this did when
   * no `in` existed) put a leaving time in the «حضور» column. Like `checkedIn`, a presence with
   * unknown hours: every figure blank.
   */
  'checkedOut',
  'late',
  'earlyLeave',
  'lateAndEarly',
  'pending',
  'absent',
  'onLeave',
  'weekend',
  'holiday',
  'incomplete',
  'dayOff',
  'noSchedule',
  'noRecord',
  /**
   * «بدل» — a day off given in place of a day the person worked (D-SO-3), from a `markSubstitute`
   * decision that names the day it replaces (`substituteFor`). Like `dayOff`, a day nobody owed
   * work: payroll-neutral, in no quantity group, and not expected of the person. Its own value
   * rather than `dayOff` because the owner keeps «بدل» apart from «راحة», and a later «بدل»
   * balance has to be able to count it.
   */
  'substituteDay',
  /**
   * «مأمورية» — the person worked for the company away from their post, from a `markMission`
   * decision. An ATTENDED day by the owner's ruling (E-1, 2026-12-14): 1 in `attendedDays` and 0
   * worked minutes, as a `checkedIn` day is, because a mission has no punches to measure.
   */
  'mission',
  /**
   * «أخرى» — something none of the others says, from a status officer's `markOther` decision, whose
   * written reason says it (owner, 2026-12-29). Neither an attendance nor an absence: payroll-neutral,
   * in no quantity group and not expected of the person, as `dayOff` is.
   */
  'other',
] as const;
export const AttendanceDayStatusSchema = z.enum(ATTENDANCE_DAY_STATUSES);
export type AttendanceDayStatus = z.infer<typeof AttendanceDayStatusSchema>;

/**
 * Where a punch came from (D1). `web` is declared because the design reserves it behind
 * `hr.attendance.selfPunchEnabled` (default OFF) — recording it is refused while the setting is
 * off, so the enum value exists before any surface produces it.
 */
/**
 * Where a punch came from (D12.3, D12.4 — AT-D2).
 *
 * `regularization` IS ITS OWN SOURCE, and separating it from `manual` is the whole of this
 * change. An approved correction travels request → manager → HR before a single minute is
 * written; a `manual` row is somebody typing a time. Until AT-D2 both wrote `manual`, so the two
 * were INDISTINGUISHABLE in the data and raised the same day flag — and under a device-first
 * model (D12.1) that matters, because the only legitimate non-device punch is an approved
 * correction. A reader could not tell the one from the other.
 *
 * NOTHING OUTSIDE THE REGULARIZATION SERVICE MAY CLAIM IT. `RecordPunchSchema` still accepts only
 * `manual` and `web`, so a caller cannot dress a hand-entry up as an approved decision — the
 * source is written by the code that owns the approval, never supplied by a request.
 *
 * `mobile` is the phone check-in (D13, 2026-11-29, hr-attendance-mobile.ts): written ONLY by the
 * phone punch service, after the fingerprint, the phone's own key and the area were all verified —
 * never claimable by `RecordPunchSchema`, exactly like `regularization`. (One block, not a second
 * one under this: TypeScript hands a declaration only its last doc comment, and the rationale for
 * `regularization` above would drop out of every hover.)
 */
export const ATTENDANCE_PUNCH_SOURCES = [
  'device',
  'manual',
  'regularization',
  'web',
  'mobile',
] as const;
export const AttendancePunchSourceSchema = z.enum(ATTENDANCE_PUNCH_SOURCES);
export type AttendancePunchSource = z.infer<typeof AttendancePunchSourceSchema>;

/** Devices that only log presence report `unknown`; the engine pairs first-in / last-out. */
export const ATTENDANCE_PUNCH_DIRECTIONS = ['in', 'out', 'unknown'] as const;
export const AttendancePunchDirectionSchema = z.enum(ATTENDANCE_PUNCH_DIRECTIONS);
export type AttendancePunchDirection = z.infer<typeof AttendancePunchDirectionSchema>;

/**
 * Signals for review, never inputs to arithmetic (§15.1). Closed vocabulary, extended only by
 * contract change: `crossBranchPunch` (D8 — a punch's branch differed from the employee's),
 * `manualPunch` (at least one punch was hand-entered rather than device-recorded), and
 * `regularizedPunch` (AT-D2 — at least one punch came from an APPROVED correction).
 *
 * THE THIRD IS A CONTRACT CHANGE MADE ON PURPOSE, by the rule this comment already stated. Before
 * AT-D2 an approved two-step correction raised `manualPunch`, so a day fixed through manager and
 * HR approval looked on review exactly like a day somebody typed by hand. They are not the same
 * signal and a reviewer should not have to guess which one they are looking at.
 */
export const ATTENDANCE_DAY_FLAGS = [
  'crossBranchPunch',
  'manualPunch',
  'regularizedPunch',
  /**
   * A decision that settles the day outright (a manager's `markAbsent` since stage 3, and
   * `markRest`, `markSubstitute`, `markMission` and `markOther`) decided it instead of the evidence. The device
   * punches are NOT deleted — they stay visible and superseded by nothing — so the flag is what
   * tells a reviewer that the status they are reading was a judgement rather than a derivation.
   * `markPresent` and `editTimes` need no flag of their own: they write manual punches and so
   * already raise `manualPunch`.
   */
  'overriddenByManager',
  /**
   * The person pressed Check-in or Check-out more than once that day. Only the FIRST check-in and
   * the FIRST check-out after it are counted; every other scan is a repeat. A filter for HR — the
   * daily sheet, day lists and KPIs never show it as a warning; the employee's scan log does.
   */
  'repeatedPunches',
] as const;
export const AttendanceDayFlagSchema = z.enum(ATTENDANCE_DAY_FLAGS);
export type AttendanceDayFlag = z.infer<typeof AttendanceDayFlagSchema>;

// ── Shifts (D2) ─────────────────────────────────────────────────────────────

/** `HH:mm`, 24-hour. Times are Cairo wall-clock; the date they attach to is the work date (D3). */
const timeOfDay = () => z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'expected HH:mm');

const ShiftConfigSchema = z.object({
  name: z
    .object({
      ar: z.string().min(1).check(utf16Max(200)),
      en: z.string().min(1).check(utf16Max(200)),
    })
    .strict(),
  startTime: timeOfDay(),
  endTime: timeOfDay(),
  /** A night shift: `endTime` falls on the calendar day after `startTime`'s (D3). */
  crossesMidnight: z.boolean().default(false),
  breakMinutes: zod3Number().check(integer()).min(0).max(480).default(0),
  graceInMinutes: zod3Number().check(integer()).min(0).max(240).default(0),
  graceOutMinutes: zod3Number().check(integer()).min(0).max(240).default(0),
  /**
   * Thresholds carried as shift CONFIG for downstream interpretation (half/full-day rules are a
   * pricing concern). The v1 engine records minutes and does not classify against these.
   */
  minMinutesForFullDay: zod3Number().check(integer()).min(0).max(1440).default(0),
  minMinutesForHalfDay: zod3Number().check(integer()).min(0).max(1440).default(0),
  active: z.boolean().default(true),
  sortOrder: zod3Number().check(integer()).min(0).max(10_000).default(0),
});

export const CreateShiftSchema = ShiftConfigSchema.extend({
  /** Uppercase mnemonic (`GENERAL`, `NIGHT-A`) — unique, referenced by assignments forever. */
  code: z
    .string()
    .trim()
    .check(utf16Min(2))
    .check(utf16Max(30))
    .regex(/^[A-Z][A-Z0-9-]*$/, 'expected an uppercase code'),
})
  .strict()
  .superRefine((v, ctx) => {
    if (!v.crossesMidnight && v.endTime <= v.startTime) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endTime'],
        message: 'a same-day shift must end after it starts (crossesMidnight for night shifts)',
      });
    }
    if (v.crossesMidnight && v.endTime >= v.startTime) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['crossesMidnight'],
        message: 'a midnight-crossing shift must end before its start time on the next day',
      });
    }
  });
export type CreateShift = z.infer<typeof CreateShiftSchema>;

/** Same coherence rules re-checked in the service against the MERGED result (leave-types idiom). */
export const UpdateShiftSchema = partialKeepAbsent(ShiftConfigSchema)
  .extend({ version: zod3Number().check(integer()).min(0) })
  .strict();
export type UpdateShift = z.infer<typeof UpdateShiftSchema>;

export interface ShiftDto {
  id: string;
  code: string;
  name: LocalizedString;
  startTime: string;
  endTime: string;
  crossesMidnight: boolean;
  breakMinutes: number;
  graceInMinutes: number;
  graceOutMinutes: number;
  minMinutesForFullDay: number;
  minMinutesForHalfDay: number;
  active: boolean;
  sortOrder: number;
  version: number;
  createdAt: string;
  updatedAt: string;
}

// ── Shift assignments (D2) ──────────────────────────────────────────────────

export const CreateShiftAssignmentSchema = z
  .object({
    employeeId: objectId(),
    shiftId: objectId(),
    /** Date-only, Cairo calendar. */
    fromDate: z.coerce.date(),
    /**
     * Omitted/null = the open interval (the current assignment; one per employee). A bounded
     * interval — down to a single day — is an override that wins over the open one (D2).
     */
    toDate: z.coerce.date().nullish(),
    note: z.string().check(utf16Max(500)).optional(),
  })
  .strict()
  .refine((v) => v.toDate == null || v.toDate >= v.fromDate, {
    path: ['toDate'],
    message: 'toDate must be on or after fromDate',
  });
export type CreateShiftAssignment = z.infer<typeof CreateShiftAssignmentSchema>;

export const ListShiftAssignmentsQuerySchema = PaginationQuerySchema.extend({
  employeeId: objectId().optional(),
  shiftId: objectId().optional(),
  /** Assignments whose interval covers this date. */
  activeOn: z.coerce.date().optional(),
}).strict();
export type ListShiftAssignmentsQuery = z.infer<typeof ListShiftAssignmentsQuerySchema>;

export interface ShiftAssignmentDto {
  id: string;
  employeeId: string;
  shiftId: string;
  fromDate: string;
  toDate: string | null;
  note: string | null;
  branchId: string | null;
  /**
   * Whether the shift chosen here is one the employee's job lists, or a departure from it
   * (P-HR-22, D-JOB-4). DERIVED ON THE SERVER at creation — never sent by the caller, because a
   * caller that could declare its own provenance could declare a departure to be compliance.
   *
   * A job with an empty candidate list produces `manual` for everyone, which is correct: there is
   * no default to follow.
   */
  source: JobValueSource;
  version: number;
  createdAt: string;
  updatedAt: string;
}

// ── Punches (D1, D9) ────────────────────────────────────────────────────────

export const RecordPunchSchema = z
  .object({
    employeeId: objectId(),
    at: z.coerce.date(),
    direction: AttendancePunchDirectionSchema.default('unknown'),
    /**
     * `manual` is what an HR hand-entry records. `web` is refused while
     * `hr.attendance.selfPunchEnabled` is off (D1); `device` rows arrive via import only, and
     * `regularization` is written ONLY by the service that owns the approval (D12.3) — a request
     * may not claim it, or a hand-entry could wear the authority of a decision nobody took.
     */
    source: z.enum(['manual', 'web']).default('manual'),
    /** Where the punch physically happened (D8); defaults to the employee's branch. */
    branchIdAtPunch: objectId().optional(),
    /** D9: a wrong punch is never edited — this record supersedes the referenced one. */
    supersedesId: objectId().optional(),
    note: z.string().check(utf16Max(500)).optional(),
  })
  .strict();
export type RecordPunch = z.infer<typeof RecordPunchSchema>;

/**
 * One device row, carrying EXACTLY ONE identity (AT-D3).
 *
 * `employeeNumber` is the permanent ECMS identity — the displayed `code` changes on transfer and
 * device exports outlive transfers, so the number is what a hand-built or legacy batch names.
 *
 * `enrollmentNo` is what a real device reports: its own enrolment id, resolved through the
 * `{deviceId, enrollmentNo}` mapping. A relay forwarding a device push cannot send an
 * `employeeNumber`, because the device has never been told one.
 *
 * EXACTLY ONE, never both and never neither. Accepting both would create a row with two answers
 * to «who is this», and the day they disagreed the importer would have to pick one silently —
 * which is how a punch ends up on the wrong person's month with nothing recording the choice.
 */
export const ImportPunchRowSchema = z
  .object({
    employeeNumber: z.string().trim().min(1).check(utf16Max(20)).optional(),
    enrollmentNo: z.string().trim().min(1).check(utf16Max(64)).optional(),
    at: z.coerce.date(),
    direction: AttendancePunchDirectionSchema.default('unknown'),
    deviceId: z.string().trim().min(1).check(utf16Max(100)),
  })
  .strict()
  .refine((v) => (v.employeeNumber === undefined) !== (v.enrollmentNo === undefined), {
    message: 'a row carries exactly one of employeeNumber or enrollmentNo',
    path: ['employeeNumber'],
  });
export type ImportPunchRow = z.infer<typeof ImportPunchRowSchema>;

export const ImportPunchesSchema = z
  .object({
    rows: z.array(ImportPunchRowSchema).min(1).max(5000),
    /** The uploaded device artefact this batch came from, when one was stored. */
    fileId: objectId().optional(),
  })
  .strict();
export type ImportPunches = z.infer<typeof ImportPunchesSchema>;

// ── Quarantined device rows (Task 2 §4) ─────────────────────────────────────
//
// The import has always REPORTED its quarantine (§13) and never stored it, which was right while
// an import was a few hundred rows a relay could send again. It is wrong for the history: 153
// people are no longer on the machines and therefore have no enrolment link, so their two years of
// scans quarantine on arrival — and a reason returned in an HTTP response that nobody is reading
// at 2 AM is the same thing as a dropped row. Kept here, each one is a row HR can act on: link the
// enrolment, retry, and the history lands. Nothing about a punch is decided here; a quarantined
// row is not evidence of attendance, it is evidence that a scan could not be placed.
export const AttendanceQuarantineStatuses = ['pending', 'imported', 'discarded'] as const;
export const AttendanceQuarantineStatusSchema = z.enum(AttendanceQuarantineStatuses);
export type AttendanceQuarantineStatus = (typeof AttendanceQuarantineStatuses)[number];

export interface AttendanceQuarantineRowDto {
  id: string;
  /** The import batch that FIRST held this row; a retry does not restate it. */
  batchId: string;
  deviceId: string;
  enrollmentNo: string | null;
  employeeNumber: string | null;
  at: string;
  direction: AttendancePunchDirection;
  /** Why it could not be placed — the latest answer, refreshed by every retry. */
  reason: string;
  status: AttendanceQuarantineStatus;
  retries: number;
  firstSeenAt: string;
  lastTriedAt: string | null;
  resolvedAt: string | null;
}

export const ListAttendanceQuarantineQuerySchema = z
  .object({
    deviceId: z.string().trim().min(1).check(utf16Max(100)).optional(),
    status: AttendanceQuarantineStatusSchema.default('pending'),
    limit: zod3CoercedNumber().check(integer()).min(1).max(500).default(100),
  })
  .strict();
export type ListAttendanceQuarantineQuery = z.infer<typeof ListAttendanceQuarantineQuerySchema>;

/**
 * One machine id nothing in ECMS answers to, and how much history is waiting on it.
 *
 * This is the report §4 asks for: «link or ignore», per id, with the span it would recover — a
 * list of 153 names with a row count beside each is a morning's work, where 62,000 individual
 * quarantined rows are not.
 */
export interface AttendanceUnmatchedIdDto {
  deviceId: string;
  enrollmentNo: string | null;
  employeeNumber: string | null;
  reason: string;
  rows: number;
  firstAt: string;
  lastAt: string;
}

export const RetryAttendanceQuarantineSchema = z
  .object({
    deviceId: z.string().trim().min(1).check(utf16Max(100)).optional(),
    enrollmentNo: z.string().trim().min(1).check(utf16Max(64)).optional(),
    limit: zod3CoercedNumber().check(integer()).min(1).max(5_000).default(1_000),
  })
  .strict();
export type RetryAttendanceQuarantine = z.infer<typeof RetryAttendanceQuarantineSchema>;

/** A retry is an import, so it answers in the same terms — plus how many are still stuck. */
export interface AttendanceQuarantineRetryResultDto {
  tried: number;
  imported: number;
  duplicates: number;
  stillQuarantined: number;
  onFrozenDays: number;
  /** The batch the retry imported under, or null when there was nothing pending to try. */
  batchId: string | null;
}

/** «Ignore them» — an id that will never be a person here, marked so it stops being offered. */
export const DiscardAttendanceQuarantineSchema = z
  .object({
    ids: z.array(objectId()).min(1).max(1_000).optional(),
    deviceId: z.string().trim().min(1).check(utf16Max(100)).optional(),
    enrollmentNo: z.string().trim().min(1).check(utf16Max(64)).optional(),
    employeeNumber: z.string().trim().min(1).check(utf16Max(20)).optional(),
  })
  .strict()
  .refine(
    (v) =>
      v.ids !== undefined ||
      v.deviceId !== undefined ||
      v.enrollmentNo !== undefined ||
      v.employeeNumber !== undefined,
    { message: 'name the rows to discard: ids, or a device / enrolment / employee number' },
  );
export type DiscardAttendanceQuarantine = z.infer<typeof DiscardAttendanceQuarantineSchema>;

export const ListPunchesQuerySchema = PaginationQuerySchema.extend({
  employeeId: objectId().optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  source: AttendancePunchSourceSchema.optional(),
  importBatchId: z.string().trim().min(1).check(utf16Max(100)).optional(),
}).strict();
export type ListPunchesQuery = z.infer<typeof ListPunchesQuerySchema>;

export interface AttendancePunchDto {
  id: string;
  employeeId: string;
  at: string;
  direction: AttendancePunchDirection;
  source: AttendancePunchSource;
  deviceId: string | null;
  /** D12.7 — where the punch physically happened: the DEVICE's branch on an imported row. */
  branchIdAtPunch: string | null;
  /** The employee's branch at the moment of the punch — the reader's axis (AT-D1). */
  employeeBranchId: string | null;
  importBatchId: string | null;
  /** D9: set when a later record superseded this one; the row itself never changes. */
  supersededBy: string | null;
  note: string | null;
  recordedBy: string | null;
  createdAt: string;
}

/** Import outcome — quarantined rows are REPORTED, never silently dropped (§13). */
export interface ImportPunchesResultDto {
  batchId: string;
  imported: number;
  /** Rows already present (unique {deviceId, at, employeeId}) — idempotent re-import. */
  duplicates: number;
  quarantined: { index: number; reason: string }[];
  /**
   * How many of the imported punches landed on a day PAYROLL HAS FROZEN.
   *
   * The punches are stored — they are evidence, and evidence is never refused — but the day
   * records they belong to will not be rewritten by any recompute, because a closed month keeps
   * the figures it was paid on. Without this number a history backfill would look like it had
   * worked completely while the part of it that falls inside closed months changed nothing, and
   * nobody would know which part that was.
   *
   * Counted by the punch's own Cairo calendar date. A night shift is keyed to the date it STARTED
   * (D3), so a scan after midnight is attributed here to the day it happened on rather than to the
   * shift it belongs to; the count is a warning about a range, not an accounting of rows.
   */
  onFrozenDays: number;
  /**
   * Employee-days this batch DERIVED before answering — recent ones only, so a check-out arriving
   * in a later batch than its check-in turns «حضر فقط» into a full day within the request rather
   * than whenever something next happens to recompute that person.
   */
  daysRecomputed: number;
  /**
   * Employee-days this batch touched that are older than the live window, left for the backfill.
   *
   * It is reported so that «imported 26,493» can never again be read as «done»: a history send
   * stores two years of evidence and derives almost none of it, and this is the number that tells
   * an operator the backfill still has to run.
   */
  daysLeftToBackfill: number;
}

// ── Day records (§2, §4) ────────────────────────────────────────────────────

export const ListAttendanceDaysQuerySchema = PaginationQuerySchema.extend({
  from: z.coerce.date(),
  to: z.coerce.date(),
  employeeId: objectId().optional(),
  /** The daily sheet's branches — a LIST («هنخلي كل الفلترز multi»), ORed; one value still parses. */
  branchId: listQuery(objectId()),
  /**
   * Day rows carry no section; the server resolves the sections' employees (AT-6 daily sheet). A
   * list too, ORed, like the branches.
   */
  sectionId: listQuery(objectId()),
  status: AttendanceDayStatusSchema.optional(),
}).strict();
export type ListAttendanceDaysQuery = z.infer<typeof ListAttendanceDaysQuerySchema>;

/**
 * The DAILY SHEET's own question, and it is not the day list's question.
 *
 * `GET /hr/attendance/days` answers "which day rows exist?" — it filters day DOCUMENTS, so an
 * employee the engine has not written a row for today simply is not in the answer. That is the
 * right behaviour for a list of records and the wrong behaviour for a sheet, because the sheet is
 * read to find out WHO IS NOT HERE: the branch servers only recompute employees who scanned, so
 * the people worth looking for are exactly the ones with no row. The sheet therefore starts from
 * EMPLOYEES and left-joins the day rows, and no row is written for anybody to make them appear.
 *
 * One date only, by construction — a sheet is a day. Several branches and several sections, ORed,
 * the same multi-filters the day list takes.
 */
/**
 * WHAT THE SHEET CAN BE ORDERED BY, and it is a closed list because the order is computed rather
 * than read: `sortBy` on `PaginationQuerySchema` is a free string, which for this screen would mean
 * a typo silently falling back to some default instead of being refused.
 *
 * The columns are the ones a supervisor actually asks the sheet about. `checkIn` leads because the
 * first question of the morning is who arrived and in what order.
 *
 * `name` is the Arabic legal name and `code` the employee code — the two identity columns — and
 * `status` is the RESOLVED status, not a stored field, which is the reason this ordering cannot be
 * a database sort. See `sheet-order.ts`.
 */
/**
 * WHAT A DAY IS CALLED ON SCREEN — the display vocabulary, which is not the stored one.
 *
 * It lives here, beside `ATTENDANCE_DAY_STATUSES`, because TWO places have to say the same word
 * about the same day and they are in different applications. The screens read these labels, and so
 * does the CSV export — the owner's requirement is literally «the same label the screen shows», and
 * a CSV that said `checkedIn` while the table beside it said «حضر فقط» is the defect that asked for
 * this. One table, one mapping, no second copy to drift.
 *
 * It differs from the stored vocabulary in exactly two places, and both are about the reader rather
 * than the record:
 *
 *  - `pending` is called «لم يحضر بعد» — a day still being lived has not become an absence;
 *  - `checkedIn` is called «حضر فقط», ON EVERY DATE. An earlier draft of this table split it by the
 *    calendar — «في العمل» on today, «حضر فقط» once the day had finished — and the owner's ruling of
 *    18 November collapsed the two: a day with a check-in and no check-out says «حضر فقط», and
 *    every figure on it is blank rather than zero. One name for one fact. The live «في العمل»
 *    reading is recoverable (the stored status and the date are both still here) if it is ever
 *    wanted back for today's sheet.
 *
 * `weekend` and `dayOff` both read «يوم راحة»: the reader does not care which rule made the day a
 * rest day, and the stored status still records which. `substituteDay` keeps its own word, «بدل»,
 * because the owner keeps it apart from a rest day.
 */
/**
 * THE FIVE NUMBERS A PERSON READS ABOUT A DAY — and `null` wherever there is nothing to say.
 *
 * It exists because the stored row cannot carry this distinction and should not try to. A row's
 * `workedMinutes` is a quantity for payroll: an integer, zero when nothing was measured, which is
 * the right shape for arithmetic over a month. On a screen that same zero is a LIE TOLD IN
 * CONFIDENCE — «ساعات العمل 0:00» against somebody who has been at work since eight o'clock and
 * simply has not scanned out. The owner's words, on his own export of 18 November: «If 'present'
 * means in AND out, worked time can't be 0» and «A missing check-out is blank, not 00:00».
 *
 * So the quantities stay as they are and this is what the screens and the CSV read. The rule is
 * ONE rule, applied in `figuresOf` and nowhere else:
 *
 *   NOTHING IS REPORTED UNLESS IT WAS MEASURED. Both ends of the day are needed — a first check-in
 *   AND a last check-out. With either missing, all five are null: not worked, not late, not short,
 *   not early, not overtime. Lateness goes too, and deliberately: an arrival without a departure
 *   cannot be judged against a rule whose whole subject is whether the eight hours were completed.
 *
 * A measured zero is still a zero and is reported as one — being exactly on time is a fact about
 * the day, not an absence of one. What each SCREEN does with a zero is its own business; the
 * CSV leaves the exception columns empty so that the real exceptions stand out of forty rows.
 */
export interface AttendanceDayFigures {
  /** Last check-out − first check-in, flat. No break is subtracted (the owner's rule 1). */
  workedMinutes: number | null;
  /** First check-in − the expected start, when the day fell short. */
  lateMinutes: number | null;
  /** Required − worked, when positive. The real missing time. */
  shortfallMinutes: number | null;
  earlyLeaveMinutes: number | null;
  /** Worked − required, when positive. Derived, and worth nothing until a manager approves it. */
  overtimeMinutes: number | null;
  /** What the day was supposed to hold; null when nobody has said when this person works. */
  requiredMinutes: number | null;
}

/** All five blank. Exported so a caller never has to spell a null object correctly. */
export const NO_FIGURES: AttendanceDayFigures = {
  workedMinutes: null,
  lateMinutes: null,
  shortfallMinutes: null,
  earlyLeaveMinutes: null,
  overtimeMinutes: null,
  requiredMinutes: null,
};

/**
 * The reported figures of a resolved day. Pure, and the ONLY place the blanking rule is written.
 *
 * `requiredMinutes` survives a blanked day on purpose: «this person owed eight hours» is true
 * whether or not they scanned out, and a reader looking at a «حضر فقط» row is better served by
 * seeing what the day was meant to be than by a sixth empty column.
 */
export const figuresOf = (day: {
  firstInAt: string | Date | null;
  lastOutAt: string | Date | null;
  workedMinutes: number;
  lateMinutes: number;
  shortfallMinutes: number;
  earlyLeaveMinutes: number;
  overtimeMinutes: number;
  requiredMinutes: number | null;
}): AttendanceDayFigures => {
  if (day.firstInAt === null || day.lastOutAt === null) {
    return { ...NO_FIGURES, requiredMinutes: day.requiredMinutes };
  }
  return {
    workedMinutes: day.workedMinutes,
    lateMinutes: day.lateMinutes,
    shortfallMinutes: day.shortfallMinutes,
    earlyLeaveMinutes: day.earlyLeaveMinutes,
    overtimeMinutes: day.overtimeMinutes,
    requiredMinutes: day.requiredMinutes,
  };
};

export const ATTENDANCE_DISPLAY_STATUSES = [
  'present',
  'late',
  'earlyLeave',
  'lateAndEarly',
  'incomplete',
  'checkedOutOnly',
  'notYetIn',
  'absent',
  'onLeave',
  'dayOff',
  'holiday',
  'noSchedule',
  'noRecord',
  'substituteDay',
  'mission',
  'other',
] as const;
export const AttendanceDisplayStatusSchema = z.enum(ATTENDANCE_DISPLAY_STATUSES);
export type AttendanceDisplayStatus = z.infer<typeof AttendanceDisplayStatusSchema>;

/** The stored status as a reader sees it. Pure, total, and date-independent. */
export const displayStatusOf = (status: AttendanceDayStatus): AttendanceDisplayStatus => {
  switch (status) {
    case 'pending':
      return 'notYetIn';
    case 'checkedIn':
      return 'incomplete';
    case 'checkedOut':
      return 'checkedOutOnly';
    case 'weekend':
      return 'dayOff';
    default:
      // Every other stored value is its own display value. The two vocabularies are deliberately
      // spelled separately so a new stored status cannot silently inherit a label it has not been
      // given — it fails this cast instead, and the spec pins both lists.
      return status as AttendanceDisplayStatus;
  }
};

/**
 * The words themselves, in both languages — the ONE place they are written.
 *
 * The web catalog carries the same strings under `attendanceView.status.*` because the screens
 * resolve their copy through the translator like every other label, and a test asserts the two
 * agree word for word. That test is the whole reason this table is worth having: without it the
 * CSV and the screen drift the first time somebody rewords one of them.
 */
export const ATTENDANCE_DISPLAY_LABELS: Record<AttendanceDisplayStatus, LocalizedString> = {
  present: { ar: 'حاضر', en: 'Present' },
  late: { ar: 'متأخر', en: 'Late' },
  earlyLeave: { ar: 'انصراف مبكر', en: 'Left early' },
  lateAndEarly: { ar: 'تأخير وانصراف مبكر', en: 'Late and left early' },
  incomplete: { ar: 'حضر فقط', en: 'Checked in only' },
  checkedOutOnly: { ar: 'انصراف فقط', en: 'Checked out only' },
  notYetIn: { ar: 'لم يحضر بعد', en: 'Not yet in' },
  absent: { ar: 'غائب', en: 'Absent' },
  onLeave: { ar: 'في إجازة', en: 'On leave' },
  dayOff: { ar: 'يوم راحة', en: 'Day off' },
  holiday: { ar: 'عطلة رسمية', en: 'Holiday' },
  noSchedule: { ar: 'لا يوجد جدول', en: 'No schedule' },
  noRecord: { ar: 'لا يوجد تسجيل', en: 'No record' },
  substituteDay: { ar: 'بدل', en: 'Substitute day' },
  mission: { ar: 'مأمورية', en: 'Mission' },
  other: { ar: 'أخرى', en: 'Other' },
};

export const ATTENDANCE_SHEET_SORTS = [
  'checkIn',
  'checkOut',
  'worked',
  'late',
  'shortfall',
  'name',
  'code',
  'status',
] as const;
export const AttendanceSheetSortSchema = z.enum(ATTENDANCE_SHEET_SORTS);
export type AttendanceSheetSort = z.infer<typeof AttendanceSheetSortSchema>;

/**
 * The sheet's departments and sections. The page sends one of them as every branch copy of it, so a few
 * choices over the whole company pass the 50 a hand-made filter reaches.
 */
const sheetUnits = listQuery(objectId(), 200);

export const AttendanceSheetArrivalSchema = z.enum(['onTime', 'late', 'lateDone']);
export type AttendanceSheetArrival = z.infer<typeof AttendanceSheetArrivalSchema>;

/** What a list may be asked for: one of the three, or everybody late whatever they made up. */
export const AttendanceSheetArrivalFilterSchema = z.enum([
  ...AttendanceSheetArrivalSchema.options,
  'anyLate',
]);
export type AttendanceSheetArrivalFilter = z.infer<typeof AttendanceSheetArrivalFilterSchema>;

/**
 * Whether a person has a way to check in: a fingerprint linked on a machine, or a phone registered.
 * `none` is who a day cannot be read for, however often they come.
 */
export const ATTENDANCE_REGISTRATIONS = ['any', 'none'] as const;
export const AttendanceRegistrationSchema = z.enum(ATTENDANCE_REGISTRATIONS);
export type AttendanceRegistration = z.infer<typeof AttendanceRegistrationSchema>;

/** The two ways a person checks in: a finger on the branch's machine, or a phone inside an approved area. */
export const ATTENDANCE_SHEET_METHODS = ['fingerprint', 'phone'] as const;
export const AttendanceSheetMethodSchema = z.enum(ATTENDANCE_SHEET_METHODS);
export type AttendanceSheetMethod = z.infer<typeof AttendanceSheetMethodSchema>;

export const ListAttendanceSheetQuerySchema = PaginationQuerySchema.extend({
  date: z.coerce.date(),
  /**
   * The column, closed to the seven above, and ASCENDING BY DEFAULT — both deliberate departures
   * from `PaginationQuerySchema`, whose `sortBy` is any string and whose `sortDir` defaults to
   * `desc`. A sheet opens on the morning in the order it happened: the first arrival at the top.
   */
  sortBy: AttendanceSheetSortSchema.default('checkIn'),
  sortDir: z.enum(['asc', 'desc']).default('asc'),
  branchId: listQuery(objectId()),
  departmentId: sheetUnits,
  sectionId: sheetUnits,
  /**
   * Of the days still open («حضر فقط»), those that began late, or those that began on time. A day
   * gets the status «متأخر» only once both its ends are known, so while a day is being lived this is
   * the only way to ask who came late. It narrows `checkedIn` rows alone; the rest follow `status`.
   */
  arrival: AttendanceSheetArrivalFilterSchema.optional(),
  /** Those with a way to check in, or those with none. A place filter, not a tile: the counts narrow with it. */
  registered: AttendanceRegistrationSchema.optional(),
  /** How the person checked in. Somebody who has not, or whose time HR typed in, is under neither. */
  method: AttendanceSheetMethodSchema.optional(),
  /** Minutes after Cairo midnight: those whose first check-in fell from `cameFrom` up to, not at, `cameTo`. */
  cameFrom: zod3CoercedNumber().check(integer()).min(0).max(1440).optional(),
  cameTo: zod3CoercedNumber().check(integer()).min(0).max(1440).optional(),
  /**
   * The quick status filter, on the RESOLVED status — which is not a stored field, so the server
   * resolves the whole branch-day before paging rather than filtering rows in the database. That
   * is also what makes the summary counts exact instead of per-page.
   */
  status: listQuery(AttendanceDayStatusSchema),
  /** Name or code, matched the way the employee directory matches them. */
  search: z.string().trim().min(1).check(utf16Max(100)).optional(),
}).strict();
export type ListAttendanceSheetQuery = z.infer<typeof ListAttendanceSheetQuerySchema>;

/**
 * The sheet's counts, over the WHOLE filtered day rather than the page on screen — which is the
 * only way a card reading "18 absent" can be true while the table shows fifty of thirteen hundred.
 *
 * It is a sibling endpoint rather than a field on the list because `Paginated.meta` is a shared
 * shape the whole product returns, and widening it for one screen would change every list in the
 * system. The two reads are cached separately and refresh together.
 *
 * Every status gets its own count, and the screen groups them: nothing here decides that `late`
 * is "present", because a count the server has already blended cannot be unblended by a reader
 * who wants the other grouping.
 */
export const AttendanceSheetSummaryQuerySchema = z
  .object({
    date: z.coerce.date(),
    branchId: listQuery(objectId()),
    departmentId: sheetUnits,
    sectionId: sheetUnits,
    search: z.string().trim().min(1).check(utf16Max(100)).optional(),
    method: AttendanceSheetMethodSchema.optional(),
    /** Whose arrivals and places to answer, as on the sheet. The counts are of everybody all the same. */
    status: listQuery(AttendanceDayStatusSchema),
    arrival: AttendanceSheetArrivalFilterSchema.optional(),
    registered: AttendanceRegistrationSchema.optional(),
  })
  .strict();
export type AttendanceSheetSummaryQuery = z.infer<typeof AttendanceSheetSummaryQuerySchema>;

/** Arrivals in one five minutes — the shape the sheet's arrival chart is drawn from. */
export interface AttendanceArrivalSlotDto {
  /** Start of the 5-minute slot, minutes after Cairo midnight (so 9:15 is 555). */
  slot: number;
  /** How many people's FIRST check-in of the day landed in it. */
  count: number;
  /** How many of them were late, and did not complete their hours (or have not yet). */
  late: number;
  /** How many were late and stayed on until their hours were done. */
  lateDone: number;
}

/** How many of the people asked for are in one branch, or in one department when all are in one branch. */
export interface AttendanceSheetPlaceDto {
  /** The branch to narrow to; `null` for a department. */
  branchId: string | null;
  name: LocalizedString;
  count: number;
  /** Everybody the sheet covers there. */
  total: number;
}

/** A department some of whose people are due at an hour. */
export interface AttendanceShiftStartDepartmentDto {
  name: LocalizedString;
  /** Its branches that start then, when others start at another hour. Null: all start then. */
  branches: LocalizedString[] | null;
}

/** An hour people are due to start at, from «ساعات العمل» in HR settings or a shift of their own. */
export interface AttendanceShiftStartDto {
  /** Minutes after midnight. */
  at: number;
  /** The departments of the people due then. */
  departments: AttendanceShiftStartDepartmentDto[];
}

export interface AttendanceSheetSummaryDto {
  date: string;
  /** Everybody the sheet covers for this date, before any status filter. */
  total: number;
  byStatus: Record<AttendanceDayStatus, number>;
  /** Who came late, by `arrivalOf`: those who did not complete their hours, and those who did. */
  cameLate: number;
  cameLateDone: number;
  /** How many checked in each way. Never narrowed by `method`, which is chosen from these. */
  byMethod: Record<AttendanceSheetMethod, number>;
  /**
   * First check-ins per five minutes, over the WHOLE filtered day rather than the page on screen.
   *
   * It is aggregated here, beside the counts, for the same reason the counts are: a chart drawn
   * from one page of fifty rows would redraw itself every time the reader turned a page, and the
   * question it answers — when did people arrive this morning — is about the day, not the page.
   * Slots with nobody in them are omitted; the chart draws the gaps.
   */
  arrivals: AttendanceArrivalSlotDto[];
  /** Where the people asked for are, the most first. */
  places: AttendanceSheetPlaceDto[];
  /**
   * When the working day starts and the grace after it, Cairo minutes — the roster MOST of the
   * people on this sheet are held to, resolved from their shift or their branch's default pattern.
   *
   * `null` when nobody on the sheet has a roster at all. The screen must not invent one: a line
   * drawn at nine o'clock on a sheet where nobody has been given hours is a claim about lateness
   * that nobody in the company has made.
   */
  dayStart: number | null;
  /** Every hour somebody here is due to start at, earliest first. */
  shiftStarts: AttendanceShiftStartDto[];
  graceMinutes: number;
  /**
   * The most recent scan on this date inside the same scope, or null when nothing has arrived.
   * Read from the punches themselves, not from the derived rows, so it tells the truth about the
   * devices even in the seconds before a recompute lands.
   */
  lastPunchAt: string | null;
  /**
   * THE SCANS THIS SHEET CANNOT SHOW: people who presented a finger on this date under a machine
   * id no enrolment maps to an employee. They are not in `total` and they are in no bucket,
   * BECAUSE ECMS DOES NOT KNOW WHO THEY ARE — and that is precisely why the figure has to be on
   * the screen. Thirty-nine people scanned and five lines appeared, and nothing on the page said
   * the other thirty-four existed.
   *
   * `identities` counts distinct machine ids, `rows` the scans behind them, and `ids` names them so
   * HR can take them straight to the link screen. Capped at a readable number; `identities` is the
   * true count even when `ids` is shorter.
   */
  unlinkedScans: {
    identities: number;
    rows: number;
    ids: { deviceCode: string; enrollmentNo: string | null; rows: number }[];
  };
}

/**
 * ONE EMPLOYEE'S PERIOD, ADDED UP — the figures above their attendance page.
 *
 * Computed on the server, over every day of the period rather than the page on screen, and from
 * the same day rows the record below shows. The client does no arithmetic over a month: two
 * readers on two screens would otherwise be one rounding rule apart from disagreeing about
 * somebody's attendance.
 *
 * `from`/`to` are inclusive date-only, and the window is capped like the export and the recompute:
 * a figure is a report, not a dump.
 */
export const AttendanceEmployeeSummaryQuerySchema = z
  .object({
    employeeId: objectId().optional(),
    from: z.coerce.date(),
    to: z.coerce.date(),
  })
  .strict()
  .refine((v) => v.to >= v.from, { path: ['to'], message: 'to must be on or after from' })
  // A YEAR, not 92 days. The old cap was sized for a month view; the period picker now offers a
  // custom range reaching back to the employee's first scan, and «did he come on the 1st of
  // January?» is a question about a period this endpoint has to admit. The cost is bounded by the
  // resolution being one employee's own days — a bounded number of queries whatever the span, with
  // the daily record paged beneath the figures.
  .refine((v) => (v.to.getTime() - v.from.getTime()) / 86_400_000 <= 366, {
    path: ['to'],
    message: 'the period is capped at 366 days',
  });
export type AttendanceEmployeeSummaryQuery = z.infer<typeof AttendanceEmployeeSummaryQuerySchema>;

export interface AttendanceEmployeeSummaryDto {
  from: string;
  to: string;
  /**
   * WHO THIS IS ABOUT, resolved by the server.
   *
   * It is here because the screen's other source stopped carrying it. The employee page used to
   * read the name off the enriched day rows, so a reader holding `attendance.view` and NOT
   * `employee.view` still saw a name; the resolved period is one person's days and carries no
   * directory label, which would have left that reader looking at a nameless page. One object the
   * header already fetches is the right place for it, rather than repeating it on 366 days.
   *
   * A PLAIN STRING, the Arabic legal name, exactly as `AttendanceSheetRowDto.employeeName` carries
   * it — not a localized pair. A person's name on these screens is their name on their file, and
   * `fullNameEn` is usually absent; two DTOs about the same person disagreeing on the shape of it
   * is how a screen ends up showing one name in one place and another elsewhere.
   *
   * Null where the employee record has gone (a purge, a bad link) — the page then shows initials
   * and the code, which is what it always did for a missing photo.
   */
  employeeName: string | null;
  employeeCode: string | null;
  /** Days that count as a day at work, by the same list payroll pays (`attendance-quantities`). */
  daysPresent: number;
  /**
   * Days anybody was due in: the period's rows less weekends, holidays, rest days, «بدل» days and
   * leave. A weekly rest day somebody worked is not a `weekend`, so it counts here and as present.
   */
  daysExpected: number;
  /**
   * The average first check-in and last check-out, Cairo minutes after midnight, over the days
   * that have one. `null` when there were none — never 0, which would read as midnight.
   */
  usualArrival: number | null;
  usualDeparture: number | null;
  /** Averaged over the days that HAVE measured hours, and their total. */
  avgWorkedMinutes: number | null;
  totalWorkedMinutes: number;
  /**
   * Days that are LATE UNDER THE RULE — the eight hours unfinished and the arrival after the
   * expected start. A day made up by staying later is not one of them, which is the point of the
   * rule: this counter answers «how often did somebody actually owe the company time», not «how
   * often was somebody not at their desk at nine».
   */
  lateDays: number;
  /** Of the late days, those whose hours were completed all the same. */
  lateDoneDays: number;
  lateMinutesTotal: number;
  /** The owner's «إجمالي النقص»: every day's shortfall added up over the period. */
  shortfallMinutesTotal: number;
  absentDays: number;
  /** Days with a check-in and no check-out: present, hours unknown. */
  incompleteDays: number;
  /** This employee's own roster for the period — their shift, or their branch's default pattern. */
  dayStart: number | null;
  graceMinutes: number;
  /** Their most recent scan inside the period, or null. */
  lastPunchAt: string | null;
  /**
   * Days ECMS has nothing for: employed, the date has passed, and no row was ever concluded. On a
   * deployment whose history has been imported but not yet re-derived this is most of the period,
   * and it is reported as its own figure rather than folded into `absentDays` so that the screen
   * can say «لا يوجد تسجيل» instead of accusing somebody of not coming.
   */
  noRecordDays: number;
  /** Days nobody has said when this person works. */
  noScheduleDays: number;
  /**
   * The employee's FIRST EVER scan, whatever the period asked about — the floor the period picker
   * stops at, so «previous month» cannot walk back past the day the machines first saw them.
   * Null when they have never scanned.
   */
  firstPunchAt: string | null;
}

/**
 * ONE RESOLVED DAY of an employee's period — and there is exactly one of these per calendar date
 * in the range, which is the whole point.
 *
 * The employee page used to be served from `GET /hr/attendance/days`, which filters day DOCUMENTS.
 * A date with no row simply was not in the answer, so the month skipped it: punches had been
 * imported for the 12th and the 15th and the page showed neither, while days whose legacy row
 * still said `dayOff` read «يوم راحة» on top of real scans. The sheet meanwhile resolved its own
 * answer for the same dates, so the two screens disagreed about the same employee on the same day.
 *
 * So this is resolved exactly as a sheet line is, by the same function, and the two cannot drift:
 * the stored row when there is one, else the day derived from that date's punches, else the
 * calendar, else «لا يوجد جدول» or «لا يوجد تسجيل».
 *
 * `provisional` is true when nothing is stored — the day is being reported from its punches alone,
 * and a recompute has not concluded it. A client may mark it; payroll never sees it, because
 * payroll reads frozen rows and a provisional day has no row at all.
 */
export interface AttendanceEmployeeDayDto {
  date: string;
  status: AttendanceDayStatus;
  firstInAt: string | null;
  lastOutAt: string | null;
  /**
   * The same five numbers the sheet carries, by the same rule — blank where nothing was measured.
   * They replaced three bare integers here: a month of «0:00» worked against days whose check-out
   * was simply missing is the defect this whole shape exists to end.
   */
  figures: AttendanceDayFigures;
  /** As on the sheet's line: how late they arrived, whatever they worked afterwards. */
  arrivedLateMinutes: number | null;
  /** The hours due were worked, whenever they began. */
  completedShift: boolean;
  /** What was written of an «أخرى» day; null on every other day, and to an `own`-scope reader. */
  comment: string | null;
  /** What they were due that date, resolved at read time; null when nobody has said. */
  expectedStartAt: string | null;
  expectedEndAt: string | null;
  /** True when there is no stored row and this day was read from its punches. */
  provisional: boolean;
  /** Frozen by payroll — the day is evidence now and no recompute will touch it. */
  frozen: boolean;
  /**
   * What the day was, beyond its numbers: a hand-entered punch, an approved correction, a scan at
   * another branch, a manager's decision. The sheet has carried these as row tags all along; the
   * employee page and the CSV were the two readers left without them, which is why a month's
   * export could not say why a figure looked the way it did.
   */
  flags: AttendanceDayFlag[];
  /**
   * Overtime a manager has released, or null when no row has concluded the day. Distinct from
   * `figures.overtimeMinutes`, which is what the engine derived and what payroll does not pay
   * until this number rises to meet it (D5).
   */
  approvedOvertimeMinutes: number | null;
  /**
   * Every scan of that date, in order — the employee's SCAN LOG. `role` says which two were counted
   * (the first check-in → `arrival`, the first check-out after it → `departure`); every other scan
   * is a `repeat`. Device and branch are resolved to names by the server.
   */
  punches: AttendanceScanLogEntry[];
  /** Scans that were neither the counted arrival nor the counted departure. */
  repeatCount: number;
  checkInCount: number;
  checkOutCount: number;
}

export const ATTENDANCE_PUNCH_ROLES = ['arrival', 'departure', 'repeat'] as const;
export type AttendancePunchRole = (typeof ATTENDANCE_PUNCH_ROLES)[number];

export interface AttendanceScanLogEntry {
  at: string;
  direction: AttendancePunchDirection;
  source: AttendancePunchSource;
  role: AttendancePunchRole;
  /** The machine serial the scan came from; null for manual / regularization punches. */
  deviceId: string | null;
  deviceName: string | null;
  branchName: LocalizedString | null;
  /** Where a phone punch was made (D13); null for every other source. */
  place: AttendancePunchPlace | null;
}

/** The position a phone sent with its punch, and the attendance area the punch was accepted in. */
export interface AttendancePunchPlace {
  areaId: string | null;
  /** The area's name, a removed area's included. */
  areaName: string | null;
  lat: number;
  lng: number;
  accuracyMeters: number;
}

/** How a counted time was recorded. */
export interface AttendanceTimeOriginDto {
  source: AttendancePunchSource;
  /** The approved area a phone check-in was accepted inside; `null` for every other source. */
  area: string | null;
}

/** How the day's two shown times were recorded; `null` where there is no time. */
export interface AttendanceRecordedBy {
  arrivalBy: AttendanceTimeOriginDto | null;
  departureBy: AttendanceTimeOriginDto | null;
}

/** The one method a day is counted under: how the person came in or, with no arrival, how they left. */
export const sheetMethodOf = (day: AttendanceRecordedBy): AttendanceSheetMethod | null => {
  const source = (day.arrivalBy ?? day.departureBy)?.source;
  return source === 'mobile' ? 'phone' : source === 'device' ? 'fingerprint' : null;
};

/** On time, late, or late and stayed on until the hours were done. Everybody who came is one of them. */
export const arrivalOf = (day: {
  status: AttendanceDayStatus;
  arrivedLateMinutes: number | null;
  completedShift: boolean;
}): AttendanceSheetArrival =>
  arrivedLate(day) ? (day.completedShift ? 'lateDone' : 'late') : 'onTime';

/** Somebody late is late, even when they stayed on and completed their hours. */
export const arrivedLate = (day: {
  status: AttendanceDayStatus;
  arrivedLateMinutes: number | null;
}): boolean =>
  day.status === 'late' || day.status === 'lateAndEarly' || (day.arrivedLateMinutes ?? 0) > 0;

/** The day's status as attendance shows it: a completed day that began late reads as late. */
export const statusByArrival = (day: {
  status: AttendanceDayStatus;
  arrivedLateMinutes: number | null;
}): AttendanceDayStatus => {
  if (!arrivedLate(day)) return day.status;
  if (day.status === 'present') return 'late';
  return day.status === 'earlyLeave' ? 'lateAndEarly' : day.status;
};

/** How late they arrived, in minutes: the day's own figure, or the arrival where that was forgiven. */
export const lateMinutesOf = (day: {
  figures: AttendanceDayFigures;
  arrivedLateMinutes: number | null;
}): number | null =>
  (day.figures.lateMinutes ?? 0) > 0
    ? day.figures.lateMinutes
    : (day.arrivedLateMinutes ?? day.figures.lateMinutes);

/**
 * One line of the daily sheet: an EMPLOYEE, what was expected of them, and the day row if one
 * exists yet.
 *
 * `status` is the RESOLVED display status, which is not always the stored one — see
 * `resolveDisplayStatus` in the engine. Three cases produce a row here that the day list cannot:
 * a no-show with no row at all (`pending` or `absent`, decided from the clock), a row the branch
 * left at `pending` earlier in the day, and a past date whose `pending` row the nightly pass has
 * not reached. `day` is null in the first of those, and a client renders the times from `day` and
 * the label from `status` rather than reading a status off the row.
 *
 * `expectedStartAt` / `expectedEndAt` are resolved AT READ TIME, from the assignment or the
 * branch's default pattern as they stand now — deliberately not stored on the row, because a
 * stored copy goes stale the moment HR edits the pattern mid-day and would then be consulted for
 * exactly the date it is wrong about. Both are null when nobody said when this person was due.
 */
export interface AttendanceSheetRowDto extends AttendanceRecordedBy {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  /** The employee's photo, for the row's avatar; null is the ordinary case, not an error. */
  employeePhotoFileId: string | null;
  /**
   * Where they sit, resolved to names by the server. The row carries the id of a department and
   * nothing else; a client that had to name it would need the catalogue AND the key that guards
   * it, and a reader of attendance alone would see a blank beside every name.
   */
  employeeDepartment: LocalizedString | null;
  branchId: string;
  date: string;
  status: AttendanceDayStatus;
  /** What was written of an «أخرى» day; null on every other day, and to an `own`-scope reader. */
  comment: string | null;
  expectedStartAt: string | null;
  expectedEndAt: string | null;
  day: AttendanceDayDto | null;
  /**
   * THE TIMES OF A DAY NOTHING HAS STORED YET — derived from that date's punches when the reader
   * looked, and `null` whenever `day` is present.
   *
   * It exists because `day` cannot be synthesized honestly. A stored row carries an id, a
   * `computedAt` and a version; a day read from its punches has none of those, and inventing them
   * would make a provisional reading indistinguishable from a concluded one. So the stored row and
   * the read-time derivation are two different fields, and a client renders the times from
   * `day ?? provisionalDay` while knowing which it got.
   *
   * This is what puts somebody who scanned onto a sheet whose recompute has not run — the case that
   * had thirty-nine people scanning and five lines on screen. Payroll never sees it: payroll reads
   * frozen rows, and a provisional day has no row at all.
   */
  provisionalDay: {
    firstInAt: string | null;
    lastOutAt: string | null;
  } | null;
  /**
   * The five numbers to put on the screen, resolved from `day ?? provisionalDay` by `figuresOf` —
   * so a client never decides for itself which source to read or when a zero means nothing.
   *
   * It sits on the ROW rather than inside either source because it is the same question about the
   * same day either way: what was worked, how late, how short, how early, how much over.
   */
  figures: AttendanceDayFigures;
  /**
   * How long after the hour they were due the person arrived, whatever they worked afterwards. Minutes;
   * 0 inside the grace; `null` when they did not come, or when nobody said when they work. It is not one
   * of the `figures`: those forgive a late arrival once the day's hours are done, and payroll reads them.
   * It never reads this.
   */
  arrivedLateMinutes: number | null;
  /** The hours due were worked, whenever they began. */
  completedShift: boolean;
  /**
   * Where they sit, resolved to names by the server — the same reason `employeeDepartment` is
   * here: a client that had to name a branch or a job title would need two more catalogues AND the
   * keys that guard them, and a reader of attendance alone would see blanks.
   *
   * They are on the ROW rather than fetched by the export because the export IS this sheet: one
   * resolution, one set of names, and no second query that could disagree with the screen.
   */
  employeeBranch: LocalizedString | null;
  employeeJobTitle: LocalizedString | null;
  /**
   * How many scans the devices recorded for this employee on this date — BEFORE the re-tap
   * collapse, so it answers «how many times did the reader see this finger» rather than «how many
   * events did the engine conclude». Those are different questions and the second is already
   * visible in the times.
   */
  punchCount: number;
  /** Times the person pressed Check-in / Check-out that day (CSV columns; never shown as a warning). */
  checkInCount: number;
  checkOutCount: number;
}

/**
 * The sheet as the PDF report prints it: every line of one date under the same filters, search and
 * order as the CSV, and not only the page on screen.
 */
export interface AttendanceSheetReportDto {
  rows: AttendanceSheetRowDto[];
  /** The command bar's branch, when the report holds that branch alone; the reader is told so. */
  narrowedTo: string | null;
}

/** One employee's dates as their PDF report prints them: the lines of the CSV of the same period. */
export interface AttendanceEmployeeReportDto {
  days: AttendanceEmployeeDayDto[];
  summary: AttendanceEmployeeSummaryDto;
}

/** One employee's line of a period report: their days added up, as their own page adds them. */
export interface AttendancePeriodLineDto {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  employeeBranch: LocalizedString | null;
  employeeDepartment: LocalizedString | null;
  daysPresent: number;
  daysExpected: number;
  lateDays: number;
  /** Of the late days, those whose hours were completed all the same. */
  lateDoneDays: number;
  lateMinutesTotal: number;
  absentDays: number;
  incompleteDays: number;
  totalWorkedMinutes: number;
  shortfallMinutesTotal: number;
  overtimeMinutesTotal: number;
}

/** A week or a month of the people of some branches and sections, a line to each. */
export interface AttendancePeriodReportDto {
  employees: AttendancePeriodLineDto[];
  /** The command bar's branch, when the report holds that branch alone. */
  narrowedTo: string | null;
}

/**
 * Whether working times are in force (`hr.attendance.workingTimesEnabled`) — what a screen reads
 * before it speaks of lateness, a shortfall, an expected hour or a shift. Any signed-in person may
 * read it: the employee's own month needs the answer as much as HR's sheet does.
 */
export interface AttendanceWorkingTimesDto {
  enabled: boolean;
}

/**
 * THE CSV EXPORT — a report for people, which is what it was not.
 *
 * It used to emit the §15.1 feed columns straight off the day rows: `employeeId` as a 24-character
 * object id, `status` as `checkedIn`, minutes as raw integers, `flags` joined with pipes, no
 * check-in or check-out time anywhere in the file, and the rows ordered by employee code. The
 * owner's verdict on his own export of 18 November was that HR could not use it, and he was right:
 * every column that would answer a question about a person was missing, and every column present
 * answered a question about the database.
 *
 * TWO THINGS CHANGED, and the second is the structural one:
 *
 *  1. The columns are the ones a human reads — names, branch, department, job title, times in a
 *     twelve-hour clock, durations as h:mm, the status in the same words the screen uses, and
 *     notes written out. `attendance-report.ts` holds that layout.
 *
 *  2. IT IS NO LONGER A QUERY OVER DAY DOCUMENTS. It resolves the days exactly as the screens do,
 *     through the same function, so the file IS the sheet: a person with no stored row still has a
 *     line, the statuses agree with the ones on screen, and the file inherits the screen's
 *     filters, its search and its sort instead of its own ordering by code. A report that
 *     disagreed with the page it was taken from would be worse than no report.
 *
 * THE RAW TECHNICAL SHAPE IS GONE RATHER THAN HIDDEN BEHIND AN OPTION. Nothing consumed it: the
 * three HR buttons were its only callers, and the payroll feed it mirrored never travels as a file
 * — it is an internal port (`attendance-quantity.port.ts`) read in process. Keeping a second shape
 * alive for nobody is how a module acquires two answers to one question.
 */
export const ExportAttendanceQuerySchema = z
  .object({
    from: z.coerce.date(),
    to: z.coerce.date(),
    employeeId: objectId().optional(),
    /** The daily sheet's own filters, so the file is the sheet: several branches, departments and sections, ORed. */
    branchId: listQuery(objectId()),
    departmentId: sheetUnits,
    sectionId: sheetUnits,
    /** The sheet's own question about the days still open. */
    arrival: AttendanceSheetArrivalFilterSchema.optional(),
    registered: AttendanceRegistrationSchema.optional(),
    method: AttendanceSheetMethodSchema.optional(),
    /** Minutes after Cairo midnight: those whose first check-in fell from `cameFrom` up to, not at, `cameTo`. */
    cameFrom: zod3CoercedNumber().check(integer()).min(0).max(1440).optional(),
    cameTo: zod3CoercedNumber().check(integer()).min(0).max(1440).optional(),
    /**
     * Several statuses, as the sheet's own buckets pass them — it used to take one. A reader who
     * has filtered the screen to «غائب، لا يوجد تسجيل» and presses export means both.
     */
    status: listQuery(AttendanceDayStatusSchema),
    /** The screen's search box, so the file holds the rows the reader was actually looking at. */
    search: z.string().trim().min(1).check(utf16Max(100)).optional(),
    /** And the screen's order. Check-in ascending by default, as the sheet opens. */
    sortBy: AttendanceSheetSortSchema.default('checkIn'),
    sortDir: z.enum(['asc', 'desc']).default('asc'),
  })
  .strict()
  .refine((v) => v.to >= v.from, { path: ['to'], message: 'to must be on or after from' })
  // ONE EMPLOYEE MAY ASK FOR A YEAR; the whole company may ask for a quarter. The two shapes cost
  // very different amounts — a day of the sheet resolves every employed person on it — so the cap
  // follows the shape rather than splitting the endpoint in two.
  .refine(
    (v) =>
      (v.to.getTime() - v.from.getTime()) / 86_400_000 <= (v.employeeId === undefined ? 92 : 366),
    {
      path: ['to'],
      message: 'the export window is capped at 92 days, or 366 days for one employee',
    },
  );
export type ExportAttendanceQuery = z.infer<typeof ExportAttendanceQuerySchema>;

/** Range-capped: recomputation is a repair tool, not a batch job (the scheduler owns bulk). */
export const RecomputeAttendanceDaysSchema = z
  .object({
    employeeId: objectId().optional(),
    from: z.coerce.date(),
    to: z.coerce.date(),
  })
  .strict()
  .refine((v) => v.to >= v.from, { path: ['to'], message: 'to must be on or after from' })
  .refine((v) => (v.to.getTime() - v.from.getTime()) / 86_400_000 <= 92, {
    path: ['to'],
    message: 'recompute window is capped at 92 days',
  });
export type RecomputeAttendanceDays = z.infer<typeof RecomputeAttendanceDaysSchema>;

// ── The history backfill (Task 2) ───────────────────────────────────────────
//
// `days/recompute` above is capped at 92 days ON PURPOSE: it runs inside the request, and the
// branch servers call it every few seconds all morning. The backfill is the other job — ~655
// people across ~23 months, which is roughly 450,000 employee-days — and it cannot be done inside
// a request at all. So it is a RECORD plus worker jobs: the caller starts one, gets an id, and
// reads its progress; nothing waits on the HTTP connection.
export const AttendanceBackfillScopes = ['withPunches', 'all'] as const;
export const AttendanceBackfillScopeSchema = z.enum(AttendanceBackfillScopes);
export type AttendanceBackfillScope = (typeof AttendanceBackfillScopes)[number];

/**
 * `running` → `completed`, or `cancelled` if somebody stops it. There is deliberately no `failed`:
 * a run whose chunks failed is still a run that finished looking, and `failedChunks` with
 * `lastError` says so without pretending the whole thing never happened. A finished run with
 * failures is resumable, which is what one actually wants from it.
 */
export const AttendanceBackfillStatuses = ['running', 'completed', 'cancelled'] as const;
export const AttendanceBackfillStatusSchema = z.enum(AttendanceBackfillStatuses);
export type AttendanceBackfillStatus = (typeof AttendanceBackfillStatuses)[number];

/** Three years: the machines hold scans from December 2024, and a limit keeps a typo cheap. */
export const BACKFILL_MAX_SPAN_DAYS = 1_100;

export const StartAttendanceBackfillSchema = z
  .object({
    from: z.coerce.date(),
    to: z.coerce.date(),
    /** Omitted means everyone the engine may owe a row. */
    employeeIds: z.array(objectId()).min(1).max(2_000).optional(),
    /**
     * `withPunches` (the default) recomputes only the employee-days that actually carry a scan —
     * which is what an import changed, and a fraction of the span. `all` walks every day of the
     * window for every employee, which is what you want after a shift or pattern change, and
     * which also mints the `absent` / `noSchedule` rows for the days nobody scanned.
     */
    scope: AttendanceBackfillScopeSchema.default('withPunches'),
  })
  .strict()
  .refine((v) => v.to >= v.from, { path: ['to'], message: 'to must be on or after from' })
  .refine((v) => (v.to.getTime() - v.from.getTime()) / 86_400_000 <= BACKFILL_MAX_SPAN_DAYS, {
    path: ['to'],
    message: `the backfill window is capped at ${String(BACKFILL_MAX_SPAN_DAYS)} days`,
  });
export type StartAttendanceBackfill = z.infer<typeof StartAttendanceBackfillSchema>;

export const ListAttendanceBackfillsQuerySchema = z
  .object({ limit: zod3CoercedNumber().check(integer()).min(1).max(50).default(10) })
  .strict();
export type ListAttendanceBackfillsQuery = z.infer<typeof ListAttendanceBackfillsQuerySchema>;

/**
 * A backfill and how far it has got. Every count is READ FROM THE CHUNKS rather than tallied onto
 * this record as the run goes: a worker killed between finishing a chunk and tallying it would
 * leave a counter permanently short, and a progress figure that drifts is worse than none.
 */
export interface AttendanceBackfillDto {
  id: string;
  from: string;
  to: string;
  scope: AttendanceBackfillScope;
  status: AttendanceBackfillStatus;
  /** How many people the plan covers. */
  employees: number;
  totalChunks: number;
  doneChunks: number;
  failedChunks: number;
  /** The denominator of «x of y days recomputed», and its numerator. */
  totalDays: number;
  doneDays: number;
  /** Of the days done: rows written, rows refused because Payroll froze them, days that threw. */
  computed: number;
  skippedFrozen: number;
  failedDays: number;
  /** 0–100, rounded; 100 only once every chunk has been accounted for. */
  percent: number;
  startedAt: string;
  finishedAt: string | null;
  lastError: string | null;
}

/**
 * One derived answer for one employee on one work date — the row shape behind the §15.1
 * Attendance → Payroll feed contract. `frozenAt` is stamped by the freeze (AT-4); until then it
 * is null and the row is recomputable.
 */
export interface AttendanceDayDto {
  id: string;
  employeeId: string;
  /** Keyed by SHIFT START (D3): an overnight shift lands whole in its start date. */
  workDate: string;
  status: AttendanceDayStatus;
  shiftId: string | null;
  firstInAt: string | null;
  lastOutAt: string | null;
  workedMinutes: number;
  /** Raw minutes past grace (D4) — priced by Payroll, never here. */
  lateMinutes: number;
  earlyLeaveMinutes: number;
  /**
   * HOW MUCH OF THE REQUIRED DAY WAS NOT WORKED — the owner's «النقص», and the number the
   * flexible-hours rule of 18 November actually turns on.
   *
   * `required − worked` when that is positive, else 0. It is stored rather than derived at read
   * time because it is the figure a deduction would be priced from, and a quantity payroll may one
   * day read must be written by the same recompute that wrote the status it agrees with.
   *
   * It is NOT the same thing as `lateMinutes`, and the difference is the whole rule: somebody who
   * arrives at 09:40 and leaves at 17:40 has forty late minutes by the clock and NO shortfall, so
   * the day reads «حاضر». Lateness measures the arrival; shortfall measures the day.
   */
  shortfallMinutes: number;
  /**
   * The minutes this date was supposed to hold — the shift's own span, or the default pattern's
   * (480 for 09:00–17:00). Null when nobody has said when this person works, which is also when
   * nothing can be late, short or overtime.
   */
  requiredMinutes: number | null;
  /** What the engine derived; approval (AT-5) releases some of it into `approvedOvertimeMinutes`. */
  overtimeMinutes: number;
  /** Only this number ever reaches the Payroll feed (D5). */
  approvedOvertimeMinutes: number;
  /** The covering leave request when `status = onLeave`; the paid split stays in Leave (R7). */
  leaveId: string | null;
  flags: AttendanceDayFlag[];
  /** The EMPLOYEE's branch (D8/ADR-015) — the payroll/GL axis, never the punch's. */
  branchId: string;
  computedAt: string;
  frozenAt: string | null;
  /** Optimistic-concurrency token for the one client write the row accepts: overtime approval. */
  version: number;
  /** Display labels, enriched on the scoped list reads (AT-6) — never stored on the row. */
  employeeCode?: string;
  employeeName?: string;
}

// ── Regularizations (§7, D7 as ruled: TWO approval steps) ───────────────────

/**
 * The Leave chain, deliberately: `pendingManager → pendingHr` is the same pair
 * `LEAVE_REQUEST_STATUSES` runs, so the approval machinery and its tests carry over. `draft` is
 * declared for the lifecycle's sake but the API creates SUBMITTED requests — the composing state
 * lives in the client, exactly as it does for leave. An employee with no manager submits straight
 * to `pendingHr` (the Leave precedent for the missing-manager deadlock).
 */
export const ATTENDANCE_REGULARIZATION_STATUSES = [
  'draft',
  'pendingManager',
  'pendingHr',
  'approved',
  'rejected',
  'cancelled',
] as const;
export const AttendanceRegularizationStatusSchema = z.enum(ATTENDANCE_REGULARIZATION_STATUSES);
export type AttendanceRegularizationStatus = z.infer<typeof AttendanceRegularizationStatusSchema>;

/**
 * A regularization proposes the day's PUNCH TRUTH, not its derived numbers (ADR-027): on final
 * approval the proposal becomes `regularization` punches (AT-D2), the old punches are superseded,
 * and the day is recomputed — never hand-edited. `employeeId` is for the D7 HR direct edit only:
 * a caller holding `attendance.decideRegularization` files for someone else and the request applies
 * immediately, with the mandatory reason audited.
 *
 * `clientRequestId` makes a self-service filing idempotent (offline-mode design §3.11): the form
 * makes one when it opens, and a send repeated with it — a reply lost on a weak network, or the
 * phone's send queue sending again — is answered with the request it already filed, never a second
 * one. Only a filing for oneself carries it: a direct edit is a decision, so it is never queued or
 * replayed, and the two are refused together.
 *
 * The object before its refinements, so the send queue's kind can drop `employeeId` from it and
 * apply the same refinements again (`QueuedAttendanceRegularizationSchema`).
 */
export const CreateAttendanceRegularizationObject = z
  .object({
    workDate: z.coerce.date(),
    proposedInAt: z.coerce.date(),
    proposedOutAt: z.coerce.date(),
    reason: z.string().trim().check(utf16Min(3)).check(utf16Max(500)),
    /** HR direct edit (D7): omit to file for yourself. */
    employeeId: objectId().optional(),
    /** Made once per filing by the form; a repeat answers with the request it filed. */
    clientRequestId: z.string().guid().optional(),
  })
  .strict();

const proposedOutAfterIn = (v: { proposedInAt: Date; proposedOutAt: Date }): boolean =>
  v.proposedOutAt > v.proposedInAt;
const PROPOSED_OUT_AFTER_IN = {
  path: ['proposedOutAt'],
  message: 'the proposed out must be after the proposed in',
};
const notADirectEditWithAnId = (v: {
  employeeId?: string | undefined;
  clientRequestId?: string | undefined;
}): boolean => v.employeeId === undefined || v.clientRequestId === undefined;
const NOT_A_DIRECT_EDIT_WITH_AN_ID = {
  path: ['clientRequestId'],
  message:
    'employeeId and clientRequestId are never sent together: a direct edit is never replayed',
};

export const CreateAttendanceRegularizationSchema = CreateAttendanceRegularizationObject.refine(
  proposedOutAfterIn,
  PROPOSED_OUT_AFTER_IN,
).refine(notADirectEditWithAnId, NOT_A_DIRECT_EDIT_WITH_AN_ID);
export type CreateAttendanceRegularization = z.infer<typeof CreateAttendanceRegularizationSchema>;

/**
 * The body of the phone's queued regularization (the send queue's `attendanceRegularization` kind,
 * offline-mode design §3.7): the self-service filing, with no `employeeId` — strict, so one is
 * refused — and the same refinements applied again. The queue item's own id is the
 * `clientRequestId` it is sent with.
 */
export const QueuedAttendanceRegularizationSchema = CreateAttendanceRegularizationObject.omit({
  employeeId: true,
})
  .refine(proposedOutAfterIn, PROPOSED_OUT_AFTER_IN)
  .refine(notADirectEditWithAnId, NOT_A_DIRECT_EDIT_WITH_AN_ID);
export type QueuedAttendanceRegularization = z.infer<typeof QueuedAttendanceRegularizationSchema>;

export const DecideAttendanceRegularizationSchema = z
  .object({
    verdict: z.enum(['approve', 'reject']),
    comment: z.string().check(utf16Max(500)).optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type DecideAttendanceRegularization = z.infer<
  typeof DecideAttendanceRegularizationSchema
>;

export const CancelAttendanceRegularizationSchema = z
  .object({ version: zod3Number().check(integer()).min(0) })
  .strict();
export type CancelAttendanceRegularization = z.infer<
  typeof CancelAttendanceRegularizationSchema
>;

export const ListAttendanceRegularizationsQuerySchema = PaginationQuerySchema.extend({
  /** The statuses asked about, ORed — «هنخلي كل الفلترز multi». One value still parses. */
  status: listQuery(AttendanceRegularizationStatusSchema),
  employeeId: objectId().optional(),
  branchId: objectId().optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  /**
   * The post-freeze corrections (P-HR-08) — approved after their month was closed.
   *
   * The stamp has existed since AT-5 and NOTHING could find it: no filter, no screen, no reader
   * outside this module. So a correction that landed after a freeze was recorded, left the frozen
   * row untouched exactly as designed, and then went nowhere — the one case where somebody has to
   * act by hand was the one case nobody could list.
   *
   * A filter, not a new endpoint: the organization-wide read already exists and is already behind
   * `attendance.decideRegularization`.
   *
   * NOT `z.coerce.boolean()`, and the difference is not cosmetic: `Boolean('false')` is `true`, so
   * a coerced query string makes `postFreeze=false` mean `postFreeze=true` — the filter would
   * answer the opposite of the question. Both halves are real questions here ("what needs a human"
   * and "what recomputed normally"), so the string is parsed rather than coerced. The boolean arm
   * is for a caller that already has one.
   */
  postFreeze: z
    .union([
      z.boolean(),
      z
        .enum(['true', 'false'])
        .check(validBeforeTransform())
        .transform((value) => value === 'true'),
    ])
    .check(firstCheckedOption())
    .optional(),
}).strict();
export type ListAttendanceRegularizationsQuery = z.infer<
  typeof ListAttendanceRegularizationsQuerySchema
>;

export interface AttendanceRegularizationDto {
  id: string;
  employeeId: string;
  workDate: string;
  proposedInAt: string;
  proposedOutAt: string;
  reason: string;
  status: AttendanceRegularizationStatus;
  /**
   * Stamped at FINAL approval when the day was already frozen (§7): the frozen row was not
   * touched, and Payroll treats the approved correction as a forward adjustment — never a
   * restatement.
   */
  postFreeze: boolean;
  /** D7 HR direct edit — filed and applied by HR in one act, with the mandatory reason. */
  direct: boolean;
  managerDecidedBy: string | null;
  managerDecidedAt: string | null;
  managerComment: string | null;
  hrDecidedBy: string | null;
  hrDecidedAt: string | null;
  hrComment: string | null;
  branchId: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  /** Display labels, enriched on the list reads (AT-6) — never stored on the row. */
  employeeCode?: string;
  employeeName?: string;
}

// ── Manager day decisions (§3 stage 3) ──────────────────────────────────────

/**
 * What a manager can decide about one employee-day.
 *
 * NONE OF THEM EDITS THE DAY ROW, AND NONE OF THEM TOUCHES A PUNCH. A decision is an INPUT to the
 * derivation: `computeDay` loads it and the engine applies it, every time. That is what makes it
 * survive the branch servers calling `days/recompute` every few seconds — a judgement written onto
 * the derived row would be erased by the next recompute, which is the one thing it must not be.
 *
 * It also means the device's evidence is never altered to make a decision stick. `markPresent` and
 * `editTimes` supply the times the manager vouches for and the engine derives from those instead;
 * `markAbsent`, `markRest`, `markSubstitute` and `markMission` decide the day outright. Either way
 * the punches stay exactly as the devices recorded them, and the day carries the
 * `overriddenByManager` flag so a reviewer can see that the status was judged rather than read.
 * Revoking is then exact: the decision stops being live, the day is recomputed, and what the
 * devices saw is still what they saw.
 *
 * THE THREE OUTRIGHT TYPES AFTER `markAbsent` are the other answers a status officer gives for a
 * day nobody punched (docs/12-planning/attendance-status-officers-design.md §4.4), and HR and
 * managers can give them too: `markRest` («راحة») derives `dayOff`, `markSubstitute` («بدل»)
 * derives `substituteDay` and names the day it replaces, and `markMission` («مأمورية») derives
 * `mission`, an attended day (E-1). Like `markAbsent` they carry no times, and like every decision
 * they come after leave, the holiday and the weekend, so none of them can talk over those.
 *
 * `markOther` («أخرى») is the status officer's alone: it derives `other`, and its reason is what the
 * day was.
 *
 * Nothing about lateness or overtime is special-cased for a decision. A vouched-for arrival is
 * late against the same grace and a vouched-for span earns overtime by the same arithmetic — the
 * manager supplies the evidence, not the verdict.
 *
 * `revoke` undoes a decision by RECORDING one, never by deleting: the original row stays, marked
 * `revoked`, and the new row says who undid it and why.
 */
export const ATTENDANCE_DECISION_TYPES = [
  'markPresent',
  'markAbsent',
  'editTimes',
  'markRest',
  'markSubstitute',
  'markMission',
  'markOther',
  'revoke',
] as const;
export const AttendanceDecisionTypeSchema = z.enum(ATTENDANCE_DECISION_TYPES);
export type AttendanceDecisionType = z.infer<typeof AttendanceDecisionTypeSchema>;

/**
 * `applied` is the ordinary outcome — a manager deciding a recent day acts on their own authority
 * and it takes effect at once. `pendingHr` is the OLD-DAY path: past
 * `hr.attendance.decisionApprovalAfterDays`, the decision is recorded but changes nothing until
 * HR approves it. There is no `pendingManager`: the manager IS the first step here, unlike a
 * regularization, which an employee files and a manager then judges.
 */
export const ATTENDANCE_DECISION_STATUSES = [
  'applied',
  'pendingHr',
  'rejected',
  'revoked',
] as const;
export const AttendanceDecisionStatusSchema = z.enum(ATTENDANCE_DECISION_STATUSES);
export type AttendanceDecisionStatus = z.infer<typeof AttendanceDecisionStatusSchema>;

/** The decision types that settle a day outright, and so carry no times. */
const OUTRIGHT_DECISION_TYPES: readonly string[] = [
  'markAbsent',
  'markRest',
  'markSubstitute',
  'markMission',
];

/**
 * A REASON IS MANDATORY on every decision, including the revocation. The whole value of this
 * feature to a later reviewer — and the whole protection for the manager who used it — is that the
 * record says why, in their own words, at the time.
 *
 * `inAt`/`outAt` carry the times for `markPresent` and `editTimes`. A `markPresent` with `inAt`
 * alone is honest and expected: on this payroll most people scan on arrival and never scan out, so
 * a manager vouching for an arrival should not have to invent a departure. It derives `checkedIn`,
 * exactly as the device's own single punch does.
 *
 * `markAbsent`, `markRest`, `markSubstitute` and `markMission` carry no times: each decides the
 * day, it does not describe one. `substituteFor` is the day a «بدل» replaces — required on
 * `markSubstitute`, refused on every other type, and never the work date itself (E-7: a day cannot
 * stand in for itself). Nothing checks it against the calendar or a balance, because no «بدل»
 * balance is kept yet (D-SO-3). `source` is not part of this body: the server sets it.
 */
export const CreateAttendanceDecisionSchema = z
  .object({
    employeeId: objectId(),
    workDate: z.coerce.date(),
    type: z.enum([
      'markPresent',
      'markAbsent',
      'editTimes',
      'markRest',
      'markSubstitute',
      'markMission',
    ]),
    inAt: z.coerce.date().optional(),
    outAt: z.coerce.date().optional(),
    // A date string or a Date, and nothing else: coercing first would read `null` or `0` as
    // 1 January 1970, a replaced day nobody chose, and the DTO's `null` is a shape a client may
    // well send back.
    substituteFor: z
      .union([z.string(), z.date()])
      .check(firstCheckedOption())
      .pipe(z.coerce.date())
      .optional(),
    reason: z.string().trim().check(utf16Min(3)).check(utf16Max(500)),
  })
  .strict()
  .refine(
    (v) =>
      !OUTRIGHT_DECISION_TYPES.includes(v.type) || (v.inAt === undefined && v.outAt === undefined),
    {
      path: ['inAt'],
      message: 'this decision records no times — it decides the day, it does not describe one',
    },
  )
  .refine((v) => OUTRIGHT_DECISION_TYPES.includes(v.type) || v.inAt !== undefined, {
    path: ['inAt'],
    message: 'an arrival time is required',
  })
  .refine((v) => v.type !== 'editTimes' || v.outAt !== undefined, {
    path: ['outAt'],
    message: 'editTimes corrects a span — give both ends',
  })
  .refine((v) => v.outAt === undefined || v.inAt === undefined || v.outAt > v.inAt, {
    path: ['outAt'],
    message: 'the departure must be after the arrival',
  })
  .refine((v) => v.type !== 'markSubstitute' || v.substituteFor !== undefined, {
    path: ['substituteFor'],
    message: 'a substitute day names the day it replaces',
  })
  .refine((v) => v.type === 'markSubstitute' || v.substituteFor === undefined, {
    path: ['substituteFor'],
    message: 'only a substitute day names a day it replaces',
  })
  .refine((v) => v.substituteFor === undefined || ymdOf(v.substituteFor) !== ymdOf(v.workDate), {
    path: ['substituteFor'],
    message: 'a day cannot stand in for itself',
  });
export type CreateAttendanceDecision = z.infer<typeof CreateAttendanceDecisionSchema>;

export const DecideAttendanceDecisionSchema = z
  .object({
    verdict: z.enum(['approve', 'reject']),
    comment: z.string().check(utf16Max(500)).optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type DecideAttendanceDecision = z.infer<typeof DecideAttendanceDecisionSchema>;

/** Revoking is itself a decision, so it carries its own mandatory reason. */
export const RevokeAttendanceDecisionSchema = z
  .object({
    reason: z.string().trim().check(utf16Min(3)).check(utf16Max(500)),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type RevokeAttendanceDecision = z.infer<typeof RevokeAttendanceDecisionSchema>;

export const ListAttendanceDecisionsQuerySchema = PaginationQuerySchema.extend({
  status: listQuery(AttendanceDecisionStatusSchema),
  type: listQuery(AttendanceDecisionTypeSchema),
  employeeId: objectId().optional(),
  branchId: listQuery(objectId()),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  /** The manager whose decisions are being reviewed — the §4 accountability read. */
  decidedBy: objectId().optional(),
}).strict();
export type ListAttendanceDecisionsQuery = z.infer<typeof ListAttendanceDecisionsQuerySchema>;

export interface AttendanceDecisionDto {
  id: string;
  employeeId: string;
  workDate: string;
  type: AttendanceDecisionType;
  inAt: string | null;
  outAt: string | null;
  reason: string;
  status: AttendanceDecisionStatus;
  /** True when the day held device evidence that this decision decided against (§4 warning). */
  overrodePunch: boolean;
  decidedBy: string | null;
  decidedAt: string | null;
  hrDecidedBy: string | null;
  hrDecidedAt: string | null;
  hrComment: string | null;
  /** The decision this one revokes, on a `revoke` row; null on every other row. */
  revokesId: string | null;
  /** The day a `markSubstitute` («بدل») replaces, 'YYYY-MM-DD'; null on every other row. */
  substituteFor: string | null;
  /**
   * `statusOfficer` on a decision a status officer recorded; null on a manager's or HR's, and on
   * every row written before officers existed. Set by the server, never sent.
   */
  source: 'statusOfficer' | null;
  branchId: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  /** Display labels, enriched on the list reads — never stored on the row. */
  employeeCode?: string;
  employeeName?: string;
  /**
   * Who decided, and who approved it, by name. Resolved on the read like the employee labels and
   * for the same reason: a decision is answerable to a PERSON, and a screen showing an opaque id
   * cannot be used to hold anybody to it.
   */
  decidedByName?: LocalizedString;
  hrDecidedByName?: LocalizedString;
}

/**
 * The §4 accountability read: who has been deciding days, how often, and how often against the
 * devices.
 *
 * `flagged` is a PROMPT TO LOOK, not a verdict and not a limit. Nothing is blocked by crossing the
 * threshold — a manager whose fingerprint reader broke will legitimately cross it, and that is
 * precisely the week somebody should look at. The count and the threshold are both returned so the
 * screen can say how far over, rather than only that it is.
 */
export interface AttendanceDecisionSignalDto {
  decidedBy: string;
  /** Localized, because a person's name is shown in the reader's language everywhere else. */
  decidedByName: LocalizedString;
  total: number;
  /** Of those, the ones taken on a day that DID hold device evidence at the time. */
  overrodePunch: number;
  flagged: boolean;
}

export interface AttendanceDecisionSignalsDto {
  from: string;
  to: string;
  /** Scaled from the weekly setting to the window actually asked about. */
  threshold: number;
  managers: AttendanceDecisionSignalDto[];
}

/** The decisions CSV — its own permission and its own audit row, like the attendance export. */
export const ExportAttendanceDecisionsQuerySchema = z
  .object({
    from: z.coerce.date(),
    to: z.coerce.date(),
    employeeId: objectId().optional(),
    branchId: listQuery(objectId()),
    status: listQuery(AttendanceDecisionStatusSchema),
    type: listQuery(AttendanceDecisionTypeSchema),
    decidedBy: objectId().optional(),
  })
  .strict()
  .refine((v) => v.to >= v.from, { path: ['to'], message: 'to must be on or after from' })
  .refine((v) => (v.to.getTime() - v.from.getTime()) / 86_400_000 <= 92, {
    path: ['to'],
    message: 'the export window is capped at 92 days',
  });
export type ExportAttendanceDecisionsQuery = z.infer<typeof ExportAttendanceDecisionsQuerySchema>;

export const AttendanceDecisionSignalsQuerySchema = z
  .object({
    from: z.coerce.date(),
    to: z.coerce.date(),
    branchId: listQuery(objectId()),
  })
  .strict()
  .refine((v) => v.to >= v.from, { path: ['to'], message: 'to must be on or after from' })
  .refine((v) => (v.to.getTime() - v.from.getTime()) / 86_400_000 <= 92, {
    path: ['to'],
    message: 'the review window is capped at 92 days',
  });
export type AttendanceDecisionSignalsQuery = z.infer<typeof AttendanceDecisionSignalsQuerySchema>;

// ── Overtime approval (D5) ──────────────────────────────────────────────────

/**
 * QUANTITY RELEASE ONLY. The ceiling — never above the derived `overtimeMinutes` — is enforced
 * server-side against the day record; nothing here knows what a minute is worth. Pricing is
 * Payroll's: the approved figure crosses as a QUANTITY for a `perMinute` pay item (PY-4), and no
 * overtime premium or multiplier exists to apply to it.
 */
export const ApproveOvertimeSchema = z
  .object({
    approvedMinutes: zod3Number().check(integer()).min(0).max(1440),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type ApproveOvertime = z.infer<typeof ApproveOvertimeSchema>;

// ── Notification templates (§9 — the three AT-5 sends) ─────────────────────

export const HrAttendanceTemplates = {
  RegularizationSubmitted: 'hr.attendance.regularizationSubmitted',
  RegularizationDecided: 'hr.attendance.regularizationDecided',
  OvertimeApproved: 'hr.attendance.overtimeApproved',
  /**
   * The two sweep notices (§9, AT-7). Both are INFORMATIVE: they tell the employee what the
   * engine recorded and how to correct it. Neither carries a consequence — attendance records
   * facts, and no disciplinary step follows from one automatically.
   */
  AbsenceRecorded: 'hr.attendance.absenceRecorded',
  MissingCheckout: 'hr.attendance.missingCheckout',
  /**
   * The status officer's morning count (docs/12-planning/attendance-status-officers-design.md
   * §4.7): how many of their employees' days nobody has answered for yet. Sent to the officer,
   * never to the employee, and it opens their page «تحديد موقف الموظفين».
   */
  StatusOfficerDaysWaiting: 'hr.attendance.statusOfficerDaysWaiting',
} as const;
export type HrAttendanceTemplateKey =
  (typeof HrAttendanceTemplates)[keyof typeof HrAttendanceTemplates];

// ── Events (§8) ─────────────────────────────────────────────────────────────

export const HrAttendanceEvents = {
  PunchRecorded: 'hr.attendance.punchRecorded',
  PunchesImported: 'hr.attendance.punchesImported',
  DayComputed: 'hr.attendance.dayComputed',
  DayAbsent: 'hr.attendance.dayAbsent',
  PeriodFrozen: 'hr.attendance.periodFrozen',
  RegularizationRequested: 'hr.attendance.regularizationRequested',
  RegularizationDecided: 'hr.attendance.regularizationDecided',
  OvertimeApproved: 'hr.attendance.overtimeApproved',
} as const;
export type HrAttendanceEventName = (typeof HrAttendanceEvents)[keyof typeof HrAttendanceEvents];

export const AttendancePunchRecordedPayloadV1 = z.object({
  punchId: objectId(),
  employeeId: objectId(),
  at: z.string(),
  direction: AttendancePunchDirectionSchema,
  source: AttendancePunchSourceSchema,
});

export const AttendancePunchesImportedPayloadV1 = z.object({
  batchId: z.string(),
  imported: zod3Number().check(integer()).min(0),
  duplicates: zod3Number().check(integer()).min(0),
  quarantined: zod3Number().check(integer()).min(0),
});

export const AttendanceDayPayloadV1 = z.object({
  employeeId: objectId(),
  workDate: z.string(),
  status: AttendanceDayStatusSchema,
  branchId: objectId(),
});

export const AttendancePeriodFrozenPayloadV1 = z.object({
  /**
   * `YYYY-MM`, Cairo calendar month. A plain string here — the freeze seam is what validates
   * the shape; the catalogue's sample generator only knows how to invent unconstrained strings.
   */
  period: z.string(),
  from: z.string(),
  to: z.string(),
  /** Rows newly stamped by THIS freeze — 0 never publishes (an idempotent re-freeze is silent). */
  frozenRows: zod3Number().check(integer()).min(0),
});

export const AttendanceRegularizationRequestedPayloadV1 = z.object({
  regularizationId: objectId(),
  employeeId: objectId(),
  workDate: z.string(),
  status: AttendanceRegularizationStatusSchema,
});

export const AttendanceRegularizationDecidedPayloadV1 = z.object({
  regularizationId: objectId(),
  employeeId: objectId(),
  workDate: z.string(),
  step: z.enum(['manager', 'hr']),
  verdict: z.enum(['approve', 'reject']),
  status: AttendanceRegularizationStatusSchema,
  /** True when the correction landed on a frozen day and flows forward as an adjustment (§7). */
  postFreeze: z.boolean(),
});

export const AttendanceOvertimeApprovedPayloadV1 = z.object({
  employeeId: objectId(),
  workDate: z.string(),
  approvedMinutes: zod3Number().check(integer()).min(0),
  branchId: objectId(),
});

// ── The Attendance → Payroll feed contract (§15.1, D10 — owner-approved, binding) ──

/**
 * The twelve fields, BY NAME AND IN ORDER. This tuple is the contract's spine: the feed rows
 * carry exactly these keys — no id, no computedAt, no first/last punch instants, and above all
 * no unapproved `overtimeMinutes` — and a test holds the row shape to this list.
 */
export const ATTENDANCE_FEED_FIELDS = [
  'employeeId',
  'workDate',
  'status',
  'shiftId',
  'workedMinutes',
  'lateMinutes',
  'earlyLeaveMinutes',
  'approvedOvertimeMinutes',
  'leaveId',
  'branchId',
  'flags',
  'frozenAt',
] as const;

/**
 * One frozen daily row as Payroll reads it. Quantities and classification only: the paid split
 * of an `onLeave` day stays in Leave's `paidBreakdown` (reached via `leaveId`), and every minute
 * here is a fact, never a price.
 */
export const AttendanceFeedRowSchema = z
  .object({
    employeeId: objectId(),
    /** `YYYY-MM-DD`, keyed by shift start (D3). */
    workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    status: AttendanceDayStatusSchema,
    shiftId: objectId().nullable(),
    workedMinutes: zod3Number().check(integer()).min(0),
    lateMinutes: zod3Number().check(integer()).min(0),
    earlyLeaveMinutes: zod3Number().check(integer()).min(0),
    /** Only what the D5 approval released — the derived remainder never reaches this feed. */
    approvedOvertimeMinutes: zod3Number().check(integer()).min(0),
    leaveId: objectId().nullable(),
    branchId: objectId(),
    flags: z.array(AttendanceDayFlagSchema),
    /** ISO instant — always set: an unfrozen row never leaves the module. */
    frozenAt: z.string(),
  })
  .strict();
export type AttendanceFeedRow = z.infer<typeof AttendanceFeedRowSchema>;

// ── Setting keys (§9, `hr.attendance.*` per D-PR-01) ────────────────────────

export const HrAttendanceSettingKeys = {
  /** D1 — the web self-punch gate, default OFF. Recording a `web` punch is refused while off. */
  SelfPunchEnabled: 'hr.attendance.selfPunchEnabled',
  /** Cairo hour (0–23) at which the nightly compute for the previous day runs. */
  AutoComputeHour: 'hr.attendance.autoComputeHour',
  /**
   * D5, default TRUE: derived overtime waits for an explicit approval. When switched off the
   * engine releases the derived minutes automatically — a decision to spend money without a
   * decision, which is why the default says no.
   */
  OvertimeRequiresApproval: 'hr.attendance.overtimeRequiresApproval',
  /**
   * §9, default TRUE: the daily sweep tells an employee their day was recorded as an absence, so
   * a wrong one can be regularized while the facts are still fresh. Switching it off silences the
   * notice only — the day record itself is unaffected either way.
   */
  AbsenceNotify: 'hr.attendance.absenceNotify',
  /**
   * WHETHER WORKING TIMES ARE IN FORCE AT ALL, default FALSE by the owner's ruling of 23 December:
   * «مش عايز مواعيد حضور وانصراف تبقى فعالة .. المهم إن الشخص يبصم حضور وانصراف فقط».
   *
   * Off, nobody is expected at any hour: shift assignments, the departments' hours and the default
   * pattern below stay stored and are not read, so no day is late, short, early or overtime — a
   * day is its check-in and its check-out. On, all three apply again as they were left.
   */
  WorkingTimesEnabled: 'hr.attendance.workingTimesEnabled',

  /**
   * THE DEFAULT WORKING PATTERN (Attendance v2, stage 1b) — the expectation that applies to an
   * employee nobody has assigned a shift to.
   *
   * WHY IT EXISTS. `late`, `earlyLeave` and `absent` all need somebody to have said when the
   * person was due. Until now that could only be said per employee, through a shift assignment,
   * and most of this workforce has none — so for most people the engine could report the times it
   * saw and nothing else. One pattern, set once, gives the whole company those three answers
   * without assigning shifts one by one. A REAL ASSIGNMENT ALWAYS WINS over it.
   *
   * WHY SIX SCALARS RATHER THAN ONE OBJECT. The settings screen picks its editor from the
   * declared type: `boolean`, `number` and `string` are editable, and anything else falls to
   * read-only (`editorFor` in `settings-view.ts`). An object-valued pattern would therefore be
   * unreachable for the HR staff who are supposed to own it. Six scalars are editable today, in
   * the screen that already exists, with no new form to build.
   *
   * SCOPE: organization, with a per-branch override — the mechanism the weekend setting and the
   * notification settings already use, resolved against the employee's own branch.
   *
   * `enabled` DEFAULTS TO FALSE, so the pattern ships inert: until somebody fills in the hours
   * and switches it on, every derivation behaves exactly as it did before 1b. There is
   * deliberately no `crossesMidnight` key — it is inferred as `endTime <= startTime`, so a
   * pattern cannot be saved in the self-contradictory state of 09:00–17:00 "crossing midnight".
   */
  DefaultPatternEnabled: 'hr.attendance.defaultPattern.enabled',
  DefaultPatternStartTime: 'hr.attendance.defaultPattern.startTime',
  DefaultPatternEndTime: 'hr.attendance.defaultPattern.endTime',
  DefaultPatternBreakMinutes: 'hr.attendance.defaultPattern.breakMinutes',
  DefaultPatternGraceInMinutes: 'hr.attendance.defaultPattern.graceInMinutes',
  DefaultPatternGraceOutMinutes: 'hr.attendance.defaultPattern.graceOutMinutes',
  /**
   * How many days back a manager may decide a day on their own authority (stage 3). Beyond it the
   * decision is recorded as `pendingHr` and takes effect only when HR approves it — the older the
   * day, the more likely the correction is reconstruction rather than recollection.
   */
  DecisionApprovalAfterDays: 'hr.attendance.decisionApprovalAfterDays',
  /**
   * How many decisions a single manager may record in a week before the review screen flags them
   * (stage 4). It is a PROMPT TO LOOK, never a limit: nothing is blocked, refused or undone by it.
   * A manager whose devices are broken will legitimately cross it, which is exactly the case
   * somebody should see.
   */
  DecisionWeeklyReviewThreshold: 'hr.attendance.decisionWeeklyReviewThreshold',

  /**
   * HOW OLD A SCAN MAY BE AND STILL BE IMPORTED, in days. `0` means no limit, and that is the
   * default.
   *
   * It used to be a constant of 90, written as a sanity window against device clock drift. The
   * branch machines turned out to hold 67,839 scans going back to December 2024, of which 62,505
   * had never reached ECMS at all: the branch app refuses to offer anything older than the limit,
   * so every one of those days was invisible here and nobody could see that it was. A window that
   * was protecting against a mistyped clock was quietly deciding that two years of attendance did
   * not exist.
   *
   * The FUTURE guard is untouched and is not a setting: a scan dated next week is a broken clock
   * in every case, and no history import needs one.
   */
  ImportMaxAgeDays: 'hr.attendance.importMaxAgeDays',
  MinPunchGapMinutes: 'hr.attendance.minPunchGapMinutes',
  CountAbsence: 'hr.attendance.countAbsence',
  /**
   * WORKING HOURS PER DEPARTMENT — `{ [departmentId]: { hours, startTime } }`. An employee with no
   * shift assignment is expected to work their department's hours, starting at its start time (or
   * the company pattern's). Departments not listed use the company default pattern (09:00–17:00,
   * eight hours). 24 hours is allowed (security): the day ends at the same time the next day, so
   * leaving before the 24 hours are done is a short / early-leave day.
   */
  DepartmentHours: 'hr.attendance.departmentHours',
} as const;

const hhmm = () => z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'expected HH:mm');

export const DepartmentHoursRuleSchema = z
  .object({
    hours: zod3Number().min(0.5).max(24),
    startTime: hhmm().nullable().default(null),
  })
  .strict();
export type DepartmentHoursRule = z.infer<typeof DepartmentHoursRuleSchema>;

export const DepartmentHoursMapSchema = zod3Record(
  z.string().regex(/^[a-f0-9]{24}$/),
  DepartmentHoursRuleSchema,
);
export type DepartmentHoursMap = z.infer<typeof DepartmentHoursMapSchema>;

// ── Punch devices (D12.5, D12.7 — AT-D1) ────────────────────────────────────

/**
 * A punch device is a REAL THING IN A REAL PLACE, and until AT-D1 it was a string.
 *
 * `deviceId` lived on the punch as free text: nothing said which devices exist, none could be
 * deactivated, and none could be observed to have gone quiet. D12.5 makes it an entity so that
 * those three questions have answers.
 *
 * WHAT IS DELIBERATELY ABSENT: protocol, host, port, credentials, polling interval. D12-T — how
 * rows physically reach ECMS — is OPEN, and a connection field added now would be a guess wearing
 * a schema. The registry answers «which devices exist and where are they»; it does not answer
 * «how do we talk to them», and §17.4 of the design says why the second question waits for the
 * physical unit rather than for an opinion.
 */
export const AttendanceDeviceDtoKeys = ['id', 'code', 'name', 'branchId', 'isActive'] as const;

export interface AttendanceDeviceDto {
  id: string;
  /**
   * The identifier the device itself reports on a punch row, and the key `deviceId` resolves
   * against. Uppercased on write so a device that shouts and a device that whispers are one
   * device — a punch row arriving as `hq-gate-1` must not create a second registry entry.
   */
  code: string;
  name: string;
  /**
   * D12.7 — where the device physically stands. This is what `branchIdAtPunch` records, so a
   * punch says where it HAPPENED rather than where its owner is filed.
   */
  branchId: string;
  branchName: LocalizedString | null;
  /** A retired device keeps its history and stops accepting new rows. */
  isActive: boolean;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Device codes are matched case-insensitively; this is the one normalization, applied on write. */
export const normalizeDeviceCode = (code: string): string => code.trim().toUpperCase();

export const CreateAttendanceDeviceSchema = z
  .object({
    code: z.string().trim().min(1).check(utf16Max(100)),
    name: z.string().trim().min(1).check(utf16Max(200)),
    /** Required: a device that is nowhere cannot answer the question D12.7 exists to answer. */
    branchId: objectId(),
    note: z.string().trim().check(utf16Max(500)).optional(),
  })
  .strict();
export type CreateAttendanceDevice = z.infer<typeof CreateAttendanceDeviceSchema>;

/**
 * `code` is absent on purpose: it is what historical punches were keyed by, so renaming it would
 * silently orphan every row that already carries the old value. A mistyped code is a new device
 * and a deactivated old one — the same stance the punch itself takes towards being wrong.
 */
export const UpdateAttendanceDeviceSchema = z
  .object({
    name: z.string().trim().min(1).check(utf16Max(200)).optional(),
    branchId: objectId().optional(),
    isActive: z.boolean().optional(),
    note: z.string().trim().check(utf16Max(500)).nullable().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict()
  .refine(
    (v) =>
      v.name !== undefined ||
      v.branchId !== undefined ||
      v.isActive !== undefined ||
      v.note !== undefined,
    { message: 'an update must change something' },
  );
export type UpdateAttendanceDevice = z.infer<typeof UpdateAttendanceDeviceSchema>;

export const ListAttendanceDevicesQuerySchema = PaginationQuerySchema.extend({
  branchId: objectId().optional(),
  isActive: z.coerce.boolean().optional(),
  search: z.string().trim().min(1).check(utf16Max(100)).optional(),
}).strict();
export type ListAttendanceDevicesQuery = z.infer<typeof ListAttendanceDevicesQuerySchema>;

/**
 * ENROLMENT MAPPING (AT-D3, D12-T·6) — who the device thinks it saw.
 *
 * A punch device does not know an employee number. It knows the id somebody typed when they
 * enrolled a finger on it, and the confirmed export from the K40 Pro proves those two are not the
 * same namespace: its 257 enrolment ids run `1` … `702255` with prefixes 100/101/102/200/300/301/702,
 * while an ECMS `employeeNumber` is a zero-padded global sequence starting `000001`. Feeding one to
 * the other would not fail loudly — it would resolve nobody today and could resolve the WRONG
 * PERSON the day the sequence reaches six figures.
 *
 * So the mapping is a stored fact, never a derivation. `{deviceId, enrollmentNo}` is the key, per
 * DEVICE rather than global: two devices are two enrolment namespaces unless somebody proves
 * otherwise, and a per-device key that turns out to be globally unique costs nothing, while a
 * global key that turns out to be per-device silently attributes one person's punches to another.
 *
 * The device's own `Name` field is NOT identity and is not stored: 26% of rows in the confirmed
 * export carry the enrolment id in place of a name, because nobody typed one.
 */
export interface AttendanceEnrollmentDto {
  id: string;
  /** The registered device this enrolment belongs to. */
  deviceId: string;
  deviceCode: string;
  deviceName: string | null;
  /** What the device reports for this person — its own id, verbatim. */
  enrollmentNo: string;
  employeeId: string;
  employeeName: LocalizedString | null;
  employeeNumber: string | null;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Trim only. Deliberately NOT uppercased and NOT numeric-normalized, unlike a device code.
 *
 * A device code is a name a person chose for a wall, so `hq-gate-1` and `HQ-GATE-1` are one wall.
 * An enrolment number is an opaque token the device compares byte for byte: `01` and `1` may be
 * two different people, and deciding they are one would merge two employees' attendance with
 * nothing to show it happened.
 */
export const normalizeEnrollmentNo = (value: string): string => value.trim();

export const CreateAttendanceEnrollmentSchema = z
  .object({
    deviceId: objectId(),
    enrollmentNo: z.string().trim().min(1).check(utf16Max(64)),
    employeeId: objectId(),
    note: z.string().trim().check(utf16Max(500)).optional(),
  })
  .strict();
export type CreateAttendanceEnrollment = z.infer<typeof CreateAttendanceEnrollmentSchema>;

/**
 * `deviceId` and `enrollmentNo` are absent on purpose — together they are the identity this row
 * exists to assert, and editing either would silently re-point history that has already been
 * attributed. A mis-typed enrolment is deleted and re-created, not corrected in place.
 */
export const UpdateAttendanceEnrollmentSchema = z
  .object({
    employeeId: objectId().optional(),
    note: z.string().trim().check(utf16Max(500)).nullable().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict()
  .refine((v) => v.employeeId !== undefined || v.note !== undefined, {
    message: 'an update must change something',
  });
export type UpdateAttendanceEnrollment = z.infer<typeof UpdateAttendanceEnrollmentSchema>;

export const ListAttendanceEnrollmentsQuerySchema = PaginationQuerySchema.extend({
  deviceId: objectId().optional(),
  employeeId: objectId().optional(),
  search: z.string().trim().min(1).check(utf16Max(100)).optional(),
}).strict();
export type ListAttendanceEnrollmentsQuery = z.infer<typeof ListAttendanceEnrollmentsQuerySchema>;
