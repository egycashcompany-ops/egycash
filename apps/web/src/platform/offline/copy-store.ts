// The copy's storage (offline-mode design §3.5, ADR-043 decision 4): the `ecms-offline` database,
// reached through `shared/lib/idb.ts`, the app's one door to IndexedDB.
//
// Schema v1, made from nothing (version 0) and from nothing else:
//   · `header`  — one row (key `header`), in plain text: the account and grant ids, the grant's
//                 check secret, key material, timing fields and the count of queued forms; no API
//                 response and no name (`CopyHeader`). A header with any other field, or a key
//                 that is not exactly the public half, is refused (`isCopyHeader`);
//   · `records` — record key → envelope `{ v: 1, shape, enc, ct }`, sealed by `copy-crypto.ts`;
//                 the keys are `me`, `query:<queryHash>`, `queue:<uuid>` and `draft:<kind>`.
//
// NOTHING HERE MAKES A COPY BY ACCIDENT. Only `createCopy` (enrolment) creates the database. Every
// other call opens it without creating it: on a phone with no copy a read answers null or nothing,
// a delete does nothing, and a record write is refused (`noCopy`), so no path leaves a database or
// a record on a phone that never enrolled. A record is written only beside a header, in the
// transaction that reads it.
//
// A COPY'S IDENTITY IS FIXED AT ENROLMENT: its grant, account, method, salts and key material.
// `updateHeader` changes only what moves during its life (the contact times, the expiry, the
// inactivity window, the PIN counters, the chunk build and the queue count). Changing the method
// is turning offline use off and on again (§3.3), which wipes and makes a new copy. The PIN's
// PBKDF2 count (`pbkdf2Iterations`) is fixed with it, so a later change of the floor locks no one
// out: the copy always opens with the count it was made with (S3b, `pin.ts`).
//
// THE METHOD DECIDES WHICH KEY FIELDS A HEADER HOLDS (`isCopyHeader`), both ways: a fingerprint
// copy holds `rpId`, `boundCredentialId` and `prfSalt`, and nothing of the PIN; a PIN copy holds a
// 32-byte `pinSalt` and a whole `pbkdf2Iterations` of at least 1, and nothing of the passkey.
//
// THE COUNT OF QUEUED FORMS (`header.queueCount`, S4) is kept here, never by a caller: the send
// queue writes and deletes its `queue:<uuid>` records through `writeQueueRecord` and
// `deleteQueueRecords`, each of which counts the queue's records again in its own transaction and
// writes that count into the header, so the plain header the unlock screen reads always says how
// many forms wait, whoever wrote or sent them.
//
// Each call opens a connection of its own and closes it after, so a wipe in another tab, which
// deletes the database, never waits on a connection held here.
import { OFFLINE_UNLOCK_METHODS, type OfflineUnlockMethod } from '@ecms/contracts';
import { deleteDatabase, inTransaction, openDatabase, type IdbUpgrade } from '../../shared/lib/idb';
import { PIN_SALT_BYTES, isRecordEnvelope, type Bytes, type RecordEnvelope } from './copy-crypto';

/** The copy's database. Only `platform/offline` names it (the guard of §6). */
export const COPY_DATABASE = 'ecms-offline';
const COPY_DATABASE_VERSION = 1;
const HEADER_STORE = 'header';
const RECORD_STORE = 'records';
/** The header store's one row. */
const HEADER_ROW = 'header';

export const HEADER_VERSION = 1;

/** The header (§3.5). Times are milliseconds since the epoch. */
export interface CopyHeader {
  v: typeof HEADER_VERSION;
  grantId: string;
  /** The grant's bearer secret (§3.8), kept for the check and the wipe report. */
  checkSecret: string;
  userId: string;
  /** The passkeys' relying party: a fingerprint copy's only (`prf.ts`). */
  rpId?: string;
  /** The build whose offline chunks were all fetched (§3.6); null until a warm finishes. */
  chunksBuild: string | null;
  unlockMethod: OfflineUnlockMethod;
  /** A fingerprint copy's: the passkey whose PRF result releases the KEK, and its PRF salt. */
  boundCredentialId?: string;
  prfSalt?: Bytes;
  /** A PIN copy's (S3b): the PBKDF2 salt (32 bytes) and the count calibrated when it was made. */
  pinSalt?: Bytes;
  pbkdf2Iterations?: number;
  wrappedPrivateKey: Bytes;
  wrapIv: Bytes;
  publicKeyJwk: JsonWebKey;
  lastContactServerAt: number;
  lastContactDeviceAt: number;
  expiresAt: number;
  highWaterDeviceAt: number;
  expired: boolean;
  idleMinutes: number;
  failedPinAttempts: number;
  pinRetryNotBefore: number | null;
  queueCount: number;
}

/** The header's fields that move during a copy's life; the rest are fixed at enrolment. */
const MUTABLE_HEADER_FIELDS = [
  'chunksBuild',
  'lastContactServerAt',
  'lastContactDeviceAt',
  'expiresAt',
  'highWaterDeviceAt',
  'expired',
  'idleMinutes',
  'failedPinAttempts',
  'pinRetryNotBefore',
  'queueCount',
] as const satisfies ReadonlyArray<keyof CopyHeader>;

export type MutableHeaderField = (typeof MUTABLE_HEADER_FIELDS)[number];
export type HeaderUpdate = Partial<Pick<CopyHeader, MutableHeaderField>>;

/** A record's key in the `records` store (§3.5). */
export type RecordKey = 'me' | `query:${string}` | `queue:${string}` | `draft:${string}`;
export type RecordKeyPrefix = 'query:' | 'queue:' | 'draft:';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DRAFT_KIND = /^[A-Za-z][A-Za-z0-9]*$/;

/** Whether `value` is a key the `records` store holds: one of the four forms, and nothing else. */
export const isRecordKey = (value: unknown): value is RecordKey => {
  if (typeof value !== 'string') return false;
  if (value === 'me') return true;
  if (value.startsWith('query:')) return value.length > 'query:'.length;
  if (value.startsWith('queue:')) return UUID.test(value.slice('queue:'.length));
  if (value.startsWith('draft:')) return DRAFT_KIND.test(value.slice('draft:'.length));
  return false;
};

const checkedKey = (key: string): RecordKey => {
  if (!isRecordKey(key)) throw new TypeError(`Not a record key: ${key}`);
  return key;
};

/** The record keys, built: `me`, one allow-listed query, one queued form, one form's draft. */
export const recordKeys = {
  me: 'me',
  query: (queryHash: string): RecordKey => checkedKey(`query:${queryHash}`),
  queue: (itemId: string): RecordKey => checkedKey(`queue:${itemId}`),
  draft: (kind: string): RecordKey => checkedKey(`draft:${kind}`),
} as const;

export type CopyStoreFailure =
  /** `createCopy` found a copy already on the phone: one copy per phone, wiped before another. */
  | 'exists'
  /** A record was to be written with no copy on the phone. */
  | 'noCopy'
  /** What the database holds is not a header or an envelope this build reads. */
  | 'format';

const FAILURE_MESSAGES: Record<CopyStoreFailure, string> = {
  exists: 'This phone already holds a saved copy.',
  noCopy: 'This phone holds no saved copy.',
  format: 'The saved copy holds data this version does not read.',
};

export class CopyStoreError extends Error {
  readonly failure: CopyStoreFailure;

  constructor(failure: CopyStoreFailure) {
    super(FAILURE_MESSAGES[failure]);
    this.name = 'CopyStoreError';
    this.failure = failure;
  }
}

// ── The header's form ───────────────────────────────────────────────────────────────────────────

const isBytes = (value: unknown): boolean => value instanceof Uint8Array;
const isTime = (value: unknown): boolean => typeof value === 'number' && Number.isFinite(value);
const isCount = (value: unknown): boolean =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const isText = (value: unknown): boolean => typeof value === 'string' && value !== '';
const optional = (value: unknown, test: (value: unknown) => boolean): boolean =>
  value === undefined || test(value);

/** Every field a header may have (`CopyHeader`): it is stored in plain text, so nothing else. */
const HEADER_FIELDS = [
  'v',
  'grantId',
  'checkSecret',
  'userId',
  'rpId',
  'chunksBuild',
  'unlockMethod',
  'boundCredentialId',
  'prfSalt',
  'pinSalt',
  'pbkdf2Iterations',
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
] as const satisfies ReadonlyArray<keyof CopyHeader>;

/** The public half and nothing else: `{ kty: 'EC', crv: 'P-256', x, y }`, never `d`. */
const isPublicJwk = (value: unknown): boolean => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const jwk = value as Record<string, unknown>;
  return (
    Object.keys(jwk).length === 4 &&
    jwk.kty === 'EC' &&
    jwk.crv === 'P-256' &&
    isText(jwk.x) &&
    isText(jwk.y)
  );
};

const isPinSalt = (value: unknown): boolean =>
  value instanceof Uint8Array && value.length === PIN_SALT_BYTES;
const isIterations = (value: unknown): boolean =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;

/**
 * The key fields the method holds, and only those: a fingerprint copy names its relying party, its
 * bound passkey and its PRF salt, and holds nothing of the PIN; a PIN copy holds its salt and its
 * count, and nothing of the passkey.
 */
const holdsItsMethod = (header: Record<string, unknown>): boolean => {
  const absent = (...fields: string[]): boolean =>
    fields.every((field) => header[field] === undefined);
  if (header.unlockMethod === 'passkey') {
    return (
      isText(header.rpId) &&
      isText(header.boundCredentialId) &&
      isBytes(header.prfSalt) &&
      absent('pinSalt', 'pbkdf2Iterations')
    );
  }
  if (header.unlockMethod === 'pin') {
    return (
      isPinSalt(header.pinSalt) &&
      isIterations(header.pbkdf2Iterations) &&
      absent('rpId', 'boundCredentialId', 'prfSalt')
    );
  }
  return false;
};

/**
 * Whether `value` has the header's form, field by field, and no field besides: the header is in
 * plain text, so a name, a response, a PRF result or a private key spread into it is refused. Its
 * key fields are its method's, and only those (`holdsItsMethod`).
 */
export const isCopyHeader = (value: unknown): value is CopyHeader => {
  if (typeof value !== 'object' || value === null) return false;
  const header = value as Record<string, unknown>;
  return (
    Object.keys(header).every((field) => (HEADER_FIELDS as readonly string[]).includes(field)) &&
    header.v === HEADER_VERSION &&
    isText(header.grantId) &&
    isText(header.checkSecret) &&
    isText(header.userId) &&
    optional(header.rpId, isText) &&
    (header.chunksBuild === null || isText(header.chunksBuild)) &&
    (OFFLINE_UNLOCK_METHODS as readonly unknown[]).includes(header.unlockMethod) &&
    optional(header.boundCredentialId, isText) &&
    optional(header.prfSalt, isBytes) &&
    optional(header.pinSalt, isBytes) &&
    optional(header.pbkdf2Iterations, isCount) &&
    holdsItsMethod(header) &&
    isBytes(header.wrappedPrivateKey) &&
    isBytes(header.wrapIv) &&
    isPublicJwk(header.publicKeyJwk) &&
    isTime(header.lastContactServerAt) &&
    isTime(header.lastContactDeviceAt) &&
    isTime(header.expiresAt) &&
    isTime(header.highWaterDeviceAt) &&
    typeof header.expired === 'boolean' &&
    isCount(header.idleMinutes) &&
    isCount(header.failedPinAttempts) &&
    (header.pinRetryNotBefore === null || isTime(header.pinRetryNotBefore)) &&
    isCount(header.queueCount)
  );
};

const storedHeader = (value: unknown): CopyHeader | null => {
  if (value === undefined) return null;
  if (!isCopyHeader(value)) throw new CopyStoreError('format');
  return value;
};

const storedEnvelope = (value: unknown): RecordEnvelope | null => {
  if (value === undefined) return null;
  if (!isRecordEnvelope(value)) throw new CopyStoreError('format');
  return value;
};

const updated = (header: CopyHeader, update: HeaderUpdate): CopyHeader => {
  for (const field of Object.keys(update)) {
    if (!(MUTABLE_HEADER_FIELDS as readonly string[]).includes(field)) {
      throw new TypeError(`The header's ${field} is fixed for the life of the copy`);
    }
  }
  const next = { ...header, ...update };
  if (!isCopyHeader(next)) throw new TypeError('The update leaves no header');
  return next;
};

// ── The database ────────────────────────────────────────────────────────────────────────────────

/** Version 1, from nothing. There is no other version to come from. */
const createSchema: IdbUpgrade = (db, oldVersion) => {
  if (oldVersion !== 0)
    throw new Error(`No upgrade of ${COPY_DATABASE} from version ${oldVersion}`);
  db.createObjectStore(HEADER_STORE);
  db.createObjectStore(RECORD_STORE);
};

/** Thrown inside the upgrade of a database that does not exist yet: the open is called off. */
class NoCopyDatabase extends Error {}

const refuseToCreate: IdbUpgrade = () => {
  throw new NoCopyDatabase();
};

/**
 * Open the copy's database, run, and close. Without `create`, a phone with no database answers
 * `absent()` and is left without one (the upgrade that would make it is aborted).
 */
const withCopyDatabase = async <T>(
  create: boolean,
  absent: () => T,
  run: (db: IDBDatabase) => Promise<T>,
): Promise<T> => {
  let db: IDBDatabase;
  try {
    db = await openDatabase(
      COPY_DATABASE,
      COPY_DATABASE_VERSION,
      create ? createSchema : refuseToCreate,
    );
  } catch (error) {
    if (error instanceof NoCopyDatabase) return absent();
    throw error;
  }
  try {
    return await run(db);
  } finally {
    db.close();
  }
};

/**
 * One read-write transaction whose requests decide, in their handlers, to call it off: `run` gets
 * a `refuse(reason)` that aborts it, and the promise then rejects with that reason rather than the
 * helper's `aborted`.
 */
const decidingTransaction = async (
  db: IDBDatabase,
  stores: string[],
  run: (tx: IDBTransaction, refuse: (reason: unknown) => void) => void,
): Promise<void> => {
  const refusal: { reason?: unknown; refused: boolean } = { refused: false };
  try {
    await inTransaction(db, stores, 'readwrite', (tx) =>
      run(tx, (reason) => {
        refusal.refused = true;
        refusal.reason = reason;
        tx.abort();
      }),
    );
  } catch (error) {
    if (refusal.refused) throw refusal.reason;
    throw error;
  }
};

/** A queued form's record (S4, §3.7). */
const QUEUE_PREFIX = 'queue:';

/**
 * Inside a read-write transaction over both stores, after its writes were asked for: count the
 * queue's records and keep the header's `queueCount` to that count. Requests run in the order
 * they were made, so the count sees this transaction's own writes.
 */
const recountQueue = (tx: IDBTransaction): void => {
  const records = tx.objectStore(RECORD_STORE);
  const keys = records.getAllKeys();
  keys.onsuccess = () => {
    const count = keys.result.filter(
      (key) => typeof key === 'string' && key.startsWith(QUEUE_PREFIX),
    ).length;
    const headers = tx.objectStore(HEADER_STORE);
    const read = headers.get(HEADER_ROW);
    read.onsuccess = () => {
      const header: unknown = read.result;
      if (!isCopyHeader(header) || header.queueCount === count) return;
      headers.put({ ...header, queueCount: count }, HEADER_ROW);
    };
  };
};

// ── The header ──────────────────────────────────────────────────────────────────────────────────

/** The header, or null when this phone holds no copy. */
export const readHeader = (): Promise<CopyHeader | null> =>
  withCopyDatabase(
    false,
    () => null,
    async (db) => {
      const read = await inTransaction(db, HEADER_STORE, 'readonly', (tx) =>
        tx.objectStore(HEADER_STORE).get(HEADER_ROW),
      );
      return storedHeader(read.result);
    },
  );

/**
 * Make the copy (enrolment, §3.3): the database, created if needed, and its header, with the
 * records store emptied in the same transaction. Refused (`exists`) when a header is already
 * there: a phone holds one copy, and another is made only after a wipe.
 */
export const createCopy = async (header: CopyHeader): Promise<void> => {
  if (!isCopyHeader(header)) throw new TypeError('Not a copy header');
  await withCopyDatabase(
    true,
    () => undefined,
    (db) =>
      decidingTransaction(db, [HEADER_STORE, RECORD_STORE], (tx, refuse) => {
        const headers = tx.objectStore(HEADER_STORE);
        const existing = headers.getKey(HEADER_ROW);
        existing.onsuccess = () => {
          if (existing.result !== undefined) {
            refuse(new CopyStoreError('exists'));
            return;
          }
          tx.objectStore(RECORD_STORE).clear();
          headers.put(header, HEADER_ROW);
        };
      }),
  );
};

/**
 * Change the header's moving fields, read and written in one transaction: `change` is given the
 * header as stored and answers the fields to change (synchronously: the transaction is open only
 * while it runs). Answers the header as written, or null, writing nothing, when there is no copy.
 * A field fixed at enrolment is refused (`TypeError`) and nothing is written.
 */
export const updateHeader = (
  change: (header: CopyHeader) => HeaderUpdate,
): Promise<CopyHeader | null> =>
  withCopyDatabase(
    false,
    () => null,
    async (db) => {
      const outcome: { header: CopyHeader | null } = { header: null };
      await decidingTransaction(db, [HEADER_STORE], (tx, refuse) => {
        const headers = tx.objectStore(HEADER_STORE);
        const read = headers.get(HEADER_ROW);
        read.onsuccess = () => {
          try {
            const current = storedHeader(read.result);
            if (current === null) return;
            const next = updated(current, change(current));
            headers.put(next, HEADER_ROW);
            outcome.header = next;
          } catch (error) {
            refuse(error);
          }
        };
      });
      return outcome.header;
    },
  );

// ── The records ─────────────────────────────────────────────────────────────────────────────────

/** One record's envelope, or null when it is not there (or there is no copy). */
export const readRecord = async (key: RecordKey): Promise<RecordEnvelope | null> => {
  checkedKey(key);
  return withCopyDatabase(
    false,
    () => null,
    async (db) => {
      const read = await inTransaction(db, RECORD_STORE, 'readonly', (tx) =>
        tx.objectStore(RECORD_STORE).get(key),
      );
      return storedEnvelope(read.result);
    },
  );
};

/** Every record whose key starts with `prefix`, in key order, read in one transaction. */
export const readRecords = async (
  prefix: RecordKeyPrefix,
): Promise<Array<{ key: RecordKey; envelope: RecordEnvelope }>> =>
  withCopyDatabase(
    false,
    () => [],
    async (db) => {
      const { keys, values } = await inTransaction(db, RECORD_STORE, 'readonly', (tx) => {
        const store = tx.objectStore(RECORD_STORE);
        return { keys: store.getAllKeys(), values: store.getAll() };
      });
      const found: Array<{ key: RecordKey; envelope: RecordEnvelope }> = [];
      keys.result.forEach((key, index) => {
        if (typeof key !== 'string' || !key.startsWith(prefix)) return;
        const envelope = storedEnvelope(values.result[index]);
        if (envelope === null || !isRecordKey(key)) throw new CopyStoreError('format');
        found.push({ key, envelope });
      });
      return found;
    },
  );

/**
 * Every row whose key starts with `prefix`, in key order, read in one transaction: its envelope,
 * or null for a row that is not one this build reads (another envelope version, or no envelope at
 * all). Hydration passes over such a row, one record at a time, and leaves it stored, where
 * `readRecords` refuses the whole read.
 */
export const readRecordRows = async (
  prefix: RecordKeyPrefix,
): Promise<Array<{ key: RecordKey; envelope: RecordEnvelope | null }>> =>
  withCopyDatabase(
    false,
    () => [],
    async (db) => {
      const { keys, values } = await inTransaction(db, RECORD_STORE, 'readonly', (tx) => {
        const store = tx.objectStore(RECORD_STORE);
        return { keys: store.getAllKeys(), values: store.getAll() };
      });
      const found: Array<{ key: RecordKey; envelope: RecordEnvelope | null }> = [];
      keys.result.forEach((key, index) => {
        if (typeof key !== 'string' || !key.startsWith(prefix) || !isRecordKey(key)) return;
        const value: unknown = values.result[index];
        found.push({ key, envelope: isRecordEnvelope(value) ? value : null });
      });
      return found;
    },
  );

/** The keys that start with `prefix`, in key order. */
export const listRecordKeys = async (prefix: RecordKeyPrefix): Promise<RecordKey[]> =>
  withCopyDatabase(
    false,
    () => [],
    async (db) => {
      const read = await inTransaction(db, RECORD_STORE, 'readonly', (tx) =>
        tx.objectStore(RECORD_STORE).getAllKeys(),
      );
      return read.result.filter(
        (key): key is RecordKey =>
          typeof key === 'string' && key.startsWith(prefix) && isRecordKey(key),
      );
    },
  );

/**
 * Write one record's envelope, in the transaction that finds the header: with no copy on the
 * phone it is refused (`noCopy`) and nothing is created. A queued form's record is the send
 * queue's to write, through `writeQueueRecord`, which keeps the header's count with it.
 */
export const writeRecord = async (key: RecordKey, envelope: RecordEnvelope): Promise<void> => {
  checkedKey(key);
  if (!isRecordEnvelope(envelope)) throw new TypeError('Not a record envelope');
  await withCopyDatabase(
    false,
    () => {
      throw new CopyStoreError('noCopy');
    },
    (db) =>
      decidingTransaction(db, [HEADER_STORE, RECORD_STORE], (tx, refuse) => {
        const header = tx.objectStore(HEADER_STORE).getKey(HEADER_ROW);
        header.onsuccess = () => {
          if (header.result === undefined) {
            refuse(new CopyStoreError('noCopy'));
            return;
          }
          tx.objectStore(RECORD_STORE).put(envelope, key);
        };
      }),
  );
};

/** Delete these records, in one transaction. Nothing to do when there is no copy. */
export const deleteRecords = async (keys: readonly RecordKey[]): Promise<void> => {
  keys.forEach(checkedKey);
  await withCopyDatabase(
    false,
    () => undefined,
    (db) =>
      inTransaction(db, RECORD_STORE, 'readwrite', (tx) => {
        const store = tx.objectStore(RECORD_STORE);
        for (const key of keys) store.delete(key);
      }),
  );
};

const queueKeyOnly = (key: RecordKey): RecordKey => {
  if (!key.startsWith(QUEUE_PREFIX)) throw new TypeError(`Not a queued form's key: ${key}`);
  return checkedKey(key);
};

/**
 * Write one queued form's record (S4) and bring the header's `queueCount` up to date, in one
 * transaction: with no copy on the phone it is refused (`noCopy`) and nothing is created.
 */
export const writeQueueRecord = async (key: RecordKey, envelope: RecordEnvelope): Promise<void> => {
  queueKeyOnly(key);
  if (!isRecordEnvelope(envelope)) throw new TypeError('Not a record envelope');
  await withCopyDatabase(
    false,
    () => {
      throw new CopyStoreError('noCopy');
    },
    (db) =>
      decidingTransaction(db, [HEADER_STORE, RECORD_STORE], (tx, refuse) => {
        const header = tx.objectStore(HEADER_STORE).getKey(HEADER_ROW);
        header.onsuccess = () => {
          if (header.result === undefined) {
            refuse(new CopyStoreError('noCopy'));
            return;
          }
          tx.objectStore(RECORD_STORE).put(envelope, key);
          recountQueue(tx);
        };
      }),
  );
};

/**
 * Delete queued forms' records (S4: sent, or deleted by the person) and bring the header's
 * `queueCount` down, in one transaction. Nothing to do when there is no copy.
 */
export const deleteQueueRecords = async (keys: readonly RecordKey[]): Promise<void> => {
  keys.forEach(queueKeyOnly);
  await withCopyDatabase(
    false,
    () => undefined,
    (db) =>
      inTransaction(db, [HEADER_STORE, RECORD_STORE], 'readwrite', (tx) => {
        const store = tx.objectStore(RECORD_STORE);
        for (const key of keys) store.delete(key);
        recountQueue(tx);
      }),
  );
};

/** Delete one record. */
export const deleteRecord = (key: RecordKey): Promise<void> => deleteRecords([key]);

/**
 * Empty the copy, in one transaction: the header and every record (S3a.4, the wipe of §3.8). The
 * wipe does this before it deletes the database, so a delete that another connection blocks still
 * leaves nothing to read, through that connection or any other: with the header gone, no record
 * can be written either (`writeRecord`). Nothing to do when there is no copy.
 */
export const clearCopy = async (): Promise<void> => {
  await withCopyDatabase(
    false,
    () => undefined,
    (db) =>
      inTransaction(db, [HEADER_STORE, RECORD_STORE], 'readwrite', (tx) => {
        tx.objectStore(HEADER_STORE).clear();
        tx.objectStore(RECORD_STORE).clear();
      }),
  );
};

/**
 * Delete the whole database: `deleted`, or `blocked` while a connection that did not close on
 * `versionchange` holds it (the browser then deletes it once that connection closes; `idb.ts`).
 */
export const deleteCopyDatabase = (): Promise<'deleted' | 'blocked'> =>
  deleteDatabase(COPY_DATABASE);
