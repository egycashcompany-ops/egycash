// Keeping the copy (offline-mode design §3.6, ADR-043 decision 3): what the online app writes into
// it, and what an unlock puts back into the cache.
//
// TANSTACK'S OWN `dehydrate`/`hydrate` on the one `QueryClient` (ADR-013: TanStack Query is the
// only cache of server state). Each allow-listed query is its own record, `query:<queryHash>`,
// sealed to the copy's public key (`copy-crypto.ts`) and stamped with its read's shape version, so:
//   · writing needs no unlock: the online app keeps the copy fresh on every successful fetch;
//   · a cache emptied at sign-in (`LoginPage.finish` clears it) never overwrites a record: a key is
//     written only when it was fetched again;
//   · a record is restored only after an unlock, and only at a version this build declares.
//
// WRITING (`persistQueries`). On a cache success for a key the allow-list claims, wait 2 s, then
// dehydrate that one query and write its record. Nothing is written unless all of these hold at the
// moment of the write: a session is live (`signedInMe`), offline use is on for its account
// (`me.offlineEnabled`), this phone holds a copy (the header), the copy is that account's
// (`header.userId === me.id`: one copy per phone, and another account never writes into it), it is
// not expired (§3.9: the reads were deleted, and they are rebuilt only once the flag is cleared),
// exactly one registered read claims the key, the query succeeded, and it is not a `gcTime: 0`
// query (ADR-034 decision 5: nothing caches a revealed value). With no copy on the phone nothing is
// created: `copy-store.ts` opens the database without making it.
//
// `me` is written by `persistMe` at every bootstrap and sign-in (S3a.4 calls it), stamped with
// `ME_SHAPE_VERSION`, under the same conditions.
//
// What a query record seals: the read that wrote it, the phone's time of the write, and TanStack's
// dehydrated query (its key, hash and state). The read and the time are inside, not in the clear,
// because the envelope is fixed at `{ v, shape, enc, ct }` (§3.5); they are what hydration needs
// to find the record's read when its key is a moving one (yesterday's `thisMonth`).
//
// READING (`hydrateCopy`, after an unlock; S3a.3 calls it). `me` first: missing or not opening, the
// copy has nothing to show (`notSaved`); at a version this build does not declare, or in an
// envelope it cannot read, it stays locked (`afterUpdate`) until an online open with a session
// writes it again. Then each query record that opens is hydrated when its read is registered,
// declares the record's version, and claimed its key for this `me` when it was written; any other,
// an envelope this build cannot read included, is left unhydrated (its page shows `notSaved`) and
// stays stored: one record never fails the whole unlock. Hydrated queries get `gcTime: Infinity`, so one with no observer is never
// collected while the copy is open; the lock's `queryClient.clear()` removes them (§3.4).
//
// THE SWEEP (`sweepRecords`, after a prefetch): records whose key the allow-list no longer claims
// (a month that has left the window) are deleted. The key is read from the record's own key, so the
// sweep needs no unlock. The prefetch first writes the records of what it fetched itself
// (`writeQueryRecordNow`, at the moment it then sweeps at), and sweeps only once every one of them
// is written, those of keys the allow-list claimed when it started included (`prefetch.ts`), so a
// sweep never leaves the copy without the current month.
//
// Every write of a query record, the persister's and the prefetch's, goes through one chain per
// key, so two writes of the same key never land out of order.
import { type MeDto } from '@ecms/contracts';
import {
  dehydrate,
  hashKey,
  hydrate,
  type DehydratedState,
  type Query,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { ME_SHAPE_VERSION, isAllowed, offlineReadFor } from './allow-list';
import {
  CopyCryptoError,
  openRecord,
  sealRecord,
  type CopyKey,
  type RecordEnvelope,
} from './copy-crypto';
import {
  CopyStoreError,
  deleteRecords,
  listRecordKeys,
  readHeader,
  readRecord,
  readRecordRows,
  recordKeys,
  writeRecord,
  type CopyHeader,
  type RecordKey,
} from './copy-store';

/** How long a success waits before its record is written: a burst of refetches writes once. */
export const PERSIST_DEBOUNCE_MS = 2_000;

/** What TanStack's `dehydrate` gives for one query. */
type DehydratedQuery = DehydratedState['queries'][number];

/** What a query record seals (see WRITING, above). */
interface QueryRecord {
  /** The id of the read that claimed the key when it was written. */
  read: string;
  /** This phone's time of the write: the moment the read is asked about at hydration. */
  writtenAt: number;
  query: DehydratedQuery;
}

const QUERY_PREFIX = 'query:';

/** Whether the copy on this phone takes a write for `me` (see WRITING, above). */
const copyTakes = (header: CopyHeader | null, me: MeDto): header is CopyHeader =>
  header !== null && header.userId === me.id && !header.expired && me.offlineEnabled === true;

/** A query the copy may hold, as it stands now. */
const persistable = (query: Query, me: MeDto, now: number): boolean =>
  query.state.status === 'success' &&
  query.state.data !== undefined &&
  query.gcTime !== 0 &&
  isAllowed(query.queryKey, me, now);

/** Write an envelope, unless the copy was wiped meanwhile: answers whether it was written. */
const writeIfCopy = async (key: RecordKey, envelope: RecordEnvelope): Promise<boolean> => {
  try {
    await writeRecord(key, envelope);
    return true;
  } catch (error) {
    if (error instanceof CopyStoreError && error.failure === 'noCopy') return false;
    throw error;
  }
};

/** Write one query's record, if the copy takes it: answers whether it was written. */
const writeQueryRecordAt = async (
  client: QueryClient,
  queryHash: string,
  me: MeDto,
  now: number,
): Promise<boolean> => {
  const header = await readHeader();
  if (!copyTakes(header, me)) return false;
  const [query] = dehydrate(client, {
    shouldDehydrateQuery: (held) => held.queryHash === queryHash && persistable(held, me, now),
    shouldDehydrateMutation: () => false,
  }).queries;
  const read = query === undefined ? null : offlineReadFor(query.queryKey, me, now);
  if (query === undefined || read === null) return false;
  const recordKey = recordKeys.query(queryHash);
  const record: QueryRecord = { read: read.id, writtenAt: now, query };
  const envelope = await sealRecord(
    header.publicKeyJwk,
    { grantId: header.grantId, recordKey },
    read.shapeVersion,
    record,
  );
  return writeIfCopy(recordKey, envelope);
};

// One chain per key, shared by every writer (see THE SWEEP, above).
const chains = new Map<string, Promise<void>>();

/** Run `write` once every earlier write of `queryHash` has finished, failed or not. */
const inKeyOrder = (queryHash: string, write: () => Promise<boolean>): Promise<boolean> => {
  const result = (chains.get(queryHash) ?? Promise.resolve()).then(write);
  const done = result.then(
    () => undefined,
    () => undefined,
  );
  chains.set(queryHash, done);
  void done.then(() => {
    if (chains.get(queryHash) === done) chains.delete(queryHash);
  });
  return result;
};

/**
 * Write one query's record now, for `me` at `now`, under the same conditions as the persister's
 * writes and in the same per-key order (the prefetch, before its sweep): answers whether it was
 * written. The session is the caller's to have checked, as for `persistMe`: the prefetch runs for
 * the session's account and writes right after its own fetches. A write that fails for another
 * reason than a missing copy rejects.
 */
export const writeQueryRecordNow = (
  client: QueryClient,
  queryHash: string,
  me: MeDto,
  now: number,
): Promise<boolean> => inKeyOrder(queryHash, () => writeQueryRecordAt(client, queryHash, me, now));

export interface PersistOptions {
  /** The account whose session is live on this page, or null: nothing is written without one. */
  signedInMe: () => MeDto | null;
  /** The clock, ms since the epoch. */
  now?: () => number;
  /** A write that failed for another reason than a missing copy. The next success writes again. */
  onError?: (error: unknown) => void;
}

export interface Persister {
  /** Stop listening and drop the writes still waiting; one already under way finishes. */
  stop: () => void;
  /** Settles once every write under way has finished. */
  settled: () => Promise<void>;
}

/** Start writing allow-listed successes into the copy (see WRITING, above). */
export const persistQueries = (client: QueryClient, options: PersistOptions): Persister => {
  const now = options.now ?? Date.now;
  const onError = options.onError ?? (() => undefined);
  const waiting = new Map<string, ReturnType<typeof setTimeout>>();
  const underWay = new Set<Promise<void>>();

  const write = (queryHash: string): void => {
    const me = options.signedInMe();
    if (me === null) return;
    // The clock is read when the write's turn comes, after the earlier writes of the key.
    const run = (): Promise<boolean> => writeQueryRecordAt(client, queryHash, me, now());
    const next = inKeyOrder(queryHash, run).then(() => undefined, onError);
    underWay.add(next);
    void next.then(() => underWay.delete(next));
  };

  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success') return;
    const me = options.signedInMe();
    if (me === null || me.offlineEnabled !== true) return;
    if (!isAllowed(event.query.queryKey, me, now())) return;
    const { queryHash } = event.query;
    clearTimeout(waiting.get(queryHash));
    waiting.set(
      queryHash,
      setTimeout(() => {
        waiting.delete(queryHash);
        write(queryHash);
      }, PERSIST_DEBOUNCE_MS),
    );
  });

  return {
    stop: () => {
      unsubscribe();
      for (const timer of waiting.values()) clearTimeout(timer);
      waiting.clear();
    },
    settled: async () => {
      await Promise.all([...underWay]);
    },
  };
};

/**
 * Write the `me` record (at a bootstrap or a sign-in), stamped with `ME_SHAPE_VERSION`, if the copy
 * takes it: answers whether it was written.
 */
export const persistMe = async (me: MeDto): Promise<boolean> => {
  if (me.offlineEnabled !== true) return false;
  const header = await readHeader();
  if (!copyTakes(header, me)) return false;
  const envelope = await sealRecord(
    header.publicKeyJwk,
    { grantId: header.grantId, recordKey: recordKeys.me },
    ME_SHAPE_VERSION,
    me,
  );
  return writeIfCopy(recordKeys.me, envelope);
};

/** The query key a record is stored under, read back from its hash; null for a key of no query. */
const queryKeyOfRecord = (key: RecordKey): QueryKey | null => {
  if (!key.startsWith(QUERY_PREFIX)) return null;
  try {
    const parsed: unknown = JSON.parse(key.slice(QUERY_PREFIX.length));
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

/**
 * Delete the query records the allow-list no longer claims for `me` at `now` (see THE SWEEP,
 * above): answers the keys deleted. Nothing when the copy is not `me`'s.
 */
export const sweepRecords = async (me: MeDto, now: number): Promise<RecordKey[]> => {
  const header = await readHeader();
  if (header === null || header.userId !== me.id) return [];
  const gone = (await listRecordKeys(QUERY_PREFIX)).filter((key) => {
    const queryKey = queryKeyOfRecord(key);
    return queryKey === null || !isAllowed(queryKey, me, now);
  });
  if (gone.length > 0) await deleteRecords(gone);
  return gone;
};

// ── Hydration ───────────────────────────────────────────────────────────────────────────────────

export type HydrationOutcome =
  /** This phone holds no copy. */
  | { outcome: 'noCopy' }
  /** No `me` record of this copy's account opens: the copy has nothing to show. */
  | { outcome: 'notSaved' }
  /** `me` was written at a version this build does not declare: the copy stays locked. */
  | { outcome: 'afterUpdate' }
  /** `me`, and the query records that were hydrated and those that were not. */
  | { outcome: 'opened'; me: MeDto; hydrated: RecordKey[]; notHydrated: RecordKey[] };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Whether a sealed value has a query record's form. */
const isQueryRecord = (value: unknown): value is QueryRecord => {
  if (!isObject(value) || !isObject(value.query) || !isObject(value.query.state)) return false;
  return (
    typeof value.read === 'string' &&
    typeof value.writtenAt === 'number' &&
    Number.isFinite(value.writtenAt) &&
    Array.isArray(value.query.queryKey) &&
    typeof value.query.queryHash === 'string'
  );
};

/** The record's opened value, or null when it does not open under this copy key and binding. */
const opened = async (
  copyKey: CopyKey,
  header: CopyHeader,
  key: RecordKey,
  envelope: RecordEnvelope,
): Promise<unknown> => {
  try {
    return (await openRecord(copyKey, { grantId: header.grantId, recordKey: key }, envelope)).value;
  } catch (error) {
    if (error instanceof CopyCryptoError) return null;
    throw error;
  }
};

/** The dehydrated query a record holds, when this build hydrates it for `me`; otherwise null. */
const hydratable = async (
  copyKey: CopyKey,
  header: CopyHeader,
  me: MeDto,
  key: RecordKey,
  envelope: RecordEnvelope,
): Promise<DehydratedQuery | null> => {
  const record = await opened(copyKey, header, key, envelope);
  if (!isQueryRecord(record)) return null;
  const { query } = record;
  const queryHash = key.slice(QUERY_PREFIX.length);
  if (query.queryHash !== queryHash || hashKey(query.queryKey) !== queryHash) return null;
  const read = offlineReadFor(query.queryKey, me, record.writtenAt);
  if (read === null || read.id !== record.read || read.shapeVersion !== envelope.shape) return null;
  if (query.state.status !== 'success' || query.state.data === undefined) return null;
  return query;
};

/**
 * After an unlock: open `me` and the query records with the copy key and put what this build
 * declares into the cache (see READING, above).
 */
export const hydrateCopy = async (
  client: QueryClient,
  copyKey: CopyKey,
): Promise<HydrationOutcome> => {
  const header = await readHeader();
  if (header === null) return { outcome: 'noCopy' };
  let meEnvelope: RecordEnvelope | null;
  try {
    meEnvelope = await readRecord(recordKeys.me);
  } catch (error) {
    // A `me` this build cannot read at all (another envelope version): as one of a version it
    // does not declare, the copy stays locked until an online open writes it again.
    if (error instanceof CopyStoreError && error.failure === 'format') {
      return { outcome: 'afterUpdate' };
    }
    throw error;
  }
  if (meEnvelope === null) return { outcome: 'notSaved' };
  if (meEnvelope.shape !== ME_SHAPE_VERSION) return { outcome: 'afterUpdate' };
  const meValue = await opened(copyKey, header, recordKeys.me, meEnvelope);
  if (!isObject(meValue) || meValue.id !== header.userId) return { outcome: 'notSaved' };
  const me = meValue as unknown as MeDto;

  const queries: DehydratedQuery[] = [];
  const hydrated: RecordKey[] = [];
  const notHydrated: RecordKey[] = [];
  for (const { key, envelope } of await readRecordRows(QUERY_PREFIX)) {
    const query = envelope === null ? null : await hydratable(copyKey, header, me, key, envelope);
    if (query === null) {
      notHydrated.push(key);
    } else {
      queries.push(query);
      hydrated.push(key);
    }
  }
  hydrate(
    client,
    { mutations: [], queries },
    { defaultOptions: { queries: { gcTime: Infinity } } },
  );
  return { outcome: 'opened', me, hydrated, notHydrated };
};
