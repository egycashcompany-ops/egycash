// Is this page online? One answer, read everywhere (offline-mode design §3.8).
//
// Three states:
//   · `offline`     — the browser reports no network (`navigator.onLine`, its `offline` event);
//   · `unreachable` — it reports one, but the api does not answer: `/health/live` got no answer
//                     (nothing within 10 s, or nothing that is the api's own `{status: 'ok'}`);
//   · `online`      — neither.
//
// The two «not online» states are treated alike everywhere. The distinction only decides when to
// probe: `offline` waits for the browser's own `online` event; while not online the probe runs
// every 30 s, and when the page comes back into view.
//
// A REQUEST THAT GETS NO ANSWER ASKS; IT DOES NOT DECIDE. A `TypeError` (JSON that is not the api's
// envelope included), or a gateway's HTML page read as JSON (`SyntaxError`), while online probes
// the api at once, and only the probe's silence leaves `online`. One request's failure can be its own: a heavy report that outruns the reverse
// proxy's read timeout gets its HTML 504 while the api answers everything else. Taken as the
// network's, it paused every query; the probe answered, the reconnect refetched that query, it
// failed again, and the page went round that loop for as long as the screen stayed open.
//
// It drives TanStack's `onlineManager`, so queries pause on the data they hold instead of failing
// one by one, a page opened already offline included, which never receives an `offline` event. A
// query with nothing to show is not left waiting in silence: it fails and shows its error, and
// loads itself on reconnect (`shared/lib/query-client.ts`). Mutations do not pause: they run with
// `networkMode: 'always'` and fail at once (ADR-044, `shared/lib/query-client.ts`).
//
// A module store, like `platform/realtime/realtime-status.ts`: no provider, read from React with
// `useConnectivity()` and from anywhere else with `isOnline()`. The machine itself is the pure
// `nextConnectivity`; `startConnectivity()`, called once from main.tsx, feeds it. A caller about to
// act on the network (a reload) asks the api itself with `askApi()`, never trusting the browser's
// word alone: the browser says `online` as soon as an interface is up, a captive portal or a wifi
// with no uplink included.
import { useSyncExternalStore } from 'react';
import { onlineManager } from '@tanstack/react-query';
import { healthLiveUrl, type RequestOutcome } from '../../shared/lib/api-client';

export type Connectivity = 'online' | 'unreachable' | 'offline';

/** What the machine hears. */
export type ConnectivityInput =
  /** The browser's word: its `online` or `offline` event, or `navigator.onLine` read again. */
  | { kind: 'browser'; online: boolean }
  /**
   * Did the api answer? A probe's answer either way, or a request's answer. A request that met no
   * answer never comes here directly once the store has started: it asks the probe (`askApi`).
   */
  | { kind: 'reached'; reached: boolean };

/** A page starts from the browser's word: a page opened offline receives no `offline` event. */
export const initialConnectivity = (browserOnline: boolean): Connectivity =>
  browserOnline ? 'online' : 'offline';

/**
 * The machine.
 *
 * - The browser saying there is no network is believed at once.
 * - The browser saying there is one ends `offline` only. It says nothing about the api, so it never
 *   overrides a probe that found the api silent. It is also never enough to act on: a caller about
 *   to reload asks the api first (`askApi`).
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

/** Every answer the api gave, counted: a probe's silence is outweighed by an answer meanwhile. */
let answers = 0;

const set = (next: Connectivity): void => {
  if (next === state) return;
  state = next;
  for (const listener of [...listeners]) listener();
};

const apply = (input: ConnectivityInput): void => {
  if (input.kind === 'reached' && input.reached) answers += 1;
  set(nextConnectivity(state, input));
};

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

// ── Asking the api ───────────────────────────────────────────────────────────

/** How often the api is asked while not online. */
export const PROBE_EVERY_MS = 30_000;

/** A probe that has not answered in this long has not answered. */
export const PROBE_TIMEOUT_MS = 10_000;

/**
 * One `GET /health/live`: true when the api answered it. Not through the api client: the probe
 * reports its own answer, and it carries no token and no cookie.
 *
 * The answer is the api's own body, `{status: 'ok'}` (`apps/api/src/app.ts`), not merely a 2xx: a
 * captive portal, or a proxy's maintenance page, can answer any URL with a 200 page of its own.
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
    if (!response.ok) return false;
    const body = (await response.json()) as unknown;
    return typeof body === 'object' && body !== null && 'status' in body && body.status === 'ok';
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
};

/** The probe the store asks with: the started page's own, or `probeHealth` before it starts. */
let probeApi: () => Promise<boolean> = () => probeHealth();

/** The probe out now, if one is: everyone who asks meanwhile shares its answer. */
let asking: Promise<boolean> | null = null;

/**
 * Ask the api now, whatever the state: one probe at a time, whose answer moves the state like any
 * other (an answer is `online`, silence leaves it). Resolves to whether the api answered.
 *
 * For a caller about to act on the network: a reload offline lands on `/login`, so it is made only
 * on the api's word (`platform/app/stale-build.ts`). A probe's silence while a request was answered
 * is outweighed by that answer: the api did speak.
 */
export const askApi = (): Promise<boolean> => {
  if (asking !== null) return asking;
  const before = answers;
  let sent: Promise<boolean>;
  try {
    sent = probeApi();
  } catch {
    // A probe that throws is no answer.
    sent = Promise.resolve(false);
  }
  asking = sent
    .catch(() => false)
    .then((reached) => {
      asking = null;
      if (!reached && answers !== before) return true;
      apply({ kind: 'reached', reached });
      return reached;
    });
  return asking;
};

/** The stop of the started page; null until `startConnectivity` runs, and after its stop. */
let running: (() => void) | null = null;

/**
 * The api client's report on each request (`setOnRequestOutcome`, registered in main.tsx).
 *
 * An answer is `online` at once. No answer, while online, asks the api, and only its silence too
 * leaves `online` (see the top of this file). Before the store has started there is no probe to
 * ask, and the request's own word stands.
 */
export const reportRequestOutcome = (outcome: RequestOutcome): void => {
  if (outcome.reached) {
    apply({ kind: 'reached', reached: true });
    return;
  }
  if (running === null) {
    apply({ kind: 'reached', reached: false });
    return;
  }
  if (state === 'online') void askApi();
};

// ── The inputs ───────────────────────────────────────────────────────────────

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

/**
 * Start listening, once per page: the window's `online` and `offline`, the page coming back into
 * view, the probe, and TanStack's online manager. Returns the stop, which the page never calls; the
 * specs do.
 */
export const startConnectivity = (env: ConnectivityEnv = browserEnvironment()): (() => void) => {
  if (running !== null) return running;
  probeApi = env.probe;
  set(initialConnectivity(env.browserOnline()));

  /** The probe on a timer or a return to view: only while not online. */
  const probe = (): void => {
    if (state !== 'online') void askApi();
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
  const unsubscribe = connectivity.subscribe(schedule);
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
    probeApi = () => probeHealth();
    running = null;
  };
  return running;
};
