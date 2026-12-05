// Sending the queue (offline-mode design §3.7, §3.8, ADR-043 decision 9): the forms that waited on
// the phone go to the server once a session is live again, each under its own id.
//
// WHERE. Only from an open page with a live session for the copy's account: the status `signedIn`
// (after a renewal or a sign-in) and `me.id === header.userId`, while the page is online (not
// online, a send could only fail: the return to `online` runs the reconnect, which sends). Never from the service worker,
// which holds no token and never touches `/api/`; there is no Background Sync. So after a drop
// longer than the inactivity window nothing is sent until the person has confirmed it is them:
// the server closed the session, and the one fingerprint touch of the sign-in-again sheet (or the
// sign-in page's) opens a new one, and with it the copy key. After a short drop, the app left open,
// the session never went and nothing is asked.
//
// ONCE AT A TIME, ACROSS TABS. A run holds the Web Lock `ecms-send-queue`, and reads the queue only
// once it holds it, so two tabs never send one item twice between them; one tab's runs follow one
// another (a trigger during a run is answered by one more run after it). Each read compares what
// this tab holds of an item with the record as stored (`queue.ts`), so another tab's answer (a
// refusal, a 403) is seen, or the item is sealed to this tab: never sent from a stale copy.
//
// IN ORDER, ONE ITEM AT A TIME (oldest first), each read again just before it is sent, and sent by
// its kind (`kinds.ts`) under its own id as the `clientRequestId`. The answer decides (§3.7):
//   · 201, or 200 for a repeat of the same id (a reply lost before): removed; its kind's queries
//     are made stale; `queue.sent` says how many went;
//   · 400 / 404 / 409 / 422, or any other refusal: `refused`, kept with the server's own message,
//     and NEVER SENT AGAIN BY ITSELF: the person edits and sends it again (a new id) or deletes it;
//   · 403: `forbidden`;
//   · 401: kept, `awaitingSignIn`; the run stops, and the session's loss is the reconnect's;
//   · no answer, a 5xx, 408, 429: kept as it was, the same id; the run stops (the network is the
//     likely cause for every item behind it) and tries again later.
// An item this page cannot read (sealed: no key in memory, and not added here, or written by
// another tab since) is passed over: the banner offers the unlock that opens it
// (`queue.unlockToSend`). A body this build's schema no longer takes is refused without a send,
// under the contract's `VALIDATION_FAILED`.
//
// WHEN (`start.ts` registers the triggers): a reconnect that succeeded (`reconnect.ts` calls the
// seam `setRunQueue` registers), a sign-in, the page coming back into view, and, while items wait
// for an answer and the page is in view, again after 30 s, 2 min, then every 5 min.
import { ErrorCodes, type MeDto } from '@ecms/contracts';
import { type QueryKey } from '@tanstack/react-query';
import { ApiError } from '../../../shared/lib/api-client';
import { queryClient } from '../../../shared/lib/query-client';
import { toast } from '../../../shared/ui/toast/toast-store';
import { store } from '../../../store';
import { type AuthStatus } from '../../../store/authSlice';
import { translate } from '../../localization/i18n';
import { isOnline } from '../connectivity';
import { readHeader, type CopyHeader } from '../copy-store';
import { queueKindOf, type QueueKind } from './kinds';
import { sendQueue, type Queue, type QueueError, type QueueItem } from './queue';

/** The Web Lock a run holds, so one tab sends at a time. */
export const SEND_QUEUE_LOCK = 'ecms-send-queue';

/** The waits before trying again while items wait for an answer: 30 s, 2 min, then 5 min. */
export const RETRY_DELAYS_MS = [30_000, 120_000, 300_000] as const;

/** What one send's failure means for its item (§3.7's answer table). */
export type SendFailure = 'refused' | 'forbidden' | 'signIn' | 'retry';

/** The answer table, for a send that did not resolve. */
export const failureOf = (error: unknown): SendFailure => {
  // No answer at all: the network, or a page that is not the api's.
  if (!(error instanceof ApiError)) return 'retry';
  const { status } = error;
  if (status === 401) return 'signIn';
  if (status === 403) return 'forbidden';
  if (status === 408 || status === 429 || status >= 500) return 'retry';
  if (status >= 400) return 'refused';
  // An answer that is not a refusal (a 3xx the client could not follow): asked again later.
  return 'retry';
};

/** The server's answer to a refused send, kept with the item. */
const queueErrorOf = (error: unknown): QueueError =>
  error instanceof ApiError
    ? { code: error.code, message: error.message, status: error.status }
    : { code: 'UNKNOWN', message: '', status: null };

/** What a run acts on: the app's own by default; the specs pass their own. */
export interface RunnerEnv {
  store: { getState: () => { auth: { status: AuthStatus; me: MeDto | null } } };
  /** Web Locks, or null where the browser has none: then one tab's own turn. */
  locks: Pick<LockManager, 'request'> | null;
  readHeader: () => Promise<CopyHeader | null>;
  queue: Pick<Queue, 'list' | 'read' | 'update' | 'remove'>;
  kindOf: (kind: string) => QueueKind<unknown> | null;
  /** Make these queries stale: what the items sent have moved. */
  invalidate: (keys: readonly QueryKey[]) => void;
  /** Say that `count` waiting forms were sent (`queue.sent`). */
  announceSent: (count: number) => void;
  /** Whether the page is online: not online, a send could only fail, and the return runs it. */
  isOnline: () => boolean;
  /** Whether the page is in view. */
  visible: () => boolean;
  /** Run `work` after `ms`; answers the cancel. */
  schedule: (work: () => void, ms: number) => () => void;
}

export interface RunOutcome {
  /**
   * `ran`, or why nothing was sent: no live session, a session of another account than the copy's,
   * no copy on the phone, or a page that is not online (the reconnect runs it on the return).
   */
  outcome: 'ran' | 'noSession' | 'otherAccount' | 'noCopy' | 'notOnline';
  /** Sent, and removed. */
  sent: number;
  /** Refused or forbidden by this run. */
  refused: number;
  /** Still to be sent, that this page can read. */
  waiting: number;
  /** Still to be sent, that this page cannot read without the copy key. */
  sealed: number;
}

const nothing = (outcome: RunOutcome['outcome']): RunOutcome => ({
  outcome,
  sent: 0,
  refused: 0,
  waiting: 0,
  sealed: 0,
});

const sendable = (item: QueueItem): boolean =>
  item.state === 'waiting' || item.state === 'awaitingSignIn';

export interface Runner {
  /** One run (see the top of this file). Never rejects. */
  run: () => Promise<RunOutcome>;
  /** Stop the retry timer. */
  stop: () => void;
}

/** Make one runner over `env`. The app has one (`sendRunner`); the specs make their own. */
export const createRunner = (env: RunnerEnv): Runner => {
  /** The session the copy's forms may be sent under, now: its account's, or none. */
  const sessionFor = (header: CopyHeader): boolean => {
    const { auth } = env.store.getState();
    return auth.status === 'signedIn' && auth.me !== null && auth.me.id === header.userId;
  };

  const inLock = async <T>(work: () => Promise<T>): Promise<T> => {
    if (env.locks === null) return work();
    let ran = false;
    try {
      return await env.locks.request(SEND_QUEUE_LOCK, () => {
        ran = true;
        return work();
      });
    } catch (error) {
      // A lock the browser refused: this tab's own turn, as without Web Locks.
      if (ran) throw error;
      return work();
    }
  };

  /** The run itself, holding the lock: `stopped` is how it ended early, if it did. */
  const sendAll = async (): Promise<RunOutcome & { stopped: SendFailure | 'session' | null }> => {
    const header = await env.readHeader();
    if (header === null) return { ...nothing('noCopy'), stopped: null };
    if (!sessionFor(header)) return { ...nothing('noSession'), stopped: null };
    const items = await env.queue.list();
    let sent = 0;
    let refused = 0;
    let stopped: SendFailure | 'session' | null = null;
    const sentKinds = new Set<QueueKind<unknown>>();
    for (const listed of items) {
      if (!sendable(listed)) continue;
      // The session may have gone, or changed hands, during the run.
      if (!sessionFor(header)) {
        stopped = 'session';
        break;
      }
      // Read again: another tab may have sent it while this one waited for the lock.
      const item = await env.queue.read(listed.id);
      if (item === null || !sendable(item)) continue;
      const kind = env.kindOf(item.kind);
      if (kind === null) continue;
      const parsed = kind.schema.safeParse(item.body);
      if (!parsed.success) {
        // A body this build's schema no longer takes: the server would refuse it as well, with the
        // contract's code, which the app words as fields to look at again (`queue.editResend`).
        await env.queue.update({
          ...item,
          state: 'refused',
          attempts: item.attempts + 1,
          lastError: { code: ErrorCodes.VALIDATION_FAILED, message: '', status: null },
        });
        refused += 1;
        continue;
      }
      try {
        await kind.send(parsed.data, item.id);
      } catch (error) {
        const failure = failureOf(error);
        if (failure === 'retry') {
          // Kept as it was, with the same id, for the next trigger.
          await env.queue.update({ ...item, state: 'waiting', attempts: item.attempts + 1 });
          stopped = 'retry';
          break;
        }
        if (failure === 'signIn') {
          await env.queue.update({ ...item, state: 'awaitingSignIn', attempts: item.attempts + 1 });
          stopped = 'signIn';
          break;
        }
        await env.queue.update({
          ...item,
          state: failure === 'forbidden' ? 'forbidden' : 'refused',
          attempts: item.attempts + 1,
          lastError: queueErrorOf(error),
        });
        refused += 1;
        continue;
      }
      // 201, or 200 for a repeat: filed, once.
      await env.queue.remove(item.id);
      sent += 1;
      sentKinds.add(kind);
    }
    if (sent > 0) {
      for (const kind of sentKinds) env.invalidate(kind.invalidates);
      env.announceSent(sent);
    }
    // What is left: the readable items still to send, and those that need the copy key.
    const left = await env.queue.list();
    const count = (await env.readHeader())?.queueCount ?? 0;
    return {
      outcome: 'ran',
      sent,
      refused,
      waiting: left.filter(sendable).length,
      sealed: Math.max(0, count - left.length),
      stopped,
    };
  };

  /** Consecutive runs that ended waiting for an answer: which wait comes next. */
  let retries = 0;
  let cancelRetry: (() => void) | null = null;

  const clearRetry = (): void => {
    cancelRetry?.();
    cancelRetry = null;
  };

  const retryLater = (): void => {
    const delay = RETRY_DELAYS_MS[Math.min(retries, RETRY_DELAYS_MS.length - 1)] ?? 300_000;
    retries += 1;
    cancelRetry = env.schedule(() => {
      cancelRetry = null;
      // Out of view, the page waits: coming back into view runs it.
      if (env.visible()) void run();
    }, delay);
  };

  const once = async (): Promise<RunOutcome> => {
    clearRetry();
    const header = await env.readHeader().catch(() => null);
    if (header === null) return nothing('noCopy');
    // Never without a live session for the copy's account; nothing is locked or read then.
    const { auth } = env.store.getState();
    if (auth.status !== 'signedIn' || auth.me === null) return nothing('noSession');
    if (auth.me.id !== header.userId) return nothing('otherAccount');
    if (!env.isOnline()) return nothing('notOnline');
    const { stopped, ...outcome } = await inLock(sendAll);
    if (stopped === 'retry' && outcome.waiting > 0) retryLater();
    else if (stopped === null) retries = 0;
    return outcome;
  };

  let running: Promise<RunOutcome> | null = null;
  let queued: Promise<RunOutcome> | null = null;

  const start = (): Promise<RunOutcome> => {
    const run = once()
      .catch((): RunOutcome => nothing('ran'))
      .finally(() => {
        if (running === run) running = null;
      });
    running = run;
    return run;
  };

  /** One run at a time in this tab; a trigger during one is answered by one more after it. */
  const run = (): Promise<RunOutcome> => {
    if (running === null) return start();
    if (queued === null) {
      const after = running;
      queued = after
        .catch(() => undefined)
        .then(() => {
          queued = null;
          return start();
        });
    }
    return queued;
  };

  return { run, stop: clearRetry };
};

// ── The app's own ───────────────────────────────────────────────────────────────────────────────

const browserLocks = (): Pick<LockManager, 'request'> | null => {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  return typeof locks?.request === 'function' ? locks : null;
};

/** Say that `count` waiting forms were sent (`queue.sent`), in the page's language. */
export const announceQueueSent = (count: number): void => {
  toast.success(
    translate(store.getState().locale.locale, 'platform.offline.queue.sent', { count }),
  );
};

/** The app's runner. Nothing is sent until a trigger runs it. */
export const sendRunner: Runner = createRunner({
  store,
  // Read when asked, never at import.
  get locks() {
    return browserLocks();
  },
  readHeader,
  queue: sendQueue,
  kindOf: queueKindOf,
  isOnline,
  invalidate: (keys) => {
    for (const queryKey of keys) void queryClient.invalidateQueries({ queryKey });
  },
  announceSent: announceQueueSent,
  visible: () => typeof document === 'undefined' || document.visibilityState === 'visible',
  schedule: (work, ms) => {
    const timer = setTimeout(work, ms);
    return () => clearTimeout(timer);
  },
});

/** Send the queue now: the seam `reconnect.ts` `setRunQueue` takes (`start.ts` registers it). */
export const runSendQueue = async (): Promise<void> => {
  await sendRunner.run();
};
