// Offline use on an enrolled phone (ADR-043, offline-mode design §3.11): the five grant routes.
//
// Identity-owned, like the notification routes: every route but the check acts on the caller's own
// grants and checks no permission, and a grant of another account is found exactly as a missing one
// is (404 on revoke; `wipe`/`closed` on renew). The check is anonymous and secret-bearing.
//
// The service decides everything about a grant. What sits here are the two steps that span two
// services, so the grant service never imports the auth service (§3.11's dependency direction):
// - a PIN grant is issued only after the step-up (`authService.stepUp`, `offline-pin-step-up`: the
//   current password, and the TOTP code where the account has one), whose receipt is handed to
//   `offlineGrantService.issue`;
// - removing another phone's copy also closes that phone's session, through
//   `authService.revokeOwnSession`.
import { type Request, type Response } from 'express';
import {
  type IssueOfflineGrant,
  type OfflineCheck,
  type OfflineGrantIdParam,
  type OfflineRenew,
} from '@ecms/contracts';
import { created, noContent, ok } from '../../infrastructure/http/respond';
import { validated } from '../../infrastructure/http/validate';
import { type AuthContext } from '../../shared/types';
import { authContext } from './auth.middleware';
import { authService } from './auth.service';
import { offlineGrantService } from './offline-grant.service';

/**
 * Turn offline use on for this phone. The check secret is in this answer and nowhere else.
 *
 * A PIN grant proves the person first, before anything about the grant is checked: a wrong
 * password is refused and counted toward the lockout, a wrong TOTP code refused under the sign-in's
 * own bucket (`step-up.ts`). The password and the code go no further than the step-up: the service
 * is given the grant's own fields and the step-up's receipt. A fingerprint grant needs no step-up,
 * its proof being the account's own user-verified passkey answer on the phone (§3.3), and the
 * contract refuses a password or a code on it.
 */
export const issueOfflineGrant = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body } = validated<IssueOfflineGrant>(req);
  const { password, totpCode, ...grant } = body;
  const receipt =
    grant.unlockMethod === 'pin'
      ? (
          await authService.stepUp(
            ctx,
            { password: password ?? '', totpCode },
            'offline-pin-step-up',
          )
        ).receipt
      : null;
  created(res, await offlineGrantService.issue(ctx, grant, receipt));
};

/**
 * Restart the 72 hours, beside a live session and with the grant's own secret. Always answers the
 * grant's status (keep or wipe), never an error for a grant that is not the caller's.
 */
export const renewOfflineGrant = async (req: Request, res: Response): Promise<void> => {
  const { params, body } = validated<OfflineRenew, never, OfflineGrantIdParam>(req);
  ok(res, await offlineGrantService.renew(authContext(req), params.id, body.checkSecret));
};

/** The caller's own phones holding a copy, `current` marking this one. */
export const listOfflineGrants = async (req: Request, res: Response): Promise<void> => {
  ok(res, await offlineGrantService.list(authContext(req)));
};

/**
 * The session a removed copy's phone is signed in with, closed — when it is still live.
 *
 * `revokeOwnSession` closes whatever row it finds, and records `user-revoked` over the reason an
 * earlier close left: so a session that already closed (for inactivity, say) is left as it is, and
 * one TTL-deleted since is simply not there. Its hook then finds the grant already revoked.
 */
const closeLinkedLiveSession = async (ctx: AuthContext, sessionId: string): Promise<void> => {
  const live = await authService.listSessions(ctx);
  if (!live.some((session) => session.id === sessionId)) return;
  await authService.revokeOwnSession(ctx, sessionId);
};

/**
 * Remove a phone's copy: the grant revoked as `user-revoked`. For another phone's grant, that
 * phone's live session is closed too; for this phone's own (turning offline use off here), the
 * session in use is left alone.
 */
export const revokeOfflineGrant = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, OfflineGrantIdParam>(req);
  const grant = await offlineGrantService.revoke(ctx, params.id);
  if (!grant.current && grant.sessionId !== null) {
    await closeLinkedLiveSession(ctx, grant.sessionId);
  }
  noContent(res);
};

/**
 * Anonymous and secret-bearing: keep or wipe, moving nothing. `wiped: true` is the phone's report
 * of a wipe it made itself, and revokes the grant as `wiped-on-device`.
 */
export const checkOfflineGrant = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<OfflineCheck>(req);
  ok(res, await offlineGrantService.check(body));
};
