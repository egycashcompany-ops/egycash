// Reconnect, revocation and wipe (offline-mode design §3.8, §6 `reconnect.spec.ts`): the decision
// table of steps 0–4, on a real copy (`fake-indexeddb`), with the server's answers, the refresh and
// the queue as fakes. Among them:
//   · no wipe is ever decided from a refresh code: an inactivity close and a stolen-cookie check
//     (`refresh-reuse`) keep the copy and its queue (§8 Q1);
//   · a revoked grant is wiped before any unlock, and so is every grant once the switch is off;
//   · `permissionsChanged` deletes the reads and keeps the queue, and a renew whose reply was lost
//     is read as one at the next answer;
//   · after a sign-in, a pending wipe report only checks, never logs out; and nothing is resumed
//     while a sign-out is still owed;
//   · a null bootstrap with a copy: `locked` not online, the check otherwise; the bootstrap drops
//     its own token, and a sign-in's made meanwhile on the sign-in page is never dropped;
//   · runs, answers and refusals are ordered by this tab's own count, never the phone's clock;
//   · two tabs reconnecting at once make one check and one renew;
//   · with no copy, every path is unchanged.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { type MeDto, type OfflineCheck, type OfflineGrantStatusDto } from '@ecms/contracts';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, hashKey } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authSlice, copyLocked, copyUnlocked, signedIn, signedOut } from '../../store/authSlice';
import { dropCopyKey, expireCopy, heldCopyKey, makeCopy, unwrapKey } from './copy';
import { kekFromPrf, sealRecord, type Bytes } from './copy-crypto';
import {
  deleteRecords,
  listRecordKeys,
  readHeader,
  readRecord,
  recordKeys,
  updateHeader,
  writeRecord,
  type CopyHeader,
  type RecordKey,
} from './copy-store';
import { persistMe, writeQueryRecordNow } from './persist';
import {
  createReconnect,
  type AnswerChannel,
  type AnswerMessage,
  type Reconnect,
  type ReconnectEnv,
} from './reconnect';
import { FakeLocks, FakeStorage } from './test-fakes';
import { WIPE_REPORT_KEY, hasWipeReport, sendWipeReport, wipeDeviceCopy } from './wipe';

const NOW = Date.parse('2026-12-15T10:00:00.000Z');
const HOUR = 3_600_000;
const GRANT = '65f0c0ffee0000000000abcd';
const SECRET = 'c2VjcmV0LXNlY3JldC1zZWNyZXQtc2VjcmV0LXNlY3I';
const APPS_KEY = ['me', 'applications'];
const QUEUED = recordKeys.queue('0b6f9e2a-3c4d-4e5f-8a9b-0c1d2e3f4a5b');
const DRAFT = recordKeys.draft('attendanceRegularization');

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
const OTHER: MeDto = { ...ME, id: 'user-2', username: 'colleague', employeeId: 'emp-2' };

const answer = (change: Partial<OfflineGrantStatusDto> = {}): OfflineGrantStatusDto => ({
  action: 'keep',
  reason: null,
  serverTime: new Date(NOW + HOUR).toISOString(),
  expiresAt: new Date(NOW + 70 * HOUR).toISOString(),
  expired: false,
  permissionsChanged: false,
  ...change,
});
const WIPE = answer({ action: 'wipe', reason: 'closed', expiresAt: null });

let storage: FakeStorage;
let posted: Array<{ kind: string }>;
let kek: CryptoKey;

/** Enrol this phone and fill its copy: `me`, one query record, one queued form and a draft. */
const enrol = async (userId = ME.id): Promise<CopyHeader> => {
  const salt: Bytes = crypto.getRandomValues(new Uint8Array(32));
  kek = await kekFromPrf(crypto.getRandomValues(new Uint8Array(32)), salt);
  const header = await makeCopy({
    grant: {
      grantId: GRANT,
      checkSecret: SECRET,
      serverTime: new Date(NOW).toISOString(),
      expiresAt: new Date(NOW + 72 * HOUR).toISOString(),
    },
    userId,
    rpId: 'ecms.example.com',
    boundCredentialId: 'Ym91bmQ',
    prfSalt: salt,
    kek,
    idleMinutes: 30,
    deviceNow: NOW,
  });
  if (userId === ME.id) {
    expect(await persistMe(ME)).toBe(true);
    const online = new QueryClient();
    online.setQueryData(APPS_KEY, [{ id: 'hr' }]);
    expect(await writeQueryRecordNow(online, hashKey(APPS_KEY), ME, NOW)).toBe(true);
  }
  for (const key of [QUEUED, DRAFT]) {
    await writeRecord(
      key,
      await sealRecord(header.publicKeyJwk, { grantId: GRANT, recordKey: key }, 1, { at: key }),
    );
  }
  return header;
};

const records = async (): Promise<RecordKey[]> =>
  [
    ...((await readRecord(recordKeys.me)) === null ? [] : [recordKeys.me]),
    ...(await listRecordKeys('query:')),
    ...(await listRecordKeys('queue:')),
    ...(await listRecordKeys('draft:')),
  ].sort();

const READS_AND_QUEUE = [recordKeys.me, recordKeys.query(hashKey(APPS_KEY)), QUEUED, DRAFT].sort();
const QUEUE_ONLY = [QUEUED, DRAFT].sort();

/** The other tabs of one browser: what each posts reaches every other. */
const channelHub = () => {
  const tabs: Array<Set<(message: AnswerMessage) => void>> = [];
  return (): AnswerChannel => {
    const mine = new Set<(message: AnswerMessage) => void>();
    tabs.push(mine);
    return {
      post: (message) => {
        for (const tab of tabs) if (tab !== mine) for (const handler of tab) handler(message);
      },
      listen: (handler) => {
        mine.add(handler);
        return () => mine.delete(handler);
      },
    };
  };
};

/** One tab: its session store, cache and sequence, over the browser's shared locks and channel. */
const openTab = (
  shared: { locks: FakeLocks; channel: () => AnswerChannel } = {
    locks: new FakeLocks(),
    channel: channelHub(),
  },
  change: Partial<ReconnectEnv> = {},
) => {
  const store = configureStore({ reducer: { auth: authSlice.reducer } });
  const client = new QueryClient();
  const log: string[] = [];
  let online = true;
  let pendingSignOut = false;
  const channel = shared.channel();
  // The server and the queue, as spies; what reaches them is logged in order, whatever they answer.
  const spies = {
    refresh: vi.fn(async (): Promise<'renewed' | 'signedOut' | 'unavailable'> => 'signedOut'),
    fetchMe: vi.fn(async (): Promise<MeDto> => ME),
    check: vi.fn(async (_body: OfflineCheck): Promise<OfflineGrantStatusDto> => answer()),
    renew: vi.fn(async (): Promise<OfflineGrantStatusDto> => answer()),
    runQueue: vi.fn(async () => undefined),
    prefetch: vi.fn(async () => undefined),
    markRealtimeStale: vi.fn(),
    dropToken: vi.fn(),
    dropBootstrapToken: vi.fn(),
  };
  const logged = {
    refresh: () => {
      log.push('refresh');
      return spies.refresh();
    },
    fetchMe: () => {
      log.push('me');
      return spies.fetchMe();
    },
    check: (body: OfflineCheck) => {
      log.push(body.wiped === true ? 'report' : 'check');
      return spies.check(body);
    },
    renew: () => {
      log.push('renew');
      return spies.renew();
    },
    // The queue is sent while these records are in the copy.
    runQueue: async () => {
      log.push(`queue:${(await records()).join(',')}`);
      return spies.runQueue();
    },
    prefetch: () => {
      log.push('prefetch');
      return spies.prefetch();
    },
    markRealtimeStale: () => {
      log.push('realtime');
      spies.markRealtimeStale();
    },
    dropToken: spies.dropToken,
    dropBootstrapToken: spies.dropBootstrapToken,
    // The sheet's account switch: confirmed, the app's own wipe with its report sent at once.
    confirmSwitch: async () => {
      log.push('switch');
      return wipeDeviceCopy({ report: true, sendReport: true }, wipeEnv);
    },
    cancelSwitch: async (userId: string) => {
      log.push(`cancel:${userId}`);
    },
  };
  const wipeEnv = {
    client,
    storage: () => storage,
    broadcast: (message: { kind: string }) => posted.push(message),
    wait: async () => undefined,
    check: logged.check,
  };
  const env: ReconnectEnv = {
    store,
    client,
    locks: shared.locks,
    channel: () => channel,
    isOnline: () => online,
    now: Date.now,
    readHeader,
    updateHeader,
    expireCopy,
    deleteReads: async () => {
      await deleteRecords([recordKeys.me, ...(await listRecordKeys('query:'))]);
    },
    holdsKey: () => heldCopyKey() !== null,
    dropKey: dropCopyKey,
    hasPendingSignOut: () => pendingSignOut,
    idleMinutes: () => 45,
    persistMe,
    wipe: (options) => wipeDeviceCopy(options, wipeEnv),
    sendReport: () => sendWipeReport(wipeEnv),
    hasReport: () => hasWipeReport(wipeEnv),
    ...logged,
    ...change,
  };
  const reconnect: Reconnect = createReconnect(env);
  const stop = reconnect.listen();
  stops.push(stop);
  return {
    reconnect,
    store,
    client,
    log,
    ...spies,
    status: () => store.getState().auth.status,
    goOffline: () => {
      online = false;
    },
    owesSignOut: () => {
      pendingSignOut = true;
    },
  };
};

const stops: Array<() => void> = [];

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  storage = new FakeStorage();
  posted = [];
});

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  dropCopyKey();
  vi.unstubAllGlobals();
});

describe('step 0: a wipe the phone made itself is reported first', () => {
  const leaveReport = (): void =>
    storage.setItem(WIPE_REPORT_KEY, JSON.stringify({ grantId: GRANT, checkSecret: SECRET }));

  it('after a sign-in, a pending wipe report only checks, never logs out', async () => {
    leaveReport();
    const tab = openTab();
    tab.store.dispatch(signedIn(OTHER));

    expect(await tab.reconnect.run()).toBe('noCopy');

    // One check, `wiped: true`, and nothing else reaches the server: no logout, no refresh.
    expect(tab.log).toEqual(['report']);
    expect(tab.check).toHaveBeenCalledWith({ grantId: GRANT, checkSecret: SECRET, wiped: true });
    expect(storage.getItem(WIPE_REPORT_KEY)).toBeNull();
    expect(tab.status()).toBe('signedIn');
  });

  it('comes before every other contact of the sequence', async () => {
    await enrol();
    leaveReport();
    const tab = openTab();
    tab.store.dispatch(copyLocked());
    await tab.reconnect.run();
    expect(tab.log.slice(0, 3)).toEqual(['report', 'refresh', 'check']);
  });

  it('at an open, the bootstrap waits for it while online, and not at all otherwise', async () => {
    const quiet = openTab();
    expect(quiet.reconnect.stepZeroSettled()).toBe(true);

    leaveReport();
    const offline = openTab();
    offline.goOffline();
    expect(offline.reconnect.stepZeroSettled()).toBe(true);
    expect(offline.log).toEqual([]);

    const online = openTab();
    expect(online.reconnect.stepZeroSettled()).toBe(false);
    await online.reconnect.stepZeroAtOpen();
    expect(online.reconnect.stepZeroSettled()).toBe(true);
    expect(online.log).toEqual(['report']);
  });

  it('a report that got no answer stays for the next trigger, and the open goes on', async () => {
    leaveReport();
    const tab = openTab();
    tab.check.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await tab.reconnect.stepZeroAtOpen();
    expect(tab.reconnect.stepZeroSettled()).toBe(true);
    expect(storage.getItem(WIPE_REPORT_KEY)).not.toBeNull();
  });
});

describe('step 1: the refresh, and no wipe from a refresh code', () => {
  it('an inactivity close keeps the copy: the open copy stays, with the sheet', async () => {
    await enrol();
    const tab = openTab();
    tab.store.dispatch(copyLocked());
    await unwrapKey(kek);
    tab.store.dispatch(copyUnlocked(ME));
    // The session closed for inactivity: the refresh is refused.
    tab.refresh.mockResolvedValueOnce('signedOut');

    expect(await tab.reconnect.run()).toBe('keep');

    expect(tab.log).toEqual(['refresh', 'check']);
    expect(tab.status()).toBe('offline');
    expect(tab.reconnect.sheet.get()).toBe(true);
    expect(await records()).toEqual(READS_AND_QUEUE);
    expect(heldCopyKey()).not.toBeNull();
  });

  it('refresh-reuse (a reply lost on a weak network) keeps the copy and the queue', async () => {
    await enrol();
    const tab = openTab();
    tab.store.dispatch(copyLocked());
    // The rotated cookie's reply was lost: the next refresh is answered as reuse, a refusal.
    tab.refresh.mockResolvedValueOnce('signedOut');

    expect(await tab.reconnect.run()).toBe('keep');

    // The sign-in page, the copy kept.
    expect(tab.status()).toBe('signedOut');
    expect(await records()).toEqual(READS_AND_QUEUE);
    expect(await readHeader()).not.toBeNull();
  });

  it('renewed: `me`, `signedIn`, then the renew and 3d', async () => {
    await enrol();
    const tab = openTab();
    tab.store.dispatch(copyLocked());
    tab.refresh.mockResolvedValueOnce('renewed');

    expect(await tab.reconnect.run()).toBe('keep');

    expect(tab.log).toEqual([
      'refresh',
      'me',
      'renew',
      'realtime',
      `queue:${READS_AND_QUEUE.join(',')}`,
      'prefetch',
    ]);
    expect(tab.store.getState().auth).toEqual({ status: 'signedIn', me: ME });
    // The answer re-anchors the clock, and the renew stores the window the refresh answered.
    expect(await readHeader()).toMatchObject({
      lastContactServerAt: NOW + HOUR,
      expiresAt: NOW + 70 * HOUR,
      idleMinutes: 45,
      expired: false,
    });
  });

  it('a session of another account in the jar is an account switch, never a resume', async () => {
    const header = await enrol();
    const tab = openTab();
    tab.store.dispatch(copyLocked());
    tab.refresh.mockResolvedValueOnce('renewed');
    tab.fetchMe.mockResolvedValueOnce(OTHER);

    expect(await tab.reconnect.run()).toBe('accountSwitch');

    expect(tab.status()).toBe('signedOut');
    expect(tab.dropToken).toHaveBeenCalled();
    expect(tab.renew).not.toHaveBeenCalled();
    expect(await readHeader()).toEqual(header);
  });

  it('no answer: the open copy stays as it is; a locked copy goes to the check', async () => {
    await enrol();
    const open = openTab();
    open.store.dispatch(copyLocked());
    open.store.dispatch(copyUnlocked(ME));
    open.refresh.mockResolvedValueOnce('unavailable');
    expect(await open.reconnect.run()).toBe('unavailable');
    expect(open.log).toEqual(['refresh']);
    expect(open.status()).toBe('offline');

    const locked = openTab();
    locked.store.dispatch(copyLocked());
    locked.refresh.mockResolvedValueOnce('unavailable');
    expect(await locked.reconnect.run()).toBe('keep');
    expect(locked.log).toEqual(['refresh', 'check']);
    expect(locked.status()).toBe('signedOut');
  });

  it('nothing is resumed while a sign-out is still owed: no refresh, only the check', async () => {
    await enrol('user-9');
    const tab = openTab();
    tab.store.dispatch(copyLocked());
    tab.owesSignOut();
    await tab.reconnect.run();
    expect(tab.refresh).not.toHaveBeenCalled();
    expect(tab.log).toEqual(['check']);
    expect(tab.status()).toBe('signedOut');
  });

  it('not online: nothing is contacted', async () => {
    await enrol();
    const tab = openTab();
    tab.store.dispatch(copyLocked());
    tab.goOffline();
    expect(await tab.reconnect.run()).toBe('notOnline');
    expect(tab.log).toEqual([]);
    expect(tab.status()).toBe('locked');
  });
});

describe('step 2: the grant check', () => {
  it('a revoked grant is wiped before any unlock', async () => {
    await enrol();
    const tab = openTab();
    tab.store.dispatch(copyLocked());
    tab.check.mockResolvedValueOnce(WIPE);

    expect(await tab.reconnect.run()).toBe('wipe');

    expect(await readHeader()).toBeNull();
    expect((await indexedDB.databases()).map((database) => database.name)).toEqual([]);
    expect(tab.reconnect.notice.get()).toEqual({ reason: 'closed' });
    expect(tab.status()).toBe('signedOut');
    // The server revoked it: no report is owed.
    expect(storage.getItem(WIPE_REPORT_KEY)).toBeNull();
    // No session and no key here: nothing was sent.
    expect(tab.runQueue).not.toHaveBeenCalled();
  });

  it('a stopped account says so', async () => {
    await enrol();
    const tab = openTab();
    tab.store.dispatch(signedOut());
    tab.check.mockResolvedValueOnce(answer({ ...WIPE, reason: 'accountStopped' }));
    expect(await tab.reconnect.run()).toBe('wipe');
    expect(tab.reconnect.notice.get()).toEqual({ reason: 'accountStopped' });
  });

  it('keep: a locked copy goes to the sign-in page; the sign-in page stays', async () => {
    await enrol();
    const signedOutTab = openTab();
    signedOutTab.store.dispatch(signedOut());
    expect(await signedOutTab.reconnect.run()).toBe('keep');
    expect(signedOutTab.log).toEqual(['check']);
    expect(signedOutTab.status()).toBe('signedOut');
    expect(await records()).toEqual(READS_AND_QUEUE);
  });

  it('permissionsChanged deletes the reads at once, and keeps the key wraps and the queue', async () => {
    const header = await enrol();
    const tab = openTab();
    tab.store.dispatch(signedOut());
    tab.check.mockResolvedValueOnce(answer({ permissionsChanged: true }));

    expect(await tab.reconnect.run()).toBe('keep');

    expect(await records()).toEqual(QUEUE_ONLY);
    const after = await readHeader();
    expect(after?.wrappedPrivateKey).toEqual(header.wrappedPrivateKey);
    expect(after?.expired).toBe(false);
  });

  it('expired: the reads go, the copy is marked, the wraps and the queue stay; an open copy closes', async () => {
    await enrol();
    const tab = openTab();
    tab.store.dispatch(copyLocked());
    await unwrapKey(kek);
    tab.store.dispatch(copyUnlocked(ME));
    tab.client.setQueryData(APPS_KEY, [{ id: 'hr' }]);
    tab.check.mockResolvedValueOnce(
      answer({ expired: true, expiresAt: new Date(NOW - HOUR).toISOString() }),
    );

    expect(await tab.reconnect.run()).toBe('keep');

    expect(await records()).toEqual(QUEUE_ONLY);
    expect((await readHeader())?.expired).toBe(true);
    // Its reads were deleted: the open copy closes to the sign-in page, nothing left in memory.
    expect(tab.status()).toBe('signedOut');
    expect(tab.client.getQueryCache().getAll()).toEqual([]);
    expect(heldCopyKey()).toBeNull();
    expect(tab.reconnect.sheet.get()).toBe(false);
  });

  it('no answer: locked when not online, the sign-in page otherwise; tried at the next trigger', async () => {
    await enrol();
    const tab = openTab();
    tab.store.dispatch(copyLocked());
    tab.check.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await tab.reconnect.run()).toBe('unavailable');
    expect(tab.status()).toBe('signedOut');

    tab.store.dispatch(copyLocked());
    tab.check.mockImplementationOnce(async () => {
      tab.goOffline();
      throw new TypeError('Failed to fetch');
    });
    expect(await tab.reconnect.run()).toBe('unavailable');
    expect(tab.status()).toBe('locked');
  });
});

describe('step 3: a session', () => {
  const signedInTab = async (change: Partial<ReconnectEnv> = {}) => {
    const header = await enrol();
    const tab = openTab(undefined, change);
    tab.store.dispatch(signedIn(ME));
    return { tab, header };
  };

  it('3c: permissionsChanged sends the queue first, then deletes the reads, then rebuilds them', async () => {
    const { tab } = await signedInTab();
    tab.renew.mockResolvedValueOnce(answer({ permissionsChanged: true }));
    const fresh: MeDto = { ...ME, permissions: { 'leave.view': 'organization' } };
    tab.fetchMe.mockResolvedValueOnce(fresh);

    expect(await tab.reconnect.run()).toBe('keep');

    // The queue went while the reads were still there; then the reads; then the rebuild.
    expect(tab.log).toEqual(['renew', `queue:${READS_AND_QUEUE.join(',')}`, 'me', 'prefetch']);
    expect(await records()).toEqual([recordKeys.me, ...QUEUE_ONLY].sort());
    expect(tab.store.getState().auth.me).toEqual(fresh);
  });

  it('3b: expired: the reads deleted, the mark cleared, and rebuilt', async () => {
    const { tab } = await signedInTab();
    await expireCopy();
    tab.renew.mockResolvedValueOnce(answer({ expired: true }));

    expect(await tab.reconnect.run()).toBe('keep');

    expect(tab.log).toEqual(['renew', 'me', 'prefetch']);
    expect((await readHeader())?.expired).toBe(false);
    expect(await records()).toEqual([recordKeys.me, ...QUEUE_ONLY].sort());
  });

  it('3d: the realtime keys marked stale, the queue sent, `me` written, the prefetch', async () => {
    const { tab } = await signedInTab();
    await deleteRecords([recordKeys.me]);
    expect(await tab.reconnect.run()).toBe('keep');
    expect(tab.log).toEqual([
      'renew',
      'realtime',
      `queue:${[recordKeys.query(hashKey(APPS_KEY)), ...QUEUE_ONLY].sort().join(',')}`,
      'prefetch',
    ]);
    expect(await readRecord(recordKeys.me)).not.toBeNull();
  });

  it('a lost renew reply is read as permissionsChanged at the next answer', async () => {
    const { tab } = await signedInTab();
    tab.renew.mockRejectedValueOnce(new TypeError('The connection dropped'));
    expect(await tab.reconnect.run()).toBe('unavailable');
    expect(await records()).toEqual(READS_AND_QUEUE);

    // The server spent its `permissionsChanged` on the renew whose answer was lost.
    tab.renew.mockResolvedValueOnce(answer());
    expect(await tab.reconnect.run()).toBe('keep');
    expect(tab.log.slice(1)).toEqual([
      'renew',
      `queue:${READS_AND_QUEUE.join(',')}`,
      'me',
      'prefetch',
    ]);
  });

  it('the switch off wipes at the next contact; a page with a session and the key sends first', async () => {
    const { tab } = await signedInTab();
    tab.store.dispatch(signedIn({ ...ME, offlineEnabled: false }));
    await unwrapKey(kek);
    tab.renew.mockResolvedValueOnce(WIPE);

    expect(await tab.reconnect.run()).toBe('wipe');

    expect(tab.log).toEqual(['renew', `queue:${READS_AND_QUEUE.join(',')}`]);
    expect(await readHeader()).toBeNull();
    expect(heldCopyKey()).toBeNull();
    expect(tab.reconnect.notice.get()).toEqual({ reason: 'closed' });
    // The switch closes no session.
    expect(tab.status()).toBe('signedIn');
  });

  it('a wipe with a session but no copy key still sends first: the runner sends what it holds', async () => {
    // S4: the forms this page added are in its memory, sendable without the key; the runner, not
    // this sequence, passes over what it cannot read, and the rest goes with the copy.
    const { tab } = await signedInTab();
    tab.renew.mockResolvedValueOnce(WIPE);
    expect(await tab.reconnect.run()).toBe('wipe');
    expect(heldCopyKey()).toBeNull();
    expect(tab.log).toEqual(['renew', `queue:${READS_AND_QUEUE.join(',')}`]);
    expect(tab.runQueue).toHaveBeenCalledTimes(1);
    expect(await readHeader()).toBeNull();
  });

  it('a tab that takes another tab’s renew answer still sends its own queue', async () => {
    // The forms a tab added are in plain text in its memory alone: the tab that renewed cannot read
    // them without the key, so the tab that adopts the answer sends them itself.
    await enrol();
    const shared = { locks: new FakeLocks(), channel: channelHub() };
    const first = openTab(shared);
    const second = openTab(shared);
    first.store.dispatch(signedIn(ME));
    second.store.dispatch(signedIn(ME));

    const outcomes = await Promise.all([first.reconnect.run(), second.reconnect.run()]);

    expect(outcomes).toEqual(['keep', 'keep']);
    expect(first.renew.mock.calls.length + second.renew.mock.calls.length).toBe(1);
    expect(first.runQueue).toHaveBeenCalledTimes(1);
    expect(second.runQueue).toHaveBeenCalledTimes(1);
  });

  it('another account’s session never renews this copy', async () => {
    await enrol();
    const tab = openTab();
    tab.store.dispatch(signedIn(OTHER));
    expect(await tab.reconnect.run()).toBe('otherAccount');
    expect(tab.log).toEqual([]);
  });
});

describe('two tabs reconnecting at once', () => {
  it('make one check between them, and each its own refresh', async () => {
    await enrol();
    const shared = { locks: new FakeLocks(), channel: channelHub() };
    const first = openTab(shared);
    const second = openTab(shared);
    first.store.dispatch(copyLocked());
    second.store.dispatch(copyLocked());

    const outcomes = await Promise.all([first.reconnect.run(), second.reconnect.run()]);

    expect(outcomes).toEqual(['keep', 'keep']);
    expect(first.check.mock.calls.length + second.check.mock.calls.length).toBe(1);
    expect(first.refresh).toHaveBeenCalledTimes(1);
    expect(second.refresh).toHaveBeenCalledTimes(1);
    expect([first.status(), second.status()]).toEqual(['signedOut', 'signedOut']);
  });

  it('make one renew between them, and the wipe once: the other finds the copy gone', async () => {
    await enrol();
    const shared = { locks: new FakeLocks(), channel: channelHub() };
    const first = openTab(shared);
    const second = openTab(shared);
    first.store.dispatch(signedIn(ME));
    second.store.dispatch(signedIn(ME));
    first.renew.mockResolvedValue(WIPE);
    second.renew.mockResolvedValue(WIPE);

    const outcomes = await Promise.all([first.reconnect.run(), second.reconnect.run()]);

    expect(outcomes).toEqual(['wipe', 'noCopy']);
    expect(first.renew.mock.calls.length + second.renew.mock.calls.length).toBe(1);
    expect(first.reconnect.notice.get()).toEqual({ reason: 'closed' });
    expect(await readHeader()).toBeNull();
  });

  it('one tab’s triggers while its sequence runs make one more run, which asks nothing again', async () => {
    await enrol();
    const tab = openTab();
    tab.store.dispatch(signedIn(ME));
    const runs = [tab.reconnect.run(), tab.reconnect.run(), tab.reconnect.run()];
    expect(runs[1]).toBe(runs[2]);
    expect(await Promise.all(runs)).toEqual(['keep', 'keep', 'keep']);
    expect(tab.renew).toHaveBeenCalledTimes(1);
  });
});

describe('at an open: App’s bootstrap is step 1', () => {
  it('a null bootstrap with a copy: locked when not online, and the token left to the bootstrap', async () => {
    await enrol();
    const tab = openTab();
    tab.goOffline();
    expect(await tab.reconnect.afterBootstrap(null)).toBe('locked');
    expect(tab.status()).toBe('locked');
    // A renewal whose `me` failed dropped its own token (`bootstrapSession`); any other is a
    // sign-in's, made on the sign-in page while the bootstrap was out.
    expect(tab.dropToken).not.toHaveBeenCalled();
    expect(tab.dropBootstrapToken).not.toHaveBeenCalled();
    expect(tab.log).toEqual([]);
  });

  it('a null bootstrap with a copy, online: the check, before any unlock', async () => {
    await enrol();
    const kept = openTab();
    // While the check is out, nothing is offered yet: no unlock screen (`locked`), no sign-in page.
    kept.check.mockImplementationOnce(async () => {
      expect(kept.status()).toBe('unknown');
      return answer();
    });
    expect(await kept.reconnect.afterBootstrap(null)).toBe('keep');
    expect(kept.log).toEqual(['check']);
    expect(kept.check).toHaveBeenCalledTimes(1);
    expect(kept.status()).toBe('signedOut');

    const revoked = openTab();
    const seen: string[] = [];
    revoked.store.subscribe(() => seen.push(revoked.status()));
    revoked.check.mockImplementationOnce(async () => {
      expect(revoked.status()).toBe('unknown');
      return WIPE;
    });
    expect(await revoked.reconnect.afterBootstrap(null)).toBe('wipe');
    expect(revoked.check).toHaveBeenCalledTimes(1);
    expect(revoked.status()).toBe('signedOut');
    // The thief's phone never showed the unlock screen, not even for a moment.
    expect(seen).not.toContain('locked');
    expect(await readHeader()).toBeNull();
  });

  it('a session resumed for the copy’s account is signedIn; another account’s is not resumed', async () => {
    await enrol();
    const same = openTab();
    expect(await same.reconnect.afterBootstrap(ME)).toBe('signedIn');
    expect(same.store.getState().auth).toEqual({ status: 'signedIn', me: ME });

    const other = openTab();
    expect(await other.reconnect.afterBootstrap(OTHER)).toBe('accountSwitch');
    expect(other.status()).toBe('signedOut');
    // The bootstrap's own token, unless a sign-in has set its own since (`dropBootstrapToken`).
    expect(other.dropBootstrapToken).toHaveBeenCalledTimes(1);
    expect(other.dropToken).not.toHaveBeenCalled();

    // An account that can hold no copy is resumed as always: there is no switch to make.
    const portal = openTab();
    expect(await portal.reconnect.afterBootstrap({ ...OTHER, offlineEnabled: false })).toBe(
      'signedIn',
    );
  });

  it('a sign-out another tab made while the copy was read stands', async () => {
    await enrol();
    const tab = openTab();
    tab.goOffline();
    const bootstrap = tab.reconnect.afterBootstrap(null);
    tab.store.dispatch(signedOut());
    expect(await bootstrap).toBe('noSession');
    expect(tab.status()).toBe('signedOut');
  });

  it('a sign-in made on the sign-in page while the bootstrap was out keeps its token', async () => {
    // The sign-in has set its token and still waits (its passkey offer): the status is `unknown`
    // when the bootstrap answers null. No copy, a copy offline, a copy kept, a copy wiped: never
    // dropped, and the sign-in then comes in with it.
    const noCopy = openTab();
    expect(await noCopy.reconnect.afterBootstrap(null)).toBe('noCopy');

    await enrol();
    const offline = openTab();
    offline.goOffline();
    expect(await offline.reconnect.afterBootstrap(null)).toBe('locked');

    const kept = openTab();
    expect(await kept.reconnect.afterBootstrap(null)).toBe('keep');

    const revoked = openTab();
    revoked.check.mockResolvedValueOnce(WIPE);
    expect(await revoked.reconnect.afterBootstrap(null)).toBe('wipe');
    expect(await readHeader()).toBeNull();

    for (const tab of [noCopy, offline, kept, revoked]) {
      expect(tab.dropToken).not.toHaveBeenCalled();
      expect(tab.dropBootstrapToken).not.toHaveBeenCalled();
      tab.store.dispatch(signedIn(ME));
      expect(tab.status()).toBe('signedIn');
    }
  });
});

describe('with no copy, every path is unchanged', () => {
  it('the bootstrap answers as it always did, and nothing is contacted', async () => {
    const out = openTab();
    expect(await out.reconnect.afterBootstrap(null)).toBe('noCopy');
    expect(out.status()).toBe('signedOut');
    const signedInTab = openTab();
    expect(await signedInTab.reconnect.afterBootstrap(ME)).toBe('signedIn');
    expect(signedInTab.store.getState().auth).toEqual({ status: 'signedIn', me: ME });
    expect([...out.log, ...signedInTab.log]).toEqual([]);
  });

  it('a reconnect, an auth loss or a sign-in contacts nothing and changes nothing', async () => {
    for (const move of [signedIn(ME), signedOut()]) {
      const tab = openTab();
      tab.store.dispatch(move);
      const before = tab.store.getState();
      expect(await tab.reconnect.run()).toBe('noCopy');
      expect(tab.store.getState()).toBe(before);
      expect(tab.log).toEqual([]);
    }
    expect((await indexedDB.databases()).map((database) => database.name)).toEqual([]);
  });
});

describe('an auth loss the sequence’s own refresh raises', () => {
  it('never runs the refresh again: one refresh and one check, however it is wired', async () => {
    await enrol();
    let clock = NOW;
    const raised: Array<Promise<unknown>> = [];
    let tab: ReturnType<typeof openTab> | null = null;
    tab = openTab(undefined, {
      now: () => clock,
      // As main.tsx once wired its `onAuthLost`: the refusal starts the sequence again, from
      // inside the refresh, while this run still waits on it.
      refresh: async () => {
        tab?.log.push('refresh');
        if ((tab?.log.filter((entry) => entry === 'refresh').length ?? 0) > 20) {
          throw new Error('the refresh loops');
        }
        if (tab !== null) raised.push(tab.reconnect.run());
        return 'signedOut';
      },
    });
    tab.store.dispatch(copyLocked());
    await unwrapKey(kek);
    tab.store.dispatch(copyUnlocked(ME));

    expect(await tab.reconnect.run()).toBe('keep');
    for (let settled = 0; settled < raised.length; settled = raised.length) {
      await Promise.all(raised);
    }

    // The run the refusal raised took that refusal and the check's answer: it asked nothing.
    expect(tab.log).toEqual(['refresh', 'check']);
    expect(tab.status()).toBe('offline');
    expect(tab.reconnect.sheet.get()).toBe(true);

    // A trigger after the refusal was heard (the network back again) refreshes once more.
    clock += 60_000;
    expect(await tab.reconnect.run()).toBe('keep');
    for (let settled = 0; settled < raised.length; settled = raised.length) {
      await Promise.all(raised);
    }
    expect(tab.log).toEqual(['refresh', 'check', 'refresh', 'check']);
  });

  it('a phone clock set back after a refusal stops no later refresh, and hands no old answer', async () => {
    await enrol();
    let clock = NOW;
    const tab = openTab(undefined, { now: () => clock });
    tab.store.dispatch(copyLocked());
    await unwrapKey(kek);
    tab.store.dispatch(copyUnlocked(ME));

    // Refused at 10:00 on a clock 30 minutes fast: the check answers keep, the sheet shows.
    expect(await tab.reconnect.run()).toBe('keep');
    expect(tab.log).toEqual(['refresh', 'check']);

    // The clock is corrected to 09:31, and a blip at 09:40 triggers a run: it refreshes again (a
    // refusal heard before it was asked does not answer it), and a second refusal asks the check
    // again rather than taking the answer heard at 10:00.
    clock = NOW - 29 * 60_000;
    expect(await tab.reconnect.run()).toBe('keep');
    expect(tab.log).toEqual(['refresh', 'check', 'refresh', 'check']);

    // Another account's sign-in in another tab left a live cookie: the next run resumes from it.
    clock += 9 * 60_000;
    tab.refresh.mockResolvedValueOnce('renewed');
    expect(await tab.reconnect.run()).toBe('keep');
    expect(tab.log.slice(4)).toEqual([
      'refresh',
      'me',
      'renew',
      'realtime',
      `queue:${READS_AND_QUEUE.join(',')}`,
      'prefetch',
    ]);
    expect(tab.store.getState().auth).toEqual({ status: 'signedIn', me: ME });
  });
});

describe('the sign-in-again sheet’s sign-in', () => {
  it('signs the copy’s account in, and puts another account’s to the switch', async () => {
    await enrol();
    const tab = openTab();
    tab.store.dispatch(copyLocked());
    tab.store.dispatch(copyUnlocked(ME));
    tab.reconnect.sheet.set(true);
    expect(await tab.reconnect.afterSignIn(OTHER)).toBe('otherAccount');
    expect(tab.status()).toBe('offline');
    expect(await tab.reconnect.afterSignIn(ME)).toBe('signedIn');
    expect(tab.status()).toBe('signedIn');
    expect(tab.reconnect.sheet.get()).toBe(false);
  });
});

describe('the sign-in-again sheet: whose copy, when the header cannot be read', () => {
  const unreadable = {
    readHeader: async (): Promise<CopyHeader | null> => {
      throw new Error('Connection to Indexed Database server lost');
    },
  };

  it('the open copy is its `me`’s: another account is put to the switch, the copy’s own signs in', async () => {
    await enrol();
    const tab = openTab(undefined, unreadable);
    tab.store.dispatch(copyLocked());
    await unwrapKey(kek);
    tab.store.dispatch(copyUnlocked(ME));
    tab.reconnect.sheet.set(true);

    expect(await tab.reconnect.afterSignIn(OTHER)).toBe('otherAccount');
    expect(tab.status()).toBe('offline');
    expect(heldCopyKey()).not.toBeNull();
    expect(await tab.reconnect.afterSignIn(ME)).toBe('signedIn');
    expect(tab.store.getState().auth).toEqual({ status: 'signedIn', me: ME });
  });

  it('with no copy open, a header that cannot be read is put to the switch, never signed in over', async () => {
    await enrol();
    const tab = openTab(undefined, unreadable);
    tab.store.dispatch(copyLocked());
    expect(await tab.reconnect.afterSignIn(OTHER)).toBe('otherAccount');
    expect(await tab.reconnect.afterSignIn(ME)).toBe('otherAccount');
    expect(tab.status()).toBe('locked');
  });
});

describe('the sign-in-again sheet’s account switch', () => {
  /** A copy open on this page, the sheet shown, and another account signed in over it. */
  const switchAsked = async () => {
    await enrol();
    const tab = openTab();
    tab.store.dispatch(copyLocked());
    await unwrapKey(kek);
    tab.store.dispatch(copyUnlocked(ME));
    tab.client.setQueryData(APPS_KEY, [{ id: 'hr' }]);
    tab.reconnect.sheet.set(true);
    expect(await tab.reconnect.afterSignIn(OTHER)).toBe('otherAccount');
    return tab;
  };

  it('confirmed: the copy, its key and the cache go, its report sent at once, before the new account', async () => {
    const tab = await switchAsked();
    // What the page holds at the moment the new account is signed in.
    const atSignIn: Array<{ wiped: boolean; key: boolean; cached: boolean }> = [];
    tab.store.subscribe(() => {
      if (tab.status() !== 'signedIn') return;
      atSignIn.push({
        wiped: posted.some((message) => message.kind === 'wipe'),
        key: heldCopyKey() !== null,
        cached: tab.client.getQueryData(APPS_KEY) !== undefined,
      });
    });

    await tab.reconnect.switchAccount(OTHER);

    expect(tab.log[0]).toBe('switch');
    expect(atSignIn).toEqual([{ wiped: true, key: false, cached: false }]);
    expect(await readHeader()).toBeNull();
    expect((await indexedDB.databases()).map((database) => database.name)).toEqual([]);
    expect(tab.store.getState().auth).toEqual({ status: 'signedIn', me: OTHER });
    expect(tab.reconnect.sheet.get()).toBe(false);
    // The report: sent at once, and cleared once answered.
    await vi.waitFor(() =>
      expect(tab.check).toHaveBeenCalledWith({ grantId: GRANT, checkSecret: SECRET, wiped: true }),
    );
    await vi.waitFor(() => expect(storage.getItem(WIPE_REPORT_KEY)).toBeNull());
  });

  it('cancelled: the new session logged out, the copy left open as it was', async () => {
    const tab = await switchAsked();
    const before = await readHeader();

    await tab.reconnect.keepCopy(OTHER);

    expect(tab.log).toEqual([`cancel:${OTHER.id}`]);
    expect(tab.status()).toBe('offline');
    expect(tab.store.getState().auth.me).toEqual(ME);
    expect(heldCopyKey()).not.toBeNull();
    expect(await readHeader()).toEqual(before);
    expect(await records()).toEqual(READS_AND_QUEUE);
  });
});

describe('a renew’s flag whose reads could not be deleted', () => {
  it('is read again at the next answer, and the reads go then', async () => {
    await enrol();
    let failing = true;
    const tab = openTab(undefined, {
      deleteReads: async () => {
        if (failing) throw new Error('The transaction was aborted');
        await deleteRecords([recordKeys.me, ...(await listRecordKeys('query:'))]);
      },
    });
    tab.store.dispatch(signedIn(ME));
    tab.renew.mockResolvedValueOnce(answer({ permissionsChanged: true }));

    expect(await tab.reconnect.run()).toBe('keep');
    // The server spent its flag on that renew; the reads are still here.
    expect(await records()).toEqual(READS_AND_QUEUE);

    failing = false;
    tab.renew.mockResolvedValueOnce(answer());
    expect(await tab.reconnect.run()).toBe('keep');
    expect(await records()).toEqual([recordKeys.me, ...QUEUE_ONLY].sort());
  });
});
