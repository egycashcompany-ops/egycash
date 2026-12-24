// A sign-in that met no answer is sent once more, once the api answers its probe (`api.ts`
// `resendUnanswered`). On 2026-12-24 a phone's first tap on «دخول» failed and its second, seconds
// later, signed in: the page had been left open while the phone changed network, and the request
// went out on a connection that no longer existed. Node only: the server below is a `fetch` that
// loses the requests a test names, and counts what reached it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loginFailure } from './login-failure';

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const refusal = (status: number, code: string): Response =>
  json(status, { success: false, error: { code, message: code } });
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
  alive: boolean;
}

const serve = (signIns: (() => Response)[], alive = true): Server => {
  const server: Server = { log: [], signIns, alive };
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const path = String(input)
      .replace(/^https?:\/\/[^/]+/, '')
      .replace(/^\/api\/v1/, '');
    server.log.push(path);
    if (path === '/health/live') return server.alive ? json(200, { status: 'ok' }) : lost();
    return (server.signIns.shift() ?? session)();
  });
  return server;
};

/** A page: fresh copies of the modules, the api client reporting to the connectivity store. */
const openPage = async () => {
  vi.resetModules();
  const [auth, client, connectivity] = await Promise.all([
    import('./api'),
    import('../../shared/lib/api-client'),
    import('../offline/connectivity'),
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
  return { ...auth, ...client };
};

beforeEach(() => {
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
  vi.unstubAllGlobals();
});

describe('a sign-in that met no answer', () => {
  it('is sent again once the api answers, and signs in on the one tap', async () => {
    const server = serve([lost]);
    const page = await openPage();

    const response = await page.loginRequest('0100046', 'right');

    expect(response.totpRequired).toBe(false);
    expect(page.getAccessToken()).toBe('token-signed-in');
    // One probe, shared with the connectivity store's own.
    expect(server.log).toEqual(['/auth/login', '/health/live', '/auth/login']);
  });

  it('a passkey’s too: its challenge was never spent', async () => {
    const server = serve([lost]);
    const page = await openPage();

    await page.passkeyAuthenticationVerifyRequest({ id: 'k1' });

    expect(page.getAccessToken()).toBe('token-signed-in');
    const verify = '/auth/passkeys/authentication/verify';
    expect(server.log).toEqual([verify, '/health/live', verify]);
  });

  it('a gateway’s page in place of the answer (a deploy) is no answer either', async () => {
    const server = serve([() => new Response('<html>502</html>', { status: 502 })]);
    const page = await openPage();

    await page.loginRequest('0100046', 'right');

    expect(server.log).toEqual(['/auth/login', '/health/live', '/auth/login']);
  });

  it('is not sent again while the api is silent: the page says it cannot be reached', async () => {
    const server = serve([lost], false);
    const page = await openPage();

    const error: unknown = await page.loginRequest('0100046', 'right').catch((e: unknown) => e);

    expect(loginFailure(error, true)).toEqual({ key: 'platform.auth.login.unreachable' });
    expect(server.log.filter((path) => path === '/auth/login')).toHaveLength(1);
    expect(server.log).toContain('/health/live');
  });

  it('is sent again once only', async () => {
    const server = serve([lost, lost]);
    const page = await openPage();

    await expect(page.loginRequest('0100046', 'right')).rejects.toBeInstanceOf(TypeError);

    expect(server.log.filter((path) => path === '/auth/login')).toHaveLength(2);
  });

  it('refused the second time, the refusal is what the person is told', async () => {
    serve([lost, () => refusal(401, 'AUTH_INVALID_CREDENTIALS')]);
    const page = await openPage();

    await expect(page.loginRequest('0100046', 'wrong')).rejects.toMatchObject({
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

      await expect(page.loginRequest('0100046', 'wrong')).rejects.toMatchObject({ code });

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
