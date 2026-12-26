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
} from '../../shared/lib/api-client';
import { hasPendingSignOut, signInTurn } from './pending-sign-out';
import { resendUnanswered } from './sign-in-resend';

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
 * An answer that came as its attempt was withdrawn (`sign-in-resend.ts`) signs nobody in: its token
 * is not kept, and it ends as the cut request would have.
 */
const unlessWithdrawn = (signal: AbortSignal | undefined): void => {
  if (signal?.aborted === true) throw new DOMException('The sign-in was withdrawn.', 'AbortError');
};

/**
 * Login by ANY enabled identifier — username, employee code, or email (auth design 4.3). `signal` is
 * the tap's (`signInAttempts`). Each send takes its own turn, so one that goes out as the network
 * returns waits for a sign-out left pending meanwhile, whose completion the same return starts.
 */
export const loginRequest = async (
  identifier: string,
  password: string,
  signal?: AbortSignal,
): Promise<LoginResponse> => {
  const response = await resendUnanswered(
    () =>
      signInTurn(() => post<LoginResponse>('/auth/login', { identifier, password }, { signal })),
    signal,
  );
  unlessWithdrawn(signal);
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
export const passkeyAuthenticationOptionsRequest = (
  signal?: AbortSignal,
): Promise<PasskeyAuthenticationOptionsDto> =>
  post('/auth/passkeys/authentication/options', {}, { signal });

/** The device's signed answer → a session, exactly as a password sign-in gives one. */
export const passkeyAuthenticationVerifyRequest = async (
  response: unknown,
  signal?: AbortSignal,
): Promise<LoginResponse> => {
  const result = await resendUnanswered(
    () =>
      signInTurn(() =>
        post<LoginResponse>('/auth/passkeys/authentication/verify', { response }, { signal }),
      ),
    signal,
  );
  unlessWithdrawn(signal);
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
