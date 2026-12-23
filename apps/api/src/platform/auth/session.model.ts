// One session document = one device's rotation family (ADR-006). Refresh tokens are
// stored HASHED; used hashes are kept (bounded) so a replay of one proves theft. The last of them
// is the exception: it stays good until the current one is exchanged (`refresh-rotation.ts`).
import { Schema, model, type Types } from 'mongoose';
import { SESSION_METHODS, type SessionMethod } from '@ecms/contracts';

export interface SessionDoc {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  family: string;
  currentTokenHash: string;
  usedTokenHashes: string[];
  /** When the current token was issued. Absent on sessions from before the field. */
  rotatedAt?: Date;
  device: { userAgent: string | null; ip: string | null };
  createdAt: Date;
  lastUsedAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  revokedReason: string | null;
  /**
   * When a replay was reported on a session something else had already closed; one report is enough
   * (`closeForReuse`). A session closed FOR reuse was reported as it closed, and has no date here.
   */
  reuseReportedAt?: Date;
  /** How the session was opened (ADR-035). Absent on sessions from before the field: a password. */
  method?: SessionMethod;
  /**
   * The inactivity window, in minutes, that this session's browser was last told (ADR-039): written
   * at sign-in and at every renewal, from `auth.session.idleMinutes`. A renewal is judged by the
   * longer of this and the current setting, so lowering the setting never closes a session before
   * its screen has counted down to the number it was shown. Absent on sessions from before the
   * field: the current setting is used.
   */
  idleMinutesTold?: number;
}

const sessionSchema = new Schema<SessionDoc>(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    family: { type: String, required: true },
    currentTokenHash: { type: String, required: true },
    usedTokenHashes: { type: [String], default: [] },
    rotatedAt: { type: Date },
    device: {
      userAgent: { type: String, default: null },
      ip: { type: String, default: null },
    },
    createdAt: { type: Date, required: true },
    lastUsedAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    revokedReason: { type: String, default: null },
    reuseReportedAt: { type: Date },
    method: { type: String, enum: SESSION_METHODS },
    idleMinutesTold: { type: Number },
  },
  { strict: true, versionKey: false },
);
sessionSchema.index({ currentTokenHash: 1 }, { unique: true, name: 'ux_currentTokenHash' });
sessionSchema.index({ usedTokenHashes: 1 }, { name: 'ix_usedTokenHashes' });
sessionSchema.index({ userId: 1 }, { name: 'ix_userId' });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'ttl_expiresAt' });
// The active users page: every session renewed inside the idle window, whoever holds it. Partial,
// because revoked sessions are most of this collection over time and that read never wants one.
sessionSchema.index(
  { lastUsedAt: -1 },
  { name: 'ix_live_lastUsedAt', partialFilterExpression: { revokedAt: null } },
);

export const SessionModel = model<SessionDoc>('Session', sessionSchema, 'sessions');
