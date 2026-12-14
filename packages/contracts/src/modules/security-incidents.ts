// «المواقف الأمنية» — the security incident log (SEC-5b, security-module-design §3.5, §9 Q2).
//
// THIS ENTITY EXISTS BECAUSE A REPORT HAD NO SOURCE. The owner's report list named «إجمالى عدد
// المواقف الأمنية» and nothing in the system could answer it, which is why §9 Q2 was a blocker:
// «موقف أمنى» could have meant a guard POST — a standing figure, how many posts the company
// staffs — or a security INCIDENT. He settled it on 2026-11-30: an incident. And the shape of the
// report says the same thing, which is what made the answer checkable rather than a guess: the
// report counts them OVER A PERIOD, and a count of guard posts over a period is not a number
// anybody would ask for.
//
// NOT A GATE-LOG ROW WITH A THIRD DIRECTION, and not an attachment on a visit (§3.5). An incident
// may involve nobody who passed the gate at all — a break-in through a wall, an alarm at three in
// the morning, an argument in a car park — so hanging it off a movement would be hanging it off a
// row that does not exist.
import { z } from 'zod';
import { integer, utf16Max, zod3Datetime, zod3Number } from '../common/zod-compat.js';
import { isYmd } from '../common/cairo-date.js';
import { objectId, PaginationQuerySchema } from '../common/index.js';

/**
 * The kinds, and `other` is load-bearing.
 *
 * §3.5: «the owner's vocabulary is still to confirm, and `other` carries a note so nothing is lost
 * while it is». That is the honest shape for a list somebody has not finished writing — a clerk
 * who files a real incident under `other` with a sentence has recorded it, and the day the owner
 * names the kind it needs, the rows that were waiting for that name can be read off the notes. A
 * required enum with no escape would have had them filing a theft as an assault.
 */
export const SECURITY_INCIDENT_KINDS = [
  'theft',
  'assault',
  'trespass',
  'falseAlarm',
  'other',
] as const;
export type SecurityIncidentKind = (typeof SECURITY_INCIDENT_KINDS)[number];

/**
 * Three states, and the middle one is the point.
 *
 * `open` is filed and nobody has looked; `underReview` is somebody is on it; `closed` is settled,
 * with a resolution. Without the middle state a supervisor cannot tell «nobody has picked this up»
 * from «somebody is working on it», which is the only operational question a log of incidents is
 * asked between filing and closing.
 */
export const SECURITY_INCIDENT_STATUSES = ['open', 'underReview', 'closed'] as const;
export type SecurityIncidentStatus = (typeof SECURITY_INCIDENT_STATUSES)[number];

/**
 * What may follow what.
 *
 * Reopening a closed incident is allowed — something that was settled turns out not to be, which
 * is ordinary — and it goes back to `underReview` rather than to `open`, because somebody has
 * already looked at it and `open` means nobody has. `closed` demands a resolution, enforced on the
 * write rather than described here.
 */
export const SECURITY_INCIDENT_TRANSITIONS: Readonly<
  Record<SecurityIncidentStatus, readonly SecurityIncidentStatus[]>
> = {
  open: ['underReview', 'closed'],
  underReview: ['closed', 'open'],
  closed: ['underReview'],
};

export const mayMoveIncidentTo = (
  from: SecurityIncidentStatus,
  to: SecurityIncidentStatus,
): boolean => SECURITY_INCIDENT_TRANSITIONS[from].includes(to);

export interface SecurityIncidentDto {
  id: string;
  /** «م» — per branch, per year, as the gate logs number theirs. */
  serial: number;
  /** WHEN IT HAPPENED, not when it was filed — the report counts incidents, not paperwork. */
  occurredAt: string;
  kind: SecurityIncidentKind;
  description: string;
  status: SecurityIncidentStatus;
  /** How it ended; null while it is not closed. */
  resolution: string | null;
  branchId: string | null;
  branchName: string | null;
  /** Who filed it, by directory id — the name is resolved for reading. */
  reportedByEmployeeId: string | null;
  reportedByName: string | null;
  /**
   * Their code, resolved from the same read as the name and null on the same terms. The register
   * prints it beside the name because a name is not an identity — the code is.
   */
  reportedByCode: string | null;
  /** ISO instants. `createdAt` is when it was FILED, which is a different fact from `occurredAt`. */
  createdAt: string;
  updatedAt: string;
  version: number;
}

export const OpenSecurityIncidentSchema = z
  .object({
    /**
     * Omitted means «now». An incident filed as it happens is the common case; one typed up the
     * next morning carries the time it happened, which is why this is not derived from the row.
     */
    occurredAt: z.string().check(zod3Datetime()).optional(),
    kind: z.enum(SECURITY_INCIDENT_KINDS),
    description: z.string().trim().min(1).check(utf16Max(4000)),
    branchId: objectId().optional(),
    reportedByEmployeeId: objectId().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    // `other` without a description would be a row saying «something happened», which is the one
    // thing this log must not contain — the kind is the escape hatch, the sentence is what makes
    // it recoverable when the owner names the kind it needed.
    if (value.kind === 'other' && value.description.trim().length < 10) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['description'],
        message: 'an incident filed as «other» needs a description of what happened',
      });
    }
  });
export type OpenSecurityIncident = z.infer<typeof OpenSecurityIncidentSchema>;

export const UpdateSecurityIncidentSchema = z
  .object({
    occurredAt: z.string().check(zod3Datetime()).optional(),
    kind: z.enum(SECURITY_INCIDENT_KINDS).optional(),
    description: z.string().trim().min(1).check(utf16Max(4000)).optional(),
    branchId: objectId().nullable().optional(),
    reportedByEmployeeId: objectId().nullable().optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type UpdateSecurityIncident = z.infer<typeof UpdateSecurityIncidentSchema>;

/** Moving along the three states — the server checks it against the transition map. */
export const MoveSecurityIncidentSchema = z
  .object({
    status: z.enum(SECURITY_INCIDENT_STATUSES),
    /** Required by the service when moving to `closed`; ignored otherwise. */
    resolution: z.string().trim().min(1).check(utf16Max(4000)).optional(),
    version: zod3Number().check(integer()).min(0),
  })
  .strict();
export type MoveSecurityIncident = z.infer<typeof MoveSecurityIncidentSchema>;

export const ListSecurityIncidentsQuerySchema = PaginationQuerySchema.extend({
  search: z.string().trim().check(utf16Max(200)).optional(),
  branchId: objectId().optional(),
  kind: z.enum(SECURITY_INCIDENT_KINDS).optional(),
  status: z.enum(SECURITY_INCIDENT_STATUSES).optional(),
  /** The period the report counts over — Cairo days, inclusive. */
  from: z.string().refine(isYmd, 'from must be a Cairo day').optional(),
  to: z.string().refine(isYmd, 'to must be a Cairo day').optional(),
  sortBy: z.enum(['serial', 'occurredAt', 'status']).optional(),
  sortDir: z.enum(['asc', 'desc']).optional(),
}).strict();
export type ListSecurityIncidentsQuery = z.infer<typeof ListSecurityIncidentsQuerySchema>;

export const SecurityIncidentIdParamSchema = z.object({ id: objectId() }).strict();

/**
 * Events (§6's tier table extended by this slice).
 *
 * RELIABLE, unlike the gate logs' best-effort three. An incident is the one thing in this module
 * somebody has to be TOLD about: a theft filed at three in the morning that nobody is notified of
 * is the failure this log exists to prevent, and a counter that misses a tick is not. So the
 * publish is not swallowed.
 */
export const SecurityIncidentEvents = {
  Filed: 'security.incident.filed',
  Closed: 'security.incident.closed',
} as const;
export type SecurityIncidentEventName =
  (typeof SecurityIncidentEvents)[keyof typeof SecurityIncidentEvents];

export const SecurityIncidentEventPayloadV1 = z.object({
  incidentId: objectId(),
  kind: z.enum(SECURITY_INCIDENT_KINDS),
  branchId: objectId().nullable(),
  /** ISO instant — when it happened, which is what a notification has to say. */
  occurredAt: z.string().check(zod3Datetime()),
});
