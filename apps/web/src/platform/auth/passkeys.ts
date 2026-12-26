// The device side of passkeys (ADR-035): asking the browser what it can do, and running the two
// prompts. Everything that touches the browser library is here, and nothing here runs at import:
// every function reads browser globals, so callers use them from effects and handlers only — the
// screens render in node for their specs.
import {
  WebAuthnAbortService,
  browserSupportsWebAuthn,
  browserSupportsWebAuthnAutofill,
  platformAuthenticatorIsAvailable,
  startAuthentication,
  startRegistration,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import {
  type LoginResponse,
  type PasskeyAuthenticationOptionsDto,
  type PasskeyCreationOptionsDto,
  type PasskeyDto,
} from '@ecms/contracts';
import { takePrf } from '../offline/prf';
import { passkeyAuthenticationVerifyRequest, passkeyRegistrationVerifyRequest } from './api';

export interface PasskeySupport {
  /** WebAuthn at all — a phone can be used through a QR code even where the computer has no reader. */
  webauthn: boolean;
  /** A built-in fingerprint / face / PIN check — what "add this device" needs. */
  platform: boolean;
  /** Passkeys offered in the username field's autofill. */
  autofill: boolean;
}

export const NO_PASSKEY_SUPPORT: PasskeySupport = {
  webauthn: false,
  platform: false,
  autofill: false,
};

/** What this browser can do. Never throws; anything unknown is «no». */
export const detectPasskeySupport = async (): Promise<PasskeySupport> => {
  try {
    if (!browserSupportsWebAuthn()) return NO_PASSKEY_SUPPORT;
    const [platform, autofill] = await Promise.all([
      platformAuthenticatorIsAvailable().catch(() => false),
      browserSupportsWebAuthnAutofill().catch(() => false),
    ]);
    return { webauthn: true, platform, autofill };
  } catch {
    return NO_PASSKEY_SUPPORT;
  }
};

/**
 * Is this page the address the server accepts passkey answers from? A passkey is bound to one
 * domain and the server checks one exact origin (ADR-035 §4); opened from anywhere else — the
 * platform's raw deployment URL, a `www.` alias — every attempt can only fail, so the screen offers
 * no button there instead.
 */
export const pageMatchesRelyingParty = (options: PasskeyAuthenticationOptionsDto): boolean => {
  try {
    return window.location.origin === options.origin;
  } catch {
    return false;
  }
};

/** A passkey sign-in's answer, ready to post, and the PRF result taken out of it. */
export interface PasskeyAssertion {
  /** The signed answer with no `prf` in its client extension results: what is posted. */
  response: AuthenticationResponseJSON;
  /**
   * The PRF result (`results.first`, 32 bytes, from an answer that names its user), copied out
   * and its source zeroed; null without a salt, or when the phone gave none. The caller keeps it
   * only for the copy's bound credential (`PasskeySignIn.tsx`), turns it into the KEK, and drops it.
   */
  prfFirst: ArrayBuffer | null;
}

/**
 * The device half of a sign-in: the prompt (or, with `autofill`, the username field's suggestion,
 * which waits silently until the person picks a passkey there). Resolves with the signed answer.
 * Only the WebAuthn members go to the browser — `origin` is ours.
 *
 * With `prfSalt` (the sign-in page while a fingerprint copy is on this phone, offline-mode design
 * §3.4) the request also asks for `prf.eval.first = prfSalt`, which the browser library passes
 * through unchanged. The PRF output must never leave the phone (§3.5), and the server reads no
 * extension result: `prf` is taken out of the answer here (`prf.ts` `takePrf`), so the answer this
 * returns, the one that is posted, never carries it. Without a salt (the gold portal, a phone with
 * no copy) no extension is asked for, and the answer is today's.
 */
export const passkeyAssertion = async (
  options: PasskeyAuthenticationOptionsDto,
  autofill = false,
  prfSalt?: Uint8Array<ArrayBuffer>,
): Promise<PasskeyAssertion> => {
  // The DOM's own type knows `prf`; the library's copy of it predates the extension, and the library
  // passes whatever it is given through to `navigator.credentials.get`.
  const prf: AuthenticationExtensionsClientInputs | undefined =
    prfSalt === undefined ? undefined : { prf: { eval: { first: prfSalt } } };
  const optionsJSON: PublicKeyCredentialRequestOptionsJSON = {
    challenge: options.challenge,
    rpId: options.rpId,
    timeout: options.timeout,
    userVerification: options.userVerification,
    allowCredentials: [],
    ...(prf === undefined ? {} : { extensions: prf }),
  };
  const answer = await startAuthentication({ optionsJSON, useBrowserAutofill: autofill });
  // Whatever was asked, nothing of `prf` is handed on but the result taken out here. The result is
  // taken from an answer that names its user (a discoverable request always does); whose it is, is
  // the caller's to check against the copy's bound credential.
  return takePrf(
    answer,
    prfSalt === undefined
      ? null
      : { credentialId: answer.rawId, userHandle: answer.response.userHandle ?? '' },
  );
};

/** The server half: the signed answer → a session. Its refusals are the person's to see. */
export const verifyPasskeyAssertion = (
  response: AuthenticationResponseJSON,
  signal?: AbortSignal,
): Promise<LoginResponse> => passkeyAuthenticationVerifyRequest(response, signal);

/** Add this device: the device's prompt makes the key, the server keeps its public half. */
export const addPasskey = async (
  options: PasskeyCreationOptionsDto,
  name?: string,
): Promise<PasskeyDto> => {
  const response = await startRegistration({
    optionsJSON: options as unknown as PublicKeyCredentialCreationOptionsJSON,
  });
  return passkeyRegistrationVerifyRequest(response, name);
};

/** Withdraw any prompt this page has open — on leaving the page, or before starting another. */
export const cancelPasskeyPrompt = (): void => {
  try {
    WebAuthnAbortService.cancelCeremony();
  } catch {
    // Nothing was open.
  }
};

// ── The offer after a password sign-in ──────────────────────────────────────
//
// Remembered per account on this browser, so «not now» is not asked again at every sign-in.
// Browser storage is a convenience here and may be missing (private window, blocked storage):
// then the offer simply comes back next time.

const OFFER_KEY = (userId: string): string => `ecms.passkeyOffer.${userId}`;
/** «Not now» holds for thirty days; after that the offer comes back once. */
const DECLINE_DAYS = 30;

export const passkeyOfferSuppressed = (userId: string, now = Date.now()): boolean => {
  try {
    const stored = window.localStorage.getItem(OFFER_KEY(userId));
    if (stored === null) return false;
    if (stored === 'added') return true;
    const declinedAt = Number(stored);
    return Number.isFinite(declinedAt) && now - declinedAt < DECLINE_DAYS * 86_400_000;
  } catch {
    return false;
  }
};

export const rememberPasskeyOffer = (userId: string, outcome: 'added' | 'declined'): void => {
  try {
    window.localStorage.setItem(
      OFFER_KEY(userId),
      outcome === 'added' ? 'added' : String(Date.now()),
    );
  } catch {
    // Storage unavailable: the offer comes back next time, which is harmless.
  }
};
