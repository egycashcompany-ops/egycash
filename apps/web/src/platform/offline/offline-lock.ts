// When the unlocked copy locks, and how (offline-mode design §3.4, §3.9, ADR-043 decision 6).
//
// LOCKING KEEPS THE COPY. It drops what the unlock put in memory, the copy key and the decrypted
// reads, in every tab; everything stored stays. The copy locks:
//   · after the inactivity window the last refresh answered (`header.idleMinutes`), counted on the
//     same activity record as the online guard (`ecms.session.lastActivityAt`, `idle-session.ts`);
//   · after 5 minutes hidden;
//   · on «قفل الآن» (`lockNow`, the banner's button while `offline`);
//   · at the 72-hour limit, or on a suspect clock (`checkClock`, §3.9);
//   · when another tab locks (`BroadcastChannel('ecms-offline')`, heard by `start.ts`).
//
// THE LOCK'S ORDER (§3.4):
//   1. every save registered with `onBeforeLock` runs, each for at most 2 s, so a save that hangs
//      never keeps the copy open. They run first because the status change below makes
//      `RequireAuth` render the unlock screen, which unmounts the form that registered them (S4's
//      regularization dialog saves its draft);
//   2. the status becomes `locked`, the copy key is dropped (`copy.ts`) and the cache is cleared:
//      the reads the unlock hydrated leave memory with it;
//   3. the lock is broadcast, so every tab locks the same way.
// A lock is this tab's only while it shows the copy (`offline`), or is locked already (then it
// only makes sure the key and the cache are gone, which also calls off an unlock under way). A
// page with a session (`signedIn`) is never locked: its data was fetched under that session.
//
// WHILE UNLOCKED the watcher (`watchOfflineLock`, which `start.ts` runs for as long as the status
// is `offline`, on every route) counts the inactivity window and the time hidden, and runs the
// clock rules every 60 s, raising the high water while they pass. It fails closed: a window it
// cannot read, or clock rules it cannot run, lock the copy (`unreadable`). At boot and on `visibilitychange` the clock
// rules are `start.ts`'s. At expiry the copy locks first and its reads are deleted after
// (`copy.ts` `expireCopy`); a suspect clock locks and deletes nothing, because the person may be
// innocent. More than 7 days past expiry its reads go as at any expiry, and `start.ts` then wipes
// the whole copy, leaving its report (`wipe.ts`, S3a.4).
import { type QueryClient } from '@tanstack/react-query';
import { queryClient } from '../../shared/lib/query-client';
import { store } from '../../store';
import { copyLocked } from '../../store/authSlice';
import {
  ACTIVITY_EVENTS,
  ACTIVITY_WRITE_THROTTLE_MS,
  idleStateAt,
  markActivity,
  readActivityAt,
} from '../auth/idle-session';
import { CLOCK_CHECK_EVERY_MS, raiseHighWater, readClock, type ClockVerdict } from './clock';
import { dropCopyKey, expireCopy, type AuthStore } from './copy';
import { readHeader, updateHeader } from './copy-store';

/** How long a save registered with `onBeforeLock` may hold the lock. */
export const LOCK_SAVE_TIMEOUT_MS = 2_000;
/** Hidden this long, the copy locks. */
export const HIDDEN_LOCK_MS = 5 * 60_000;
/** How often the watcher looks at the inactivity window and the time hidden. */
export const IDLE_CHECK_EVERY_MS = 5_000;

/** Why the copy locked. */
export type LockReason =
  | 'idle'
  | 'hidden'
  | 'lockNow'
  /** The 72 hours are over (or more than 7 days past them). */
  | 'expired'
  /** The phone's clock is suspect. */
  | 'clock'
  /** The copy is no longer on the phone. */
  | 'noCopy'
  /** The watcher could not read the copy (its window, or the clock rules): locked, not left open. */
  | 'unreadable'
  /** Another tab locked, or wiped. Not broadcast again. */
  | 'otherTab';

// ── The channel between tabs ────────────────────────────────────────────────────────────────────

/** The copy's channel between the tabs of this origin. Only `platform/offline` names it. */
export const OFFLINE_CHANNEL = 'ecms-offline';

/** What one tab tells the others: it locked, or it is wiping the copy (S3a.4's `wipe.ts`). */
export type OfflineMessage = { kind: 'lock' } | { kind: 'wipe' };

/** What a channel message holds, if it is one of ours; anything else is ignored. */
export const offlineMessageOf = (data: unknown): OfflineMessage | null => {
  if (typeof data !== 'object' || data === null) return null;
  const { kind } = data as { kind?: unknown };
  return kind === 'lock' || kind === 'wipe' ? { kind } : null;
};

export interface OfflineChannel {
  post: (message: OfflineMessage) => void;
  listen: (handler: (message: OfflineMessage) => void) => () => void;
  close: () => void;
}

/** A channel of its own: null where the browser has no `BroadcastChannel`. */
export const openOfflineChannel = (name: string = OFFLINE_CHANNEL): OfflineChannel | null => {
  if (typeof BroadcastChannel === 'undefined') return null;
  let channel: BroadcastChannel;
  try {
    channel = new BroadcastChannel(name);
  } catch {
    return null;
  }
  return {
    post: (message) => {
      try {
        channel.postMessage(message);
      } catch {
        // A closed channel: there is no other tab to tell.
      }
    },
    listen: (handler) => {
      const onMessage = (event: MessageEvent): void => {
        const message = offlineMessageOf(event.data);
        if (message !== null) handler(message);
      };
      channel.addEventListener('message', onMessage);
      return () => channel.removeEventListener('message', onMessage);
    },
    close: () => channel.close(),
  };
};

let pageChannel: OfflineChannel | null | undefined;

/**
 * This page's one channel, made when first asked for. A channel never hears its own messages, so
 * the tab that broadcasts a lock and the listener `start.ts` adds share it.
 */
export const offlineChannel = (): OfflineChannel | null => {
  if (pageChannel === undefined) pageChannel = openOfflineChannel();
  return pageChannel;
};

// ── The saves before a lock ─────────────────────────────────────────────────────────────────────

const saves = new Set<{ save: () => Promise<void> }>();

/**
 * Register a save the lock awaits before the status changes (§3.4), for at most 2 s: an open form
 * saving its draft. Answers the unregistration, for when the form closes.
 */
export const onBeforeLock = (save: () => Promise<void>): (() => void) => {
  const entry = { save };
  saves.add(entry);
  return () => {
    saves.delete(entry);
  };
};

/** One save, for at most `LOCK_SAVE_TIMEOUT_MS`; whatever it does, it never fails the lock. */
const runSave = (save: () => Promise<void>): Promise<void> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeUp = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, LOCK_SAVE_TIMEOUT_MS);
  });
  const saved = Promise.resolve()
    .then(save)
    .then(
      () => undefined,
      () => undefined,
    );
  return Promise.race([saved, timeUp]).finally(() => clearTimeout(timer));
};

// ── The lock ────────────────────────────────────────────────────────────────────────────────────

/** What the lock acts on: the app's own by default; the specs pass their own. */
export interface LockEnv {
  client: QueryClient;
  store: AuthStore;
  /** Tell the other tabs. */
  broadcast: (message: OfflineMessage) => void;
  /** The phone's clock, ms since the epoch. */
  now: () => number;
}

const lockEnv = (given: Partial<LockEnv> = {}): LockEnv => ({
  client: given.client ?? queryClient,
  store: given.store ?? store,
  broadcast: given.broadcast ?? ((message) => offlineChannel()?.post(message)),
  now: given.now ?? Date.now,
});

const lock = async (reason: LockReason, env: LockEnv): Promise<boolean> => {
  const status = (): string => env.store.getState().auth.status;
  // 1. The saves, while the form that registered them is still mounted.
  if (status() === 'offline') await Promise.all([...saves].map(({ save }) => runSave(save)));
  // A session may have come back meanwhile: a page with one is not locked.
  if (status() !== 'offline' && status() !== 'locked') return false;
  // 2. The status, the key, the cache.
  env.store.dispatch(copyLocked());
  dropCopyKey();
  env.client.clear();
  // 3. Every other tab.
  if (reason !== 'otherTab') env.broadcast({ kind: 'lock' });
  // The high water is raised on lock (§3.9); a copy wiped meanwhile has none to raise.
  const now = env.now();
  await updateHeader((header) => ({ highWaterDeviceAt: raiseHighWater(header, now) })).catch(
    () => null,
  );
  return true;
};

/** The lock under way, if one is: every caller meanwhile shares it. */
let locking: Promise<boolean> | null = null;

/**
 * Lock the copy (§3.4), in the lock's order. Answers whether this tab locked: false when it shows
 * no copy (a session, or signed out). Never rejects for a save.
 */
export const lockCopy = (reason: LockReason, env?: Partial<LockEnv>): Promise<boolean> => {
  if (locking !== null) return locking;
  const run = lock(reason, lockEnv(env)).finally(() => {
    locking = null;
  });
  locking = run;
  return run;
};

/** «قفل الآن»: the banner's button while `offline`. */
export const lockNow = (env?: Partial<LockEnv>): Promise<boolean> => lockCopy('lockNow', env);

/**
 * Another tab's word (`start.ts` listens): it locked, so this tab locks too; or it is wiping the
 * copy, so this tab keeps nothing of it: the key goes whatever the status, and a tab showing the
 * copy locks. Neither is broadcast again.
 */
export const onOfflineMessage = (
  message: OfflineMessage,
  env?: Partial<LockEnv>,
): Promise<boolean> => {
  if (message.kind === 'wipe') dropCopyKey();
  return lockCopy('otherTab', env);
};

// ── The clock rules ─────────────────────────────────────────────────────────────────────────────

/** Where the clock rules run from (§3.9): boot and `visibilitychange` (`start.ts`), the tick. */
export type ClockTrigger = 'boot' | 'visibility' | 'tick';

/**
 * The clock rules (§3.9) now: answers the verdict, or null without a copy. `open` raises the high
 * water (not at boot, which is no reading of the phone's own); `clock` locks and deletes nothing;
 * `expired` and `wipe` lock, then delete the reads (`expireCopy`).
 */
export const checkClock = async (
  trigger: ClockTrigger,
  env?: Partial<LockEnv>,
): Promise<ClockVerdict | null> => {
  const now = (env?.now ?? Date.now)();
  const header = await readHeader();
  if (header === null) return null;
  const { verdict } = readClock(header, now);
  if (verdict === 'open') {
    if (trigger !== 'boot') {
      await updateHeader((stored) => ({ highWaterDeviceAt: raiseHighWater(stored, now) }));
    }
  } else if (verdict === 'clock') {
    await lockCopy('clock', env);
  } else {
    await lockCopy('expired', env);
    await expireCopy();
  }
  return verdict;
};

// ── The watcher while unlocked ──────────────────────────────────────────────────────────────────

/** Something events are announced on: the window, the document. */
interface Announcer {
  addEventListener(type: string, listener: () => void, options?: AddEventListenerOptions): void;
  removeEventListener(type: string, listener: () => void): void;
}

/** What the watcher listens to and acts with. The browser's and the app's own by default. */
export interface WatchEnv {
  /** Where a person's activity is announced (`ACTIVITY_EVENTS`). */
  window: Announcer;
  /** Where `visibilitychange` is announced, and whether the page is in view. */
  document: Announcer & { readonly visibilityState: DocumentVisibilityState };
  /** The shared record of the last activity (`idle-session.ts`). */
  activity: { read: () => number; mark: (at: number) => void };
  now: () => number;
  lock: (reason: LockReason) => Promise<unknown>;
  /** The clock rules, every 60 s. */
  checkClock: () => Promise<unknown>;
  /** The copy's inactivity window, from its header; null without a copy. */
  idleMinutes: () => Promise<number | null>;
}

const watchEnv = (given: Partial<WatchEnv>): WatchEnv => ({
  window: given.window ?? window,
  document: given.document ?? document,
  activity: given.activity ?? { read: readActivityAt, mark: markActivity },
  now: given.now ?? Date.now,
  lock: given.lock ?? ((reason) => lockCopy(reason)),
  checkClock: given.checkClock ?? (() => checkClock('tick')),
  idleMinutes: given.idleMinutes ?? (async () => (await readHeader())?.idleMinutes ?? null),
});

/**
 * Watch the unlocked copy (`start.ts` runs it while the status is `offline`): the inactivity window
 * on the shared activity record, 5 minutes hidden, and the clock rules every 60 s. A window that
 * cannot be read, or clock rules that fail, lock the copy: a lock condition is never lost to an
 * error. Answers the stop.
 */
export const watchOfflineLock = (given: Partial<WatchEnv> = {}): (() => void) => {
  const env = watchEnv(given);
  let stopped = false;
  let idleMs: number | null = null;
  let hiddenSince: number | null = env.document.visibilityState === 'hidden' ? env.now() : null;
  let lastMark = env.now();

  const lockFor = (reason: LockReason): void => {
    if (!stopped) void env.lock(reason).catch(() => undefined);
  };

  // The unlock was the person's own touch.
  env.activity.mark(lastMark);
  void env.idleMinutes().then(
    (minutes) => {
      if (minutes === null) lockFor('noCopy');
      else idleMs = minutes * 60_000;
    },
    // Without its window the copy would stay open for as long as it stays in view.
    () => lockFor('unreadable'),
  );

  const onActivity = (): void => {
    const now = env.now();
    // Throttled as the online guard's is: `pointermove` and `scroll` come in bursts.
    if (now - lastMark < ACTIVITY_WRITE_THROTTLE_MS) return;
    lastMark = now;
    env.activity.mark(now);
  };

  const check = (): void => {
    const now = env.now();
    if (
      idleMs !== null &&
      idleStateAt({ lastActivityAt: env.activity.read(), now, idleMs }).phase === 'expired'
    ) {
      lockFor('idle');
    } else if (hiddenSince !== null && now - hiddenSince >= HIDDEN_LOCK_MS) {
      lockFor('hidden');
    }
  };

  const onVisibility = (): void => {
    if (env.document.visibilityState === 'hidden') {
      hiddenSince ??= env.now();
      return;
    }
    // Back in view: hidden long enough, or idle meanwhile, locks before anything is read.
    check();
    hiddenSince = null;
  };

  for (const type of ACTIVITY_EVENTS) {
    env.window.addEventListener(type, onActivity, { passive: true });
  }
  env.document.addEventListener('visibilitychange', onVisibility);
  const idleTimer = setInterval(check, IDLE_CHECK_EVERY_MS);
  const clockTimer = setInterval(() => {
    if (!stopped) void env.checkClock().catch(() => lockFor('unreadable'));
  }, CLOCK_CHECK_EVERY_MS);

  return () => {
    stopped = true;
    for (const type of ACTIVITY_EVENTS) env.window.removeEventListener(type, onActivity);
    env.document.removeEventListener('visibilitychange', onVisibility);
    clearInterval(idleTimer);
    clearInterval(clockTimer);
  };
};
