// The professional-practice licence «رخصة مزاولة المهنة» (SEC-2, security-module-design §3.1/§5.2).
//
// The register the whole packet hangs off. SEC-2a prints the four letters; this is the row that
// says where a guard's licence actually IS — «فين رخصة فلان؟» — and the five steps are the answer.
//
// THE COLUMN THE OWNER'S SHEET HAD NO VOCABULARY FOR. «موقف إستخراج الرخصة» was free text on his
// sheet, and §9 Q3 is where he gave it words (2026-11-30): five stored steps and a refusal. Each
// one is a real step with somebody holding it, which is what makes the column worth having — a
// status nobody can act on is a status nobody updates.
//
// «منتهية» AND «مُجدَّدة» ARE NOT STORED, and that is the decision this file is most careful about:
//
//   · an EXPIRED licence is derived from `expiresAt`. A stored "expired" is wrong the moment the
//     clock passes midnight and nobody runs anything — and the one thing a register of expiring
//     licences must not do is be wrong about which have expired;
//   · a RENEWED licence is still `issued`, with a later expiry. «مُجدَّدة» would mean "issued, and
//     not for the first time", which is history and belongs in the renewal trail.
//
// `kind` MOVES ON THE ROW, as the weapon licence's does (§9 Q6): «مؤقتة» is issued first and
// «مؤمنة» replaces it when the full licence comes through. Two stages of one licence, never two
// rows — so the register can show somebody who has been sitting on a temporary licence too long.
import { z } from 'zod';
import { integer, utf16Max, zod3CoercedNumber } from '../common/zod-compat.js';
import { PaginationQuerySchema, objectId } from '../common/index.js';
import { isYmd } from '../common/cairo-date.js';
import type { SECURITY_LICENCE_LETTER_KINDS } from './security-licence-letters.js';

/**
 * The five steps and the refusal, in the order the chain runs.
 *
 * لم يبدأ ← المستندات جاهزة ← مقدَّمة للقسم ← تحت الفحص الجنائى ← صادرة، ومرفوضة.
 */
/** The same one-liner the weapon register's contract uses — a Cairo business day, not an instant. */
const ymd = () => z.string().refine(isYmd, 'expected YYYY-MM-DD');

export const PROFESSIONAL_LICENCE_STATUSES = [
  'notStarted',
  'documentsGenerated',
  'filedWithStation',
  'underCriminalCheck',
  'issued',
  'rejected',
] as const;
export const ProfessionalLicenceStatusSchema = z.enum(PROFESSIONAL_LICENCE_STATUSES);
export type ProfessionalLicenceStatus = z.infer<typeof ProfessionalLicenceStatusSchema>;

/**
 * Where each step may go next.
 *
 * FORWARD along the chain, and `rejected` from the two steps the station holds — it is the station
 * that refuses, so a licence cannot be refused before it was filed.
 *
 * BACK ONE STEP, from each, because a clerk ticking «مقدَّمة للقسم» by mistake has to be able to
 * take it back, and a register whose only remedy is a new row would collect one row per slip. One
 * step and no further: that is a correction, where jumping back three would be rewriting history.
 *
 * `issued` AND `rejected` ARE THE END OF A CYCLE, and a fresh packet is a NEW ROW rather than
 * this one going round again (design §3.1: one row per employee per licence cycle). That is what
 * keeps the refused attempt readable beside the one that replaced it — a single row moving back to
 * `documentsGenerated` would erase the fact that there had been a refusal at all. Only the undo
 * remains, for the tick that should not have been made.
 */
export const PROFESSIONAL_LICENCE_TRANSITIONS: Record<
  ProfessionalLicenceStatus,
  readonly ProfessionalLicenceStatus[]
> = {
  notStarted: ['documentsGenerated'],
  documentsGenerated: ['filedWithStation', 'notStarted'],
  filedWithStation: ['underCriminalCheck', 'rejected', 'documentsGenerated'],
  underCriminalCheck: ['issued', 'rejected', 'filedWithStation'],
  issued: ['underCriminalCheck'],
  // A refusal can arrive from EITHER station step, so undoing one returns to either: which it was
  // is the register's history, not something to guess at here.
  rejected: ['filedWithStation', 'underCriminalCheck'],
};

export const mayMoveLicenceTo = (
  from: ProfessionalLicenceStatus,
  to: ProfessionalLicenceStatus,
): boolean => PROFESSIONAL_LICENCE_TRANSITIONS[from].includes(to);

/** «مؤمنة» / «مؤقتة» — the same two stages the weapon licence has, and the same rule. */
export const PROFESSIONAL_LICENCE_KINDS = ['secured', 'temporary'] as const;
export const ProfessionalLicenceKindSchema = z.enum(PROFESSIONAL_LICENCE_KINDS);
export type ProfessionalLicenceKind = z.infer<typeof ProfessionalLicenceKindSchema>;

/** A letter filed for this licence — SEC-2a's output, linked rather than re-rendered. */
export interface ProfessionalLicenceDocumentDto {
  letterId: string;
  kind: (typeof SECURITY_LICENCE_LETTER_KINDS)[number];
  /** The stored PDF, or null where no PDF driver was configured when it was produced. */
  fileId: string | null;
  at: string;
}

export interface SecurityProfessionalLicenceDto {
  id: string;
  employeeId: string;
  employeeCode: string;
  /** Resolved by the server for the whole page, as the weapon register's is — never stored. */
  employeeNameAr: string | null;
  branchId: string | null;
  /**
   * «رقم الرخصة» — what the station wrote on the licence itself, as the owner's sheets carry it:
   * `603`, `605/1`, `5/2`. A STRING, never a number: the slash is part of it, and a leading zero
   * would be lost. Null while the cycle is still being extracted, which is most of its life.
   *
   * Not unique, and not an identifier the system keys on: the register still keys on the person.
   * The station reuses and re-issues numbers, and a register that refused a duplicate would be
   * refusing to record what the paper says.
   */
  licenceNumber: string | null;
  status: ProfessionalLicenceStatus;
  kind: ProfessionalLicenceKind | null;
  issuedAt: string | null;
  renewedAt: string | null;
  expiresAt: string | null;
  policeStation: string | null;
  documents: ProfessionalLicenceDocumentDto[];
  notes: string | null;
  /**
   * DERIVED, never stored: the licence's expiry is behind the Cairo day this was read on. The
   * register's own «منتهية» badge, and the reason §9 Q3 keeps it out of the status column.
   */
  expired: boolean;
  createdAt: string;
  updatedAt: string;
  version: number;
}

/**
 * Opening a licence CYCLE for somebody: the row, and nothing on it yet.
 *
 * One row per cycle, so this refuses while the person has a cycle still running — the service
 * decides that, since it is the only one that can see their rows. A cycle is over when it was
 * refused, or when it was issued and its expiry has passed.
 */
export const OpenSecurityProfessionalLicenceSchema = z
  .object({
    employeeId: objectId(),
    notes: z.string().check(utf16Max(2000)).optional(),
  })
  .strict();
export type OpenSecurityProfessionalLicence = z.infer<typeof OpenSecurityProfessionalLicenceSchema>;

/**
 * What a clerk edits on the row: the dates, the stage, the station, the notes.
 *
 * NOT the status. Moving the licence along its chain is its own request, because it is the one
 * field with a rule about what may follow what — folding it in here would mean every edit of a
 * note had to be checked against the transition map.
 */
export const UpdateSecurityProfessionalLicenceSchema = z
  .object({
    licenceNumber: z.string().trim().min(1).check(utf16Max(40)).nullable().optional(),
    kind: ProfessionalLicenceKindSchema.nullable().optional(),
    issuedAt: ymd().nullable().optional(),
    renewedAt: ymd().nullable().optional(),
    expiresAt: ymd().nullable().optional(),
    policeStation: z.string().min(1).check(utf16Max(200)).nullable().optional(),
    notes: z.string().check(utf16Max(2000)).nullable().optional(),
    version: zod3CoercedNumber().check(integer()).min(0),
  })
  .strict();
export type UpdateSecurityProfessionalLicence = z.infer<
  typeof UpdateSecurityProfessionalLicenceSchema
>;

/** One step along the chain — or back one, or a refusal. The service checks it against the map. */
export const MoveSecurityProfessionalLicenceSchema = z
  .object({
    status: ProfessionalLicenceStatusSchema,
    /**
     * Why, for the audit trail.
     *
     * Optional HERE and required by the SERVICE for a refusal and for a step backwards, because
     * whether a move is backwards depends on the state it is leaving and this schema cannot see
     * it. Both are the answers somebody asks about later, and «مرفوضة» with no reason is a dead
     * end on a register whose whole purpose is saying where a licence is stuck.
     */
    reason: z.string().min(1).check(utf16Max(1000)).optional(),
    version: zod3CoercedNumber().check(integer()).min(0),
  })
  .strict();
export type MoveSecurityProfessionalLicence = z.infer<typeof MoveSecurityProfessionalLicenceSchema>;

export const ListSecurityProfessionalLicencesQuerySchema = PaginationQuerySchema.extend({
  /**
   * The employee's code OR the licence number — this collection's own fields, as the weapon
   * register searches. «فين رخصة رقم ٦٠٥؟» is the question a number is written down to answer.
   */
  search: z.string().min(1).check(utf16Max(100)).optional(),
  status: ProfessionalLicenceStatusSchema.optional(),
  kind: ProfessionalLicenceKindSchema.optional(),
  branchId: objectId().optional(),
  /** The renewal queue: licences lapsing on or before this Cairo day. */
  expiringBefore: ymd().optional(),
  sortBy: z.enum(['code', 'expiresAt', 'status']).optional(),
  sortDir: z.enum(['asc', 'desc']).optional(),
}).strict();
export type ListSecurityProfessionalLicencesQuery = z.infer<
  typeof ListSecurityProfessionalLicencesQuerySchema
>;

export const SecurityProfessionalLicenceIdParamSchema = z.object({ id: objectId() }).strict();

/**
 * What the platform seam answers about one employee's practising licence (SEC-4b) — the subset a
 * consumer outside this module needs, never the row.
 *
 * Three fields and no booleans, deliberately. Operations asks «does this person hold a practising
 * licence» and «a temporary one», and those two answers are DERIVED from these three: the stage
 * the cycle is at, which licence was issued, and whether it has lapsed. Answering with the
 * booleans instead would have put Operations' question inside Security's seam, and the next
 * consumer would need a different pair.
 */
export interface PractisingLicenceFacts {
  status: ProfessionalLicenceStatus;
  kind: ProfessionalLicenceKind | null;
  expiresAt: string | null;
}
