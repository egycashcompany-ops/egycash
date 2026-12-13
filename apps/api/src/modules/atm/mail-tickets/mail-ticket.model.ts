// A maintenance mail ticket — legacy collection `atm_mails` (models/atm_mailss.js), written by
// the per-branch mail reader (Automation/src/index.js:178-192) and decided on /mail_maintenance.
//
// `actionAt` is NEW: the legacy log showed WHO decided but never WHEN (port doc GAP G1).
// `providerMessageId` is NEW: the ingest idempotency key — the legacy reader relied on marking
// the mailbox message read, which loses exactly when the DB write succeeded and the mark failed.
// `duplication`/`foundInMaster` keep the ingest-time values for parity; the pending list serves
// duplication RECOMPUTED, as the legacy GET did on every render (contad_app.js:2674-2698).
import { Schema, model, type Types } from 'mongoose';
import { ATM_MAIL_TICKET_STATUSES, type AtmMailTicketStatus } from '@ecms/contracts';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

export interface AtmMailTicketDoc extends BaseDocFields {
  branchId: Types.ObjectId;
  machineId: Types.ObjectId | null;
  machineCode: string;
  bankName: string;
  machineName: string;
  area: string;
  /** Legacy `open_time` — when the reader stored the mail. */
  receivedAt: Date;
  status: AtmMailTicketStatus;
  /** Legacy `status_txt` — the issue text extracted from the email body. */
  issueText: string;
  senderEmail: string;
  foundInMaster: boolean;
  duplicationAtIngest: boolean;
  actionById: Types.ObjectId | null;
  actionByName: string | null;
  actionAt: Date | null;
  providerMessageId: string | null;
  /**
   * The one batch decision that last wrote this ticket — a fresh id per request
   * (`decidePending`), read back to tell exactly which tickets THAT write decided. Internal: never
   * mapped to the DTO, absent until a batch decision writes it.
   */
  decisionId?: Types.ObjectId | null;
}

const mailTicketSchema = new Schema<AtmMailTicketDoc>(
  {
    branchId: { type: Schema.Types.ObjectId, required: true },
    machineId: { type: Schema.Types.ObjectId, default: null },
    machineCode: { type: String, required: true },
    bankName: { type: String, required: true },
    machineName: { type: String, required: true },
    area: { type: String, required: true },
    receivedAt: { type: Date, required: true },
    status: { type: String, required: true, enum: ATM_MAIL_TICKET_STATUSES, default: 'pending' },
    issueText: { type: String, required: true },
    // Not `required`, for the same reason as `zone`: the transport yields '' when a message
    // carries no sender address, and Mongoose rejects '' on a required String — which would
    // 500 the ingest and leave that mail unread and retried forever.
    senderEmail: { type: String, default: '' },
    foundInMaster: { type: Boolean, required: true, default: true },
    duplicationAtIngest: { type: Boolean, required: true, default: false },
    actionById: { type: Schema.Types.ObjectId, default: null },
    actionByName: { type: String, default: null },
    actionAt: { type: Date, default: null },
    providerMessageId: { type: String, default: null },
    decisionId: { type: Schema.Types.ObjectId },
    ...baseFields,
  },
  baseSchemaOptions,
);

mailTicketSchema.index({ branchId: 1, status: 1, receivedAt: -1 }, { name: 'ix_branch_status' });
mailTicketSchema.index({ branchId: 1, receivedAt: -1 }, { name: 'ix_branch_received' });
mailTicketSchema.index(
  { providerMessageId: 1 },
  {
    unique: true,
    name: 'ux_provider_message',
    partialFilterExpression: { providerMessageId: { $type: 'string' } },
  },
);

/**
 * The filter that finds the ticket a mailbox message filed, by `ux_provider_message`. It names the
 * index's own `$type` condition: MongoDB uses a partial index only for a query that implies its
 * filter, and an equality alone does not imply `$type: 'string'`, so `{ providerMessageId: id }`
 * scanned the whole collection — once for every message of every reading, every minute, and a
 * message left unread (unmatched, or its branch not switched on yet) is read again each minute and
 * misses, which is a full scan each time (Atlas Performance Advisor, 2026-12-13: the largest
 * suggestion, `{isDeleted, providerMessageId}`). Checked with `explain` on mongod 7.0 and 8.0;
 * `tests/integration/atm-advisor-indexes.spec.ts` pins it. Same rule as `byClientRequestId`
 * (hr/attendance/regularizations/regularization.model.ts).
 */
export const byProviderMessageId = (
  providerMessageId: string,
): { providerMessageId: { $eq: string; $type: 'string' } } => ({
  providerMessageId: { $eq: providerMessageId, $type: 'string' },
});

export const AtmMailTicketModel = model<AtmMailTicketDoc>(
  'AtmMailTicket',
  mailTicketSchema,
  'atm_mail_tickets',
);
