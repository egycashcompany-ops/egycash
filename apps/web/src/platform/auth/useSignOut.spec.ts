// The platform's sign-out, for every account (offline-mode design §3.8, S1 item 4).
//
// A deliberate sign-out leaves none of the account's own keys on this browser but the two it keeps
// on purpose (the passkey offer's «not now», an unsaved ATM zone draft) and, even when made without
// the network, no live session on the server. Made offline it leaves the pending sign-out, which is
// completed through the browser's own cookie (a renewal with `presence: false`, then the logout)
// before any bootstrap, which never runs while it is pending; a sign-in that opens a session drops
// it, and a tab whose session such a sign-in replaced leaves none, so a new person's session on a
// shared phone is never the one logged out. Every other tab signs out with the one that did.
//
// The browser below is ONE cookie jar and ONE `localStorage`, shared by every tab, against a server
// that holds the sessions: a refresh leaves with the cookie the jar holds and its answer rotates
// it, a logout revokes the session its token names and clears the cookie, and a sign-in answers
// with a cookie of its own. Its refusals are the api's own (`auth.middleware.ts`,
// `buildAuthContext`): no token is `UNAUTHENTICATED`, an expired one `AUTH_TOKEN_EXPIRED`, and one
// whose session is revoked `AUTH_SESSION_REVOKED`. Node only: the hook is a few lines over
// `endSessionHere`, tested here, and `sign-out-wiring.spec.ts` holds where each surface calls it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const envelope = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const okData = (data: unknown): Response => envelope(200, { success: true, data });
const errData = (status: number, code: string): Response =>
  envelope(status, { success: false, error: { code, message: code } });
const settle = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** `localStorage`, as far as the sign-out uses it. */
const memoryStorage = () => {
  const items = new Map<string, string>();
  /** Every change, as the browser announces it to the other tabs: only a change is announced. */
  const changes: Pick<StorageEvent, 'key' | 'newValue'>[] = [];
  return {
    items,
    changes,
    getItem: (key: string): string | null => items.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      if (items.get(key) !== String(value)) changes.push({ key, newValue: String(value) });
      items.set(key, String(value));
    },
    removeItem: (key: string): void => {
      if (items.has(key)) changes.push({ key, newValue: null });
      items.delete(key);
    },
  };
};

interface ServerSession {
  id: number;
  user: string;
  rotations: number;
  current: string;
  used: Set<string>;
  revoked: string | null;
}

interface Browser {
  /** The refresh cookie the jar holds now. */
  jar: () => string | null;
  sessions: ServerSession[];
  /** Every request the server saw, in order. */
  log: string[];
  /** Open a session now, as a sign-in yesterday did: the jar holds its cookie. */
  signedInAs: (user: string) => ServerSession;
  network: 'up' | 'down';
  /** Milliseconds each path takes to answer. */
  delays: Partial<Record<'refresh' | 'logout' | 'login', number>>;
  /** The logout reaches the server and is done, but its answer never comes back. */
  loseLogoutAnswer: boolean;
  /** The logout is answered with this status instead of being done. */
  logoutStatus: number | null;
  /** The refresh is answered with this status instead of being done (a deploy rolling). */
  refreshStatus: number | null;
  /** Access tokens the server answers `AUTH_TOKEN_EXPIRED`: their fifteen minutes are over. */
  expired: Set<string>;
}

const serveBrowser = (): Browser => {
  let jar: string | null = null;
  const sessions: ServerSession[] = [];
  const log: string[] = [];
  const open = (user: string): ServerSession => {
    const session: ServerSession = {
      id: sessions.length + 1,
      user,
      rotations: 0,
      current: `cookie-${sessions.length + 1}-0`,
      used: new Set(),
      revoked: null,
    };
    sessions.push(session);
    return session;
  };
  const tokenOf = (session: ServerSession): string => `token-${session.id}-${session.rotations}`;
  const signedIn = (session: ServerSession, user: string): Response => {
    jar = session.current; // the Set-Cookie lands with the answer
    return okData({
      totpRequired: false,
      accessToken: tokenOf(session),
      me: { id: user },
      mustChangePassword: false,
      idleMinutes: 30,
    });
  };

  const browser: Browser = {
    jar: () => jar,
    sessions,
    log,
    signedInAs: (user) => {
      const session = open(user);
      jar = session.current;
      return session;
    },
    network: 'up',
    delays: {},
    loseLogoutAnswer: false,
    logoutStatus: null,
    refreshStatus: null,
    expired: new Set(),
  };

  const server = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (browser.network === 'down') throw new TypeError('Failed to fetch');
    const path = String(input).replace(/^.*\/api\/v1/, '');
    const body =
      typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {};

    if (path === '/auth/refresh') {
      const cookie = jar; // the request leaves with the cookie the jar holds now
      log.push(`refresh presence=${String(body.presence)}`);
      await settle(browser.delays.refresh ?? 0);
      if (browser.refreshStatus !== null) return errData(browser.refreshStatus, 'INTERNAL');
      const session = sessions.find((s) => s.current === cookie);
      if (session === undefined) {
        const replayed = sessions.find((s) => cookie !== null && s.used.has(cookie));
        if (replayed === undefined) return errData(401, 'AUTH_TOKEN_INVALID');
        replayed.revoked ??= 'refresh-reuse';
        return errData(401, 'AUTH_SESSION_REVOKED');
      }
      if (session.revoked !== null) return errData(401, 'AUTH_SESSION_REVOKED');
      session.used.add(session.current);
      session.rotations += 1;
      session.current = `cookie-${session.id}-${session.rotations}`;
      jar = session.current;
      return okData({ accessToken: tokenOf(session), idleMinutes: 30 });
    }

    if (path === '/auth/logout') {
      const auth = new Headers(init?.headers).get('Authorization') ?? '';
      const session = sessions.find((s) => auth === `Bearer ${tokenOf(s)}`);
      log.push(`logout ${session === undefined ? 'nobody' : session.user}`);
      await settle(browser.delays.logout ?? 0);
      if (browser.logoutStatus !== null) return errData(browser.logoutStatus, 'INTERNAL');
      if (!auth.startsWith('Bearer ')) return errData(401, 'UNAUTHENTICATED');
      if (browser.expired.has(auth.slice('Bearer '.length))) {
        return errData(401, 'AUTH_TOKEN_EXPIRED');
      }
      if (session === undefined) return errData(401, 'AUTH_TOKEN_INVALID');
      // A revoked session's tokens are denylisted until they expire.
      if (session.revoked !== null) return errData(401, 'AUTH_SESSION_REVOKED');
      session.revoked = 'logout';
      if (browser.loseLogoutAnswer) throw new TypeError('The connection dropped');
      jar = null; // the cookie is cleared with the answer
      return new Response(null, { status: 204 });
    }

    if (path === '/auth/login') {
      const user = String(body.identifier);
      log.push(`login ${user}`);
      await settle(browser.delays.login ?? 0);
      if (body.password !== 'right') return errData(401, 'AUTH_INVALID_CREDENTIALS');
      if (user.startsWith('totp-')) {
        return okData({ totpRequired: true, challengeToken: user, enrollmentRequired: false });
      }
      return signedIn(open(user), user);
    }

    if (path === '/auth/totp/challenge') {
      const user = String(body.challengeToken);
      log.push(`totp ${user}`);
      return signedIn(open(user), user);
    }

    log.push(`${init?.method ?? 'GET'} ${path}`);
    return errData(404, 'NOT_FOUND');
  };
  vi.stubGlobal('fetch', server);
  return browser;
};

type LockCallback = (lock: unknown) => unknown;

/**
 * The Web Locks of one browser, shared by every tab of a test: an exclusive lock granted in the
 * order asked and handed back when its callback settles. A request whose `signal` aborts while it
 * waits leaves the queue.
 */
const fakeLocks = () => {
  const requested: string[] = [];
  const queues = new Map<string, Promise<void>>();
  const request = (
    name: string,
    ...args: [LockCallback] | [{ signal?: AbortSignal }, LockCallback]
  ): Promise<unknown> => {
    const [options, callback] = args.length === 1 ? [{}, args[0]] : args;
    requested.push(name);
    const turn = queues.get(name) ?? Promise.resolve();
    let finish = (): void => undefined;
    queues.set(
      name,
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    return new Promise<unknown>((resolve, reject) => {
      let gaveUp = false;
      options.signal?.addEventListener(
        'abort',
        () => {
          gaveUp = true;
          reject(new DOMException('The lock request was aborted.', 'AbortError'));
        },
        { once: true },
      );
      void turn.then(async () => {
        if (gaveUp) {
          finish();
          return;
        }
        try {
          resolve(await callback({ name, mode: 'exclusive' }));
        } catch (error) {
          reject(error);
        } finally {
          finish();
        }
      });
    });
  };
  return { locks: { request }, requested };
};

/** A tab: fresh copies of the modules (their own token, single flights and turns) in one browser. */
const openTab = async () => {
  vi.resetModules();
  const [pending, signOut, auth, client] = await Promise.all([
    import('./pending-sign-out'),
    import('./useSignOut'),
    import('./api'),
    import('../../shared/lib/api-client'),
  ]);
  return { ...pending, ...signOut, ...auth, ...client };
};

const KEY = 'ecms.pendingSignOut';

let storage: ReturnType<typeof memoryStorage>;

/**
 * A tab that listens: its own `storage` events, which the browser delivers for the writes of every
 * other tab. `deliver` hands it the changes made since the last call (or since `forget`).
 */
const listeningTab = () => {
  let heard = (_event: StorageEvent): void => undefined;
  return {
    storageEvents: {
      addEventListener: (_type: 'storage', listener: (event: StorageEvent) => void): void => {
        heard = listener;
      },
    },
    deliver: (): void => {
      for (const change of storage.changes.splice(0)) heard(change as StorageEvent);
    },
    /** The changes so far were this tab's own: the browser tells it nothing of them. */
    forget: (): void => {
      storage.changes.length = 0;
    },
  };
};

beforeEach(() => {
  storage = memoryStorage();
  vi.stubGlobal('window', { localStorage: storage });
  vi.stubGlobal('navigator', { onLine: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a sign-out forgets the account on this browser', () => {
  it('clears the per-account keys, and the theme, the language, the digits and the branch stay', async () => {
    serveBrowser().signedInAs('u1');
    const tab = await openTab();
    tab.setAccessToken('token-1-0');
    for (const key of [
      'ecms.nav.recent.u1',
      'ecms.passkeyOffer.u1',
      'ecms.offlineOffer.u1',
      'ecms.atmMap.zoneDraft.u1.b1',
      'ecms.session.lastActivityAt',
      'ecms.theme',
      'ecms.locale',
      'ecms.digits',
      'ecms.activeBranch',
      'ecms.nav.recent.u2',
    ]) {
      storage.setItem(key, 'x');
    }

    await tab.endSessionHere('u1', true);

    expect([...storage.items.keys()].sort()).toEqual([
      'ecms.activeBranch',
      // Kept on purpose: an unsaved draft is offered back to its own author only (DM-29).
      'ecms.atmMap.zoneDraft.u1.b1',
      // «الأرقام»: the login screen keeps the last choice, as it keeps the theme and the language.
      'ecms.digits',
      'ecms.locale',
      // Another account's history is not this one's to forget.
      'ecms.nav.recent.u2',
      // Kept on purpose: «not now» holds for thirty days on this browser (ADR-035 decision 5).
      'ecms.passkeyOffer.u1',
      'ecms.theme',
    ]);
  });

  it('names each key after the account, as the screens that write them do', async () => {
    const tab = await openTab();
    expect(tab.accountKeys('u1')).toEqual(['ecms.nav.recent.u1', 'ecms.offlineOffer.u1']);
  });

  it('a passkey offer declined before the sign-out is not offered again at the next sign-in', async () => {
    serveBrowser().signedInAs('u1');
    const tab = await openTab();
    const { passkeyOfferSuppressed, rememberPasskeyOffer } = await import('./passkeys');
    rememberPasskeyOffer('u1', 'declined');

    await tab.endSessionHere('u1', false);

    expect(passkeyOfferSuppressed('u1')).toBe(true);
    // And it still ends after its thirty days, as ever.
    expect(passkeyOfferSuppressed('u1', Date.now() + 31 * 86_400_000)).toBe(false);
  });

  it('forgets them whatever the network does', async () => {
    const browser = serveBrowser();
    browser.signedInAs('u1');
    browser.network = 'down';
    const tab = await openTab();
    storage.setItem('ecms.nav.recent.u1', 'x');
    storage.setItem('ecms.session.lastActivityAt', '1');

    await tab.endSessionHere('u1', true);

    expect(storage.getItem('ecms.nav.recent.u1')).toBeNull();
    expect(storage.getItem('ecms.session.lastActivityAt')).toBeNull();
  });
});

describe('a sign-out online closes the session at once', () => {
  it('logs out, clears the cookie, keeps no token and leaves nothing pending', async () => {
    const browser = serveBrowser();
    const session = browser.signedInAs('u1');
    const tab = await openTab();
    tab.setAccessToken('token-1-0');

    expect(await tab.endSessionHere('u1', true)).toBe('loggedOut');

    expect(browser.log).toEqual(['logout u1']);
    expect(session.revoked).toBe('logout');
    expect(browser.jar()).toBeNull();
    expect(tab.getAccessToken()).toBeNull();
    expect(storage.getItem(KEY)).toBeNull();
  });

  it('from a tab left showing a session closed elsewhere: refused as revoked, and nothing is owed', async () => {
    const browser = serveBrowser();
    const first = browser.signedInAs('u1');
    const stale = await openTab();
    stale.setAccessToken('token-1-0');
    const other = await openTab();
    other.setAccessToken('token-1-0');

    // In the other tab u1 signs out, then u2 signs in: the jar holds u2's cookie.
    expect(await other.endSessionHere('u1', true)).toBe('loggedOut');
    await other.loginRequest('u2', 'right');
    const second = browser.sessions.find((s) => s.user === 'u2');

    // The stale tab, still showing u1, signs out: its token's session is revoked.
    expect(await stale.endSessionHere('u1', true)).toBe('loggedOut');
    expect(storage.getItem(KEY)).toBeNull();
    expect(stale.getAccessToken()).toBeNull();

    // So no page load completes anything, and u2's session is left alone.
    const next = await openTab();
    const signedOutHere = vi.fn();
    next.startPendingSignOut({
      signedOutHere,
      isOnline: () => true,
      subscribe: () => () => undefined,
      storageEvents: null,
    });
    expect(signedOutHere).not.toHaveBeenCalled();
    expect(await next.completePendingSignOut()).toBe('none');
    expect(first.revoked).toBe('logout');
    expect(second?.revoked).toBeNull();
    expect(browser.jar()).toBe(second?.current);
    expect(browser.log).toEqual(['logout u1', 'login u2', 'logout u1']);
  });
});

describe('a sign-out the server cannot hear leaves the pending sign-out', () => {
  it('made in airplane mode: nothing is sent, the sign-out is owed, and it holds nothing personal', async () => {
    const browser = serveBrowser();
    browser.signedInAs('u1');
    const tab = await openTab();
    tab.setAccessToken('token-1-0');

    expect(await tab.endSessionHere('u1', false)).toBe('pending');

    expect(browser.log).toEqual([]);
    expect(tab.getAccessToken()).toBeNull();
    const left = storage.getItem(KEY);
    expect(left).not.toBeNull();
    for (const personal of ['u1', 'token', 'cookie', 'grant']) expect(left).not.toContain(personal);
  });

  it('a logout that met no answer leaves it too', async () => {
    const browser = serveBrowser();
    browser.signedInAs('u1');
    browser.network = 'down';
    const tab = await openTab();
    tab.setAccessToken('token-1-0');

    expect(await tab.endSessionHere('u1', true)).toBe('pending');
    expect(storage.getItem(KEY)).not.toBeNull();
  });

  it('and so does an answer that did not close it (a 503 while a deploy rolls)', async () => {
    const browser = serveBrowser();
    const session = browser.signedInAs('u1');
    browser.logoutStatus = 503;
    const tab = await openTab();
    tab.setAccessToken('token-1-0');

    expect(await tab.endSessionHere('u1', true)).toBe('pending');
    expect(session.revoked).toBeNull();
    expect(storage.getItem(KEY)).not.toBeNull();
  });

  it('and so does an expired token whose refresh got no answer: its 401 stands, the session may be live', async () => {
    vi.useFakeTimers();
    const browser = serveBrowser();
    const session = browser.signedInAs('u1');
    browser.expired.add('token-1-0');
    browser.refreshStatus = 503;
    const tab = await openTab();
    tab.setAccessToken('token-1-0');

    const outcome = tab.endSessionHere('u1', true);
    await vi.runAllTimersAsync();

    expect(await outcome).toBe('pending');
    expect(browser.log[0]).toBe('logout u1');
    expect(browser.log.slice(1).every((entry) => entry === 'refresh presence=false')).toBe(true);
    expect(session.revoked).toBeNull();
    expect(storage.getItem(KEY)).not.toBeNull();
  });

  it('and so does a logout sent with no token at all: nothing was said about any session', async () => {
    const browser = serveBrowser();
    const session = browser.signedInAs('u1');
    const tab = await openTab();

    expect(await tab.endSessionHere('u1', true)).toBe('pending');
    expect(browser.log).toEqual(['logout nobody']);
    expect(session.revoked).toBeNull();
    expect(storage.getItem(KEY)).not.toBeNull();
  });
});

describe('the pending sign-out is completed before the next bootstrap', () => {
  it('at the next open online: a renewal with presence false, then the logout; no session resumed', async () => {
    const browser = serveBrowser();
    const session = browser.signedInAs('u1');
    storage.setItem(KEY, '1');
    const tab = await openTab();
    const signedOutHere = vi.fn();

    tab.startPendingSignOut({
      signedOutHere,
      isOnline: () => true,
      subscribe: () => () => undefined,
    });
    // Before anything is sent: the page starts signed out, so the bootstrap is never enabled.
    expect(signedOutHere).toHaveBeenCalledTimes(1);
    expect(browser.log).toEqual([]);

    // The open completes it by itself: nothing here asks for it. Once closed, it signs the page
    // out once more.
    await vi.waitFor(() => expect(signedOutHere).toHaveBeenCalledTimes(2));

    expect(browser.log).toEqual(['refresh presence=false', 'logout u1']);
    expect(session.revoked).toBe('logout');
    expect(browser.jar()).toBeNull();
    // The renewal's token is not kept by a page that signed out.
    expect(tab.getAccessToken()).toBeNull();
    expect(storage.getItem(KEY)).toBeNull();
  });

  it('the bootstrap does not run while it is pending: no renewal, no identity, no session', async () => {
    const browser = serveBrowser();
    browser.signedInAs('u1');
    storage.setItem(KEY, '1');
    const tab = await openTab();

    expect(await tab.bootstrapSession()).toBeNull();
    expect(browser.log).toEqual([]);
  });

  it('opened offline, the page is signed out at once, so the sign-in page shows', async () => {
    const browser = serveBrowser();
    browser.signedInAs('u1');
    storage.setItem(KEY, '1');
    const tab = await openTab();
    const { store } = await import('../../store');
    const { signedOut } = await import('../../store/authSlice');
    expect(store.getState().auth.status).toBe('unknown');

    tab.startPendingSignOut({
      signedOutHere: () => store.dispatch(signedOut()),
      isOnline: () => false,
      subscribe: () => () => undefined,
    });

    // `signedOut`, not `unknown`: App's bootstrap query (`enabled: status === 'unknown'`) is off,
    // and `RequireAuth` redirects to the sign-in page instead of waiting on a blank screen.
    expect(store.getState().auth.status).toBe('signedOut');
    await settle(0);
    expect(browser.log).toEqual([]);
    expect(storage.getItem(KEY)).not.toBeNull();
  });

  it('runs again on the return to online', async () => {
    const browser = serveBrowser();
    const session = browser.signedInAs('u1');
    storage.setItem(KEY, '1');
    const tab = await openTab();
    let online = false;
    let announce = (): void => undefined;

    tab.startPendingSignOut({
      signedOutHere: () => undefined,
      isOnline: () => online,
      subscribe: (listener) => {
        announce = listener;
        return () => undefined;
      },
    });
    await settle(0);
    expect(browser.log).toEqual([]);

    online = true;
    announce();
    // The return completes it by itself.
    await vi.waitFor(() => expect(storage.getItem(KEY)).toBeNull());
    expect(browser.log).toEqual(['refresh presence=false', 'logout u1']);
    expect(session.revoked).toBe('logout');
  });

  it('only a return to online runs it again: neither a word while online nor going offline', async () => {
    const browser = serveBrowser();
    const session = browser.signedInAs('u1');
    browser.logoutStatus = 503;
    storage.setItem(KEY, '1');
    const tab = await openTab();
    let online = true;
    let announce = (): void => undefined;

    tab.startPendingSignOut({
      signedOutHere: () => undefined,
      isOnline: () => online,
      subscribe: (listener) => {
        announce = listener;
        return () => undefined;
      },
    });
    // The open tries it; a deploy refuses the logout, so it stays owed.
    await vi.waitFor(() => expect(browser.log).toEqual(['refresh presence=false', 'logout u1']));
    await settle(10);
    expect(storage.getItem(KEY)).not.toBeNull();
    browser.logoutStatus = null;

    announce(); // still online: no return
    online = false;
    announce(); // gone offline
    await settle(10);
    expect(browser.log).toHaveLength(2);

    online = true;
    announce();
    await vi.waitFor(() => expect(storage.getItem(KEY)).toBeNull());
    expect(browser.log).toEqual([
      'refresh presence=false',
      'logout u1',
      'refresh presence=false',
      'logout u1',
    ]);
    expect(session.revoked).toBe('logout');
  });

  it('a sign-out in airplane mode, then an online open: no live session, no key of the account but its passkey offer', async () => {
    const browser = serveBrowser();
    const session = browser.signedInAs('u1');
    const before = await openTab();
    before.setAccessToken('token-1-0');
    storage.setItem('ecms.nav.recent.u1', 'x');
    storage.setItem('ecms.passkeyOffer.u1', 'added');
    await before.endSessionHere('u1', false);

    const after = await openTab();
    after.startPendingSignOut({
      signedOutHere: () => undefined,
      isOnline: () => true,
      subscribe: () => () => undefined,
    });
    // The open completes it by itself.
    await vi.waitFor(() => expect(storage.getItem(KEY)).toBeNull());

    expect(session.revoked).toBe('logout');
    // The passkey offer's memory is kept on purpose (ADR-035 decision 5).
    expect([...storage.items.keys()]).toEqual(['ecms.passkeyOffer.u1']);
  });

  it('a renewal refused (the session idle-closed meanwhile) completes it without a logout', async () => {
    const browser = serveBrowser();
    const session = browser.signedInAs('u1');
    session.revoked = 'idle-timeout';
    storage.setItem(KEY, '1');
    const tab = await openTab();

    expect(await tab.completePendingSignOut()).toBe('completed');
    expect(browser.log).toEqual(['refresh presence=false']);
    expect(storage.getItem(KEY)).toBeNull();
  });

  it('with no answer it stays pending, for the next trigger', async () => {
    vi.useFakeTimers();
    const browser = serveBrowser();
    browser.signedInAs('u1');
    browser.network = 'down';
    storage.setItem(KEY, '1');
    const tab = await openTab();

    const outcome = tab.completePendingSignOut();
    await vi.runAllTimersAsync();
    expect(await outcome).toBe('unavailable');
    expect(storage.getItem(KEY)).not.toBeNull();
  });

  it('a logout that met no answer after the renewal keeps it pending, and no token', async () => {
    const browser = serveBrowser();
    const session = browser.signedInAs('u1');
    browser.logoutStatus = 503;
    storage.setItem(KEY, '1');
    const tab = await openTab();

    expect(await tab.completePendingSignOut()).toBe('unavailable');
    expect(session.revoked).toBeNull();
    expect(tab.getAccessToken()).toBeNull();
    expect(storage.getItem(KEY)).not.toBeNull();
  });

  it('is idempotent: a logout done but whose answer was lost is completed by the next refusal', async () => {
    const browser = serveBrowser();
    const session = browser.signedInAs('u1');
    browser.loseLogoutAnswer = true;
    storage.setItem(KEY, '1');
    const tab = await openTab();

    expect(await tab.completePendingSignOut()).toBe('unavailable');
    expect(session.revoked).toBe('logout');
    expect(storage.getItem(KEY)).not.toBeNull();

    browser.loseLogoutAnswer = false;
    expect(await tab.completePendingSignOut()).toBe('completed');
    // The jar's cookie is the session's current one: refused as revoked, never read as reuse, so
    // no second logout and no security alert.
    expect(browser.log).toEqual(['refresh presence=false', 'logout u1', 'refresh presence=false']);
    expect(session.revoked).toBe('logout');
    expect(storage.getItem(KEY)).toBeNull();
  });

  it('signs out a tab still showing the same account once the session is closed', async () => {
    const browser = serveBrowser();
    browser.signedInAs('u1');
    storage.setItem(KEY, '1');
    const tab = await openTab();
    tab.setAccessToken('token-1-0');
    const signedOutHere = vi.fn();
    tab.startPendingSignOut({
      signedOutHere,
      isOnline: () => false,
      subscribe: () => () => undefined,
    });
    signedOutHere.mockClear();

    await tab.completePendingSignOut();
    expect(signedOutHere).toHaveBeenCalledTimes(1);
  });
});

describe('a successful sign-in drops it, so the new person’s session survives', () => {
  it('a colleague signs in on the shared phone: the next return to online logs nobody out', async () => {
    const browser = serveBrowser();
    browser.signedInAs('u1');
    storage.setItem(KEY, '1');
    const tab = await openTab();

    const response = await tab.loginRequest('u2', 'right');
    expect(response.totpRequired).toBe(false);
    expect(storage.getItem(KEY)).toBeNull();

    expect(await tab.completePendingSignOut()).toBe('none');
    const colleague = browser.sessions.find((s) => s.user === 'u2');
    expect(colleague?.revoked).toBeNull();
    expect(browser.jar()).toBe(colleague?.current);
    expect(browser.log).toEqual(['login u2']);
    // Their session renews as ever: it is theirs.
    expect(await tab.renewSession()).toBe('renewed');
  });

  it('a sign-in tapped as the network returns waits for the completion under way', async () => {
    const browser = serveBrowser();
    const first = browser.signedInAs('u1');
    browser.delays = { refresh: 30, logout: 10, login: 5 };
    storage.setItem(KEY, '1');
    const tab = await openTab();

    const completion = tab.completePendingSignOut();
    await settle(1);
    const signIn = tab.loginRequest('u2', 'right');
    await Promise.all([completion, signIn]);

    // One after the other: the renewal's cookie never lands over the colleague's, and the logout
    // never clears theirs.
    expect(browser.log).toEqual(['refresh presence=false', 'logout u1', 'login u2']);
    expect(first.revoked).toBe('logout');
    const colleague = browser.sessions.find((s) => s.user === 'u2');
    expect(colleague?.revoked).toBeNull();
    expect(browser.jar()).toBe(colleague?.current);
    expect(tab.getAccessToken()).toBe(`token-${String(colleague?.id)}-0`);
  });

  it('and so it does from another tab, under the shared lock', async () => {
    const fake = fakeLocks();
    vi.stubGlobal('navigator', { onLine: true, locks: fake.locks });
    const browser = serveBrowser();
    const first = browser.signedInAs('u1');
    browser.delays = { refresh: 30, logout: 10, login: 5 };
    storage.setItem(KEY, '1');
    const completing = await openTab();
    const signingIn = await openTab();

    const completion = completing.completePendingSignOut();
    await settle(1);
    const signIn = signingIn.loginRequest('u2', 'right');
    await Promise.all([completion, signIn]);

    expect(browser.log).toEqual(['refresh presence=false', 'logout u1', 'login u2']);
    expect(first.revoked).toBe('logout');
    const colleague = browser.sessions.find((s) => s.user === 'u2');
    expect(colleague?.revoked).toBeNull();
    expect(browser.jar()).toBe(colleague?.current);
    // The completion's renewal rotated the cookie under the refresh lock, inside its own turn.
    expect(fake.requested).toEqual([
      'ecms-pending-sign-out',
      'ecms-auth-refresh',
      'ecms-pending-sign-out',
    ]);
  });

  it('a completion asked while a sign-in is out waits for it, then finds nothing owed', async () => {
    const browser = serveBrowser();
    browser.signedInAs('u1');
    browser.delays = { login: 30 };
    storage.setItem(KEY, '1');
    const tab = await openTab();

    const signIn = tab.loginRequest('u2', 'right');
    await settle(1);
    // The network «returns» while the colleague's sign-in is on its way.
    const completion = tab.completePendingSignOut();
    await signIn;

    expect(await completion).toBe('none');
    expect(browser.log).toEqual(['login u2']);
    const colleague = browser.sessions.find((s) => s.user === 'u2');
    expect(colleague?.revoked).toBeNull();
    expect(browser.jar()).toBe(colleague?.current);
  });

  it('a sign-in the server refused replaced nothing: the old session is still logged out later', async () => {
    const browser = serveBrowser();
    const first = browser.signedInAs('u1');
    storage.setItem(KEY, '1');
    const tab = await openTab();

    await expect(tab.loginRequest('u2', 'wrong')).rejects.toMatchObject({ status: 401 });
    expect(storage.getItem(KEY)).not.toBeNull();

    expect(await tab.completePendingSignOut()).toBe('completed');
    expect(first.revoked).toBe('logout');
  });

  it('the TOTP step opens no session; the code’s answer does, and drops it', async () => {
    const browser = serveBrowser();
    browser.signedInAs('u1');
    storage.setItem(KEY, '1');
    const tab = await openTab();

    const step = await tab.loginRequest('totp-u3', 'right');
    expect(step.totpRequired).toBe(true);
    expect(storage.getItem(KEY)).not.toBeNull();

    await tab.totpChallengeRequest('totp-u3', '123456');
    expect(storage.getItem(KEY)).toBeNull();
  });

  it.each([
    ['offline', false, ['logout u1', 'login u2']],
    ['online', true, ['logout u1', 'login u2', 'logout u1']],
  ] as const)(
    'a tab that missed the sign-out a colleague signed in after leaves nothing owed (%s): their tab and session stay',
    async (_network, online, log) => {
      const browser = serveBrowser();
      const first = browser.signedInAs('u1');
      // Two tabs opened on u1's session.
      const stale = await openTab();
      stale.setAccessToken('token-1-0');
      const other = await openTab();
      other.setAccessToken('token-1-0');
      const colleague = listeningTab();
      const colleagueSignedOut = vi.fn();
      other.startPendingSignOut({
        signedOutHere: colleagueSignedOut,
        isOnline: () => true,
        subscribe: () => () => undefined,
        storageEvents: colleague.storageEvents,
      });

      // u1 signs out in the other tab, then u2 signs in there. The stale tab missed the word (asleep
      // in the background, say): it still shows u1, and the jar holds u2's cookie.
      expect(await other.endSessionHere('u1', true)).toBe('loggedOut');
      await other.loginRequest('u2', 'right');
      const second = browser.sessions.find((s) => s.user === 'u2');
      colleague.forget();
      expect(stale.holdsLatestSignIn()).toBe(false);
      expect(other.holdsLatestSignIn()).toBe(true);

      // Someone taps sign-out on the stale tab: it signs only itself out.
      expect(await stale.endSessionHere('u1', online)).toBe('loggedOut');
      expect(stale.getAccessToken()).toBeNull();
      expect(storage.getItem(KEY)).toBeNull();
      colleague.deliver();
      expect(colleagueSignedOut).not.toHaveBeenCalled();

      // When the network returns nothing is owed: u2's session is left alone.
      expect(await other.completePendingSignOut()).toBe('none');
      expect(first.revoked).toBe('logout');
      expect(second?.revoked).toBeNull();
      expect(browser.jar()).toBe(second?.current);
      expect(browser.log).toEqual(log);
    },
  );
});

describe('two tabs', () => {
  it('a tab still showing the account signs out as soon as another leaves a sign-out, offline too', async () => {
    let heard = (_event: StorageEvent): void => undefined;
    vi.stubGlobal('window', {
      localStorage: storage,
      addEventListener: (type: string, listener: (event: StorageEvent) => void) => {
        if (type === 'storage') heard = listener;
      },
    });
    serveBrowser().signedInAs('u1');
    const showing = await openTab();
    const signedOutHere = vi.fn();
    showing.startPendingSignOut({
      signedOutHere,
      isOnline: () => false,
      subscribe: () => () => undefined,
    });
    expect(signedOutHere).not.toHaveBeenCalled();

    const signingOut = await openTab();
    await signingOut.endSessionHere('u1', false);
    // The browser tells every other tab of the origin what was written there.
    heard({ key: KEY, newValue: storage.getItem(KEY) } as StorageEvent);
    expect(signedOutHere).toHaveBeenCalledTimes(1);

    // Nothing else it hears signs it out: another key, the mark dropped, or the storage cleared.
    heard({ key: 'ecms.theme', newValue: 'dark' } as StorageEvent);
    heard({ key: KEY, newValue: null } as StorageEvent);
    heard({ key: null, newValue: null } as StorageEvent);
    expect(signedOutHere).toHaveBeenCalledTimes(1);
  });

  it('a sign-out that closed the session at once signs the other tabs out too, and leaves nothing', async () => {
    const browser = serveBrowser();
    browser.signedInAs('u1');
    const showing = await openTab();
    showing.setAccessToken('token-1-0');
    const listening = listeningTab();
    const signedOutHere = vi.fn();
    showing.startPendingSignOut({
      signedOutHere,
      isOnline: () => true,
      subscribe: () => () => undefined,
      storageEvents: listening.storageEvents,
    });
    const signingOut = await openTab();
    signingOut.setAccessToken('token-1-0');

    expect(await signingOut.endSessionHere('u1', true)).toBe('loggedOut');
    expect(browser.log).toEqual(['logout u1']);
    listening.deliver();

    // Signed out, with no token of the closed session: its lists and menu are not left on screen.
    expect(signedOutHere).toHaveBeenCalledTimes(1);
    expect(showing.getAccessToken()).toBeNull();
    // The word leaves nothing behind, and nothing is owed.
    expect([...storage.items.keys()]).toEqual([]);
  });

  it('a tab that signed in, or opened after that sign-in, holds it: its sign-out offline is owed', async () => {
    const browser = serveBrowser();
    const signingIn = await openTab();
    await signingIn.loginRequest('user-2', 'right');
    // Opened since: the bootstrap resumes that sign-in's session.
    const opened = await openTab();

    expect(signingIn.holdsLatestSignIn()).toBe(true);
    expect(opened.holdsLatestSignIn()).toBe(true);
    // The latest sign-in is a random value: no account, token or cookie.
    expect(storage.getItem('ecms.latestSignIn')).toMatch(/^[0-9a-z]+$/);

    expect(await opened.endSessionHere('user-2', false)).toBe('pending');
    expect(storage.getItem(KEY)).not.toBeNull();
    // A sign-out keeps it: a tab opened before that sign-in must never find its own again.
    expect(storage.getItem('ecms.latestSignIn')).not.toBeNull();
    expect(browser.log).toEqual(['login user-2']);
  });

  it('complete it once between them', async () => {
    const fake = fakeLocks();
    vi.stubGlobal('navigator', { onLine: true, locks: fake.locks });
    const browser = serveBrowser();
    const session = browser.signedInAs('u1');
    browser.delays = { refresh: 10 };
    storage.setItem(KEY, '1');
    const one = await openTab();
    const two = await openTab();

    const outcomes = await Promise.all([
      one.completePendingSignOut(),
      two.completePendingSignOut(),
    ]);

    expect(outcomes.sort()).toEqual(['completed', 'none']);
    expect(browser.log).toEqual(['refresh presence=false', 'logout u1']);
    expect(session.revoked).toBe('logout');
  });

  it('a tab asked twice shares its one completion', async () => {
    const browser = serveBrowser();
    browser.signedInAs('u1');
    browser.delays = { refresh: 10 };
    storage.setItem(KEY, '1');
    const tab = await openTab();

    const [a, b] = await Promise.all([tab.completePendingSignOut(), tab.completePendingSignOut()]);
    expect([a, b]).toEqual(['completed', 'completed']);
    expect(browser.log).toEqual(['refresh presence=false', 'logout u1']);
  });
});

describe('where a sign-out the person asked for lands', () => {
  it.each([
    ['/login?reason=idle', '/login'],
    ['/portal/login?reason=idle', '/portal/login'],
    ['/applicant-portal/login?reason=idle', '/applicant-portal/login'],
    ['/login', '/login'],
    ['/login?reason=idle&next=%2Fhr', '/login?next=%2Fhr'],
    ['/login?reason=other', '/login?reason=other'],
  ])('%s → %s', async (path, landing) => {
    const tab = await openTab();
    expect(tab.withoutIdleReason(path)).toBe(landing);
  });
});

describe('the offline copy (S3a.4): with none on the phone, the sign-out is the one above', () => {
  // This browser has no IndexedDB, so it holds no copy: the wipe and its question never come in.
  it('online: the logout and nothing else, never a question, no wipe report', async () => {
    const browser = serveBrowser();
    browser.signedInAs('u1');
    const tab = await openTab();
    tab.setAccessToken('token-1-0');
    const confirm = vi.fn(async () => true);

    expect(await tab.endSessionAndCopy('u1', confirm, () => true)).toBe('loggedOut');

    expect(confirm).not.toHaveBeenCalled();
    expect(browser.log).toEqual(['logout u1']);
    expect(storage.items.has('ecms.offlineWipeReport')).toBe(false);
    expect(storage.items.has(KEY)).toBe(false);
  });

  it('not online: the pending sign-out, never a question, no wipe report', async () => {
    const browser = serveBrowser();
    browser.signedInAs('u1');
    const tab = await openTab();
    tab.setAccessToken('token-1-0');
    const confirm = vi.fn(async () => false);

    expect(await tab.endSessionAndCopy('u1', confirm, () => false)).toBe('pending');

    expect(confirm).not.toHaveBeenCalled();
    expect(browser.log).toEqual([]);
    expect(storage.items.get(KEY)).toBe('1');
    expect(storage.items.has('ecms.offlineWipeReport')).toBe(false);
  });

  it('a cancelled account switch logs the new session out, as a sign-out the person asks for', async () => {
    const browser = serveBrowser();
    browser.signedInAs('u2');
    const tab = await openTab();
    tab.setAccessToken('token-1-0');

    expect(await tab.cancelAccountSwitch('u2')).toBe('loggedOut');

    expect(browser.log).toEqual(['logout u2']);
    expect(browser.sessions[0]?.revoked).toBe('logout');
  });
});

describe('the question, while it is open (§3.8; the inactivity guard counts on beneath it, §3.4)', () => {
  type Open = { question: unknown; answer: (answer: boolean) => void } | null;

  it('tells its caller as it opens, and as it closes before the answer is given back', async () => {
    const tab = await openTab();
    const events: string[] = [];
    const seen: { open: Open } = { open: null };
    const asked = tab.askQuestion(
      { variant: 'unsent', unsent: 2 },
      (open) => {
        events.push(open === null ? 'hidden' : 'shown');
        seen.open = open;
      },
      (dismiss) => events.push(dismiss === null ? 'closed' : 'open'),
    );

    expect(events).toEqual(['shown', 'open']);
    expect(seen.open?.question).toEqual({ variant: 'unsent', unsent: 2 });
    seen.open?.answer(true);
    // Before the sign-out goes on: a caller that let its countdown run stops it first.
    expect(events).toEqual(['shown', 'open', 'hidden', 'closed']);
    expect(await asked).toBe(true);
  });

  it('taken down unanswered, it is a cancel; answered once, a later answer changes nothing', async () => {
    const tab = await openTab();
    const seen: { open: Open; dismiss: (() => void) | null; told: number } = {
      open: null,
      dismiss: null,
      told: 0,
    };
    const asked = tab.askQuestion(
      { variant: 'offline' },
      (open) => {
        seen.open = open;
      },
      (dismiss) => {
        seen.dismiss = dismiss;
        seen.told += 1;
      },
    );
    const dismiss = seen.dismiss;
    const answer = seen.open?.answer;
    expect(dismiss).not.toBeNull();

    dismiss?.();
    expect(seen.open).toBeNull();
    expect(seen.dismiss).toBeNull();
    // The person's tap a moment late, and the dismissal again: neither is an answer now.
    answer?.(true);
    dismiss?.();

    expect(await asked).toBe(false);
    expect(seen.told).toBe(2);
  });

  it('with no caller listening (the Topbar), it is the question and its answer alone', async () => {
    const tab = await openTab();
    const seen: { open: Open } = { open: null };
    const asked = tab.askQuestion({ variant: 'offline' }, (open) => {
      seen.open = open;
    });
    seen.open?.answer(false);
    expect(await asked).toBe(false);
    expect(seen.open).toBeNull();
  });
});
