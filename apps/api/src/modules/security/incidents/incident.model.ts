// `security_incidents` — «المواقف الأمنية» (SEC-5b, design §3.5, §9 Q2).
//
// The collection that gave the seventh report a source. «موقف أمنى» could have meant a guard POST
// — a standing figure — or a security INCIDENT; the owner settled it as an incident on 2026-11-30,
// and the report's own shape agreed: it counts them over a PERIOD, which is the shape of a log.
//
// `occurredAt` IS NOT `createdAt`, and keeping them apart is the point of the row. The report
// counts incidents, not paperwork: a break-in at three in the morning typed up at nine belongs to
// the night it happened, and an index on `occurredAt` is what the period query reads.
import { Schema, model, type Types } from 'mongoose';
import {
  SECURITY_INCIDENT_KINDS,
  SECURITY_INCIDENT_STATUSES,
  type SecurityIncidentKind,
  type SecurityIncidentStatus,
} from '@ecms/contracts';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

export interface SecurityIncidentDoc extends BaseDocFields {
  serial: number;
  occurredAt: Date;
  kind: SecurityIncidentKind;
  description: string;
  status: SecurityIncidentStatus;
  resolution: string | null;
  branchId: Types.ObjectId | null;
  reportedByEmployeeId: Types.ObjectId | null;
}

const incidentSchema = new Schema<SecurityIncidentDoc>(
  {
    ...baseFields,
    serial: { type: Number, required: true },
    occurredAt: { type: Date, required: true },
    kind: { type: String, enum: [...SECURITY_INCIDENT_KINDS], required: true },
    description: { type: String, required: true },
    status: {
      type: String,
      enum: [...SECURITY_INCIDENT_STATUSES],
      required: true,
      default: 'open',
    },
    resolution: { type: String, default: null },
    branchId: { type: Schema.Types.ObjectId, default: null, index: true },
    reportedByEmployeeId: { type: Schema.Types.ObjectId, default: null },
  },
  baseSchemaOptions,
);

// The report: one branch's incidents over a period, newest first (§8).
incidentSchema.index({ branchId: 1, occurredAt: -1 });

/**
 * The statuses nobody has settled yet — every one but `closed`, SPELLED OUT.
 *
 * MongoDB refuses `$ne` in a partial filter (CannotCreateIndex 67, on 7.0 and 8.0 alike; `$in`,
 * equality, `$exists: true`, `$type`, the comparisons, `$and` and `$or` are what it builds —
 * `tests/integration/partial-index-filters.spec.ts`), so «not closed» can only be said as `$in` of
 * the others. A status added to the vocabulary is therefore unsettled to nobody until it is placed
 * here — `incident-indexes.spec.ts` fails until it is — and changing the list changes the index,
 * which then needs a new name: the deploy step builds a missing index by name and only reports one
 * whose name exists with another filter.
 */
export const UNSETTLED_INCIDENT_STATUSES: readonly SecurityIncidentStatus[] = [
  'open',
  'underReview',
];

/**
 * The unsettled rows, as the database is asked them: the partial filter of `ix_incident_open` AND
 * the predicate of the count that reads it (`countUnsettled`). A partial index serves only a query
 * whose predicate implies its filter, and `status: { $ne: 'closed' }` does not imply this one (a
 * row with no status matches it) — so the two are one definition. A row with no status is never
 * written: `status` is required, from the enum, defaulting to `open`. A fresh object per call:
 * Mongoose keeps the options it is handed.
 */
export const unsettledIncidentFilter = (): { status: { $in: SecurityIncidentStatus[] } } => ({
  status: { $in: [...UNSETTLED_INCIDENT_STATUSES] },
});

/**
 * «ما لم يُغلق بعد» — PARTIAL, on the rows nobody has settled.
 *
 * The question a supervisor asks, and the one an index earns its keep on: the collection grows for
 * ever and the open ones are always a handful, so an index over only those stays the size of the
 * answer. It serves a count that names a branch — the reader's chosen one, or the branches a
 * branch-level grant reaches; an organization-wide count names none, and no index led by the branch
 * can serve that.
 *
 * Until 2026-12-13 the filter said `{ status: { $ne: 'closed' } }`, which every server refused, so
 * no database holds an index of this name and the deploy step builds it as declared here.
 */
incidentSchema.index(
  { branchId: 1, occurredAt: -1 },
  { partialFilterExpression: unsettledIncidentFilter(), name: 'ix_incident_open' },
);

export const SecurityIncidentModel = model<SecurityIncidentDoc>(
  'SecurityIncident',
  incidentSchema,
  'security_incidents',
);
