// Offline use on an enrolled phone (ADR-043, offline-mode design §3.11–§3.12): the grant the server
// keeps for each phone that holds a locked copy of its person's own data.
//
// The grant is a RECORD, never a sign-in and never a session. Its check secret is a bearer secret
// scoped to one grant: with the grant id it reads that grant's answer (keep or wipe) and reports a
// wipe the phone made itself; beside a live session it renews the grant. It never yields a session.
//
// API input is strict (mass-assignment defense, Security Architecture §4).
import { z } from 'zod';
import { utf16Max } from '../common/zod-compat.js';
import { objectId } from '../common/index.js';
import { PasskeyRegistrationOptionsSchema } from './auth.js';

/**
 * How long a phone may open its copy offline: 72 hours after the last authenticated contact with
 * the server, counted from the server's time at that contact (OM8). A constant, not a setting: the
 * owner fixed the number, and the residuals the design accepted are sized on it.
 */
export const OFFLINE_MAX_HOURS = 72;

/** What releases the copy key on the phone: the sign-in passkey's PRF result, or a six-digit PIN. */
export const OFFLINE_UNLOCK_METHODS = ['passkey', 'pin'] as const;
export type OfflineUnlockMethod = (typeof OFFLINE_UNLOCK_METHODS)[number];

/**
 * What a `wipe` answer tells the phone, and nothing more: the reason screen it shows. The reason
 * the server records (`user-suspended`, `passkey-removed`, …) stays on the server, so an unknown
 * grant, a wrong secret and a revoked grant read the same (`closed`).
 */
export const OFFLINE_WIPE_REASONS = ['closed', 'accountStopped'] as const;
export type OfflineWipeReason = (typeof OFFLINE_WIPE_REASONS)[number];

export const OFFLINE_GRANT_ACTIONS = ['keep', 'wipe'] as const;
export type OfflineGrantAction = (typeof OFFLINE_GRANT_ACTIONS)[number];

/** The check secret: 32 random bytes, unpadded base64url (43 characters). */
const checkSecret = z.string().regex(/^[A-Za-z0-9_-]{43}$/, '32 bytes, base64url');

/** A WebAuthn credential id (base64url), at most 1023 bytes: 1364 characters. */
const credentialId = z
  .string()
  .min(1)
  .check(utf16Max(1364))
  .regex(/^[A-Za-z0-9_-]+$/, 'base64url');

/**
 * `POST /auth/offline/grants` — turn offline use on for this phone.
 *
 * A `passkey` grant names the sign-in passkey whose PRF result unlocks the copy
 * (`boundCredentialId`, the WebAuthn credential id); the server checks it is one of the caller's,
 * and the passkey's removal revokes the grant. It carries no password: the passkey itself is the
 * proof, and a stray password would only be one more secret in a request that does not need it.
 *
 * A `pin` grant names no passkey. It carries the current `password`, and the `totpCode` where the
 * account has TOTP: the same step-up, and the same fields, as passkey registration's options
 * (design §3.3, §3.11). A session alone is not enough, or anyone holding an unattended, signed-in
 * phone could set a PIN of their own on its owner's copy. The server checks the password and the
 * code; the schema only requires the password to be there. The PIN itself never leaves the phone.
 *
 * Each refusal is issued on its own field's path.
 */
export const IssueOfflineGrantSchema = z
  .object({
    deviceLabel: z.string().trim().min(1).check(utf16Max(80)),
    unlockMethod: z.enum(OFFLINE_UNLOCK_METHODS),
    boundCredentialId: credentialId.optional(),
    password: PasskeyRegistrationOptionsSchema.shape.password.optional(),
    totpCode: PasskeyRegistrationOptionsSchema.shape.totpCode,
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.unlockMethod === 'passkey') {
      if (value.boundCredentialId === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['boundCredentialId'],
          message: 'A passkey unlock names the passkey that opens the copy',
        });
      }
      if (value.password !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['password'],
          message: 'A passkey unlock carries no password',
        });
      }
      if (value.totpCode !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['totpCode'],
          message: 'A passkey unlock carries no TOTP code',
        });
      }
    }
    if (value.unlockMethod === 'pin') {
      if (value.password === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['password'],
          message: 'A PIN unlock carries the current password for the step-up',
        });
      }
      if (value.boundCredentialId !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['boundCredentialId'],
          message: 'A PIN unlock names no passkey',
        });
      }
    }
  });
export type IssueOfflineGrant = z.infer<typeof IssueOfflineGrantSchema>;

/** The answer to an issue. `checkSecret` is returned this once; the server keeps only its hash. */
export interface IssuedOfflineGrantDto {
  grantId: string;
  checkSecret: string;
  /** The server's time at this contact (ISO), the phone's anchor for counting the 72 hours. */
  serverTime: string;
  expiresAt: string;
}

/**
 * `POST /auth/offline/check` — anonymous, secret-bearing. Answers keep or wipe and moves nothing.
 * `wiped: true` is the phone's report of a wipe it made itself (a deliberate sign-out, an account
 * switch, the PIN limit, an open long after expiry): it revokes the grant.
 */
export const OfflineCheckSchema = z
  .object({
    grantId: objectId(),
    checkSecret,
    wiped: z.literal(true).optional(),
  })
  .strict();
export type OfflineCheck = z.infer<typeof OfflineCheckSchema>;

/**
 * `POST /auth/offline/grants/:id/renew` — beside a live session, so only the phone that holds the
 * grant renews it. Restarts the 72 hours.
 */
export const OfflineRenewSchema = z.object({ checkSecret }).strict();
export type OfflineRenew = z.infer<typeof OfflineRenewSchema>;

export const OfflineGrantIdParamSchema = z.object({ id: objectId() }).strict();
export type OfflineGrantIdParam = z.infer<typeof OfflineGrantIdParamSchema>;

/**
 * The answer of check and renew alike.
 * - `wipe`: the phone sends its queue first only when it holds a live session and the copy key,
 *   then wipes the copy. `reason` is what the reason screen says; `expiresAt` is null, and both
 *   flags false, so a wipe says nothing else about the grant.
 * - `keep`: `reason` is null. `expired` (the server's clock is past `expiresAt`) and
 *   `permissionsChanged` (the person's permissions changed since the last renew) each delete the
 *   copy's reads and keep its key wraps and queue. A renew answers with the `expiresAt` it set.
 */
export interface OfflineGrantStatusDto {
  action: OfflineGrantAction;
  reason: OfflineWipeReason | null;
  serverTime: string;
  expiresAt: string | null;
  expired: boolean;
  permissionsChanged: boolean;
}

/** One of the person's own phones holding a copy, as the Security page lists it. */
export interface OfflineGrantDto {
  id: string;
  deviceLabel: string;
  unlockMethod: OfflineUnlockMethod;
  createdAt: string;
  lastContactAt: string;
  expiresAt: string;
  /** The grant last issued or renewed by the session making this request: this phone. */
  current: boolean;
}
