// Keeping the copy fresh (offline-mode design §3.6, §6): every registered prefetch runs, both
// attendance months included; nothing is asked for without a copy of this account's; the records
// whose key left the window are deleted once every prefetch has succeeded, and none when one fails.
//
// The reads are HR's own registration (`modules/hr/offline.ts`), fetched through the real api
// client against a stubbed `fetch`, so the spec sees the very requests and cache keys the screens
// make. IndexedDB is `fake-indexeddb`, a fresh factory per test.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { type MeDto } from '@ecms/contracts';
import { QueryClient, hashKey, type QueryKey } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cairoToday } from '../../modules/hr/attendance/components/period';
import { registerOffline } from '../../modules/hr/offline';
import {
  fetchForCopy,
  isAllowed,
  registerOfflineReads,
  resetOfflineRegistry,
  sameKey,
} from './allow-list';
import {
  kekFromPrf,
  makeCopyKey,
  sealRecord,
  type Bytes,
  type RecordEnvelope,
} from './copy-crypto';
import {
  createCopy,
  listRecordKeys,
  readRecord,
  recordKeys,
  updateHeader,
  writeRecord,
  type CopyHeader,
  type RecordKey,
} from './copy-store';
import { PERSIST_DEBOUNCE_MS, persistQueries } from './persist';
import { PREFETCH_EVERY_MS, prefetchCopy } from './prefetch';

/** 2026-12-15, noon in Cairo. */
const NOW = Date.parse('2026-12-15T10:00:00.000Z');
const GRANT = '65f0c0ffee0000000000abcd';
const EMP = 'emp-own';

const ME: MeDto = {
  id: 'user-1',
  email: null,
  username: 'E1001',
  mustChangePassword: false,
  name: { firstName: { ar: 'أحمد', en: 'Ahmed' }, lastName: { ar: 'علي', en: 'Ali' } },
  locale: 'ar',
  navLayout: 'launchpad',
  theme: 'system',
  branchId: null,
  branchIds: [],
  employeeId: EMP,
  permissions: {},
  isPrivileged: false,
  flags: {},
  totpEnabled: false,
  external: null,
  offlineEnabled: true,
};

const THIS_MONTH = { from: '2026-12-01', to: '2026-12-15' };
const LAST_MONTH = { from: '2026-11-01', to: '2026-11-30' };

/** The nine keys the copy holds at NOW: §3.6's table. */
const COPY_KEYS: QueryKey[] = [
  ['me', 'applications'],
  ['hr', 'employees', 'me', 'summary'],
  ['hr', 'attendanceEmployeePeriod', 'list', { ...THIS_MONTH, me: 1 }],
  ['hr', 'attendanceEmployeePeriod', 'list', { ...LAST_MONTH, me: 1 }],
  ['hr', 'attendanceEmployeeSummary', 'list', { ...THIS_MONTH, me: 1 }],
  ['hr', 'attendanceEmployeeSummary', 'list', { ...LAST_MONTH, me: 1 }],
  ['hr', 'attendanceMyRegularizations', 'list', { page: 1, pageSize: 25 }],
  ['hr', 'leave', 'balances', EMP, 'current'],
  ['hr', 'leaveTypes', 'list', {}],
];

/** The nine GETs, path and query, the offline pages make when opened. */
const COPY_GETS = [
  '/platform/me/applications',
  '/hr/employees/me/summary',
  '/hr/attendance/days/me/period?from=2026-12-01&to=2026-12-15',
  '/hr/attendance/days/me/period?from=2026-11-01&to=2026-11-30',
  '/hr/attendance/days/me/summary?from=2026-12-01&to=2026-12-15',
  '/hr/attendance/days/me/summary?from=2026-11-01&to=2026-11-30',
  '/hr/attendance/regularizations/me?page=1&pageSize=25',
  `/hr/employees/${EMP}/leave-balances`,
  '/hr/leave-types',
];

// ── The api, stubbed ────────────────────────────────────────────────────────────────────────────

const requests: Array<{ path: string; method: string }> = [];
let failing: string | null = null;
/** Called with the count of requests so far as each one arrives; its answer waits on it. */
let onRequest: ((count: number) => unknown) | null = null;

const answer = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const fakeFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = new URL(typeof input === 'string' ? input : input.toString());
  const path = `${url.pathname.replace(/^\/api\/v1/, '')}${url.search}`;
  requests.push({ path, method: init?.method ?? 'GET' });
  await onRequest?.(requests.length);
  if (failing !== null && path.startsWith(failing)) {
    return answer(500, { success: false, error: { code: 'INTERNAL', message: 'down' } });
  }
  if (path.startsWith('/hr/attendance/regularizations/me')) {
    return answer(200, {
      success: true,
      data: [],
      meta: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 },
    });
  }
  return answer(200, { success: true, data: [{ answeredFor: path }] });
};

// ── The copy ────────────────────────────────────────────────────────────────────────────────────

const PRF: Bytes = crypto.getRandomValues(new Uint8Array(32));
const SALT: Bytes = crypto.getRandomValues(new Uint8Array(32));

const makeTestCopy = async (change: Partial<CopyHeader> = {}): Promise<CopyHeader> => {
  const { wrapped } = await makeCopyKey(await kekFromPrf(PRF, SALT));
  const header: CopyHeader = {
    v: 1,
    grantId: GRANT,
    checkSecret: 'c2VjcmV0LXNlY3JldC1zZWNyZXQtc2VjcmV0LXNlY3I',
    userId: ME.id,
    rpId: 'ecms.example.com',
    chunksBuild: null,
    unlockMethod: 'passkey',
    boundCredentialId: 'Y3JlZGVudGlhbC1pZA',
    prfSalt: SALT,
    ...wrapped,
    lastContactServerAt: NOW,
    lastContactDeviceAt: NOW,
    expiresAt: NOW + 72 * 3_600_000,
    highWaterDeviceAt: NOW,
    expired: false,
    idleMinutes: 30,
    failedPinAttempts: 0,
    pinRetryNotBefore: null,
    queueCount: 0,
    ...change,
  };
  await createCopy(header);
  return header;
};

/** A record under `key`, sealed as the persister seals one (the sweep never opens it). */
const storeRecord = async (header: CopyHeader, key: RecordKey): Promise<RecordEnvelope> => {
  const envelope = await sealRecord(header.publicKeyJwk, { grantId: GRANT, recordKey: key }, 1, {
    stored: key,
  });
  await writeRecord(key, envelope);
  return envelope;
};

const queryRecordKey = (key: QueryKey): RecordKey => recordKeys.query(hashKey(key));

let client: QueryClient;

let factory: IDBFactory;

beforeEach(() => {
  factory = new IDBFactory();
  vi.stubGlobal('indexedDB', factory);
  vi.stubGlobal('fetch', vi.fn(fakeFetch));
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(NOW);
  requests.length = 0;
  failing = null;
  onRequest = null;
  resetOfflineRegistry();
  registerOffline();
  client = new QueryClient();
});

afterEach(() => {
  client.clear();
  resetOfflineRegistry();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const cachedKeys = (): string[] =>
  client
    .getQueryCache()
    .getAll()
    .map((query) => query.queryHash)
    .sort();

describe('the prefetch', () => {
  it('runs every registered prefetch: the nine GETs, both months included', async () => {
    await makeTestCopy();
    const outcome = await prefetchCopy(client, ME, { now: () => NOW });

    expect(outcome).toEqual({ ran: true, failed: [], deleted: [] });
    expect(requests.map((request) => request.path).sort()).toEqual([...COPY_GETS].sort());
    expect(requests.every((request) => request.method === 'GET')).toBe(true);
    expect(cachedKeys()).toEqual(COPY_KEYS.map((key) => hashKey(key)).sort());
  });

  it('fetches only keys the allow-list claims', async () => {
    await makeTestCopy();
    await prefetchCopy(client, ME, { now: () => NOW });
    for (const query of client.getQueryCache().getAll()) {
      expect(isAllowed(query.queryKey, ME, NOW), query.queryHash).toBe(true);
    }
  });

  it('asks again for what the cache holds fresh, so the persister writes it again', async () => {
    await makeTestCopy();
    // The app's client keeps a query fresh for 30 s (`shared/lib/query-client.ts`).
    client = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } });
    client.setQueryData(['hr', 'leaveTypes', 'list', {}], [{ fresh: true }]);
    await prefetchCopy(client, ME, { now: () => NOW });
    expect(requests.map((request) => request.path)).toContain('/hr/leave-types');
    expect(client.getQueryData(['hr', 'leaveTypes', 'list', {}])).toEqual([
      { answeredFor: '/hr/leave-types' },
    ]);
  });

  it('fills the copy through the persister: one record per key', async () => {
    await makeTestCopy();
    const persister = persistQueries(client, { signedInMe: () => ME });
    await prefetchCopy(client, ME, { now: () => NOW });
    await vi.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
    await persister.settled();
    persister.stop();
    expect(await listRecordKeys('query:')).toEqual(COPY_KEYS.map(queryRecordKey).sort());
  });

  it('runs at most every 15 minutes', () => {
    expect(PREFETCH_EVERY_MS).toBe(15 * 60_000);
  });
});

describe('it asks for nothing', () => {
  it('on a phone with no copy', async () => {
    expect(await prefetchCopy(client, ME, { now: () => NOW })).toEqual({
      ran: false,
      failed: [],
      deleted: [],
    });
    expect(requests).toEqual([]);
  });

  it("with another account's copy on the phone", async () => {
    await makeTestCopy({ userId: 'user-2' });
    expect((await prefetchCopy(client, ME, { now: () => NOW })).ran).toBe(false);
    expect(requests).toEqual([]);
  });

  it('with an expired copy, until its flag is cleared', async () => {
    await makeTestCopy({ expired: true });
    expect((await prefetchCopy(client, ME, { now: () => NOW })).ran).toBe(false);
    expect(requests).toEqual([]);
  });

  it('with offline use off for the account', async () => {
    await makeTestCopy();
    const off = { ...ME, offlineEnabled: false };
    expect((await prefetchCopy(client, off, { now: () => NOW })).ran).toBe(false);
    expect(requests).toEqual([]);
  });
});

describe('the sweep after a prefetch', () => {
  const october = queryRecordKey([
    'hr',
    'attendanceEmployeePeriod',
    'list',
    { from: '2026-10-01', to: '2026-10-31', me: 1 },
  ]);
  const yesterdaysMonth = queryRecordKey([
    'hr',
    'attendanceEmployeeSummary',
    'list',
    { from: '2026-12-01', to: '2026-12-14', me: 1 },
  ]);
  const thisMonth = queryRecordKey([
    'hr',
    'attendanceEmployeePeriod',
    'list',
    { ...THIS_MONTH, me: 1 },
  ]);
  const queued = recordKeys.queue('2f0c8f5e-7a40-4c39-9a52-33d8c4a1b7e1');
  const draft = recordKeys.draft('attendanceRegularization');

  it('deletes the records whose key left the window, and keeps everything else', async () => {
    const header = await makeTestCopy();
    for (const key of [october, yesterdaysMonth, thisMonth, queued, draft, recordKeys.me]) {
      await storeRecord(header, key);
    }
    const outcome = await prefetchCopy(client, ME, { now: () => NOW });

    expect(outcome.deleted.sort()).toEqual([october, yesterdaysMonth].sort());
    expect(await readRecord(october)).toBeNull();
    expect(await readRecord(yesterdaysMonth)).toBeNull();
    for (const kept of [thisMonth, queued, draft, recordKeys.me]) {
      expect(await readRecord(kept), kept).not.toBeNull();
    }
  });

  it('deletes nothing when a prefetch failed: the old month stays until one succeeds', async () => {
    const header = await makeTestCopy();
    await storeRecord(header, yesterdaysMonth);
    failing = '/hr/leave-types';

    const outcome = await prefetchCopy(client, ME, { now: () => NOW });
    expect(outcome).toEqual({ ran: true, failed: ['hr.leaveTypes'], deleted: [] });
    expect(await readRecord(yesterdaysMonth)).not.toBeNull();

    failing = null;
    expect((await prefetchCopy(client, ME, { now: () => NOW })).deleted).toEqual([yesterdaysMonth]);
  });

  it('writes what replaces a month before deleting it, with no wait for the persister', async () => {
    // No persister runs: a page closed, or a session ended, within its 2 s.
    const header = await makeTestCopy();
    await storeRecord(header, yesterdaysMonth);

    const outcome = await prefetchCopy(client, ME, { now: () => NOW });
    expect(outcome.deleted).toEqual([yesterdaysMonth]);
    expect(await listRecordKeys('query:')).toEqual(COPY_KEYS.map(queryRecordKey).sort());
  });

  it('deletes nothing when what it fetched is not written: the copy expired meanwhile', async () => {
    const header = await makeTestCopy();
    await storeRecord(header, yesterdaysMonth);
    onRequest = (count) =>
      count === COPY_GETS.length ? updateHeader(() => ({ expired: true })) : undefined;

    const outcome = await prefetchCopy(client, ME, { now: () => NOW });
    expect(outcome).toEqual({ ran: true, failed: [], deleted: [] });
    expect(await listRecordKeys('query:')).toEqual([yesterdaysMonth]);
  });

  it('deletes nothing when the Cairo day turns during the prefetch', async () => {
    // 23:59:58 in Cairo on 15 December; the day turns before the last answer comes back.
    vi.setSystemTime(Date.parse('2026-12-15T21:59:58.000Z'));
    const header = await makeTestCopy();
    await storeRecord(header, yesterdaysMonth);
    await storeRecord(header, thisMonth);
    onRequest = (count) => {
      if (count === COPY_GETS.length) vi.setSystemTime(Date.parse('2026-12-15T22:00:01.000Z'));
    };

    const outcome = await prefetchCopy(client, ME);
    expect(requests.map((request) => request.path)).toContain(
      '/hr/attendance/days/me/period?from=2026-12-01&to=2026-12-15',
    );
    // The month it fetched (1–15 December) is no longer allowed on the 16th, so it is not written,
    // and the months it would replace stay.
    expect(outcome).toEqual({ ran: true, failed: [], deleted: [] });
    expect(await readRecord(yesterdaysMonth)).not.toBeNull();
    expect(await readRecord(thisMonth)).not.toBeNull();
  });

  /** 23:59:59.900 in Cairo on 15 December, and 100 ms past its midnight. */
  const LAST_TENTH = Date.parse('2026-12-15T21:59:59.900Z');
  const PAST_MIDNIGHT = Date.parse('2026-12-15T22:00:00.100Z');
  /** The prefetch's clock: it reads LAST_TENTH as the prefetch starts, and the day turns at once. */
  const turningClock = (): (() => number) => {
    let started = false;
    return () => {
      if (started) return Date.now();
      started = true;
      vi.setSystemTime(PAST_MIDNIGHT);
      return LAST_TENTH;
    };
  };

  it('deletes nothing when the Cairo day turns before the reads work out their months', async () => {
    // The day turns while HR's attendance chunk loads, before its reads work their months out.
    vi.setSystemTime(LAST_TENTH);
    const header = await makeTestCopy();
    const summaryThisMonth = queryRecordKey([
      'hr',
      'attendanceEmployeeSummary',
      'list',
      { ...THIS_MONTH, me: 1 },
    ]);
    await storeRecord(header, thisMonth);
    await storeRecord(header, summaryThisMonth);

    const outcome = await prefetchCopy(client, ME, { now: turningClock() });
    // The reads fetch the months of the prefetch's moment, not of the clock once their chunk loaded.
    const paths = requests.map((request) => request.path);
    expect(paths).toContain('/hr/attendance/days/me/period?from=2026-12-01&to=2026-12-15');
    expect(paths).toContain('/hr/attendance/days/me/summary?from=2026-12-01&to=2026-12-15');
    // Those months are no longer allowed on the 16th, so they are not written, and the records
    // they would replace stay: the copy keeps its current month.
    expect(outcome).toEqual({ ran: true, failed: [], deleted: [] });
    expect(await readRecord(thisMonth)).not.toBeNull();
    expect(await readRecord(summaryThisMonth)).not.toBeNull();
  });

  it('writes what a read fetched for the new day before deleting the day before', async () => {
    // A read that works its key out from a clock it reads itself, after an await (a chunk loading),
    // when the day has turned since the prefetch's moment.
    const dayKey = (time: number): QueryKey => ['test', 'day', cairoToday(new Date(time))];
    resetOfflineRegistry();
    registerOfflineReads([
      {
        id: 'test.ownClock',
        shapeVersion: 1,
        matches: (queryKey, _me, now) => sameKey(queryKey, dayKey(now)),
        prefetch: async (prefetchClient) => {
          await Promise.resolve();
          const queryKey = dayKey(Date.now());
          await fetchForCopy(prefetchClient, { queryKey, queryFn: async () => [queryKey] });
        },
      },
    ]);
    vi.setSystemTime(LAST_TENTH);
    const header = await makeTestCopy();
    const yesterday = queryRecordKey(dayKey(LAST_TENTH));
    await storeRecord(header, yesterday);

    const outcome = await prefetchCopy(client, ME, { now: turningClock() });
    expect(outcome).toEqual({ ran: true, failed: [], deleted: [yesterday] });
    expect(await readRecord(queryRecordKey(dayKey(PAST_MIDNIGHT)))).not.toBeNull();
  });

  it('passes a write that fails on, and deletes nothing', async () => {
    const header = await makeTestCopy();
    await storeRecord(header, yesterdaysMonth);
    const errors: unknown[] = [];
    // The storage goes away before the writes (blocked site data, say): each write rejects.
    onRequest = (count) => {
      if (count === COPY_GETS.length) vi.stubGlobal('indexedDB', undefined);
    };

    const outcome = await prefetchCopy(client, ME, {
      now: () => NOW,
      onError: (error) => errors.push(error),
    });
    vi.stubGlobal('indexedDB', factory);
    expect(outcome).toEqual({ ran: true, failed: [], deleted: [] });
    expect(errors.length).toBeGreaterThan(0);
    expect(await listRecordKeys('query:')).toEqual([yesterdaysMonth]);
  });
});
