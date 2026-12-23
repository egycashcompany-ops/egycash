// What every WebAuthn ceremony in this folder shares — the sign-in passkey (`passkey.service.ts`,
// ADR-035) and the attendance credential a registered phone punches with
// (`attendance-credential.ts`, D13): the relying party, the algorithms, how long a challenge
// lives, the attestation rule, and the request bodies as the library takes them.
//
// One relying party and one attestation rule for both, on purpose: the phone that punches is the
// same origin the person signs in on, and a second copy of either rule is a second place for them
// to drift apart.
import {
  SettingsService,
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
  type RegistrationResponseJSON,
  type RootCertIdentifier,
} from '@simplewebauthn/server';
import { decodeAttestationObject } from '@simplewebauthn/server/helpers';
import {
  type PasskeyAuthenticationResponse,
  type PasskeyRegistrationResponse,
} from '@ecms/contracts';
import { env } from '../../infrastructure/config/env';
import { logger } from '../../infrastructure/logging/logger';

/** How long a challenge may wait for the device, and how long the server keeps it. */
export const CHALLENGE_TTL_SECONDS = 5 * 60;
export const CEREMONY_TIMEOUT_MS = CHALLENGE_TTL_SECONDS * 1000;
/** ES256 and RS256 — what platform authenticators (Apple, Android, Windows Hello) produce. */
export const ALGORITHMS = [-7, -257];
export const RP_NAME = 'ECMS';

// Attestation `none`: nothing is ever validated against a trust anchor, and with none configured
// the library's path validation stops before it would fetch a revocation list. Set at load.
for (const identifier of [
  'apple',
  'android-key',
  'android-safetynet',
  'fido-u2f',
  'packed',
  'tpm',
  'mds',
] satisfies RootCertIdentifier[]) {
  SettingsService.setRootCertificates({ identifier, certificates: [] });
}

/** The relying party, from configuration (ADR-035 §4). */
export const relyingParty = (): { rpID: string; origin: string } => {
  const web = new URL(env.WEB_PUBLIC_URL);
  return { rpID: env.WEBAUTHN_RP_ID.trim() || web.hostname, origin: web.origin };
};

export const toBytes = (base64url: string): Uint8Array<ArrayBuffer> =>
  new Uint8Array(Buffer.from(base64url, 'base64url'));

/** The challenge the device signed, read from its client data; null when it is not one. */
export const challengeOf = (clientDataJSON: string): string | null => {
  try {
    const data = JSON.parse(Buffer.from(clientDataJSON, 'base64url').toString('utf8')) as {
      challenge?: unknown;
    };
    return typeof data.challenge === 'string' && /^[A-Za-z0-9_-]{16,256}$/.test(data.challenge)
      ? data.challenge
      : null;
  } catch {
    return null;
  }
};

/**
 * Only `none`, or `packed` self-attestation (a signature, no certificate chain) — what browsers
 * return when attestation `none` is asked for. Anything else would send the library down its
 * certificate-path code, and refusing it costs nobody a real passkey.
 */
export const acceptableAttestation = (attestationObject: string): boolean => {
  try {
    const decoded = decodeAttestationObject(toBytes(attestationObject));
    const fmt = decoded.get('fmt');
    if (fmt === 'none') return true;
    return fmt === 'packed' && decoded.get('attStmt').get('x5c') === undefined;
  } catch {
    return false;
  }
};

/**
 * One log line for a registration answer the server refused, so a phone model that cannot register
 * can be told from a person who gave up. It names the check, never what was sent: the attestation's
 * format, and the library's sentence up to the first value it quotes.
 */
export const logRegistrationRefused = (
  ceremony: 'passkey' | 'attendance',
  response: PasskeyRegistrationResponse,
  error?: unknown,
): void => {
  let format = 'unreadable';
  try {
    format = decodeAttestationObject(toBytes(response.response.attestationObject)).get('fmt');
  } catch {
    // Left as «unreadable».
  }
  const check =
    error instanceof Error ? (error.message.split('"')[0] ?? '').trim().slice(0, 120) : null;
  logger.info(
    { ceremony, format: String(format).slice(0, 32), check },
    'WebAuthn registration refused',
  );
};

// The validated request body, in the library's shape: optional members present only when sent
// (exact optional types), and no extension results. Sign-in asks for no extension; registration
// asks for PRF (ADR-043) only so the phone can use it later, on its own — the server reads no
// result, so whatever the device answered is dropped here rather than handed to the library.
export const forLibraryAuthentication = (
  response: PasskeyAuthenticationResponse,
): AuthenticationResponseJSON => ({
  id: response.id,
  rawId: response.rawId,
  type: 'public-key',
  clientExtensionResults: {},
  response: {
    clientDataJSON: response.response.clientDataJSON,
    authenticatorData: response.response.authenticatorData,
    signature: response.response.signature,
    ...(typeof response.response.userHandle === 'string'
      ? { userHandle: response.response.userHandle }
      : {}),
  },
});

export const forLibraryRegistration = (
  response: PasskeyRegistrationResponse,
): RegistrationResponseJSON => {
  const sent = response.response;
  return {
    id: response.id,
    rawId: response.rawId,
    type: 'public-key',
    clientExtensionResults: {},
    response: {
      clientDataJSON: sent.clientDataJSON,
      attestationObject: sent.attestationObject,
      ...(sent.authenticatorData === undefined || sent.authenticatorData === ''
        ? {}
        : { authenticatorData: sent.authenticatorData }),
      ...(sent.transports === undefined
        ? {}
        : { transports: sent.transports as AuthenticatorTransportFuture[] }),
      ...(sent.publicKeyAlgorithm === undefined
        ? {}
        : { publicKeyAlgorithm: sent.publicKeyAlgorithm }),
      ...(sent.publicKey === undefined || sent.publicKey === ''
        ? {}
        : { publicKey: sent.publicKey }),
    },
  };
};
