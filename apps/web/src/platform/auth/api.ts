// TanStack Query owns server state (ADR-013); this is the auth feature's api/ surface.
import {
  type LoginResponse,
  type MeDto,
  type PasskeyAuthenticationOptionsDto,
  type PasskeyCreationOptionsDto,
  type PasskeyDto,
  type PasskeyListMetaDto,
  type SessionDto,
  type UpdateMyPreferences,
  type SelfActivationResultDto,
} from '@ecms/contracts';
import {
  api,
  del,
  getWithMeta,
  patch,
  post,
  refreshAtBootstrap,
  setAccessToken,
  setIdleMinutes,
  unansweredAs,
} from '../../shared/lib/api-client';
import { askApi } from '../offline/connectivity';
import { hasPendingSignOut, signInTurn } from './pending-sign-out';

// Every answer that opens a session sets the refresh cookie, so each sign-in below is sent in its
// turn with a sign-out still owed from an offline sign-out, and drops it (`pending-sign-out.ts`).
// Each also counts itself (`sessionsOpened`), so the bootstrap never drops a token one of them set.

/**
 * The sessions the sign-ins below have opened on this page, each with its own token. The sign-in
 * page is open while the bootstrap is still out (its renewal retries for seconds on a weak
 * network), and a sign-in there can set its token before the bootstrap answers.
 */
let sessionsOpened = 0;

/** `sessionsOpened` when this page's bootstrap began. */
let openedAtBootstrap = 0;

/**
 * Drop the token the bootstrap's renewal left: a session this page does not show (a renewal whose
 * `GET /auth/me` failed, or another account's than the offline copy's, `reconnect.ts`). Unless a
 * sign-in has opened a session since the bootstrap began: the token is then that sign-in's, and the
 * sign-in still under way (its copy read, its passkey offer) comes in with it.
 */
export const dropBootstrapToken = (): void => {
  if (sessionsOpened === openedAtBootstrap) setAccessToken(null);
};

/**
 * Send a sign-in, and once more if it met no answer and the api then answers its probe.
 *
 * A sign-in page is left open: opened at home and used at work, or behind another app. The phone has
 * changed network meanwhile, so the first request goes out on a connection that no longer exists
 * and fails at once, while the next one opens its own and goes through. Seen in the
 * morning rush of 2026-12-24: the page said the server could not be reached, and a second tap,
 * seconds later, signed in.
 *
 * Only for a sign-in whose repeat harms nothing if the first did arrive and only its answer was
 * lost: a password opens another session, a passkey's spent challenge is refused as expired. Never
 * for the steps that take a code (`totpChallengeRequest`, `completePortalChallenge`): a backup code
 * or the portal's is spent by the first, and its repeat would tell the person the code was wrong. A
 * refusal is an answer, and is never sent again. With the api silent the first failure stands
 * (ADR-044, decision 5).
 */
const resendUnanswered = async <R>(send: () => Promise<R>): Promise<R> => {
  try {
    return await send();
  } catch (error) {
    if (unansweredAs(error) === null || !(await askApi())) throw error;
    return await send();
  }
};

/** Login by ANY enabled identifier — username, employee code, or email (auth design 4.3). */
export const loginRequest = async (identifier: string, password: string): Promise<LoginResponse> => {
  const response = await signInTurn(() =>
    resendUnanswered(() => post<LoginResponse>('/auth/login', { identifier, password })),
  );
  if (!response.totpRequired) {
    setAccessToken(response.accessToken);
    setIdleMinutes(response.idleMinutes);
    sessionsOpened += 1;
  }
  return response;
};

export const totpChallengeRequest = async (
  challengeToken: string,
  code: string,
): Promise<LoginResponse> => {
  const response = await signInTurn(() =>
    post<LoginResponse>('/auth/totp/challenge', { challengeToken, code }),
  );
  if (!response.totpRequired) {
    setAccessToken(response.accessToken);
    setIdleMinutes(response.idleMinutes);
    sessionsOpened += 1;
  }
  return response;
};

/**
 * The applicant portal's sign-in, in two calls (P-HR-APP §4).
 *
 * `startPortalChallenge` ALWAYS resolves. That is not sloppiness: the server answers the same
 * `{accepted: true}` whether the two numbers matched a candidate, matched nobody, or matched
 * somebody who is simply rate-limited — so the screen cannot tell the caller which, and neither
 * can this function. `retryAfterSeconds` is the only thing that varies, and it is a courtesy for
 * the resend timer rather than a signal about who exists.
 */
export const startPortalChallenge = (
  subjectType: string,
  identifier: string,
  phone: string,
): Promise<{ accepted: true; retryAfterSeconds: number }> =>
  post('/auth/portal/challenge', { subjectType, identifier, phone });

/** Trade a correct code for a session. Every refusal is one refusal — see the service. */
export const completePortalChallenge = async (
  subjectType: string,
  identifier: string,
  phone: string,
  code: string,
): Promise<LoginResponse> => {
  const response = await signInTurn(() =>
    post<LoginResponse>('/auth/portal/verify', {
      subjectType,
      identifier,
      phone,
      code,
    }),
  );
  if (!response.totpRequired) {
    setAccessToken(response.accessToken);
    setIdleMinutes(response.idleMinutes);
    sessionsOpened += 1;
  }
  return response;
};

// ── Passkeys — fingerprint / Face ID (ADR-035) ──────────────────────────────
//
// The device's answers are passed through as the browser library produced them (WebAuthn JSON);
// the server validates their shape. `unknown` here because this file does not depend on the
// browser library — `passkeys.ts` does, and only it calls the device.

/** A sign-in challenge. Names no account; the sign-in page fetches one before the tap. */
export const passkeyAuthenticationOptionsRequest = (): Promise<PasskeyAuthenticationOptionsDto> =>
  post('/auth/passkeys/authentication/options', {});

/** The device's signed answer → a session, exactly as a password sign-in gives one. */
export const passkeyAuthenticationVerifyRequest = async (response: unknown): Promise<LoginResponse> => {
  const result = await signInTurn(() =>
    resendUnanswered(() =>
      post<LoginResponse>('/auth/passkeys/authentication/verify', { response }),
    ),
  );
  if (!result.totpRequired) {
    setAccessToken(result.accessToken);
    setIdleMinutes(result.idleMinutes);
    sessionsOpened += 1;
  }
  return result;
};

/** The person's passkeys and whether passkeys are switched on. The list answers either way. */
export interface PasskeyList {
  items: PasskeyDto[];
  enabled: boolean;
}

export const listPasskeysRequest = async (): Promise<PasskeyList> => {
  const { data, meta } = await getWithMeta<PasskeyDto[], PasskeyListMetaDto>('/auth/passkeys');
  // An API from before the list carried `meta` refused the list outright while switched off, so
  // an answer without it means passkeys are on.
  return { items: data, enabled: meta?.enabled ?? true };
};

/** Prove it is still you (password, and the TOTP code when enabled) → a registration challenge. */
export const passkeyRegistrationOptionsRequest = (proof: {
  password: string;
  totpCode?: string;
}): Promise<PasskeyCreationOptionsDto> => post('/auth/passkeys/registration/options', proof);

export const passkeyRegistrationVerifyRequest = (
  response: unknown,
  name?: string,
): Promise<PasskeyDto> =>
  post('/auth/passkeys/registration/verify', name === undefined ? { response } : { response, name });

export const renamePasskeyRequest = (id: string, name: string): Promise<PasskeyDto> =>
  patch(`/auth/passkeys/${id}`, { name });

export const removePasskeyRequest = (id: string): Promise<void> => del<void>(`/auth/passkeys/${id}`);

export const totpEnrollWithChallengeRequest = (
  challengeToken: string,
): Promise<{ secret: string; otpauthUrl: string }> =>
  post('/auth/totp/enroll-challenge', { challengeToken });

export const fetchMe = (): Promise<MeDto> => api('/auth/me');

/**
 * The user's own presentation preferences. The response is the whole `me`, so the caller can put
 * the session straight back into the store instead of patching a copy of it.
 *
 * Every field is optional and only what is passed gets written, so a control saves itself without
 * restating the other two — and without the race that restating them would create between two
 * toggles pressed in quick succession.
 */
export const updateMyPreferencesRequest = (
  preferences: UpdateMyPreferences,
): Promise<MeDto> => patch<MeDto>('/auth/me/preferences', preferences);

export const logoutRequest = async (): Promise<void> => {
  await post<void>('/auth/logout', {});
  setAccessToken(null);
};

/**
 * Session bootstrap: resume the session from the refresh cookie, then load the identity.
 *
 * The renewal is the shared one (`refreshAtBootstrap`), which learns the token and the idle window
 * together and rides out a dropped connection or a deploy before giving up.
 */
export const bootstrapSession = async (): Promise<MeDto | null> => {
  // A sign-out made without the network is still owed: the cookie is the session that was signed
  // out, and it is never resumed (`pending-sign-out.ts`).
  if (hasPendingSignOut()) return null;
  openedAtBootstrap = sessionsOpened;
  if ((await refreshAtBootstrap()) !== 'renewed') return null;
  try {
    return await fetchMe();
  } catch {
    // A renewal whose `me` failed is no session to show: its token goes, a sign-in's stays.
    dropBootstrapToken();
    return null;
  }
};

// ── Security page + first-login gate (auth design 4.2/4.4/4.5) ──────────────

/**
 * «تفعيل الحساب» — an employee with no login proves who they are with their employee code, the
 * mobile the company holds for them and their national ID, and is handed the one-time setup token
 * so the browser can go straight to `/activate?token=…`.
 */
export const selfActivationRequest = (input: {
  employeeCode: string;
  phone: string;
  nationalId: string;
}): Promise<SelfActivationResultDto> => post<SelfActivationResultDto>('/auth/activate/self', input);

/** Complete the one-time setup link: the user chooses their own password (§14). */
export const activateRequest = (token: string, password: string): Promise<void> =>
  post<void>('/auth/activate', { token, password });

export const changePasswordRequest = (currentPassword: string, newPassword: string): Promise<void> =>
  post<void>('/auth/password/change', { currentPassword, newPassword });

export const totpEnrollRequest = (): Promise<{ secret: string; otpauthUrl: string }> =>
  post('/auth/totp/enroll', {});

export const totpVerifyRequest = (code: string): Promise<{ enabled: true; backupCodes: string[] }> =>
  post('/auth/totp/verify', { code });

export const totpDisableRequest = (code: string): Promise<void> =>
  post<void>('/auth/totp/disable', { code });

export const listSessionsRequest = (): Promise<SessionDto[]> => api('/auth/sessions');

export const revokeSessionRequest = (id: string): Promise<void> => del<void>(`/auth/sessions/${id}`);
