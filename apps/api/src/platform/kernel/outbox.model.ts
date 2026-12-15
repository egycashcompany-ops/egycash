// Outbox for the reliable event tier (ADR-008): events with business consequences
// are written here inside the emitting service's transaction, then relayed to BullMQ.
import { Schema, model, type Types } from 'mongoose';

/**
 * How long a delivered event is kept: 30 days, the owner's decision of 2026-12-15 («أيوه، 30 يوم»).
 *
 * - A `dispatched` outbox row is deleted this long after its event (`occurredAt`), by the partial
 *   TTL index `ttl_dispatched_occurredAt`. A `pending` or `failed` row is never deleted.
 * - `processed_events` keeps a handler's dedup row the same 30 days, counted from when the handler
 *   ran (`at`). Once that row has gone, a redelivery could not be recognised as one, so an older
 *   outbox row could serve no safe replay.
 *
 * Nothing reads a dispatched row: the relay reads only `pending` ones (event-bus.ts `relayOutbox`),
 * and a consumer reconciles from the records, not by replaying events.
 */
export const DELIVERED_EVENT_RETENTION_SECONDS = 60 * 60 * 24 * 30;

export interface OutboxDoc {
  _id: Types.ObjectId;
  eventId: string;
  eventName: string;
  schemaVersion: number;
  payload: unknown;
  actorId: string | null;
  requestId: string | null;
  occurredAt: Date;
  status: 'pending' | 'dispatched' | 'failed';
  attempts: number;
}

const outboxSchema = new Schema<OutboxDoc>(
  {
    eventId: { type: String, required: true, unique: true },
    eventName: { type: String, required: true },
    schemaVersion: { type: Number, required: true },
    payload: { type: Schema.Types.Mixed },
    actorId: { type: String, default: null },
    requestId: { type: String, default: null },
    occurredAt: { type: Date, required: true },
    status: { type: String, enum: ['pending', 'dispatched', 'failed'], default: 'pending' },
    attempts: { type: Number, default: 0 },
  },
  { strict: true },
);
outboxSchema.index({ status: 1, occurredAt: 1 }, { name: 'ix_status_occurredAt' });
// A dispatched row goes 30 days after its event; a `pending` (or `failed`) row is never removed.
outboxSchema.index(
  { occurredAt: 1 },
  {
    name: 'ttl_dispatched_occurredAt',
    expireAfterSeconds: DELIVERED_EVENT_RETENTION_SECONDS,
    partialFilterExpression: { status: 'dispatched' },
  },
);

export const OutboxModel = model<OutboxDoc>('Outbox', outboxSchema, 'outbox');

export interface ProcessedEventDoc {
  _id: string; // `${eventId}:${handlerId}`
  at: Date;
}

const processedEventSchema = new Schema<ProcessedEventDoc>(
  {
    _id: { type: String },
    at: { type: Date, required: true, expires: DELIVERED_EVENT_RETENTION_SECONDS },
  },
  { strict: true },
);

export const ProcessedEventModel = model<ProcessedEventDoc>(
  'ProcessedEvent',
  processedEventSchema,
  'processed_events',
);
