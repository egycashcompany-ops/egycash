// A sign-in that met no answer is kept trying: the api is asked until it answers, and the request
// goes out again only then (`sign-in-resend.ts`). On 2026-12-24 a phone's first tap on «دخول» failed
// and its second, seconds later, signed in: the page had been left open while the phone changed
// network, and the request went out on a connection that no longer existed. Node only: the server
// below is a `fetch` that loses the requests a test names, and counts what reached it; the time is
// the test's.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loginFailure } from './login-failure';

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const refusal = (status: number, code: string): Response =>
  json(status, { success: false, error: { code, message: code } });
const challenge = (): Response =>
  json(200, { success: true, data: { challenge: 'c', origin: 'https://ecms.example' } });
const session = (): Response =>
  json(200, {
    success: true,
    data: {
      totpRequired: false,
      accessToken: 'token-signed-in',
      me: { id: 'u1' },
      mustChangePassword: false,
      idleMinutes: 30,
    },
  });

/** What a request on a dead connection does: `fetch` rejects, and nothing reached the server. */
const lost = (): never => {
  throw new TypeError('Failed to fetch');
};

interface Server {
  log: string[];
  /** One answer per sign-in request, in order; `session` once they run out. */
  signIns: (() => Response)[];
  /** Whether `/health/live` answers. */
  alive: () => boolean;
  /** How long every answer but the probe's takes. */
  takesMs: number;
  /** One answer per renewal, in order; the old session's token once they run out. */
  renewals: (() => Response)[];
}

const serve = (signIns: (() => Response)[], alive: () => boolean = () => true): Server => {
  const server: Server = { log: [], signIns, alive, takesMs: 0, renewals: [] };
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input)
      .replace(/^https?:\/\/[^/]+/, '')
      .replace(/^\/api\/v1/, '');
    const { signal } = init ?? {};
    const cut = (): never => {
      throw new DOMException('Aborted', 'AbortError');
    };
    if (signal?.aborted === true) cut();
    server.log.push(path);
    if (server.takesMs > 0 && path !== '/health/live') {
      await new Promise<void>((resolve, reject) => {
        setTimeout(resolve, server.takesMs);
        signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });
    }
    if (path === '/health/live') return server.alive() ? json(200, { status: 'ok' }) : lost();
    if (path === '/auth/refresh') {
      const renewed = json(200, { success: true, data: { accessToken: 'old' } });
      return server.renewals.shift()?.() ?? renewed;
    }
    if (path === '/auth/logout') return new Response(null, { status: 204 });
    return (server.signIns.shift() ?? session)();
  });
  return server;
};

/** What reached the server, but for the probes: how many there are is the connectivity store's too. */
const sentTo = (server: Server): string[] => server.log.filter((path) => path !== '/health/live');

/** A page: fresh copies of the modules, the api client reporting to the connectivity store. */
const openPage = async () => {
  vi.resetModules();
  const [auth, client, connectivity, resend, pending] = await Promise.all([
    import('./api'),
    import('../../shared/lib/api-client'),
    import('../offline/connectivity'),
    import('./sign-in-resend'),
    import('./pending-sign-out'),
  ]);
  const bus = { addEventListener: () => undefined, removeEventListener: () => undefined };
  connectivity.startConnectivity({
    window: bus,
    document: { ...bus, visibilityState: 'visible' },
    browserOnline: () => true,
    probe: () => connectivity.probeHealth(),
    onlineManager: { setEventListener: () => undefined },
  });
  client.setOnRequestOutcome(connectivity.reportRequestOutcome);
  return { ...auth, ...client, ...resend, ...pending };
};

/** What a request came to, and how long the person waited for it: the time is run on until then. */
const settled = async <T>(
  request: Promise<T>,
): Promise<{ value?: T; error?: unknown; after: number }> => {
  const from = Date.now();
  let outcome: { value?: T; error?: unknown; after: number } | null = null;
  request.then(
    (value) => (outcome = { value, after: Date.now() - from }),
    (error: unknown) => (outcome = { error, after: Date.now() - from }),
  );
  // Not «until no timer is left»: not online, the connectivity store goes on asking by itself.
  for (let second = 0; second < 60 && outcome === null; second += 1) {
    await vi.advanceTimersByTimeAsync(1_000);
  }
  if (outcome === null) throw new Error('A minute later the request is still being tried.');
  return outcome;
};

const count = (server: Server, path: string): number =>
  server.log.filter((sent) => sent === path).length;

/** A tap whose attempt nobody withdraws. */
const tap = (): AbortSignal => new AbortController().signal;

beforeEach(() => {
  vi.useFakeTimers();
  const items = new Map<string, string>();
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => items.set(key, value),
      removeItem: (key: string) => items.delete(key),
    },
  });
  vi.stubGlobal('navigator', { onLine: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a sign-in that met no answer', () => {
  it('is sent again once the api answers, and signs in on the one tap', async () => {
    const server = serve([lost]);
    const page = await openPage();

    const response = await page.loginRequest('0100046', 'right', tap());

    expect(response.totpRequired).toBe(false);
    expect(page.getAccessToken()).toBe('token-signed-in');
    expect(sentTo(server)).toEqual(['/auth/login', '/auth/login']);
    expect(server.log[1]).toBe('/health/live');
  });

  it('a passkey’s too: its challenge was never spent', async () => {
    const server = serve([lost]);
    const page = await openPage();

    await page.passkeyAuthenticationVerifyRequest({ id: 'k1' }, tap());

    expect(page.getAccessToken()).toBe('token-signed-in');
    const verify = '/auth/passkeys/authentication/verify';
    expect(sentTo(server)).toEqual([verify, verify]);
  });

  it('and the challenge a tap on the fingerprint asks for', async () => {
    const server = serve([lost, challenge]);
    const page = await openPage();
    const signal = tap();

    const asked = page.resendUnanswered(
      () => page.passkeyAuthenticationOptionsRequest(signal),
      signal,
    );

    await expect(asked).resolves.toMatchObject({ challenge: 'c' });
    const options = '/auth/passkeys/authentication/options';
    expect(sentTo(server)).toEqual([options, options]);
  });

  it('a gateway’s page in place of the answer (a deploy) is no answer either', async () => {
    const server = serve([() => new Response('<html>502</html>', { status: 502 })]);
    const page = await openPage();

    await page.loginRequest('0100046', 'right', tap());

    expect(sentTo(server)).toEqual(['/auth/login', '/auth/login']);
  });

  it('waits for a phone between two networks: the api is asked until it answers', async () => {
    const from = Date.now();
    // Nothing answers for seven seconds, then everything does.
    const server = serve([lost], () => Date.now() - from >= 7_000);
    const page = await openPage();

    const outcome = await settled(page.loginRequest('0100046', 'right', tap()));

    expect(outcome).toMatchObject({ value: { totpRequired: false } });
    expect(sentTo(server)).toEqual(['/auth/login', '/auth/login']);
    expect(count(server, '/health/live')).toBeGreaterThan(2);
  });

  it('the api silent to the end: never sent again, and the page says it cannot be reached', async () => {
    const server = serve([lost], () => false);
    const page = await openPage();

    const outcome = await settled(page.loginRequest('0100046', 'right', tap()));

    expect(loginFailure(outcome.error, true)).toEqual({
      key: 'platform.auth.login.unreachable',
    });
    expect(sentTo(server)).toEqual(['/auth/login']);
    expect(count(server, '/health/live')).toBeGreaterThan(5);
    // The person is waiting: it comes to an end, and not at once.
    expect(outcome.after).toBeGreaterThan(page.TRY_FOR_MS / 2);
    expect(outcome.after).toBeLessThanOrEqual(page.TRY_FOR_MS);
  });

  it('a network that comes and goes: a third time, after a pause, and no more', async () => {
    const recovers = serve([lost, lost]);
    const page = await openPage();
    const outcome = await settled(page.loginRequest('0100046', 'right', tap()));
    expect(outcome).toMatchObject({ value: { totpRequired: false } });
    expect(count(recovers, '/auth/login')).toBe(3);
    expect(outcome.after).toBeGreaterThanOrEqual(page.TRY_EVERY_MS);

    // A mistyped password whose answers are lost counts toward the lockout each time it arrives.
    const never = serve([lost, lost, lost, lost, lost]);
    const again = await openPage();
    expect(await settled(again.loginRequest('0100046', 'right', tap()))).toMatchObject({
      error: expect.any(TypeError),
    });
    expect(count(never, '/auth/login')).toBe(again.MOST_SENDS);
    expect(again.MOST_SENDS).toBeLessThan(5);
  });

  it('nobody waiting on it (a challenge fetched ahead of the tap): one repeat, and no waiting', async () => {
    const options = '/auth/passkeys/authentication/options';
    const blinked = serve([lost, challenge]);
    const page = await openPage();
    await expect(
      page.resendUnanswered(() => page.passkeyAuthenticationOptionsRequest()),
    ).resolves.toMatchObject({ challenge: 'c' });
    expect(sentTo(blinked)).toEqual([options, options]);

    const down = serve([lost], () => false);
    const again = await openPage();
    const outcome = await settled(
      again.resendUnanswered(() => again.passkeyAuthenticationOptionsRequest()),
    );
    expect(outcome.error).toBeInstanceOf(TypeError);
    expect(sentTo(down)).toEqual([options]);
    expect(count(down, '/health/live')).toBeLessThanOrEqual(2);
  });

  it('refused the second time, the refusal is what the person is told', async () => {
    serve([lost, () => refusal(401, 'AUTH_INVALID_CREDENTIALS')]);
    const page = await openPage();

    await expect(page.loginRequest('0100046', 'wrong', tap())).rejects.toMatchObject({
      code: 'AUTH_INVALID_CREDENTIALS',
    });
  });
});

describe('what is never sent again', () => {
  it('a sign-in the server answered, whatever it said', async () => {
    for (const [status, code] of [
      [401, 'AUTH_INVALID_CREDENTIALS'],
      [429, 'RATE_LIMITED'],
      [503, 'INTERNAL'],
    ] as const) {
      const server = serve([() => refusal(status, code)]);
      const page = await openPage();

      await expect(page.loginRequest('0100046', 'wrong', tap())).rejects.toMatchObject({ code });

      expect(server.log).toEqual(['/auth/login']);
    }
  });

  it('a code: a backup code or the portal’s is spent by the first, if that one did arrive', async () => {
    const server = serve([lost, lost]);
    const page = await openPage();

    await expect(page.totpChallengeRequest('challenge', '123456')).rejects.toBeInstanceOf(
      TypeError,
    );
    await expect(
      page.completePortalChallenge('candidate', '29001010000000', '01000000000', '123456'),
    ).rejects.toBeInstanceOf(TypeError);

    expect(server.log.filter((path) => path !== '/health/live')).toEqual([
      '/auth/totp/challenge',
      '/auth/portal/verify',
    ]);
  });
});

describe('nothing is sent later than the person meant', () => {
  /** The phone sleeps: its timers stand still, and hours go by. */
  const sleep = (): void => {
    vi.setSystemTime(Date.now() + 3 * 60 * 60_000);
  };

  it('a phone that slept between two tries signs nobody in when it wakes', async () => {
    let alive = false;
    const server = serve([lost], () => alive);
    const page = await openPage();

    const request = page.loginRequest('0100046', 'right', tap()).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(500);
    sleep();
    alive = true;

    expect((await settled(request)).value).toBeInstanceOf(TypeError);
    expect(sentTo(server)).toEqual(['/auth/login']);
    expect(page.getAccessToken()).toBeNull();
  });

  it('nor one that slept with its first request out', async () => {
    const server = serve([lost]);
    server.takesMs = 1_000;
    const page = await openPage();

    const request = page.loginRequest('0100046', 'right', tap()).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(500);
    sleep();

    expect((await settled(request)).value).toBeInstanceOf(TypeError);
    expect(sentTo(server)).toEqual(['/auth/login']);
  });

  it('nor one that slept while it waited its turn behind a sign-out', async () => {
    const server = serve([]);
    server.takesMs = 1_000;
    const page = await openPage();
    page.leavePendingSignOut();
    page.startPendingSignOut({ signedOutHere: () => undefined, storageEvents: null });

    const request = page.loginRequest('0100046', 'right', tap()).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(500);
    sleep();
    await vi.advanceTimersByTimeAsync(30_000);

    expect(loginFailure(await request, true).key).toBe('platform.auth.login.unreachable');
    expect(sentTo(server)).not.toContain('/auth/login');
    expect(page.getAccessToken()).toBeNull();
  });

  it('the twenty seconds are a limit, however long each request takes to fail', async () => {
    const server = serve([lost, lost, lost]);
    server.takesMs = 30_000;
    const page = await openPage();

    const request = page.loginRequest('0100046', 'right', tap()).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(120_000);

    expect(await request).toBeInstanceOf(TypeError);
    // The second failed after the time was up: there is no third.
    expect(sentTo(server)).toEqual(['/auth/login', '/auth/login']);
  });
});

describe('a sign-out left pending while a sign-in is still trying', () => {
  it('is completed first: the sign-in then opens its session, and keeps it', async () => {
    const from = Date.now();
    const server = serve([lost], () => Date.now() - from >= 6_000);
    server.takesMs = 200;
    const page = await openPage();
    const signedOutHere = vi.fn();
    page.startPendingSignOut({ signedOutHere, storageEvents: null });

    const request = page.loginRequest('0100046', 'right', tap());
    await vi.advanceTimersByTimeAsync(3_000);
    // Another tab signs its person out, with no network to tell the server.
    page.leavePendingSignOut();
    await settled(request);

    expect(sentTo(server)).toEqual(['/auth/login', '/auth/refresh', '/auth/logout', '/auth/login']);
    expect(page.getAccessToken()).toBe('token-signed-in');
  });

  it('left while the sign-in is already out: the session it opens is not the one closed', async () => {
    const server = serve([]);
    server.takesMs = 1_000;
    server.renewals = [
      () => refusal(401, 'AUTH_SESSION_REVOKED'),
      () => json(200, { success: true, data: { accessToken: 'token-renewed' } }),
    ];
    const page = await openPage();
    const signedOutHere = vi.fn();
    page.startPendingSignOut({ signedOutHere, storageEvents: null });

    const request = page.loginRequest('0100046', 'right', tap());
    await vi.advanceTimersByTimeAsync(500);
    page.leavePendingSignOut();
    void page.completePendingSignOut();
    await settled(request);
    await vi.advanceTimersByTimeAsync(10_000);

    expect(sentTo(server)).not.toContain('/auth/logout');
    expect(signedOutHere).not.toHaveBeenCalled();
    expect(page.getAccessToken()).toBe('token-renewed');
  });
});

describe('one tap, one attempt', () => {
  /** A screen, and what its notice was told. */
  const screen = (page: Awaited<ReturnType<typeof openPage>>) => {
    const slow: boolean[] = [];
    const attempts = page.signInAttempts((now) => {
      if (slow.at(-1) !== now) slow.push(now);
    });
    return { ...attempts, slow };
  };

  it('taking three seconds, it says so, and stops saying it once answered', async () => {
    const from = Date.now();
    serve([lost], () => Date.now() - from >= 7_000);
    const page = await openPage();
    const { begin, slow } = screen(page);
    const { signal, waitOn } = begin();

    const request = waitOn(page.passkeyAuthenticationVerifyRequest({ id: 'k1' }, signal));
    await vi.advanceTimersByTimeAsync(page.SLOW_AFTER_MS - 1);
    expect(slow).not.toContain(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(slow.at(-1)).toBe(true);
    await settled(request);
    expect(slow.at(-1)).toBe(false);
  });

  it('a first request that hangs is told too: nothing has failed yet', async () => {
    const server = serve([]);
    server.takesMs = 30_000;
    const page = await openPage();
    const { begin, slow } = screen(page);
    const { signal, waitOn } = begin();

    waitOn(page.loginRequest('0100046', 'right', signal)).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(page.SLOW_AFTER_MS);

    expect(slow.at(-1)).toBe(true);
  });

  it('answered at once, it never says it', async () => {
    serve([]);
    const page = await openPage();
    const { begin, slow } = screen(page);
    const { signal, waitOn } = begin();
    await waitOn(page.loginRequest('0100046', 'right', signal));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(slow).not.toContain(true);
  });

  it('withdrawn while a request is out, the request is cut and nobody is signed in', async () => {
    const server = serve([]);
    server.takesMs = 5_000;
    const page = await openPage();
    const { begin, withdraw, slow } = screen(page);
    const { signal, waitOn } = begin();

    const request = waitOn(page.loginRequest('0100046', 'right', signal));
    const outcome = request.catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(4_000);
    withdraw();

    expect(await outcome).toMatchObject({ name: 'AbortError' });
    expect(signal.aborted).toBe(true);
    // The next screen does not open on the notice of this one.
    expect(slow.at(-1)).toBe(false);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(sentTo(server)).toEqual(['/auth/login']);
    expect(page.getAccessToken()).toBeNull();
  });

  it('withdrawn between two tries, nothing more is sent', async () => {
    const from = Date.now();
    const server = serve([lost], () => Date.now() - from >= 7_000);
    const page = await openPage();
    const { begin, withdraw } = screen(page);
    const { signal, waitOn } = begin();

    const outcome = waitOn(page.loginRequest('0100046', 'right', signal)).catch(() => 'ended');
    await vi.advanceTimersByTimeAsync(3_000);
    withdraw();

    expect(await outcome).toBe('ended');
    await vi.advanceTimersByTimeAsync(30_000);
    expect(sentTo(server)).toEqual(['/auth/login']);
  });

  it('withdrawn while a probe hangs, it ends at once: the button is free for the next', async () => {
    serve([lost]);
    const page = await openPage();
    const reach = globalThis.fetch;
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).endsWith('/health/live')
        ? new Promise<Response>(() => undefined)
        : reach(input, init),
    );
    const { begin, withdraw } = screen(page);
    const { signal, waitOn } = begin();
    let ended = false;
    waitOn(page.loginRequest('0100046', 'right', signal)).catch(() => (ended = true));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(ended).toBe(false);

    withdraw();
    await vi.advanceTimersByTimeAsync(1);

    expect(ended).toBe(true);
  });

  it('waiting on something once withdrawn says nothing', async () => {
    const page = await openPage();
    const { begin, withdraw, slow } = screen(page);
    const { waitOn } = begin();
    withdraw();
    void waitOn(new Promise(() => undefined));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(slow).not.toContain(true);
  });

  it('withdrawn while it waits its turn behind a sign-out, it is never sent', async () => {
    const server = serve([]);
    server.takesMs = 4_000;
    const page = await openPage();
    page.leavePendingSignOut();
    page.startPendingSignOut({ signedOutHere: () => undefined, storageEvents: null });
    const { begin, withdraw } = screen(page);
    const { signal, waitOn } = begin();

    const outcome = waitOn(page.loginRequest('0100046', 'right', signal)).catch(() => 'ended');
    await vi.advanceTimersByTimeAsync(2_000);
    withdraw();
    await vi.advanceTimersByTimeAsync(30_000);

    expect(await outcome).toBe('ended');
    expect(sentTo(server)).not.toContain('/auth/login');
    expect(page.getAccessToken()).toBeNull();
  });

  it('a second tap takes the first one’s place, and only its own waiting is told', async () => {
    const server = serve([]);
    server.takesMs = 5_000;
    const page = await openPage();
    const { begin, slow } = screen(page);
    const first = begin();
    const ended = first
      .waitOn(page.passkeyAuthenticationVerifyRequest({ id: 'k1' }, first.signal))
      .catch(() => 'ended');
    await vi.advanceTimersByTimeAsync(4_000);
    const second = begin();
    const request = second.waitOn(page.loginRequest('0100046', 'right', second.signal));

    expect(await ended).toBe('ended');
    expect(slow.at(-1)).toBe(false);
    await vi.advanceTimersByTimeAsync(page.SLOW_AFTER_MS);
    expect(slow.at(-1)).toBe(true);
    expect((await settled(request)).value).toMatchObject({ totpRequired: false });
    expect(second.signal.aborted).toBe(false);
  });

  it('one screen’s attempts are not another’s', async () => {
    serve([]);
    const page = await openPage();
    const sheet = screen(page);
    const signInPage = screen(page);
    const { signal } = signInPage.begin();
    sheet.begin();
    sheet.withdraw();
    expect(signal.aborted).toBe(false);
  });
});
