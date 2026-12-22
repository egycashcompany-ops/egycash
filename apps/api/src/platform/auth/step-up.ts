// The step-up: a signed-in person proves it is them again before a change that a live session
// alone must not be able to make (ADR-035 §5, offline-mode design §3.3, §3.11).
//
// Two callers, one proof:
// - adding a passkey (`passkeyService.registrationOptions`, step `passkey-step-up`);
// - turning offline use on with a PIN (`POST /auth/offline/grants` with `unlockMethod: 'pin'`, step
//   `offline-pin-step-up`). Otherwise anyone holding an unattended phone with a live session could
//   set a PIN of their own on its owner's copy.
//
// The proof, in this order, exactly as the passkey registration has always asked for it:
// 1. a locked account is refused (`AUTH_ACCOUNT_LOCKED`) and nothing is checked or counted, so this
//    screen does not go on checking passwords the sign-in page has stopped checking;
// 2. a wrong password is refused (`AUTH_INVALID_CREDENTIALS`) and counted toward the account lockout
//    exactly as at the sign-in page (`countFailedPassword`, audited with the caller's step), so no
//    screen behind the sign-in becomes a place to try passwords the lockout does not see. An account
//    whose password an administrator cleared is refused the same way and counts nothing;
// 3. for an account with TOTP, the code is checked under the sign-in's own per-account bucket
//    (`/totp/challenge`'s, ten per five minutes, `RATE_LIMITED` past it), and a missing, malformed
//    or wrong one is refused (`AUTH_TOTP_INVALID`) with a `loginFailed` row naming `<step>-totp`.
//    The sealed secret (DB-4) is opened for a well-formed code only, after the password and the
//    limiter (ADR-034 §3: nothing is opened for a caller about to be refused). "An account with
//    TOTP" is `enabled`, not "has a secret": an enabled account whose secret is missing or will not
//    open is a server error (`INTERNAL`, no row, nothing counted) — never a step-up on the password
//    alone.
//
// It reads no setting: the passkey switch (ADR-036) is the passkey registration's own check, made
// before it calls here, and the PIN path must work with passkeys switched off (§3.13). A successful
// step-up clears no failed-password count, as before.
import { authenticator } from 'otplib';
import { ErrorCodes } from '@ecms/contracts';
import { consumeRateLimit, hashedKey } from '../../infrastructure/redis/rate-limiter';
import { RateLimitedError, UnauthenticatedError } from '../../shared/errors';
import { verifyPassword } from '../../shared/utils/passwords';
import { auditService } from '../audit';
import type { UserDoc } from '../users';
import { totpSecretOf } from '../users/totp-secret';

/**
 * Wrong TOTP codes at a step-up share the sign-in's per-account bucket (`/totp/challenge`, keyed
 * `account:<id>` in `auth.routes.ts`): the same name and the same key, so the codes guessed here
 * and there are counted together, ten per account per five minutes, whatever access token asks.
 */
export const TOTP_GUESS_LIMIT = { name: 'auth-totp', windowSeconds: 300, max: 10 };

/** What the person types to prove it is them: the current password, and the TOTP code if any. */
export interface StepUpProof {
  password: string;
  totpCode?: string | undefined;
}

/** The screen asking, as recorded in the audit trail and the `AuthLoginFailed` reason. */
export type StepUpStep = 'passkey-step-up' | 'offline-pin-step-up';

declare const brand: unique symbol;

/**
 * Proof that `userId` passed the step-up for `step` in this request. Minted only by
 * `proveItIsThem`, so a caller that skipped the step-up has none to hand on: the offline grant
 * service refuses a PIN issue without one.
 */
export interface SteppedUp {
  readonly userId: string;
  readonly step: StepUpStep;
  readonly [brand]: 'SteppedUp';
}

const userRef = (userId: string) => ({
  moduleId: 'platform',
  entityType: 'user',
  entityId: userId,
});

/**
 * The step-up itself, for an account already read. `countFailedPassword` is the auth service's own
 * (`authService.stepUp` passes it), so the lockout policy stays in one place.
 */
export const proveItIsThem = async (
  user: UserDoc,
  proof: StepUpProof,
  step: StepUpStep,
  countFailedPassword: (user: UserDoc, step: StepUpStep) => Promise<void>,
): Promise<SteppedUp> => {
  const userId = String(user._id);
  // A locked account is locked here too: otherwise, once the lockout tripped, this screen would go
  // on checking passwords that the sign-in page has stopped checking.
  if (user.security.lockedUntil !== null && user.security.lockedUntil > new Date()) {
    throw new UnauthenticatedError(ErrorCodes.AUTH_ACCOUNT_LOCKED, 'Account temporarily locked');
  }
  if (user.passwordHash === null || !(await verifyPassword(user.passwordHash, proof.password))) {
    if (user.passwordHash !== null) await countFailedPassword(user, step);
    throw new UnauthenticatedError(
      ErrorCodes.AUTH_INVALID_CREDENTIALS,
      'Current password is wrong',
    );
  }
  if (user.security.totp.enabled) {
    // Ten codes per account per five minutes, in the same bucket as the sign-in's TOTP step —
    // keyed on the account, not the access token, which every renewal replaces.
    const guess = await consumeRateLimit(TOTP_GUESS_LIMIT, hashedKey(`account:${userId}`));
    if (!guess.allowed) throw new RateLimitedError(guess.retryAfter);
    const code = proof.totpCode ?? '';
    // The format first, so a malformed code opens nothing; `totpSecretOf` throws INTERNAL, which
    // passes straight through — no row, no count.
    const wellFormed = /^\d{6}$/.test(code);
    if (!wellFormed || !authenticator.verify({ token: code, secret: await totpSecretOf(user) })) {
      await auditService.record({
        entityRef: userRef(userId),
        action: 'loginFailed',
        changes: [{ field: 'step', old: null, new: `${step}-totp` }],
      });
      throw new UnauthenticatedError(ErrorCodes.AUTH_TOTP_INVALID, 'Invalid TOTP code');
    }
  }
  // The only place a receipt is made.
  return { userId, step } as SteppedUp;
};
