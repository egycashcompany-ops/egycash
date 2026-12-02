// The session bootstrap's own token (offline-mode design §3.8, S3a.4 review): a renewal whose
// `GET /auth/me` failed is no session to show, so the bootstrap drops the token it set
// (`bootstrapSession`), and so it does for another account's session at an open (`reconnect.ts`
// `afterBootstrap`, through `dropBootstrapToken`). The sign-in page is open while the bootstrap is
// still out, and its renewal retries for seconds on a weak network: a sign-in made there sets its
// own token first and may still be finishing (its copy read, its passkey offer) when the bootstrap
// answers. That token is never dropped. Node only: the server below is a `fetch` that answers the
// renewal, the identity and the sign-in, and holds `GET /auth/me` while a test wants it held.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const envelope = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const okData = (data: unknown): Response => envelope(200, { success: true, data });
const errData = (status: number, code: string): Response =>
  envelope(status, { success: false, error: { code, message: code } });

interface Server {
  /** Every request, in order. */
  log: string[];
  /** How `GET /auth/me` answers: the account, or a status it fails with. */
  me: { id: string } | number;
  /** Held until released, when set: `GET /auth/me` waits for it. */
  holdMe: Promise<void> | null;
  /** Resolves when `GET /auth/me` has been asked. */
  meAsked: Promise<void>;
}

const serve = (): Server => {
  let asked = (): void => undefined;
  const server: Server = {
    log: [],
    me: { id: 'u1' },
    holdMe: null,
    meAsked: new Promise<void>((resolve) => {
      asked = resolve;
    }),
  };
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input).replace(/^.*\/api\/v1/, '');
    const body =
      typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    server.log.push(path);
    if (path === '/auth/refresh') return okData({ accessToken: 'token-renewed', idleMinutes: 30 });
    if (path === '/auth/me') {
      asked();
      if (server.holdMe !== null) await server.holdMe;
      return typeof server.me === 'number' ? errData(server.me, 'INTERNAL') : okData(server.me);
    }
    if (path === '/auth/login') {
      return okData({
        totpRequired: false,
        accessToken: 'token-signed-in',
        me: { id: String(body.identifier) },
        mustChangePassword: false,
        idleMinutes: 30,
      });
    }
    return errData(404, 'NOT_FOUND');
  });
  return server;
};

/** A page: fresh copies of the modules, so its own token and its own count of sign-ins. */
const openPage = async () => {
  vi.resetModules();
  const [auth, client] = await Promise.all([
    import('./api'),
    import('../../shared/lib/api-client'),
  ]);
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

describe('the bootstrap drops its own token, never a sign-in’s', () => {
  it('a renewal whose `me` failed: no session, and the token it set is dropped', async () => {
    const server = serve();
    server.me = 503;
    const page = await openPage();

    expect(await page.bootstrapSession()).toBeNull();

    expect(server.log).toEqual(['/auth/refresh', '/auth/me']);
    expect(page.getAccessToken()).toBeNull();
  });

  it('a sign-in on the sign-in page while its `me` was out keeps the sign-in’s token', async () => {
    const server = serve();
    server.me = 503;
    let release = (): void => undefined;
    server.holdMe = new Promise<void>((resolve) => {
      release = resolve;
    });
    const page = await openPage();

    const bootstrap = page.bootstrapSession();
    await server.meAsked;
    // The person signs in meanwhile: the token is set, and the sign-in still waits (its passkey
    // offer) when the bootstrap answers.
    await page.loginRequest('u1', 'right');
    expect(page.getAccessToken()).toBe('token-signed-in');
    release();

    expect(await bootstrap).toBeNull();
    expect(page.getAccessToken()).toBe('token-signed-in');
  });

  it('another account’s session at an open: dropped, unless a sign-in has set its own since', async () => {
    serve();
    const resumed = await openPage();
    expect(await resumed.bootstrapSession()).toEqual({ id: 'u1' });
    expect(resumed.getAccessToken()).toBe('token-renewed');
    resumed.dropBootstrapToken();
    expect(resumed.getAccessToken()).toBeNull();

    serve();
    const signingIn = await openPage();
    expect(await signingIn.bootstrapSession()).toEqual({ id: 'u1' });
    await signingIn.loginRequest('u2', 'right');
    signingIn.dropBootstrapToken();
    expect(signingIn.getAccessToken()).toBe('token-signed-in');
  });
});
