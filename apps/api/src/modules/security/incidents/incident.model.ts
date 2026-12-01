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
 * «ما لم يُغلق بعد» — PARTIAL, on the rows nobody has settled.
 *
 * The question a supervisor asks, and the one an index earns its keep on: the collection grows for
 * ever and the open ones are always a handful, so an index over only those stays the size of the
 * answer.
 */
incidentSchema.index(
  { branchId: 1, occurredAt: -1 },
  { partialFilterExpression: { status: { $ne: 'closed' } }, name: 'ix_incident_open' },
);

export const SecurityIncidentModel = model<SecurityIncidentDoc>(
  'SecurityIncident',
  incidentSchema,
  'security_incidents',
);
