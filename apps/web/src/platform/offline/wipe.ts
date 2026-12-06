// The one wipe of the copy (offline-mode design §3.8, ADR-043 decision 10), and the report of a
// wipe the phone decided itself.
//
// `wipeDeviceCopy()` REMOVES THE COPY AND NOTHING ELSE:
//   · the copy key is dropped from memory (`copy.ts`) and the query cache is cleared, so nothing
//     decrypted stays behind;
//   · the `ecms-offline` database is emptied (`copy-store.ts` `clearCopy`), then deleted. A delete
//     that another connection blocks answers `blocked`: the other tabs are told (`wipe` on the
//     copy's channel) so they close theirs, and it is asked for again. Emptied first, a delete
//     still blocked leaves nothing to read, through that connection or any other, and the browser
//     finishes it once the connection closes;
//   · every other tab is told (`wipe`), so each drops its own key and locks a copy it shows
//     (`offline-lock.ts` `onOfflineMessage`);
//   · the send queue's forms go with it, and so does the plain text this page held of them
//     (`send-queue/queue.ts` `forgetQueuedItems`, S4). Who wipes says so first, never after:
//     `wipe.unsentWarning` before a sign-out made without the network (`signOutOffline`), before
//     one made online while forms wait (`signOutUnsent`, the owner's decision of 2026-12-06),
//     before turning offline use off while forms wait (`enrol.ts` `turnOffThisPhone`, the owner's
//     decision of 2026-12-06, «أيوه، نفس التحذير») and before an account switch; `unlock.lastTry`
//     before the 5th wrong PIN, and `unlock.spent` before a try on a spent count (S3b);
//     `wipe.discarded` on the reason screen of a wipe the server answered (§3.8), and of the PIN
//     limit's (`pinLimit`).
// It NEVER touches `ecms-attendance` (the phone's check-in key, one per phone and not per person),
// the service worker's caches, the theme, the language, or the account's `localStorage` keys: those
// are the sign-out's to clear (S1 item 4, `useSignOut.ts`), not the wipe's.
//
// THE WIPE REPORT (§3.8 step 0). A wipe the phone decides without the server (a deliberate sign-out,
// an account switch, the PIN limit, an open more than 7 days after expiry) leaves
// `localStorage['ecms.offlineWipeReport'] = { grantId, checkSecret }`, read from the header before
// it goes, and nothing personal. It is sent as `POST /auth/offline/check { grantId, checkSecret,
// wiped: true }`, which revokes the grant (`wiped-on-device`): at once when the page is online, as
// the wipe starts and never awaited by it, and otherwise at the next trigger (`reconnect.ts`). It
// is cleared once the check has answered. It never ends a session (that is the pending sign-out's,
// `pending-sign-out.ts`), so a report still waiting after someone else's sign-in only checks.
//
// Who calls the wipe: the deliberate sign-out (`useSignOut.ts`), a `wipe` answer (`reconnect.ts`
// step 4), an account switch (`confirmAccountSwitch`, below), an open more than 7 days after expiry
// (`start.ts`), turning offline use off (`enrol.ts` `turnOffThisPhone`, from the Security section)
// and the PIN limit (`pin.ts`: the 5th wrong PIN, on the unlock screen or in `PendingSendsSheet`,
// leaving the report, sent at once when online). Never the inactivity countdown, and never an auth
// loss: those keep the copy (§8 Q1). An enrolment that failed discards what it made through
// `discardHalfCopy` (below): the copy's database is deleted here and nowhere else.
//
// Everything it acts on comes in one environment, the app's own by default, so `wipe.spec.ts` runs
// it on `fake-indexeddb` and in-memory fakes.
import { type OfflineCheck, type OfflineGrantStatusDto } from '@ecms/contracts';
import { type QueryClient } from '@tanstack/react-query';
import { ApiError } from '../../shared/lib/api-client';
import { idbAvailable } from '../../shared/lib/idb';
import { queryClient } from '../../shared/lib/query-client';
import { dropCopyKey } from './copy';
import { clearCopy, deleteCopyDatabase, readHeader, type CopyHeader } from './copy-store';
import { checkOfflineGrant } from './grant-api';
import { offlineChannel, type OfflineMessage } from './offline-lock';
import { forgetQueuedItems } from './send-queue/queue';

/** Where the report of a wipe the phone decided itself waits to be sent. Nothing personal. */
export const WIPE_REPORT_KEY = 'ecms.offlineWipeReport';

/** The report: the grant the wiped copy held, and its check secret. */
export interface WipeReport {
  grantId: string;
  checkSecret: string;
}

/**
 * How long the wipe waits for the delete it asked for again, once the other tabs were told, before
 * it answers `blocked`. The browser keeps that delete queued behind the blocked one, and runs both
 * once the connection closes, whether the wipe is still waiting or not.
 */
export const BLOCKED_RETRY_WAIT_MS = 3_000;

/** How long the wipe waits for the header (the report's grant) or for the copy to be emptied. */
export const WIPE_STEP_WAIT_MS = 3_000;

/** What the wipe and the report act on. The app's own by default; the specs pass their own. */
export interface WipeEnv {
  readHeader: () => Promise<CopyHeader | null>;
  clearCopy: () => Promise<void>;
  deleteDatabase: () => Promise<'deleted' | 'blocked'>;
  dropKey: () => void;
  client: Pick<QueryClient, 'clear'>;
  /** Tell the other tabs (the copy's channel). */
  broadcast: (message: OfflineMessage) => void;
  /** `localStorage`, or null where storage is refused. */
  storage: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  /** `POST /auth/offline/check`. */
  check: (body: OfflineCheck) => Promise<OfflineGrantStatusDto>;
  wait: (ms: number) => Promise<void>;
}

const browserStorage = (): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null => {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
};

const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export const wipeEnv = (given: Partial<WipeEnv> = {}): WipeEnv => ({
  readHeader: given.readHeader ?? readHeader,
  clearCopy: given.clearCopy ?? clearCopy,
  deleteDatabase: given.deleteDatabase ?? deleteCopyDatabase,
  dropKey: given.dropKey ?? dropCopyKey,
  client: given.client ?? queryClient,
  broadcast: given.broadcast ?? ((message) => offlineChannel()?.post(message)),
  storage: given.storage ?? browserStorage,
  check: given.check ?? checkOfflineGrant,
  wait: given.wait ?? pause,
});

/** `work`, or `fallback` once it fails or has not answered within `ms`. */
export const within = <T>(work: () => Promise<T>, ms: number, fallback: T): Promise<T> =>
  new Promise<T>((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    const done = (value: T): void => {
      clearTimeout(timer);
      resolve(value);
    };
    try {
      work().then(done, () => done(fallback));
    } catch {
      done(fallback);
    }
  });

// ── The report ──────────────────────────────────────────────────────────────────────────────────

const isReport = (value: unknown): value is WipeReport => {
  if (typeof value !== 'object' || value === null) return false;
  const { grantId, checkSecret } = value as Record<string, unknown>;
  return (
    typeof grantId === 'string' &&
    grantId !== '' &&
    typeof checkSecret === 'string' &&
    checkSecret !== '' &&
    Object.keys(value).length === 2
  );
};

/** The report waiting to be sent, or null. One that cannot be read is dropped: it never could be. */
export const readWipeReport = (env: Pick<WipeEnv, 'storage'> = wipeEnv()): WipeReport | null => {
  const storage = env.storage();
  if (storage === null) return null;
  let raw: string | null;
  try {
    raw = storage.getItem(WIPE_REPORT_KEY);
  } catch {
    return null;
  }
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (isReport(parsed)) return { grantId: parsed.grantId, checkSecret: parsed.checkSecret };
  } catch {
    // Not JSON: dropped below.
  }
  try {
    storage.removeItem(WIPE_REPORT_KEY);
  } catch {
    // Storage refused: there is nothing to drop.
  }
  return null;
};

/** Whether a report is waiting to be sent. */
export const hasWipeReport = (env: Pick<WipeEnv, 'storage'> = wipeEnv()): boolean =>
  readWipeReport(env) !== null;

/**
 * Leave the report of a wipe the phone decided itself, or of a grant it could not use (an enrolment
 * whose copy could not be made, whose grant could not be revoked either: `enrol.ts`). Storage
 * refused, nothing can be left.
 */
export const leaveWipeReport = (
  report: WipeReport,
  env: Pick<WipeEnv, 'storage'> = wipeEnv(),
): boolean => {
  try {
    const storage = env.storage();
    if (storage === null) return false;
    storage.setItem(
      WIPE_REPORT_KEY,
      JSON.stringify({ grantId: report.grantId, checkSecret: report.checkSecret }),
    );
    return true;
  } catch {
    return false;
  }
};

/** Drop the report, once the check answered it, unless a newer one (another grant's) replaced it. */
const dropWipeReport = (sent: WipeReport, env: Pick<WipeEnv, 'storage'>): void => {
  const now = readWipeReport(env);
  if (now === null || now.grantId !== sent.grantId) return;
  try {
    env.storage()?.removeItem(WIPE_REPORT_KEY);
  } catch {
    // Storage refused: nothing was left.
  }
};

/**
 * Whether the check answered: any answer the server gave about the report, a refusal of it
 * included (one it refuses as malformed never succeeds). Not: no answer, a `5xx`, or a `408` or
 * `429` (the request was not taken), which leave it for the next trigger.
 */
const answered = (error: unknown): boolean =>
  error instanceof ApiError &&
  error.status >= 400 &&
  error.status < 500 &&
  error.status !== 408 &&
  error.status !== 429;

export type ReportOutcome =
  /** No report was waiting. */
  | 'none'
  /** The check answered it; it is cleared. */
  | 'sent'
  /** No answer: it stays, for the next trigger. */
  | 'kept';

let sending: Promise<ReportOutcome> | null = null;

/**
 * Send the waiting report now (§3.8 step 0): `check { grantId, checkSecret, wiped: true }`, cleared
 * once answered. Only a check: never a logout, whoever is signed in now. One at a time in this tab;
 * never rejects.
 */
export const sendWipeReport = (given: Partial<WipeEnv> = {}): Promise<ReportOutcome> => {
  if (sending !== null) return sending;
  const env = wipeEnv(given);
  const report = readWipeReport(env);
  if (report === null) return Promise.resolve('none');
  const run = (async (): Promise<ReportOutcome> => {
    try {
      await env.check({ grantId: report.grantId, checkSecret: report.checkSecret, wiped: true });
    } catch (error) {
      if (!answered(error)) return 'kept';
    }
    dropWipeReport(report, env);
    return 'sent';
  })()
    .catch((): ReportOutcome => 'kept')
    .finally(() => {
      sending = null;
    });
  sending = run;
  return run;
};

// ── The wipe ────────────────────────────────────────────────────────────────────────────────────

export interface WipeOptions {
  /**
   * The phone decided it without the server (a deliberate sign-out, an account switch, the PIN
   * limit, an open more than 7 days after expiry): leave the report. Not for a `wipe` answer, whose
   * grant the server has already revoked.
   */
  report?: boolean;
  /** Send the report now, as the wipe starts: the page is online. Never awaited by the wipe. */
  sendReport?: boolean;
}

export interface WipeOutcome {
  /**
   * `blocked`: another connection still holds the database. It was emptied first, and the browser
   * deletes it once that connection closes.
   */
  database: 'deleted' | 'blocked';
  /** Whether a report was left. */
  reported: boolean;
}

const deleteWhenFree = async (env: WipeEnv): Promise<'deleted' | 'blocked'> => {
  const ask = (): Promise<'deleted' | 'blocked'> =>
    env.deleteDatabase().catch((): 'blocked' => 'blocked');
  if ((await ask()) === 'deleted') return 'deleted';
  // Every tab of this app closes its connection on `versionchange`; one that holds it open all the
  // same is told again, and the delete is asked for again. That one waits in the browser's queue
  // behind the blocked one, so it is waited for a while, never for ever.
  env.broadcast({ kind: 'wipe' });
  return Promise.race([ask(), env.wait(BLOCKED_RETRY_WAIT_MS).then((): 'blocked' => 'blocked')]);
};

/** Leave the report of `header`'s grant, and send it at once when asked (never awaited). */
const report = (header: CopyHeader, options: WipeOptions, env: WipeEnv): boolean => {
  const left = leaveWipeReport({ grantId: header.grantId, checkSecret: header.checkSecret }, env);
  // At once when online, and never awaited: the wipe goes on whatever the network does.
  if (left && options.sendReport === true) void sendWipeReport(env);
  return left;
};

const wipe = async (options: WipeOptions, env: WipeEnv): Promise<WipeOutcome> => {
  // The report's grant, read before the header goes. One read: a read slower than the wait still
  // leaves the report when it answers, so the grant of a wipe the phone decided is revoked at the
  // next contact even when the header was slow to come (unless another report is waiting by then).
  const read = (async () => env.readHeader())().catch(() => null);
  const header = await within(() => read, WIPE_STEP_WAIT_MS, null);
  let reported = false;
  if (options.report === true) {
    if (header !== null) {
      reported = report(header, options, env);
    } else {
      void read.then((late) => {
        if (late !== null && readWipeReport(env) === null) report(late, options, env);
      });
    }
  }
  // Nothing decrypted stays in memory, the queued forms' plain text included.
  env.dropKey();
  env.client.clear();
  forgetQueuedItems();
  // Emptied first, so a delete another connection blocks leaves nothing to read.
  await within(env.clearCopy, WIPE_STEP_WAIT_MS, undefined);
  env.broadcast({ kind: 'wipe' });
  const database = await deleteWhenFree(env);
  return { database, reported };
};

let wiping: Promise<WipeOutcome> | null = null;

/**
 * Wipe the copy (see the top of this file). Never rejects: a step that fails or hangs is passed,
 * and the delete is the browser's to finish. A second call while one runs shares it.
 */
export const wipeDeviceCopy = (
  options: WipeOptions = {},
  given: Partial<WipeEnv> = {},
): Promise<WipeOutcome> => {
  if (wiping !== null) return wiping;
  const run = wipe(options, wipeEnv(given))
    .catch((): WipeOutcome => ({ database: 'blocked', reported: false }))
    .finally(() => {
      wiping = null;
    });
  wiping = run;
  return run;
};

/**
 * Discard what an enrolment made before it failed (§3.3: a failed enrolment leaves no half copy):
 * the database deleted, as the wipe deletes it, and nothing else. No key was held from it and
 * nothing of it was decrypted, so neither the key nor the cache is touched; no report is owed,
 * since the enrolment revokes its own grant (`enrol.ts`). Never rejects.
 */
export const discardHalfCopy = (given: Partial<WipeEnv> = {}): Promise<'deleted' | 'blocked'> =>
  deleteWhenFree(wipeEnv(given)).catch((): 'blocked' => 'blocked');

// ── Whose copy ──────────────────────────────────────────────────────────────────────────────────

/**
 * The header of the copy on this phone when it is `userId`'s; null when there is none or it is
 * another account's (or no account is given); `unreadable` when the header cannot be read in time,
 * which the sign-out of an account that can hold a copy reads as its own (`useSignOut.ts`: it
 * fails closed). A browser with no IndexedDB at all holds no copy.
 */
export const copyOfAccount = async (
  userId: string | null,
  given: Partial<Pick<WipeEnv, 'readHeader'>> = {},
): Promise<CopyHeader | null | 'unreadable'> => {
  if (userId === null) return null;
  if (given.readHeader === undefined && !idbAvailable()) return null;
  const header = await within<CopyHeader | null | 'unreadable'>(
    given.readHeader ?? readHeader,
    WIPE_STEP_WAIT_MS,
    'unreadable',
  );
  if (header === 'unreadable') return header;
  return header !== null && header.userId === userId ? header : null;
};

// ── The account switch ──────────────────────────────────────────────────────────────────────────

/**
 * One copy per phone (§3.8): another account signed in where this phone holds a copy, and the
 * person confirmed `switchAccount`. The copy goes, with its report sent at once (a sign-in has just
 * reached the server). A cancel logs the new session out (`useSignOut.ts` `cancelAccountSwitch`)
 * and leaves the copy as it is.
 */
export const confirmAccountSwitch = (given: Partial<WipeEnv> = {}): Promise<WipeOutcome> =>
  wipeDeviceCopy({ report: true, sendReport: true }, given);
