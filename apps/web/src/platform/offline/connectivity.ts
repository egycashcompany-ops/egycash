// Is this page online? One answer, read everywhere (offline-mode design §3.8).
//
// Three states:
//   · `offline`     — the browser reports no network (`navigator.onLine`, its `offline` event);
//   · `unreachable` — it reports one, but the api does not answer: a request met a `TypeError` or
//                     a gateway's HTML page read as JSON (`SyntaxError`), or `/health/live` did not
//                     answer;
//   · `online`      — neither.
//
// The two «not online» states are treated alike everywhere. The distinction only decides when to
// probe: on becoming `unreachable` the api is asked at once, because a network is there and the
// server may answer any moment; `offline` waits for the browser's own `online` event. Either way
// the probe runs every 30 s while not online, and when the page comes back into view.
//
// It drives TanStack's `onlineManager`, so queries pause on the data they hold instead of failing
// one by one, and a page opened already offline, which never receives an `offline` event, pauses
// too. Mutations do not pause: they run with `networkMode: 'always'` and fail at once (ADR-043,
// `shared/lib/query-client.ts`).
//
// A module store, like `platform/realtime/realtime-status.ts`: no provider, read from React with
// `useConnectivity()` and from anywhere else with `isOnline()`. The machine itself is the pure
// `nextConnectivity`; `startConnectivity()`, called once from main.tsx, feeds it.
import { useSyncExternalStore } from 'react';
import { onlineManager } from '@tanstack/react-query';
import { healthLiveUrl, type RequestOutcome } from '../../shared/lib/api-client';

export type Connectivity = 'online' | 'unreachable' | 'offline';

/** What the machine hears. */
export type ConnectivityInput =
  /** The browser's word: its `online` or `offline` event, or `navigator.onLine` read again. */
  | { kind: 'browser'; online: boolean }
  /** A request's outcome, or a probe's: did the api answer? */
  | { kind: 'reached'; reached: boolean };

/** A page starts from the browser's word: a page opened offline receives no `offline` event. */
export const initialConnectivity = (browserOnline: boolean): Connectivity =>
  browserOnline ? 'online' : 'offline';

/**
 * The machine.
 *
 * - The browser saying there is no network is believed at once.
 * - The browser saying there is one ends `offline` only. It says nothing about the api, so it never
 *   overrides a request or a probe that found the api silent.
 * - An answer from the api is `online` from any state. `navigator.onLine` has false negatives, and
 *   a server that answered is the stronger evidence.
 * - No answer is `unreachable`, or stays `offline` when the browser already said so.
 */
export const nextConnectivity = (state: Connectivity, input: ConnectivityInput): Connectivity => {
  if (input.kind === 'browser') {
    if (!input.online) return 'offline';
    return state === 'offline' ? 'online' : state;
  }
  if (input.reached) return 'online';
  return state === 'offline' ? 'offline' : 'unreachable';
};

// ── The store ────────────────────────────────────────────────────────────────

type Listener = () => void;

let state: Connectivity = 'online';
const listeners = new Set<Listener>();

const set = (next: Connectivity): void => {
  if (next === state) return;
  state = next;
  for (const listener of [...listeners]) listener();
};

const apply = (input: ConnectivityInput): void => set(nextConnectivity(state, input));

export const connectivity = {
  subscribe: (listener: Listener): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  getSnapshot: (): Connectivity => state,
  /**
   * For `useSyncExternalStore` outside a live browser: the web test harness renders to static
   * markup. `online`, because a render with no browser has no network to have lost, and so says
   * nothing about one: no banner, no notice.
   */
  getServerSnapshot: (): Connectivity => 'online',
};

/** The one question most callers ask. `unreachable` and `offline` alike are «not online». */
export const isOnline = (): boolean => state === 'online';

export const useConnectivity = (): Connectivity =>
  useSyncExternalStore(
    connectivity.subscribe,
    connectivity.getSnapshot,
    connectivity.getServerSnapshot,
  );

/** The api client's report on each request (`setOnRequestOutcome`, registered in main.tsx). */
export const reportRequestOutcome = (outcome: RequestOutcome): void =>
  apply({ kind: 'reached', reached: outcome.reached });

// ── The inputs ───────────────────────────────────────────────────────────────

/** How often the api is asked while not online. */
export const PROBE_EVERY_MS = 30_000;

/** A probe that has not answered in this long has not answered. */
export const PROBE_TIMEOUT_MS = 10_000;

/**
 * One `GET /health/live`: true when the api answered it. Not through the api client: the probe
 * reports its own answer, and it carries no token and no cookie.
 */
export const probeHealth = async (
  url: string = healthLiveUrl(),
  timeoutMs: number = PROBE_TIMEOUT_MS,
): Promise<boolean> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      cache: 'no-store',
      credentials: 'omit',
      signal: controller.signal,
    });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
};

/** Something events are announced on: the window, the document. */
interface Announcer {
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

/** What `startConnectivity` listens to and drives. The browser's own by default; fakes in specs. */
export interface ConnectivityEnv {
  /** Where `online` and `offline` are announced. */
  window: Announcer;
  /** Where `visibilitychange` is announced, and whether the page is in view. */
  document: Announcer & { readonly visibilityState: DocumentVisibilityState };
  /** `navigator.onLine`. */
  browserOnline: () => boolean;
  /** One probe of the api: whether it answered. */
  probe: () => Promise<boolean>;
  /** TanStack's online manager, which follows this store. */
  onlineManager: Pick<typeof onlineManager, 'setEventListener'>;
}

const browserEnvironment = (): ConnectivityEnv => ({
  window,
  document,
  browserOnline: () => navigator.onLine !== false,
  probe: () => probeHealth(),
  onlineManager,
});

let running: (() => void) | null = null;

/**
 * Start listening, once per page: the window's `online` and `offline`, the page coming back into
 * view, the probe, and TanStack's online manager. Returns the stop, which the page never calls; the
 * specs do.
 */
export const startConnectivity = (env: ConnectivityEnv = browserEnvironment()): (() => void) => {
  if (running !== null) return running;
  set(initialConnectivity(env.browserOnline()));

  let probing = false;
  const probe = (): void => {
    if (probing || state === 'online') return;
    probing = true;
    // A probe that throws is no answer.
    void env
      .probe()
      .catch(() => false)
      .then((reached) => {
        probing = false;
        apply({ kind: 'reached', reached });
      });
  };

  let timer: ReturnType<typeof setInterval> | null = null;
  const schedule = (): void => {
    if (state === 'online') {
      if (timer !== null) clearInterval(timer);
      timer = null;
      return;
    }
    // A hidden page does not poll: coming back into view asks at once instead.
    timer ??= setInterval(() => {
      if (env.document.visibilityState !== 'hidden') probe();
    }, PROBE_EVERY_MS);
  };

  let last = state;
  const onChange = (): void => {
    if (state === 'unreachable' && last !== 'unreachable') probe();
    last = state;
    schedule();
  };
  const unsubscribe = connectivity.subscribe(onChange);
  schedule();

  const onOnline = (): void => apply({ kind: 'browser', online: true });
  const onOffline = (): void => apply({ kind: 'browser', online: false });
  // Back in view: an event may have been missed while the page slept, so the browser is asked
  // again, and the api is probed when the answer is still «not online».
  const onVisibility = (): void => {
    if (env.document.visibilityState !== 'visible') return;
    apply({ kind: 'browser', online: env.browserOnline() });
    probe();
  };
  env.window.addEventListener('online', onOnline);
  env.window.addEventListener('offline', onOffline);
  env.document.addEventListener('visibilitychange', onVisibility);

  env.onlineManager.setEventListener((setOnline) => {
    setOnline(isOnline());
    return connectivity.subscribe(() => setOnline(isOnline()));
  });

  running = () => {
    env.window.removeEventListener('online', onOnline);
    env.window.removeEventListener('offline', onOffline);
    env.document.removeEventListener('visibilitychange', onVisibility);
    unsubscribe();
    if (timer !== null) clearInterval(timer);
    timer = null;
    running = null;
  };
  return running;
};
