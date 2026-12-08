// When the copy locks, and how (offline-mode design §3.4, §3.9, §6): idle on `header.idleMinutes`,
// 5 minutes hidden, `lockNow`, the 72 hours, the clock, and the broadcast that locks another tab;
// the saves registered with `onBeforeLock` run before the status changes and before the cache is
// cleared, and one that hangs past 2 s does not hold the lock; the lock drops the key and clears
// the cache of the copy's data; and a page with a session is never locked.
//
// IndexedDB is `fake-indexeddb`, a fresh factory per test; the passkey is `test-fakes.ts`'s; the
// channel between tabs is Node's own `BroadcastChannel`.
import 'fake-indexeddb/auto';
import { createHash } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import { type MeDto } from '@ecms/contracts';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, hashKey } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authSlice, copyLocked, signedIn, signedOut } from '../../store/authSlice';
import { ACTIVITY_EVENTS } from '../auth/idle-session';
import { CLOCK_CHECK_EVERY_MS } from './clock';
import { type Bytes } from './copy-crypto';
import { listRecordKeys, readHeader, readRecord, recordKeys, type CopyHeader } from './copy-store';
import { dropCopyKey, heldCopyKey, makeCopy, unlockCopy } from './copy';
import {
  HIDDEN_LOCK_MS,
  LOCK_SAVE_TIMEOUT_MS,
  checkClock,
  lockCopy,
  lockNow,
  offlineMessageOf,
  onBeforeLock,
  onOfflineMessage,
  openOfflineChannel,
  watchOfflineLock,
  type LockEnv,
  type LockReason,
  type OfflineChannel,
  type OfflineMessage,
  type WatchEnv,
} from './offline-lock';
import { persistMe, writeQueryRecordNow } from './persist';
import { enrolmentKek } from './prf';
import { fakeCredentialsGet, fakePasskeyCredential } from './test-fakes';

const NOW = Date.parse('2026-12-15T10:00:00.000Z');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const RP_ID = 'ecms.example.com';
const BOUND = 'Ym91bmQtY3JlZGVudGlhbA';
const APPS_KEY = ['me', 'applications'];

const ME: MeDto = {
  id: 'user-1',
  email: 'person@example.com',
  username: 'person',
  mustChangePassword: false,
  name: { firstName: { ar: 'أ', en: 'A' }, lastName: { ar: 'ب', en: 'B' } },
  locale: 'ar',
  navLayout: 'launchpad',
  theme: 'system',
  branchId: 'branch-1',
  branchIds: [],
  employeeId: 'emp-1',
  permissions: {},
  isPrivileged: false,
  flags: {},
  totpEnabled: false,
  external: null,
  offlineEnabled: true,
};

const PRF: Bytes = crypto.getRandomValues(new Uint8Array(32));

const passkey = (): ReturnType<typeof fakeCredentialsGet> => {
  const credentials = fakeCredentialsGet();
  credentials.answer(
    fakePasskeyCredential({
      id: BOUND,
      userHandle: new Uint8Array(createHash('sha256').update(`ecms-passkey-user:${ME.id}`).digest())
        .buffer,
      prfFirst: PRF.slice().buffer,
    }),
  );
  return credentials;
};

const makeStore = () => configureStore({ reducer: { auth: authSlice.reducer } });
type TabStore = ReturnType<typeof makeStore>;

/** One tab: its own session store and cache, and what it broadcast. */
interface Tab {
  store: TabStore;
  client: QueryClient;
  sent: OfflineMessage[];
  env: Partial<LockEnv>;
}

let clock: number;

const tab = (): Tab => {
  const store = makeStore();
  const client = new QueryClient();
  const sent: OfflineMessage[] = [];
  return {
    store,
    client,
    sent,
    env: { client, store, now: () => clock, broadcast: (m) => sent.push(m) },
  };
};

const statusOf = (at: Tab): string => at.store.getState().auth.status;
const cached = (at: Tab): number => at.client.getQueryCache().getAll().length;

/** Enrol this phone, and write `me` and the sidebar's applications into the copy. */
const enrol = async (): Promise<CopyHeader> => {
  const { boundCredentialId, prfSalt, kek } = await enrolmentKek(
    { userId: ME.id, rpId: RP_ID },
    passkey().get,
  );
  const header = await makeCopy({
    grant: {
      grantId: '65f0c0ffee0000000000abcd',
      checkSecret: 'c2VjcmV0LXNlY3JldC1zZWNyZXQtc2VjcmV0LXNlY3I',
      serverTime: new Date(NOW).toISOString(),
      expiresAt: new Date(NOW + 72 * HOUR).toISOString(),
    },
    userId: ME.id,
    rpId: RP_ID,
    boundCredentialId,
    prfSalt,
    kek,
    idleMinutes: 30,
    deviceNow: NOW,
  });
  await persistMe(ME);
  const online = new QueryClient();
  online.setQueryData(APPS_KEY, [{ id: 'hr' }]);
  await writeQueryRecordNow(online, hashKey(APPS_KEY), ME, NOW);
  return header;
};

/** Unlock the copy in `at`: the tap, the key, hydration, `offline`. */
const unlock = async (at: Tab, header: CopyHeader): Promise<void> => {
  at.store.dispatch(copyLocked());
  const opened = await unlockCopy(header, passkey().get, {
    client: at.client,
    store: at.store,
    now: () => clock,
  });
  expect(opened.outcome).toBe('opened');
  expect(statusOf(at)).toBe('offline');
};

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  clock = NOW + HOUR;
});

afterEach(() => {
  dropCopyKey();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// ── The lock ────────────────────────────────────────────────────────────────────────────────────

describe('the lock', () => {
  it('drops the key, clears the cache of the copy’s data, locks, and tells the other tabs', async () => {
    const here = tab();
    await unlock(here, await enrol());
    expect(cached(here)).toBeGreaterThan(0);
    expect(heldCopyKey()).not.toBeNull();

    expect(await lockNow(here.env)).toBe(true);
    expect(here.store.getState().auth).toEqual({ status: 'locked', me: null });
    expect(heldCopyKey()).toBeNull();
    expect(cached(here)).toBe(0);
    expect(here.sent).toEqual([{ kind: 'lock' }]);
    // Locking keeps the copy: everything stored stays, and the high water was raised.
    expect(await readRecord(recordKeys.me)).not.toBeNull();
    expect(await listRecordKeys('query:')).toHaveLength(1);
    expect((await readHeader())?.highWaterDeviceAt).toBe(clock);
  });

  it('runs the saves first, while the copy is still open, then the status, the key and the cache', async () => {
    const here = tab();
    await unlock(here, await enrol());
    const seen: Array<{ status: string; cached: number; key: boolean }> = [];
    const order: string[] = [];
    const unregister = onBeforeLock(async () => {
      seen.push({ status: statusOf(here), cached: cached(here), key: heldCopyKey() !== null });
      order.push('save');
    });
    here.env.broadcast = (message) => {
      order.push(`broadcast:${statusOf(here)}:${cached(here)}`);
      here.sent.push(message);
    };
    try {
      await lockCopy('idle', here.env);
    } finally {
      unregister();
    }
    expect(seen).toEqual([{ status: 'offline', cached: 1, key: true }]);
    expect(order).toEqual(['save', 'broadcast:locked:0']);
  });

  it('does not wait more than 2 s for a save that hangs, nor fail for one that throws', async () => {
    const here = tab();
    await unlock(here, await enrol());
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const hung = onBeforeLock(() => new Promise<void>(() => undefined));
    const broken = onBeforeLock(async () => {
      throw new Error('the draft did not save');
    });
    try {
      const locking = lockCopy('hidden', here.env);
      await vi.advanceTimersByTimeAsync(LOCK_SAVE_TIMEOUT_MS - 1);
      expect(statusOf(here)).toBe('offline');
      await vi.advanceTimersByTimeAsync(1);
      expect(await locking).toBe(true);
      expect(statusOf(here)).toBe('locked');
      expect(cached(here)).toBe(0);
    } finally {
      hung();
      broken();
    }
  });

  it('runs no save that was unregistered', async () => {
    const here = tab();
    await unlock(here, await enrol());
    const save = vi.fn(async () => undefined);
    onBeforeLock(save)();
    await lockCopy('lockNow', here.env);
    expect(save).not.toHaveBeenCalled();
  });

  it('never locks a page with a session, nor touches its key or its cache', async () => {
    const here = tab();
    await unlock(here, await enrol());
    here.store.dispatch(signedIn(ME));
    expect(await lockCopy('lockNow', here.env)).toBe(false);
    expect(statusOf(here)).toBe('signedIn');
    expect(heldCopyKey()).not.toBeNull();
    expect(cached(here)).toBeGreaterThan(0);
    expect(here.sent).toEqual([]);
  });

  it('does not lock a page whose session came back while the saves ran', async () => {
    const here = tab();
    await unlock(here, await enrol());
    const unregister = onBeforeLock(async () => {
      here.store.dispatch(signedIn(ME));
    });
    try {
      expect(await lockCopy('idle', here.env)).toBe(false);
    } finally {
      unregister();
    }
    expect(statusOf(here)).toBe('signedIn');
    expect(here.sent).toEqual([]);
  });

  it('shares one lock between the triggers that fire together', async () => {
    const here = tab();
    await unlock(here, await enrol());
    const first = lockCopy('idle', here.env);
    expect(lockNow(here.env)).toBe(first);
    await first;
    expect(here.sent).toEqual([{ kind: 'lock' }]);
  });

  it('signed out, or never unlocked, there is nothing to lock', async () => {
    const here = tab();
    here.store.dispatch(signedOut());
    expect(await lockCopy('clock', here.env)).toBe(false);
    expect(here.sent).toEqual([]);
  });
});

// ── Another tab ─────────────────────────────────────────────────────────────────────────────────

describe('another tab', () => {
  const channels: OfflineChannel[] = [];
  const channel = (): OfflineChannel => {
    const opened = openOfflineChannel('ecms-offline-test');
    if (opened === null) throw new Error('No BroadcastChannel');
    channels.push(opened);
    return opened;
  };

  afterEach(() => {
    for (const opened of channels.splice(0)) opened.close();
  });

  it('locks when one tab’s lock is broadcast, and does not broadcast it again', async () => {
    const header = await enrol();
    const first = tab();
    const second = tab();
    await unlock(second, header);
    const firstChannel = channel();
    const secondChannel = channel();
    const heard: OfflineMessage[] = [];
    secondChannel.listen((message) => heard.push(message));
    // The first tab is unlocked too; the key holder is one per page, so the second's stands in.
    first.store.dispatch(copyLocked());
    first.env.broadcast = (message) => firstChannel.post(message);
    await lockCopy('lockNow', first.env);
    await vi.waitFor(() => expect(heard).toEqual([{ kind: 'lock' }]));

    expect(await onOfflineMessage(heard[0] as OfflineMessage, second.env)).toBe(true);
    expect(second.store.getState().auth).toEqual({ status: 'locked', me: null });
    expect(cached(second)).toBe(0);
    expect(heldCopyKey()).toBeNull();
    expect(second.sent).toEqual([]);
  });

  it('a wipe drops the key even in a tab with a session, and locks a tab showing the copy', async () => {
    const header = await enrol();
    const signedInTab = tab();
    await unlock(signedInTab, header);
    signedInTab.store.dispatch(signedIn(ME));
    expect(await onOfflineMessage({ kind: 'wipe' }, signedInTab.env)).toBe(false);
    expect(heldCopyKey()).toBeNull();
    expect(statusOf(signedInTab)).toBe('signedIn');

    const offlineTab = tab();
    await unlock(offlineTab, header);
    expect(await onOfflineMessage({ kind: 'wipe' }, offlineTab.env)).toBe(true);
    expect(statusOf(offlineTab)).toBe('locked');
    expect(cached(offlineTab)).toBe(0);
  });

  it('hears only its own messages', () => {
    expect(offlineMessageOf({ kind: 'lock' })).toEqual({ kind: 'lock' });
    expect(offlineMessageOf({ kind: 'wipe', extra: 'x' })).toEqual({ kind: 'wipe' });
    for (const other of [null, 'lock', { kind: 'unlock' }, { type: 'lock' }, 7]) {
      expect(offlineMessageOf(other)).toBeNull();
    }
  });
});

// ── The clock rules ─────────────────────────────────────────────────────────────────────────────

describe('the clock rules', () => {
  it('at the 72 hours: locks, then deletes the reads, keeping the wraps and the queue', async () => {
    const here = tab();
    const header = await enrol();
    await unlock(here, header);
    clock = NOW + 72 * HOUR;
    expect(await checkClock('tick', here.env)).toBe('expired');
    expect(statusOf(here)).toBe('locked');
    expect(heldCopyKey()).toBeNull();
    expect(cached(here)).toBe(0);
    const after = await readHeader();
    expect(after?.expired).toBe(true);
    expect(after?.wrappedPrivateKey).toEqual(header.wrappedPrivateKey);
    expect(await readRecord(recordKeys.me)).toBeNull();
    expect(await listRecordKeys('query:')).toEqual([]);
    expect(here.sent).toEqual([{ kind: 'lock' }]);
  });

  it('on a suspect clock: locks, and deletes nothing', async () => {
    const here = tab();
    await unlock(here, await enrol());
    clock = NOW - 6 * MINUTE;
    expect(await checkClock('visibility', here.env)).toBe('clock');
    expect(statusOf(here)).toBe('locked');
    expect(heldCopyKey()).toBeNull();
    expect((await readHeader())?.expired).toBe(false);
    expect(await readRecord(recordKeys.me)).not.toBeNull();
  });

  it('expires a copy at boot, signed out, without locking anything', async () => {
    await enrol();
    const here = tab();
    clock = NOW + 73 * HOUR;
    expect(await checkClock('boot', here.env)).toBe('expired');
    expect(statusOf(here)).toBe('unknown');
    expect((await readHeader())?.expired).toBe(true);
    expect(await readRecord(recordKeys.me)).toBeNull();
  });

  it('while the rules pass, raises the high water on a tick and on `visibilitychange`, not at boot', async () => {
    await enrol();
    const here = tab();
    clock = NOW + 2 * HOUR;
    expect(await checkClock('boot', here.env)).toBe('open');
    expect((await readHeader())?.highWaterDeviceAt).toBe(NOW);
    expect(await checkClock('visibility', here.env)).toBe('open');
    expect((await readHeader())?.highWaterDeviceAt).toBe(clock);
    clock = NOW + 3 * HOUR;
    expect(await checkClock('tick', here.env)).toBe('open');
    expect((await readHeader())?.highWaterDeviceAt).toBe(clock);
    // A clock read back within the 5 minutes lowers nothing.
    clock -= 2 * MINUTE;
    await checkClock('tick', here.env);
    expect((await readHeader())?.highWaterDeviceAt).toBe(clock + 2 * MINUTE);
  });

  it('finds nothing to do without a copy', async () => {
    expect(await checkClock('boot', tab().env)).toBeNull();
  });
});

// ── The watcher while unlocked ──────────────────────────────────────────────────────────────────

describe('the watcher (run by start.ts while offline)', () => {
  /** A window and a document to announce on, and the watcher's record of what it did. */
  /** `fromHeader`: the window is read from the copy's own header, as the app's watcher reads it. */
  const watched = (change: Partial<WatchEnv> = {}, fromHeader = false) => {
    const windowTarget = new EventTarget();
    const documentTarget = Object.assign(new EventTarget(), {
      visibilityState: 'visible' as DocumentVisibilityState,
    });
    let lastActivity = 0;
    const locks: LockReason[] = [];
    const clockChecks = vi.fn(async () => undefined);
    const stop = watchOfflineLock({
      window: windowTarget,
      document: documentTarget,
      activity: {
        read: () => lastActivity,
        mark: (at) => {
          lastActivity = at;
        },
      },
      now: () => Date.now(),
      lock: async (reason) => {
        locks.push(reason);
      },
      checkClock: clockChecks,
      ...(fromHeader ? {} : { idleMinutes: async () => 30 }),
      ...change,
    });
    const setVisibility = (state: DocumentVisibilityState): void => {
      documentTarget.visibilityState = state;
      documentTarget.dispatchEvent(new Event('visibilitychange'));
    };
    return {
      stop,
      locks,
      clockChecks,
      setVisibility,
      act: (type: string = ACTIVITY_EVENTS[0]) => windowTarget.dispatchEvent(new Event(type)),
      lastActivity: () => lastActivity,
    };
  };

  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
    vi.setSystemTime(NOW);
  });

  it('locks after `header.idleMinutes` with no activity, counted on the shared record', async () => {
    const watcher = watched();
    expect(watcher.lastActivity()).toBe(NOW);
    await vi.advanceTimersByTimeAsync(30 * MINUTE - 10_000);
    expect(watcher.locks).toEqual([]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(watcher.locks).toEqual(['idle']);
    watcher.stop();
  });

  it("reads the window from the copy's header", async () => {
    vi.useRealTimers();
    await enrol();
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
    vi.setSystemTime(NOW);
    const watcher = watched({}, true);
    // fake-indexeddb answers on `setImmediate`, which stays real: let the header read land.
    for (let tick = 0; tick < 50; tick += 1) await new Promise((resolve) => setImmediate(resolve));
    await vi.advanceTimersByTimeAsync(29 * MINUTE);
    expect(watcher.locks).toEqual([]);
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(watcher.locks).toEqual(['idle']);
    watcher.stop();
  });

  it('activity puts the lock off, written to the shared record at most every 5 s', async () => {
    const watcher = watched();
    await vi.advanceTimersByTimeAsync(20 * MINUTE);
    watcher.act('pointerdown');
    expect(watcher.lastActivity()).toBe(NOW + 20 * MINUTE);
    await vi.advanceTimersByTimeAsync(1_000);
    watcher.act('keydown');
    expect(watcher.lastActivity()).toBe(NOW + 20 * MINUTE);
    await vi.advanceTimersByTimeAsync(20 * MINUTE);
    expect(watcher.locks).toEqual([]);
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    expect(watcher.locks).toEqual(['idle']);
    watcher.stop();
  });

  it('locks after 5 minutes hidden, and not after 4', async () => {
    const short = watched({ idleMinutes: async () => 600 });
    short.setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(4 * MINUTE);
    short.setVisibility('visible');
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect(short.locks).toEqual([]);
    short.stop();

    const long = watched({ idleMinutes: async () => 600 });
    long.setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(HIDDEN_LOCK_MS);
    expect(long.locks).toEqual(['hidden']);
    long.stop();
  });

  it('locks as the page comes back into view after 5 minutes hidden, before anything is read', async () => {
    // A hidden page's timers may not run at all (a phone app in the background).
    const watcher = watched({ idleMinutes: async () => 600 });
    watcher.setVisibility('hidden');
    vi.setSystemTime(NOW + HIDDEN_LOCK_MS + MINUTE);
    watcher.setVisibility('visible');
    expect(watcher.locks).toEqual(['hidden']);
    watcher.stop();
  });

  it('runs the clock rules every 60 s', async () => {
    const watcher = watched();
    await vi.advanceTimersByTimeAsync(3 * MINUTE);
    expect(watcher.clockChecks).toHaveBeenCalledTimes(3);
    watcher.stop();
  });

  it('locks at once when the copy is gone', async () => {
    const watcher = watched({ idleMinutes: async () => null });
    await vi.advanceTimersByTimeAsync(0);
    expect(watcher.locks).toEqual(['noCopy']);
    watcher.stop();
  });

  it('locks when its window cannot be read, rather than stay open for as long as it is in view', async () => {
    const watcher = watched({
      idleMinutes: () =>
        Promise.reject(new DOMException('The transaction was aborted.', 'AbortError')),
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(watcher.locks).toEqual(['unreadable']);
    watcher.stop();
  });

  it('locks when the clock rules cannot be run', async () => {
    const watcher = watched({
      checkClock: () =>
        Promise.reject(new DOMException('The transaction was aborted.', 'AbortError')),
    });
    await vi.advanceTimersByTimeAsync(CLOCK_CHECK_EVERY_MS - 1_000);
    expect(watcher.locks).toEqual([]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(watcher.locks).toEqual(['unreadable']);
    watcher.stop();
  });

  it('does nothing once stopped', async () => {
    const watcher = watched();
    watcher.stop();
    await vi.advanceTimersByTimeAsync(2 * HOUR);
    expect(watcher.locks).toEqual([]);
    expect(watcher.clockChecks).not.toHaveBeenCalled();
  });
});
