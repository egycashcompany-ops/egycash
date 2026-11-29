// The two ceremonies the phone runs: registering itself, and punching.
//
// REGISTERING binds three things the server checks on every punch afterwards: the phone's own key
// (made here, kept here, `device-key.ts`), the fingerprint credential made on the same phone, and
// what the phone says it is, for the HR reviewer who approves it with the phone in front of them.
//
// PUNCHING proves each of them again: the fingerprint answers a challenge bound to this person and
// this kind of punch, and the phone's key signs that same challenge together with the position, so
// neither half can be replayed with the other half from somewhere else.
//
// THE ORDER IN `runPunch` IS LOAD-BEARING. iOS shows the fingerprint prompt only to a call that
// still carries the person's tap; anything awaited first — a request, even a storage read — can
// spend it, and the prompt then fails as «not allowed». So the challenge is fetched BEFORE the tap
// (the card holds fresh options and replaces them before they expire, `optionsExpired`), and the
// prompt is the first thing the tap does. Everything else comes after it.
//
// Nothing here runs at import; every call reads browser globals and runs from handlers only.
import {
  startAuthentication,
  startRegistration,
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialDescriptorJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/browser';
import {
  MOBILE_PUNCH_REFUSALS,
  MOBILE_PUNCH_REFUSED,
  round6,
  type MobilePunch,
  type MobilePunchKind,
  type MobilePunchOptionsDto,
  type MobilePunchRefusal,
  type MyMobileAttendanceDto,
  type PasskeyCreationOptionsDto,
  type RegisterMobileDevice,
} from '@ecms/contracts';
import { ApiError } from '../../../../../shared/lib/api-client';
import { mobileDeviceOptions, mobilePunch, registerMobileDevice } from '../mobile-attendance-api';
import {
  createDeviceKey,
  DeviceKeyMissingError,
  loadDeviceKey,
  signWithDeviceKey,
} from './device-key';
import { type Fix } from './geolocation';
import { describeThisDevice } from './this-device';

// ── What the phone's key signs ──────────────────────────────────────────────

const round1 = (value: number): number => Math.round(value * 10) / 10;

/**
 * The position exactly as it is sent AND signed: 6 decimals for a point (as every map in the app
 * keeps one), 1 for the accuracy. Sending the rounded numbers means the server rebuilds the signed
 * text from the body alone — `String(n)` of the same JS number is the same text on both ends.
 */
const wirePosition = (fix: Fix): MobilePunch['position'] => ({
  lat: round6(fix.lat),
  lng: round6(fix.lng),
  accuracyMeters: round1(fix.accuracyMeters),
  fixedAt: fix.fixedAt,
});

/**
 * `challenge|kind|lat|lng|accuracy|fixedAt`: numbers in their shortest JS form (`30.04442`, not
 * `30.044420`), the time as `toISOString()` (UTC, milliseconds).
 */
export const punchSigningPayload = (challenge: string, kind: MobilePunchKind, fix: Fix): string => {
  const position = wirePosition(fix);
  return [
    challenge,
    kind,
    String(position.lat),
    String(position.lng),
    String(position.accuracyMeters),
    position.fixedAt.toISOString(),
  ].join('|');
};

// ── WebAuthn options, as the browser library takes them ─────────────────────

const TRANSPORTS: ReadonlySet<string> = new Set<AuthenticatorTransportFuture>([
  'ble',
  'cable',
  'hybrid',
  'internal',
  'nfc',
  'smart-card',
  'usb',
]);

const isTransport = (value: string): value is AuthenticatorTransportFuture => TRANSPORTS.has(value);

/**
 * A credential reference, keeping only the transports the browser knows by name. Transports are a
 * hint; none left is the same as none given, so the member is then left out.
 */
const descriptor = (credential: {
  id: string;
  type: 'public-key';
  transports?: string[];
}): PublicKeyCredentialDescriptorJSON => {
  const transports = credential.transports?.filter(isTransport) ?? [];
  return transports.length === 0
    ? { id: credential.id, type: credential.type }
    : { id: credential.id, type: credential.type, transports };
};

const creationOptionsJSON = (
  options: PasskeyCreationOptionsDto,
): PublicKeyCredentialCreationOptionsJSON => ({
  challenge: options.challenge,
  rp: options.rp,
  user: options.user,
  pubKeyCredParams: options.pubKeyCredParams,
  timeout: options.timeout,
  excludeCredentials: options.excludeCredentials.map(descriptor),
  authenticatorSelection: options.authenticatorSelection,
  attestation: options.attestation,
});

/** Only the WebAuthn members go to the browser — `origin` and `expiresAt` are ours. */
const requestOptionsJSON = (
  options: MobilePunchOptionsDto,
): PublicKeyCredentialRequestOptionsJSON => ({
  challenge: options.challenge,
  rpId: options.rpId,
  timeout: options.timeout,
  userVerification: options.userVerification,
  allowCredentials: options.allowCredentials.map(descriptor),
});

/**
 * The browser library's JSON, as the contract spells it. The shapes are the same, but the library
 * types the extension results as the DOM's interface, which TypeScript will not take as a record;
 * a plain copy of it is one.
 */
const registrationWire = (
  response: RegistrationResponseJSON,
): RegisterMobileDevice['credential'] => ({
  ...response,
  clientExtensionResults: { ...response.clientExtensionResults },
});

const assertionWire = (response: AuthenticationResponseJSON): MobilePunch['assertion'] => ({
  ...response,
  clientExtensionResults: { ...response.clientExtensionResults },
});

// ── The ceremonies ──────────────────────────────────────────────────────────

/**
 * «Register this phone»: a fresh key for this person on this phone, a fingerprint credential made
 * against the server's challenge, and the request HR will approve. Answers with the card's new
 * state — a pending device with the match code the phone shows HR.
 */
export const registerThisPhone = async (userId: string): Promise<MyMobileAttendanceDto> => {
  const options = await mobileDeviceOptions();
  const key = await createDeviceKey(userId);
  const response = await startRegistration({ optionsJSON: creationOptionsJSON(options) });
  const { label, platform } = await describeThisDevice();
  return registerMobileDevice({
    keyId: key.keyId,
    publicKey: key.publicKey,
    credential: registrationWire(response),
    label,
    platform,
  });
};

/**
 * One punch. `options` were fetched before the tap (see the note at the top) and must not have
 * expired; `fix` is the position the card showed the person when they tapped.
 *
 * Throws what went wrong: a refusal the server kept (`refusalOf` reads it), a cancelled or failed
 * fingerprint, or `DeviceKeyMissingError` when this phone no longer holds the person's key.
 */
export const runPunch = async (input: {
  userId: string;
  kind: MobilePunchKind;
  fix: Fix;
  options: MobilePunchOptionsDto;
}): Promise<MyMobileAttendanceDto> => {
  const { userId, kind, fix, options } = input;
  // FIRST, with nothing awaited before it: the tap is still fresh only here.
  const response = await startAuthentication({ optionsJSON: requestOptionsJSON(options) });
  const key = await loadDeviceKey(userId);
  if (key === null) throw new DeviceKeyMissingError();
  const deviceSignature = await signWithDeviceKey(
    userId,
    punchSigningPayload(options.challenge, kind, fix),
  );
  return mobilePunch({
    kind,
    position: wirePosition(fix),
    keyId: key.keyId,
    deviceSignature,
    assertion: assertionWire(response),
  });
};

// ── Reading a failure ───────────────────────────────────────────────────────

const REFUSALS: ReadonlySet<string> = new Set<string>(MOBILE_PUNCH_REFUSALS);

const isRefusal = (value: unknown): value is MobilePunchRefusal =>
  typeof value === 'string' && REFUSALS.has(value);

const nameOf = (error: unknown): unknown =>
  typeof error === 'object' && error !== null
    ? (error as Record<string, unknown>)['name']
    : undefined;

/**
 * Why a punch was turned down, in the contract's words — or null when it was not a refusal (the
 * network, the server failing): those are shown like any other error.
 *
 * - the server's refusal (`MOBILE_PUNCH_REFUSED`): the reason it gave, which it also kept;
 * - the fingerprint prompt closed, timed out or not matched (`NotAllowedError`), or withdrawn
 *   (`AbortError`): `fingerprintFailed` — the browser does not say which, on purpose;
 * - the phone no longer holds the person's key (site data cleared): `deviceMismatch` — to the
 *   server this phone is no longer the approved one, and it has to be registered again.
 */
export const refusalOf = (error: unknown): MobilePunchRefusal | null => {
  if (error instanceof ApiError) {
    if (error.code !== MOBILE_PUNCH_REFUSED) return null;
    const reason = error.details?.[0]?.code;
    return isRefusal(reason) ? reason : null;
  }
  if (error instanceof DeviceKeyMissingError) return 'deviceMismatch';
  const name = nameOf(error);
  if (name === 'NotAllowedError' || name === 'AbortError') return 'fingerprintFailed';
  return null;
};

/** Ask for new options this long before the server stops accepting them: a punch takes seconds. */
const OPTIONS_MARGIN_MS = 20_000;

/** True once `options` are within 20 s of `expiresAt` (or it cannot be read). */
export const optionsExpired = (options: MobilePunchOptionsDto, now: Date): boolean => {
  const remaining = Date.parse(options.expiresAt) - now.getTime();
  return !(remaining > OPTIONS_MARGIN_MS);
};
