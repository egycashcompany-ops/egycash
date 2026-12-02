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
// S3a.4 adds `persist()` at each launch, the persister, the prefetch and the reconnect sequence;
// S4 the send runner.
//
// WITHOUT A COPY ON THE PHONE nothing here acts: the clock rules and the warm find no header, no
// tab broadcasts, no key is ever held, and the status is never `offline`. The header read opens the copy's database without
// creating it (`copy-store.ts`), so a phone that never enrolled is left without one.
//
// Everything it listens to and calls comes in one environment, the browser's and the app's own by
// default, so `start.spec.ts` drives each trigger with fakes.
import { store } from '../../store';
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
import { currentBuild, needsWarm, warmChunks } from './warm-chunks';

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
  /** This page's channel to the other tabs; null without `BroadcastChannel`. */
  channel: OfflineChannel | null;
  onMessage: (message: OfflineMessage) => Promise<unknown>;
  checkClock: (trigger: 'boot' | 'visibility') => Promise<unknown>;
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
}

const browserServiceWorker = (): ServiceWorkerHost | null =>
  typeof navigator !== 'undefined' && 'serviceWorker' in navigator ? navigator.serviceWorker : null;

const startEnv = (given: Partial<StartOfflineEnv>): StartOfflineEnv => {
  const build = given.build ?? currentBuild(document, window.location.origin);
  return {
    store: given.store ?? store,
    document: given.document ?? document,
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

  // The clock rules, at boot and on every `visibilitychange`.
  const clock = (trigger: 'boot' | 'visibility'): void => {
    void env.checkClock(trigger).catch(() => undefined);
  };
  const onVisibility = (): void => clock('visibility');
  env.document.addEventListener('visibilitychange', onVisibility);
  stops.push(() => env.document.removeEventListener('visibilitychange', onVisibility));
  clock('boot');

  stops.push(dropKeyOnLeaving(env));
  stops.push(watchWhileOffline(env));
  stops.push(warmWhenDue(env));

  const stop = (): void => {
    for (const each of stops.splice(0)) each();
    if (running === stop) running = null;
  };
  running = stop;
  return stop;
};
