// Offline grants (ADR-043, offline-mode design §3.8, §3.9, §3.11): the server's side of the locked
// copy an enrolled phone keeps of its person's own data.
//
// A grant is a RECORD, not a credential. It is issued from a live session, renewed beside one, and
// asked anonymously — with its check secret — whether the phone should keep its copy or wipe it.
// Nothing here creates a session or a token, and the answer reads no session row: it is computed
// from the grant, the account as it is now, and the organization switch as it stands for that
// account (`isSwitchedOnFor`: the switch, or the pilot accounts while it is off).
//
// What decides the security, in one place:
// - the check secret is 32 random bytes returned ONCE at issue; only its SHA-256 is stored, and a
//   presented secret is compared in constant time (`timingSafeEqual`);
// - an unknown grant, a purged one, a wrong secret and a revoked grant all answer the same `wipe`
//   with `closed`, so the anonymous check is no oracle;
// - the server's clock decides expiry. Only an authenticated renew moves `lastContactAt` and
//   `expiresAt`; the check moves nothing, so bringing a phone online without signing in extends
//   nothing;
// - a revoked grant is never revived: every write that keeps a grant alive is conditional on
//   `revokedAt: null`, and the first revocation's reason stays;
// - at most three unrevoked, unexpired grants per account; a fourth replaces the one least
//   recently in contact (the owner's "oldest phone", §8). One session is one phone's storage, so
//   it keeps one grant, the one whose request began last, and the cap counts a session once: a
//   retried enrolment leaves no grant whose secret nobody holds taking a place from another phone,
//   also while the retry and the first request overlap.
//
// Dependency direction (§3.11): this file imports its model, `PasskeyModel` (to check the bound
// credential), `SessionModel` (only for the issue's race with a revocation, below), the user and
// settings lookups, and the step-up's receipt TYPE (`step-up.ts`). It imports nothing from
// `auth.service.ts` or `passkey.store.ts`; they call into it, through the hooks at the end of the
// class. The PIN's step-up (the password, and the TOTP code where the account has one) is run by
// the controller through `authService.stepUp`, which hands this service its receipt.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { Types, type QueryFilter } from 'mongoose';
import {
  ErrorCodes,
  OFFLINE_MAX_HOURS,
  SettingKeys,
  type IssueOfflineGrant,
  type IssuedOfflineGrantDto,
  type OfflineCheck,
  type OfflineGrantDto,
  type OfflineGrantStatusDto,
  type OfflineWipeReason,
} from '@ecms/contracts';
import { getContext } from '../../infrastructure/http/request-context';
import {
  AppError,
  BusinessRuleError,
  NotFoundError,
  UnauthenticatedError,
} from '../../shared/errors';
import { type AuthContext } from '../../shared/types';
import { auditService } from '../audit';
import { settingsService } from '../settings';
import { userService, type UserDoc } from '../users';
import { PasskeyModel } from './passkey.model';
import { SessionModel, type SessionDoc } from './session.model';
import type { SteppedUp } from './step-up';
import {
  OfflineGrantModel,
  offlineGrantIndexesReady,
  type OfflineGrantDoc,
} from './offline-grant.model';

/** Unrevoked, unexpired grants one account may hold: a phone, a tablet and a replacement. */
export const OFFLINE_GRANTS_PER_ACCOUNT = 3;

const HOUR_MS = 3_600_000;
const MAX_MS = OFFLINE_MAX_HOURS * HOUR_MS;
/** A grant is purged this long after its expiry, or after its revocation. */
const PURGE_AFTER_MS = 30 * 24 * HOUR_MS;
const SECRET_BYTES = 32;
/**
 * The ways a session closes that are NOT a decision about a phone or an account, and so revoke no
 * grant (§3.8, §8 Q1): a plain logout, the inactivity rule, the stolen-cookie check. Every other
 * close is made by a hook that revokes grants with the same reason (`revokeAllSessionsForUser`,
 * `revokeOwnSession`, `changePassword`), or finds the account not active, as `status()` does.
 */
const CLOSES_KEEPING_GRANTS: ReadonlySet<string> = new Set([
  'logout',
  'idle-timeout',
  'refresh-reuse',
]);
/** What an unknown grant's stored hash is compared against, so a miss costs a comparison too. */
const NO_GRANT_DIGEST = Buffer.alloc(32);

const userRef = (userId: string) => ({
  moduleId: 'platform',
  entityType: 'user',
  entityId: userId,
});

const oidOrNull = (id: string | null | undefined): Types.ObjectId | null =>
  typeof id === 'string' && Types.ObjectId.isValid(id) ? new Types.ObjectId(id) : null;

/** The account as it is now. A deleted account (`findByIdSystem` answers null) is not active. */
const isActive = (user: UserDoc | null): user is UserDoc =>
  user !== null && user.status === 'active';

/**
 * §3.2: the employee behind the account, when it has one and no external identity; otherwise
 * null, and the account may not use the app offline. `?? null` because both fields postdate
 * existing documents and every read is lean.
 */
const eligibleEmployeeId = (user: UserDoc): Types.ObjectId | null =>
  (user.externalSubject ?? null) === null ? (user.employeeId ?? null) : null;

const isEligible = (user: UserDoc): boolean => eligibleEmployeeId(user) !== null;

/**
 * The SHA-256 of a presented secret, or null when it is not the canonical base64url of 32 bytes
 * (the schema already holds it to 43 characters; this refuses the non-canonical spellings too, so
 * one secret has one encoding).
 */
const digestOf = (secret: string): Buffer | null => {
  const bytes = Buffer.from(secret, 'base64url');
  if (bytes.length !== SECRET_BYTES || bytes.toString('base64url') !== secret) return null;
  return createHash('sha256').update(bytes).digest();
};

const wipeAnswer = (now: Date, reason: OfflineWipeReason): OfflineGrantStatusDto => ({
  action: 'wipe',
  reason,
  serverTime: now.toISOString(),
  expiresAt: null,
  expired: false,
  permissionsChanged: false,
});

const toGrantDto = (grant: OfflineGrantDoc, sessionId: string): OfflineGrantDto => ({
  id: String(grant._id),
  deviceLabel: grant.deviceLabel,
  unlockMethod: grant.unlockMethod,
  createdAt: grant.createdAt.toISOString(),
  lastContactAt: grant.lastContactAt.toISOString(),
  expiresAt: grant.expiresAt.toISOString(),
  current: grant.sessionId !== null && String(grant.sessionId) === sessionId,
});

/** The request's acting account, when a person is behind it. */
const actingUserId = (): string | null => getContext()?.actor?.userId ?? null;

type AuditActor = { userId: string | null; ip: string | null; userAgent: string | null };

/**
 * No person: a decision the grant's own contact found (the account stopped, no longer eligible,
 * the switch off), with the request's address. Explicit, because inside a renew the request's actor
 * is the caller, who decided nothing (security architecture §5).
 */
const noPersonActor = (): AuditActor => {
  const context = getContext();
  return {
    userId: null,
    ip: context?.actor?.ip ?? null,
    userAgent: context?.actor?.userAgent ?? null,
  };
};

export interface OfflineGrantClock {
  now: () => Date;
}

/** What `revoke` found, for `DELETE /offline/grants/:id` to orchestrate the session close. */
export interface RevokedOfflineGrant {
  /** False when the grant was already revoked: nothing changed, and the first reason stays. */
  revoked: boolean;
  /** The grant was last issued or renewed by the caller's own session: this phone. */
  current: boolean;
  /** The session that last issued or renewed it (another phone's, when not `current`). */
  sessionId: string | null;
}

export class OfflineGrantService {
  constructor(private readonly clock: OfflineGrantClock = { now: () => new Date() }) {}

  /**
   * THE switch, for one account — the only read of `auth.offline.enabled`, so the offer, the issue
   * and every contact (check and renew, through `status()`) agree on it. On, it is on for everyone
   * and the pilot list is not read. Off, it is on only for an account whose username is in
   * `auth.offline.pilotAccounts` (OM10 as built, the owner's decision of 2026-12-02: the phone QA
   * runs in production on his own test accounts, with the switch off for everyone else). Both are
   * organization-wide values.
   *
   * Nothing remembers who was listed: an account taken off the list, or the list emptied, reads
   * exactly as the switch off — its issue is refused and its grants answer `wipe` as
   * `offline-disabled` at their next contact. Eligibility (§3.2) is checked by every caller on top
   * of this, so a listed account with no employee behind it is still refused.
   */
  private async isSwitchedOnFor(user: UserDoc): Promise<boolean> {
    const organization = { userId: null, branchId: null };
    if (await settingsService.resolve<boolean>(SettingKeys.OfflineEnabled, organization)) {
      return true;
    }
    // Stored lowercase (`user.model.ts`), and listed as typed: compared without regard to case.
    const username = user.username?.toLowerCase() ?? null;
    if (username === null || username === '') return false;
    const pilots = await settingsService.resolve<string[]>(
      SettingKeys.OfflinePilotAccounts,
      organization,
    );
    return pilots.some((pilot) => pilot.toLowerCase() === username);
  }

  /**
   * `MeDto.offlineEnabled` (§3.2): the switch is on for this account (`isSwitchedOnFor`) and the
   * account is eligible. The phone shows the offer only when this is true, and the server enforces
   * it again at issue and at every contact.
   */
  async offeredTo(user: UserDoc): Promise<boolean> {
    return isEligible(user) && (await this.isSwitchedOnFor(user));
  }

  // ── Issue ─────────────────────────────────────────────────────────────────

  /**
   * Turn offline use on for the caller's phone. Refused unless the account is active and eligible
   * and the switch is on for it (`isSwitchedOnFor`). A fingerprint grant must name one of the
   * caller's own passkeys. A PIN grant names none (`boundCredentialId: null`, so no passkey removal
   * reaches it) and needs `steppedUp`, the receipt of this caller's `offline-pin-step-up`, which the
   * controller runs first through `authService.stepUp` (§3.3, §3.11): without one it is refused, so
   * a later caller that forgets the step-up cannot issue a PIN grant on a session alone. Returns
   * the check secret this once.
   *
   * The password and the code are not this service's: the controller takes them off the request
   * before calling here, so they reach neither the grant nor its audit row.
   */
  async issue(
    ctx: AuthContext,
    input: Omit<IssueOfflineGrant, 'password' | 'totpCode'>,
    steppedUp: SteppedUp | null = null,
  ): Promise<IssuedOfflineGrantDto> {
    // When the request began, before anything it waits on: it orders the session's grants
    // (`replaceInSession`), so it is the grant's `createdAt` and first `lastContactAt`. For a PIN
    // grant the controller's step-up has already run, so it is taken after the step-up.
    const now = this.clock.now();
    const user = await userService.findByIdSystem(ctx.userId);
    if (!isActive(user)) {
      throw new UnauthenticatedError(ErrorCodes.AUTH_ACCOUNT_NOT_ACTIVE, 'Account is not active');
    }
    const employeeId = eligibleEmployeeId(user);
    if (employeeId === null) {
      throw new AppError(
        ErrorCodes.AUTH_OFFLINE_NOT_ELIGIBLE,
        403,
        'This account may not use the app offline',
      );
    }
    if (!(await this.isSwitchedOnFor(user))) {
      throw new AppError(ErrorCodes.AUTH_OFFLINE_DISABLED, 403, 'Offline use is switched off');
    }
    const boundCredentialId =
      input.unlockMethod === 'pin'
        ? this.pinNeedsItsStepUp(ctx, steppedUp)
        : await this.ownPasskey(user, input.boundCredentialId);

    const secret = randomBytes(SECRET_BYTES);
    const expiresAt = new Date(now.getTime() + MAX_MS);
    const context = getContext();
    await offlineGrantIndexesReady();
    const [created] = await OfflineGrantModel.create([
      {
        userId: user._id,
        employeeId,
        sessionId: oidOrNull(ctx.sessionId),
        deviceLabel: input.deviceLabel,
        userAgent: context?.actor?.userAgent ?? null,
        ip: context?.actor?.ip ?? null,
        checkSecretHash: createHash('sha256').update(secret).digest('hex'),
        unlockMethod: input.unlockMethod,
        boundCredentialId,
        permissionVersion: user.security.permissionVersion,
        createdAt: now,
        lastContactAt: now,
        expiresAt,
        revokedAt: null,
        revokedReason: null,
        revokedBy: null,
        purgeAt: new Date(expiresAt.getTime() + PURGE_AFTER_MS),
      },
    ]);
    if (created === undefined) throw new Error('offline grant create failed');
    await auditService.record({
      entityRef: userRef(ctx.userId),
      action: 'offlineGrantIssued',
      changes: [
        { field: 'grantId', old: null, new: String(created._id) },
        { field: 'deviceLabel', old: null, new: created.deviceLabel },
        { field: 'unlockMethod', old: null, new: created.unlockMethod },
      ],
    });
    if (
      !(await this.revokedMeanwhile(created, boundCredentialId)) &&
      !(await this.replaceInSession(created))
    ) {
      await this.enforceCap(user._id, created._id, now);
    }
    return {
      grantId: String(created._id),
      checkSecret: secret.toString('base64url'),
      serverTime: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
    };
  }

  /**
   * A PIN grant binds no passkey, and is issued only on the receipt of this caller's own
   * `offline-pin-step-up` (`step-up.ts`). Answers the `boundCredentialId` it is written with: null.
   */
  private pinNeedsItsStepUp(ctx: AuthContext, steppedUp: SteppedUp | null): null {
    if (
      steppedUp === null ||
      steppedUp.userId !== ctx.userId ||
      steppedUp.step !== 'offline-pin-step-up'
    ) {
      throw new BusinessRuleError('A PIN unlock needs the password step-up first');
    }
    return null;
  }

  /** The WebAuthn credential id, among the caller's own passkeys — never another account's. */
  private async ownPasskey(user: UserDoc, credentialId: string | undefined): Promise<string> {
    const boundCredentialId = credentialId ?? '';
    const passkey =
      boundCredentialId === ''
        ? null
        : await PasskeyModel.exists({ credentialId: boundCredentialId, userId: user._id }).exec();
    if (passkey === null) {
      throw new AppError(
        ErrorCodes.AUTH_OFFLINE_CREDENTIAL_UNKNOWN,
        422,
        'That passkey is not one of yours',
      );
    }
    return boundCredentialId;
  }

  /**
   * A revocation that ran while this issue was between its checks and its insert. The hooks find
   * the grants to revoke, and that find can run before the insert lands; nothing would then reach
   * the new grant. Both kinds of hook change their own row first (the passkey is deleted, the
   * session closed) and only then revoke grants, so reading those rows AFTER the insert sees any
   * revocation whose find missed it, and revokes the new grant with that hook's reason. The first
   * reason stays (`revokeOne` is conditional), so a hook that did find it changes nothing here.
   * Who decided is not known here, so no person is recorded, as for `status()`'s own decisions.
   * A PIN grant (`boundCredentialId` null) is bound to no passkey, so only its session is read.
   */
  private async revokedMeanwhile(
    created: OfflineGrantDoc,
    boundCredentialId: string | null,
  ): Promise<boolean> {
    if (boundCredentialId !== null) {
      const passkeyLeft = await PasskeyModel.exists({
        credentialId: boundCredentialId,
        userId: created.userId,
      }).exec();
      if (passkeyLeft === null) {
        await this.revokeOne(created, 'passkey-removed', null, noPersonActor());
        return true;
      }
    }
    return this.sessionClosedMeanwhile(created);
  }

  /**
   * The same race for the session a grant was just written with (an issue, or a renew moving the
   * grant to the caller's session): a close of that session by a decision that revokes grants,
   * whose find ran before the write, revokes the grant here with the session's reason. A close that
   * keeps grants (`CLOSES_KEEPING_GRANTS`) changes nothing.
   */
  private async sessionClosedMeanwhile(grant: OfflineGrantDoc): Promise<boolean> {
    if (grant.sessionId === null) return false;
    const session = await SessionModel.findById(grant.sessionId)
      .select({ revokedAt: 1, revokedReason: 1 })
      .lean<Pick<SessionDoc, 'revokedAt' | 'revokedReason'>>()
      .exec();
    const reason = session === null || session.revokedAt === null ? null : session.revokedReason;
    if (reason === null || CLOSES_KEEPING_GRANTS.has(reason)) return false;
    await this.revokeOne(grant, reason, null, noPersonActor());
    return true;
  }

  /**
   * One session is one phone's storage, which holds one copy (§3.8), so a session keeps one grant:
   * of its unrevoked grants, the one last issued or renewed by a request that began last
   * (`lastContactAt`, then `_id`) stays, and the others are revoked as `replaced` — a retried or
   * repeated enrolment whose secret no phone keeps.
   *
   * Began last, not written last: the phone sends a retry once the first request has failed, so the
   * retry's answer is the one it holds, even when the first, stalled on the server, writes its grant
   * after it. Each issue reads the session after its own write and applies the same order, so
   * issues that overlap agree on the grant that stays and never revoke it. Answers whether
   * `created` itself was replaced (by a request that began after it); its issue then trims nothing.
   */
  private async replaceInSession(created: OfflineGrantDoc): Promise<boolean> {
    if (created.sessionId === null) return false;
    const grants = await OfflineGrantModel.find({
      userId: created.userId,
      sessionId: created.sessionId,
      revokedAt: null,
    })
      .sort({ lastContactAt: -1, _id: -1 })
      .lean<OfflineGrantDoc[]>()
      .exec();
    const [stays, ...replaced] = grants;
    const by = actingUserId();
    for (const grant of replaced) await this.revokeOne(grant, 'replaced', by);
    return stays !== undefined && !stays._id.equals(created._id);
  }

  // ── The answer, shared by check and renew ─────────────────────────────────

  /**
   * Keep or wipe (§3.8's answer table), checked in its order. `grant` is null when it is unknown,
   * purged, or its secret was wrong — the caller decides that, in constant time. `user` is the
   * grant's account as read now (null when deleted).
   *
   * The wipe rows that are a decision about the account or the switch revoke the grant here, as
   * `user-not-active`, `not-eligible` or `offline-disabled` — the last also for an account taken
   * off the pilot list while the switch is off (`isSwitchedOnFor`). The account is checked before
   * the grant's own revocation, so a stopped account answers `accountStopped` whichever hook
   * revoked its grant first. On `keep`, `expired` and `permissionsChanged` are reported each on its
   * own: both may hold, and each deletes the copy's reads while keeping its key wraps and queue.
   */
  async status(
    grant: OfflineGrantDoc | null,
    user: UserDoc | null,
    now: Date = this.clock.now(),
  ): Promise<OfflineGrantStatusDto> {
    if (grant === null) return wipeAnswer(now, 'closed');
    if (!isActive(user)) {
      await this.revokeOne(grant, 'user-not-active', null, noPersonActor());
      return wipeAnswer(now, 'accountStopped');
    }
    if (grant.revokedAt !== null) return wipeAnswer(now, 'closed');
    if (!isEligible(user)) {
      await this.revokeOne(grant, 'not-eligible', null, noPersonActor());
      return wipeAnswer(now, 'closed');
    }
    if (!(await this.isSwitchedOnFor(user))) {
      await this.revokeOne(grant, 'offline-disabled', null, noPersonActor());
      return wipeAnswer(now, 'closed');
    }
    return {
      action: 'keep',
      reason: null,
      serverTime: now.toISOString(),
      expiresAt: grant.expiresAt.toISOString(),
      expired: now.getTime() > grant.expiresAt.getTime(),
      permissionsChanged: grant.permissionVersion !== user.security.permissionVersion,
    };
  }

  /**
   * The grant this secret belongs to, or null — the same null for an unknown id, a purged grant and
   * a wrong secret. The stored hash is compared with `timingSafeEqual`, and a miss still compares.
   */
  private async findWithSecret(grantId: string, secret: string): Promise<OfflineGrantDoc | null> {
    const presented = digestOf(secret);
    const grant = Types.ObjectId.isValid(grantId)
      ? await OfflineGrantModel.findById(grantId).lean<OfflineGrantDoc>().exec()
      : null;
    const stored = grant === null ? NO_GRANT_DIGEST : Buffer.from(grant.checkSecretHash, 'hex');
    const against = presented ?? NO_GRANT_DIGEST;
    const same = stored.length === against.length && timingSafeEqual(stored, against);
    return grant !== null && presented !== null && same ? grant : null;
  }

  /**
   * `POST /auth/offline/check` — anonymous, secret-bearing. Answers `status()` and moves nothing:
   * not `lastContactAt`, not `expiresAt`, not the permission version.
   *
   * `wiped: true` is the phone's report of a wipe it made itself: it revokes an active grant as
   * `wiped-on-device` (after `status()`, which may have revoked it first for its own reason), and
   * changes nothing on a grant already revoked. A wrong secret changes nothing either.
   */
  async check(input: OfflineCheck): Promise<OfflineGrantStatusDto> {
    const now = this.clock.now();
    const grant = await this.findWithSecret(input.grantId, input.checkSecret);
    const user = grant === null ? null : await userService.findByIdSystem(String(grant.userId));
    const answer = await this.status(grant, user, now);
    if (input.wiped !== true || grant === null) return answer;
    // Only the phone holding the secret can send this, so the grant's owner is the actor, as the
    // refresh-reuse row records the session's owner.
    const owner = String(grant.userId);
    const context = getContext();
    await this.revokeOne(grant, 'wiped-on-device', owner, {
      userId: owner,
      ip: context?.actor?.ip ?? null,
      userAgent: context?.actor?.userAgent ?? null,
    });
    return answer.action === 'wipe' ? answer : wipeAnswer(now, 'closed');
  }

  // ── Renew ─────────────────────────────────────────────────────────────────

  /**
   * `POST /auth/offline/grants/:id/renew` — beside a live session, for the caller's own grant, with
   * its secret. `status()` first; on `keep` the 72 hours restart from the server's now, and the
   * permission version and the session are the current ones, so `permissionsChanged` is reported
   * once. A grant of another account, or a wrong secret, answers as an unknown grant.
   *
   * Renewing an expired grant while three others are active replaces the one least recently in
   * contact. A grant revoked meanwhile is never revived: the write is conditional on
   * `revokedAt: null`, and losing that race answers `wipe` — as does a close of the caller's
   * session, by a decision that revokes grants, that the write raced (`sessionClosedMeanwhile`).
   */
  async renew(
    ctx: AuthContext,
    grantId: string,
    checkSecret: string,
  ): Promise<OfflineGrantStatusDto> {
    const now = this.clock.now();
    const found = await this.findWithSecret(grantId, checkSecret);
    const grant = found !== null && String(found.userId) === ctx.userId ? found : null;
    const user = grant === null ? null : await userService.findByIdSystem(ctx.userId);
    const answer = await this.status(grant, user, now);
    if (answer.action === 'wipe' || grant === null || user === null) return answer;

    const expiresAt = new Date(now.getTime() + MAX_MS);
    const renewed = await OfflineGrantModel.findOneAndUpdate(
      { _id: grant._id, userId: grant.userId, revokedAt: null },
      {
        $set: {
          lastContactAt: now,
          expiresAt,
          purgeAt: new Date(expiresAt.getTime() + PURGE_AFTER_MS),
          permissionVersion: user.security.permissionVersion,
          sessionId: oidOrNull(ctx.sessionId),
        },
      },
      { returnDocument: 'after' },
    )
      .lean<OfflineGrantDoc>()
      .exec();
    if (renewed === null || (await this.sessionClosedMeanwhile(renewed))) {
      return wipeAnswer(now, 'closed');
    }
    await this.enforceCap(grant.userId, grant._id, now);
    return { ...answer, expiresAt: expiresAt.toISOString() };
  }

  // ── The person's own list, and revoking one ───────────────────────────────

  /**
   * The caller's active grants (unrevoked, unexpired), most recently in contact first; `current`
   * marks the one the caller's session last issued or renewed.
   */
  async list(ctx: AuthContext): Promise<OfflineGrantDto[]> {
    const userId = oidOrNull(ctx.userId);
    if (userId === null) return [];
    const grants = await OfflineGrantModel.find({
      userId,
      revokedAt: null,
      expiresAt: { $gte: this.clock.now() },
    })
      .sort({ lastContactAt: -1, _id: -1 })
      .lean<OfflineGrantDoc[]>()
      .exec();
    return grants.map((grant) => toGrantDto(grant, ctx.sessionId));
  }

  /**
   * `DELETE /auth/offline/grants/:id` — the caller's own grant, revoked as `user-revoked`. Another
   * account's grant, or an unknown one, is not found. One already revoked is answered as done and
   * keeps its first reason.
   *
   * The grant only: closing the other phone's session when it is not the caller's current one is
   * the controller's (`authService.revokeOwnSession(ctx, sessionId)`, whose hook then finds the
   * grant already revoked).
   */
  async revoke(ctx: AuthContext, grantId: string): Promise<RevokedOfflineGrant> {
    const userId = oidOrNull(ctx.userId);
    const id = oidOrNull(grantId);
    const grant =
      userId === null || id === null
        ? null
        : await OfflineGrantModel.findOne({ _id: id, userId }).lean<OfflineGrantDoc>().exec();
    if (grant === null) throw new NotFoundError();
    const revoked = await this.revokeOne(grant, 'user-revoked', ctx.userId);
    return {
      revoked,
      current: grant.sessionId !== null && String(grant.sessionId) === ctx.sessionId,
      sessionId: grant.sessionId === null ? null : String(grant.sessionId),
    };
  }

  // ── Revocation, and the cap ───────────────────────────────────────────────

  /**
   * Revoke one grant, if nobody has yet. Conditional on `revokedAt: null`, so concurrent revokers
   * record one reason and one audit row between them: the first. Answers whether this call did it.
   */
  private async revokeOne(
    grant: OfflineGrantDoc,
    reason: string,
    revokedBy: string | null,
    actor?: AuditActor,
  ): Promise<boolean> {
    const now = this.clock.now();
    const { modifiedCount } = await OfflineGrantModel.updateOne(
      { _id: grant._id, revokedAt: null },
      {
        $set: {
          revokedAt: now,
          revokedReason: reason,
          revokedBy: oidOrNull(revokedBy),
          purgeAt: new Date(now.getTime() + PURGE_AFTER_MS),
        },
      },
    ).exec();
    if (modifiedCount !== 1) return false;
    await auditService.record({
      entityRef: userRef(String(grant.userId)),
      action: 'offlineGrantRevoked',
      changes: [
        { field: 'reason', old: null, new: reason },
        { field: 'grantId', old: null, new: String(grant._id) },
        { field: 'deviceLabel', old: grant.deviceLabel, new: null },
      ],
      ...(actor === undefined ? {} : { actor }),
    });
    return true;
  }

  /** Every unrevoked grant matching `filter`, revoked with `reason`. Answers how many this call did. */
  private async revokeWhere(filter: QueryFilter<OfflineGrantDoc>, reason: string): Promise<number> {
    const grants = await OfflineGrantModel.find({ ...filter, revokedAt: null })
      .lean<OfflineGrantDoc[]>()
      .exec();
    const by = actingUserId();
    let count = 0;
    for (const grant of grants) {
      if (await this.revokeOne(grant, reason, by)) count += 1;
    }
    return count;
  }

  /**
   * At most `OFFLINE_GRANTS_PER_ACCOUNT` active grants, a session's counted once: one session is one
   * phone's storage (§3.8), and while two issues from it overlap, before `replaceInSession` has
   * revoked the one that does not stay, both are active. Counted apart, they would take a place
   * from another phone that nobody replaced. The excess, least recently in contact first (a
   * session's contact is its latest grant's), is revoked as `replaced` — all of a session's grants
   * together, never those of the session of `keep`, the grant just issued or renewed.
   *
   * Run AFTER the write, so two issues at once cannot both count three and both add a fourth: each
   * sees the other's grant and trims to three, and the conditional revocation keeps a grant that
   * both pick to one reason and one audit row.
   */
  private async enforceCap(userId: Types.ObjectId, keep: Types.ObjectId, now: Date): Promise<void> {
    const active = await OfflineGrantModel.find({
      userId,
      revokedAt: null,
      expiresAt: { $gte: now },
    })
      .sort({ lastContactAt: -1, _id: -1 })
      .lean<OfflineGrantDoc[]>()
      .exec();
    // Keyed by session in the order read (most recently in contact first), so each session is
    // placed by its latest grant; reversed below, least recently in contact first.
    const sessions = new Map<string, OfflineGrantDoc[]>();
    for (const grant of active) {
      const key = grant.sessionId === null ? `grant:${String(grant._id)}` : String(grant.sessionId);
      const grants = sessions.get(key);
      if (grants === undefined) sessions.set(key, [grant]);
      else grants.push(grant);
    }
    let excess = sessions.size - OFFLINE_GRANTS_PER_ACCOUNT;
    const by = actingUserId();
    for (const grants of [...sessions.values()].reverse()) {
      if (excess <= 0) break;
      if (grants.some((grant) => grant._id.equals(keep))) continue;
      // Counted whoever wins: revoked here or by a concurrent caller, it is no longer active.
      for (const grant of grants) await this.revokeOne(grant, 'replaced', by);
      excess -= 1;
    }
  }

  // ── Hooks: decisions about a phone or an account, made elsewhere (§3.8) ───
  //
  // Each records the reason its caller passes, and audits each grant it revokes. None of them is
  // called by a close of a session as such: not the inactivity rule, not refresh-reuse, not logout.

  /**
   * `authService.revokeOwnSession` (the person closing a session on the Security page): the grant
   * that session last issued or renewed, as `user-revoked`.
   */
  async revokeForSession(userId: string, sessionId: string, reason: string): Promise<number> {
    const user = oidOrNull(userId);
    const session = oidOrNull(sessionId);
    if (user === null || session === null) return 0;
    return this.revokeWhere({ userId: user, sessionId: session }, reason);
  }

  /**
   * `authService.revokeAllSessionsForUser`: every grant of the account, expired ones and those whose
   * session already closed included, with the reason given (`user-suspended`,
   * `admin-force-logout`, `admin-password-reset`, …).
   */
  async revokeAllForUser(userId: string, reason: string): Promise<number> {
    const user = oidOrNull(userId);
    if (user === null) return 0;
    return this.revokeWhere({ userId: user }, reason);
  }

  /**
   * `authService.changePassword`: every grant of the account but the one linked to the session that
   * changed it (`ctx.sessionId`), as `password-changed`.
   */
  async revokeAllExceptSession(
    userId: string,
    keepSessionId: string,
    reason: string,
  ): Promise<number> {
    const user = oidOrNull(userId);
    if (user === null) return 0;
    const keep = oidOrNull(keepSessionId);
    return this.revokeWhere(
      keep === null ? { userId: user } : { userId: user, sessionId: { $ne: keep } },
      reason,
    );
  }

  /**
   * `passkeyStore.removeOne`: the grants bound to the removed passkey — by its WebAuthn
   * `credentialId`, not the passkey's `_id` — as `passkey-removed`.
   */
  async revokeForCredential(credentialId: string, reason: string): Promise<number> {
    if (credentialId === '') return 0;
    return this.revokeWhere({ boundCredentialId: credentialId }, reason);
  }

  /**
   * `passkeyStore.removeAllForUser`: every grant of the account bound to a passkey, with the reason
   * the removal is given (`admin-password-reset`, `user-suspended`, `user-deleted`, …). A PIN grant
   * is not bound to one, and is reached by its own hooks and by `status()`.
   */
  async revokePasskeyBoundForUser(userId: string, reason: string): Promise<number> {
    const user = oidOrNull(userId);
    if (user === null) return 0;
    return this.revokeWhere({ userId: user, boundCredentialId: { $type: 'string' } }, reason);
  }
}

export const offlineGrantService = new OfflineGrantService();
