// The gate logs — «حركة الزوار» and «حركة الأجهزة» (SEC-5, security-module-design §3.3, §3.4, §5.4).
//
// What a guard on the gate writes down: who came in, who has not gone out yet, which machine left
// and why. Two sheets of the owner's, two collections, and one shape between them — a movement is
// opened on the way in and CLOSED on the way out (§5.4), never two rows that have to be matched up
// afterwards.
//
// TWO OWNER DECISIONS OF 2026-11-30 ARE THE REASON THIS FILE LOOKS AS IT DOES, and both of them
// said «less than you were about to build»:
//
//   · «رفع البطاقة» IS A TICK (§9 Q4). The guard takes a visitor's card at the gate and gives it
//     back on the way out, so the system records THAT it is held and the report lists who has not
//     collected theirs. No scan, no image, no number. Storing photographs of non-employees'
//     identity cards would be the largest personal-data exposure in the product, for an
//     operational need a checkbox already meets;
//   · «تحت الإصلاح» IS NOT A STATE (§9 Q5). It is the set of equipment currently out whose exit
//     reason was `repair` — a QUERY over the two directions the sheet already has. So there is no
//     state for anybody to forget to update, and no way for a machine to read as «under repair»
//     while the log says it never left.
import { z } from 'zod';
import { integer, utf16Max, zod3Datetime, zod3Number } from '../common/zod-compat.js';
import { isYmd } from '../common/cairo-date.js';
import { objectId, PaginationQuerySchema } from '../common/index.js';

// ── «حركة الزوار» (§3.3) ─────────────────────────────────────────────────────────────────────────

/**
 * A visitor is NOT an employee and gets no record of their own — the name is free text.
 *
 * Deliberate, and the design says so: a visitor who comes once is a name on a day's sheet, and a
 * «visitors» collection with a row per person would be a register of the public kept by a cash
 * company. The gate log is the record; there is nothing behind it.
 */
export const VISITOR_NAME_MAX = 200;

export interface SecurityVisitorVisitDto {
  id: string;
  /** «م» — a per-branch, per-year running number. */
  serial: number;
  visitorName: string;
  /** «تاريخ الزيارة» — a Cairo business day, `YYYY-MM-DD`. */
  visitDate: string;
  /** ISO instants. `exitedAt` null is the whole point: this visitor is still inside. */
  enteredAt: string;
  exitedAt: string | null;
  /** «سبب الزيارة» */
  reason: string | null;
  /** «الإدارة المختصة» — the organization catalogue. */
  departmentId: string | null;
  departmentName: string | null;
  /** «رفع البطاقة» — a tick, and nothing more (§9 Q4). */
  cardHeld: boolean;
  /** «فرد الأمن» on the way IN. */
  guardEmployeeId: string | null;
  guardName: string | null;
  /**
   * The code HR knows that guard by — RESOLVED through the directory beside the name, on the same
   * terms and null on the same terms. The gate book prints both because a name is not an identity:
   * «محمد أحمد» is several people, and the code is what a reader checks a row against.
   */
  guardCode: string | null;
  /**
   * The guard who saw them OUT.
   *
   * Recorded separately because a night-shift handover means it is not always the same person
   * (§5.4), and «who let this visitor out» is a question an incident investigation asks.
   */
  exitGuardEmployeeId: string | null;
  exitGuardName: string | null;
  branchId: string | null;
  createdAt: string;
  version: number;
}

export const OpenSecurityVisitorVisitSchema = z
  .object({
    visitorName: z.string().trim().min(1).check(utf16Max(VISITOR_NAME_MAX)),
    visitDate: z.string().refine(isYmd, 'visitDate must be a Cairo day, YYYY-MM-DD').optional(),
    /** Omitted means «now» — a guard at the gate is writing the moment it happens. */
    enteredAt: z.string().check(zod3Datetime()).optional(),
    reason: z.string().trim().check(utf16Max(500)).optional(),
    departmentId: objectId().optional(),
    cardHeld: z.boolean().default(false),
    guardEmployeeId: objectId().optional(),
    branchId: objectId().optional(),
  })
  .strict();
export type OpenSecurityVisitorVisit = z.infer<typeof OpenSecurityVisitorVisitSchema>;

/**
 * Closing a visit — the second half of the one row (§5.4).
 *
 * `cardHeld` is here too, because the card coming BACK is the event the report cares about: a
 * visitor who collected theirs on the way out leaves no outstanding card, and the guard closing
 * the visit is the one who knows.
 */
export const CloseSecurityVisitorVisitSchema = z
  .object({
    exitedAt: z.string().check(zod3Datetime()).optional(),
    cardHeld: z.boolean().optional(),
    exitGuardEmployeeId: objectId().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type CloseSecurityVisitorVisit = z.infer<typeof CloseSecurityVisitorVisitSchema>;

export const UpdateSecurityVisitorVisitSchema = z
  .object({
    visitorName: z.string().trim().min(1).check(utf16Max(VISITOR_NAME_MAX)).optional(),
    reason: z.string().trim().check(utf16Max(500)).nullable().optional(),
    departmentId: objectId().nullable().optional(),
    cardHeld: z.boolean().optional(),
    guardEmployeeId: objectId().nullable().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateSecurityVisitorVisit = z.infer<typeof UpdateSecurityVisitorVisitSchema>;

export const ListSecurityVisitorVisitsQuerySchema = PaginationQuerySchema.extend({
  search: z.string().trim().check(utf16Max(200)).optional(),
  branchId: objectId().optional(),
  departmentId: objectId().optional(),
  /** The day, or a window of days. */
  from: z.string().refine(isYmd, 'from must be a Cairo day').optional(),
  to: z.string().refine(isYmd, 'to must be a Cairo day').optional(),
  /** «من بالداخل الآن» — the question a guard asks most (§3.3). */
  inside: z.coerce.boolean().optional(),
  /** «البطاقات المحتجزة» — whose card has not been collected. */
  cardHeld: z.coerce.boolean().optional(),
  sortBy: z.enum(['serial', 'enteredAt', 'visitorName']).optional(),
  sortDir: z.enum(['asc', 'desc']).optional(),
}).strict();
export type ListSecurityVisitorVisitsQuery = z.infer<typeof ListSecurityVisitorVisitsQuerySchema>;

// ── «حركة الأجهزة» (§3.4) ────────────────────────────────────────────────────────────────────────

/**
 * Two directions, and only two (§9 Q5).
 *
 * The temptation is a third — «تحت الإصلاح» — and the owner refused it: a machine under repair is
 * one that went OUT with `repair` as its reason and has not come back. A third direction would be
 * a state somebody has to remember to change, and the report would be wrong the first time nobody
 * did.
 */
export const EQUIPMENT_DIRECTIONS = ['in', 'out'] as const;
export type EquipmentDirection = (typeof EQUIPMENT_DIRECTIONS)[number];

/**
 * «سبب الخروج» is CHOSEN, not typed (§3.4).
 *
 * Because one of these values is what the report counts. Free text would make «تحت الإصلاح» a
 * matter of how a guard happened to spell «إصلاح» that evening, which is not a report.
 */
export const EQUIPMENT_EXIT_REASONS = ['repair', 'transfer', 'permanent'] as const;
export type EquipmentExitReason = (typeof EQUIPMENT_EXIT_REASONS)[number];

export interface SecurityEquipmentMovementDto {
  id: string;
  serial: number;
  /** Free text — this is NOT the IT asset register (§0 non-goals). */
  equipmentName: string;
  movementDate: string;
  /** The direction this movement OPENED in: `out` for a machine leaving, `in` for one arriving. */
  direction: EquipmentDirection;
  /** «سعت الخروج/الدخول» — ISO instant. */
  movedAt: string;
  /** When it came back, for a movement that went OUT. Null means it is still out. */
  returnedAt: string | null;
  /** Chosen on an exit; null on an arrival, which needs no reason from this list. */
  exitReason: EquipmentExitReason | null;
  /** «سبب الدخول» — free text, for a movement that opened as an arrival. */
  reason: string | null;
  departmentId: string | null;
  departmentName: string | null;
  /** «الآمر بالخروج/الدخول» */
  authorizedBy: string | null;
  authorizedByName: string | null;
  /** The authorizing officer's code — resolved with the name, the way the guard's is. */
  authorizedByCode: string | null;
  /** «الشخص المسئول» */
  responsibleEmployeeId: string | null;
  responsibleName: string | null;
  cardHeld: boolean;
  guardEmployeeId: string | null;
  guardName: string | null;
  /** The guard's code — resolved with the name, as on a visit. */
  guardCode: string | null;
  branchId: string | null;
  createdAt: string;
  version: number;
}

export const OpenSecurityEquipmentMovementSchema = z
  .object({
    equipmentName: z.string().trim().min(1).check(utf16Max(200)),
    movementDate: z.string().refine(isYmd, 'movementDate must be a Cairo day').optional(),
    direction: z.enum(EQUIPMENT_DIRECTIONS),
    movedAt: z.string().check(zod3Datetime()).optional(),
    exitReason: z.enum(EQUIPMENT_EXIT_REASONS).optional(),
    reason: z.string().trim().check(utf16Max(500)).optional(),
    departmentId: objectId().optional(),
    authorizedBy: objectId().optional(),
    responsibleEmployeeId: objectId().optional(),
    cardHeld: z.boolean().default(false),
    guardEmployeeId: objectId().optional(),
    branchId: objectId().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    // An exit without a reason from the list cannot be counted, and «تحت الإصلاح» is read off this
    // field alone (§9 Q5) — so a machine that left with no reason recorded would be invisible to
    // the one report this log exists to feed.
    if (value.direction === 'out' && value.exitReason === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['exitReason'],
        message: 'an exit must carry a reason: repair, transfer or permanent',
      });
    }
    // And an arrival must not: the list is the vocabulary of LEAVING, and a reason chosen from it
    // on the way in would read as though the machine were out when it is in.
    if (value.direction === 'in' && value.exitReason !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['exitReason'],
        message: 'an arrival carries no exit reason',
      });
    }
  });
export type OpenSecurityEquipmentMovement = z.infer<typeof OpenSecurityEquipmentMovementSchema>;

/** Closing a movement — the machine came back (§5.4's shape, for the equipment sheet). */
export const CloseSecurityEquipmentMovementSchema = z
  .object({
    returnedAt: z.string().check(zod3Datetime()).optional(),
    guardEmployeeId: objectId().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type CloseSecurityEquipmentMovement = z.infer<typeof CloseSecurityEquipmentMovementSchema>;

export const ListSecurityEquipmentMovementsQuerySchema = PaginationQuerySchema.extend({
  search: z.string().trim().check(utf16Max(200)).optional(),
  branchId: objectId().optional(),
  departmentId: objectId().optional(),
  from: z.string().refine(isYmd, 'from must be a Cairo day').optional(),
  to: z.string().refine(isYmd, 'to must be a Cairo day').optional(),
  direction: z.enum(EQUIPMENT_DIRECTIONS).optional(),
  exitReason: z.enum(EQUIPMENT_EXIT_REASONS).optional(),
  /** Still out — and with `exitReason: 'repair'`, this IS «تحت الإصلاح» (§9 Q5). */
  out: z.coerce.boolean().optional(),
  sortBy: z.enum(['serial', 'movedAt', 'equipmentName']).optional(),
  sortDir: z.enum(['asc', 'desc']).optional(),
}).strict();
export type ListSecurityEquipmentMovementsQuery = z.infer<
  typeof ListSecurityEquipmentMovementsQuerySchema
>;

export const SecurityGateLogIdParamSchema = z.object({ id: objectId() }).strict();

/**
 * The gate log's retention — one year, on the VISITOR log only (owner, §9 Q7; §3.3).
 *
 * The visitor log is the only collection in this module that grows without bound AND carries the
 * name of somebody who does not work here. A year covers an incident investigation and lets the
 * dashboard compare this year's visitors against last year's; past that, the rows are the names of
 * people who came once.
 *
 * THE EQUIPMENT LOG IS NOT SWEPT, and that is a decision rather than an omission. «تحت الإصلاح» is
 * read off the open movements (§9 Q5), so sweeping them would make a machine that left fourteen
 * months ago vanish from the one report this log feeds — the log would say it never left. Its rows
 * are also the company's record of its own property, not a stranger's name.
 */
export const VISITOR_LOG_RETENTION_DAYS = 365;

// ── Events (§6) ──────────────────────────────────────────────────────────────────────────────────
//
// BEST-EFFORT, as the design's tier table says: the dashboard's counters react to them, and a
// visitor standing at a gate is not held up because a counter could not be nudged. The service
// swallows a publish failure for exactly that reason.
//
// ONE NAME FOR THE EQUIPMENT and two for the visitor. A machine going out and coming back are the
// same kind of fact about the same row — the `direction` on the payload says which — while a
// visitor entering and leaving are what two different counters count: «من بالداخل الآن» goes up on
// one and down on the other.
export const SecurityEvents = {
  VisitorEntered: 'security.visitor.entered',
  VisitorExited: 'security.visitor.exited',
  EquipmentMoved: 'security.equipment.moved',
} as const;
export type SecurityEventName = (typeof SecurityEvents)[keyof typeof SecurityEvents];

export const SecurityVisitorEventPayloadV1 = z.object({
  visitId: objectId(),
  /** Null for a visit recorded with no branch — the counters group by it and tolerate the gap. */
  branchId: objectId().nullable(),
  /** ISO instant: when they came in, or when they went out. */
  at: z.string().check(zod3Datetime()),
});

export const SecurityEquipmentEventPayloadV1 = z.object({
  movementId: objectId(),
  branchId: objectId().nullable(),
  /** `out` when it left, `in` when it came back — one name, two directions. */
  direction: z.enum(EQUIPMENT_DIRECTIONS),
  at: z.string().check(zod3Datetime()),
});
