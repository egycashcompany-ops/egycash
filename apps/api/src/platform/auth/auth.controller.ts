import { type Request, type Response } from 'express';
import {
  type CompletePortalChallenge,
  type StartPortalChallenge,
  ErrorCodes,
  type ActivateAccount,
  type ChangePassword,
  type Login,
  type PasskeyAuthenticationVerify,
  type PasskeyDto,
  type PasskeyIdParam,
  type PasskeyListMetaDto,
  type PasskeyRegistrationOptions,
  type PasskeyRegistrationVerify,
  type RefreshSession,
  type RenamePasskey,
  type TotpChallenge,
  type TotpVerify,
  type UpdateMyPreferences,
  type SelfActivation,
} from '@ecms/contracts';
import { env } from '../../infrastructure/config/env';
import { created, ok, noContent } from '../../infrastructure/http/respond';
import { validated } from '../../infrastructure/http/validate';
import { UnauthenticatedError } from '../../shared/errors';
import { userService } from '../users';
import { authService, type IssuedTokens } from './auth.service';
import { authContext } from './auth.middleware';
import { withFailedSignInLimit } from './failed-sign-ins';
import { passkeyService } from './passkey.service';
import { selfActivate } from './self-activation.service';

// The refresh cookie is scoped to the auth endpoints only (ADR-006):
// httpOnly + Secure + SameSite=Strict, never readable by the SPA.
const REFRESH_COOKIE = 'ecms_refresh';
// Prefix-aware (subpath deployments): the cookie must match the mounted auth route.
const REFRESH_COOKIE_PATH = `${env.BASE_PATH}/api/v1/auth`;

const setRefreshCookie = (res: Response, tokens: IssuedTokens): void => {
  res.cookie(REFRESH_COOKIE, tokens.refreshToken, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'strict',
    path: REFRESH_COOKIE_PATH,
    expires: tokens.refreshExpiresAt,
  });
};

const clearRefreshCookie = (res: Response): void => {
  res.clearCookie(REFRESH_COOKIE, { path: REFRESH_COOKIE_PATH });
};

export const login = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<Login>(req);
  const identifier = body.identifier ?? body.email ?? '';
  const { response, tokens } = await withFailedSignInLimit(req.ip ?? 'unknown', () =>
    authService.login(identifier, body.password),
  );
  if (tokens !== undefined) setRefreshCookie(res, tokens);
  ok(res, response);
};

// ── Passkeys (ADR-035) ──────────────────────────────────────────────────────

/** A sign-in challenge. Carries nothing about any account: anyone may ask. */
export const passkeyAuthenticationOptions = async (_req: Request, res: Response): Promise<void> => {
  ok(res, await passkeyService.authenticationOptions());
};

/**
 * The device's signed answer → the same response a password sign-in gives, and the refresh cookie.
 * Under the failed-sign-in limit per address, like `/login`: a refused passkey counts there.
 */
export const passkeyAuthenticationVerify = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<PasskeyAuthenticationVerify>(req);
  const { response, tokens } = await withFailedSignInLimit(req.ip ?? 'unknown', () =>
    passkeyService.verifyAuthentication(body.response),
  );
  setRefreshCookie(res, tokens);
  ok(res, response);
};

export const listPasskeys = async (req: Request, res: Response): Promise<void> => {
  const { items, enabled } = await passkeyService.list(authContext(req));
  ok<PasskeyDto[], PasskeyListMetaDto>(res, items, { enabled });
};

export const passkeyRegistrationOptions = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<PasskeyRegistrationOptions>(req);
  ok(res, await passkeyService.registrationOptions(authContext(req), body));
};

export const passkeyRegistrationVerify = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<PasskeyRegistrationVerify>(req);
  created(res, await passkeyService.verifyRegistration(authContext(req), body.response, body.name));
};

export const renamePasskey = async (req: Request, res: Response): Promise<void> => {
  const { params, body } = validated<RenamePasskey, never, PasskeyIdParam>(req);
  ok(res, await passkeyService.rename(authContext(req), params.id, body.name));
};

export const removePasskey = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, PasskeyIdParam>(req);
  await passkeyService.remove(authContext(req), params.id);
  noContent(res);
};

/**
 * Ask for a one-time code (P-HR-APP §4).
 *
 * Answers the same shape whatever happened — see `startPortalChallenge`. The controller does not
 * branch, because a branch here is exactly how the difference would leak out.
 */
export const startPortalChallenge = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<StartPortalChallenge>(req);
  const result = await authService.startPortalChallenge(body.subjectType, body.identifier, body.phone);
  ok(res, result);
};

export const completePortalChallenge = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<CompletePortalChallenge>(req);
  const { response, tokens } = await authService.completePortalChallenge(
    body.subjectType,
    body.identifier,
    body.phone,
    body.code,
  );
  setRefreshCookie(res, tokens);
  ok(res, response);
};

export const totpChallenge = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<TotpChallenge>(req);
  const { response, tokens, backupCodes } = await authService.completeTotpChallenge(
    body.challengeToken,
    body.code,
  );
  setRefreshCookie(res, tokens);
  ok(res, backupCodes === undefined ? response : { ...response, backupCodes });
};

export const refresh = async (req: Request, res: Response): Promise<void> => {
  const presented = (req.cookies as Record<string, string | undefined>)[REFRESH_COOKIE];
  if (presented === undefined) {
    throw new UnauthenticatedError(ErrorCodes.AUTH_TOKEN_INVALID, 'No refresh token');
  }
  // `presence: false` marks a renewal a background request asked for (`RefreshSessionSchema`).
  const { body } = validated<RefreshSession>(req);
  const tokens = await authService.refresh(presented, { presence: body.presence ?? true });
  setRefreshCookie(res, tokens);
  // The inactivity window rides along with every renewal: the number this session is judged by
  // from this renewal on (`refresh`, ADR-039), so the countdown the browser shows and the rule this
  // server enforces cannot drift apart.
  ok(res, { accessToken: tokens.accessToken, idleMinutes: tokens.idleMinutes });
};

export const logout = async (req: Request, res: Response): Promise<void> => {
  await authService.logout(authContext(req));
  clearRefreshCookie(res);
  noContent(res);
};

export const me = async (req: Request, res: Response): Promise<void> => {
  ok(res, await authService.me(authContext(req)));
};

export const updateMyPreferences = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<UpdateMyPreferences>(req);
  ok(res, await authService.updateMyPreferences(authContext(req), body));
};

/**
 * FIX-2 — the password rules, readable without a session.
 *
 * PUBLIC on purpose: `/activate` is a public page (its credential is the URL token) and it is the
 * one screen where somebody chooses a password for the first time. It answers the two configurable
 * values and nothing else — both are organization-level, so there is no per-account fact here to
 * disclose, and knowing the minimum length is what lets a person satisfy it on the first try.
 */
export const getPasswordPolicy = async (_req: Request, res: Response): Promise<void> => {
  ok(res, await userService.passwordPolicy());
};

export const activate = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<ActivateAccount>(req);
  await userService.activateWithToken(body.token, body.password);
  noContent(res);
};

/**
 * «تفعيل الحساب» — unauthenticated by design: it is how an employee who has never signed in gets
 * a login at all. The service decides everything; this hands it the three fields and returns the
 * one-time token, which is all the browser needs to reach `/activate?token=…`.
 */
export const selfActivation = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<SelfActivation>(req);
  ok(res, await selfActivate(body));
};

export const changePassword = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<ChangePassword>(req);
  await authService.changePassword(authContext(req), body.currentPassword, body.newPassword);
  noContent(res);
};

export const listSessions = async (req: Request, res: Response): Promise<void> => {
  ok(res, await authService.listSessions(authContext(req)));
};

export const revokeSession = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, { id: string }>(req);
  await authService.revokeOwnSession(authContext(req), params.id);
  noContent(res);
};

/** Voluntary enrollment for an authenticated user. */
export const totpEnroll = async (req: Request, res: Response): Promise<void> => {
  ok(res, await authService.startTotpEnrollment(authContext(req).userId));
};

/** Mid-login enrollment for privileged accounts (Review R13) — proven by the challenge token. */
export const totpEnrollWithChallenge = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<{ challengeToken: string }>(req);
  ok(res, await authService.startTotpEnrollmentWithChallenge(body.challengeToken));
};

export const totpVerify = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<TotpVerify>(req);
  ok(res, await authService.verifyTotpEnrollment(authContext(req).userId, body.code));
};

export const totpDisable = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<TotpVerify>(req);
  await authService.disableTotp(authContext(req), body.code);
  noContent(res);
};
