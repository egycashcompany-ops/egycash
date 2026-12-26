// The three ceremonies the phone runs: registering itself, confirming itself, and punching.
//
// REGISTERING binds three things the server checks on every punch afterwards: the phone's own key
// (made here, kept here, `device-key.ts` — one key a phone, whoever signs in), the fingerprint
// credential made on the same phone, and what the phone says it is, for HR's list of registered
// phones. There is no approval step: the first phone a person registers is theirs at once (owner,
// 2026-11-30), a second one is refused until HR removes the first, and a phone that is already
// another employee's registered phone is refused too.
//
// CONFIRMING is the registered phone in a browser that does not hold its key (`device-key.ts` says
// how that happens): the fingerprint credential of the registration answers, and this browser's key
// takes the old one's place. Another phone holds no such credential, so it cannot.
//
// PUNCHING proves each of them again: the fingerprint answers a challenge bound to this person and
// this kind of punch, and the phone's key signs that same challenge together with the position, so
// neither half can be replayed with the other half from somewhere else.
//
// THE ORDER IN `runPunch` AND `confirmThisPhone` IS LOAD-BEARING. iOS shows the fingerprint prompt only to a call that
// still carries the person's tap; anything awaited first — a request, even a storage read — can
// spend it, and the prompt then fails as «not allowed». So the challenge is fetched BEFORE the tap
// (the card holds fresh options and replaces them before they expire, `optionsExpired`), and the
// prompt is the first thing the tap does. Everything else comes after it — and no other challenge
// is asked for until the punch has its answer (`shouldAskAhead`): a newer one replaces it.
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
  MOBILE_DEVICE_ALREADY_REGISTERED,
  MOBILE_DEVICE_TAKEN,
  MOBILE_PUNCH_REFUSALS,
  MOBILE_PUNCH_REFUSED,
  round6,
  type MobileDeviceCreationOptionsDto,
  type MobilePunch,
  type MobilePunchKind,
  type MobilePunchOptionsDto,
  type MobilePunchRefusal,
  type MobilePunchResultDto,
  type MyMobileAttendanceDto,
  type RegisterMobileDevice,
} from '@ecms/contracts';
import { ApiError } from '../../../../../shared/lib/api-client';
import { requestPersist } from '../../../../../shared/lib/idb';
import {
  confirmMobileDevice,
  mobileDeviceOptions,
  mobilePunch,
  registerMobileDevice,
} from '../mobile-attendance-api';
import {
  DeviceKeyMissingError,
  ensureDeviceKey,
  loadDeviceKey,
  signWithDeviceKey,
  type DeviceKeyInfo,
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

/**
 * A platform credential (the phone's own fingerprint, never a security key or another phone), not
 * discoverable, with the fingerprint required — exactly as the server asked for it.
 */
const creationOptionsJSON = (
  options: MobileDeviceCreationOptionsDto,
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
 * How a registration ended, when it did not fail:
 *   registered        — this phone is the person's phone now; `day` is the card's new state;
 *   alreadyRegistered — the server already holds a phone for this person (registered from another
 *                       phone or tab since the card last read the day): nothing was bound here, and
 *                       the card reads the day again to say which phone it is;
 *   phoneTaken        — this phone is another employee's registered phone: nothing was bound, and
 *                       HR has to remove that registration before it can be this person's;
 *   noStorage         — this browser cannot keep a key, so no try here can help: another browser
 *                       on the phone can. No fingerprint was asked for, and nothing was sent;
 *   notConfirmed      — the phone or its browser gave no fingerprint: the prompt was closed, or
 *                       this browser cannot open one. Nothing was sent; `error` is what it failed
 *                       with.
 */
export type RegisterOutcome =
  | { outcome: 'registered'; day: MyMobileAttendanceDto }
  | { outcome: 'alreadyRegistered' }
  | { outcome: 'phoneTaken' }
  | { outcome: 'noStorage' }
  | { outcome: 'notConfirmed'; error: unknown };

/** The server's «this person already has a registered phone», at either step of the ceremony. */
export const isAlreadyRegistered = (error: unknown): boolean =>
  error instanceof ApiError && error.code === MOBILE_DEVICE_ALREADY_REGISTERED;

/** The server's «this phone is another employee's registered phone». */
export const isPhoneTaken = (error: unknown): boolean =>
  error instanceof ApiError && error.code === MOBILE_DEVICE_TAKEN;

/**
 * «Register this phone»: this phone's key (made the first time, the same one after), a fingerprint
 * credential made against the server's challenge, and the registration itself — active at once, no
 * approval. A person who already has a phone, or a phone that is already somebody else's, is told
 * so by the server, which is an outcome, not a failure; so is a phone that gave no answer. What a
 * request failed with (the network, another refusal of the server's) is thrown.
 */
export const registerThisPhone = async (): Promise<RegisterOutcome> => {
  try {
    const options = await mobileDeviceOptions();
    let key: DeviceKeyInfo;
    try {
      key = await ensureDeviceKey();
    } catch {
      return { outcome: 'noStorage' };
    }
    let response: RegistrationResponseJSON;
    try {
      response = await startRegistration({ optionsJSON: creationOptionsJSON(options) });
    } catch (error) {
      return { outcome: 'notConfirmed', error };
    }
    const { label, platform } = await describeThisDevice();
    const day = await registerMobileDevice({
      keyId: key.keyId,
      publicKey: key.publicKey,
      credential: registrationWire(response),
      label,
      platform,
    });
    return { outcome: 'registered', day };
  } catch (error) {
    if (isAlreadyRegistered(error)) return { outcome: 'alreadyRegistered' };
    if (isPhoneTaken(error)) return { outcome: 'phoneTaken' };
    throw error;
  }
};

/**
 * How a confirmation ended, when no request failed:
 *   confirmed    — the registration now holds this browser's key (`keyId`), beside the card's new
 *                  state;
 *   notConfirmed — the phone itself gave no answer: the prompt was closed, or this is another
 *                  phone, which holds no such credential (the browser does not say which, on
 *                  purpose). Nothing was sent;
 *   noStorage    — this browser cannot keep a key, so no try here can help and
 *                  neither can HR: another browser on the phone can. Nothing was sent;
 *   phoneTaken   — this browser's key is another employee's registered phone: nothing changed.
 */
export type ConfirmOutcome =
  | { outcome: 'confirmed'; keyId: string; day: MyMobileAttendanceDto }
  | { outcome: 'notConfirmed' }
  | { outcome: 'noStorage' }
  | { outcome: 'phoneTaken' };

/**
 * «هذا موبايلي المسجّل». `options` were fetched before the tap, as a punch's are. What a request
 * failed with (the network, a refusal of the server's) is thrown.
 */
export const confirmThisPhone = async (options: MobilePunchOptionsDto): Promise<ConfirmOutcome> => {
  let response: Awaited<ReturnType<typeof startAuthentication>>;
  try {
    // FIRST, with nothing awaited before it: the tap is still fresh only here.
    response = await startAuthentication({ optionsJSON: requestOptionsJSON(options) });
  } catch {
    return { outcome: 'notConfirmed' };
  }
  let key: DeviceKeyInfo;
  try {
    key = await ensureDeviceKey();
  } catch {
    return { outcome: 'noStorage' };
  }
  const { label } = await describeThisDevice();
  try {
    const day = await confirmMobileDevice({
      keyId: key.keyId,
      publicKey: key.publicKey,
      assertion: assertionWire(response),
      label,
    });
    return { outcome: 'confirmed', keyId: key.keyId, day };
  } catch (error) {
    if (isPhoneTaken(error)) return { outcome: 'phoneTaken' };
    throw error;
  }
};

/**
 * The fix with its time moved onto the server's clock. The phone stamps a fix with its own clock,
 * and the server judges a fix's age by its own (`positionRefusal`: more than 30 s ahead or 2 min
 * behind is no position). A phone whose clock was set by hand a minute fast would have every
 * punch refused as «location unavailable» while the card said the location was found. The card
 * knows how far apart the two clocks are (`serverOffsetMs`, from the server's last answer), so the
 * time is moved by that before it is signed and sent — the signature covers what is sent, and the
 * server's checks stay as they are.
 */
export const onServerClock = (fix: Fix, serverOffsetMs: number): Fix =>
  Number.isFinite(serverOffsetMs) && serverOffsetMs !== 0
    ? { ...fix, fixedAt: new Date(fix.fixedAt.getTime() + serverOffsetMs) }
    : fix;

/**
 * One punch. `options` were fetched before the tap (see the note at the top) and must not have
 * expired; `fix` is the position the card showed the person when they tapped, on the phone's
 * clock; `serverOffsetMs` is the server's clock minus the phone's; `workDate` is the day the card
 * offered the punch for — the server writes nothing when a punch made now belongs to another
 * (`stale`).
 *
 * Throws what went wrong: a refusal the server kept (`refusalOf` reads it), a cancelled or failed
 * fingerprint, or `DeviceKeyMissingError` when this phone no longer holds its key.
 */
export const runPunch = async (input: {
  kind: MobilePunchKind;
  fix: Fix;
  options: MobilePunchOptionsDto;
  workDate?: string;
  serverOffsetMs?: number;
}): Promise<MobilePunchResultDto> => {
  const { kind, options } = input;
  const fix = onServerClock(input.fix, input.serverOffsetMs ?? 0);
  // FIRST, with nothing awaited before it: the tap is still fresh only here.
  const response = await startAuthentication({ optionsJSON: requestOptionsJSON(options) });
  const key = await loadDeviceKey();
  if (key === null) throw new DeviceKeyMissingError();
  const deviceSignature = await signWithDeviceKey(
    punchSigningPayload(options.challenge, kind, fix),
  );
  const result = await mobilePunch({
    kind,
    position: wirePosition(fix),
    keyId: key.keyId,
    deviceSignature,
    assertion: assertionWire(response),
    ...(input.workDate === undefined ? {} : { workDate: input.workDate }),
  });
  // The key is in use: ask again that the browser keep it. Never awaited (`ensureDeviceKey`).
  void requestPersist();
  return result;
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
 * - the phone no longer holds its key (site data cleared): `deviceMismatch` — the card reads the
 *   key again and offers the person to confirm the phone (`confirmThisPhone`).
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

/**
 * True once `options` are within 20 s of `expiresAt` (or it cannot be read). `expiresAt` is the
 * server's clock, so `now` must be too — the phone's time plus `serverOffsetMs`: on a phone five
 * minutes fast every challenge would look expired the moment it arrived, and each tap would wait
 * for a new one, a round trip that can cost iOS the tap the fingerprint prompt needs.
 */
export const optionsExpired = (options: MobilePunchOptionsDto, now: Date): boolean => {
  const remaining = Date.parse(options.expiresAt) - now.getTime();
  return !(remaining > OPTIONS_MARGIN_MS);
};

/** What a challenge is asked for: one punch of a kind, or the phone confirming itself. */
export type ChallengeFor = MobilePunchKind | 'confirm';

/** After a failed ask ahead of the tap, wait this long before the next (the tap asks at once). */
export const OPTIONS_RETRY_MS = 30_000;

/**
 * Whether the card should ask for a challenge ahead of the tap, now.
 *
 * NEVER WHILE THE CARD IS BUSY. The server keeps one challenge per session and kind, and the newer
 * replaces the older. With the fingerprint prompt open, the answer on its way is to the challenge
 * the tap took; asking for another then drops that one, and the finger the phone accepted is
 * refused (`fingerprintFailed`). The card re-reads its clock every five seconds, so before this
 * rule any prompt still open at the next reading was refused (December 2026).
 */
export const shouldAskAhead = (input: {
  /** There is something to answer a challenge for, and the page is in front of the person. */
  ready: boolean;
  visible: boolean;
  online: boolean;
  /** Preparing, or the fingerprint prompt open. */
  busy: boolean;
  /** An ask is already on its way. */
  asking: boolean;
  kind: ChallengeFor | null;
  held: { kind: ChallengeFor; options: MobilePunchOptionsDto } | null;
  /** The server's time now: `expiresAt` is on its clock. */
  onServer: Date;
  sinceFailureMs: number;
}): boolean => {
  if (input.busy || input.asking) return false;
  // Not while not online: the ask would fail, and its failure would hold the next one back.
  if (!input.ready || !input.visible || !input.online || input.kind === null) return false;
  const { held } = input;
  if (held !== null && held.kind === input.kind && !optionsExpired(held.options, input.onServer)) {
    return false;
  }
  return input.sinceFailureMs >= OPTIONS_RETRY_MS;
};
