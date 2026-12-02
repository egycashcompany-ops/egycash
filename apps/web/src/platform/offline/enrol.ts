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
// and WebCrypto (`offer`), or the same in a browser tab (`installFirst`). Until the PIN (S3b) only
// the fingerprint path is offered, so passkeys must be switched on and the phone must have a
// platform authenticator; otherwise nothing is offered. A person with no passkey is sent to add one
// on the Security page first (`addPasskeyFirst`), whose form asks for the password again.
//
// THE ENROLMENT (`enrolThisPhone`), in this order:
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
// TURNING IT OFF (`turnOffThisPhone`): the queue sent first (S4's runner, `reconnect.ts`
// `runQueue`), then `DELETE /auth/offline/grants/:id` of this phone's own grant (the grant only:
// the session in use stays), then the wipe, with no report since the grant is revoked. A revoke
// that fails changes nothing on the phone.
import {
  type IssuedOfflineGrantDto,
  type IssueOfflineGrant,
  type MeDto,
  type OfflineGrantDto,
} from '@ecms/contracts';
import { type QueryClient } from '@tanstack/react-query';
import { ApiError, getIdleMinutes } from '../../shared/lib/api-client';
import { requestPersist } from '../../shared/lib/idb';
import { queryClient } from '../../shared/lib/query-client';
import { makeCopy, type MakeCopyInput } from './copy';
import { CopyStoreError, readHeader, type CopyHeader } from './copy-store';
import { type OfflineOffer } from './eligibility';
import { issueOfflineGrant, listOfflineGrants, revokeOfflineGrant } from './grant-api';
import { persistMe } from './persist';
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
  /**
   * Nothing: the switch off for the account, not eligible here, no fingerprint path, or not yet
   * known.
   */
  | 'none'
  /** Add the app to the Home Screen first (`offer.installFirst`). */
  | 'installFirst'
  /** Add a fingerprint or screen-lock sign-in on the Security page first (`offer.addPasskeyFirst`). */
  | 'addPasskeyFirst'
  /** Turn it on here: the fingerprint path (`method.passkey`). */
  | 'offer';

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
 * What is offered (see the top of this file). `none` whenever anything is still unknown, so nothing
 * flickers on and off while the answers come in.
 */
export const enrolOffer = ({
  me,
  eligibility,
  passkeys,
  platform,
}: EnrolOfferInput): EnrolOffer => {
  if (me?.offlineEnabled !== true || eligibility === 'none') return 'none';
  // Until S3b, only where the fingerprint path is available (§3.3).
  if (passkeys === null || platform !== true || !passkeys.enabled) return 'none';
  if (eligibility === 'installFirst') return 'installFirst';
  return passkeys.count === 0 ? 'addPasskeyFirst' : 'offer';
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
  /**
   * The prompt, the server or the storage failed: no copy is left behind, and no grant this phone
   * could use (see step 3 for a grant whose issue was never answered).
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

/** Steps 2–5, with the passkey's answer in hand. */
const enrolWith = async (
  me: MeDto,
  rpId: string,
  key: EnrolmentKek,
  options: { revokeFirst?: string | undefined },
  env: EnrolEnv,
): Promise<EnrolOutcome> => {
  // One copy per phone.
  if ((await env.readHeader()) !== null) return { kind: 'exists' };
  // An evicted copy's grant (the Security section's `evicted`) goes first, as turning off does.
  // Its failure is the person's to read in the app's own words (the network's, or the server's).
  if (options.revokeFirst !== undefined) {
    const first = await revokeGrant(env, options.revokeFirst);
    if (!first.done) return { kind: 'failed', error: first.error };
  }

  let grant: IssuedOfflineGrantDto;
  try {
    grant = await env.issue({
      deviceLabel: env.deviceLabel(),
      unlockMethod: 'passkey',
      boundCredentialId: key.boundCredentialId,
    });
  } catch (error) {
    // Refused: nothing was made. Unanswered: a grant may have been made all the same, whose secret
    // this phone never saw, so it could never use it (step 3).
    if (replyLost(error)) await revokeUnseenGrant(env);
    return { kind: 'failed', error };
  }

  let header: CopyHeader;
  try {
    header = await env.makeCopy({
      grant,
      userId: me.id,
      rpId,
      boundCredentialId: key.boundCredentialId,
      prfSalt: key.prfSalt,
      kek: key.kek,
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

/**
 * Turn offline use on for this phone (see THE ENROLMENT, above). `rpId` is the passkeys' relying
 * party, fetched before the tap (`POST /auth/passkeys/authentication/options`). The passkey's
 * `get()` is called before this returns its promise. Never rejects.
 */
export const enrolThisPhone = (
  me: MeDto,
  rpId: string,
  options: { revokeFirst?: string | undefined } = {},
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

// ── Turning it off ──────────────────────────────────────────────────────────────────────────────

/** What turning off acts on. The app's own by default; the specs pass their own. */
export interface TurnOffEnv {
  readHeader: () => Promise<CopyHeader | null>;
  /** S4's runner; resolves at once until then. */
  sendQueue: () => Promise<void>;
  revoke: (grantId: string) => Promise<void>;
  wipe: (options: WipeOptions) => Promise<WipeOutcome>;
}

const turnOffEnv = (given: Partial<TurnOffEnv>): TurnOffEnv => ({
  readHeader: given.readHeader ?? readHeader,
  sendQueue: given.sendQueue ?? runQueue,
  revoke: given.revoke ?? revokeOfflineGrant,
  wipe: given.wipe ?? ((options) => wipeDeviceCopy(options)),
});

/** What turning off came to: off, or the revoke's failure, after which nothing changed. */
export type TurnOffOutcome = { kind: 'off' } | { kind: 'failed'; error: unknown };

/**
 * Turn offline use off on this phone (§3.3 `turnOff`): the queue sent first, this phone's grant
 * revoked (the session in use stays), then the copy wiped. `failed` when the revoke got no answer
 * or was refused: then nothing changed. Never rejects.
 */
export const turnOffThisPhone = async (
  given: Partial<TurnOffEnv> = {},
): Promise<TurnOffOutcome> => {
  const env = turnOffEnv(given);
  try {
    const header = await env.readHeader();
    if (header === null) return { kind: 'off' };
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
