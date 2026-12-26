// Refresh-race regression suite. The refresh token is single-use and rotates server-side
// (auth design §6): N concurrent 401s must share ONE silent refresh, the slot must be
// released the moment it settles, and a failed refresh must report auth loss exactly once —
// the empirically traced failure was N parallel refreshes racing each other, the losers
// nulling the token, and every later request leaving without an Authorization header.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ApiClientModule from './api-client';

type ApiClient = typeof ApiClientModule;

const envelope = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const okData = (data: unknown): Response => envelope(200, { success: true, data });
const errData = (status: number, code: string, message: string): Response =>
  envelope(status, { success: false, error: { code, message } });

const authOf = (init?: RequestInit): string | null => new Headers(init?.headers).get('Authorization');
const settle = async (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

interface FetchLog {
  refreshCalls: number;
  dataCalls: { auth: string | null }[];
}

/** Fake server: expired-token data calls 401 until a refresh mints `freshToken`. */
const fakeServer = (
  log: FetchLog,
  opts: { refreshOutcome: 'ok' | 'revoked'; freshToken: string },
): ((input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) => {
  return async (input, init) => {
    const url = String(input);
    if (url.includes('/auth/refresh')) {
      log.refreshCalls += 1;
      await settle(25); // in-flight window: every concurrent 401 lands while this one runs
      return opts.refreshOutcome === 'ok'
        ? okData({ accessToken: opts.freshToken })
        : errData(401, 'AUTH_SESSION_REVOKED', 'Session revoked');
    }
    const auth = authOf(init);
    log.dataCalls.push({ auth });
    if (auth === `Bearer ${opts.freshToken}`) return okData({ value: 42 });
    if (auth === null) return errData(401, 'UNAUTHENTICATED', 'Authentication required');
    return errData(401, 'AUTH_TOKEN_EXPIRED', 'Access token expired');
  };
};

describe('single-flight silent refresh (refresh-race fix)', () => {
  let mod: ApiClient;
  let log: FetchLog;

  beforeEach(async () => {
    vi.resetModules(); // fresh module state: accessToken, refreshPromise, onAuthLost
    log = { refreshCalls: 0, dataCalls: [] };
    mod = await import('./api-client');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('10 concurrent expired-token requests share exactly ONE refresh and all complete', async () => {
    vi.stubGlobal('fetch', fakeServer(log, { refreshOutcome: 'ok', freshToken: 'fresh-1' }));
    mod.setAccessToken('stale-1');

    const results = await Promise.all(
      Array.from({ length: 10 }, () => mod.api<{ value: number }>('/things')),
    );

    expect(results).toHaveLength(10);
    for (const r of results) expect(r).toEqual({ value: 42 });
    expect(log.refreshCalls).toBe(1); // the fix: one rotation, no self-race
    // 10 initial 401s + 10 retries, every retry carrying the ROTATED token.
    expect(log.dataCalls).toHaveLength(20);
    const retries = log.dataCalls.filter((c) => c.auth === 'Bearer fresh-1');
    expect(retries).toHaveLength(10);
  });

  it('a failed refresh reports auth loss exactly ONCE, not once per waiting request', async () => {
    vi.stubGlobal('fetch', fakeServer(log, { refreshOutcome: 'revoked', freshToken: 'never' }));
    mod.setAccessToken('stale-2');
    const authLost = vi.fn();
    mod.setOnAuthLost(authLost);

    const outcomes = await Promise.allSettled(
      Array.from({ length: 10 }, () => mod.api('/things')),
    );

    expect(log.refreshCalls).toBe(1);
    expect(authLost).toHaveBeenCalledTimes(1); // one logout, one redirect — not ten
    // Every waiter rejects with its ORIGINAL error; nothing hangs on the released promise.
    for (const o of outcomes) {
      expect(o.status).toBe('rejected');
      expect((o as PromiseRejectedResult).reason).toMatchObject({ code: 'AUTH_TOKEN_EXPIRED' });
    }
  });

  it('releases the single-flight slot on settle — a later expiry refreshes again (no global lock)', async () => {
    vi.stubGlobal('fetch', fakeServer(log, { refreshOutcome: 'ok', freshToken: 'fresh-3' }));
    mod.setAccessToken('stale-3');
    await Promise.all(Array.from({ length: 3 }, () => mod.api('/things')));
    expect(log.refreshCalls).toBe(1);

    // The token expires AGAIN later (next idle period) — the slot must be free to refresh anew.
    mod.setAccessToken('stale-3b');
    await Promise.all(Array.from({ length: 3 }, () => mod.api('/things')));
    expect(log.refreshCalls).toBe(2);
  });

  it('an ABORTED refresh is retried, leaves the person signed in, and releases the slot', async () => {
    // The in-flight refresh is killed mid-air (abort / network drop / offline — fetch REJECTS
    // instead of resolving). That is no answer about the session, so it must not sign anyone
    // out: the renewal is retried a bounded number of times, the waiters get their ORIGINAL
    // errors, and the slot is free for the next expiry.
    let refreshDies = true;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = String(input);
      if (url.includes('/auth/refresh')) {
        log.refreshCalls += 1;
        await settle(15);
        if (refreshDies) throw new DOMException('The operation was aborted.', 'AbortError');
        return okData({ accessToken: 'fresh-5' });
      }
      const auth = authOf(init);
      log.dataCalls.push({ auth });
      if (auth === 'Bearer fresh-5') return okData({ value: 42 });
      if (auth === null) return errData(401, 'UNAUTHENTICATED', 'Authentication required');
      return errData(401, 'AUTH_TOKEN_EXPIRED', 'Access token expired');
    });
    mod.setAccessToken('stale-5');
    const authLost = vi.fn();
    mod.setOnAuthLost(authLost);

    vi.useFakeTimers();
    const pending = Promise.allSettled(Array.from({ length: 3 }, () => mod.api('/things')));
    await vi.runAllTimersAsync();
    const outcomes = await pending;
    vi.useRealTimers();

    // One shared renewal, retried after each pause — never one per waiting request.
    expect(log.refreshCalls).toBe(1 + mod.REFRESH_RETRY_DELAYS_MS.length);
    expect(authLost).not.toHaveBeenCalled();
    for (const o of outcomes) {
      expect(o.status).toBe('rejected');
      expect((o as PromiseRejectedResult).reason).toMatchObject({ code: 'AUTH_TOKEN_EXPIRED' });
    }
    // The token was not thrown away: the person is still the same signed-in person.
    expect(log.dataCalls.at(-1)?.auth).toBe('Bearer stale-5');

    // The connection comes back; the next expiry refreshes normally — the slot was released.
    refreshDies = false;
    const before = log.refreshCalls;
    await expect(mod.api('/things')).resolves.toEqual({ value: 42 });
    expect(log.refreshCalls).toBe(before + 1);
  });

  it('a REFUSED refresh with a throwing auth-loss handler still releases the slot', async () => {
    // The definitive-loss path keeps its contract: one auth-loss call, waiters settle with their
    // ORIGINAL errors, and a handler that throws can strand nothing.
    let refused = true;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = String(input);
      if (url.includes('/auth/refresh')) {
        log.refreshCalls += 1;
        await settle(15);
        return refused
          ? errData(401, 'AUTH_SESSION_REVOKED', 'Session revoked')
          : okData({ accessToken: 'fresh-6' });
      }
      const auth = authOf(init);
      log.dataCalls.push({ auth });
      if (auth === 'Bearer fresh-6') return okData({ value: 42 });
      if (auth === null) return errData(401, 'UNAUTHENTICATED', 'Authentication required');
      return errData(401, 'AUTH_TOKEN_EXPIRED', 'Access token expired');
    });
    mod.setAccessToken('stale-6');
    const authLost = vi.fn(() => {
      throw new Error('handler exploded');
    });
    mod.setOnAuthLost(authLost);

    const outcomes = await Promise.allSettled(Array.from({ length: 3 }, () => mod.api('/things')));
    expect(log.refreshCalls).toBe(1);
    expect(authLost).toHaveBeenCalledTimes(1);
    for (const o of outcomes) {
      expect(o.status).toBe('rejected');
      expect((o as PromiseRejectedResult).reason).toMatchObject({ code: 'AUTH_TOKEN_EXPIRED' });
    }

    refused = false;
    mod.setAccessToken('stale-6');
    await expect(mod.api('/things')).resolves.toEqual({ value: 42 });
    expect(log.refreshCalls).toBe(2);
  });

  it('after a failed refresh the token is cleared — the aftermath request carries no header', async () => {
    vi.stubGlobal('fetch', fakeServer(log, { refreshOutcome: 'revoked', freshToken: 'never' }));
    mod.setAccessToken('stale-4');
    mod.setOnAuthLost(vi.fn());
    await Promise.allSettled([mod.api('/things')]);

    // This is the traced production aftermath: Authorization ABSENT → UNAUTHENTICATED —
    // now answered by an organized sign-out instead of a stranded error screen.
    await expect(mod.api('/things')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(log.dataCalls.at(-1)?.auth).toBeNull();
  });
});

describe("renewal outcomes: only the server's own refusal signs a person out", () => {
  let mod: ApiClient;
  let refreshAnswers: (() => Response | Promise<Response>)[];
  let refreshCalls: number;

  const serveRefresh = (): void => {
    vi.stubGlobal('fetch', async (input: RequestInfo | URL): Promise<Response> => {
      if (!String(input).includes('/auth/refresh')) return okData({ value: 42 });
      refreshCalls += 1;
      const next = refreshAnswers.shift();
      if (next === undefined) throw new Error('unexpected extra refresh');
      return next();
    });
  };

  const renew = async (): Promise<ApiClientModule.RenewOutcome> => {
    vi.useFakeTimers();
    const pending = mod.renewSession();
    await vi.runAllTimersAsync();
    const outcome = await pending;
    vi.useRealTimers();
    return outcome;
  };

  beforeEach(async () => {
    vi.resetModules();
    refreshCalls = 0;
    mod = await import('./api-client');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('a rate-limited renewal (429) is retried and then reported as unavailable — nobody is signed out', async () => {
    refreshAnswers = [
      () => errData(429, 'RATE_LIMITED', 'Too many requests'),
      () => errData(429, 'RATE_LIMITED', 'Too many requests'),
      () => errData(429, 'RATE_LIMITED', 'Too many requests'),
    ];
    serveRefresh();
    mod.setAccessToken('live-1');
    const authLost = vi.fn();
    mod.setOnAuthLost(authLost);

    await expect(renew()).resolves.toBe('unavailable');
    expect(refreshCalls).toBe(3);
    expect(authLost).not.toHaveBeenCalled();
    expect(mod.getAccessToken()).toBe('live-1');
  });

  it('a 5xx while a deploy swaps instances is ridden out by the retry', async () => {
    refreshAnswers = [
      () => errData(503, 'UNAVAILABLE', 'Service unavailable'),
      () => okData({ accessToken: 'fresh-7', idleMinutes: 10 }),
    ];
    serveRefresh();
    mod.setAccessToken('live-2');

    await expect(renew()).resolves.toBe('renewed');
    expect(refreshCalls).toBe(2);
    expect(mod.getAccessToken()).toBe('fresh-7');
  });

  it("a gateway's HTML error page (not JSON) is no answer about the session", async () => {
    const html = (): Response =>
      new Response('<html>502 Bad Gateway</html>', { status: 502, headers: { 'Content-Type': 'text/html' } });
    refreshAnswers = [html, html, html];
    serveRefresh();
    mod.setAccessToken('live-3');
    const authLost = vi.fn();
    mod.setOnAuthLost(authLost);

    await expect(renew()).resolves.toBe('unavailable');
    expect(authLost).not.toHaveBeenCalled();
    expect(mod.getAccessToken()).toBe('live-3');
  });

  it('a refusal (401) signs out at once — no retries, the token cleared, auth loss raised once', async () => {
    refreshAnswers = [() => errData(401, 'AUTH_SESSION_REVOKED', 'Session revoked')];
    serveRefresh();
    mod.setAccessToken('dead-1');
    const authLost = vi.fn();
    mod.setOnAuthLost(authLost);

    await expect(renew()).resolves.toBe('signedOut');
    expect(refreshCalls).toBe(1);
    expect(authLost).toHaveBeenCalledTimes(1);
    expect(mod.getAccessToken()).toBeNull();
  });

  it('a refusal that comes after a sign-in set its token is not that session’s: nobody is signed out', async () => {
    // The network returns: the old cookie is renewed, and a sign-in still being tried goes out beside
    // it and is answered first. The refusal is of the cookie the sign-in has replaced.
    refreshAnswers = [
      () => {
        mod.setAccessToken('signed-in');
        return errData(401, 'AUTH_SESSION_REVOKED', 'Session revoked');
      },
      () => okData({ accessToken: 'fresh-8', idleMinutes: 10 }),
    ];
    serveRefresh();
    const authLost = vi.fn();
    mod.setOnAuthLost(authLost);

    const renewal = renew();
    await expect(renewal).resolves.toBe('renewed');
    expect(authLost).not.toHaveBeenCalled();
    // Asked again, with the cookie the sign-in set.
    expect(refreshCalls).toBe(2);
    expect(mod.getAccessToken()).toBe('fresh-8');
  });

  it('the bootstrap renewal reports a refusal but never raises auth loss — there is nothing to sign out of yet', async () => {
    refreshAnswers = [() => errData(401, 'AUTH_REFRESH_MISSING', 'No refresh cookie')];
    serveRefresh();
    const authLost = vi.fn();
    mod.setOnAuthLost(authLost);

    await expect(mod.refreshAtBootstrap()).resolves.toBe('signedOut');
    expect(authLost).not.toHaveBeenCalled();
  });
});

// TanStack's AbortSignal on a read: a superseded refetch or a screen left aborts it on the wire
// (the ATM boards and done pages, 2026-11). A read without one sends exactly what it always did.
describe('a read carries the query’s AbortSignal to fetch', () => {
  let mod: ApiClient;
  let inits: (RequestInit | undefined)[];

  beforeEach(async () => {
    vi.resetModules();
    mod = await import('./api-client');
    inits = [];
    vi.stubGlobal('fetch', async (_input: RequestInfo | URL, init?: RequestInit) => {
      inits.push(init);
      return envelope(200, {
        success: true,
        data: [],
        meta: { page: 1, pageSize: 100, totalItems: 0, totalPages: 1 },
      });
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('get and getPage hand the signal to fetch', async () => {
    const controller = new AbortController();
    await mod.get('/atm/replenishments/board', { signal: controller.signal });
    await mod.getPage('/atm/replenishments/done', { signal: controller.signal });
    expect(inits.map((init) => init?.signal)).toEqual([controller.signal, controller.signal]);
  });

  it('without one, no signal key is sent at all', async () => {
    await mod.get('/atm/banks');
    await mod.getPage('/atm/machines');
    await mod.get('/atm/banks', { signal: undefined });
    expect(inits.every((init) => init !== undefined && !('signal' in init))).toBe(true);
  });
});

// ADR-039: only a PERSON moves the server's inactivity clock. A renewal a request needed (a badge
// poll meeting an expired access token on a screen nobody is at) says so, and a person's renewal
// is never folded into one of those.
describe('a renewal says whether a person is behind it', () => {
  let mod: ApiClient;
  let bodies: unknown[];
  let inFlight: number;
  let mostAtOnce: number;

  beforeEach(async () => {
    vi.resetModules();
    bodies = [];
    inFlight = 0;
    mostAtOnce = 0;
    mod = await import('./api-client');
    let minted = 0;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = String(input);
      if (url.includes('/auth/refresh')) {
        bodies.push(JSON.parse(String(init?.body ?? 'null')));
        inFlight += 1;
        mostAtOnce = Math.max(mostAtOnce, inFlight);
        await settle(20);
        inFlight -= 1;
        minted += 1;
        return okData({ accessToken: `fresh-${minted}`, idleMinutes: 30 });
      }
      const auth = authOf(init);
      if (auth !== null && auth.startsWith('Bearer fresh-')) return okData({ value: 42 });
      return errData(401, 'AUTH_TOKEN_EXPIRED', 'Access token expired');
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('a request that met an expired token renews as no person', async () => {
    mod.setAccessToken('stale');
    await expect(mod.api('/badge')).resolves.toEqual({ value: 42 });
    expect(bodies).toEqual([{ presence: false }]);
  });

  it('the guard and a page load renew as a person', async () => {
    await expect(mod.renewSession()).resolves.toBe('renewed');
    await expect(mod.refreshAtBootstrap()).resolves.toBe('renewed');
    expect(bodies).toEqual([{ presence: true }, { presence: true }]);
  });

  it("a person's renewal asked for during a request's is made after it, never folded into it", async () => {
    mod.setAccessToken('stale');
    const request = mod.api('/badge');
    await settle(5); // the request's renewal is now in flight
    const guards = Promise.all([mod.renewSession(), mod.renewSession()]);
    await expect(request).resolves.toEqual({ value: 42 });
    await expect(guards).resolves.toEqual(['renewed', 'renewed']);
    // One renewal for the request, then ONE for the person (both guard calls share it), in turn.
    expect(bodies).toEqual([{ presence: false }, { presence: true }]);
    expect(mostAtOnce).toBe(1);
  });

  it("a request's renewal asked for during a person's joins it", async () => {
    mod.setAccessToken('stale');
    const guard = mod.renewSession();
    await settle(5);
    await expect(mod.api('/badge')).resolves.toEqual({ value: 42 });
    await expect(guard).resolves.toBe('renewed');
    expect(bodies).toEqual([{ presence: true }]);
  });
});

// Across tabs (offline-mode design §3.8, slice S1). The tabs of one browser share one cookie jar,
// and each has its own module — its own token, its own single flight. On 2026-11-25 every open tab
// refreshed at once, the parallel rotations read as token reuse, and thirteen sessions were
// revoked. Every renewal now takes the `ecms-auth-refresh` Web Lock first, so a tab that waited
// sends the cookie the tab before it already rotated.
describe('renewals take turns across tabs', () => {
  type LockCallback = (lock: unknown) => unknown;

  /**
   * The Web Locks of one browser, as far as the client uses them: an exclusive lock granted in the
   * order it was asked for and handed back when the callback settles, resolved or rejected. A
   * request whose `signal` aborts while it waits leaves the queue with an `AbortError`, and the
   * lock goes on to the next. Shared by every "tab" of a test, as the real one is shared by every
   * tab of an origin.
   */
  const fakeLocks = () => {
    const requested: string[] = [];
    let queue: Promise<void> = Promise.resolve();
    let held = 0;
    let mostHeld = 0;
    const request = (
      name: string,
      ...args: [LockCallback] | [{ signal?: AbortSignal }, LockCallback]
    ): Promise<unknown> => {
      const [options, callback] = args.length === 1 ? [{}, args[0]] : args;
      requested.push(name);
      const turn = queue;
      let finish = (): void => undefined;
      queue = new Promise<void>((resolve) => {
        finish = resolve;
      });
      return new Promise<unknown>((resolve, reject) => {
        let gaveUp = false;
        const onAbort = (): void => {
          gaveUp = true;
          reject(new DOMException('The lock request was aborted.', 'AbortError'));
        };
        options.signal?.addEventListener('abort', onAbort, { once: true });
        void turn.then(async () => {
          options.signal?.removeEventListener('abort', onAbort);
          if (gaveUp) {
            finish();
            return;
          }
          held += 1;
          mostHeld = Math.max(mostHeld, held);
          try {
            resolve(await callback({ name, mode: 'exclusive' }));
          } catch (error) {
            reject(error);
          } finally {
            held -= 1;
            finish();
          }
        });
      });
    };
    return { locks: { request }, requested, held: () => held, mostHeld: () => mostHeld };
  };

  interface SharedSession {
    /** The cookie each refresh carried, in the order the server answered them. */
    presented: string[];
    /** How many locks were held as each refresh left: 1 under the lock, 0 without one. */
    heldAtSend: number[];
    rotations: number;
    revoked: boolean;
    mostAtOnce: number;
  }

  /**
   * ONE session on the server and ONE cookie jar in the browser, shared by every tab. A refresh
   * leaves with the cookie the jar holds at that moment, and its answer rotates it. A cookie that
   * was already rotated away is reuse, and revokes the session (auth.service.ts, no grace window).
   */
  const serveSharedSession = (
    opts: { heldNow?: () => number; dropFirstRefresh?: boolean } = {},
  ): SharedSession => {
    const session: SharedSession = {
      presented: [],
      heldAtSend: [],
      rotations: 0,
      revoked: false,
      mostAtOnce: 0,
    };
    let jar = 'cookie-0';
    let current = 'cookie-0';
    let inFlight = 0;
    let drop = opts.dropFirstRefresh === true;
    const server = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      if (!String(input).includes('/auth/refresh')) {
        if (session.revoked) return errData(401, 'AUTH_SESSION_REVOKED', 'Session revoked');
        const auth = authOf(init);
        return auth !== null && auth.startsWith('Bearer token-')
          ? okData({ value: 42 })
          : errData(401, 'AUTH_TOKEN_EXPIRED', 'Access token expired');
      }
      session.heldAtSend.push(opts.heldNow?.() ?? 0);
      if (drop) {
        drop = false;
        await settle(10);
        // The connection dropped before the server saw the request: fetch rejects.
        throw new TypeError('Failed to fetch');
      }
      const cookie = jar;
      inFlight += 1;
      session.mostAtOnce = Math.max(session.mostAtOnce, inFlight);
      await settle(20);
      inFlight -= 1;
      session.presented.push(cookie);
      if (session.revoked || cookie !== current) {
        session.revoked = true;
        return errData(401, 'AUTH_SESSION_REVOKED', 'Session revoked');
      }
      session.rotations += 1;
      current = `cookie-${session.rotations}`;
      jar = current; // the Set-Cookie lands with the answer
      return okData({ accessToken: `token-${session.rotations}`, idleMinutes: 30 });
    };
    vi.stubGlobal('fetch', server);
    return session;
  };

  /** A tab: a fresh copy of the module (its own token and single flight) in the same browser. */
  const openTab = async (): Promise<ApiClient> => {
    vi.resetModules();
    return import('./api-client');
  };

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('runs the refresh inside the ecms-auth-refresh lock when the browser has Web Locks', async () => {
    const fake = fakeLocks();
    vi.stubGlobal('navigator', { locks: fake.locks });
    const session = serveSharedSession({ heldNow: fake.held });
    const tab = await openTab();
    tab.setAccessToken('stale');

    const results = await Promise.all(Array.from({ length: 5 }, () => tab.api('/things')));
    expect(results).toEqual(Array.from({ length: 5 }, () => ({ value: 42 })));
    // The tab's own single flight still comes first: five requests, one renewal, one lock.
    expect(fake.requested).toEqual(['ecms-auth-refresh']);

    // The guard's renewal and the page load's take the same lock.
    await expect(tab.renewSession()).resolves.toBe('renewed');
    await expect(tab.refreshAtBootstrap()).resolves.toBe('renewed');
    expect(fake.requested).toEqual(['ecms-auth-refresh', 'ecms-auth-refresh', 'ecms-auth-refresh']);
    // Every refresh left while the lock was held, and the lock was handed back each time.
    expect(session.heldAtSend).toEqual([1, 1, 1]);
    expect(fake.held()).toBe(0);
    expect(session.revoked).toBe(false);
  });

  it.each([
    ['a navigator without Web Locks', {}],
    ['no navigator at all', undefined],
  ])('falls back to the per-tab single flight with %s', async (_case, navigatorStub) => {
    vi.stubGlobal('navigator', navigatorStub);
    const session = serveSharedSession();
    const tab = await openTab();
    tab.setAccessToken('stale');

    const results = await Promise.all(Array.from({ length: 5 }, () => tab.api('/things')));
    expect(results).toEqual(Array.from({ length: 5 }, () => ({ value: 42 })));
    expect(session.presented).toEqual(['cookie-0']);
    expect(session.heldAtSend).toEqual([0]);
    await expect(tab.renewSession()).resolves.toBe('renewed');
    expect(session.presented).toEqual(['cookie-0', 'cookie-1']);
  });

  it('two tabs refreshing together take turns, and both keep the session', async () => {
    const fake = fakeLocks();
    vi.stubGlobal('navigator', { locks: fake.locks });
    const session = serveSharedSession({ heldNow: fake.held });
    const tabA = await openTab();
    const tabB = await openTab();
    tabA.setAccessToken('stale-a');
    tabB.setAccessToken('stale-b');
    const lostA = vi.fn();
    const lostB = vi.fn();
    tabA.setOnAuthLost(lostA);
    tabB.setOnAuthLost(lostB);

    const results = await Promise.all([
      tabA.api('/things'),
      tabB.api('/things'),
      tabA.api('/things'),
      tabB.api('/things'),
    ]);

    expect(results).toEqual(Array.from({ length: 4 }, () => ({ value: 42 })));
    // One renewal per tab, one after the other: the tab that waited sent the cookie the first one
    // had already rotated, so nothing reads as reuse.
    expect(session.mostAtOnce).toBe(1);
    expect(fake.mostHeld()).toBe(1);
    expect(session.presented).toEqual(['cookie-0', 'cookie-1']);
    expect(session.revoked).toBe(false);
    // Each tab holds a token of its own.
    expect(new Set([tabA.getAccessToken(), tabB.getAccessToken()])).toEqual(
      new Set(['token-1', 'token-2']),
    );
    expect(lostA).not.toHaveBeenCalled();
    expect(lostB).not.toHaveBeenCalled();
  });

  it('without Web Locks the same two tabs still race, as before: the case the lock is for', async () => {
    // The control for the test above: the fake server does catch a parallel rotation.
    vi.stubGlobal('navigator', {});
    const session = serveSharedSession();
    const tabA = await openTab();
    const tabB = await openTab();
    tabA.setAccessToken('stale-a');
    tabB.setAccessToken('stale-b');

    await Promise.allSettled([tabA.api('/things'), tabB.api('/things')]);

    expect(session.mostAtOnce).toBe(2);
    expect(session.presented).toEqual(['cookie-0', 'cookie-0']);
    expect(session.revoked).toBe(true);
  });

  it('a refresh that fails inside the lock hands it back: the waiting tab goes on, then the retry', async () => {
    const fake = fakeLocks();
    vi.stubGlobal('navigator', { locks: fake.locks });
    const session = serveSharedSession({ heldNow: fake.held, dropFirstRefresh: true });
    const tabA = await openTab();
    const tabB = await openTab();
    tabA.setAccessToken('stale-a');
    tabB.setAccessToken('stale-b');

    vi.useFakeTimers();
    const pending = Promise.all([tabA.api('/things'), tabB.api('/things')]);
    await vi.runAllTimersAsync();
    const results = await pending;
    vi.useRealTimers();

    expect(results).toEqual([{ value: 42 }, { value: 42 }]);
    // Three turns at the lock, one at a time: the refresh that died, the other tab's, and the
    // first tab's retry, which sent the cookie the other tab had rotated meanwhile.
    expect(fake.requested).toHaveLength(3);
    expect(session.heldAtSend).toEqual([1, 1, 1]);
    expect(fake.mostHeld()).toBe(1);
    expect(fake.held()).toBe(0);
    expect(session.presented).toEqual(['cookie-0', 'cookie-1']);
    expect(session.revoked).toBe(false);
  });

  it('a lock the browser refuses (a tab being torn down) sends nothing and signs nobody out', async () => {
    const refused = vi.fn(() =>
      Promise.reject(new DOMException('The document is not fully active.', 'InvalidStateError')),
    );
    vi.stubGlobal('navigator', { locks: { request: refused } });
    const session = serveSharedSession();
    const tab = await openTab();
    tab.setAccessToken('live');
    const authLost = vi.fn();
    tab.setOnAuthLost(authLost);

    vi.useFakeTimers();
    const pending = tab.renewSession();
    await vi.runAllTimersAsync();
    const outcome = await pending;
    vi.useRealTimers();

    expect(outcome).toBe('unavailable');
    expect(refused).toHaveBeenCalledTimes(1 + tab.REFRESH_RETRY_DELAYS_MS.length);
    expect(session.heldAtSend).toEqual([]); // no refresh ever left
    expect(authLost).not.toHaveBeenCalled();
    expect(tab.getAccessToken()).toBe('live');
  });

  // A rotation hung on a stalled api (a handler waiting on its database) holds the lock until it
  // settles. The tabs queued behind it give up the wait instead of hanging with it: `unavailable`,
  // nothing sent, still signed in, asked again later.
  it('a tab that waits too long for the lock gives up the wait: nothing sent, nobody signed out', async () => {
    const fake = fakeLocks();
    vi.stubGlobal('navigator', { locks: fake.locks });
    const session = serveSharedSession({ heldNow: fake.held });
    const tab = await openTab();
    tab.setAccessToken('live');
    const authLost = vi.fn();
    tab.setOnAuthLost(authLost);
    // Another tab's rotation, hung inside the lock.
    void fake.locks.request('ecms-auth-refresh', () => new Promise(() => undefined));

    vi.useFakeTimers();
    const pending = tab.renewSession();
    await vi.runAllTimersAsync();
    const outcome = await pending;
    vi.useRealTimers();

    expect(outcome).toBe('unavailable');
    // The hung rotation, then one wait per try, each given up.
    expect(fake.requested).toHaveLength(2 + tab.REFRESH_RETRY_DELAYS_MS.length);
    expect(session.heldAtSend).toEqual([]);
    expect(fake.held()).toBe(1); // the hung rotation is never cut short
    expect(authLost).not.toHaveBeenCalled();
    expect(tab.getAccessToken()).toBe('live');
  });

  it('the rotation that holds the lock is never cut short, however long it takes', async () => {
    const fake = fakeLocks();
    vi.stubGlobal('navigator', { locks: fake.locks });
    vi.useFakeTimers();
    vi.stubGlobal('fetch', async () => {
      await new Promise((resolve) => setTimeout(resolve, 3 * 15_000));
      return okData({ accessToken: 'token-slow' });
    });
    const tab = await openTab();
    tab.setAccessToken('stale');

    const pending = tab.renewSession();
    await vi.runAllTimersAsync();
    const outcome = await pending;
    vi.useRealTimers();

    expect(tab.REFRESH_LOCK_WAIT_MS).toBeLessThan(3 * 15_000);
    expect(outcome).toBe('renewed');
    expect(fake.requested).toEqual(['ecms-auth-refresh']);
    expect(tab.getAccessToken()).toBe('token-slow');
  });

  it('the bootstrap renewal under the lock still never raises auth loss', async () => {
    const fake = fakeLocks();
    vi.stubGlobal('navigator', { locks: fake.locks });
    vi.stubGlobal('fetch', async () => errData(401, 'AUTH_REFRESH_MISSING', 'No refresh cookie'));
    const tab = await openTab();
    const authLost = vi.fn();
    tab.setOnAuthLost(authLost);

    await expect(tab.refreshAtBootstrap()).resolves.toBe('signedOut');
    expect(fake.requested).toEqual(['ecms-auth-refresh']);
    expect(fake.held()).toBe(0);
    expect(authLost).not.toHaveBeenCalled();
  });
});

// PC-5 (administration-module-phase-3.md §1.4 item 7): a document's HTML and a file's bytes come
// outside the JSON envelope, and their refusals follow the same rules as every other. The switcher's
// branch goes with a list written to a file alone.
describe('a text and a file, fetched outside the envelope', () => {
  let mod: ApiClient;

  beforeEach(async () => {
    vi.resetModules();
    mod = await import('./api-client');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const READS = [
    { name: 'getText', read: (path: string) => mod.getText(path), failed: 'FETCH_FAILED' },
    { name: 'fetchBlob', read: (path: string) => mod.fetchBlob(path), failed: 'EXPORT_FAILED' },
    {
      name: 'downloadExport',
      read: (path: string) => mod.downloadExport(path, 'things.csv'),
      failed: 'EXPORT_FAILED',
    },
  ] as const;

  const headersSeen = (answer: (headers: Headers) => Response): Headers[] => {
    const seen: Headers[] = [];
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('/auth/refresh')) return okData({ accessToken: 'fresh' });
      const headers = new Headers(init?.headers);
      seen.push(headers);
      return answer(headers);
    });
    return seen;
  };

  /** The browser's save, faked: the names the files were saved under. */
  const savedNames = (): string[] => {
    const saved: string[] = [];
    vi.stubGlobal('document', {
      createElement: () => ({
        download: '',
        click(this: { download: string }) {
          saved.push(this.download);
        },
        remove: () => undefined,
      }),
      body: { appendChild: () => undefined },
    });
    return saved;
  };

  it('a list written to a file goes under the switcher’s branch, and under none when none is chosen', async () => {
    savedNames();
    const seen = headersSeen(() => new Response('x', { status: 200 }));
    mod.setAccessToken('token-1');
    await mod.downloadExport('/things/export', 'things.csv');
    mod.setActiveBranch('branch-1');
    await mod.downloadExport('/things/export', 'things.csv');

    expect(seen.map((h) => h.get('X-Active-Branch'))).toEqual([null, 'branch-1']);
    expect(seen.map((h) => h.get('Authorization'))).toEqual(['Bearer token-1', 'Bearer token-1']);
  });

  it('one named file or document goes under no branch: the screen that shows it already chose it', async () => {
    savedNames();
    const seen = headersSeen(() => new Response('x', { status: 200 }));
    mod.setAccessToken('token-1');
    mod.setActiveBranch('branch-1');
    await mod.getText('/documents/1/html');
    await mod.fetchBlob('/files/1');
    await mod.downloadBlob('/files/1', 'one.pdf');

    expect(seen.map((h) => h.get('X-Active-Branch'))).toEqual([null, null, null]);
    expect(seen.map((h) => h.get('Authorization'))).toEqual(Array(3).fill('Bearer token-1'));
  });

  it('the retry after a silent refresh repeats both headers', async () => {
    savedNames();
    const seen = headersSeen((headers) =>
      headers.get('Authorization') === 'Bearer fresh'
        ? new Response('x', { status: 200 })
        : errData(401, 'AUTH_TOKEN_EXPIRED', 'expired'),
    );
    mod.setAccessToken('stale');
    mod.setActiveBranch('branch-1');
    await mod.downloadExport('/things/export', 'things.csv');

    expect(seen.map((h) => h.get('Authorization'))).toEqual(['Bearer stale', 'Bearer fresh']);
    expect(seen.map((h) => h.get('X-Active-Branch'))).toEqual(['branch-1', 'branch-1']);
  });

  it.each(READS)('$name throws the refusal the api gave, whole', async (r) => {
    const details = [{ field: 'query.to', code: 'too_big', message: 'at most 92 days' }];
    vi.stubGlobal('fetch', async () =>
      envelope(400, {
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid', details, requestId: 'req-1' },
      }),
    );
    const error = await r.read('/things/1').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(mod.ApiError);
    expect(error).toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'Invalid',
      status: 400,
      details,
      requestId: 'req-1',
    });
  });

  it.each(READS)('$name keeps $failed for an answer that is not the envelope', async (r) => {
    const failure = { code: r.failed, status: 502 };
    vi.stubGlobal('fetch', async () => new Response('<h1>Bad Gateway</h1>', { status: 502 }));
    await expect(r.read('/things/1')).rejects.toMatchObject(failure);
    vi.stubGlobal('fetch', async () => envelope(502, { status: 'error', code: 502 }));
    await expect(r.read('/things/1')).rejects.toMatchObject(failure);
    // Nor does an envelope that names no error.
    vi.stubGlobal('fetch', async () => envelope(502, { success: true, data: null }));
    await expect(r.read('/things/1')).rejects.toMatchObject(failure);
  });

  it('a file the scanner holds or blocked is worded, where it read «export failed»', async () => {
    const { errorMessage } = await import('./errors');
    const said = async (code: string): Promise<string> => {
      vi.stubGlobal('fetch', async () => errData(422, code, 'the api’s own English'));
      const error = await mod.fetchBlob('/files/1').catch((e: unknown) => e);
      // The status is what the previews that ask again read, and it does not move.
      expect(error).toMatchObject({ code, status: 422 });
      return errorMessage(error, 'ar');
    };
    expect(await said('FILE_SCAN_PENDING')).toContain('قيد فحص الفيروسات');
    expect(await said('FILE_BLOCKED')).toContain('حظر فاحص الفيروسات');
  });

  it('hands back the bytes and the text unchanged', async () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0x00, 0x0a, 0x0d, 0xc3, 0x28]);
    vi.stubGlobal(
      'fetch',
      async () => new Response(bytes, { status: 200, headers: { 'Content-Type': 'image/jpeg' } }),
    );
    const blob = await mod.fetchBlob('/files/1');
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes);
    expect(blob.type).toBe('image/jpeg');

    vi.stubGlobal('fetch', async () => new Response('<p>عقد عمل</p>', { status: 200 }));
    expect(await mod.getText('/documents/1/html')).toBe('<p>عقد عمل</p>');
  });

  it('an export is saved under the name given, or one made from the branch the answer names', async () => {
    const saved = savedNames();
    const answers = (headers: Record<string, string>): void => {
      vi.stubGlobal('fetch', async () => new Response('x', { status: 200, headers }));
    };
    const named = (narrowedTo: string | null): string => `days-${narrowedTo ?? 'all'}.csv`;
    // The branch chosen is not what names the file: the server may not have kept to it.
    mod.setActiveBranch('branch-1');

    answers({ 'X-Active-Branch': 'branch-1' });
    await mod.downloadExport('/things/export', named);
    await mod.downloadExport('/things/export', 'things.csv');
    answers({});
    await mod.downloadExport('/things/export', named);

    expect(saved).toEqual(['days-branch-1.csv', 'things.csv', 'days-all.csv']);
  });

  it('a 204 is an empty file, not a failure', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 204 }));
    expect((await mod.fetchBlob('/previews/1')).size).toBe(0);
  });
});

// Offline-mode design §3.8: the api client tells connectivity whether each request reached the
// server, through a handler main.tsx registers (it imports no store). An answer read is `reached`,
// an error code included; no answer — a dropped connection, a gateway's HTML page — is not.
describe('request outcomes are reported', () => {
  let mod: ApiClient;
  let outcomes: boolean[];

  beforeEach(async () => {
    vi.resetModules();
    mod = await import('./api-client');
    outcomes = [];
    mod.setOnRequestOutcome(({ reached }) => outcomes.push(reached));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('an answer read is reached — a refusal is the server speaking too', async () => {
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) =>
      String(input).includes('/refused') ? errData(403, 'FORBIDDEN', 'no') : okData({ value: 1 }),
    );
    await mod.get('/things');
    await expect(mod.post('/refused', {})).rejects.toBeInstanceOf(mod.ApiError);
    await mod.getPage('/rows');
    expect(outcomes).toEqual([true, true, true]);
  });

  it('a 204 is reached', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 204 }));
    await mod.del('/things/1');
    expect(outcomes).toEqual([true]);
  });

  it('a dropped connection is not reached, and the request still fails with its own TypeError', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(mod.post('/approvals/1/approve', {})).rejects.toBeInstanceOf(TypeError);
    await expect(mod.getPage('/rows')).rejects.toBeInstanceOf(TypeError);
    await expect(mod.fetchBlob('/files/1')).rejects.toBeInstanceOf(TypeError);
    expect(outcomes).toEqual([false, false, false]);
  });

  it('a text, a file and a document are reached once their body is read', async () => {
    // Paths outside the JSON envelope: their success is an answer too, and while connectivity is
    // `unreachable` they are among the few requests still made.
    vi.stubGlobal('fetch', async () => new Response('bytes', { status: 200 }));
    await mod.getText('/documents/1/html');
    await mod.fetchBlob('/files/1');
    await mod.postBinary('/labels/sheet', { ids: ['a'] });
    expect(outcomes).toEqual([true, true, true]);
  });

  it('a document refused in the envelope is the api speaking', async () => {
    vi.stubGlobal('fetch', async () => errData(422, 'BUSINESS_RULE', 'no'));
    await expect(mod.postBinary('/labels/sheet', {})).rejects.toBeInstanceOf(mod.ApiError);
    expect(outcomes).toEqual([true]);
  });

  it('a text or a file refused in the envelope is the api speaking; a gateway’s page is not', async () => {
    vi.stubGlobal('fetch', async () => errData(422, 'FILE_BLOCKED', 'no'));
    await expect(mod.getText('/documents/1/html')).rejects.toBeInstanceOf(mod.ApiError);
    await expect(mod.fetchBlob('/files/1')).rejects.toBeInstanceOf(mod.ApiError);
    vi.stubGlobal('fetch', async () => new Response('<html>504</html>', { status: 504 }));
    await expect(mod.getText('/documents/1/html')).rejects.toBeInstanceOf(mod.ApiError);
    await expect(mod.fetchBlob('/files/1')).rejects.toBeInstanceOf(mod.ApiError);
    expect(outcomes).toEqual([true, true, false, false]);
  });

  it("a gateway's HTML page is not reached", async () => {
    vi.stubGlobal(
      'fetch',
      async () => new Response('<html>502 Bad Gateway</html>', { status: 502 }),
    );
    await expect(mod.get('/things')).rejects.toBeInstanceOf(SyntaxError);
    expect(outcomes).toEqual([false]);
  });

  it('JSON that is not the api’s envelope is not reached either: an edge proxy’s own error body', async () => {
    vi.stubGlobal('fetch', async () =>
      envelope(502, { status: 'error', code: 502, message: 'Application failed to respond' }),
    );
    // The `TypeError` reading it as the envelope always threw, so a read keeps its wording.
    await expect(mod.get('/things')).rejects.toBeInstanceOf(TypeError);
    await expect(mod.getPage('/rows')).rejects.toBeInstanceOf(TypeError);
    await expect(mod.upload('/files', new FormData())).rejects.toBeInstanceOf(TypeError);
    expect(outcomes).toEqual([false, false, false]);
  });

  it('a document refused by a page that is not the api’s is not reached', async () => {
    vi.stubGlobal('fetch', async () => new Response('<html>504</html>', { status: 504 }));
    await expect(mod.postBinary('/labels/sheet', {})).rejects.toBeInstanceOf(mod.ApiError);
    vi.stubGlobal('fetch', async () => envelope(502, { status: 'error', code: 502 }));
    await expect(mod.postBinary('/labels/sheet', {})).rejects.toBeInstanceOf(mod.ApiError);
    expect(outcomes).toEqual([false, false]);
  });

  it('a request the page aborted says nothing about the network', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new DOMException('The operation was aborted.', 'AbortError');
    });
    await expect(mod.get('/things')).rejects.toThrow('aborted');
    expect(outcomes).toEqual([]);
  });

  it('the bootstrap renewal reports too: a page opened offline learns it from its first request', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    const outcome = mod.refreshAtBootstrap();
    await vi.runAllTimersAsync();
    await expect(outcome).resolves.toBe('unavailable');
    expect(outcomes).toEqual([false, false, false]);
    vi.useRealTimers();
  });

  it('a throwing handler never fails the request', async () => {
    mod.setOnRequestOutcome(() => {
      throw new Error('listener bug');
    });
    vi.stubGlobal('fetch', async () => okData({ value: 1 }));
    await expect(mod.get<{ value: number }>('/things')).resolves.toEqual({ value: 1 });
  });
});

// ADR-044 decision 2: what a request that met no answer leaves the person to know, recorded as it
// was to be sent. `errors.ts` words it; `errors.spec.ts` pins the words.
describe('what is known of a request that met no answer', () => {
  let mod: ApiClient;

  beforeEach(async () => {
    vi.resetModules();
    mod = await import('./api-client');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const failure = async (request: () => Promise<unknown>): Promise<unknown> =>
    request().then(
      () => {
        throw new Error('expected the request to fail');
      },
      (error: unknown) => error,
    );

  it('never left: sent while the browser reported no network, a read or a write', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(mod.unansweredAs(await failure(() => mod.post('/approvals/1/approve', {})))).toBe(
      'notSent',
    );
    expect(mod.unansweredAs(await failure(() => mod.get('/me')))).toBe('notSent');
  });

  it('a write that left and lost its answer may have been done, though the browser says offline by now', async () => {
    const browser = { onLine: true };
    vi.stubGlobal('navigator', browser);
    vi.stubGlobal('fetch', async () => {
      browser.onLine = false;
      throw new TypeError('Failed to fetch');
    });
    for (const write of [
      () => mod.post('/loans', {}),
      () => mod.patch('/loans/1', {}),
      () => mod.put('/loans/1', {}),
      () => mod.del('/loans/1'),
    ]) {
      expect(mod.unansweredAs(await failure(write))).toBe('outcomeUnknown');
      browser.onLine = true;
    }
  });

  it('a write answered by a gateway’s page instead of the api may have been done too', async () => {
    vi.stubGlobal('fetch', async () => new Response('<html>504</html>', { status: 504 }));
    const error = await failure(() => mod.post('/loans', {}));
    expect(error).toBeInstanceOf(SyntaxError);
    expect(mod.unansweredAs(error)).toBe('outcomeUnknown');
  });

  it('a write answered with JSON that is not the api’s envelope may have been done too', async () => {
    vi.stubGlobal('fetch', async () =>
      envelope(502, { status: 'error', code: 502, message: 'Application failed to respond' }),
    );
    const error = await failure(() => mod.post('/approvals/1/approve', {}));
    expect(error).toBeInstanceOf(TypeError);
    expect(mod.unansweredAs(error)).toBe('outcomeUnknown');
    expect(mod.unansweredAs(await failure(() => mod.get('/me')))).toBeNull();
  });

  it('nothing is known of a read that left, of a server refusal, or of an error that is no request', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(mod.unansweredAs(await failure(() => mod.get('/me')))).toBeNull();
    vi.stubGlobal('fetch', async () => errData(403, 'FORBIDDEN', 'no'));
    expect(mod.unansweredAs(await failure(() => mod.post('/loans', {})))).toBeNull();
    expect(
      mod.unansweredAs(new TypeError("Cannot read properties of undefined (reading 'id')")),
    ).toBeNull();
    expect(mod.unansweredAs('a string')).toBeNull();
  });
});

describe('the liveness probe sits beside the api, under the same base path', () => {
  it.each([
    ['/api/v1', '/health/live'],
    ['/ecms/api/v1', '/ecms/health/live'],
    ['/ecms/api/v1/', '/ecms/health/live'],
    ['http://localhost:3000/api/v1', 'http://localhost:3000/health/live'],
  ])('%s → %s', async (base, health) => {
    const { healthLiveUrlOf } = await import('./api-client');
    expect(healthLiveUrlOf(base)).toBe(health);
  });

  describe('as the build sets its base URL', () => {
    afterEach(() => {
      vi.unstubAllEnvs();
      vi.resetModules();
    });

    /** The api client as a build with this `VITE_API_BASE_URL` loads it. */
    const built = async (base: string | undefined): Promise<ApiClient> => {
      vi.stubEnv('VITE_API_BASE_URL', base);
      vi.resetModules();
      return import('./api-client');
    };

    it('probes beside a sub-path deployment’s api', async () => {
      expect((await built('/ecms/api/v1')).healthLiveUrl()).toBe('/ecms/health/live');
      expect((await built('/ecms/api/v1/')).healthLiveUrl()).toBe('/ecms/health/live');
    });

    it('with no base URL set, probes the dev default’s own port', async () => {
      expect((await built(undefined)).healthLiveUrl()).toBe('http://localhost:3000/health/live');
    });
  });
});
