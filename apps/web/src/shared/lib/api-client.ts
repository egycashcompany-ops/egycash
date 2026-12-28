// Platform API client: envelope-aware fetch wrapper with in-memory access token
// and silent refresh on expiry (ADR-006 — the token never touches storage APIs).
import {
  type ApiEnvelope,
  type ApiErrorDetail,
  type PageMeta,
  type Paginated,
  type WorkflowEnvelopeDto,
} from '@ecms/contracts';

const BASE_URL: string =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? 'http://localhost:3000/api/v1';

let accessToken: string | null = null;

export const setAccessToken = (token: string | null): void => {
  accessToken = token;
};

/**
 * Read the CURRENT in-memory token — for the realtime socket's auth callback, which re-reads it
 * on every (re)connect so a handshake never carries a token older than the last silent refresh.
 * The token still never touches storage APIs (ADR-006); this hands out the live value only.
 */
export const getAccessToken = (): string | null => accessToken;

/**
 * The api's origin — where the Socket.IO endpoint lives.
 *
 * `VITE_API_BASE_URL` is RELATIVE in every real deployment (`/api/v1`, `/ecms/api/v1` — see
 * docs/09-guides/railway-deployment.md); only the dev default is absolute. `new URL(relative)`
 * throws, so the document's own origin is the base — which is also the right answer, because a
 * relative base URL means the api is served same-origin with the app.
 */
export const originOf = (baseUrl: string, documentOrigin: string): string => {
  try {
    return new URL(baseUrl, documentOrigin).origin;
  } catch {
    return documentOrigin;
  }
};

export const apiOrigin = (): string => originOf(BASE_URL, window.location.origin);

/**
 * The api's liveness probe, `GET <base path>/health/live`, from the api base URL.
 *
 * The api serves it beside `/api/v1` under the same base path (`apps/api/src/app.ts`), so
 * `/ecms/api/v1` probes `/ecms/health/live`, `/api/v1` probes `/health/live`, and the dev default
 * probes the api's own port. The service worker never touches either path, so a probe that answers
 * is the server answering, never a cache.
 */
export const healthLiveUrlOf = (baseUrl: string): string =>
  `${baseUrl.replace(/\/api\/v1\/?$/, '')}/health/live`;

export const healthLiveUrl = (): string => healthLiveUrlOf(BASE_URL);

/**
 * The branch the command bar's switcher has narrowed to, sent on every request but one kind: a named
 * file or document, which a screen has already chosen (see `getRaw`).
 * A header rather than a query parameter, since threading it through each call would be a change
 * nobody could keep up to date. The server treats it as a narrowing of the caller's own grants and
 * never as a widening, so it carries no authority: a request that omits it simply sees everything
 * the account may see.
 */
let activeBranch: string | null = null;

export const setActiveBranch = (branchId: string | null): void => {
  activeBranch = branchId;
};

/**
 * The branch requests are narrowed to right now — read by a run of several requests, so it can
 * stop rather than send its later requests to a branch switched to meanwhile.
 */
export const getActiveBranch = (): string | null => activeBranch;

/**
 * Runs of several requests in flight that depend on the branch above (a paste sent in batches).
 * While one goes, the switcher does not switch: a switch reloads the page, and a reload the reader
 * declines would leave the tab on the new branch with the run's lines waiting to be sent there.
 */
let branchHolds = 0;

/** Hold the branch switch until the returned release is called (once). */
export const holdBranchSwitch = (): (() => void) => {
  branchHolds += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    branchHolds -= 1;
  };
};

export const branchSwitchHeld = (): boolean => branchHolds > 0;

// Definitive auth loss (refresh failed mid-session): the app registers ONE handler here
// (main.tsx) that signs Redux out and clears the query cache, so RequireAuth redirects to
// /login instead of stranding the user on an error screen. Registered as a callback to keep
// this module free of store/react imports.
let onAuthLost: (() => void) | null = null;

export const setOnAuthLost = (handler: (() => void) | null): void => {
  onAuthLost = handler;
};

/**
 * Whether a request reached the server, for the connectivity store (`platform/offline/
 * connectivity.ts`), which main.tsx registers here as it registers `onAuthLost`, so this module
 * stays free of store imports.
 *
 * - `reached: true` for any answer read, an error code included: a refusal is the server speaking.
 * - `reached: false` for no answer: the network failed (`TypeError`), or what came back is not the
 *   api's: a gateway's HTML page read as JSON (`SyntaxError`), or JSON that is not the api's
 *   envelope, such as an edge proxy's own error body (`TypeError`, as reading it always failed).
 * - Nothing for a request this page aborted: it says nothing about the network.
 */
export interface RequestOutcome {
  reached: boolean;
}

let onRequestOutcome: ((outcome: RequestOutcome) => void) | null = null;

export const setOnRequestOutcome = (handler: ((outcome: RequestOutcome) => void) | null): void => {
  onRequestOutcome = handler;
};

const reportOutcome = (reached: boolean): void => {
  try {
    onRequestOutcome?.({ reached });
  } catch {
    // The listener's failure is never the request's.
  }
};

/** No answer at all: the network failed, or the answer was a page that is not the api's. */
const isNoAnswer = (error: unknown): boolean =>
  error instanceof TypeError || error instanceof SyntaxError;

/**
 * What a request that met no answer leaves the person to know (ADR-044, decision 2), read as it was
 * to be sent, not when its failure is worded: by then the browser may report something else.
 *
 * - `notSent`: the browser reported no network as it was about to go. It never left: `OFFLINE`.
 * - `outcomeUnknown`: a write that left and got no answer (the connection dropped, or a gateway's
 *   page came back). The server may have done it, so the person is asked to check before
 *   repeating it: with no `Idempotency-Key` store (API Standards §6) a repeated create is a second
 *   record.
 *
 * Neither for anything else: a read that met no answer, or a `TypeError` that is a programming
 * error, is today's `NETWORK` (`errors.ts`).
 */
export type Unanswered = 'notSent' | 'outcomeUnknown';

const unanswered = new WeakMap<object, Unanswered>();

/** What `errorMessage` asks of a failure: was it a request that met no answer, and which kind? */
export const unansweredAs = (error: unknown): Unanswered | null =>
  typeof error === 'object' && error !== null ? (unanswered.get(error) ?? null) : null;

const browserReportsNoNetwork = (): boolean =>
  typeof navigator !== 'undefined' && navigator.onLine === false;

/** A request that only reads. Anything else may change something on the server. */
const isRead = (method: string | undefined): boolean =>
  ['GET', 'HEAD', 'OPTIONS'].includes((method ?? 'GET').toUpperCase());

const markUnanswered = (
  error: unknown,
  noNetworkAtSend: boolean,
  method: string | undefined,
): void => {
  if (typeof error !== 'object' || error === null) return;
  if (noNetworkAtSend) unanswered.set(error, 'notSent');
  else if (!isRead(method)) unanswered.set(error, 'outcomeUnknown');
};

/** `fetch`, with a network failure reported. A response is reported once its body is read. */
const send = async (url: string, init: RequestInit): Promise<Response> => {
  const noNetworkAtSend = browserReportsNoNetwork();
  try {
    return await fetch(url, init);
  } catch (error) {
    if (isNoAnswer(error)) {
      reportOutcome(false);
      markUnanswered(error, noNetworkAtSend, init.method);
    }
    throw error;
  }
};

/**
 * The body of an answer: read, the server answered; unreadable, it did not. A response came, so
 * the request had left: a write's outcome is then unknown.
 */
const readAnswer = async <B>(read: () => Promise<B>, method: string | undefined): Promise<B> => {
  try {
    const body = await read();
    reportOutcome(true);
    return body;
  } catch (error) {
    if (isNoAnswer(error)) {
      reportOutcome(false);
      markUnanswered(error, false, method);
    }
    throw error;
  }
};

/**
 * Is this the api's own envelope (`ApiEnvelope`): `success`, and an `error` when it is false? An
 * intermediary can answer with JSON of its own (an edge proxy's `{status: 'error', …}` 502), and
 * that is no more the api's answer than a gateway's HTML page.
 */
const isEnvelope = (body: unknown): boolean => {
  if (typeof body !== 'object' || body === null || !('success' in body)) return false;
  if (body.success === true) return true;
  return (
    body.success === false &&
    'error' in body &&
    typeof body.error === 'object' &&
    body.error !== null
  );
};

/**
 * An answer came, and it was not the api's. The network is there, then, and what is missing is the
 * service behind it: the sign-in page words the two apart (`login-failure.ts`).
 */
export class AnotherServersAnswer extends TypeError {
  override name = 'AnotherServersAnswer';

  constructor() {
    super('The answer is not the api’s envelope.');
  }
}

/**
 * The answer that is not the api's envelope: no answer, as a gateway's HTML page is. A `TypeError`,
 * which reading it as the envelope always threw, so a read keeps its `NETWORK` wording.
 */
const notTheEnvelope = (): TypeError => new AnotherServersAnswer();

/** The envelope of an answer (`readAnswer`); anything else is no answer (`notTheEnvelope`). */
const readEnvelope = <B>(response: Response, method: string | undefined): Promise<B> =>
  readAnswer(async () => {
    const body: unknown = await response.json();
    if (!isEnvelope(body)) throw notTheEnvelope();
    return body as B;
  }, method);

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly details?: ApiErrorDetail[],
    /**
     * The server's own id for this exact request (`ApiFailure.requestId`, also on the
     * `X-Request-Id` header). Carried because a failure the user can only describe as "something
     * went wrong" is a failure nobody can look up — with this, one line from a screenshot finds
     * the request in the API log.
     */
    readonly requestId?: string,
  ) {
    super(message);
  }
}

/** The success half of the envelope, `data` and `meta` both — what `postWithMeta` hands back. */
export interface DataWithMeta<T, M> {
  data: T;
  meta: M | undefined;
}

const rawEnvelope = async <T, M>(
  path: string,
  init: RequestInit = {},
): Promise<DataWithMeta<T, M>> => {
  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'application/json');
  if (accessToken !== null) headers.set('Authorization', `Bearer ${accessToken}`);
  if (activeBranch !== null) headers.set('X-Active-Branch', activeBranch);

  const response = await send(`${BASE_URL}${path}`, {
    ...init,
    headers,
    credentials: 'include', // the refresh cookie rides only on /auth paths
  });
  if (response.status === 204) {
    reportOutcome(true);
    return { data: undefined as T, meta: undefined };
  }

  const body = await readEnvelope<ApiEnvelope<T, M>>(response, init.method);
  if (body.success) return { data: body.data, meta: body.meta };
  throw new ApiError(
    body.error.code,
    body.error.message,
    response.status,
    body.error.details,
    body.error.requestId,
  );
};

const rawRequest = async <T>(path: string, init: RequestInit = {}): Promise<T> =>
  (await rawEnvelope<T, unknown>(path, init)).data;

/**
 * The inactivity window the SERVER enforces, in minutes; `0` means it is switched off.
 *
 * Learned from the server rather than configured here, and re-learned on every renewal, so the
 * countdown on screen can never be counting to a different number than the rule that will
 * actually close the session. Unknown until the first login or renewal answers, which is why it
 * starts at `0` — counting down to a guess would be worse than not counting down yet.
 */
let idleMinutes = 0;

export const setIdleMinutes = (minutes: number): void => {
  idleMinutes = Number.isFinite(minutes) && minutes > 0 ? minutes : 0;
};

export const getIdleMinutes = (): number => idleMinutes;

/**
 * What a renewal came to.
 *
 * - `renewed`: a fresh access token is in hand.
 * - `signedOut`: the server said no — the session is revoked, expired, idle-closed or the cookie is
 *   gone (a 4xx). Only this one signs the person out.
 * - `unavailable`: the answer never came or was not about the session — a dropped connection, a
 *   gateway's error page, a 5xx while a deploy swaps instances, or a 429 from the rate limiter. The
 *   session may well be fine, so the person stays signed in and the renewal is tried again later.
 *   Treating these as a lost session used to sign people out mid-work whenever the network
 *   blinked, a deploy rolled, or an office of colleagues shared one rate-limit bucket.
 */
export type RenewOutcome = 'renewed' | 'signedOut' | 'unavailable';

/** A 4xx other than 408/429 is the server's answer about this session; anything else is not. */
const outcomeOfFailure = (error: unknown): RenewOutcome =>
  error instanceof ApiError &&
  error.status >= 400 &&
  error.status < 500 &&
  error.status !== 408 &&
  error.status !== 429
    ? 'signedOut'
    : 'unavailable';

/**
 * One rotation of the refresh token: the request, and what its answer leaves behind. `presence`
 * says whether a PERSON is behind it (`RefreshSessionSchema`): only those move the server's
 * inactivity clock. A request that met an expired access token says `false`, so a badge polling an
 * abandoned screen renews the token without keeping the session alive.
 *
 * A refusal that comes after a sign-in has set its own token is of the cookie that sign-in replaced:
 * it says nothing of the session here now, so it is `unavailable`, and the token stays. The return of
 * the network starts both at once (`platform/offline/reconnect.ts`, and a sign-in still being tried,
 * `platform/auth/sign-in-resend.ts`), and the person who had just signed in was signed out.
 *
 * It never rejects: whatever goes wrong is an outcome. `refreshOnce` relies on that to hand the
 * cross-tab lock back.
 */
const rotateOnce = async (presence: boolean): Promise<RenewOutcome> => {
  const held = accessToken;
  try {
    const data = await rawRequest<{ accessToken: string; idleMinutes?: number }>('/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ presence }),
    });
    setAccessToken(data.accessToken);
    if (data.idleMinutes !== undefined) setIdleMinutes(data.idleMinutes);
    return 'renewed';
  } catch (error) {
    const outcome = outcomeOfFailure(error);
    if (outcome !== 'signedOut') return outcome;
    if (accessToken !== null && accessToken !== held) return 'unavailable';
    setAccessToken(null);
    return outcome;
  }
};

/**
 * The Web Lock every tab of this origin renews under. The name is part of the contract between
 * builds: a tab still on the last deploy and one on the new must queue on the same lock.
 */
const REFRESH_LOCK = 'ecms-auth-refresh';

/**
 * How long a tab waits its turn for that lock. A rotation takes well under a second, so this is a
 * queue of many tabs on a slow network, or one rotation that hangs (`refreshOnce`).
 */
export const REFRESH_LOCK_WAIT_MS = 15_000;

/** The browser's lock manager, or null where Web Locks are absent (an older browser). */
const webLocks = (): Pick<LockManager, 'request'> | null => {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  return typeof locks?.request === 'function' ? locks : null;
};

/**
 * One renewal, one tab at a time across the whole browser.
 *
 * The tabs share one cookie jar, but each has its own access token and its own single flight
 * (below). Two tabs whose tokens ran out together therefore rotated the same refresh token side by
 * side, and the server could not tell the loser from a stolen cookie replayed: it revoked the
 * session (`refresh-reuse`, auth.service.ts). On 2026-11-25 every open tab did that at once and
 * thirteen sessions were revoked. The server now takes the previous token too (ADR-006, amended),
 * but one that reaches it late, after another was answered, still leaves the browser with a spent
 * one. Under the lock a tab that waited sends the cookie the tab before it has already rotated, and
 * gets a token of its own: rotations one after another, never two at once.
 *
 * - **Held for one request**, never across the pauses between retries, so a tab riding out an
 *   outage does not keep the others waiting for its next try.
 * - **Never left held.** The browser hands the lock back when the callback settles, and the
 *   callback cannot reject (`rotateOnce`); it also hands it back when the holding tab is closed or
 *   reloaded, so no tab waits on one that went away.
 * - **A lock refused is `unavailable`.** The browser refuses one to a document that is no longer
 *   active (a tab being torn down) or to a context that may not use locks. Nothing is sent, the
 *   person stays signed in, and the next renewal asks again: a rotation outside the lock, while
 *   other tabs queue on it, is the race this closes.
 * - **The wait is bounded, the rotation is not.** A tab that has waited `REFRESH_LOCK_WAIT_MS`
 *   for the lock gives up the wait: `unavailable`, nothing sent, tried again later. Otherwise one
 *   rotation hung on a stalled api would hold every other tab's renewals, and every new tab's page
 *   load, for as long as it hangs. The rotation that holds the lock is never cut short: ended
 *   while it may still reach the server, its reply would be lost, and the browser left one token
 *   behind.
 * - **Where Web Locks are absent**, the renewal runs per tab exactly as it did before.
 */
const refreshOnce = async (presence: boolean): Promise<RenewOutcome> => {
  const locks = webLocks();
  if (locks === null) return rotateOnce(presence);
  const giveUp = new AbortController();
  const timer = setTimeout(() => giveUp.abort(), REFRESH_LOCK_WAIT_MS);
  try {
    return await locks.request(REFRESH_LOCK, { signal: giveUp.signal }, () => {
      clearTimeout(timer);
      return rotateOnce(presence);
    });
  } catch {
    return 'unavailable';
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Pauses before re-asking after an `unavailable` answer: two more tries over about 4 seconds,
 * enough to ride out a blip or an instance swap without leaving a waiting request hanging.
 */
export const REFRESH_RETRY_DELAYS_MS: readonly number[] = [1_000, 3_000];

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const refreshWithRetry = async (presence: boolean): Promise<RenewOutcome> => {
  let outcome = await refreshOnce(presence);
  for (const delay of REFRESH_RETRY_DELAYS_MS) {
    if (outcome !== 'unavailable') break;
    await wait(delay);
    outcome = await refreshOnce(presence);
  }
  return outcome;
};

// SINGLE-FLIGHT (refresh-race fix): the refresh token rotates server-side, so N concurrent 401s
// firing N refreshes make the client race itself: a rotation that comes late spends the token of the
// one before, and a browser left holding a spent one has its session revoked as token reuse. All
// concurrent callers therefore share ONE in-flight refresh (its retries included); the slot is
// released the moment it settles (no lock outlives the request), and a refused refresh reports auth
// loss exactly once — from the shared promise, never from each waiter. That is within one tab;
// between tabs, the Web Lock in `refreshOnce` keeps the rotations apart.
//
// A PERSON'S RENEWAL IS NEVER LOST IN A REQUEST'S. If a renewal a request started is in flight when
// the guard asks for one because somebody is there, the guard waits for it and then renews again,
// as a person. Joining it instead would leave the server's clock where it was, and the next
// activity renewal could find the session one whole cadence older than it should be. The two run
// one after the other, never side by side, so they cannot race a rotation either.
let refreshPromise: Promise<RenewOutcome> | null = null;
let inFlightIsPresence = false;

const sharedRefresh = (presence: boolean): Promise<RenewOutcome> => {
  if (refreshPromise !== null) {
    if (!presence || inFlightIsPresence) return refreshPromise;
    return refreshPromise.then((outcome) =>
      outcome === 'renewed' ? sharedRefresh(true) : outcome,
    );
  }
  inFlightIsPresence = presence;
  refreshPromise = refreshWithRetry(presence)
    .then((outcome) => {
      if (outcome === 'signedOut') {
        try {
          onAuthLost?.();
        } catch {
          // A throwing auth-loss handler must never poison the shared promise: every waiter
          // still settles with its ORIGINAL error and the slot still releases below.
        }
      }
      return outcome;
    })
    .finally(() => {
      refreshPromise = null;
    });
  return refreshPromise;
};

/**
 * The lazy path: did the silent refresh produce a token to retry the request with? A request, not a
 * person, so it does not move the inactivity clock: the guard renews for the person.
 */
const tryRefresh = async (): Promise<boolean> => (await sharedRefresh(false)) === 'renewed';

/**
 * Renew the session because somebody is USING it, not because a request failed.
 *
 * Shares the single-flight promise above, so a renewal and a request that happens to hit an
 * expired token at the same moment are one rotation, never two racing ones — which is the same
 * reason the lazy path shares it.
 */
export const renewSession = (): Promise<RenewOutcome> => sharedRefresh(true);

/**
 * A renewal no person asked for, made only to close the session it renews: the sign-out made
 * without the network, completed later (`platform/auth/pending-sign-out.ts`, offline-mode design
 * §3.8). The shared single flight and the cross-tab lock, as every renewal; `presence: false`, so
 * it is not the person's activity (ADR-039).
 */
export const renewWithoutPresence = (): Promise<RenewOutcome> => sharedRefresh(false);

/**
 * The first renewal of a page load: whether a session can be resumed from the refresh cookie.
 *
 * The same request and the same retries as `renewSession`, so a blip or an instance swap during a
 * deploy is ridden out instead of showing the sign-in form to someone who is still signed in. It
 * renews as a person: a page is loaded by somebody, and the guard counts the load as activity too. It
 * does not raise auth loss: on the way in there is nothing to sign out of yet — the caller simply
 * shows the sign-in form when this is not `renewed`.
 */
export const refreshAtBootstrap = (): Promise<RenewOutcome> => refreshWithRetry(true);

/** Run a request with one silent-refresh retry on an expired/invalid access token. */
const withSilentRefresh = async <R>(path: string, run: () => Promise<R>): Promise<R> => {
  try {
    return await run();
  } catch (error) {
    if (
      error instanceof ApiError &&
      (error.code === 'AUTH_TOKEN_EXPIRED' || error.code === 'AUTH_TOKEN_INVALID') &&
      !path.startsWith('/auth/refresh')
    ) {
      if (await tryRefresh()) return run();
    }
    throw error;
  }
};

/** Request with one silent-refresh retry on an expired/invalid access token. */
export const api = <T>(path: string, init: RequestInit = {}): Promise<T> =>
  withSilentRefresh(path, () => rawRequest<T>(path, init));

/**
 * `options.signal` cuts a request nobody waits for any more (a sign-in whose screen was left): a cut
 * write may have been done all the same, so the caller must mean nothing by its end.
 */
export const post = <T>(path: string, body: unknown, options: ReadOptions = {}): Promise<T> =>
  api<T>(path, { method: 'POST', body: JSON.stringify(body), ...signalInit(options) });

/**
 * A POST whose answer carries its own `meta` beside `data` — an action that grew without changing
 * `data` for the clients that read only that (API Standards §2; the ATM mail accept's refusals).
 * Same silent refresh as `post`.
 */
export const postWithMeta = <T, M>(path: string, body: unknown): Promise<DataWithMeta<T, M>> => {
  const init: RequestInit = { method: 'POST', body: JSON.stringify(body) };
  return withSilentRefresh(path, () => rawEnvelope<T, M>(path, init));
};

/**
 * What a read may carry beside its path: the AbortSignal TanStack Query hands a `queryFn`. Passed
 * on to `fetch`, it stops a read the cache no longer wants — a superseded refetch, a screen left —
 * on the wire, instead of letting it run to the end for an answer nobody reads.
 */
export interface ReadOptions {
  signal?: AbortSignal | undefined;
}

/** `{ signal }` only when there is one — a read without one sends exactly what it always did. */
const signalInit = (options: ReadOptions): RequestInit =>
  options.signal === undefined ? {} : { signal: options.signal };

export const get = <T>(path: string, options: ReadOptions = {}): Promise<T> =>
  api<T>(path, signalInit(options));

/** A GET whose answer carries its own `meta` beside `data` (as `postWithMeta`). Same silent refresh. */
export const getWithMeta = <T, M>(
  path: string,
  options: ReadOptions = {},
): Promise<DataWithMeta<T, M>> =>
  withSilentRefresh(path, () => rawEnvelope<T, M>(path, signalInit(options)));

/** List fetch that preserves the pagination `meta` envelope (API Standards §4). */
const rawPage = async <T>(path: string, options: ReadOptions = {}): Promise<Paginated<T>> => {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (accessToken !== null) headers.set('Authorization', `Bearer ${accessToken}`);
  if (activeBranch !== null) headers.set('X-Active-Branch', activeBranch);
  const response = await send(`${BASE_URL}${path}`, {
    headers,
    credentials: 'include',
    ...signalInit(options),
  });
  const body = await readEnvelope<ApiEnvelope<T[]>>(response, 'GET');
  if (!body.success) {
    throw new ApiError(
      body.error.code,
      body.error.message,
      response.status,
      body.error.details,
      body.error.requestId,
    );
  }
  const items = body.data;
  const meta: PageMeta = body.meta ?? {
    page: 1,
    pageSize: items.length,
    totalItems: items.length,
    totalPages: 1,
  };
  return { items, meta };
};

export const getPage = async <T>(
  path: string,
  options: ReadOptions = {},
): Promise<Paginated<T>> => {
  try {
    return await rawPage<T>(path, options);
  } catch (error) {
    if (
      error instanceof ApiError &&
      (error.code === 'AUTH_TOKEN_EXPIRED' || error.code === 'AUTH_TOKEN_INVALID')
    ) {
      if (await tryRefresh()) return rawPage<T>(path, options);
    }
    throw error;
  }
};

export const patch = <T>(path: string, body: unknown): Promise<T> =>
  api<T>(path, { method: 'PATCH', body: JSON.stringify(body) });

/** `postWithMeta` for a PATCH — an update that says something beside the record it returns. */
export const patchWithMeta = <T, M>(path: string, body: unknown): Promise<DataWithMeta<T, M>> => {
  const init: RequestInit = { method: 'PATCH', body: JSON.stringify(body) };
  return withSilentRefresh(path, () => rawEnvelope<T, M>(path, init));
};

/** Replace a resource whole — the server never merges what a PUT carries. */
export const put = <T>(path: string, body: unknown): Promise<T> =>
  api<T>(path, { method: 'PUT', body: JSON.stringify(body) });

/**
 * GET an answer that is not the JSON envelope (a document's HTML, a file's bytes), with the same
 * one-shot silent-refresh retry as `api`.
 *
 * `narrowed` sends the switcher's branch, for a LIST written to a file. One named file or document
 * goes without it: the screen that shows it already chose it, sometimes from a list the switcher
 * does not narrow or under a key of another reach, and its own route still asks the reader's grant.
 *
 * A refusal still speaks the envelope, so it is thrown as `api` throws one: under the server's own
 * code (`FILE_SCAN_PENDING`, `NOT_FOUND`), which `errors.ts` words. What is not the envelope (a
 * gateway's page) names no code, so it is thrown under the caller's `failedCode`.
 */
const getRaw = async (
  path: string,
  failedCode: string,
  failedMessage: string,
  narrowed = false,
): Promise<Response> => {
  const request = (): RequestInit => {
    const headers = new Headers();
    if (accessToken !== null) headers.set('Authorization', `Bearer ${accessToken}`);
    if (narrowed && activeBranch !== null) headers.set('X-Active-Branch', activeBranch);
    return { headers, credentials: 'include' };
  };
  let response = await send(`${BASE_URL}${path}`, request());
  if (response.status === 401 && (await tryRefresh())) {
    response = await send(`${BASE_URL}${path}`, request());
  }
  if (response.ok) return response;
  const body = await readEnvelope<ApiEnvelope<unknown>>(response, 'GET').catch(() => null);
  if (body === null || body.success) {
    throw new ApiError(failedCode, failedMessage, response.status);
  }
  throw new ApiError(
    body.error.code,
    body.error.message,
    response.status,
    body.error.details,
    body.error.requestId,
  );
};

/** Fetch a raw text response (endpoints outside the JSON envelope, e.g. document HTML). */
export const getText = async (path: string): Promise<string> => {
  const response = await getRaw(path, 'FETCH_FAILED', 'text fetch failed');
  return readAnswer(() => response.text(), 'GET');
};

/**
 * `body` is optional and almost never wanted — a DELETE names what it removes in its path.
 *
 * The exception it exists for is a resource whose identifier is a URL: a Web Push endpoint is up
 * to 2048 characters of somebody else's origin, which is not something to put in a path segment or
 * a query string. Callers that identify a resource by id keep passing nothing and are unaffected.
 */
export const del = <T>(path: string, body?: unknown): Promise<T> =>
  api<T>(path, {
    method: 'DELETE',
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

/** Build a `?a=1&b=2` query string, dropping empty/undefined values (API Standards §4). */
/** What a list endpoint's query may carry. Arrays are the multi-valued filters. */
export type QueryParams = Record<
  string,
  string | number | boolean | readonly string[] | undefined | null
>;

export const buildQuery = (params: QueryParams): string => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    // A multi-valued filter travels as ONE comma-separated parameter, which is what `listQuery`
    // in the contracts parses. An empty list is an absent filter, not "match nothing".
    if (Array.isArray(value)) {
      if (value.length > 0) search.set(key, value.join(','));
      continue;
    }
    search.set(key, String(value));
  }
  const query = search.toString();
  return query === '' ? '' : `?${query}`;
};

const rawUpload = async <T>(path: string, form: FormData): Promise<T> => {
  const headers = new Headers();
  if (accessToken !== null) headers.set('Authorization', `Bearer ${accessToken}`);
  if (activeBranch !== null) headers.set('X-Active-Branch', activeBranch);
  // No Content-Type: the browser sets the multipart boundary itself.
  const response = await send(`${BASE_URL}${path}`, {
    method: 'POST',
    headers,
    body: form,
    credentials: 'include',
  });
  if (response.status === 204) {
    reportOutcome(true);
    return undefined as T;
  }
  const body = await readEnvelope<ApiEnvelope<T>>(response, 'POST');
  if (body.success) return body.data;
  throw new ApiError(
    body.error.code,
    body.error.message,
    response.status,
    body.error.details,
    body.error.requestId,
  );
};

/** Hand a blob to the browser as a download. Shared by every binary path below. */
export const saveBlob = (blob: Blob, filename: string): void => {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
};

/**
 * GET a binary response and hand back the bytes; a refusal is thrown under its own code (`getRaw`).
 * What the caller does with the bytes is the caller's business — save, render, embed.
 *
 * Separate from `downloadBlob` because a private image is NOT a download: it has to reach an
 * `<img>`, and an `<img src>` cannot carry the bearer token this request needs. Fetching the bytes
 * here and handing the caller an object URL is what lets an authorized image render at all.
 */
export const fetchBlob = async (path: string): Promise<Blob> => {
  const response = await getRaw(path, 'EXPORT_FAILED', 'export failed');
  return readAnswer(() => response.blob(), 'GET');
};

/** Fetch one named file (an attachment, a scan) and trigger a browser download. */
export const downloadBlob = async (path: string, filename: string): Promise<void> =>
  saveBlob(await fetchBlob(path), filename);

/**
 * Fetch a LIST the server writes to a file (a CSV export) and trigger a browser download, narrowed
 * to the switcher's branch as the list on screen is (ADR-028).
 *
 * A name that says which branch is in the file is a function of the branch the server narrowed it
 * to: `X-Active-Branch` on the answer, `null` when the server names none. The branch chosen in the
 * command bar does not say it, since a key that does not reach that branch ignores the choice.
 */
export const downloadExport = async (
  path: string,
  filename: string | ((narrowedTo: string | null) => string),
): Promise<void> => {
  const response = await getRaw(path, 'EXPORT_FAILED', 'export failed', true);
  const blob = await readAnswer(() => response.blob(), 'GET');
  saveBlob(
    blob,
    typeof filename === 'string' ? filename : filename(response.headers.get('X-Active-Branch')),
  );
};

/**
 * POST that answers with a DOCUMENT rather than the JSON envelope, returning the body and the
 * content type the server chose.
 *
 * `downloadBlob` cannot serve this: the request carries a body, and the caller has to branch on
 * what came back. The IT label sheet is the first such endpoint — it renders a PDF when the
 * chromium driver is configured and the identical HTML when it is not, and the two want different
 * treatment (save vs. open-and-print). Deciding here, from `Content-Type`, keeps that branch out
 * of the module.
 */
export const postBinary = async (
  path: string,
  body: unknown,
): Promise<{ contentType: string; blob: Blob }> => {
  const request = (): RequestInit => {
    const headers = new Headers({ 'Content-Type': 'application/json' });
    if (accessToken !== null) headers.set('Authorization', `Bearer ${accessToken}`);
    if (activeBranch !== null) headers.set('X-Active-Branch', activeBranch);
    return { method: 'POST', headers, body: JSON.stringify(body), credentials: 'include' };
  };
  let response = await send(`${BASE_URL}${path}`, request());
  if (response.status === 401 && (await tryRefresh())) {
    response = await send(`${BASE_URL}${path}`, request());
  }
  if (!response.ok) {
    // The error path still speaks the JSON envelope, so the real message survives.
    const message = await response
      .clone()
      .json()
      .then((payload: unknown) => {
        // The envelope: the api's own refusal, so it answered. Anything else is not the api's.
        if (!isEnvelope(payload)) throw notTheEnvelope();
        reportOutcome(true);
        const envelope = payload as ApiEnvelope<unknown>;
        return envelope.success ? 'request failed' : envelope.error.message;
      })
      .catch(() => {
        reportOutcome(false);
        return 'request failed';
      });
    throw new ApiError('DOCUMENT_FAILED', message, response.status);
  }
  return {
    contentType: response.headers.get('Content-Type') ?? '',
    blob: await readAnswer(() => response.blob(), 'POST'),
  };
};

/** Multipart upload with the same one-shot silent-refresh retry as `api`. */
export const upload = async <T>(path: string, form: FormData): Promise<T> => {
  try {
    return await rawUpload<T>(path, form);
  } catch (error) {
    if (
      error instanceof ApiError &&
      (error.code === 'AUTH_TOKEN_EXPIRED' || error.code === 'AUTH_TOKEN_INVALID')
    ) {
      if (await tryRefresh()) return rawUpload<T>(path, form);
    }
    throw error;
  }
};

/** What an upload that reports its progress may be told. */
export interface UploadProgressOptions {
  /** 0–100, as the bytes leave — called often; the last call is 100. */
  onProgress?: (percent: number) => void;
  /** Aborting it cancels the upload; the promise then rejects with an `AbortError`. */
  signal?: AbortSignal;
}

/** The DOM's own name for a cancelled request — what `fetch` rejects with when aborted. */
const abortError = (): DOMException => new DOMException('The upload was cancelled.', 'AbortError');

const rawUploadWithProgress = <T>(
  path: string,
  form: FormData,
  options: UploadProgressOptions,
): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const { onProgress, signal } = options;
    if (signal?.aborted === true) {
      reject(abortError());
      return;
    }
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${BASE_URL}${path}`);
    // The same credentials and headers as `upload`; no Content-Type — the browser sets the boundary.
    xhr.withCredentials = true;
    if (accessToken !== null) xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
    if (activeBranch !== null) xhr.setRequestHeader('X-Active-Branch', activeBranch);
    xhr.upload.onprogress = (event: ProgressEvent): void => {
      if (event.lengthComputable && event.total > 0) {
        onProgress?.(Math.min(100, Math.round((event.loaded / event.total) * 100)));
      }
    };
    const stop = (): void => xhr.abort();
    signal?.addEventListener('abort', stop, { once: true });
    const settle = (): void => signal?.removeEventListener('abort', stop);
    xhr.onload = (): void => {
      settle();
      if (xhr.status === 204) {
        reportOutcome(true);
        resolve(undefined as T);
        return;
      }
      let body: ApiEnvelope<T>;
      try {
        const parsed: unknown = JSON.parse(xhr.responseText);
        if (!isEnvelope(parsed)) throw notTheEnvelope();
        body = parsed as ApiEnvelope<T>;
      } catch (error) {
        // A gateway's page, not the envelope (its HTML 504 while the api still stores the file):
        // no answer, so the upload may have been saved. Recorded as `readAnswer` records a write's,
        // and worded `OUTCOME_UNKNOWN`, never «failed» (ADR-044 decision 2).
        reportOutcome(false);
        markUnanswered(error, false, 'POST');
        reject(error);
        return;
      }
      reportOutcome(true);
      if (body.success) {
        onProgress?.(100);
        resolve(body.data);
        return;
      }
      reject(
        new ApiError(
          body.error.code,
          body.error.message,
          xhr.status,
          body.error.details,
          body.error.requestId,
        ),
      );
    };
    // Read as it is sent, like `send`'s: whether the upload could leave at all.
    const noNetworkAtSend = browserReportsNoNetwork();
    // A dropped connection reads as `fetch`'s own failure, so `errorMessage` words it the same way.
    xhr.onerror = (): void => {
      settle();
      reportOutcome(false);
      const error = new TypeError('Network request failed');
      markUnanswered(error, noNetworkAtSend, 'POST');
      reject(error);
    };
    xhr.onabort = (): void => {
      settle();
      reject(abortError());
    };
    xhr.send(form);
  });

/**
 * Multipart upload that REPORTS ITS PROGRESS — `fetch` cannot, so this one rides an
 * `XMLHttpRequest`. Same headers, credentials and one-shot silent-refresh retry as `upload`; the
 * retry starts the bytes again from 0%, and says so as soon as the server has refused them: a caller
 * who cancels while the sign-in is renewed knows that nothing was taken.
 */
export const uploadWithProgress = async <T>(
  path: string,
  form: FormData,
  options: UploadProgressOptions = {},
): Promise<T> => {
  try {
    return await rawUploadWithProgress<T>(path, form, options);
  } catch (error) {
    if (
      error instanceof ApiError &&
      (error.code === 'AUTH_TOKEN_EXPIRED' || error.code === 'AUTH_TOKEN_INVALID')
    ) {
      options.onProgress?.(0);
      if (await tryRefresh()) return rawUploadWithProgress<T>(path, form, options);
    }
    throw error;
  }
};

// ── Workflow endpoints (I6) ─────────────────────────────────────────────────
//
// A recruitment workflow endpoint answers with `{ data, workflow, timeline, counters }`, and these
// helpers hand the WHOLE envelope to the caller. That is the point of the invariant: the response
// already contains everything the client needs to redraw — the updated aggregate, where the
// candidate now stands, the history the act wrote, and the refreshed queue counters — so there is
// nothing left to go and ask for.
//
// Typing them separately from `post`/`patch`/`upload` is deliberate: a workflow endpoint and an
// ordinary one no longer have the same response shape, and the type should say so at the call site.

export const postWorkflow = <T>(path: string, body: unknown): Promise<WorkflowEnvelopeDto<T>> =>
  post<WorkflowEnvelopeDto<T>>(path, body);

export const patchWorkflow = <T>(path: string, body: unknown): Promise<WorkflowEnvelopeDto<T>> =>
  patch<WorkflowEnvelopeDto<T>>(path, body);

/** The multipart counterpart — evaluation files and hiring documents are workflow actions too. */
export const uploadWorkflow = <T>(path: string, form: FormData): Promise<WorkflowEnvelopeDto<T>> =>
  upload<WorkflowEnvelopeDto<T>>(path, form);

/** DELETE with a body — the evaluation-file removal, which is a workflow action like any other. */
export const delWorkflow = <T>(path: string, body: unknown): Promise<WorkflowEnvelopeDto<T>> =>
  api<WorkflowEnvelopeDto<T>>(path, { method: 'DELETE', body: JSON.stringify(body) });
