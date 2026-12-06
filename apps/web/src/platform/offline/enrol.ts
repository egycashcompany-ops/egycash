// Turning offline use on and off on this phone (offline-mode design §3.3, §3.5, ADR-043 decisions 1,
// 5 and 7), for the welcome page's card (`OfflineEnrolCard.tsx`) and the Security page's section
// (`OfflineSecuritySection.tsx`). Everything it acts on comes in one environment, the app's own by
// default, so `enrol.spec.ts` runs it on `fake-indexeddb` and in-memory fakes.
//
// WHO IS OFFERED IT (`enrolOffer`). Nothing at all while the switch is off for this account:
// `me.offlineEnabled` is the server's word that `auth.offline.enabled` is on for it (on, or off
// with the account in `auth.offline.pilotAccounts`, the pilot accounts of OM10) and that the
// account is eligible (§3.2), and without it neither the card nor the section is drawn. Then
// eligibility (`eligibility.ts`): the installed app on a touch device, with Web Locks, IndexedDB
// and WebCrypto (`offer`), or the same in a browser tab (`installFirst`, whatever the phone's
// passkeys: from S3b installing always gives something). Then, once the passkeys and the platform
// authenticator are known: the fingerprint path where passkeys are switched on and the phone has a
// platform authenticator (`offer`; a person with no passkey is sent to add one on the Security page
// first, `addPasskeyFirst`, whose form asks for the password again); otherwise the PIN
// (`offerPin`, S3b). The screens also fall back to the PIN where the relying party is not the
// page's address, and after a passkey that gave no PRF result (`method.noPrfPin`); one that cannot
// be had, asked twice, offers nothing (`use-offline-phone.ts` `readRelyingParty`).
//
// THE ENROLMENT BY FINGERPRINT (`enrolThisPhone`), in this order:
//   1. the local, discoverable `navigator.credentials.get` with the PRF extension (`prf.ts`
//      `enrolmentKek`), CALLED BEFORE ANYTHING IS AWAITED: older iPhones drop a tap's permission
//      across a network call. Its `rpId` was fetched before the tap. The answer counts only with a
//      PRF result and this account's user handle; its credential becomes the bound one;
//   2. under the Web Lock `ecms-offline-enrol`, so two tabs never enrol at once: a phone that
//      already holds a copy enrols nothing; an evicted copy's grant (the Security section) is
//      revoked first;
//   3. `POST /auth/offline/grants` with `boundCredentialId` (`grant-api.ts`). Refused, nothing was
//      made. Unanswered (no answer, or a `5xx`), the server may have made a grant whose secret this
//      phone never saw: the person's grants are listed and the one marked `current` (this
//      session's; this phone holds no copy, read above) is revoked. If that gets no answer either,
//      the grant stays listed until it expires, or until the next enrolment from this session
//      replaces it (`replaced`, §3.11);
//   4. the copy: the key pair, its private half wrapped under the KEK, and the header with the
//      grant's check secret (`copy.ts` `makeCopy`). If it cannot be made, NOTHING IS LEFT: the
//      database is deleted (unless it is another tab's copy) and the grant revoked; a grant whose
//      revoke got no answer is left as a wipe report (`wipe.ts`), which the next contact sends and
//      the server revokes (`wiped-on-device`), so no grant is orphaned there;
//   5. persistent storage asked for (`requestPersist()`), the offline screens' code warmed, `me`
//      written and the first prefetch run. The copy is made by then: a failure here leaves it, to
//      be filled by the next prefetch.
//
// THE ENROLMENT BY PIN (`enrolThisPhoneWithPin`, S3b), with the PIN typed twice and the current
// password (and the TOTP code where the account has one) given in the same form:
//   1. the PIN, folded to ASCII digits, is refused when it is easy to guess (`pin.ts`
//      `pinWeakness`): then nothing else runs, nothing is calibrated and nothing is sent;
//   2. as step 2 above, under the same Web Lock;
//   3. the phone's PBKDF2 count (`pin.ts` `pinIterations`, started when the form was shown), a
//      fresh 32-byte salt, and the KEK derived from the PIN (`copy-crypto.ts` `kekFromPin`): all
//      BEFORE the issue, so a phone whose WebCrypto fails leaves no grant. The form makes them
//      ahead (`preparePinKey`), once its two PINs agree and are not easy to guess, while the
//      password and the code are typed: the derivation takes about a second by design, and the
//      server takes a TOTP code only within its own 30-second step (no window), so a code typed
//      last must go out as soon as the form is sent, as at the sign-in page. A key made ahead for
//      another PIN, or that failed, is not used: the key is then made here;
//   4. `POST /auth/offline/grants` with `unlockMethod: 'pin'`, the password and the TOTP code: the
//      server's step-up (§3.11). Its refusals (a wrong password or code, a locked account, too many
//      tries) made nothing; an answer that was lost is handled as in step 3 above;
//   5. and 6. as steps 4 and 5 above, the header holding the salt and the count (`makeCopy`).
// The PIN and the password are sent nowhere else and kept nowhere: the password goes in the issue's
// body alone, and the PIN becomes the KEK, which is never stored. Both enrolments share the steps
// from the issue on (`enrolWithKek`).
//
// TURNING IT OFF (`turnOffThisPhone`): when this phone's copy still holds forms in its send queue,
// the person is asked first, with their count read from the header before anything is sent, as the
// sign-out asks (`wipe.unsentWarning`; the owner's decision of 2026-12-06, «أيوه، نفس التحذير»),
// and a cancel changes nothing. Then the queue is sent (S4's runner, `reconnect.ts` `runQueue`),
// then `DELETE /auth/offline/grants/:id` of this phone's own grant (the grant only: the session in
// use stays), then the wipe, with no report since the grant is revoked. A revoke that fails changes
// nothing on the phone.
import {
  asciiDigits,
  type IssuedOfflineGrantDto,
  type IssueOfflineGrant,
  type MeDto,
  type OfflineGrantDto,
} from '@ecms/contracts';
import { type QueryClient } from '@tanstack/react-query';
import { ApiError, getIdleMinutes } from '../../shared/lib/api-client';
import { requestPersist } from '../../shared/lib/idb';
import { queryClient } from '../../shared/lib/query-client';
import { makeCopy, type MakeCopyInput, type PasskeyCopyInput, type PinCopyInput } from './copy';
import { kekFromPin, type Bytes } from './copy-crypto';
import { CopyStoreError, readHeader, type CopyHeader } from './copy-store';
import { type OfflineOffer } from './eligibility';
import { issueOfflineGrant, listOfflineGrants, revokeOfflineGrant } from './grant-api';
import { persistMe } from './persist';
import {
  isPin,
  makePinSalt,
  normalizePin,
  pinIterations,
  pinWeakness,
  type PinFacts,
  type PinWeakness,
} from './pin';
import { prefetchCopy } from './prefetch';
import { PrfError, enrolmentKek, type CredentialsGet, type EnrolmentKek } from './prf';
import { runQueue } from './reconnect';
import { warmChunks } from './warm-chunks';
import {
  discardHalfCopy,
  leaveWipeReport,
  wipeDeviceCopy,
  type WipeOptions,
  type WipeOutcome,
} from './wipe';

/** The Web Lock an enrolment holds from the issue to the copy, so two tabs never enrol at once. */
export const ENROL_LOCK = 'ecms-offline-enrol';

// ── «Not now» ───────────────────────────────────────────────────────────────────────────────────

/** Per account on this phone; the platform sign-out forgets it (S1 item 4, `useSignOut.ts`). */
export const offlineOfferKeyOf = (userId: string): string => `ecms.offlineOffer.${userId}`;

/** «Not now» hides the card for thirty days; after that it shows once more (§3.3). */
export const OFFER_DECLINE_DAYS = 30;
const DAY_MS = 86_400_000;

type OfferStorage = Pick<Storage, 'getItem' | 'setItem'>;

const browserStorage = (): OfferStorage | null => {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
};

/** Whether «not now» still hides the card for this account. Storage refused: it shows. */
export const offlineOfferSuppressed = (
  userId: string,
  now: number = Date.now(),
  storage: OfferStorage | null = browserStorage(),
): boolean => {
  try {
    const stored = storage?.getItem(offlineOfferKeyOf(userId)) ?? null;
    if (stored === null) return false;
    const declinedAt = Number(stored);
    return Number.isFinite(declinedAt) && now - declinedAt < OFFER_DECLINE_DAYS * DAY_MS;
  } catch {
    return false;
  }
};

/** «Not now»: remembered for thirty days, on this phone, for this account. */
export const declineOfflineOffer = (
  userId: string,
  now: number = Date.now(),
  storage: OfferStorage | null = browserStorage(),
): void => {
  try {
    storage?.setItem(offlineOfferKeyOf(userId), String(now));
  } catch {
    // Storage refused: the card shows again next time, which is harmless.
  }
};

// ── Who is offered it ───────────────────────────────────────────────────────────────────────────

/** What the card or the section offers on this phone. */
export type EnrolOffer =
  /** Nothing: the switch off for the account, not eligible here, or not yet known. */
  | 'none'
  /** Add the app to the Home Screen first (`offer.installFirst`). */
  | 'installFirst'
  /** Add a fingerprint or screen-lock sign-in on the Security page first (`offer.addPasskeyFirst`). */
  | 'addPasskeyFirst'
  /** Turn it on here: the fingerprint path (`method.passkey`). */
  | 'offer'
  /**
   * Turn it on here with a PIN (`method.pin`, S3b): passkeys switched off, or no platform
   * authenticator on this phone.
   */
  | 'offerPin';

export interface EnrolOfferInput {
  /** The signed-in account; null without a session (the open copy has none). */
  me: Pick<MeDto, 'offlineEnabled'> | null;
  /** The three conditions of §3.2 (`eligibility.ts` `offlineOffer`). */
  eligibility: OfflineOffer;
  /** Passkeys switched on, and how many the account has; null until known. */
  passkeys: { enabled: boolean; count: number } | null;
  /** A platform authenticator on this phone; null until known. */
  platform: boolean | null;
}

/**
 * What is offered (see the top of this file), in this order: nothing unless the switch is on for
 * the account and eligibility answers; `installFirst` straight from eligibility, the passkeys
 * unasked; `none` while the passkeys or the platform authenticator are still unknown, so nothing
 * flickers on and off while the answers come in; the fingerprint path (`addPasskeyFirst` for an
 * account with no passkey, else `offer`) where passkeys are on and the phone has a platform
 * authenticator; otherwise the PIN (`offerPin`).
 */
export const enrolOffer = ({
  me,
  eligibility,
  passkeys,
  platform,
}: EnrolOfferInput): EnrolOffer => {
  if (me?.offlineEnabled !== true || eligibility === 'none') return 'none';
  if (eligibility === 'installFirst') return 'installFirst';
  if (passkeys === null || platform === null) return 'none';
  if (passkeys.enabled && platform) return passkeys.count === 0 ? 'addPasskeyFirst' : 'offer';
  return 'offerPin';
};

// ── The phone's label ───────────────────────────────────────────────────────────────────────────

/**
 * The label of a phone whose kind the browser does not name. The server needs one; the Security
 * page shows it in the person's language (`account.security.unknownDevice`), never as stored.
 */
export const UNNAMED_DEVICE_LABEL = 'Phone';

/**
 * The label the phone's grant carries on the Security page's list: its kind, from the browser.
 * `touchPoints` is `navigator.maxTouchPoints`: an iPad's Safari and its Home Screen apps name a Mac
 * by default (since iPadOS 13), and only a touch screen tells the two apart.
 */
export const deviceLabelOf = (userAgent: string, touchPoints = 0): string => {
  if (/\biPhone\b/.test(userAgent)) return 'iPhone';
  if (/\biPad\b/.test(userAgent)) return 'iPad';
  if (/\bMacintosh\b/.test(userAgent) && touchPoints > 1) return 'iPad';
  const android = /Android[^;)]*;\s*([^;)]+?)(?:\s+Build\/[^;)]*)?[;)]/.exec(userAgent);
  if (android !== null) {
    const model = android[1]?.trim() ?? '';
    return model === '' || model === 'K' ? 'Android' : `Android · ${model}`.slice(0, 80);
  }
  if (/\bAndroid\b/.test(userAgent)) return 'Android';
  return UNNAMED_DEVICE_LABEL;
};

// ── The enrolment ───────────────────────────────────────────────────────────────────────────────

/** What the enrolment acts on. The app's own by default; the specs pass their own. */
export interface EnrolEnv {
  /** `navigator.credentials.get`. */
  get: CredentialsGet;
  /** Web Locks, or null where the browser has none: then this tab's own turn. */
  locks: Pick<LockManager, 'request'> | null;
  readHeader: () => Promise<CopyHeader | null>;
  issue: (body: IssueOfflineGrant) => Promise<IssuedOfflineGrantDto>;
  revoke: (grantId: string) => Promise<void>;
  /** The person's grants (`GET /auth/offline/grants`), `current` marking this session's. */
  list: () => Promise<OfflineGrantDto[]>;
  makeCopy: (input: MakeCopyInput) => Promise<CopyHeader>;
  deleteDatabase: () => Promise<'deleted' | 'blocked'>;
  /** Leave a grant the phone could not use as a wipe report (`wipe.ts`); false if it could not. */
  leaveReport: (report: { grantId: string; checkSecret: string }) => boolean;
  requestPersist: () => Promise<boolean>;
  warm: () => Promise<unknown>;
  persistMe: (me: MeDto) => Promise<unknown>;
  prefetch: (me: MeDto) => Promise<unknown>;
  /** The inactivity window the last refresh answered, in minutes. */
  idleMinutes: () => number;
  deviceLabel: () => string;
  now: () => number;
  /** This phone's PBKDF2 count for a PIN (`pin.ts` `pinIterations`, once per page). */
  calibrate: () => Promise<number>;
  /** The PIN's KEK (`copy-crypto.ts` `kekFromPin`). */
  deriveKek: (pin: string, pinSalt: Bytes, iterations: number) => Promise<CryptoKey>;
}

const browserLocks = (): Pick<LockManager, 'request'> | null => {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  return typeof locks?.request === 'function' ? locks : null;
};

const browserGet: CredentialsGet = (options) => navigator.credentials.get(options);

export const enrolEnv = (
  given: Partial<EnrolEnv> = {},
  client: QueryClient = queryClient,
): EnrolEnv => ({
  get: given.get ?? browserGet,
  locks: given.locks === undefined ? browserLocks() : given.locks,
  readHeader: given.readHeader ?? readHeader,
  issue: given.issue ?? issueOfflineGrant,
  revoke: given.revoke ?? revokeOfflineGrant,
  list: given.list ?? listOfflineGrants,
  makeCopy: given.makeCopy ?? makeCopy,
  deleteDatabase: given.deleteDatabase ?? (() => discardHalfCopy()),
  leaveReport: given.leaveReport ?? ((report) => leaveWipeReport(report)),
  requestPersist: given.requestPersist ?? requestPersist,
  warm: given.warm ?? (() => warmChunks()),
  persistMe: given.persistMe ?? persistMe,
  prefetch: given.prefetch ?? ((me) => prefetchCopy(client, me)),
  idleMinutes: given.idleMinutes ?? getIdleMinutes,
  deviceLabel:
    given.deviceLabel ??
    (() =>
      typeof navigator === 'undefined'
        ? deviceLabelOf('')
        : deviceLabelOf(navigator.userAgent, navigator.maxTouchPoints)),
  now: given.now ?? Date.now,
  calibrate: given.calibrate ?? (() => pinIterations()),
  deriveKek: given.deriveKek ?? kekFromPin,
});

export type EnrolOutcome =
  /** On: the copy is made, its grant issued. `persisted` is the browser's answer to `persist()`. */
  | { kind: 'enabled'; header: CopyHeader; persisted: boolean }
  /** The person dismissed the prompt: nothing was done, and nothing is said. */
  | { kind: 'cancelled' }
  /** This phone or this passkey gives no PRF result (`method.noPrf`): nothing was done. */
  | { kind: 'noPrf' }
  /** Another account's passkey answered (a shared phone): nothing was done. */
  | { kind: 'otherAccount' }
  /** This phone already holds a copy (another tab turned it on meanwhile): nothing was done. */
  | { kind: 'exists' }
  /** The PIN is easy to guess (`pin.weak`): nothing was done, and nothing was sent. */
  | { kind: 'weakPin'; weakness: PinWeakness }
  /**
   * The prompt, the PIN's derivation, the server (the PIN's step-up refused among them) or the
   * storage failed: no copy is left behind, and no grant this phone could use (see step 3 for a
   * grant whose issue was never answered).
   */
  | { kind: 'failed'; error: unknown };

/** A revoke: done (revoked now, or already gone: `404`), or its own failure. */
type Revoked = { done: true } | { done: false; error: unknown };

const revokeGrant = async (env: EnrolEnv, grantId: string): Promise<Revoked> => {
  try {
    await env.revoke(grantId);
    return { done: true };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return { done: true };
    return { done: false, error };
  }
};

/** The answer was never heard: no answer at all, or a `5xx` after which it may have been done. */
const replyLost = (error: unknown): boolean => !(error instanceof ApiError) || error.status >= 500;

/**
 * An issue whose answer was lost may have made a grant this phone never saw the secret of: it is
 * the one marked `current` (this session's), since this phone holds no copy. Revoked, best effort.
 */
const revokeUnseenGrant = async (env: EnrolEnv): Promise<void> => {
  try {
    const unseen = (await env.list()).find((grant) => grant.current);
    if (unseen !== undefined) await revokeGrant(env, unseen.id);
  } catch {
    // No answer either: it expires, or the next enrolment from this session replaces it.
  }
};

const inLock = async <T>(env: EnrolEnv, work: () => Promise<T>): Promise<T> => {
  if (env.locks === null) return work();
  let ran = false;
  try {
    return await env.locks.request(ENROL_LOCK, () => {
      ran = true;
      return work();
    });
  } catch (error) {
    // A lock the browser refused: this tab's own turn, as without Web Locks.
    if (ran) throw error;
    return work();
  }
};

/** What the prompt's refusal means for the person. */
const refusalOf = (error: unknown): EnrolOutcome => {
  if (!(error instanceof PrfError)) return { kind: 'failed', error };
  if (error.failure === 'cancelled') return { kind: 'cancelled' };
  if (error.failure === 'noPrf') return { kind: 'noPrf' };
  if (error.failure === 'userHandle') return { kind: 'otherAccount' };
  return { kind: 'failed', error };
};

/** What the enrolment may change: the evicted copy's grant, revoked first (§3.5). */
interface EnrolOptions {
  revokeFirst?: string | undefined;
}

/**
 * Step 2, under the lock: a phone that already holds a copy enrols nothing (`exists`), and an
 * evicted copy's grant goes first. Answers the outcome that ends the enrolment, or null to go on.
 */
const claimPhone = async (options: EnrolOptions, env: EnrolEnv): Promise<EnrolOutcome | null> => {
  // One copy per phone.
  if ((await env.readHeader()) !== null) return { kind: 'exists' };
  // An evicted copy's grant (the Security section's `evicted`) goes first, as turning off does.
  // Its failure is the person's to read in the app's own words (the network's, or the server's).
  if (options.revokeFirst !== undefined) {
    const first = await revokeGrant(env, options.revokeFirst);
    if (!first.done) return { kind: 'failed', error: first.error };
  }
  return null;
};

/** The method's part of the copy: everything `makeCopy` takes but the grant and the moment. */
type CopyOfMethod =
  | Omit<PasskeyCopyInput, 'grant' | 'idleMinutes' | 'deviceNow'>
  | Omit<PinCopyInput, 'grant' | 'idleMinutes' | 'deviceNow'>;

/**
 * Steps 3–5 of either method, with its KEK in hand: the issue (`body`), the copy (`copy` and the
 * grant), then persistent storage, the warm, `me` and the first prefetch. Shared so both methods
 * revoke a grant whose answer was lost, and discard a half copy and its grant, the same way.
 */
const enrolWithKek = async (
  me: MeDto,
  body: IssueOfflineGrant,
  copy: CopyOfMethod,
  env: EnrolEnv,
): Promise<EnrolOutcome> => {
  let grant: IssuedOfflineGrantDto;
  try {
    grant = await env.issue(body);
  } catch (error) {
    // Refused: nothing was made. Unanswered: a grant may have been made all the same, whose secret
    // this phone never saw, so it could never use it (step 3).
    if (replyLost(error)) await revokeUnseenGrant(env);
    return { kind: 'failed', error };
  }

  let header: CopyHeader;
  try {
    header = await env.makeCopy({
      ...copy,
      grant,
      idleMinutes: env.idleMinutes(),
      deviceNow: env.now(),
    });
  } catch (error) {
    // No half copy: the database goes, unless the copy in it is another tab's.
    const othersCopy = error instanceof CopyStoreError && error.failure === 'exists';
    if (!othersCopy) await env.deleteDatabase().catch(() => undefined);
    // No orphan grant: revoked now, or reported at the next contact.
    if (!(await revokeGrant(env, grant.grantId)).done) {
      env.leaveReport({ grantId: grant.grantId, checkSecret: grant.checkSecret });
    }
    return othersCopy ? { kind: 'exists' } : { kind: 'failed', error };
  }

  // The copy is made: what follows fills it, and a failure here leaves it as it is.
  const persisted = await env.requestPersist().catch(() => false);
  void env.warm().catch(() => undefined);
  await env.persistMe(me).catch(() => undefined);
  void env.prefetch(me).catch(() => undefined);
  return { kind: 'enabled', header, persisted };
};

/** Steps 2–5, with the passkey's answer in hand. */
const enrolWith = async (
  me: MeDto,
  rpId: string,
  key: EnrolmentKek,
  options: EnrolOptions,
  env: EnrolEnv,
): Promise<EnrolOutcome> => {
  const refused = await claimPhone(options, env);
  if (refused !== null) return refused;
  return enrolWithKek(
    me,
    {
      deviceLabel: env.deviceLabel(),
      unlockMethod: 'passkey',
      boundCredentialId: key.boundCredentialId,
    },
    {
      unlockMethod: 'passkey',
      userId: me.id,
      rpId,
      boundCredentialId: key.boundCredentialId,
      prfSalt: key.prfSalt,
      kek: key.kek,
    },
    env,
  );
};

/**
 * Turn offline use on for this phone by fingerprint (see THE ENROLMENT BY FINGERPRINT, above).
 * `rpId` is the passkeys' relying
 * party, fetched before the tap (`POST /auth/passkeys/authentication/options`). The passkey's
 * `get()` is called before this returns its promise. Never rejects.
 */
export const enrolThisPhone = (
  me: MeDto,
  rpId: string,
  options: EnrolOptions = {},
  given: Partial<EnrolEnv> = {},
): Promise<EnrolOutcome> => {
  const env = enrolEnv(given);
  // Nothing between the tap and `get()`: `enrolmentKek` calls it before its first await.
  const asked = enrolmentKek({ userId: me.id, rpId }, env.get);
  return (async (): Promise<EnrolOutcome> => {
    let key: EnrolmentKek;
    try {
      key = await asked;
    } catch (error) {
      return refusalOf(error);
    }
    try {
      return await inLock(env, () => enrolWith(me, rpId, key, options, env));
    } catch (error) {
      return { kind: 'failed', error };
    }
  })();
};

/**
 * A PIN's key (step 3): the phone's PBKDF2 count, a fresh 32-byte salt, and the KEK derived from
 * `pin` (folded) with them. Never stored: it lives as long as the form or the enrolment holding it.
 */
export interface PreparedPinKey {
  pin: string;
  pinSalt: Bytes;
  pbkdf2Iterations: number;
  kek: CryptoKey;
}

/** Step 3's local work: the count (this page's calibration, awaited), a fresh salt, the KEK. */
const makePinKey = async (
  pin: string,
  env: Pick<EnrolEnv, 'calibrate' | 'deriveKek'>,
): Promise<PreparedPinKey> => {
  const pbkdf2Iterations = await env.calibrate();
  const pinSalt = makePinSalt();
  const kek = await env.deriveKek(pin, pinSalt, pbkdf2Iterations);
  return { pin, pinSalt, pbkdf2Iterations, kek };
};

/**
 * The PIN's key made ahead (see THE ENROLMENT BY PIN, step 3): the form starts it once its two PINs
 * agree and are not easy to guess, so the enrolment sends the TOTP code as soon as the form is sent.
 * `pin` is folded here; one that is not six digits once folded rejects (`RangeError`), as does a
 * derivation that fails. Nothing is sent and nothing is stored.
 */
export const preparePinKey = (
  pin: string,
  given: Partial<Pick<EnrolEnv, 'calibrate' | 'deriveKek'>> = {},
): Promise<PreparedPinKey> => {
  const folded = normalizePin(pin);
  if (!isPin(folded)) return Promise.reject(new RangeError('A PIN is six digits'));
  return makePinKey(folded, enrolEnv(given));
};

/** What the PIN form gives (§3.3 step 3). */
export interface PinEnrolInput {
  /** The PIN as typed (twice, and the same: the form's to check); folded here. */
  pin: string;
  /** The current password: the server's step-up (§3.11). Sent in the issue alone, kept nowhere. */
  password: string;
  /** The TOTP code, where the account has TOTP (`me.totpEnabled`); folded here. */
  totpCode?: string | undefined;
  /** What the person's cached summary tells, for the weak-PIN check. */
  facts: PinFacts;
  /**
   * The key the form made ahead (`preparePinKey`): used when it was made, and for this PIN;
   * otherwise the key is made by the enrolment, before the issue.
   */
  prepared?: Promise<PreparedPinKey> | undefined;
}

/** Steps 2–6 of the PIN's enrolment, with the PIN folded and judged not weak. */
const enrolWithPin = async (
  me: MeDto,
  pin: string,
  input: PinEnrolInput,
  options: EnrolOptions,
  env: EnrolEnv,
): Promise<EnrolOutcome> => {
  const refused = await claimPhone(options, env);
  if (refused !== null) return refused;
  // The count, the salt and the KEK, before the issue: a phone that cannot derive leaves no grant.
  // Made ahead by the form while the password and the code were typed, so the code goes out at
  // once; made here when it was not, or was made for another PIN, or failed.
  const ahead = input.prepared === undefined ? null : await input.prepared.catch(() => null);
  const { pinSalt, pbkdf2Iterations, kek } =
    ahead !== null && ahead.pin === pin ? ahead : await makePinKey(pin, env);
  const totpCode = asciiDigits(input.totpCode ?? '').trim();
  return enrolWithKek(
    me,
    {
      deviceLabel: env.deviceLabel(),
      unlockMethod: 'pin',
      password: input.password,
      ...(totpCode === '' ? {} : { totpCode }),
    },
    { unlockMethod: 'pin', userId: me.id, pinSalt, pbkdf2Iterations, kek },
    env,
  );
};

/**
 * Turn offline use on for this phone with a PIN (see THE ENROLMENT BY PIN, above). `weakPin` when
 * the PIN is easy to guess, with nothing done; a PIN that is not six digits once folded is
 * `failed` (a `RangeError`: the form never sends one). The server's refusals of the step-up are
 * `failed` with their `ApiError`. Never rejects.
 */
export const enrolThisPhoneWithPin = async (
  me: MeDto,
  input: PinEnrolInput,
  options: EnrolOptions = {},
  given: Partial<EnrolEnv> = {},
): Promise<EnrolOutcome> => {
  const pin = normalizePin(input.pin);
  if (!isPin(pin)) return { kind: 'failed', error: new RangeError('A PIN is six digits') };
  const weakness = pinWeakness(pin, input.facts);
  if (weakness !== null) return { kind: 'weakPin', weakness };
  const env = enrolEnv(given);
  try {
    return await inLock(env, () => enrolWithPin(me, pin, input, options, env));
  } catch (error) {
    return { kind: 'failed', error };
  }
};

// ── Turning it off ──────────────────────────────────────────────────────────────────────────────

/** What turning off acts on. The app's own by default; the specs pass their own. */
export interface TurnOffEnv {
  readHeader: () => Promise<CopyHeader | null>;
  /**
   * Asked first when the copy still holds forms in its send queue, with their count: the header's
   * `queueCount`, every form there whatever its state, read before anything is sent (the owner's
   * decision of 2026-12-06: `wipe.unsentWarning`, as the sign-out asks). True goes on; false
   * changes nothing. The Security section passes its dialog; by default nothing is asked.
   */
  confirmUnsent: (unsent: number) => Promise<boolean>;
  /** S4's runner; resolves at once until then. */
  sendQueue: () => Promise<void>;
  revoke: (grantId: string) => Promise<void>;
  wipe: (options: WipeOptions) => Promise<WipeOutcome>;
}

const turnOffEnv = (given: Partial<TurnOffEnv>): TurnOffEnv => ({
  readHeader: given.readHeader ?? readHeader,
  confirmUnsent: given.confirmUnsent ?? (() => Promise.resolve(true)),
  sendQueue: given.sendQueue ?? runQueue,
  revoke: given.revoke ?? revokeOfflineGrant,
  wipe: given.wipe ?? ((options) => wipeDeviceCopy(options)),
});

/**
 * What turning off came to: off; `cancelled`, when the person kept the copy and its unsent forms
 * (nothing changed); or the revoke's failure, after which nothing changed.
 */
export type TurnOffOutcome =
  { kind: 'off' } | { kind: 'cancelled' } | { kind: 'failed'; error: unknown };

/**
 * Turn offline use off on this phone (§3.3 `turnOff`): asked first when forms wait (their count read
 * from the header before anything is sent; a cancel is `cancelled`, with nothing changed), then the
 * queue sent, this phone's grant revoked (the session in use stays), then the copy wiped. `failed`
 * when the revoke got no answer or was refused: then nothing changed. Never rejects.
 */
export const turnOffThisPhone = async (
  given: Partial<TurnOffEnv> = {},
): Promise<TurnOffOutcome> => {
  const env = turnOffEnv(given);
  try {
    let header = await env.readHeader();
    if (header === null) return { kind: 'off' };
    if (header.queueCount > 0) {
      if (!(await env.confirmUnsent(header.queueCount))) return { kind: 'cancelled' };
      // Read again once answered: the copy there now (another tab may have changed it) is the one.
      header = await env.readHeader();
      if (header === null) return { kind: 'off' };
    }
    await env.sendQueue().catch(() => undefined);
    try {
      await env.revoke(header.grantId);
    } catch (error) {
      // Already gone (`404`) is off all the same; anything else changes nothing.
      if (!(error instanceof ApiError && error.status === 404)) return { kind: 'failed', error };
    }
    // The server revoked the grant itself: no report is owed.
    await env.wipe({});
    return { kind: 'off' };
  } catch (error) {
    return { kind: 'failed', error };
  }
};
