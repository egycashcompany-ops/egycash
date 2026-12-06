// The copy's life on this phone (offline-mode design §3.3–§3.5, §3.9, ADR-043 decisions 4–6): made
// at enrolment, unlocked, locked, expired; and the one place its key is held.
//
// MADE (`makeCopy`, S3a.4's enrolment calls it once the grant is issued): the copy key pair, its
// private half wrapped under the KEK the unlock method released, and the plain header written
// beside it (`copy-store.ts` `createCopy`) with that method's own fields: for the fingerprint, the
// passkey's (`prf.ts` `enrolmentKek`: the relying party, the bound credential and the PRF salt);
// for the PIN (S3b), the PBKDF2 salt and the count the phone calibrated (`pin.ts`). The 72 hours
// start from the issue's own answer (`clock.ts` `timingAtContact`). Enrolment does not keep the
// key: nothing needs it until an unlock, and a key held is a key that can be used.
//
// UNLOCKED, in two steps, so the one touch of the sign-in page (S3a.4) can take the first alone:
//   · `unwrapKey(kek)` opens the wrapped private half with the KEK and holds it here, as a
//     NON-EXTRACTABLE `CryptoKey` that only derives bits, in memory only. No status changes.
//   · `openCopy()` runs the clock rules (§3.9: expired, suspect clock, more than 7 days past expiry
//     all refuse, and expiry deletes the reads), raises the high water, decrypts and hydrates `me`
//     and the query records (`persist.ts` `hydrateCopy`), hands the banner its facts (the timing
//     and the oldest update hydrated, `open-copy.ts`), and only then sets the status `offline`.
//     Any refusal or failure drops the key: the copy stays locked, with nothing decrypted. So
//     does an open that finds the status no longer `locked`, unless the status is one that may
//     hold the key (`KEY_HOLDERS`: a session, or the copy already open).
//   `unlockCopy(header, get)` is the unlock screen's whole tap for a fingerprint copy: the
//   passkey's KEK, then both steps. A PIN copy's is `pin.ts` `unlockCopyWithPin`, which counts the
//   tries around the same two steps.
//
// LOCKED (`offline-lock.ts`): the status `locked`, the key dropped here, the cache cleared. The key is
// also dropped whenever the status leaves `signedIn` or `offline` (`start.ts`), and by a wipe.
//
// EXPIRED (`expireCopy`, §3.9): the header marked `expired`, then `me` and the query records
// deleted; the key wraps, the queue and the drafts kept, so the same person's forms are still sent
// after their next online sign-in. Marked first, so no write lands in a copy whose reads are going.
//
// The KEK, the PRF result and the PIN are never stored, and never held here: the KEK is a
// non-extractable key that lives only as long as the call that uses it (or, for a PIN's enrolment,
// the PIN form that made it ahead, `enrol.ts` `preparePinKey`).
import { type IssuedOfflineGrantDto, type MeDto } from '@ecms/contracts';
import { type QueryClient } from '@tanstack/react-query';
import { type UnknownAction } from '@reduxjs/toolkit';
import { queryClient } from '../../shared/lib/query-client';
import { store } from '../../store';
import { copyUnlocked, type AuthStatus } from '../../store/authSlice';
import { raiseHighWater, readClock, timingAtContact, type ClockReading } from './clock';
import { makeCopyKey, unwrapCopyKey, type Bytes, type CopyKey } from './copy-crypto';
import {
  CopyStoreError,
  HEADER_VERSION,
  createCopy,
  deleteRecords,
  listRecordKeys,
  readHeader,
  recordKeys,
  updateHeader,
  type CopyHeader,
  type RecordKey,
} from './copy-store';
import { forgetOpenCopy, showOpenCopy } from './open-copy';
import { hydrateCopy } from './persist';
import { unlockKek, type CredentialsGet } from './prf';

/** The session store, as the copy reads and moves it. */
export interface AuthStore {
  getState: () => { auth: { status: AuthStatus } };
  dispatch: (action: UnknownAction) => unknown;
}

/** What the copy's life acts on: the app's own by default; the specs pass their own. */
export interface CopyEnv {
  client: QueryClient;
  store: AuthStore;
  /** The phone's clock, ms since the epoch. */
  now: () => number;
}

const copyEnv = (given: Partial<CopyEnv> = {}): CopyEnv => ({
  client: given.client ?? queryClient,
  store: given.store ?? store,
  now: given.now ?? Date.now,
});

// ── The key holder ──────────────────────────────────────────────────────────────────────────────

/**
 * The statuses under which the key may stay held (§3.4): a session (S3a.4's one touch) and the
 * open copy. It is dropped whenever the status leaves them (`start.ts`), and an unlock under way
 * keeps it under no other once its open answers.
 */
export const KEY_HOLDERS: readonly AuthStatus[] = ['signedIn', 'offline'];

/** The copy key while it is held, and the grant whose copy it opens. */
let held: { key: CopyKey; grantId: string } | null = null;
/** Counts every hold and every drop, so an unlock under way sees a lock that came meanwhile. */
let holdings = 0;

/** The copy key, while held: the non-extractable private half and the public half beside it. */
export const heldCopyKey = (): CopyKey | null => held?.key ?? null;

/** Drop the copy key: at a lock, a wipe, and whenever the status leaves `signedIn` or `offline`. */
export const dropCopyKey = (): void => {
  // Nothing is open once the key is gone: the banner's facts go with it (`open-copy.ts`).
  forgetOpenCopy();
  if (held === null) return;
  held = null;
  holdings += 1;
};

const holdCopyKey = (key: CopyKey, grantId: string): number => {
  held = { key, grantId };
  holdings += 1;
  return holdings;
};

// ── Made ────────────────────────────────────────────────────────────────────────────────────────

/** What enrolment brings to make the copy, whatever its method (§3.3 steps 4 and 5). */
interface MakeCopyBase {
  /** The issue's answer: the grant, its check secret (kept here only), and the anchor. */
  grant: Pick<IssuedOfflineGrantDto, 'grantId' | 'checkSecret' | 'serverTime' | 'expiresAt'>;
  userId: string;
  /** The KEK the method released; the private half is wrapped under it. */
  kek: CryptoKey;
  /** The inactivity window the last refresh answered (`getIdleMinutes()`), for the offline lock. */
  idleMinutes: number;
  /** The phone's time of the issue's answer; now by default. */
  deviceNow?: number;
}

/** A fingerprint copy (§3.3 step 2): what the passkey's answer gave (`prf.ts` `enrolmentKek`). */
export interface PasskeyCopyInput extends MakeCopyBase {
  unlockMethod?: 'passkey';
  rpId: string;
  /** The passkey whose PRF result releases the KEK. */
  boundCredentialId: string;
  prfSalt: Bytes;
}

/** A PIN copy (§3.3 step 3, S3b): the PBKDF2 salt and the count this phone calibrated. */
export interface PinCopyInput extends MakeCopyBase {
  unlockMethod: 'pin';
  pinSalt: Bytes;
  pbkdf2Iterations: number;
}

export type MakeCopyInput = PasskeyCopyInput | PinCopyInput;

/** The header's fields of the copy's method, and none of the other's. */
const methodFields = (
  input: MakeCopyInput,
): Pick<
  CopyHeader,
  'unlockMethod' | 'rpId' | 'boundCredentialId' | 'prfSalt' | 'pinSalt' | 'pbkdf2Iterations'
> =>
  input.unlockMethod === 'pin'
    ? { unlockMethod: 'pin', pinSalt: input.pinSalt, pbkdf2Iterations: input.pbkdf2Iterations }
    : {
        unlockMethod: 'passkey',
        rpId: input.rpId,
        boundCredentialId: input.boundCredentialId,
        prfSalt: input.prfSalt,
      };

/**
 * Make the copy (§3.3 step 5): the key pair, its private half wrapped under `kek`, and the header
 * with the method's own fields. Refused (`CopyStoreError` `exists`) when the phone already holds
 * one. Answers the header written.
 */
export const makeCopy = async (input: MakeCopyInput): Promise<CopyHeader> => {
  const { wrapped } = await makeCopyKey(input.kek);
  const header: CopyHeader = {
    v: HEADER_VERSION,
    grantId: input.grant.grantId,
    checkSecret: input.grant.checkSecret,
    userId: input.userId,
    chunksBuild: null,
    ...methodFields(input),
    ...wrapped,
    ...timingAtContact(input.grant, input.deviceNow ?? Date.now()),
    expired: false,
    idleMinutes: input.idleMinutes,
    failedPinAttempts: 0,
    pinRetryNotBefore: null,
    queueCount: 0,
  };
  await createCopy(header);
  return header;
};

// ── Unlocked ────────────────────────────────────────────────────────────────────────────────────

/**
 * Open the wrapped copy key with `kek` and hold it, non-extractable, in memory; the status does not
 * change. Rejects with `CopyStoreError` `noCopy` without a copy, and `CopyCryptoError` `unwrap`
 * when the KEK is not the copy's.
 */
export const unwrapKey = async (kek: CryptoKey): Promise<void> => {
  const header = await readHeader();
  if (header === null) throw new CopyStoreError('noCopy');
  holdCopyKey(await unwrapCopyKey(header, kek), header.grantId);
};

export type OpenRefusal =
  /** No copy key is held: `unwrapKey` first. */
  | 'noKey'
  /** The status is not `locked`: a session, or a copy already open. */
  | 'notLocked'
  /** The phone holds no copy (wiped meanwhile). */
  | 'noCopy'
  /** The phone's clock is suspect (`clock`): nothing deleted. */
  | 'clock'
  /** The 72 hours are over (`expiry.ended`): the reads are deleted. */
  | 'expired'
  /** More than 7 days past expiry: the reads are deleted, and the whole copy goes (S3a.4). */
  | 'wipe'
  /** No `me` of the copy's account opens (`notSaved`). */
  | 'notSaved'
  /** `me` was saved by a build whose shape this one does not declare (`afterUpdate`). */
  | 'afterUpdate'
  /** The copy was locked while it was being opened. */
  | 'locked';

export type OpenOutcome =
  | {
      outcome: 'opened';
      me: MeDto;
      hydrated: RecordKey[];
      notHydrated: RecordKey[];
      reading: ClockReading;
    }
  | { outcome: OpenRefusal; reading: ClockReading | null };

/** A query record's key is this prefix and the query's hash (`persist.ts`). */
const QUERY_RECORD = 'query:';

const refused = (outcome: OpenRefusal, reading: ClockReading | null = null): OpenOutcome => {
  dropCopyKey();
  return { outcome, reading };
};

/**
 * At expiry (§3.9): mark the header `expired`, then delete `me` and the query records. The key
 * wraps, the queue and the drafts stay. Answers whether there was a copy to expire.
 */
export const expireCopy = async (): Promise<boolean> => {
  const header = await updateHeader(() => ({ expired: true }));
  if (header === null) return false;
  await deleteRecords([recordKeys.me, ...(await listRecordKeys('query:'))]);
  return true;
};

/** The oldest `dataUpdatedAt` of the hydrated query records, as the cache now holds them. */
const oldestUpdate = (client: QueryClient, hydrated: readonly RecordKey[]): number | null => {
  let oldest: number | null = null;
  for (const key of hydrated) {
    if (!key.startsWith(QUERY_RECORD)) continue;
    const at = client.getQueryCache().get(key.slice(QUERY_RECORD.length))?.state.dataUpdatedAt ?? 0;
    if (at > 0 && (oldest === null || at < oldest)) oldest = at;
  }
  return oldest;
};

/** The records opened, ready to show; or the outcome that ends the open without them. */
type Opened =
  | { done: OpenOutcome }
  | {
      header: CopyHeader;
      reading: ClockReading;
      hydration: Extract<Awaited<ReturnType<typeof hydrateCopy>>, { outcome: 'opened' }>;
    };

/**
 * The open's reads, with `holding` and the status `locked`: the header, the clock rules, the high
 * water, then hydration (`hydrating` is told just before it starts). Refusals answer `done`.
 */
const openRecords = async (
  env: CopyEnv,
  holding: NonNullable<typeof held>,
  hydrating: () => void,
): Promise<Opened> => {
  const header = await readHeader();
  if (header === null) return { done: refused('noCopy') };
  if (header.grantId !== holding.grantId) return { done: refused('noKey') };

  // The clock rules (§3.9), at unlock.
  const now = env.now();
  const reading = readClock(header, now);
  if (reading.verdict === 'clock') return { done: refused('clock', reading) };
  if (reading.verdict === 'expired' || reading.verdict === 'wipe') {
    dropCopyKey();
    await expireCopy();
    return { done: { outcome: reading.verdict, reading } };
  }
  if (
    (await updateHeader((stored) => ({ highWaterDeviceAt: raiseHighWater(stored, now) }))) === null
  ) {
    return { done: refused('noCopy', reading) };
  }

  hydrating();
  const hydration = await hydrateCopy(env.client, holding.key);
  if (hydration.outcome !== 'opened') return { done: refused(hydration.outcome, reading) };
  return { header, reading, hydration };
};

const open = async (env: CopyEnv): Promise<OpenOutcome> => {
  const holding = held;
  const mine = holdings;
  if (holding === null) return { outcome: 'noKey', reading: null };
  const before = env.store.getState().auth.status;
  if (before !== 'locked') {
    // Only a status that may hold the key keeps it: a session (S3a.4's one touch) or the copy
    // already open. Any other (signed out while the prompt was open, the screen gone) drops the
    // key the tap unwrapped; `start.ts` never would, since the status has already left both.
    if (KEY_HOLDERS.includes(before)) return { outcome: 'notLocked', reading: null };
    return refused('notLocked');
  }

  let hydrated = false;
  let opened: Opened;
  try {
    opened = await openRecords(env, holding, () => {
      hydrated = true;
    });
  } catch (error) {
    // Any failure is a refusal too (an IndexedDB error, a record that would not open): the key
    // goes, and so does whatever hydration put in the cache before it failed, unless a session
    // came meanwhile, whose cache holds its own reads.
    if (hydrated && env.store.getState().auth.status !== 'signedIn') env.client.clear();
    dropCopyKey();
    throw error;
  }
  if ('done' in opened) return opened.done;
  const { header, reading, hydration } = opened;

  // A lock (or a drop) came while the records were opened: what was hydrated goes with it.
  const status = env.store.getState().auth.status;
  if (holdings !== mine || status !== 'locked') {
    if (status !== 'signedIn') {
      env.client.clear();
      dropCopyKey();
    }
    return { outcome: holdings !== mine ? 'locked' : 'notLocked', reading };
  }
  // What the banner says around the open copy (`open-copy.ts`): its timing, and the oldest update
  // of what was hydrated. Handed over before the status changes, so the first page drawn has them.
  showOpenCopy({
    timing: {
      lastContactServerAt: header.lastContactServerAt,
      lastContactDeviceAt: header.lastContactDeviceAt,
      expiresAt: header.expiresAt,
      highWaterDeviceAt: header.highWaterDeviceAt,
      expired: header.expired,
    },
    lastUpdatedAt: oldestUpdate(env.client, hydration.hydrated),
  });
  env.store.dispatch(copyUnlocked(hydration.me));
  return {
    outcome: 'opened',
    me: hydration.me,
    hydrated: hydration.hydrated,
    notHydrated: hydration.notHydrated,
    reading,
  };
};

/** The open under way, if one is: a second tap waits for the first. */
let opening: Promise<OpenOutcome> | null = null;

/**
 * Open the copy whose key `unwrapKey` holds (§3.4): the clock rules, then hydration, then the
 * status `offline`. Any refusal drops the key and leaves the copy locked; `expired` and `wipe`
 * also delete its reads (`expireCopy`). A rejection drops the key, and what was hydrated, first.
 */
export const openCopy = (env?: Partial<CopyEnv>): Promise<OpenOutcome> => {
  if (opening !== null) return opening;
  const run = open(copyEnv(env)).finally(() => {
    opening = null;
  });
  opening = run;
  return run;
};

/**
 * The unlock screen's tap (§3.4): the passkey's KEK (`prf.ts`, whose `get()` is called before
 * anything here is awaited), the key unwrapped, and the copy opened. `header` is read before the
 * tap. Rejects as `unlockKek` and `unwrapKey` do; otherwise answers `openCopy`'s outcome.
 */
export const unlockCopy = async (
  header: CopyHeader,
  get: CredentialsGet,
  env?: Partial<CopyEnv>,
): Promise<OpenOutcome> => {
  const kek = await unlockKek(header, get);
  await unwrapKey(kek);
  return openCopy(env);
};
