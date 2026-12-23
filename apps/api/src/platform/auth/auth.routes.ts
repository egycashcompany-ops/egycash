// Auth endpoints — the only routes with the `/api/v1/auth` shortcut prefix
// (Naming Conventions §4). Strict Redis-backed rate limits (API Standards §9).
import { type Request, Router } from 'express';
import { employeeCodeKey } from '@ecms/contracts';
import { asyncHandler } from '../../infrastructure/http/async-handler';
import { validate } from '../../infrastructure/http/validate';
import { env } from '../../infrastructure/config/env';
import { hashedKey, rateLimit } from '../../infrastructure/redis/rate-limiter';
import {
  ActivateAccountSchema,
  SelfActivationSchema,
  ChangePasswordSchema,
  CompletePortalChallengeSchema,
  EnrollChallengeBodySchema,
  IssueOfflineGrantSchema,
  LoginSchema,
  OfflineCheckSchema,
  OfflineGrantIdParamSchema,
  OfflineRenewSchema,
  PasskeyAuthenticationVerifySchema,
  PasskeyIdParamSchema,
  PasskeyRegistrationOptionsSchema,
  PasskeyRegistrationVerifySchema,
  RefreshSessionSchema,
  RenamePasskeySchema,
  SessionIdParamSchema,
  StartPortalChallengeSchema,
  TotpChallengeSchema,
  TotpVerifySchema,
  UpdateMyPreferencesSchema,
} from './auth.validation';
import {
  activate,
  selfActivation,
  changePassword,
  completePortalChallenge,
  startPortalChallenge,
  listSessions,
  listPasskeys,
  login,
  logout,
  me,
  passkeyAuthenticationOptions,
  passkeyAuthenticationVerify,
  passkeyRegistrationOptions,
  passkeyRegistrationVerify,
  removePasskey,
  renamePasskey,
  refresh,
  revokeSession,
  totpChallenge,
  totpDisable,
  totpEnroll,
  totpEnrollWithChallenge,
  getPasswordPolicy,
  totpVerify,
  updateMyPreferences,
} from './auth.controller';
import { authenticate } from './auth.middleware';
import { verifiedChallengeClaims } from './auth.service';
import {
  checkOfflineGrant,
  issueOfflineGrant,
  listOfflineGrants,
  renewOfflineGrant,
  revokeOfflineGrant,
} from './offline-grant.controller';

const WINDOW_SECONDS = 300;

/** 10 per 5 minutes per client IP — for surfaces used from the caller's own connection. */
const strictLimit = (name: string) => rateLimit({ name, windowSeconds: WINDOW_SECONDS, max: 10 });

// Per-IP limits alone cap a whole office: everyone behind one office NAT shares the bucket, so a
// per-IP 60 renewals and 10 sign-ins per 5 minutes was a ceiling on how many people could work
// from one place at all — and a refused renewal signs the person out. Every staff-facing route
// below therefore carries TWO limits: a strict one on the thing that is actually being guessed or
// replayed (the account, the one-time token, the session), and a generous per-IP ceiling
// (env.AUTH_*_RATE_LIMIT_PER_IP) that still stops one machine from spraying many of them. Two of
// the strict limits live where their subject is known: failed sign-ins per address in the login
// controller (failed-sign-ins.ts), renewals per session in `authService.refresh`.
const perIpCeiling = (name: string, max: number) =>
  rateLimit({ name: `${name}-ip`, windowSeconds: WINDOW_SECONDS, max });

const perSubject = (name: string, max: number, keyOf: (req: Request) => string | null) =>
  rateLimit({ name, windowSeconds: WINDOW_SECONDS, max, keyOf });

const bodyString = (req: Request, field: string): string | null => {
  const value = (req.body as Record<string, unknown> | undefined)?.[field];
  return typeof value === 'string' && value.trim() !== '' ? value : null;
};

/**
 * The account a sign-in names, as the login itself reads it: identifier first, then e-mail. An
 * employee code is one bucket however it is spelled.
 */
const accountKey = (req: Request): string | null => {
  const named = bodyString(req, 'identifier') ?? bodyString(req, 'email');
  return named === null ? null : hashedKey(employeeCodeKey(named).toLowerCase());
};

/**
 * The EMPLOYEE CODE a «تفعيل الحساب» attempt names — so many machines working on one person share
 * one bucket, which the per-address ceiling alone would not catch.
 */
const selfActivationCodeKey = (req: Request): string | null => {
  const code = bodyString(req, 'employeeCode');
  return code === null ? null : hashedKey(employeeCodeKey(code));
};

/** A one-time token in the body (setup link) — each token is its own bucket. */
const tokenKey =
  (field: string) =>
  (req: Request): string | null => {
    const token = bodyString(req, field);
    return token === null ? null : hashedKey(token);
  };

/**
 * The ACCOUNT a TOTP challenge token was issued to. A guessed code is aimed at the account's TOTP
 * secret, and every password sign-in mints a new token, so a bucket per token would hand out a
 * fresh set of guesses with each sign-in. The token is verified, not just decoded, so a forged one
 * naming somebody else cannot use up their guesses; one that does not verify gets a bucket of its
 * own, and the route refuses it anyway.
 *
 * The two kinds of bucket hash under different prefixes, so no string sent as a token can land in
 * an account's bucket: a raw `account:<id>` is hashed as `token:account:<id>`.
 */
const challengeAccountKey = (req: Request): string | null => {
  const token = bodyString(req, 'challengeToken');
  if (token === null) return null;
  const claims = verifiedChallengeClaims(token);
  return claims === null ? hashedKey(`token:${token}`) : hashedKey(`account:${claims.sub}`);
};

/**
 * The passkey a sign-in names. The credential id is not a secret — a device hands it to anyone who
 * asks — so this bucket only stops one key being hammered; what bounds guessing is the
 * failed-sign-in limit per address, which a refused passkey counts toward.
 */
const credentialKey = (req: Request): string | null => {
  const response = (req.body as { response?: { id?: unknown } } | undefined)?.response;
  return typeof response?.id === 'string' && response.id !== ''
    ? hashedKey(`passkey:${response.id}`)
    : null;
};

/** The caller's bearer token, for the authenticated routes limited before `authenticate`. */
const bearerKey = (req: Request): string | null => {
  const header = req.get('authorization');
  return header === undefined || header === '' ? null : hashedKey(header);
};

/**
 * The offline grant an anonymous check names, with the secret it presents (ADR-043). Its own
 * prefix, so no other bucket's value lands here.
 *
 * The secret is 32 random bytes, so this bucket guards against no guessing — it only stops the one
 * phone holding the secret hammering its grant. Keyed on the secret as well as the id, a caller who
 * knows only a grant's id (they appear in the audit trail) spends a bucket of its own, never the
 * phone's, and the phone still hears keep or wipe. The id is lower-cased, as MongoDB reads it, so
 * another spelling of one grant is the same bucket.
 */
const offlineCheckKey = (req: Request): string | null => {
  const grantId = bodyString(req, 'grantId');
  const secret = bodyString(req, 'checkSecret');
  return grantId === null || secret === null
    ? null
    : hashedKey(`offline-check:${grantId.toLowerCase()}:${secret}`);
};

export const buildAuthRouter = (): Router => {
  const router = Router();
  const authIpMax = env.AUTH_RATE_LIMIT_PER_IP;

  // FIX-2. Unauthenticated by design — see the controller. Limited so it cannot be used as a
  // free-running probe, but per IP and generously: it answers the same thing to everyone, and the
  // activation and password-change screens of a whole office ask for it.
  router.get(
    '/password-policy',
    rateLimit({ name: 'auth-password-policy', windowSeconds: WINDOW_SECONDS, max: 120 }),
    asyncHandler(getPasswordPolicy),
  );

  // 10 attempts per ACCOUNT, on top of the account lockout (5 wrong passwords lock it for 15
  // minutes), and a ceiling per IP for one machine trying many accounts. The controller also
  // limits FAILED sign-ins per IP (env.AUTH_FAILED_LOGIN_LIMIT_PER_IP), which is what bounds
  // testing which identifiers exist and spraying one password across many accounts.
  router.post(
    '/login',
    perIpCeiling('auth-login', authIpMax),
    perSubject('auth-login', 10, accountKey),
    validate({ body: LoginSchema }),
    asyncHandler(login),
  );
  // The applicant portal's sign-in (P-HR-APP §4). Under `/auth` on purpose: an external account
  // may reach this router by construction, which is what lets a candidate sign in at all.
  // Per IP: candidates and portal customers sign in from their own connections, not from one
  // office, and the challenge itself is also limited per account by its own rules.
  router.post(
    '/portal/challenge',
    strictLimit('auth-portal-challenge'),
    validate({ body: StartPortalChallengeSchema }),
    asyncHandler(startPortalChallenge),
  );
  router.post(
    '/portal/verify',
    strictLimit('auth-portal-verify'),
    validate({ body: CompletePortalChallengeSchema }),
    asyncHandler(completePortalChallenge),
  );
  // 10 codes per ACCOUNT per 5 minutes, however many times the password is entered to get new
  // challenge tokens.
  router.post(
    '/totp/challenge',
    perIpCeiling('auth-totp', authIpMax),
    perSubject('auth-totp', 10, challengeAccountKey),
    validate({ body: TotpChallengeSchema }),
    asyncHandler(totpChallenge),
  );
  router.post(
    '/totp/enroll-challenge',
    perIpCeiling('auth-totp-enroll', authIpMax),
    perSubject('auth-totp-enroll', 10, challengeAccountKey),
    validate({ body: EnrollChallengeBodySchema }),
    asyncHandler(totpEnrollWithChallenge),
  );
  // Only the ceiling per IP here. The limit per session (60 renewals per 5 minutes) is applied in
  // `authService.refresh`, once the session is found: the cookie changes as it renews, so it
  // cannot name the session at this point.
  router.post(
    '/refresh',
    perIpCeiling('auth-refresh', env.AUTH_REFRESH_RATE_LIMIT_PER_IP),
    validate({ body: RefreshSessionSchema }),
    asyncHandler(refresh),
  );
  router.post(
    '/activate',
    perIpCeiling('auth-activate', authIpMax),
    perSubject('auth-activate', 10, tokenKey('token')),
    validate({ body: ActivateAccountSchema }),
    asyncHandler(activate),
  );

  // «تفعيل الحساب» — unauthenticated, and the only route in the product that can bring an account
  // into existence from outside. Three limits sit on it, each for a different attacker:
  //   · the per-address ceiling, for one machine working through many employee codes;
  //   · a bucket per employee code, for many machines working on one person;
  //   · and inside the service, a budget of FAILED attempts per code, which is also what decides
  //     whether the «your registered mobile is different» message is still shown.
  // The service refuses any account that already has a password, so this can create a login but
  // never replace one — see `self-activation.service.ts` for the whole argument.
  router.post(
    '/activate/self',
    perIpCeiling('auth-activate-self', authIpMax),
    perSubject('auth-activate-self', 10, selfActivationCodeKey),
    validate({ body: SelfActivationSchema }),
    asyncHandler(selfActivation),
  );

  // Passkey sign-in (ADR-035). The options are fetched on every visit to the sign-in page — before
  // the tap, so the device prompt follows it with no network call in between — so they carry only
  // a per-IP ceiling; they hold nothing about any account. The verify route is a sign-in: the same
  // ceiling, a bucket per credential, and the failed-sign-in limit per address in the controller.
  router.post(
    '/passkeys/authentication/options',
    // The renewal ceiling, not the sign-in one: a sign-in page asks for two (the button's and the
    // autofill's) on every visit and renews each once it is three minutes old while its tab is
    // shown (a hidden tab renews nothing), so an office behind one address would empty the sign-in
    // bucket — and lose the button — long before anybody was guessing anything. Each one writes a
    // five-minute key and reveals nothing.
    perIpCeiling('auth-passkey-options', env.AUTH_REFRESH_RATE_LIMIT_PER_IP),
    asyncHandler(passkeyAuthenticationOptions),
  );
  router.post(
    '/passkeys/authentication/verify',
    perIpCeiling('auth-passkey-verify', authIpMax),
    perSubject('auth-passkey-verify', 10, credentialKey),
    validate({ body: PasskeyAuthenticationVerifySchema }),
    asyncHandler(passkeyAuthenticationVerify),
  );
  // Managing one's own passkeys. Self-service like the TOTP routes: the subject is always the
  // caller. The two registration steps are limited per caller — the first one checks a password.
  router.get('/passkeys', authenticate, asyncHandler(listPasskeys));
  router.post(
    '/passkeys/registration/options',
    perIpCeiling('auth-passkey-register', authIpMax),
    perSubject('auth-passkey-register', 10, bearerKey),
    authenticate,
    validate({ body: PasskeyRegistrationOptionsSchema }),
    asyncHandler(passkeyRegistrationOptions),
  );
  router.post(
    '/passkeys/registration/verify',
    perIpCeiling('auth-passkey-register-verify', authIpMax),
    perSubject('auth-passkey-register-verify', 10, bearerKey),
    authenticate,
    validate({ body: PasskeyRegistrationVerifySchema }),
    asyncHandler(passkeyRegistrationVerify),
  );
  router.patch(
    '/passkeys/:id',
    authenticate,
    validate({ params: PasskeyIdParamSchema, body: RenamePasskeySchema }),
    asyncHandler(renamePasskey),
  );
  router.delete(
    '/passkeys/:id',
    authenticate,
    validate({ params: PasskeyIdParamSchema }),
    asyncHandler(removePasskey),
  );

  // Offline use on an enrolled phone (ADR-043, offline-mode design §3.11). Identity-owned: the
  // subject is always the caller's own grant. Issue and renew are limited per access token before
  // `authenticate`, like the passkey registration steps, under the sign-in ceiling per address.
  // The issue checks a password for a PIN grant, as the registration options do (the step-up,
  // `step-up.ts`): its wrong passwords count toward the account lockout, and its TOTP codes share
  // the sign-in's per-account bucket (`/totp/challenge` above), so this limit is not what bounds
  // guessing either.
  router.post(
    '/offline/grants',
    perIpCeiling('auth-offline-issue', authIpMax),
    perSubject('auth-offline-issue', 10, bearerKey),
    authenticate,
    validate({ body: IssueOfflineGrantSchema }),
    asyncHandler(issueOfflineGrant),
  );
  router.get('/offline/grants', authenticate, asyncHandler(listOfflineGrants));
  router.post(
    '/offline/grants/:id/renew',
    perIpCeiling('auth-offline-renew', authIpMax),
    perSubject('auth-offline-renew', 20, bearerKey),
    authenticate,
    validate({ params: OfflineGrantIdParamSchema, body: OfflineRenewSchema }),
    asyncHandler(renewOfflineGrant),
  );
  router.delete(
    '/offline/grants/:id',
    authenticate,
    validate({ params: OfflineGrantIdParamSchema }),
    asyncHandler(revokeOfflineGrant),
  );
  // Anonymous and secret-bearing: it runs before any unlock is offered, with no session. 30 per
  // grant and secret, under the RENEWAL ceiling per address, not the sign-in one: a whole office's
  // phones reconnect at once when its network comes back.
  router.post(
    '/offline/check',
    perIpCeiling('auth-offline-check', env.AUTH_REFRESH_RATE_LIMIT_PER_IP),
    perSubject('auth-offline-check', 30, offlineCheckKey),
    validate({ body: OfflineCheckSchema }),
    asyncHandler(checkOfflineGrant),
  );

  // Unchanged by offline use: a logout carries no grant logic. A deliberate sign-out ends its grant
  // through the phone's own wipe report (`/offline/check` with `wiped: true`).
  router.post('/logout', authenticate, asyncHandler(logout));
  router.get('/me', authenticate, asyncHandler(me));
  // Self-service by construction: the subject is always the caller, so there is no
  // permission to check and nothing to scope.
  // Generous rather than strict: a toggle in the shell bar is meant to be pressed, and the write
  // is bounded to four enumerated fields on the caller's own row. This is a runaway-client guard,
  // not a credential guard — 60 per caller, with the same per-IP ceiling as renewal so an office
  // pressing toggles at once is not one shared bucket.
  router.patch(
    '/me/preferences',
    perIpCeiling('auth-me-preferences', env.AUTH_REFRESH_RATE_LIMIT_PER_IP),
    perSubject('auth-me-preferences', 60, bearerKey),
    authenticate,
    validate({ body: UpdateMyPreferencesSchema }),
    asyncHandler(updateMyPreferences),
  );
  router.post(
    '/password/change',
    authenticate,
    validate({ body: ChangePasswordSchema }),
    asyncHandler(changePassword),
  );
  router.get('/sessions', authenticate, asyncHandler(listSessions));
  router.delete(
    '/sessions/:id',
    authenticate,
    validate({ params: SessionIdParamSchema }),
    asyncHandler(revokeSession),
  );
  router.post('/totp/enroll', authenticate, asyncHandler(totpEnroll));
  router.post(
    '/totp/verify',
    authenticate,
    validate({ body: TotpVerifySchema }),
    asyncHandler(totpVerify),
  );
  router.post(
    '/totp/disable',
    authenticate,
    validate({ body: TotpVerifySchema }),
    asyncHandler(totpDisable),
  );
  return router;
};
