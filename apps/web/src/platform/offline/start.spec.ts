// The offline start-up (offline-mode design §3.1, §6): each S3a.3 trigger calls its module, with
// injected fakes (another tab's message, the clock rules at boot and on `visibilitychange`, the key
// dropped as the status leaves `signedIn` or `offline`, the open copy's watcher for as long as the
// status is `offline`, the chunk warm once online and controlled); and each S3a.4 trigger
// (`persist()` at launch with a copy, the persister, the reconnect sequence on the return to
// `online` and after each move to `signedIn`, the prefetch every 15 minutes while online, visible
// and signed in, and the whole copy wiped more than 7 days past its expiry); each S4 trigger (the
// send runner registered as the reconnect sequence's queue, the runner on a sign-in and on the page
// back in view with a session, the queue read again at each move of the status and at another
// tab's word); nothing acts without a copy; and, read as source, main.tsx calls `startOffline()`
// once, after `startConnectivity()`.
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { IDBFactory } from 'fake-indexeddb';
import { type MeDto } from '@ecms/contracts';
import { configureStore } from '@reduxjs/toolkit';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authSlice, copyLocked, copyUnlocked, signedIn, signedOut } from '../../store/authSlice';
import { type ClockVerdict } from './clock';
import { kekFromPrf, type Bytes } from './copy-crypto';
import { readHeader, readRecord, recordKeys, type CopyHeader } from './copy-store';
import { checkClock } from './offline-lock';
import { PREFETCH_EVERY_MS } from './prefetch';
import { FakeStorage } from './test-fakes';
import { WIPE_REPORT_KEY, wipeDeviceCopy } from './wipe';
import { makeCopy } from './copy';
import { type OfflineChannel, type OfflineMessage } from './offline-lock';
import { persistMe } from './persist';
import { startOffline, type ServiceWorkerHost, type StartOfflineEnv } from './start';

const NOW = Date.parse('2026-12-15T10:00:00.000Z');
const HOUR = 3_600_000;
const BUILD = '/assets/index-NEW.js';

const ME = {
  id: 'user-1',
  email: null,
  username: 'person',
  mustChangePassword: false,
  name: { firstName: { ar: 'أ', en: 'A' }, lastName: { ar: 'ب', en: 'B' } },
  locale: 'ar',
  navLayout: 'launchpad',
  theme: 'system',
  branchId: null,
  branchIds: [],
  employeeId: 'emp-1',
  permissions: {},
  isPrivileged: false,
  flags: {},
  totpEnabled: false,
  external: null,
  offlineEnabled: true,
} satisfies MeDto;

const HEADER = { chunksBuild: '/assets/index-OLD.js' } as CopyHeader;

/** Let every promise the start-up chained settle. */
const settle = async (): Promise<void> => {
  for (let round = 0; round < 10; round += 1) await Promise.resolve();
};

/** A channel to the other tabs: what this page listens with, and a way to deliver to it. */
const fakeChannel = () => {
  const handlers = new Set<(message: OfflineMessage) => void>();
  const channel: OfflineChannel = {
    post: vi.fn(),
    listen: (handler) => {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
    close: vi.fn(),
  };
  return {
    channel,
    deliver: (message: OfflineMessage) => {
      for (const handler of handlers) handler(message);
    },
    listeners: () => handlers.size,
  };
};

/** `navigator.serviceWorker`: no controller until one takes the page. */
const fakeWorker = (controlled: boolean) => {
  const target = new EventTarget();
  const worker = Object.assign(target, { controller: controlled ? {} : null }) as EventTarget &
    ServiceWorkerHost & { controller: unknown };
  return {
    worker,
    takeControl: () => {
      worker.controller = {};
      target.dispatchEvent(new Event('controllerchange'));
    },
  };
};

/** Every trigger's module as a spy, and the page's own announcers and state. */
const started = (change: Partial<StartOfflineEnv> = {}) => {
  const store = configureStore({ reducer: { auth: authSlice.reducer } });
  const document = new EventTarget();
  const channel = fakeChannel();
  const stopWatching = vi.fn();
  const stopPersisting = vi.fn();
  const stopListening = vi.fn();
  const spies = {
    onMessage: vi.fn(async (_message: OfflineMessage) => true),
    checkClock: vi.fn(
      async (_trigger: 'boot' | 'visibility'): Promise<ClockVerdict | null> => null,
    ),
    dropKey: vi.fn(),
    watch: vi.fn(() => stopWatching),
    warm: vi.fn(async () => 'warmed'),
    requestPersist: vi.fn(async () => true),
    persist: vi.fn(() => stopPersisting),
    prefetch: vi.fn(async () => undefined),
    reconnect: vi.fn(async () => undefined),
    listenAnswers: vi.fn(() => stopListening),
    wipeExpired: vi.fn(async () => undefined),
  };
  const env: StartOfflineEnv = {
    store,
    document,
    visible: () => true,
    channel: channel.channel,
    ...spies,
    readHeader: async () => HEADER,
    build: BUILD,
    isOnline: () => true,
    onConnectivity: () => () => undefined,
    serviceWorker: fakeWorker(true).worker,
    ...change,
  };
  const stop = startOffline(env);
  stops.push(stop);
  return {
    env,
    ...spies,
    stopWatching,
    stopPersisting,
    stopListening,
    stop,
    store,
    channel,
    visibilityChanges: () => document.dispatchEvent(new Event('visibilitychange')),
  };
};

const stops: Array<() => void> = [];

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
});

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('startOffline', () => {
  it('starts once per page', () => {
    const first = started();
    const again = startOffline({ ...first.env, checkClock: vi.fn(async () => null) });
    expect(again).toBe(first.stop);
    expect(first.channel.listeners()).toBe(1);
    expect(first.checkClock).toHaveBeenCalledTimes(1);
  });

  it("hands another tab's word to the lock: a lock, a wipe", async () => {
    const page = started();
    page.channel.deliver({ kind: 'lock' });
    page.channel.deliver({ kind: 'wipe' });
    expect(page.onMessage.mock.calls).toEqual([[{ kind: 'lock' }], [{ kind: 'wipe' }]]);
    page.stop();
    expect(page.channel.listeners()).toBe(0);
  });

  it('runs the clock rules at boot and on every `visibilitychange`', () => {
    const page = started();
    expect(page.checkClock.mock.calls).toEqual([['boot']]);
    page.visibilityChanges();
    page.visibilityChanges();
    expect(page.checkClock.mock.calls).toEqual([['boot'], ['visibility'], ['visibility']]);
    page.stop();
    page.visibilityChanges();
    expect(page.checkClock).toHaveBeenCalledTimes(3);
  });

  it('drops the copy key whenever the status leaves `signedIn` or `offline`, and only then', () => {
    const page = started();
    const { store } = page;
    const drops = (): number => page.dropKey.mock.calls.length;
    store.dispatch(copyLocked());
    store.dispatch(copyUnlocked(ME));
    expect(drops()).toBe(0);
    store.dispatch(copyLocked());
    expect(drops()).toBe(1);
    store.dispatch(copyUnlocked(ME));
    store.dispatch(signedIn(ME));
    expect(drops()).toBe(1);
    store.dispatch(signedIn(ME));
    expect(drops()).toBe(1);
    store.dispatch(signedOut());
    expect(drops()).toBe(2);
    store.dispatch(copyLocked());
    store.dispatch(signedOut());
    expect(drops()).toBe(2);
  });

  it('watches the open copy for as long as the status is `offline`, whatever the route', () => {
    const page = started();
    const { store } = page;
    const watching = (): number =>
      page.watch.mock.calls.length - page.stopWatching.mock.calls.length;
    expect(page.watch).not.toHaveBeenCalled();
    store.dispatch(copyLocked());
    expect(page.watch).not.toHaveBeenCalled();
    // Unlocked: one watcher, kept while the status stays `offline`, on any route (none is asked).
    store.dispatch(copyUnlocked(ME));
    expect(page.watch).toHaveBeenCalledTimes(1);
    expect(watching()).toBe(1);
    store.dispatch(copyUnlocked(ME));
    expect(page.watch).toHaveBeenCalledTimes(1);
    // Locked: stopped. Unlocked again: a fresh one. A session back: stopped.
    store.dispatch(copyLocked());
    expect(watching()).toBe(0);
    store.dispatch(copyUnlocked(ME));
    expect(page.watch).toHaveBeenCalledTimes(2);
    expect(watching()).toBe(1);
    store.dispatch(signedIn(ME));
    expect(watching()).toBe(0);
    // Signed in or out, nothing is watched.
    store.dispatch(signedOut());
    expect(page.watch).toHaveBeenCalledTimes(2);
  });

  it('stops the watcher with the start-up', () => {
    const page = started();
    page.store.dispatch(copyLocked());
    page.store.dispatch(copyUnlocked(ME));
    page.stop();
    expect(page.stopWatching).toHaveBeenCalledTimes(1);
    page.store.dispatch(copyLocked());
    page.store.dispatch(copyUnlocked(ME));
    expect(page.watch).toHaveBeenCalledTimes(1);
  });

  it('works without a channel to other tabs', () => {
    const page = started({ channel: null });
    expect(page.checkClock).toHaveBeenCalledWith('boot');
  });
});

describe('the chunk warm', () => {
  it('runs on a load whose build differs from the copy’s, online and controlled', async () => {
    const page = started();
    await settle();
    expect(page.warm).toHaveBeenCalledTimes(1);
  });

  it('waits for the page to be online', async () => {
    const page = started({ isOnline: () => false });
    await settle();
    expect(page.warm).not.toHaveBeenCalled();
  });

  it('starts once connectivity returns to `online`', async () => {
    let online = false;
    const listeners = new Set<() => void>();
    const page = started({
      isOnline: () => online,
      onConnectivity: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    });
    await settle();
    expect(page.warm).not.toHaveBeenCalled();
    // The warm's own wait, beside the reconnect's trigger (S3a.4), which listens for good.
    const waiting = listeners.size;
    online = true;
    for (const listener of [...listeners]) listener();
    await settle();
    expect(page.warm).toHaveBeenCalledTimes(1);
    expect(listeners.size).toBe(waiting - 1);
  });

  it('waits for the service worker to control the page', async () => {
    const worker = fakeWorker(false);
    const page = started({ serviceWorker: worker.worker });
    await settle();
    expect(page.warm).not.toHaveBeenCalled();
    worker.takeControl();
    await settle();
    expect(page.warm).toHaveBeenCalledTimes(1);
  });

  it('does nothing where there is no service worker, no copy, or the build is the one recorded', async () => {
    const cases: Array<Partial<StartOfflineEnv>> = [
      { serviceWorker: null },
      { readHeader: async () => null },
      { readHeader: async () => ({ ...HEADER, chunksBuild: BUILD }) },
      { readHeader: async () => Promise.reject(new Error('no IndexedDB here')) },
      { build: '' },
    ];
    for (const change of cases) {
      const page = started(change);
      await settle();
      expect(page.warm).not.toHaveBeenCalled();
      page.stop();
    }
  });

  it('stops waiting once the start-up is stopped', async () => {
    const worker = fakeWorker(false);
    const page = started({ serviceWorker: worker.worker });
    await settle();
    page.stop();
    worker.takeControl();
    await settle();
    expect(page.warm).not.toHaveBeenCalled();
  });
});

describe('the S3a.4 triggers', () => {
  /** A page whose connectivity a test moves. */
  const withConnectivity = (online: boolean) => {
    const state = { online };
    const listeners = new Set<() => void>();
    return {
      change: {
        isOnline: () => state.online,
        onConnectivity: (listener: () => void) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      } satisfies Partial<StartOfflineEnv>,
      move: (next: boolean) => {
        state.online = next;
        for (const listener of [...listeners]) listener();
      },
    };
  };

  it('asks for persistent storage at each launch, on a phone holding a copy only', async () => {
    const enrolled = started();
    await settle();
    expect(enrolled.requestPersist).toHaveBeenCalledTimes(1);
    enrolled.stop();

    for (const readHeader of [
      async () => null,
      async () => Promise.reject(new Error('no IndexedDB here')),
    ]) {
      const bare = started({ readHeader });
      await settle();
      expect(bare.requestPersist).not.toHaveBeenCalled();
      bare.stop();
    }
  });

  it('starts the persister and hears the other tabs’ answers, until stopped', () => {
    const page = started();
    expect(page.persist).toHaveBeenCalledTimes(1);
    expect(page.listenAnswers).toHaveBeenCalledTimes(1);
    page.stop();
    expect(page.stopPersisting).toHaveBeenCalledTimes(1);
    expect(page.stopListening).toHaveBeenCalledTimes(1);
  });

  it('runs the reconnect sequence on each return to `online`, and only then', () => {
    const network = withConnectivity(false);
    const page = started(network.change);
    expect(page.reconnect).not.toHaveBeenCalled();
    network.move(false);
    expect(page.reconnect).not.toHaveBeenCalled();
    network.move(true);
    expect(page.reconnect).toHaveBeenCalledTimes(1);
    network.move(true);
    expect(page.reconnect).toHaveBeenCalledTimes(1);
    network.move(false);
    network.move(true);
    expect(page.reconnect).toHaveBeenCalledTimes(2);
    page.stop();
    network.move(false);
    network.move(true);
    expect(page.reconnect).toHaveBeenCalledTimes(2);
  });

  it('runs it after each move to `signedIn`: a bootstrap, a sign-in, a session back', () => {
    const page = started();
    const { store } = page;
    store.dispatch(signedIn(ME));
    expect(page.reconnect).toHaveBeenCalledTimes(1);
    store.dispatch(signedIn(ME));
    expect(page.reconnect).toHaveBeenCalledTimes(1);
    store.dispatch(signedOut());
    store.dispatch(copyLocked());
    store.dispatch(copyUnlocked(ME));
    expect(page.reconnect).toHaveBeenCalledTimes(1);
    store.dispatch(signedIn(ME));
    expect(page.reconnect).toHaveBeenCalledTimes(2);
  });

  it('prefetches every 15 minutes while online, visible and signed in', () => {
    vi.useFakeTimers();
    let visible = true;
    const network = withConnectivity(true);
    const page = started({ ...network.change, visible: () => visible });
    vi.advanceTimersByTime(PREFETCH_EVERY_MS);
    // Not signed in: nothing.
    expect(page.prefetch).not.toHaveBeenCalled();
    page.store.dispatch(signedIn(ME));
    vi.advanceTimersByTime(PREFETCH_EVERY_MS - 1);
    expect(page.prefetch).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(page.prefetch).toHaveBeenCalledTimes(1);
    visible = false;
    vi.advanceTimersByTime(PREFETCH_EVERY_MS);
    expect(page.prefetch).toHaveBeenCalledTimes(1);
    visible = true;
    network.move(false);
    vi.advanceTimersByTime(PREFETCH_EVERY_MS);
    expect(page.prefetch).toHaveBeenCalledTimes(1);
    network.move(true);
    vi.advanceTimersByTime(PREFETCH_EVERY_MS);
    expect(page.prefetch).toHaveBeenCalledTimes(2);
    page.stop();
    vi.advanceTimersByTime(PREFETCH_EVERY_MS);
    expect(page.prefetch).toHaveBeenCalledTimes(2);
  });

  it('wipes the whole copy when the clock rules find it more than 7 days past expiry, and only then', async () => {
    for (const verdict of ['open', 'clock', 'expired', null] as const) {
      const page = started({ checkClock: vi.fn(async () => verdict) });
      await settle();
      expect(page.wipeExpired).not.toHaveBeenCalled();
      page.stop();
    }
    const page = started({ checkClock: vi.fn(async () => 'wipe' as const) });
    await settle();
    expect(page.wipeExpired).toHaveBeenCalledTimes(1);
    page.visibilityChanges();
    await settle();
    expect(page.wipeExpired).toHaveBeenCalledTimes(2);
  });
});

describe('the S4 triggers: the send runner', () => {
  const s4 = () => {
    const spies = {
      runQueue: vi.fn(async () => undefined),
      registerRunQueue: vi.fn((_run: () => Promise<void>) => undefined),
      refreshQueue: vi.fn(async () => undefined),
      stopListeningQueue: vi.fn(),
    };
    const listenQueue = vi.fn(() => spies.stopListeningQueue);
    return { spies, listenQueue, change: { ...spies, listenQueue } };
  };

  it('registers the runner as the reconnect sequence’s queue, which runs it', async () => {
    const { spies, change } = s4();
    started(change);
    expect(spies.registerRunQueue).toHaveBeenCalledTimes(1);
    const registered = spies.registerRunQueue.mock.calls[0]?.[0];
    expect(spies.runQueue).not.toHaveBeenCalled();
    await registered?.();
    expect(spies.runQueue).toHaveBeenCalledTimes(1);
  });

  it('sends on a sign-in, and on the page back in view with a session; never without one', () => {
    let visible = true;
    const { spies, change } = s4();
    const page = started({ ...change, visible: () => visible });
    // Signed out, or the copy open: no session, nothing sent.
    page.visibilityChanges();
    page.store.dispatch(copyLocked());
    page.store.dispatch(copyUnlocked(ME));
    page.visibilityChanges();
    expect(spies.runQueue).not.toHaveBeenCalled();

    page.store.dispatch(signedIn(ME));
    expect(spies.runQueue).toHaveBeenCalledTimes(1);
    page.visibilityChanges();
    expect(spies.runQueue).toHaveBeenCalledTimes(2);
    // Going out of view sends nothing.
    visible = false;
    page.visibilityChanges();
    expect(spies.runQueue).toHaveBeenCalledTimes(2);
  });

  it('reads the queue again at each move of the status, and hears the other tabs, until stopped', () => {
    const { spies, listenQueue, change } = s4();
    const page = started(change);
    expect(listenQueue).toHaveBeenCalledTimes(1);
    page.store.dispatch(copyLocked());
    page.store.dispatch(copyUnlocked(ME));
    page.store.dispatch(signedIn(ME));
    expect(spies.refreshQueue).toHaveBeenCalledTimes(3);
    page.stop();
    expect(spies.stopListeningQueue).toHaveBeenCalledTimes(1);
    page.store.dispatch(signedOut());
    page.visibilityChanges();
    expect(spies.refreshQueue).toHaveBeenCalledTimes(3);
    expect(spies.runQueue).toHaveBeenCalledTimes(1);
  });
});

describe('the clock rules at boot, with the copy’s own modules', () => {
  /** The start-up with every trigger faked but the clock rules, which are `offline-lock.ts`'s own. */
  const storage = new FakeStorage();
  const startWithTheClockRules = (change: Partial<StartOfflineEnv> = {}): void => {
    stops.push(
      startOffline({
        store: configureStore({ reducer: { auth: authSlice.reducer } }),
        document: new EventTarget(),
        channel: null,
        onMessage: async () => false,
        dropKey: () => undefined,
        readHeader: async () => null,
        build: BUILD,
        isOnline: () => false,
        onConnectivity: () => () => undefined,
        serviceWorker: null,
        warm: async () => undefined,
        requestPersist: async () => false,
        persist: () => () => undefined,
        prefetch: async () => undefined,
        reconnect: async () => undefined,
        listenAnswers: () => () => undefined,
        wipeExpired: () =>
          wipeDeviceCopy(
            { report: true },
            { storage: () => storage, broadcast: () => undefined, wait: async () => undefined },
          ),
        ...change,
      }),
    );
  };

  const enrolHere = async (): Promise<void> => {
    const salt: Bytes = crypto.getRandomValues(new Uint8Array(32));
    await makeCopy({
      grant: {
        grantId: '65f0c0ffee0000000000abcd',
        checkSecret: 'c2VjcmV0LXNlY3JldC1zZWNyZXQtc2VjcmV0LXNlY3I',
        serverTime: new Date(NOW).toISOString(),
        expiresAt: new Date(NOW + 72 * HOUR).toISOString(),
      },
      userId: ME.id,
      rpId: 'ecms.example.com',
      boundCredentialId: 'Ym91bmQ',
      prfSalt: salt,
      kek: await kekFromPrf(crypto.getRandomValues(new Uint8Array(32)), salt),
      idleMinutes: 30,
      deviceNow: NOW,
    });
    expect(await persistMe(ME)).toBe(true);
  };

  it('wipes the whole copy opened more than 7 days after its expiry, leaving its report', async () => {
    await enrolHere();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW + 72 * HOUR + 8 * 24 * HOUR);
    startWithTheClockRules({ checkClock: (trigger) => checkClock(trigger) });
    await vi.waitFor(async () =>
      expect((await indexedDB.databases()).map((database) => database.name)).toEqual([]),
    );
    expect(JSON.parse(storage.getItem(WIPE_REPORT_KEY) ?? 'null')).toEqual({
      grantId: '65f0c0ffee0000000000abcd',
      checkSecret: 'c2VjcmV0LXNlY3JldC1zZWNyZXQtc2VjcmV0LXNlY3I',
    });
  });

  it('expires a copy opened after its 72 hours: its reads are deleted', async () => {
    const salt: Bytes = crypto.getRandomValues(new Uint8Array(32));
    await makeCopy({
      grant: {
        grantId: '65f0c0ffee0000000000abcd',
        checkSecret: 'c2VjcmV0LXNlY3JldC1zZWNyZXQtc2VjcmV0LXNlY3I',
        serverTime: new Date(NOW).toISOString(),
        expiresAt: new Date(NOW + 72 * HOUR).toISOString(),
      },
      userId: ME.id,
      rpId: 'ecms.example.com',
      boundCredentialId: 'Ym91bmQ',
      prfSalt: salt,
      kek: await kekFromPrf(crypto.getRandomValues(new Uint8Array(32)), salt),
      idleMinutes: 30,
      deviceNow: NOW,
    });
    expect(await persistMe(ME)).toBe(true);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW + 73 * HOUR);
    startWithTheClockRules();
    await vi.waitFor(async () => expect((await readHeader())?.expired).toBe(true));
    await vi.waitFor(async () => expect(await readRecord(recordKeys.me)).toBeNull());
  });

  it('leaves a phone without a copy without one', async () => {
    startWithTheClockRules();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect((await indexedDB.databases()).map((database) => database.name)).toEqual([]);
  });
});

describe('main.tsx', () => {
  const MAIN = fileURLToPath(new URL('../../main.tsx', import.meta.url));

  /** Every call of `name` in main.tsx: whether it is a statement of its own, and where. */
  const callsOf = (source: ts.SourceFile, name: string) => {
    const found: Array<{ at: number; topLevel: boolean }> = [];
    const visit = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === name
      ) {
        const statement = node.parent;
        found.push({
          at: node.getStart(source),
          topLevel: ts.isExpressionStatement(statement) && statement.parent === source,
        });
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
  };

  it('calls startOffline() once, at the top level, after startConnectivity()', () => {
    const source = ts.createSourceFile(
      'main.tsx',
      readFileSync(MAIN, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    const offline = callsOf(source, 'startOffline');
    const connectivity = callsOf(source, 'startConnectivity');
    expect(offline).toHaveLength(1);
    expect(connectivity).toHaveLength(1);
    expect(offline[0]?.topLevel).toBe(true);
    expect(connectivity[0]?.topLevel).toBe(true);
    expect(offline[0]?.at ?? 0).toBeGreaterThan(connectivity[0]?.at ?? Infinity);
  });
});
