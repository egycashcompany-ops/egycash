// An offline grant (ADR-043, offline-mode design §3.11): the server's record of one phone that
// holds a locked copy of its person's own data, and the answer that phone is given at each contact
// — keep the copy, or wipe it.
//
// A security collection like `sessions` and `passkey_credentials`: strict, no baseFields, no
// version key. It is NOT a credential: nothing here signs anyone in or opens a session. What it
// holds that matters is the SHA-256 of the phone's check secret, never the secret itself, and the
// recorded reason a grant was revoked, which outlives the session row (TTL-deleted at its expiry)
// so the phone can still be told to wipe after its session is long gone.
import { Schema, model, type Types } from 'mongoose';
import { OFFLINE_UNLOCK_METHODS, type OfflineUnlockMethod } from '@ecms/contracts';

export interface OfflineGrantDoc {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  employeeId: Types.ObjectId;
  /**
   * The session that last issued or renewed the grant: closing that session on the Security page
   * revokes it, and the list marks it `current` for that session. Null only when the issuing
   * context carried no session id (never through the routes).
   */
  sessionId: Types.ObjectId | null;
  /** For the Security list, as given and seen at issue. */
  deviceLabel: string;
  userAgent: string | null;
  ip: string | null;
  /** SHA-256 (hex) of the 32-byte check secret; compared in constant time. */
  checkSecretHash: string;
  unlockMethod: OfflineUnlockMethod;
  /** The WebAuthn credential id (not the passkey's `_id`) whose removal revokes the grant. */
  boundCredentialId: string | null;
  /** The person's `security.permissionVersion` at issue or at the last renew. */
  permissionVersion: number;
  /** When the issuing request began: it orders a session's grants (one session keeps one). */
  createdAt: Date;
  /**
   * The last authenticated contact: when the issue or the renew began. The anonymous check never
   * moves it.
   */
  lastContactAt: Date;
  /** `lastContactAt` + `OFFLINE_MAX_HOURS`, by the server's clock. */
  expiresAt: Date;
  revokedAt: Date | null;
  /** The reason the revoking caller passed (`user-revoked`, `admin-force-logout`, `replaced`, …). */
  revokedReason: string | null;
  /** Who revoked it, when a person did: the request's actor, or the grant's owner for its wipe. */
  revokedBy: Types.ObjectId | null;
  /** TTL: `expiresAt` + 30 days while unrevoked, `revokedAt` + 30 days once revoked. */
  purgeAt: Date;
}

const offlineGrantSchema = new Schema<OfflineGrantDoc>(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    employeeId: { type: Schema.Types.ObjectId, required: true },
    sessionId: { type: Schema.Types.ObjectId, default: null },
    deviceLabel: { type: String, required: true },
    userAgent: { type: String, default: null },
    ip: { type: String, default: null },
    checkSecretHash: { type: String, required: true },
    unlockMethod: { type: String, enum: OFFLINE_UNLOCK_METHODS, required: true },
    boundCredentialId: { type: String, default: null },
    permissionVersion: { type: Number, required: true },
    createdAt: { type: Date, required: true },
    lastContactAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    revokedReason: { type: String, default: null },
    revokedBy: { type: Schema.Types.ObjectId, default: null },
    purgeAt: { type: Date, required: true },
  },
  { strict: true, versionKey: false },
);
// A person's grants, active ones first of all: the cap of three, the Security list, and the hooks
// that revoke every grant of an account.
offlineGrantSchema.index({ userId: 1, revokedAt: 1 }, { name: 'ix_userId_revokedAt' });
// `revokeOwnSession`: the grant the closed session last issued or renewed.
offlineGrantSchema.index({ sessionId: 1 }, { name: 'ix_sessionId' });
// The passkey store's removal: the grants bound to the removed credential. Partial, because a PIN
// grant names none.
offlineGrantSchema.index(
  { boundCredentialId: 1 },
  {
    name: 'ix_boundCredentialId',
    partialFilterExpression: { boundCredentialId: { $type: 'string' } },
  },
);
// Purged 30 days after expiry or revocation: long enough for a phone kept offline past its 72 hours
// (and wiped 7 days after expiry on its own) to still be told `wipe` when it next connects.
offlineGrantSchema.index({ purgeAt: 1 }, { expireAfterSeconds: 0, name: 'ttl_purgeAt' });

export const OfflineGrantModel = model<OfflineGrantDoc>(
  'OfflineGrant',
  offlineGrantSchema,
  'offline_grants',
);

/**
 * Every index of `offline_grants`, built before the first grant is written.
 *
 * `autoIndex` is off in production and the deploy's index sync only reports unless an operator
 * switches it on, so without this the TTL that purges old grants, and the `sessionId` index the
 * Security page's session close reads, might never exist. Built whole, once per process; a failure
 * is forgotten so the next write tries again (as `passkeyIndexesReady` does).
 */
let indexesReady: Promise<void> | null = null;
export const offlineGrantIndexesReady = async (): Promise<void> => {
  indexesReady ??= OfflineGrantModel.createIndexes().then(
    () => undefined,
    (error: unknown) => {
      indexesReady = null;
      throw error;
    },
  );
  await indexesReady;
};
