// Keeping the copy (offline-mode design §3.5, §3.6, §6): what the online app writes into the copy,
// and what an unlock puts back into the cache.
//
// - Only allowed, successful queries are written, one record per key, stamped with their read's
//   shape version, 2 s after the last success; a cache emptied at sign-in never overwrites a key it
//   has not fetched again.
// - Nothing is written without a copy (and no database is made), into another account's copy, with
//   no session, with offline use off, into an expired copy, or for a `gcTime: 0` query.
// - A record of a version the build does not declare is not hydrated, and the others are; an
//   undeclared `me` version keeps the copy locked (`afterUpdate`); a hydrated query with no
//   observer outlives 5 minutes, and the lock's clear removes it.
// - The associated data binds each record to its grant and its key: a record moved does not open.
// - Never stored (§3.5), asserted on the raw IndexedDB contents: the access token, the PRF output,
//   the KEK, and any response in plain text.
//
// IndexedDB is `fake-indexeddb`, a fresh factory per test, read raw where the spec needs to see
// what is stored. Only `setTimeout`, `clearTimeout` and `Date` are faked: fake-indexeddb runs on
// `setImmediate`, which stays real.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { type MeDto } from '@ecms/contracts';
import { QueryClient, QueryObserver, hashKey, type QueryKey } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAccessToken } from '../../shared/lib/api-client';
import {
  ME_SHAPE_VERSION,
  exactly,
  registerOfflineReads,
  resetOfflineRegistry,
  type OfflineRead,
} from './allow-list';
import {
  CopyCryptoError,
  kekFromPrf,
  makeCopyKey,
  openRecord,
  sealRecord,
  type Bytes,
  type CopyKey,
} from './copy-crypto';
import {
  COPY_DATABASE,
  createCopy,
  listRecordKeys,
  readHeader,
  readRecord,
  recordKeys,
  writeRecord,
  type CopyHeader,
  type RecordKey,
} from './copy-store';
import {
  PERSIST_DEBOUNCE_MS,
  hydrateCopy,
  persistMe,
  persistQueries,
  sweepRecords,
  type Persister,
} from './persist';

const NOW = Date.parse('2026-12-15T10:00:00.000Z');
const DAY = 86_400_000;
const MINUTE = 60_000;
const GRANT = '65f0c0ffee0000000000abcd';
const SECRET = 'c2VjcmV0LXNlY3JldC1zZWNyZXQtc2VjcmV0LXNlY3I';
const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.MARKER-ACCESS-TOKEN.signature';

const ME: MeDto = {
  id: 'user-1',
  email: 'marker-email@example.com',
  username: 'MARKER-USERNAME',
  mustChangePassword: false,
  name: {
    firstName: { ar: 'MARKER-FIRST', en: 'MARKER-FIRST' },
    lastName: { ar: 'MARKER-LAST', en: 'MARKER-LAST' },
  },
  locale: 'ar',
  navLayout: 'launchpad',
  theme: 'system',
  branchId: 'branch-1',
  branchIds: [],
  employeeId: 'emp-own',
  permissions: { 'leave.view': 'own' },
  isPrivileged: false,
  flags: {},
  totpEnabled: false,
  external: null,
  offlineEnabled: true,
};

const utf8 = (text: string): Bytes => new TextEncoder().encode(text);

// ── The test's reads ────────────────────────────────────────────────────────────────────────────

const MINE: QueryKey = ['test', 'mine'];
const OTHER: QueryKey = ['test', 'other'];
const SECRET_KEY: QueryKey = ['test', 'secret'];

/** A Cairo-free day stamp for the moving key: `['test', 'day', 'YYYY-MM-DD']`. */
const dayKey = (at: number): QueryKey => ['test', 'day', new Date(at).toISOString().slice(0, 10)];

const testRead = (
  id: string,
  shapeVersion: number,
  matches: OfflineRead['matches'],
): OfflineRead => ({
  id,
  shapeVersion,
  matches,
  prefetch: async () => undefined,
});

const registerTestReads = (versions: { mine?: number; other?: number } = {}): void => {
  registerOfflineReads([
    testRead('test.mine', versions.mine ?? 3, exactly(MINE)),
    testRead('test.other', versions.other ?? 1, exactly(OTHER)),
    testRead('test.today', 1, (key, _me, now) => hashKey(key) === hashKey(dayKey(now))),
  ]);
};

// ── The copy ────────────────────────────────────────────────────────────────────────────────────

const PRF: Bytes = crypto.getRandomValues(new Uint8Array(32));
const SALT: Bytes = crypto.getRandomValues(new Uint8Array(32));

const makeTestCopy = async (
  change: Partial<CopyHeader> = {},
): Promise<{ header: CopyHeader; copyKey: CopyKey }> => {
  const { wrapped, copyKey } = await makeCopyKey(await kekFromPrf(PRF, SALT));
  const header: CopyHeader = {
    v: 1,
    grantId: GRANT,
    checkSecret: SECRET,
    userId: ME.id,
    rpId: 'ecms.example.com',
    chunksBuild: null,
    unlockMethod: 'passkey',
    boundCredentialId: 'Y3JlZGVudGlhbC1pZA',
    prfSalt: SALT,
    ...wrapped,
    lastContactServerAt: NOW,
    lastContactDeviceAt: NOW,
    expiresAt: NOW + 72 * 60 * MINUTE,
    highWaterDeviceAt: NOW,
    expired: false,
    idleMinutes: 30,
    failedPinAttempts: 0,
    pinRetryNotBefore: null,
    queueCount: 0,
    ...change,
  };
  await createCopy(header);
  return { header, copyKey };
};

const queryKeyOf = (key: QueryKey): RecordKey => recordKeys.query(hashKey(key));

const databaseNames = async (): Promise<string[]> =>
  (await indexedDB.databases()).map((info) => info.name ?? '');

// ── The cache ───────────────────────────────────────────────────────────────────────────────────

let client: QueryClient;
let persister: Persister | null;
let signedIn: MeDto | null;

const startPersisting = (): Persister => {
  persister = persistQueries(client, { signedInMe: () => signedIn });
  return persister;
};

/** A successful fetch of `key`, as a screen's would be. */
const fetchOk = (key: QueryKey, data: unknown, gcTime?: number): Promise<unknown> =>
  client.fetchQuery({
    queryKey: key,
    queryFn: async () => data,
    ...(gcTime === undefined ? {} : { gcTime }),
  });

const cached = (key: QueryKey): unknown => client.getQueryData(key);

/** Let the success reach the subscription, wait out the debounce, and let the writes land. */
const settle = async (ms = PERSIST_DEBOUNCE_MS): Promise<void> => {
  await vi.advanceTimersByTimeAsync(ms);
  await persister?.settled();
};

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(NOW);
  resetOfflineRegistry();
  registerTestReads();
  // A browser's default: TanStack keeps an unobserved query 5 minutes (in node, where it reads
  // itself as a server, its default is forever, which would hide what `gcTime: Infinity` does).
  client = new QueryClient({ defaultOptions: { queries: { gcTime: 5 * MINUTE } } });
  persister = null;
  signedIn = ME;
});

afterEach(() => {
  persister?.stop();
  client.clear();
  resetOfflineRegistry();
  setAccessToken(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// ── Writing ─────────────────────────────────────────────────────────────────────────────────────

describe('writing', () => {
  it('writes only allowed successful queries, one record per key, stamped with its read’s version', async () => {
    const { copyKey } = await makeTestCopy();
    startPersisting();
    await fetchOk(MINE, { n: 1 });
    await fetchOk(OTHER, { n: 2 });
    await fetchOk(SECRET_KEY, { n: 3 });
    await client
      .fetchQuery({ queryKey: ['test', 'failing'], queryFn: () => Promise.reject(new Error('no')) })
      .catch(() => undefined);
    await settle();
    await vi.advanceTimersByTimeAsync(5_000);
    await fetchOk(MINE, { n: 4 });
    await settle();

    expect(await listRecordKeys('query:')).toEqual([queryKeyOf(MINE), queryKeyOf(OTHER)].sort());
    const mine = await readRecord(queryKeyOf(MINE));
    const other = await readRecord(queryKeyOf(OTHER));
    expect(mine?.shape).toBe(3);
    expect(other?.shape).toBe(1);
    const opened = await openRecord(
      copyKey,
      { grantId: GRANT, recordKey: queryKeyOf(MINE) },
      mine!,
    );
    expect(opened.value).toMatchObject({
      read: 'test.mine',
      query: { queryHash: hashKey(MINE), state: { data: { n: 4 }, status: 'success' } },
    });
  });

  it('writes 2 s after the last success: a burst writes once, with the last data', async () => {
    await makeTestCopy();
    startPersisting();
    await fetchOk(MINE, { n: 1 });
    await vi.advanceTimersByTimeAsync(1_500);
    await fetchOk(MINE, { n: 2 });
    await settle(1_000);
    expect(await listRecordKeys('query:')).toEqual([]);
    await settle(1_000);
    expect(await listRecordKeys('query:')).toEqual([queryKeyOf(MINE)]);
  });

  it('never writes a key no read claims, whatever its data', async () => {
    await makeTestCopy();
    startPersisting();
    await fetchOk(SECRET_KEY, { n: 1 });
    await fetchOk(['test', 'mine', 'more'], { n: 1 });
    await fetchOk(['test'], { n: 1 });
    await settle();
    expect(await listRecordKeys('query:')).toEqual([]);
  });

  it('never writes a gcTime: 0 query, even on the list and still on screen', async () => {
    await makeTestCopy();
    startPersisting();
    // A screen showing a revealed value holds its query while it is open (ADR-034 decision 5).
    const observer = new QueryObserver(client, {
      queryKey: MINE,
      queryFn: async () => ({ revealed: 'value' }),
      gcTime: 0,
    });
    const unsubscribe = observer.subscribe(() => undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(cached(MINE)).toEqual({ revealed: 'value' });
    await settle();
    unsubscribe();
    expect(await listRecordKeys('query:')).toEqual([]);
  });

  it('never writes an allowed query whose refetch failed while its write waited', async () => {
    await makeTestCopy();
    startPersisting();
    await fetchOk(MINE, { n: 1 });
    await vi.advanceTimersByTimeAsync(1_000);
    await client
      .fetchQuery({ queryKey: MINE, queryFn: () => Promise.reject(new Error('down')) })
      .catch(() => undefined);
    // The query holds its earlier data, in error: not a success, so not written.
    expect(client.getQueryState(MINE)?.status).toBe('error');
    expect(cached(MINE)).toEqual({ n: 1 });
    await settle();
    expect(await listRecordKeys('query:')).toEqual([]);
  });

  it('never writes a key that stopped being allowed while its write waited', async () => {
    await makeTestCopy();
    startPersisting();
    const lastSecond = Date.parse('2026-12-15T23:59:59.000Z');
    vi.setSystemTime(lastSecond);
    await fetchOk(dayKey(lastSecond), { day: 15 });
    await settle();
    expect(await listRecordKeys('query:')).toEqual([]);
  });

  it('a cache emptied at sign-in never overwrites a key it has not fetched again', async () => {
    const { copyKey } = await makeTestCopy();
    startPersisting();
    await fetchOk(MINE, { n: 1 });
    await fetchOk(OTHER, { n: 2 });
    await settle();
    const otherBefore = await readRecord(queryKeyOf(OTHER));

    client.clear();
    await settle();
    await fetchOk(MINE, { n: 3 });
    await settle();

    expect(await readRecord(queryKeyOf(OTHER))).toEqual(otherBefore);
    const mine = await readRecord(queryKeyOf(MINE));
    const opened = await openRecord(
      copyKey,
      { grantId: GRANT, recordKey: queryKeyOf(MINE) },
      mine!,
    );
    expect(opened.value).toMatchObject({ query: { state: { data: { n: 3 } } } });
  });

  it('stops writing once stopped, the waiting writes dropped', async () => {
    await makeTestCopy();
    const running = startPersisting();
    await fetchOk(MINE, { n: 1 });
    await vi.advanceTimersByTimeAsync(0);
    running.stop();
    await settle();
    await fetchOk(OTHER, { n: 1 });
    await settle();
    expect(await listRecordKeys('query:')).toEqual([]);
  });
});

describe('nothing is written', () => {
  it('without a copy: no record, and no database made', async () => {
    startPersisting();
    await fetchOk(MINE, { n: 1 });
    await settle();
    expect(await persistMe(ME)).toBe(false);
    expect(await databaseNames()).not.toContain(COPY_DATABASE);
  });

  it("into another account's copy", async () => {
    await makeTestCopy({ userId: 'user-2' });
    startPersisting();
    await fetchOk(MINE, { n: 1 });
    await settle();
    expect(await persistMe(ME)).toBe(false);
    expect(await listRecordKeys('query:')).toEqual([]);
    expect(await readRecord(recordKeys.me)).toBeNull();
  });

  it('with no session live on the page', async () => {
    await makeTestCopy();
    signedIn = null;
    startPersisting();
    await fetchOk(MINE, { n: 1 });
    await settle();
    expect(await listRecordKeys('query:')).toEqual([]);
  });

  it('when the session ends between the success and the write', async () => {
    await makeTestCopy();
    startPersisting();
    await fetchOk(MINE, { n: 1 });
    await vi.advanceTimersByTimeAsync(1_000);
    signedIn = null;
    await settle();
    expect(await listRecordKeys('query:')).toEqual([]);
  });

  it('with offline use off for the account', async () => {
    await makeTestCopy();
    signedIn = { ...ME, offlineEnabled: false };
    startPersisting();
    await fetchOk(MINE, { n: 1 });
    await settle();
    expect(await persistMe({ ...ME, offlineEnabled: false })).toBe(false);
    expect(await listRecordKeys('query:')).toEqual([]);
    expect(await readRecord(recordKeys.me)).toBeNull();
  });

  it('into an expired copy', async () => {
    await makeTestCopy({ expired: true });
    startPersisting();
    await fetchOk(MINE, { n: 1 });
    await settle();
    expect(await persistMe(ME)).toBe(false);
    expect(await listRecordKeys('query:')).toEqual([]);
  });
});

describe('me', () => {
  it('is written stamped with ME_SHAPE_VERSION, and opens as the MeDto', async () => {
    const { copyKey } = await makeTestCopy();
    expect(await persistMe(ME)).toBe(true);
    const envelope = await readRecord(recordKeys.me);
    expect(envelope?.shape).toBe(ME_SHAPE_VERSION);
    const opened = await openRecord(copyKey, { grantId: GRANT, recordKey: 'me' }, envelope!);
    expect(opened.value).toEqual(ME);
  });
});

// ── Reading ─────────────────────────────────────────────────────────────────────────────────────

/** A copy holding `me` and the two test queries, written as the online app writes them. */
const writtenCopy = async (): Promise<CopyKey> => {
  const { copyKey } = await makeTestCopy();
  startPersisting();
  await persistMe(ME);
  await fetchOk(MINE, { n: 1 });
  await fetchOk(OTHER, { n: 2 });
  await settle();
  persister?.stop();
  client.clear();
  return copyKey;
};

/** Put a row into `records` as another build might have, past the store's own checks. */
const rawPut = async (key: string, value: unknown): Promise<void> => {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(COPY_DATABASE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('records', 'readwrite');
    tx.objectStore('records').put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
};

/** The header as stored. */
const storedHeader = async (): Promise<CopyHeader> => {
  const header = await readHeader();
  if (header === null) throw new Error('no copy');
  return header;
};

describe('hydration', () => {
  it('puts every declared record back, and answers me', async () => {
    const copyKey = await writtenCopy();
    const outcome = await hydrateCopy(client, copyKey);
    expect(outcome).toEqual({
      outcome: 'opened',
      me: ME,
      hydrated: [queryKeyOf(MINE), queryKeyOf(OTHER)].sort(),
      notHydrated: [],
    });
    expect(cached(MINE)).toEqual({ n: 1 });
    expect(cached(OTHER)).toEqual({ n: 2 });
  });

  it('leaves out a record whose version this build does not declare, and keeps the others', async () => {
    const copyKey = await writtenCopy();
    registerTestReads({ mine: 4 });
    const outcome = await hydrateCopy(client, copyKey);
    expect(outcome).toMatchObject({ outcome: 'opened', notHydrated: [queryKeyOf(MINE)] });
    expect(cached(MINE)).toBeUndefined();
    expect(cached(OTHER)).toEqual({ n: 2 });
    expect(await readRecord(queryKeyOf(MINE))).not.toBeNull();
  });

  it('leaves out a record whose read is gone, or no longer claims its key', async () => {
    const copyKey = await writtenCopy();
    resetOfflineRegistry();
    registerOfflineReads([testRead('test.other', 1, exactly(['test', 'renamed']))]);
    const outcome = await hydrateCopy(client, copyKey);
    expect(outcome).toMatchObject({ outcome: 'opened', hydrated: [] });
    expect(cached(MINE)).toBeUndefined();
    expect(cached(OTHER)).toBeUndefined();
  });

  it('keeps the copy locked with afterUpdate when me’s version is not declared', async () => {
    const copyKey = await writtenCopy();
    const envelope = await sealRecord(
      (await storedHeader()).publicKeyJwk,
      { grantId: GRANT, recordKey: 'me' },
      ME_SHAPE_VERSION + 1,
      ME,
    );
    await writeRecord(recordKeys.me, envelope);
    expect(await hydrateCopy(client, copyKey)).toEqual({ outcome: 'afterUpdate' });
    expect(client.getQueryCache().getAll()).toEqual([]);
  });

  it('shows nothing without a me record of this account', async () => {
    const { copyKey, header } = await makeTestCopy();
    expect(await hydrateCopy(client, copyKey)).toEqual({ outcome: 'notSaved' });
    const theirs = await sealRecord(
      header.publicKeyJwk,
      { grantId: GRANT, recordKey: 'me' },
      ME_SHAPE_VERSION,
      { ...ME, id: 'user-2' },
    );
    await writeRecord(recordKeys.me, theirs);
    expect(await hydrateCopy(client, copyKey)).toEqual({ outcome: 'notSaved' });
  });

  it('answers noCopy on a phone with no copy', async () => {
    const { copyKey } = await makeCopyKey(await kekFromPrf(PRF, SALT));
    expect(await hydrateCopy(client, copyKey)).toEqual({ outcome: 'noCopy' });
  });

  it("restores yesterday's moving key under its own key: its read is asked about the write", async () => {
    const { copyKey } = await makeTestCopy();
    startPersisting();
    await persistMe(ME);
    await fetchOk(dayKey(NOW), { day: 1 });
    await settle();
    persister?.stop();
    client.clear();

    vi.setSystemTime(NOW + DAY);
    const outcome = await hydrateCopy(client, copyKey);
    expect(outcome).toMatchObject({ outcome: 'opened', hydrated: [queryKeyOf(dayKey(NOW))] });
    expect(cached(dayKey(NOW))).toEqual({ day: 1 });
  });

  it('keeps a hydrated query with no observer past 5 minutes, and the lock’s clear removes it', async () => {
    const copyKey = await writtenCopy();
    await hydrateCopy(client, copyKey);
    await fetchOk(['test', 'plain'], { n: 9 });

    // A screen that read it and was left: an observer with the default 5 minutes, gone.
    const observer = new QueryObserver(client, {
      queryKey: MINE,
      enabled: false,
      gcTime: 5 * MINUTE,
    });
    const unsubscribe = observer.subscribe(() => undefined);
    unsubscribe();
    await vi.advanceTimersByTimeAsync(6 * MINUTE);

    expect(cached(MINE)).toEqual({ n: 1 });
    expect(cached(OTHER)).toEqual({ n: 2 });
    // The same cache collects an ordinary query left with no observer after its 5 minutes.
    expect(cached(['test', 'plain'])).toBeUndefined();

    client.clear();
    expect(cached(MINE)).toBeUndefined();
    expect(cached(OTHER)).toBeUndefined();
  });

  it('does not open a record moved to another key, or under another grant', async () => {
    const copyKey = await writtenCopy();
    const mine = await readRecord(queryKeyOf(MINE));
    await writeRecord(queryKeyOf(OTHER), mine!);

    const outcome = await hydrateCopy(client, copyKey);
    expect(outcome).toMatchObject({
      outcome: 'opened',
      hydrated: [queryKeyOf(MINE)],
      notHydrated: [queryKeyOf(OTHER)],
    });
    expect(cached(OTHER)).toBeUndefined();
    await expect(
      openRecord(
        copyKey,
        { grantId: '65f0c0ffee0000000000ffff', recordKey: queryKeyOf(MINE) },
        mine!,
      ),
    ).rejects.toBeInstanceOf(CopyCryptoError);
    await expect(
      openRecord(copyKey, { grantId: GRANT, recordKey: queryKeyOf(OTHER) }, mine!),
    ).rejects.toBeInstanceOf(CopyCryptoError);
  });

  it('does not open records with another copy key', async () => {
    await writtenCopy();
    const { copyKey: another } = await makeCopyKey(await kekFromPrf(PRF, SALT));
    expect(await hydrateCopy(client, another)).toEqual({ outcome: 'notSaved' });
    expect(client.getQueryCache().getAll()).toEqual([]);
  });

  it('leaves out a record another read now claims: its entry is the read whose id it sealed', async () => {
    const copyKey = await writtenCopy();
    resetOfflineRegistry();
    // The same key, at the same version, under another read id.
    registerOfflineReads([
      testRead('test.renamed', 3, exactly(MINE)),
      testRead('test.other', 1, exactly(OTHER)),
    ]);
    const outcome = await hydrateCopy(client, copyKey);
    expect(outcome).toMatchObject({
      outcome: 'opened',
      hydrated: [queryKeyOf(OTHER)],
      notHydrated: [queryKeyOf(MINE)],
    });
    expect(cached(MINE)).toBeUndefined();
    expect(cached(OTHER)).toEqual({ n: 2 });
  });

  it('leaves out a record whose query had not succeeded', async () => {
    const copyKey = await writtenCopy();
    const header = await storedHeader();
    const key = queryKeyOf(MINE);
    const binding = { grantId: GRANT, recordKey: key };
    const { value } = await openRecord(copyKey, binding, (await readRecord(key))!);
    const record = value as { query: { state: Record<string, unknown> } };
    const failed = {
      ...record,
      query: { ...record.query, state: { ...record.query.state, status: 'error' } },
    };
    await writeRecord(key, await sealRecord(header.publicKeyJwk, binding, 3, failed));

    const outcome = await hydrateCopy(client, copyKey);
    expect(outcome).toMatchObject({
      outcome: 'opened',
      hydrated: [queryKeyOf(OTHER)],
      notHydrated: [key],
    });
    expect(cached(MINE)).toBeUndefined();
  });

  it('passes over a record in an envelope this build cannot read, and keeps it stored', async () => {
    const copyKey = await writtenCopy();
    // A later build's envelope, written while online before this build's shell was swapped.
    const newer = { v: 2, shape: 1, enc: new Uint8Array(65), ct: new Uint8Array(40) };
    await rawPut(queryKeyOf(OTHER), newer);

    const outcome = await hydrateCopy(client, copyKey);
    expect(outcome).toMatchObject({
      outcome: 'opened',
      hydrated: [queryKeyOf(MINE)],
      notHydrated: [queryKeyOf(OTHER)],
    });
    expect(cached(MINE)).toEqual({ n: 1 });
    expect(cached(OTHER)).toBeUndefined();
    expect(await listRecordKeys('query:')).toContain(queryKeyOf(OTHER));
  });

  it('keeps the copy locked with afterUpdate when me is in an envelope this build cannot read', async () => {
    const copyKey = await writtenCopy();
    await rawPut(recordKeys.me, {
      v: 2,
      shape: 1,
      enc: new Uint8Array(65),
      ct: new Uint8Array(40),
    });
    expect(await hydrateCopy(client, copyKey)).toEqual({ outcome: 'afterUpdate' });
    expect(client.getQueryCache().getAll()).toEqual([]);
  });
});

// ── The sweep ───────────────────────────────────────────────────────────────────────────────────

describe('the sweep', () => {
  it('deletes the records the allow-list no longer claims, and nothing else', async () => {
    await makeTestCopy();
    startPersisting();
    await persistMe(ME);
    await fetchOk(MINE, { n: 1 });
    await fetchOk(dayKey(NOW), { day: 1 });
    await settle();

    expect(await sweepRecords(ME, NOW)).toEqual([]);
    expect(await sweepRecords(ME, NOW + DAY)).toEqual([queryKeyOf(dayKey(NOW))]);
    expect(await listRecordKeys('query:')).toEqual([queryKeyOf(MINE)]);
    expect(await readRecord(recordKeys.me)).not.toBeNull();
  });

  it("touches another account's copy not at all", async () => {
    await makeTestCopy();
    startPersisting();
    await fetchOk(dayKey(NOW), { day: 1 });
    await settle();
    expect(await sweepRecords({ ...ME, id: 'user-2' }, NOW + DAY)).toEqual([]);
    expect(await listRecordKeys('query:')).toEqual([queryKeyOf(dayKey(NOW))]);
  });
});

// ── Never stored ────────────────────────────────────────────────────────────────────────────────

/** Every store of the copy's database, read raw: key and value of each row. */
const rawCopy = async (): Promise<unknown[]> => {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(COPY_DATABASE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const rows: unknown[] = [];
  for (const store of Array.from(db.objectStoreNames)) {
    const [keys, values] = await new Promise<[IDBValidKey[], unknown[]]>((resolve, reject) => {
      const tx = db.transaction(store, 'readonly');
      const keysRequest = tx.objectStore(store).getAllKeys();
      const valuesRequest = tx.objectStore(store).getAll();
      tx.oncomplete = () => resolve([keysRequest.result, valuesRequest.result]);
      tx.onerror = () => reject(tx.error);
    });
    keys.forEach((key, at) => rows.push({ store, key, value: values[at] }));
  }
  db.close();
  return rows;
};

/** Every string and every byte array in `value`, at any depth. */
const leaves = (value: unknown, found: { strings: string[]; bytes: Uint8Array[] }): void => {
  if (typeof value === 'string') found.strings.push(value);
  else if (value instanceof Uint8Array) found.bytes.push(value);
  else if (value instanceof ArrayBuffer) found.bytes.push(new Uint8Array(value));
  else if (Array.isArray(value)) value.forEach((item) => leaves(item, found));
  else if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach((item) => leaves(item, found));
  }
};

const holds = (haystack: Uint8Array, needle: Uint8Array): boolean => {
  outer: for (let at = 0; at + needle.length <= haystack.length; at += 1) {
    for (let index = 0; index < needle.length; index += 1) {
      if (haystack[at + index] !== needle[index]) continue outer;
    }
    return true;
  }
  return false;
};

/** The KEK's bytes, derived again here with an extractable key (the app's never is). */
const kekBytes = async (): Promise<Bytes> => {
  const ikm = await crypto.subtle.importKey('raw', PRF, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: SALT, info: utf8('ecms-offline-kek-v1') },
      ikm,
      256,
    ),
  );
};

describe('never stored (§3.5)', () => {
  it('no token, no PRF output, no KEK, and no response in plain text: the raw database', async () => {
    setAccessToken(TOKEN);
    await makeTestCopy();
    startPersisting();
    await persistMe(ME);
    await fetchOk(MINE, {
      note: 'MARKER-RESPONSE-MINE',
      nested: { deep: ['MARKER-RESPONSE-DEEP'] },
    });
    await fetchOk(OTHER, { note: 'MARKER-RESPONSE-OTHER' });
    await settle();

    const rows = await rawCopy();
    // Not vacuous: the header, me and both queries are there.
    expect(rows).toHaveLength(4);
    const found = { strings: [] as string[], bytes: [] as Uint8Array[] };
    leaves(rows, found);

    // The token, every response's text, and `me`'s own fields (its name, email, permissions).
    const plain = [TOKEN, 'MARKER', ME.email ?? '', 'leave.view', '"note"'];
    for (const text of plain) {
      expect(
        found.strings.filter((string) => string.includes(text)),
        text,
      ).toEqual([]);
      expect(
        found.bytes.some((bytes) => holds(bytes, utf8(text))),
        text,
      ).toBe(false);
    }
    const kek = await kekBytes();
    for (const secret of [PRF, kek]) {
      expect(found.bytes.some((bytes) => holds(bytes, secret))).toBe(false);
    }

    // The header holds what §3.5 lists, in plain text, and no name or response.
    const header = rows.find((row) => (row as { store: string }).store === 'header') as {
      value: Record<string, unknown>;
    };
    expect(Object.keys(header.value).sort()).toEqual(
      [
        'v',
        'grantId',
        'checkSecret',
        'userId',
        'rpId',
        'chunksBuild',
        'unlockMethod',
        'boundCredentialId',
        'prfSalt',
        'wrappedPrivateKey',
        'wrapIv',
        'publicKeyJwk',
        'lastContactServerAt',
        'lastContactDeviceAt',
        'expiresAt',
        'highWaterDeviceAt',
        'expired',
        'idleMinutes',
        'failedPinAttempts',
        'pinRetryNotBefore',
        'queueCount',
      ].sort(),
    );
    expect(Object.keys(header.value.publicKeyJwk as object).sort()).toEqual([
      'crv',
      'kty',
      'x',
      'y',
    ]);

    // Every record is an envelope and nothing else.
    for (const row of rows as Array<{ store: string; value: Record<string, unknown> }>) {
      if (row.store !== 'records') continue;
      expect(Object.keys(row.value).sort()).toEqual(['ct', 'enc', 'shape', 'v']);
    }
  });
});
