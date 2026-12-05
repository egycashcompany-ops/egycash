// Every offline trigger that is not a screen's, started in one place (offline-mode design §3.1),
// once, from main.tsx after `startConnectivity()`.
//
// From S3a.3:
//   · the `BroadcastChannel('ecms-offline')` listener: another tab locked, so this one locks; or it
//     is wiping the copy, so this one keeps nothing of it (`offline-lock.ts` `onOfflineMessage`).
//     This page's connections to the copy's database close by themselves: `copy-store.ts` holds
//     none between calls, and `idb.ts` closes one on `versionchange`, which a delete sends;
//   · the clock rules at boot and on `visibilitychange` (§3.9, `offline-lock.ts` `checkClock`);
//   · the copy key dropped whenever the status leaves `signedIn` or `offline` (§3.4): a lock drops
//     it itself, and so must every other way out (an idle sign-out, an auth loss, a wipe);
//   · the open copy's own lock (`offline-lock.ts` `watchOfflineLock`: the inactivity window, 5
//     minutes hidden, the clock rules every 60 s) for as long as the status is `offline`, whatever
//     the route. Not a screen's: a route outside `RequireAuth` (the sign-in page, activation, the
//     portals) keeps the copy open too, and an open copy left there must still lock;
//   · the warm of the offline routes' code (§3.6, `warm-chunks.ts`), on a load whose build differs
//     from `header.chunksBuild`, signed in or not, once the page is online and the service worker
//     controls it.
// From S3a.4:
//   · `persist()` at each launch, on a phone holding a copy (§3.5), so the browser keeps it;
//   · the persister (`persist.ts` `persistQueries`): each allow-listed success written into the
//     copy of the signed-in account, 2 s after it;
//   · the reconnect sequence (`reconnect.ts`, §3.8) on connectivity's return to `online` and after
//     each move to `signedIn`: with a copy, the renew and then the prefetch (3d); with none, it
//     sends nothing. The other tabs' answers are heard on its channel;
//   · the prefetch every 15 minutes while online, visible and signed in (§3.6);
//   · the whole copy wiped, leaving its report, when the clock rules find it more than 7 days past
//     its expiry (§3.9; the rules first delete its reads, as at any expiry).
// From S4 (§3.7):
//   · the send runner (`send-queue/runner.ts`) registered as the reconnect sequence's queue
//     (`reconnect.ts` `setRunQueue`), so a reconnect that succeeded sends the queue (3c, 3d, 4);
//   · the runner on a sign-in (each move to `signedIn`) and on the page coming back into view with
//     a session; its own retries (30 s, 2 min, then 5 min while items wait) are the runner's;
//   · the queue read again at each move of the status (the copy key comes with an unlock and goes
//     with a lock, and the account shown changes), and at each change another tab tells of.
//
// WITHOUT A COPY ON THE PHONE nothing here acts: the clock rules and the warm find no header, no
// tab broadcasts, no key is ever held, and the status is never `offline`; `persist()` is not asked
// for, the persister and the prefetch write and fetch nothing (they ask for an unexpired copy of the
// signed-in account), and the sequence finds nothing to check, renew or wipe. The header read opens
// the copy's database without creating it (`copy-store.ts`), so a phone that never enrolled is left
// without one.
//
// Everything it listens to and calls comes in one environment, the browser's and the app's own by
// default, so `start.spec.ts` drives each trigger with fakes.
import { requestPersist } from '../../shared/lib/idb';
import { queryClient } from '../../shared/lib/query-client';
import { store } from '../../store';
import { type ClockVerdict } from './clock';
import { connectivity, isOnline } from './connectivity';
import { KEY_HOLDERS, dropCopyKey, type AuthStore } from './copy';
import { readHeader, type CopyHeader } from './copy-store';
import {
  checkClock,
  offlineChannel,
  onOfflineMessage,
  watchOfflineLock,
  type OfflineChannel,
  type OfflineMessage,
} from './offline-lock';
import { persistQueries } from './persist';
import { PREFETCH_EVERY_MS, prefetchCopy } from './prefetch';
import { reconnect, setRunQueue } from './reconnect';
import { listenToQueue, sendQueue } from './send-queue/queue';
import { sendRunner } from './send-queue/runner';
import { currentBuild, needsWarm, warmChunks } from './warm-chunks';
import { wipeDeviceCopy } from './wipe';

/** Something events are announced on. */
interface Announcer {
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

/** `navigator.serviceWorker`, as far as the warm waits on it. */
export interface ServiceWorkerHost extends Announcer {
  readonly controller: unknown;
}

/** What the start-up listens to and calls. */
export interface StartOfflineEnv {
  store: AuthStore & { subscribe: (listener: () => void) => () => void };
  /** Where `visibilitychange` is announced. */
  document: Announcer;
  /** Whether the page is in view. */
  visible: () => boolean;
  /** This page's channel to the other tabs; null without `BroadcastChannel`. */
  channel: OfflineChannel | null;
  onMessage: (message: OfflineMessage) => Promise<unknown>;
  /** The clock rules; answers their verdict, or null without a copy. */
  checkClock: (trigger: 'boot' | 'visibility') => Promise<ClockVerdict | null>;
  dropKey: () => void;
  /** Watch the open copy until the answered stop is called (`watchOfflineLock`). */
  watch: () => () => void;
  readHeader: () => Promise<CopyHeader | null>;
  /** The running build (`warm-chunks.ts` `currentBuild`). */
  build: string;
  isOnline: () => boolean;
  /** Told of every move of the connectivity state. */
  onConnectivity: (listener: () => void) => () => void;
  /** Null where the browser has no service worker. */
  serviceWorker: ServiceWorkerHost | null;
  warm: () => Promise<unknown>;
  /** Ask the browser to keep this site's storage (`idb.ts` `requestPersist`). */
  requestPersist: () => Promise<unknown>;
  /** Start the persister; answers its stop. */
  persist: () => () => void;
  /** The prefetch, for the signed-in account. */
  prefetch: () => Promise<unknown>;
  /** The reconnect sequence (`reconnect.ts`). */
  reconnect: () => Promise<unknown>;
  /** Hear the other tabs' answers to the sequence; answers the stop. */
  listenAnswers: () => () => void;
  /** The whole copy wiped, leaving its report: more than 7 days past its expiry. */
  wipeExpired: () => Promise<unknown>;
  /** S4: the send runner's run (`send-queue/runner.ts`). The app's own when not given. */
  runQueue?: () => Promise<unknown>;
  /** S4: register a run as the reconnect sequence's queue (`reconnect.ts` `setRunQueue`). */
  registerRunQueue?: (run: () => Promise<void>) => void;
  /** S4: read the queue again, for what the screens draw (`send-queue/queue.ts`). */
  refreshQueue?: () => Promise<unknown>;
  /** S4: hear the other tabs' changes to the queue; answers the stop. */
  listenQueue?: () => () => void;
}

/** The environment with every trigger's module filled in. */
type StartedEnv = StartOfflineEnv & Required<Pick<StartOfflineEnv, S4Field>>;
type S4Field = 'runQueue' | 'registerRunQueue' | 'refreshQueue' | 'listenQueue';

/** The signed-in account, while a session is live: whose copy the persister and prefetch keep. */
const signedInMe = () => {
  const { auth } = store.getState();
  return auth.status === 'signedIn' ? auth.me : null;
};

const browserServiceWorker = (): ServiceWorkerHost | null =>
  typeof navigator !== 'undefined' && 'serviceWorker' in navigator ? navigator.serviceWorker : null;

const startEnv = (given: Partial<StartOfflineEnv>): StartedEnv => {
  const build = given.build ?? currentBuild(document, window.location.origin);
  return {
    store: given.store ?? store,
    document: given.document ?? document,
    visible: given.visible ?? (() => document.visibilityState === 'visible'),
    channel: given.channel === undefined ? offlineChannel() : given.channel,
    onMessage: given.onMessage ?? ((message) => onOfflineMessage(message)),
    checkClock: given.checkClock ?? ((trigger) => checkClock(trigger)),
    dropKey: given.dropKey ?? dropCopyKey,
    watch: given.watch ?? (() => watchOfflineLock()),
    readHeader: given.readHeader ?? readHeader,
    build,
    isOnline: given.isOnline ?? isOnline,
    onConnectivity: given.onConnectivity ?? connectivity.subscribe,
    serviceWorker: given.serviceWorker === undefined ? browserServiceWorker() : given.serviceWorker,
    warm: given.warm ?? (() => warmChunks({ build })),
    requestPersist: given.requestPersist ?? requestPersist,
    persist: given.persist ?? (() => persistQueries(queryClient, { signedInMe }).stop),
    prefetch:
      given.prefetch ??
      (async () => {
        const me = signedInMe();
        if (me !== null) await prefetchCopy(queryClient, me);
      }),
    reconnect: given.reconnect ?? (() => reconnect.run()),
    listenAnswers: given.listenAnswers ?? (() => reconnect.listen()),
    wipeExpired:
      given.wipeExpired ?? (() => wipeDeviceCopy({ report: true, sendReport: isOnline() })),
    runQueue: given.runQueue ?? (() => sendRunner.run()),
    registerRunQueue: given.registerRunQueue ?? setRunQueue,
    refreshQueue: given.refreshQueue ?? (() => sendQueue.list()),
    listenQueue: given.listenQueue ?? (() => listenToQueue()),
  };
};

/** Drop the key whenever the status leaves `signedIn` or `offline`. Answers the unsubscribe. */
const dropKeyOnLeaving = (env: StartOfflineEnv): (() => void) => {
  let previous = env.store.getState().auth.status;
  return env.store.subscribe(() => {
    const status = env.store.getState().auth.status;
    if (status === previous) return;
    const left = KEY_HOLDERS.includes(previous) && !KEY_HOLDERS.includes(status);
    previous = status;
    if (left) env.dropKey();
  });
};

/**
 * Watch the open copy for as long as the status is `offline`, on every route: started as the
 * status becomes `offline`, stopped as it leaves (a lock, a session back). Answers the stop.
 */
const watchWhileOffline = (env: StartOfflineEnv): (() => void) => {
  let stopWatching: (() => void) | null = null;
  const follow = (): void => {
    const open = env.store.getState().auth.status === 'offline';
    if (open && stopWatching === null) {
      stopWatching = env.watch();
    } else if (!open && stopWatching !== null) {
      const stop = stopWatching;
      stopWatching = null;
      stop();
    }
  };
  follow();
  const unsubscribe = env.store.subscribe(follow);
  return () => {
    unsubscribe();
    const stop = stopWatching;
    stopWatching = null;
    stop?.();
  };
};

/** Resolves once `holds()` does, asking again at each `subscribe` call; `cleanups` gets the stop. */
const once = (
  holds: () => boolean,
  subscribe: (listener: () => void) => () => void,
  cleanups: Array<() => void>,
): Promise<void> =>
  new Promise((resolve) => {
    if (holds()) {
      resolve();
      return;
    }
    let unsubscribe: () => void = () => undefined;
    unsubscribe = subscribe(() => {
      if (!holds()) return;
      unsubscribe();
      resolve();
    });
    cleanups.push(unsubscribe);
  });

/**
 * The warm, when due: a copy whose recorded build is not this one, then a page online and
 * controlled by the service worker. Answers the stop.
 */
const warmWhenDue = (env: StartOfflineEnv): (() => void) => {
  let stopped = false;
  const cleanups: Array<() => void> = [];
  const due = async (): Promise<boolean> =>
    !stopped && needsWarm(await env.readHeader().catch(() => null), env.build);
  void (async () => {
    if (!(await due())) return;
    await once(env.isOnline, env.onConnectivity, cleanups);
    const worker = env.serviceWorker;
    if (worker === null) return;
    await once(
      () => worker.controller !== null && worker.controller !== undefined,
      (listener) => {
        worker.addEventListener('controllerchange', listener);
        return () => worker.removeEventListener('controllerchange', listener);
      },
      cleanups,
    );
    // Another tab may have warmed this build, or the copy gone, meanwhile.
    if (await due()) await env.warm();
  })().catch(() => undefined);
  return () => {
    stopped = true;
    for (const cleanup of cleanups) cleanup();
  };
};

/** `persist()` at each launch, on a phone that holds a copy (§3.5). */
const persistAtLaunch = (env: StartOfflineEnv): void => {
  void (async () => {
    if ((await env.readHeader().catch(() => null)) !== null) await env.requestPersist();
  })().catch(() => undefined);
};

/**
 * The reconnect sequence on connectivity's return to `online` and after each move to `signedIn`
 * (a bootstrap, a sign-in, a session back after the copy). Answers the stop.
 */
const reconnectWhenDue = (env: StartOfflineEnv): (() => void) => {
  const run = (): void => {
    void env.reconnect().catch(() => undefined);
  };
  let wasOnline = env.isOnline();
  const offConnectivity = env.onConnectivity(() => {
    const online = env.isOnline();
    if (online && !wasOnline) run();
    wasOnline = online;
  });
  let previous = env.store.getState().auth.status;
  const offStatus = env.store.subscribe(() => {
    const status = env.store.getState().auth.status;
    if (status === previous) return;
    previous = status;
    if (status === 'signedIn') run();
  });
  return () => {
    offConnectivity();
    offStatus();
  };
};

/** The prefetch every 15 minutes while online, visible and signed in (§3.6). Answers the stop. */
const prefetchEvery = (env: StartOfflineEnv): (() => void) => {
  const timer = setInterval(() => {
    if (!env.isOnline() || !env.visible()) return;
    if (env.store.getState().auth.status !== 'signedIn') return;
    void env.prefetch().catch(() => undefined);
  }, PREFETCH_EVERY_MS);
  return () => clearInterval(timer);
};

/**
 * S4 (§3.7): the runner registered as the reconnect sequence's queue, and its own triggers: a
 * sign-in, and the page back in view with a session. The queue is read again at every move of the
 * status, and at every change another tab tells of. Answers the stop.
 */
const sendWhenDue = (env: StartedEnv): (() => void) => {
  const send = (): void => {
    void env.runQueue().catch(() => undefined);
  };
  env.registerRunQueue(async () => {
    await env.runQueue();
  });
  const onVisibility = (): void => {
    if (env.visible() && env.store.getState().auth.status === 'signedIn') send();
  };
  env.document.addEventListener('visibilitychange', onVisibility);
  let previous = env.store.getState().auth.status;
  const offStatus = env.store.subscribe(() => {
    const status = env.store.getState().auth.status;
    if (status === previous) return;
    previous = status;
    void env.refreshQueue().catch(() => undefined);
    if (status === 'signedIn') send();
  });
  const offTabs = env.listenQueue();
  return () => {
    env.document.removeEventListener('visibilitychange', onVisibility);
    offStatus();
    offTabs();
  };
};

/** The stop of the started page; null until `startOffline` runs. */
let running: (() => void) | null = null;

/**
 * Start the offline triggers, once per page (see the top of this file). Answers the stop, which
 * the page never calls; the specs do.
 */
export const startOffline = (given: Partial<StartOfflineEnv> = {}): (() => void) => {
  if (running !== null) return running;
  const env = startEnv(given);
  const stops: Array<() => void> = [];

  // Another tab locked, or is wiping.
  if (env.channel !== null) {
    stops.push(
      env.channel.listen((message) => {
        void env.onMessage(message).catch(() => undefined);
      }),
    );
  }

  // The clock rules, at boot and on every `visibilitychange`. More than 7 days past its expiry the
  // rules delete the reads, and the whole copy then goes, leaving its report (§3.9).
  const clock = (trigger: 'boot' | 'visibility'): void => {
    void env
      .checkClock(trigger)
      .then((verdict) => (verdict === 'wipe' ? env.wipeExpired() : undefined))
      .catch(() => undefined);
  };
  const onVisibility = (): void => clock('visibility');
  env.document.addEventListener('visibilitychange', onVisibility);
  stops.push(() => env.document.removeEventListener('visibilitychange', onVisibility));
  clock('boot');

  stops.push(dropKeyOnLeaving(env));
  stops.push(watchWhileOffline(env));
  stops.push(warmWhenDue(env));

  // S3a.4.
  persistAtLaunch(env);
  stops.push(env.persist());
  stops.push(env.listenAnswers());
  stops.push(reconnectWhenDue(env));
  stops.push(prefetchEvery(env));

  // S4.
  stops.push(sendWhenDue(env));

  const stop = (): void => {
    for (const each of stops.splice(0)) each();
    if (running === stop) running = null;
  };
  running = stop;
  return stop;
};
