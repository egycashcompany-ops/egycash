// Authentication (ADR-006, Security Architecture §1): argon2id verification,
// 15-min JWT access tokens, rotating refresh tokens with reuse detection (family
// revocation on replay), lockout with settings-driven policy, and TOTP 2FA
// enforced for privileged accounts (Review R13).
import { randomBytes, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { Types } from 'mongoose';
import { authenticator } from 'otplib';
import {
  PORTAL_CHALLENGE_CODE_LENGTH,
  PORTAL_CHALLENGE_RESEND_COOLDOWN_SECONDS,
  PORTAL_CHALLENGE_TTL_MINUTES,
  ErrorCodes,
  PlatformEvents,
  SettingKeys,
  type EventEnvelope,
  type ExternalSubjectDto,
  type LoginResponse,
  type MeDto,
  type SessionDto,
  type SessionMethod,
  type TotpEnabledDto,
  type TotpEnrollmentDto,
  type UpdateMyPreferences,
} from '@ecms/contracts';
import { env } from '../../infrastructure/config/env';
import { logger } from '../../infrastructure/logging/logger';
import { getCache } from '../../infrastructure/redis/cache';
import { consumeRateLimit } from '../../infrastructure/redis/rate-limiter';
import { getContext, type ActorIdentity } from '../../infrastructure/http/request-context';
import {
  BusinessRuleError,
  NotFoundError,
  RateLimitedError,
  UnauthenticatedError,
} from '../../shared/errors';
import {
  type AuthContext,
  touchedBranches,
} from '../../shared/types';
import { randomBackupCode, randomToken, sha256 } from '../../shared/utils/crypto';
import { verifyPassword } from '../../shared/utils/passwords';
import { auditService } from '../audit';
import { rbacService } from '../rbac';
import { settingsService } from '../settings';
import { userService, type UserDoc } from '../users';
import { openPendingTotpSecret, sealPendingTotpSecret, totpSecretOf } from '../users/totp-secret';
import { directoryProfileService } from '../directory/directory-profile.service';
import { sendTextMessage } from '../messaging/text-message';
import { emit, subscribe } from '../kernel/event-bus';
import { resolveExternalSubjectLabel } from './identity-seams';
import { resolvePortalIdentity } from './portal-identities';
import {
  EMPTY_PORTAL_CHALLENGE,
  afterFailedAttempt,
  afterIssue,
  afterSuccess,
  maySend,
  resendWaitSeconds,
  verifyProblem,
  type PortalChallengeState,
} from './portal-challenge-rules';
import { userSnapshotKey } from './user-snapshot-cache';
import { passkeyStore } from './passkey.store';
import { offlineGrantService } from './offline-grant.service';
import { exchanged, keepsItsToken, standingOf } from './refresh-rotation';
import { SessionModel, type SessionDoc } from './session.model';
import { proveItIsThem, type StepUpProof, type StepUpStep, type SteppedUp } from './step-up';

const CHALLENGE_TTL_SECONDS = 5 * 60;
const PENDING_TOTP_TTL_SECONDS = 10 * 60;
const USER_SNAPSHOT_TTL_SECONDS = 60;
/** Renewals per session; see `refresh`. */
const SESSION_RENEWAL_LIMIT = { name: 'auth-refresh-session', windowSeconds: 300, max: 60 };
/** Exchanges per session of its previous token; see `refresh`. */
const PREVIOUS_TOKEN_LIMIT = { name: 'auth-refresh-previous', windowSeconds: 600, max: 10 };

interface AccessClaims {
  sub: string;
  sid: string;
  pv: number;
  typ: 'access';
}

interface ChallengeClaims {
  sub: string;
  typ: 'totp-challenge' | 'totp-enroll';
}

/**
 * The claims of a challenge token this server signed and that has not expired, or null. Exported
 * for the TOTP rate limit, which keys on the account the token was issued to.
 */
export const verifiedChallengeClaims = (token: string): ChallengeClaims | null => {
  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as Partial<ChallengeClaims>;
    if (decoded.typ !== 'totp-challenge' && decoded.typ !== 'totp-enroll') return null;
    return typeof decoded.sub === 'string' ? { sub: decoded.sub, typ: decoded.typ } : null;
  } catch {
    return null;
  }
};

/** `?? null` because the field postdates existing documents and every read is `.lean()`. */
const externalOf = (user: UserDoc): ExternalSubjectDto | null => {
  const subject = user.externalSubject ?? null;
  if (subject === null) return null;
  return {
    moduleId: subject.moduleId,
    subjectType: subject.subjectType,
    subjectId: String(subject.subjectId),
  };
};

interface UserSnapshot {
  status: string;
  permissionVersion: number;
  branchId: string | null;
  departmentId: string | null;
  sectionId: string | null;
  locale: 'ar' | 'en';
  totpEnabled: boolean;
  mustChangePassword: boolean;
  /**
   * Who this person is, in display terms. Resolved here — once per snapshot TTL — precisely so
   * that audit and timeline writes never have to resolve it themselves.
   */
  identity: ActorIdentity | null;
  /**
   * The outside record this account is, when it is not one of ours.
   *
   * Carried on the snapshot because the CONFINEMENT gate reads it on every request and a stale
   * answer there is harmless in both directions — an account that stopped being external stays
   * confined for at most one TTL, and binding one drops the key. It is deliberately NOT what any
   * data filter reads: a stale company id would be a cross-customer read, so the portal resolves
   * that from the database each time.
   */
  external: ExternalSubjectDto | null;
}

const userEntityRef = (userId: string) => ({
  moduleId: 'platform',
  entityType: 'user',
  entityId: userId,
});

const actorOf = (user: UserDoc | null) => {
  const context = getContext();
  return {
    userId: user === null ? null : String(user._id),
    ip: context?.actor?.ip ?? null,
    userAgent: context?.actor?.userAgent ?? null,
  };
};

/**
 * A numeric code with uniform digits, from a CSPRNG.
 *
 * `Math.random()` would be the obvious mistake here: it is predictable enough that somebody who
 * has watched a few codes could narrow the next one, which is exactly the attack this defends.
 * The rejection loop keeps every digit equally likely rather than favouring the low ones.
 */
const randomNumericCode = (length: number): string => {
  const digits: string[] = [];
  while (digits.length < length) {
    for (const byte of randomBytes(length)) {
      if (byte >= 250) continue; // 250 = 25 * 10; anything above skews the distribution.
      digits.push(String(byte % 10));
      if (digits.length === length) break;
    }
  }
  return digits.join('');
};

const portalChallengeMessage = (code: string): string =>
  `رمز الدخول إلى بوابة المتقدمين: ${code}\nصالح لمدة ${PORTAL_CHALLENGE_TTL_MINUTES} دقائق. لا تشاركه مع أحد.`;

/**
 * The SMS wording — one part. An Arabic SMS is UCS-2, 70 characters a part, and the wording above
 * is 76: a sign-in code split across two parts can arrive as two. WhatsApp keeps its wording.
 */
export const portalChallengeSms = (code: string): string =>
  `رمز دخول بوابة المتقدمين: ${code}\nصالح ${PORTAL_CHALLENGE_TTL_MINUTES} دقائق، لا تشاركه مع أحد.`;

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
}

class AuthService {
  // ── Token primitives ──────────────────────────────────────────────────────

  signAccessToken(userId: string, sessionId: string, permissionVersion: number): string {
    const claims: AccessClaims = {
      sub: userId,
      sid: sessionId,
      pv: permissionVersion,
      typ: 'access',
    };
    return jwt.sign(claims, env.JWT_ACCESS_SECRET, { expiresIn: env.JWT_ACCESS_TTL_SECONDS });
  }

  verifyAccessToken(token: string): AccessClaims {
    try {
      const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessClaims;
      if (decoded.typ !== 'access') throw new UnauthenticatedError(ErrorCodes.AUTH_TOKEN_INVALID);
      return decoded;
    } catch (error) {
      if (error instanceof jwt.TokenExpiredError) {
        throw new UnauthenticatedError(ErrorCodes.AUTH_TOKEN_EXPIRED, 'Access token expired');
      }
      if (error instanceof UnauthenticatedError) throw error;
      throw new UnauthenticatedError(ErrorCodes.AUTH_TOKEN_INVALID, 'Access token invalid');
    }
  }

  private signChallengeToken(userId: string, typ: ChallengeClaims['typ']): string {
    const claims: ChallengeClaims = { sub: userId, typ };
    return jwt.sign(claims, env.JWT_ACCESS_SECRET, { expiresIn: CHALLENGE_TTL_SECONDS });
  }

  private verifyChallengeToken(token: string): ChallengeClaims {
    const claims = verifiedChallengeClaims(token);
    if (claims === null) {
      throw new UnauthenticatedError(ErrorCodes.AUTH_TOKEN_INVALID, 'Challenge token invalid');
    }
    return claims;
  }

  // ── Sessions ──────────────────────────────────────────────────────────────

  private async createSession(
    user: UserDoc,
    method: SessionMethod,
  ): Promise<IssuedTokens & { sessionId: string; idleMinutes: number }> {
    const refreshToken = randomToken();
    const context = getContext();
    const now = new Date();
    // Read once: the window stored on the session is the one the sign-in response tells the
    // browser, so the two cannot differ even if the setting changes in between (ADR-039).
    const idleMinutes = await this.idleMinutes();
    const refreshExpiresAt = new Date(now.getTime() + env.REFRESH_TTL_DAYS * 86_400_000);
    const [session] = await SessionModel.create([
      {
        userId: user._id,
        family: randomUUID(),
        currentTokenHash: sha256(refreshToken),
        usedTokenHashes: [],
        rotatedAt: now,
        device: {
          userAgent: context?.actor?.userAgent ?? null,
          ip: context?.actor?.ip ?? null,
        },
        method,
        createdAt: now,
        lastUsedAt: now,
        expiresAt: refreshExpiresAt,
        idleMinutesTold: idleMinutes,
      },
    ]);
    if (session === undefined) throw new NotFoundError('session create failed');
    const accessToken = this.signAccessToken(
      String(user._id),
      String(session._id),
      user.security.permissionVersion,
    );
    return {
      accessToken,
      refreshToken,
      refreshExpiresAt,
      sessionId: String(session._id),
      idleMinutes,
    };
  }

  private async denylistSession(sessionId: string): Promise<void> {
    await getCache().set(`denylist:${sessionId}`, '1', env.JWT_ACCESS_TTL_SECONDS + 30);
  }

  async isSessionDenylisted(sessionId: string): Promise<boolean> {
    return (await getCache().get(`denylist:${sessionId}`)) !== null;
  }

  private async revokeSession(session: SessionDoc, reason: string): Promise<void> {
    await SessionModel.updateOne(
      { _id: session._id },
      { $set: { revokedAt: new Date(), revokedReason: reason } },
    ).exec();
    await this.denylistSession(String(session._id));
  }

  /**
   * Every live session of the account, closed with `reason` — an administrator's password reset,
   * TOTP reset or force sign-out, and the suspend and archive paths.
   *
   * Each of these is a decision about the account, so it also revokes EVERY offline grant of it
   * with the same reason (ADR-043, offline-mode design §3.8): also when no session was live, so a
   * phone whose session had already closed for inactivity is still told to wipe at its next
   * contact.
   */
  async revokeAllSessionsForUser(userId: string, reason: string): Promise<void> {
    const sessions = await SessionModel.find({
      userId: new Types.ObjectId(userId),
      revokedAt: null,
    })
      .lean<SessionDoc[]>()
      .exec();
    for (const session of sessions) await this.revokeSession(session, reason);
    if (sessions.length > 0) {
      await auditService.record({
        entityRef: userEntityRef(userId),
        action: 'sessionRevoked',
        changes: [{ field: 'reason', old: null, new: reason }],
      });
      await emit(PlatformEvents.AuthSessionRevoked, { userId, reason });
    }
    await offlineGrantService.revokeAllForUser(userId, reason);
  }

  async listSessions(ctx: AuthContext): Promise<SessionDto[]> {
    const sessions = await SessionModel.find({
      userId: new Types.ObjectId(ctx.userId),
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    })
      .sort({ lastUsedAt: -1 })
      .lean<SessionDoc[]>()
      .exec();
    return sessions.map((session) => ({
      id: String(session._id),
      userAgent: session.device.userAgent,
      ip: session.device.ip,
      createdAt: session.createdAt.toISOString(),
      lastUsedAt: session.lastUsedAt.toISOString(),
      current: String(session._id) === ctx.sessionId,
      // Sessions opened before the field existed were all password sign-ins.
      method: session.method ?? 'password',
    }));
  }

  /**
   * The person closing one of their own sessions on the Security page. A decision about that phone,
   * so the offline grant the session last issued or renewed is revoked too, as `user-revoked`, in
   * the same call (ADR-043, offline-mode design §3.8). Closing a session any other way — the
   * inactivity rule, `refresh-reuse`, a plain logout — leaves its grant alone.
   */
  async revokeOwnSession(ctx: AuthContext, sessionId: string): Promise<void> {
    const session = await SessionModel.findOne({
      _id: new Types.ObjectId(sessionId),
      userId: new Types.ObjectId(ctx.userId),
    })
      .lean<SessionDoc>()
      .exec();
    if (session === null) throw new NotFoundError();
    await this.revokeSession(session, 'user-revoked');
    await offlineGrantService.revokeForSession(ctx.userId, sessionId, 'user-revoked');
    await auditService.record({ entityRef: userEntityRef(ctx.userId), action: 'sessionRevoked' });
  }

  // ── Login pipeline ────────────────────────────────────────────────────────

  private async loginPolicy(): Promise<{
    maxAttempts: number;
    lockMinutes: number;
    totpEnforced: boolean;
  }> {
    const subject = { userId: null, branchId: null };
    return {
      maxAttempts: await settingsService.resolve<number>(SettingKeys.LockoutMaxAttempts, subject),
      lockMinutes: await settingsService.resolve<number>(SettingKeys.LockoutMinutes, subject),
      totpEnforced: await settingsService.resolve<boolean>(
        SettingKeys.TotpEnforcedForPrivileged,
        subject,
      ),
    };
  }

  async login(
    identifier: string,
    password: string,
  ): Promise<{ response: LoginResponse; tokens?: IssuedTokens }> {
    const policy = await this.loginPolicy();
    // Configurable identifier kinds (auth design 4.3): username / email / employee code.
    const user = await userService.findByIdentifier(identifier);

    if (user === null) {
      await auditService.record({
        entityRef: { moduleId: 'platform', entityType: 'user', entityId: identifier },
        action: 'loginFailed',
        actor: actorOf(null),
      });
      await emit(PlatformEvents.AuthLoginFailed, { email: identifier, reason: 'unknown-user' });
      // NAMED, BY THE OWNER'S DECISION, and the trade-off is written here rather than argued
      // again later. This used to answer exactly like a wrong password so that nobody could
      // discover which accounts exist by trying addresses at the login page. The owner weighed
      // that against staff who cannot tell whether they mistyped their address or their
      // password — «حدد الايميل لوحده والباسورد لوحده» — and chose to name it.
      //
      // What limits the abuse. When the owner decided, it was ten sign-in attempts per five minutes
      // per address, shared by a whole office. Now an address may FAIL to sign in
      // `AUTH_FAILED_LOGIN_LIMIT_PER_IP` times per five minutes (30 by default), and then every
      // sign-in from it is refused until the window ends (`failed-sign-ins.ts`); each identifier
      // tried is limited to ten attempts per five minutes (`auth.routes.ts`); and every attempt
      // leaves an audit row and an `AuthLoginFailed` event naming who sent it. The login page is
      // reachable from outside the company (ecms.egycash.com.eg), which is worth weighing when
      // this decision is revisited.
      throw new UnauthenticatedError(
        ErrorCodes.AUTH_IDENTIFIER_UNKNOWN,
        'No account matches that identifier',
      );
    }

    if (user.security.lockedUntil !== null && user.security.lockedUntil > new Date()) {
      throw new UnauthenticatedError(ErrorCodes.AUTH_ACCOUNT_LOCKED, 'Account temporarily locked');
    }
    // §15.3 — a never-activated account gets its own code (the web points at the setup link);
    // suspended/archived accounts keep the generic not-active answer.
    if (user.status === 'invited') {
      throw new UnauthenticatedError(
        ErrorCodes.AUTH_ACCOUNT_NOT_ACTIVATED,
        'Account has not been activated',
      );
    }
    if (user.status !== 'active') {
      throw new UnauthenticatedError(ErrorCodes.AUTH_ACCOUNT_NOT_ACTIVE, 'Account is not active');
    }
    // Active but credential cleared by an admin reset (§14.4) — a fresh link is on its way;
    // answer exactly like a wrong password so the reset state is never probeable.
    if (user.passwordHash === null) {
      await auditService.record({
        entityRef: userEntityRef(String(user._id)),
        action: 'loginFailed',
        actor: actorOf(user),
      });
      await emit(PlatformEvents.AuthLoginFailed, {
        userId: String(user._id),
        email: user.email,
        reason: 'no-credential',
      });
      throw new UnauthenticatedError(ErrorCodes.AUTH_INVALID_CREDENTIALS, 'Invalid credentials');
    }

    const passwordOk = await verifyPassword(user.passwordHash, password);
    if (!passwordOk) {
      const { locked } = await userService.recordFailedLogin(
        String(user._id),
        policy.maxAttempts,
        policy.lockMinutes,
      );
      await auditService.record({
        entityRef: userEntityRef(String(user._id)),
        action: locked ? 'lockout' : 'loginFailed',
        actor: actorOf(user),
      });
      await emit(PlatformEvents.AuthLoginFailed, {
        userId: String(user._id),
        email: user.email,
        reason: locked ? 'locked' : 'bad-password',
      });
      throw new UnauthenticatedError(ErrorCodes.AUTH_INVALID_CREDENTIALS, 'Invalid credentials');
    }

    await userService.resetLoginFailures(String(user._id));

    // 2FA step (Review R13): enrolled users always verify; privileged users MUST enroll.
    const effective = await rbacService.getEffectivePermissions(
      String(user._id),
      user.security.permissionVersion,
    );
    if (user.security.totp.enabled) {
      return {
        response: {
          totpRequired: true,
          challengeToken: this.signChallengeToken(String(user._id), 'totp-challenge'),
          enrollmentRequired: false,
        },
      };
    }
    // D6 admin force-on OR the R13 privileged policy: enrollment happens at login.
    if ((user.security.totp.required ?? false) || (policy.totpEnforced && effective.isPrivileged)) {
      return {
        response: {
          totpRequired: true,
          challengeToken: this.signChallengeToken(String(user._id), 'totp-enroll'),
          enrollmentRequired: true,
        },
      };
    }

    return this.completeLogin(user);
  }

  /**
   * A wrong password typed somewhere other than the sign-in page — a step-up (`step-up.ts`): before
   * adding a passkey (ADR-035 §5, `passkey-step-up`) or setting an offline PIN (offline-mode design
   * §3.11, `offline-pin-step-up`) — counted toward the account lockout like one typed there, so
   * that no screen behind the sign-in becomes a place to try passwords the lockout does not see.
   * Audited as `lockout` or `loginFailed` with its step, and emitted as `AuthLoginFailed` with the
   * reason `locked` or `<step>-bad-password`.
   */
  async countFailedPassword(user: UserDoc, step: string): Promise<void> {
    const policy = await this.loginPolicy();
    const { locked } = await userService.recordFailedLogin(
      String(user._id),
      policy.maxAttempts,
      policy.lockMinutes,
    );
    await auditService.record({
      entityRef: userEntityRef(String(user._id)),
      action: locked ? 'lockout' : 'loginFailed',
      changes: [{ field: 'step', old: null, new: step }],
      actor: actorOf(user),
    });
    await emit(PlatformEvents.AuthLoginFailed, {
      userId: String(user._id),
      email: user.email,
      reason: locked ? 'locked' : `${step}-bad-password`,
    });
  }

  /**
   * The signed-in person proves it is them again — the current password, and the TOTP code where
   * the account has one (`step-up.ts`, which says what is checked and counted, in its order) —
   * before a change a live session alone must not make: adding a passkey, or setting an offline PIN.
   * Answers the account as read for it, and the receipt the offline grant service asks for.
   */
  async stepUp(
    ctx: AuthContext,
    proof: StepUpProof,
    step: StepUpStep,
  ): Promise<{ user: UserDoc; receipt: SteppedUp }> {
    const user = await userService.getById(ctx.userId);
    const receipt = await proveItIsThem(user, proof, step, (failed, failedStep) =>
      this.countFailedPassword(failed, failedStep),
    );
    return { user, receipt };
  }

  /**
   * The session at the end of a verified passkey sign-in (ADR-035). Every gate was checked by the
   * passkey service; the passkey is the second factor, so no TOTP step (owner decision, §2).
   */
  async completePasskeyLogin(
    user: UserDoc,
    passkeyId: string,
  ): Promise<{ response: LoginResponse; tokens: IssuedTokens }> {
    // A successful sign-in clears the failed-password count, as the password path does. Without
    // it a person who signs in only with a passkey kept every mistyped password, and the count
    // (which has no time window) eventually locked the account — passkey included. Only the
    // count: the lock was checked on the account as read before the signature, and a lock armed
    // since then by a concurrent wrong password must stand (`clearFailedLogins`).
    await userService.clearFailedLogins(String(user._id));
    return this.completeLogin(user, 'passkey', [
      { field: 'method', old: null, new: 'passkey' },
      { field: 'passkeyId', old: null, new: passkeyId },
    ]);
  }

  private async completeLogin(
    user: UserDoc,
    method: SessionMethod = 'password',
    changes?: { field: string; old: unknown; new: unknown }[],
  ): Promise<{ response: LoginResponse; tokens: IssuedTokens }> {
    const { accessToken, refreshToken, refreshExpiresAt, sessionId, idleMinutes } =
      await this.createSession(user, method);
    await userService.recordLogin(String(user._id)); // §16.5 — Last Login on the panel
    await auditService.record({
      entityRef: userEntityRef(String(user._id)),
      action: 'login',
      ...(changes === undefined ? {} : { changes }),
      actor: actorOf(user),
    });
    await emit(PlatformEvents.AuthLoggedIn, {
      userId: String(user._id),
      email: user.email,
      sessionId,
    });
    const me = await this.buildMe(user);
    return {
      response: {
        totpRequired: false,
        accessToken,
        me,
        mustChangePassword: user.security.mustChangePassword ?? false,
        idleMinutes,
      },
      tokens: { accessToken, refreshToken, refreshExpiresAt },
    };
  }

  // ── TOTP (Review R13) ─────────────────────────────────────────────────────

  private pendingTotpKey(userId: string): string {
    return `totp:pending:${userId}`;
  }

  /** Start enrollment — authenticated user, or enrollment challenge from login. */
  async startTotpEnrollment(userId: string): Promise<TotpEnrollmentDto> {
    const user = await userService.getById(userId);
    if (user.security.totp.enabled) {
      throw new BusinessRuleError('TOTP is already enabled', ErrorCodes.AUTH_TOTP_ALREADY_ENABLED);
    }
    const secret = authenticator.generateSecret();
    // Sealed in the cache too (DB-4), and refused when the store has no usable key: an enrolment
    // whose secret could not be stored is not started. The answer below is the one deliberate
    // plaintext exit — the enrolling person's authenticator app needs it.
    await getCache().set(
      this.pendingTotpKey(userId),
      await sealPendingTotpSecret(userId, secret),
      PENDING_TOTP_TTL_SECONDS,
    );
    return {
      secret,
      otpauthUrl: authenticator.keyuri(user.email ?? user.username ?? String(user._id), 'ECMS', secret),
    };
  }

  async startTotpEnrollmentWithChallenge(challengeToken: string): Promise<TotpEnrollmentDto> {
    const claims = this.verifyChallengeToken(challengeToken);
    if (claims.typ !== 'totp-enroll') {
      throw new UnauthenticatedError(ErrorCodes.AUTH_TOKEN_INVALID, 'Wrong challenge type');
    }
    return this.startTotpEnrollment(claims.sub);
  }

  private async enableTotp(userId: string, code: string): Promise<TotpEnabledDto> {
    const pending = await getCache().get(this.pendingTotpKey(userId));
    if (pending === null) {
      throw new BusinessRuleError('No pending TOTP enrollment', ErrorCodes.AUTH_TOTP_INVALID);
    }
    // Sealed, or the plaintext a release before wrote during the deploy overlap.
    const secret = await openPendingTotpSecret(userId, pending);
    if (!authenticator.verify({ token: code, secret })) {
      throw new UnauthenticatedError(ErrorCodes.AUTH_TOTP_INVALID, 'Invalid TOTP code');
    }
    const backupCodes = Array.from({ length: 10 }, () => randomBackupCode());
    await userService.setTotp(userId, {
      enabled: true,
      secret,
      backupCodeHashes: backupCodes.map((c) => sha256(c)),
    });
    await getCache().del(this.pendingTotpKey(userId));
    await getCache().del(userSnapshotKey(userId));
    return { enabled: true, backupCodes };
  }

  /** Enrollment confirmation for an authenticated user. */
  async verifyTotpEnrollment(userId: string, code: string): Promise<TotpEnabledDto> {
    return this.enableTotp(userId, code);
  }

  /** Second login step: verify a TOTP code (or backup code), then issue tokens. */
  async completeTotpChallenge(
    challengeToken: string,
    code: string,
  ): Promise<{ response: LoginResponse; tokens: IssuedTokens; backupCodes?: string[] }> {
    const claims = this.verifyChallengeToken(challengeToken);
    const user = await userService.getById(claims.sub);
    if (user.status !== 'active') {
      throw new UnauthenticatedError(ErrorCodes.AUTH_ACCOUNT_NOT_ACTIVE, 'Account is not active');
    }

    if (claims.typ === 'totp-enroll') {
      const enabled = await this.enableTotp(claims.sub, code);
      const completed = await this.completeLogin(await userService.getById(claims.sub));
      return { ...completed, backupCodes: enabled.backupCodes };
    }

    // Keyed on `enabled` alone: an enabled account whose secret is missing still takes its backup
    // codes, and its six-digit code is a server error (`totpSecretOf`), not "TOTP is not enabled".
    if (!user.security.totp.enabled) {
      throw new BusinessRuleError('TOTP is not enabled', ErrorCodes.AUTH_TOTP_INVALID);
    }
    const isTotpCode = /^\d{6}$/.test(code);
    // The secret is opened for a six-digit code only. A backup code never touches the store, so it
    // stays a way in even when a key is stranded.
    const valid = isTotpCode
      ? authenticator.verify({ token: code, secret: await totpSecretOf(user) })
      : await userService.consumeBackupCode(claims.sub, sha256(code.toUpperCase()));
    if (!valid) {
      await auditService.record({
        entityRef: userEntityRef(claims.sub),
        action: 'loginFailed',
        changes: [{ field: 'step', old: null, new: 'totp' }],
      });
      throw new UnauthenticatedError(ErrorCodes.AUTH_TOTP_INVALID, 'Invalid TOTP code');
    }
    return this.completeLogin(user);
  }

  /** Disabling requires a valid current code; privileged users cannot disable while enforced. */
  async disableTotp(ctx: AuthContext, code: string): Promise<void> {
    const policy = await this.loginPolicy();
    if (policy.totpEnforced && ctx.isPrivileged) {
      throw new BusinessRuleError('TOTP is enforced for privileged accounts (Review R13)');
    }
    const user = await userService.getById(ctx.userId);
    if (!user.security.totp.enabled) {
      throw new BusinessRuleError('TOTP is not enabled', ErrorCodes.AUTH_TOTP_INVALID);
    }
    // A malformed code is refused before anything is opened.
    if (
      !/^\d{6}$/.test(code) ||
      !authenticator.verify({ token: code, secret: await totpSecretOf(user) })
    ) {
      throw new UnauthenticatedError(ErrorCodes.AUTH_TOTP_INVALID, 'Invalid TOTP code');
    }
    await userService.setTotp(ctx.userId, { enabled: false, secret: null, backupCodeHashes: [] });
    await getCache().del(userSnapshotKey(ctx.userId));
  }

  // ── Refresh rotation with reuse detection (ADR-006) ───────────────────────

  /**
   * Send a one-time code to the mobile an external subject is already on file with (P-HR-APP §4).
   *
   * ANSWERS THE SAME THING EVERY TIME. Whether the two identifiers matched nobody, matched
   * somebody with no portal, or matched somebody whose application was refused, the caller is told
   * a code is on its way if that matched an account. Anything else makes this endpoint a way to
   * ask the company whether a given national ID belongs to a person who applied here — so the
   * work below is deliberately arranged to produce one shape on every path.
   */
  async startPortalChallenge(
    subjectType: string,
    identifier: string,
    phone: string,
  ): Promise<{ accepted: true; retryAfterSeconds: number }> {
    const now = new Date();
    const user = await resolvePortalIdentity(subjectType, { identifier, phone });
    if (user === null) {
      // Nothing to do, and nothing to say about it. The cooldown reported here is the standing
      // one, so a caller cannot tell an unknown identifier from one that is simply rate-limited.
      return { accepted: true, retryAfterSeconds: 0 };
    }
    const state = this.portalChallengeOf(user);
    const wait = resendWaitSeconds(state, now);
    if (!maySend(state, now)) return { accepted: true, retryAfterSeconds: wait };

    const code = this.generatePortalCode();
    const expiresAt = new Date(now.getTime() + PORTAL_CHALLENGE_TTL_MINUTES * 60_000);
    await this.savePortalChallenge(String(user._id), afterIssue(sha256(code), expiresAt, now));
    // The code goes to the number ON FILE, never to one supplied with the request — otherwise the
    // second factor would be something the caller chose, which is not a second factor at all.
    // SMS, WhatsApp or both, as «الرسائل التلقائية» says (platform/messaging).
    const sent = await sendTextMessage(user.phone ?? '', {
      whatsapp: portalChallengeMessage(code),
      sms: portalChallengeSms(code),
    });
    if (!sent.ok) logger.warn({ userId: String(user._id) }, 'portal challenge delivery failed');
    await auditService.record({
      entityRef: { moduleId: 'platform', entityType: 'user', entityId: String(user._id) },
      action: 'update',
      changes: [{ field: 'portalChallenge', old: null, new: 'issued' }],
    });
    return { accepted: true, retryAfterSeconds: PORTAL_CHALLENGE_RESEND_COOLDOWN_SECONDS };
  }

  /**
   * Trade a correct code for a session.
   *
   * Every refusal is the same refusal to the caller — wrong code, expired code, spent attempts and
   * unknown identifier are one message — while the audit trail keeps them apart, because somebody
   * reading it later should be able to tell a person who was slow from a person who was guessing.
   */
  async completePortalChallenge(
    subjectType: string,
    identifier: string,
    phone: string,
    code: string,
  ): Promise<{ response: LoginResponse; tokens: IssuedTokens }> {
    const now = new Date();
    const refused = (): never => {
      throw new UnauthenticatedError(ErrorCodes.AUTH_INVALID_CREDENTIALS, 'Invalid code');
    };
    const user = await resolvePortalIdentity(subjectType, { identifier, phone });
    if (user === null) return refused();

    const state = this.portalChallengeOf(user);
    const problem = verifyProblem(state, sha256(code), now);
    if (problem !== null) {
      // A miss costs an attempt; the other refusals cost nothing, because there is nothing left to
      // protect — an expired or already-burned code cannot be guessed at.
      if (problem === 'mismatch') {
        await this.savePortalChallenge(String(user._id), afterFailedAttempt(state));
      }
      await auditService.record({
        entityRef: { moduleId: 'platform', entityType: 'user', entityId: String(user._id) },
        action: 'loginFailed',
        changes: [{ field: 'portalChallenge', old: null, new: problem }],
      });
      return refused();
    }

    await this.savePortalChallenge(String(user._id), afterSuccess(state));
    const { accessToken, refreshToken, refreshExpiresAt, idleMinutes } = await this.createSession(
      user,
      'portalChallenge',
    );
    await auditService.record({
      entityRef: { moduleId: 'platform', entityType: 'user', entityId: String(user._id) },
      action: 'login',
      changes: [{ field: 'method', old: null, new: 'portalChallenge' }],
    });
    return {
      response: {
        // The code IS the second factor, so TOTP never enters this path — and a candidate has no
        // password, so there is nothing for them to be made to change.
        totpRequired: false,
        accessToken,
        me: await this.buildMe(user),
        mustChangePassword: false,
        idleMinutes,
      },
      tokens: { accessToken, refreshToken, refreshExpiresAt },
    };
  }

  /** One-time portal code — a dedicated seam so tests can capture the delivered secret. */
  generatePortalCode(): string {
    return randomNumericCode(PORTAL_CHALLENGE_CODE_LENGTH);
  }

  private portalChallengeOf(user: UserDoc): PortalChallengeState {
    const stored = user.portalChallenge ?? null;
    if (stored === null) return EMPTY_PORTAL_CHALLENGE;
    return {
      codeHash: stored.codeHash ?? null,
      expiresAt: stored.expiresAt ?? null,
      sentAt: stored.sentAt ?? null,
      attempts: stored.attempts ?? 0,
    };
  }

  private async savePortalChallenge(userId: string, state: PortalChallengeState): Promise<void> {
    await userService.setPortalChallenge(userId, state);
  }

  /**
   * Renew a session from its refresh cookie.
   *
   * `presence` says whether a person asked for it (the browser's activity renewal, «stay signed
   * in», a page load) or a request did (a background poll that met an expired access token). Both
   * exchange the token and tell the browser the window. Only a person moves `lastUsedAt`, the clock
   * the inactivity rule reads (`RefreshSessionSchema`, ADR-039).
   *
   * `attempt` is its own: above one, another renewal exchanged the token while this one was being
   * answered.
   */
  async refresh(
    presentedToken: string,
    { presence = true, attempt = 1 }: { presence?: boolean; attempt?: number } = {},
  ): Promise<IssuedTokens & { idleMinutes: number }> {
    const presentedHash = sha256(presentedToken);
    const now = new Date();

    const session = await SessionModel.findOne({
      $or: [{ currentTokenHash: presentedHash }, { usedTokenHashes: presentedHash }],
    })
      .lean<SessionDoc>()
      .exec();
    if (session === null) {
      throw new UnauthenticatedError(ErrorCodes.AUTH_TOKEN_INVALID, 'Refresh token invalid');
    }

    // A used token proves theft or replay, except the last one: its browser may have lost the answer
    // (`refresh-rotation.ts`).
    const standing = standingOf(session, presentedHash);
    if (standing === 'reused') await this.closeForReuse(session, presentedHash);
    if (standing === 'reused' || session.revokedAt !== null) {
      throw new UnauthenticatedError(ErrorCodes.AUTH_SESSION_REVOKED, 'Session revoked');
    }
    if (session.expiresAt <= now) {
      throw new UnauthenticatedError(ErrorCodes.AUTH_TOKEN_EXPIRED, 'Session expired');
    }

    // NOBODY HAS TOUCHED THIS SESSION FOR `auth.session.idleMinutes` — close it.
    //
    // `lastUsedAt` is written by this very method, and the web app renews on a cadence well
    // inside the window WHILE SOMEBODY IS THERE and stops the moment they are not. So a stale
    // timestamp is an unattended screen, which is the thing being protected against: the laptop
    // left open on a desk, not the person who is still typing.
    //
    // It is a REVOCATION, not a refusal. The presented token is otherwise perfectly valid, so
    // leaving the session alive would let anyone holding that cookie carry on as if the window
    // had never passed — which is the whole control. A separate reason and error code, because
    // «you stepped away» and «your session was taken over» are different things to be told.
    //
    // WHICH WINDOW. The setting can change while a screen is open, and a screen learns the new
    // number only at its next renewal. Until then it counts down to the number it was last told
    // (`idleMinutesTold`), and that is the number this renewal is judged by when it is the longer
    // one. Judged by a lowered setting instead, a person away for less than the window on their
    // screen would come back to a session already closed, with no warning, and lose what they had
    // typed. A raised setting applies at once: it can only keep a session open longer.
    //
    // WHICH WINDOW TO TELL. A person's renewal moves `lastUsedAt` and tells the CURRENT setting, so
    // the clock and the countdown restart together on the same number. A request's renewal does
    // not move the clock, so it must not shorten the countdown either: it tells the window it was
    // judged by. Otherwise a badge poll on an idle screen would bring a lowered value in early,
    // against the old clock, and the screen would expire on its next tick without the warning
    // (ADR-039).
    const idleMinutes = await this.idleMinutes();
    const judgedBy = Math.max(idleMinutes, session.idleMinutesTold ?? idleMinutes);
    const tellMinutes = presence ? idleMinutes : judgedBy;
    const idleMs = judgedBy * 60_000;
    if (idleMs > 0 && now.getTime() - session.lastUsedAt.getTime() > idleMs) {
      await this.revokeSession(session, 'idle-timeout');
      await auditService.record({
        entityRef: userEntityRef(String(session.userId)),
        action: 'sessionRevoked',
        changes: [{ field: 'reason', old: null, new: 'idle-timeout' }],
      });
      throw new UnauthenticatedError(
        ErrorCodes.AUTH_SESSION_IDLE,
        'Session closed after a period of inactivity',
      );
    }

    const user = await userService.getById(String(session.userId));
    if (user.status !== 'active') {
      await this.revokeSession(session, 'user-not-active');
      throw new UnauthenticatedError(ErrorCodes.AUTH_ACCOUNT_NOT_ACTIVE, 'Account is not active');
    }

    // At most 60 renewals per SESSION per five minutes. Counted here, by the session's id, because
    // the cookie changes, so a limit keyed on the cookie would never see the same session twice. An
    // open tab renews every few minutes, so only a runaway client comes near this; it gets a 429
    // and the session stays as it is. Only renewals that would succeed count: the reuse check above
    // must answer every replay, however busy the session is.
    const renewals = await consumeRateLimit(SESSION_RENEWAL_LIMIT, String(session._id));
    if (!renewals.allowed) throw new RateLimitedError(renewals.retryAfter);

    // Exchange the token, unless it is too young to be (`refresh-rotation.ts`); sliding expiry
    // either way. `lastUsedAt` moves only for a person (see the method's comment): a poll renewing
    // the token must not reset the inactivity clock of a screen nobody is at.
    const kept = keepsItsToken(session, standing, { now, lostRace: attempt > 1 });
    const refreshToken = kept ? presentedToken : randomToken();
    const refreshExpiresAt = new Date(now.getTime() + env.REFRESH_TTL_DAYS * 86_400_000);
    const renewed = await SessionModel.updateOne(
      { _id: session._id, currentTokenHash: session.currentTokenHash, revokedAt: null },
      {
        $set: {
          ...(kept ? {} : exchanged(session, presentedHash, sha256(refreshToken), now)),
          ...(presence ? { lastUsedAt: now } : {}),
          expiresAt: refreshExpiresAt,
          idleMinutesTold: tellMinutes,
        },
      },
    ).exec();
    if (renewed.matchedCount === 0) {
      // Another renewal exchanged the token, or something closed the session, since it was read.
      // Judged again as it is now: the loser of two renewals at once holds the previous token.
      if (attempt < 3) return this.refresh(presentedToken, { presence, attempt: attempt + 1 });
      throw new UnauthenticatedError(ErrorCodes.AUTH_SESSION_REVOKED, 'Session revoked');
    }

    // At most ten exchanges in ten minutes of the previous token, which is exchanged however young
    // the current one is. Twenty in a burst would push the owner's token off the bounded list of
    // used ones, and a copy would keep the session with nobody told. One more closes the session: a
    // 429 would let a copy use up the turns of an owner who holds the same token.
    if (standing === 'previous' && !kept) {
      // The only trace of a copy that is used once, and the count of the phones this takes back.
      logger.info(
        {
          sessionId: String(session._id),
          secondsSinceRotation:
            session.rotatedAt && Math.round((now.getTime() - session.rotatedAt.getTime()) / 1000),
        },
        'refresh: the previous token was taken',
      );
      const returns = await consumeRateLimit(PREVIOUS_TOKEN_LIMIT, String(session._id));
      if (!returns.allowed) {
        await this.closeForReuse(session, presentedHash);
        throw new UnauthenticatedError(ErrorCodes.AUTH_SESSION_REVOKED, 'Session revoked');
      }
    }

    const accessToken = this.signAccessToken(
      String(user._id),
      String(session._id),
      user.security.permissionVersion,
    );
    return { accessToken, refreshToken, refreshExpiresAt, idleMinutes: tellMinutes };
  }

  /**
   * A token that was given up long ago is back, or the previous one is back too often: a copy is in
   * use. The session closes if it is still open, and it is reported once — the audit row, the event
   * and the SECURITY log line, which raise an alert. Once, because a browser that keeps a dead
   * cookie sends it at every page load, and used to raise an alert each time, for days. Also when
   * the session was closed already: a thief who signs out when done must not go unreported.
   */
  private async closeForReuse(session: SessionDoc, presentedHash: string): Promise<void> {
    // The denylist first: if it fails, the session is still open and the next replay does it all.
    await this.denylistSession(String(session._id));
    const closed = await SessionModel.updateOne(
      { _id: session._id, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: 'refresh-reuse' } },
    ).exec();
    // Of several replays, only the one that closed the session reports it, or the first to come after
    // something else did. That reason stays: the offline grants are judged by it.
    if (closed.modifiedCount === 0) {
      const claimed = await SessionModel.updateOne(
        { _id: session._id, revokedReason: { $ne: 'refresh-reuse' }, reuseReportedAt: null },
        { $set: { reuseReportedAt: new Date() } },
      ).exec();
      if (claimed.modifiedCount === 0) return;
    }

    const requestActor = actorOf(null);
    const userId = String(session.userId);
    await auditService.record({
      entityRef: userEntityRef(userId),
      action: 'refreshReuse',
      actor: { userId, ip: requestActor.ip, userAgent: requestActor.userAgent },
    });
    await emit(PlatformEvents.AuthRefreshReuseDetected, { userId, sessionId: String(session._id) });
    logger.warn(
      {
        sessionId: String(session._id),
        // How far behind the current token the copy is: one jar that lost cookies is a few behind,
        // two devices on one session drift apart.
        tokensBehind:
          session.usedTokenHashes.length - session.usedTokenHashes.indexOf(presentedHash),
      },
      'SECURITY: refresh token reuse detected',
    );
  }

  /**
   * The inactivity window in minutes (`auth.session.idleMinutes`, «الدخول وكلمات المرور» on the
   * settings page), for the server to enforce and the browser to count down to.
   *
   * Asked of the settings service on every sign-in and renewal rather than held. Saving the
   * setting clears its cache entry, so the next sign-in or renewal anywhere reads the new value,
   * with no deploy and no new bundle. One organization-wide value: the subject carries no user or
   * branch.
   */
  async idleMinutes(): Promise<number> {
    return settingsService.resolve<number>(SettingKeys.SessionIdleMinutes, {
      userId: null,
      branchId: null,
    });
  }

  async logout(ctx: AuthContext): Promise<void> {
    const session = await SessionModel.findOne({ _id: new Types.ObjectId(ctx.sessionId) })
      .lean<SessionDoc>()
      .exec();
    if (session !== null) await this.revokeSession(session, 'logout');
    await auditService.record({ entityRef: userEntityRef(ctx.userId), action: 'logout' });
  }

  // ── Passwords ─────────────────────────────────────────────────────────────

  async changePassword(
    ctx: AuthContext,
    currentPassword: string,
    newPassword: string,
  ): Promise<void> {
    const user = await userService.getById(ctx.userId);
    if (user.passwordHash === null || !(await verifyPassword(user.passwordHash, currentPassword))) {
      throw new UnauthenticatedError(
        ErrorCodes.AUTH_INVALID_CREDENTIALS,
        'Current password is wrong',
      );
    }
    await userService.setPassword(ctx.userId, newPassword, 'passwordChanged');
    // Kill every other device; the current session stays.
    const sessions = await SessionModel.find({
      userId: new Types.ObjectId(ctx.userId),
      revokedAt: null,
      _id: { $ne: new Types.ObjectId(ctx.sessionId) },
    })
      .lean<SessionDoc[]>()
      .exec();
    for (const session of sessions) await this.revokeSession(session, 'password-changed');
    // And every offline grant but this phone's (ADR-043, offline-mode design §3.8): a change made
    // on another device reaches every phone holding a copy, while the one that changed it keeps
    // its own.
    await offlineGrantService.revokeAllExceptSession(ctx.userId, ctx.sessionId, 'password-changed');
  }

  // ── Request identity (used by the authenticate middleware) ───────────────

  private async userSnapshot(userId: string): Promise<UserSnapshot> {
    const cache = getCache();
    const key = userSnapshotKey(userId);
    const cached = await cache.get(key);
    if (cached !== null) return JSON.parse(cached) as UserSnapshot;
    const user = await userService.getById(userId);
    const org = user.organization;
    // One directory read per TTL, not one per audited write. Never fatal: a caller who cannot be
    // named can still act, and the row keeps their id.
    const profile = await directoryProfileService.get(userId).catch(() => null);
    const snapshot: UserSnapshot = {
      status: user.status,
      permissionVersion: user.security.permissionVersion,
      mustChangePassword: user.security.mustChangePassword ?? false,
      branchId: org.branchId === null ? null : String(org.branchId),
      departmentId: org.departmentId === null ? null : String(org.departmentId),
      sectionId: org.sectionId === null ? null : String(org.sectionId),
      locale: user.locale,
      totpEnabled: user.security.totp.enabled,
      external: externalOf(user),
      identity:
        profile === null
          ? null
          : {
              displayName: profile.displayName,
              jobTitle: profile.jobTitle,
              avatarFileId: profile.avatarFileId,
            },
    };
    await cache.set(key, JSON.stringify(snapshot), USER_SNAPSHOT_TTL_SECONDS);
    return snapshot;
  }

  async buildAuthContext(accessToken: string): Promise<AuthContext> {
    const claims = this.verifyAccessToken(accessToken);
    if (await this.isSessionDenylisted(claims.sid)) {
      throw new UnauthenticatedError(ErrorCodes.AUTH_SESSION_REVOKED, 'Session revoked');
    }
    let snapshot: UserSnapshot;
    try {
      snapshot = await this.userSnapshot(claims.sub);
    } catch (error) {
      // Only an account that is not there makes the token invalid. A database that did not answer
      // says nothing about the user: answering 401 then (2026-11-25, while the primary was
      // unreachable) sent every open tab to refresh at once, the parallel rotations read as token
      // reuse, and thirteen sessions were revoked. The error goes on as the error it is.
      if (error instanceof NotFoundError) {
        throw new UnauthenticatedError(ErrorCodes.AUTH_TOKEN_INVALID, 'User no longer exists');
      }
      throw error;
    }
    if (snapshot.status !== 'active') {
      throw new UnauthenticatedError(ErrorCodes.AUTH_ACCOUNT_NOT_ACTIVE, 'Account is not active');
    }
    // Permissions are resolved against the CURRENT version — role changes take
    // effect within the snapshot TTL, not the token lifetime.
    const effective = await rbacService.getEffectivePermissions(
      claims.sub,
      snapshot.permissionVersion,
    );
    return {
      userId: claims.sub,
      sessionId: claims.sid,
      branchId: snapshot.branchId,
      departmentId: snapshot.departmentId,
      sectionId: snapshot.sectionId,
      locale: snapshot.locale,
      permissions: effective.permissions,
      // A snapshot cached before `reach` existed carries none; treated as "home unit only".
      reach: effective.reach,
      keyReach: effective.keyReach,
      permissionVersion: snapshot.permissionVersion,
      isPrivileged: effective.isPrivileged,
      identity: snapshot.identity,
      external: snapshot.external,
    };
  }

  async buildMe(user: UserDoc): Promise<MeDto> {
    const effective = await rbacService.getEffectivePermissions(
      String(user._id),
      user.security.permissionVersion,
    );
    const flags = await settingsService.getFlagsFor({
      userId: String(user._id),
      branchId: user.organization.branchId === null ? null : String(user.organization.branchId),
    });
    return {
      id: String(user._id),
      email: user.email,
      username: user.username,
      mustChangePassword: user.security.mustChangePassword ?? false,
      name: { firstName: user.profile.firstName, lastName: user.profile.lastName },
      locale: user.locale,
      // Accounts predating each preference have no stored value; the defaults answer for them.
      // `system` is handed back unresolved on purpose — only the browser knows the device's
      // colour scheme, so the server stores the intention and lets the client answer it.
      // `digits`: an account that never chose reads Latin — the owner's default for everyone.
      navLayout: user.preferences?.navLayout ?? 'launchpad',
      theme: user.preferences?.theme ?? 'system',
      digits: user.preferences?.digits ?? 'latn',
      branchId: user.organization.branchId === null ? null : String(user.organization.branchId),
      branchIds: touchedBranches(effective.reach),
      employeeId: user.employeeId === null ? null : String(user.employeeId),
      permissions: effective.permissions,
      isPrivileged: effective.isPrivileged,
      flags,
      totpEnabled: user.security.totp.enabled,
      external: await this.externalIdentity(user),
      // Whether offline use may be offered to this account (ADR-043, offline-mode design §3.2):
      // the switch on for it (on, or off with the account a pilot, OM10), an employee behind it,
      // and no external identity. Always filled; the phone shapes the offer, and the server
      // enforces it again at issue and at every contact.
      offlineEnabled: await offlineGrantService.offeredTo(user),
    };
  }

  /** The external subject with its display name resolved through the module that owns it. */
  private async externalIdentity(user: UserDoc): Promise<MeDto['external']> {
    const subject = externalOf(user);
    if (subject === null) return null;
    const label = await resolveExternalSubjectLabel(subject).catch(() => null);
    return { ...subject, label };
  }

  async me(ctx: AuthContext): Promise<MeDto> {
    return this.buildMe(await userService.getById(ctx.userId));
  }

  /** Self-service presentation preferences; returns the whole `me` so the client stays in step. */
  async updateMyPreferences(ctx: AuthContext, input: UpdateMyPreferences): Promise<MeDto> {
    return this.buildMe(await userService.updateMyPreferences(ctx.userId, input));
  }

  /** First-login gate probe (design 4.2) — reads the cached snapshot the request already warmed. */
  async passwordGateActive(userId: string): Promise<boolean> {
    const snapshot = await this.userSnapshot(userId);
    return snapshot.mustChangePassword;
  }
}

export const authService = new AuthService();

/**
 * In-process reactions: suspend/archive revokes sessions and drops caches; suspend, archive,
 * reactivation and delete remove the account's passkeys (ADR-035 §8) — a rehire or a reactivation
 * starts with none, rather than finding a key made under the old employment still working.
 */
export const registerAuthEventHandlers = (): void => {
  subscribe(
    PlatformEvents.UserStatusChanged,
    'auth.session-revocation',
    async (envelope: EventEnvelope) => {
      const payload = envelope.payload as { userId: string; status: string };
      await getCache().del(userSnapshotKey(payload.userId));
      if (payload.status === 'suspended' || payload.status === 'archived') {
        await authService.revokeAllSessionsForUser(payload.userId, `user-${payload.status}`);
      }
    },
  );
  // Its own handler, so a failure revoking sessions (a Redis hiccup, an audit write) cannot leave
  // the passkeys behind. And on REACTIVATION as well as on the way out: these handlers run in
  // process and only log a failure, so the reactivation is the second chance that makes «a
  // reactivated account starts with none» hold even when the removal at suspension did not run.
  // (The only other way an account becomes active is its first activation, which has none.)
  subscribe(
    PlatformEvents.UserStatusChanged,
    'auth.passkey-removal',
    async (envelope: EventEnvelope) => {
      const payload = envelope.payload as { userId: string; status: string };
      if (['suspended', 'archived', 'active'].includes(payload.status)) {
        await passkeyStore.removeAllForUser(payload.userId, `user-${payload.status}`);
      }
    },
  );
  subscribe(PlatformEvents.UserDeleted, 'auth.passkey-removal', async (envelope: EventEnvelope) => {
    const payload = envelope.payload as { userId: string };
    await passkeyStore.removeAllForUser(payload.userId, 'user-deleted');
  });
};
