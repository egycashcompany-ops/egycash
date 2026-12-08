// The copy's storage (offline-mode design §3.5, §6): the `ecms-offline` database v1 with its
// `header` and `records` stores; the header and the records round-trip; nothing is created on a
// phone with no copy, and no record is written without a header; a copy's fixed fields stay fixed;
// one copy per phone; deleting the database. From S3b, a header holds its method's key fields and
// only those, both ways: a fingerprint copy its relying party, bound passkey and PRF salt; a PIN
// copy its 32-byte salt and whole PBKDF2 count.
//
// IndexedDB is `fake-indexeddb`, a fresh factory per test. What another tab would hold is played
// with the factory directly.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { inTransaction, openDatabase } from '../../shared/lib/idb';
import {
  kekFromPrf,
  makeCopyKey,
  openRecord,
  sealRecord,
  type RecordEnvelope,
} from './copy-crypto';
import {
  COPY_DATABASE,
  CopyStoreError,
  createCopy,
  deleteCopyDatabase,
  deleteRecord,
  deleteRecords,
  isRecordKey,
  listRecordKeys,
  readHeader,
  readRecord,
  readRecordRows,
  readRecords,
  recordKeys,
  updateHeader,
  writeRecord,
  type CopyHeader,
  type HeaderUpdate,
  type RecordKey,
} from './copy-store';

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const failureOf = async (promise: Promise<unknown>): Promise<unknown> =>
  promise.then(
    () => {
      throw new Error('expected a rejection');
    },
    (error: unknown) => error,
  );

const expectStoreFailure = async (promise: Promise<unknown>, failure: string): Promise<void> => {
  const error = await failureOf(promise);
  expect(error).toBeInstanceOf(CopyStoreError);
  expect((error as CopyStoreError).failure).toBe(failure);
};

const databaseNames = async (): Promise<string[]> =>
  (await indexedDB.databases()).map((info) => info.name ?? '');

const CONTACT = Date.parse('2026-12-01T08:00:00.000Z');

const HEADER: CopyHeader = {
  v: 1,
  grantId: '65f0c0ffee0000000000abcd',
  checkSecret: 'c2VjcmV0LXNlY3JldC1zZWNyZXQtc2VjcmV0LXNlY3I',
  userId: '65f0c0ffee00000000000001',
  rpId: 'ecms.example.com',
  chunksBuild: null,
  unlockMethod: 'passkey',
  boundCredentialId: 'Y3JlZGVudGlhbC1pZA',
  prfSalt: new Uint8Array(32).fill(1),
  wrappedPrivateKey: new Uint8Array(154).fill(2),
  wrapIv: new Uint8Array(12).fill(3),
  publicKeyJwk: { kty: 'EC', crv: 'P-256', x: 'eA', y: 'eQ' },
  lastContactServerAt: CONTACT,
  lastContactDeviceAt: CONTACT,
  expiresAt: CONTACT + 72 * 3_600_000,
  highWaterDeviceAt: CONTACT,
  expired: false,
  idleMinutes: 30,
  failedPinAttempts: 0,
  pinRetryNotBefore: null,
  queueCount: 0,
};

/** A PIN copy's header (S3b): its salt and count, and nothing of the passkey. */
const PIN_HEADER: CopyHeader = (() => {
  const { rpId, boundCredentialId, prfSalt, ...rest } = HEADER;
  void rpId;
  void boundCredentialId;
  void prfSalt;
  return {
    ...rest,
    unlockMethod: 'pin',
    pinSalt: new Uint8Array(32).fill(4),
    pbkdf2Iterations: 1_230_000,
  };
})();

/** `header` without `field`, as a header written without it would read. */
const without = (header: CopyHeader, field: keyof CopyHeader): CopyHeader => {
  const copy = { ...header };
  delete copy[field];
  return copy;
};

const envelope = (shape: number, fill: number): RecordEnvelope => ({
  v: 1,
  shape,
  enc: new Uint8Array(65).fill(fill),
  ct: new Uint8Array(40).fill(fill),
});

const QUEUE_ITEM = 'queue:3f1d2c4b-8a9e-4f00-9b2a-1c2d3e4f5a6b' as const;

/** Write a row as an older or other build might have: through the helper, not the store. */
const rawPut = async (store: string, key: string, value: unknown): Promise<void> => {
  const db = await openDatabase(COPY_DATABASE, 1, (database) => {
    database.createObjectStore('header');
    database.createObjectStore('records');
  });
  try {
    await inTransaction(db, store, 'readwrite', (tx) => tx.objectStore(store).put(value, key));
  } finally {
    db.close();
  }
};

describe('the schema', () => {
  it('is ecms-offline at version 1, with the header and records stores', async () => {
    await createCopy(HEADER);
    expect(await databaseNames()).toEqual([COPY_DATABASE]);
    const db = await openDatabase(COPY_DATABASE, 1, () => {
      throw new Error('no upgrade expected');
    });
    try {
      expect(db.version).toBe(1);
      expect([...db.objectStoreNames].sort()).toEqual(['header', 'records']);
    } finally {
      db.close();
    }
  });
});

describe('a phone with no copy', () => {
  it('reads nothing, deletes nothing, and is left with no database', async () => {
    await expect(readHeader()).resolves.toBeNull();
    await expect(readRecord('me')).resolves.toBeNull();
    await expect(readRecords('query:')).resolves.toEqual([]);
    await expect(listRecordKeys('queue:')).resolves.toEqual([]);
    await expect(updateHeader(() => ({ queueCount: 1 }))).resolves.toBeNull();
    await expect(deleteRecords(['me'])).resolves.toBeUndefined();
    expect(await databaseNames()).toEqual([]);
  });

  it('refuses a record write, and creates nothing', async () => {
    await expectStoreFailure(writeRecord('me', envelope(1, 1)), 'noCopy');
    expect(await databaseNames()).toEqual([]);
  });

  it('refuses a record write where the database is there but holds no header', async () => {
    await rawPut('records', 'query:x', envelope(1, 1));
    await expectStoreFailure(writeRecord('me', envelope(1, 1)), 'noCopy');
    await expect(readRecord('me')).resolves.toBeNull();
  });
});

describe('the header', () => {
  it('round-trips, every field', async () => {
    await createCopy(HEADER);
    const read = await readHeader();
    expect(read).toEqual(HEADER);
    expect(read?.wrappedPrivateKey).toBeInstanceOf(Uint8Array);
    expect(read?.wrapIv).toBeInstanceOf(Uint8Array);
    expect(read?.prfSalt).toBeInstanceOf(Uint8Array);
  });

  it('is made once: a second copy is refused, and the first stays', async () => {
    await createCopy(HEADER);
    await expectStoreFailure(
      createCopy({ ...HEADER, grantId: '65f0c0ffee0000000000ffff' }),
      'exists',
    );
    await expect(readHeader()).resolves.toEqual(HEADER);
  });

  it('starts a copy with no records', async () => {
    await rawPut('records', 'query:left-behind', envelope(1, 1));
    await createCopy(HEADER);
    await expect(listRecordKeys('query:')).resolves.toEqual([]);
  });

  it('refuses a header that is not one', async () => {
    await expect(
      createCopy({ ...HEADER, unlockMethod: 'face' } as unknown as CopyHeader),
    ).rejects.toThrow(TypeError);
    expect(await databaseNames()).toEqual([]);
  });

  it('refuses a header carrying anything besides its own fields, or more than the public key', async () => {
    for (const header of [
      { ...HEADER, prfFirst: new Uint8Array(32).fill(9) },
      { ...HEADER, name: 'MARKER-NAME' },
      { ...HEADER, publicKeyJwk: { ...HEADER.publicKeyJwk, d: 'ZA' } },
      { ...HEADER, publicKeyJwk: { ...HEADER.publicKeyJwk, ext: true } },
      { ...HEADER, publicKeyJwk: { ...HEADER.publicKeyJwk, crv: 'P-384' } },
      { ...HEADER, publicKeyJwk: { kty: 'EC', crv: 'P-256', x: 'eA' } },
    ]) {
      await expect(createCopy(header as unknown as CopyHeader)).rejects.toThrow(TypeError);
    }
    expect(await databaseNames()).toEqual([]);
  });

  it('changes the moving fields in one read and write', async () => {
    await createCopy(HEADER);
    const change: HeaderUpdate = {
      lastContactServerAt: CONTACT + 1000,
      lastContactDeviceAt: CONTACT + 900,
      highWaterDeviceAt: CONTACT + 900,
      expiresAt: CONTACT + 73 * 3_600_000,
      expired: true,
      chunksBuild: 'build-2',
      idleMinutes: 45,
      failedPinAttempts: 2,
      pinRetryNotBefore: CONTACT + 30_000,
      queueCount: 3,
    };
    const seen: CopyHeader[] = [];
    const written = await updateHeader((header) => {
      seen.push(header);
      return change;
    });
    expect(seen).toEqual([HEADER]);
    expect(written).toEqual({ ...HEADER, ...change });
    await expect(readHeader()).resolves.toEqual({ ...HEADER, ...change });
  });

  it('keeps a copy’s identity: a fixed field is refused, and nothing is written', async () => {
    await createCopy(HEADER);
    for (const fixed of [
      { grantId: '65f0c0ffee0000000000ffff' },
      { userId: 'someone-else' },
      { checkSecret: 'b'.repeat(43) },
      { publicKeyJwk: { kty: 'EC' } },
      { wrapIv: new Uint8Array(12) },
      { unlockMethod: 'pin' },
    ]) {
      await expect(updateHeader(() => fixed as unknown as HeaderUpdate)).rejects.toThrow(TypeError);
    }
    await expect(updateHeader(() => ({ queueCount: -1 }))).rejects.toThrow(TypeError);
    await expect(readHeader()).resolves.toEqual(HEADER);
  });

  it('reads a stored row of another form as an error, never as a copy', async () => {
    await rawPut('header', 'header', { ...HEADER, v: 2 });
    await expectStoreFailure(readHeader(), 'format');
  });
});

describe('the method’s key fields (S3b)', () => {
  it('a PIN copy round-trips: its salt and its count, and nothing of the passkey', async () => {
    await createCopy(PIN_HEADER);
    const read = await readHeader();
    expect(read).toEqual(PIN_HEADER);
    expect(read?.pinSalt).toBeInstanceOf(Uint8Array);
    expect(read?.pbkdf2Iterations).toBe(1_230_000);
    for (const field of ['rpId', 'boundCredentialId', 'prfSalt'] as const) {
      expect(read !== null && field in read, field).toBe(false);
    }
  });

  it('a fingerprint copy holds its relying party, bound passkey and PRF salt, and nothing of the PIN', async () => {
    for (const header of [
      without(HEADER, 'rpId'),
      without(HEADER, 'boundCredentialId'),
      without(HEADER, 'prfSalt'),
      { ...HEADER, pinSalt: new Uint8Array(32).fill(4) },
      { ...HEADER, pbkdf2Iterations: 600_000 },
    ]) {
      await expect(createCopy(header)).rejects.toThrow(TypeError);
    }
    expect(await databaseNames()).toEqual([]);
  });

  it('a PIN copy holds a 32-byte salt and a whole count of at least 1, and nothing of the passkey', async () => {
    for (const header of [
      without(PIN_HEADER, 'pinSalt'),
      without(PIN_HEADER, 'pbkdf2Iterations'),
      { ...PIN_HEADER, pinSalt: new Uint8Array(16).fill(4) },
      { ...PIN_HEADER, pbkdf2Iterations: 0 },
      { ...PIN_HEADER, pbkdf2Iterations: 1.5 },
      { ...PIN_HEADER, rpId: 'ecms.example.com' },
      { ...PIN_HEADER, boundCredentialId: 'Y3JlZGVudGlhbC1pZA' },
      { ...PIN_HEADER, prfSalt: new Uint8Array(32).fill(1) },
    ]) {
      await expect(createCopy(header)).rejects.toThrow(TypeError);
    }
    expect(await databaseNames()).toEqual([]);
  });

  it('keeps a PIN copy’s salt and count for its life, and moves its counters', async () => {
    await createCopy(PIN_HEADER);
    for (const fixed of [
      { pbkdf2Iterations: 6_000_000 },
      { pinSalt: new Uint8Array(32).fill(9) },
      { unlockMethod: 'passkey' },
    ]) {
      await expect(updateHeader(() => fixed as unknown as HeaderUpdate)).rejects.toThrow(TypeError);
    }
    await expect(readHeader()).resolves.toEqual(PIN_HEADER);
    const written = await updateHeader(() => ({
      failedPinAttempts: 3,
      pinRetryNotBefore: CONTACT + 30_000,
    }));
    expect(written).toEqual({
      ...PIN_HEADER,
      failedPinAttempts: 3,
      pinRetryNotBefore: CONTACT + 30_000,
    });
  });

  it('reads a stored header whose key fields are not its method’s as an error, never as a copy', async () => {
    await rawPut('header', 'header', { ...PIN_HEADER, boundCredentialId: 'Y3JlZA' });
    await expectStoreFailure(readHeader(), 'format');
  });
});

describe('the records', () => {
  beforeEach(async () => {
    await createCopy(HEADER);
  });

  it('round-trip, overwrite and read back as null once deleted', async () => {
    await writeRecord('me', envelope(1, 1));
    const read = await readRecord('me');
    expect(read).toEqual(envelope(1, 1));
    expect(read?.enc).toBeInstanceOf(Uint8Array);
    await writeRecord('me', envelope(2, 9));
    await expect(readRecord('me')).resolves.toEqual(envelope(2, 9));
    await deleteRecord('me');
    await expect(readRecord('me')).resolves.toBeNull();
  });

  it('list and read by prefix, exactly', async () => {
    const query = recordKeys.query('["me","applications"]');
    const otherQuery = recordKeys.query('["hr","employees","me","summary"]');
    await writeRecord('me', envelope(1, 1));
    await writeRecord(query, envelope(1, 2));
    await writeRecord(otherQuery, envelope(4, 3));
    await writeRecord(QUEUE_ITEM, envelope(1, 4));
    await writeRecord(recordKeys.draft('attendanceRegularization'), envelope(1, 5));

    await expect(listRecordKeys('query:')).resolves.toEqual([otherQuery, query]);
    await expect(listRecordKeys('queue:')).resolves.toEqual([QUEUE_ITEM]);
    await expect(listRecordKeys('draft:')).resolves.toEqual(['draft:attendanceRegularization']);
    await expect(readRecords('query:')).resolves.toEqual([
      { key: otherQuery, envelope: envelope(4, 3) },
      { key: query, envelope: envelope(1, 2) },
    ]);

    await deleteRecords([query, otherQuery]);
    await expect(listRecordKeys('query:')).resolves.toEqual([]);
    await expect(readRecord('me')).resolves.toEqual(envelope(1, 1));
  });

  it('take only the four key forms', async () => {
    expect(isRecordKey('me')).toBe(true);
    expect(isRecordKey('query:["me","applications"]')).toBe(true);
    expect(isRecordKey(QUEUE_ITEM)).toBe(true);
    expect(isRecordKey('draft:attendanceRegularization')).toBe(true);
    for (const key of ['', 'header', 'query:', 'queue:1', 'draft:', 'draft:a:b', 'mine', 7]) {
      expect(isRecordKey(key)).toBe(false);
    }
    expect(() => recordKeys.query('')).toThrow(TypeError);
    expect(() => recordKeys.queue('not-a-uuid')).toThrow(TypeError);
    expect(() => recordKeys.draft('a:b')).toThrow(TypeError);
    await expect(writeRecord('header' as RecordKey, envelope(1, 1))).rejects.toThrow(TypeError);
    await expect(readRecord('other' as RecordKey)).rejects.toThrow(TypeError);
  });

  it('take only envelopes', async () => {
    for (const value of [
      { ...envelope(1, 1), v: 2 },
      { ...envelope(1, 1), shape: 1.5 },
      { ...envelope(1, 1), ct: 'sealed' },
      { v: 1, shape: 1, enc: new Uint8Array(65) },
    ]) {
      await expect(writeRecord('me', value as unknown as RecordEnvelope)).rejects.toThrow(
        TypeError,
      );
    }
    await rawPut('records', 'me', { v: 1, shape: 1 });
    await expectStoreFailure(readRecord('me'), 'format');
  });

  it('read row by row: one this build cannot read is null, and the read goes on', async () => {
    const query = recordKeys.query('["me","applications"]');
    const otherQuery = recordKeys.query('["hr","employees","me","summary"]');
    await writeRecord(query, envelope(1, 2));
    await rawPut('records', otherQuery, { ...envelope(1, 3), v: 2 });
    await writeRecord('me', envelope(1, 1));

    await expect(readRecordRows('query:')).resolves.toEqual([
      { key: otherQuery, envelope: null },
      { key: query, envelope: envelope(1, 2) },
    ]);
    await expectStoreFailure(readRecords('query:'), 'format');
  });

  it('keep a sealed record that opens again after the round trip', async () => {
    const kek = await kekFromPrf(new Uint8Array(32).fill(4), new Uint8Array(32).fill(5));
    const { wrapped, copyKey } = await makeCopyKey(kek);
    const binding = { grantId: HEADER.grantId, recordKey: 'me' };
    await writeRecord('me', await sealRecord(wrapped.publicKeyJwk, binding, 2, { id: 'u1' }));
    const stored = await readRecord('me');
    expect(stored).not.toBeNull();
    await expect(openRecord(copyKey, binding, stored as RecordEnvelope)).resolves.toEqual({
      shape: 2,
      value: { id: 'u1' },
    });
  });
});

describe('deleting the database', () => {
  it('removes the copy whole', async () => {
    await createCopy(HEADER);
    await writeRecord('me', envelope(1, 1));
    await expect(deleteCopyDatabase()).resolves.toBe('deleted');
    expect(await databaseNames()).toEqual([]);
    await expect(readHeader()).resolves.toBeNull();
    await expect(readRecord('me')).resolves.toBeNull();
  });

  it('answers blocked while another connection holds the database', async () => {
    await createCopy(HEADER);
    const other = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(COPY_DATABASE, 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await expect(deleteCopyDatabase()).resolves.toBe('blocked');
    other.close();
  });
});
