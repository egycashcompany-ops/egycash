// The copy's life (offline-mode design §3.3–§3.5, §3.9, §6): made at enrolment; an unlock (the KEK,
// then a non-extractable key, the clock rules, hydration and `offline`); `unwrapKey` without a
// status change; the clock rules refusing (expired, a suspect clock, more than 7 days past expiry);
// a lock dropping the key; and the PRF result and the KEK in no storage and no returned object.
//
// IndexedDB is `fake-indexeddb`, a fresh factory per test, read raw where the spec needs to see
// what is stored; the passkey is `test-fakes.ts`'s; WebCrypto is Node's own.
import 'fake-indexeddb/auto';
import { createHash } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import { type IssuedOfflineGrantDto, type MeDto } from '@ecms/contracts';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, hashKey } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authSlice, copyLocked, signedIn, signedOut } from '../../store/authSlice';
import { ME_SHAPE_VERSION } from './allow-list';
import {
  CopyCryptoError,
  kekFromPin,
  kekFromPrf,
  sealRecord,
  type Bytes,
  type RecordEnvelope,
} from './copy-crypto';
import {
  COPY_DATABASE,
  CopyStoreError,
  listRecordKeys,
  readHeader,
  readRecord,
  recordKeys,
  writeRecord,
  type CopyHeader,
} from './copy-store';
import {
  dropCopyKey,
  expireCopy,
  heldCopyKey,
  makeCopy,
  openCopy,
  unlockCopy,
  unwrapKey,
  type CopyEnv,
  type OpenOutcome,
} from './copy';
import { lockCopy } from './offline-lock';
import { openCopyFacts } from './open-copy';
import { persistMe, writeQueryRecordNow } from './persist';
import { PrfError, enrolmentKek } from './prf';
import { fakeCredentialsGet, fakePasskeyCredential } from './test-fakes';
import { PIN } from './pin-fixtures';

const NOW = Date.parse('2026-12-15T10:00:00.000Z');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const GRANT = '65f0c0ffee0000000000abcd';
const SECRET = 'c2VjcmV0LXNlY3JldC1zZWNyZXQtc2VjcmV0LXNlY3I';
const RP_ID = 'ecms.example.com';
const BOUND = 'Ym91bmQtY3JlZGVudGlhbA';
const APPS_KEY = ['me', 'applications'];
const DRAFT = recordKeys.draft('attendanceRegularization');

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

const GRANT_ANSWER: IssuedOfflineGrantDto = {
  grantId: GRANT,
  checkSecret: SECRET,
  serverTime: new Date(NOW).toISOString(),
  expiresAt: new Date(NOW + 72 * HOUR).toISOString(),
};

const handleOf = (userId: string): ArrayBuffer =>
  new Uint8Array(createHash('sha256').update(`ecms-passkey-user:${userId}`).digest()).buffer;

/** The PRF result the bound passkey answers with, every time (a PRF is deterministic). */
const PRF: Bytes = crypto.getRandomValues(new Uint8Array(32));

/** The passkey answering with `PRF`: a fresh buffer each answer, since the code zeroes it. */
const answerWith = (
  credentials: ReturnType<typeof fakeCredentialsGet>,
  change: { id?: string; userId?: string } = {},
): void => {
  credentials.answer(
    fakePasskeyCredential({
      id: change.id ?? BOUND,
      userHandle: handleOf(change.userId ?? ME.id),
      prfFirst: PRF.slice().buffer,
    }),
  );
};

const makeStore = () => configureStore({ reducer: { auth: authSlice.reducer } });

let client: QueryClient;
let session: ReturnType<typeof makeStore>;
let clock: number;

const env = (): Partial<CopyEnv> => ({ client, store: session, now: () => clock });
const status = (): string => session.getState().auth.status;

/** Enrol: the passkey's KEK, then the copy made from the grant's answer. */
const enrol = async (): Promise<{ header: CopyHeader; prfSalt: Bytes }> => {
  const credentials = fakeCredentialsGet();
  answerWith(credentials);
  const { boundCredentialId, prfSalt, kek } = await enrolmentKek(
    { userId: ME.id, rpId: RP_ID },
    credentials.get,
  );
  const header = await makeCopy({
    grant: GRANT_ANSWER,
    userId: ME.id,
    rpId: RP_ID,
    boundCredentialId,
    prfSalt,
    kek,
    idleMinutes: 30,
    deviceNow: NOW,
  });
  return { header, prfSalt };
};

/** What an online session writes into the copy: `me`, the sidebar's applications, and a draft. */
const fillCopy = async (header: CopyHeader): Promise<void> => {
  expect(await persistMe(ME)).toBe(true);
  const online = new QueryClient();
  online.setQueryData(APPS_KEY, [{ id: 'hr', name: 'MARKER-APP' }]);
  expect(await writeQueryRecordNow(online, hashKey(APPS_KEY), ME, NOW)).toBe(true);
  await writeRecord(
    DRAFT,
    await sealRecord(header.publicKeyJwk, { grantId: GRANT, recordKey: DRAFT }, 1, { note: 'x' }),
  );
};

/** The unlock screen's tap, with the bound passkey answering. */
const tap = async (header: CopyHeader): Promise<OpenOutcome> => {
  const credentials = fakeCredentialsGet();
  answerWith(credentials);
  return unlockCopy(header, credentials.get, env());
};

const queryKeys = (): string[] =>
  client
    .getQueryCache()
    .getAll()
    .map((query) => query.queryHash);

beforeEach(() => {
  // A fresh, empty IndexedDB per test.
  vi.stubGlobal('indexedDB', new IDBFactory());
  client = new QueryClient();
  session = makeStore();
  session.dispatch(copyLocked());
  clock = NOW + HOUR;
});

afterEach(() => {
  dropCopyKey();
  client.clear();
  vi.unstubAllGlobals();
});

describe('made at enrolment', () => {
  it('writes the header from the grant, the passkey and the KEK, and holds no key', async () => {
    const { header, prfSalt } = await enrol();
    expect(await readHeader()).toEqual(header);
    expect(header).toMatchObject({
      v: 1,
      grantId: GRANT,
      checkSecret: SECRET,
      userId: ME.id,
      rpId: RP_ID,
      chunksBuild: null,
      unlockMethod: 'passkey',
      boundCredentialId: BOUND,
      lastContactServerAt: NOW,
      lastContactDeviceAt: NOW,
      highWaterDeviceAt: NOW,
      expiresAt: NOW + 72 * HOUR,
      expired: false,
      idleMinutes: 30,
      failedPinAttempts: 0,
      pinRetryNotBefore: null,
      queueCount: 0,
    });
    expect(header.prfSalt).toBe(prfSalt);
    expect(Object.keys(header.publicKeyJwk).sort()).toEqual(['crv', 'kty', 'x', 'y']);
    expect(heldCopyKey()).toBeNull();
  });

  it('is refused on a phone that already holds a copy', async () => {
    await enrol();
    await expect(enrol()).rejects.toMatchObject({ failure: 'exists' });
  });

  it('a PIN copy (S3b): the salt and the count, nothing of the passkey, and its KEK opens it', async () => {
    const pinSalt: Bytes = crypto.getRandomValues(new Uint8Array(32));
    const kek = await kekFromPin(PIN, pinSalt, 1_000);
    const header = await makeCopy({
      unlockMethod: 'pin',
      grant: GRANT_ANSWER,
      userId: ME.id,
      pinSalt,
      pbkdf2Iterations: 1_000,
      kek,
      idleMinutes: 30,
      deviceNow: NOW,
    });
    expect(await readHeader()).toEqual(header);
    expect(header).toMatchObject({
      grantId: GRANT,
      checkSecret: SECRET,
      userId: ME.id,
      unlockMethod: 'pin',
      pbkdf2Iterations: 1_000,
      failedPinAttempts: 0,
      pinRetryNotBefore: null,
      queueCount: 0,
    });
    expect(header.pinSalt).toBe(pinSalt);
    for (const field of ['rpId', 'boundCredentialId', 'prfSalt'] as const) {
      expect(field in header, field).toBe(false);
    }
    // The PIN's KEK, derived again from the PIN, opens the key; another PIN's does not.
    await unwrapKey(await kekFromPin(PIN, pinSalt, 1_000));
    expect(heldCopyKey()).not.toBeNull();
    dropCopyKey();
    await expect(unwrapKey(await kekFromPin('402918', pinSalt, 1_000))).rejects.toBeInstanceOf(
      CopyCryptoError,
    );
    expect(heldCopyKey()).toBeNull();
  });
});

describe('an unlock', () => {
  it('the KEK, a non-extractable key, the clock rules, hydration, and `offline`', async () => {
    const { header } = await enrol();
    await fillCopy(header);
    expect(status()).toBe('locked');

    const opened = await tap(header);
    expect(opened.outcome).toBe('opened');
    if (opened.outcome !== 'opened') return;
    expect(opened.me).toEqual(ME);
    expect(opened.hydrated).toEqual([recordKeys.query(hashKey(APPS_KEY))]);
    expect(opened.reading.verdict).toBe('open');
    expect(session.getState().auth).toEqual({ status: 'offline', me: ME });
    expect(client.getQueryData(APPS_KEY)).toEqual([{ id: 'hr', name: 'MARKER-APP' }]);

    // The key is in memory, non-extractable, and only derives bits.
    const key = heldCopyKey();
    if (key === null) throw new Error('No key is held');
    expect(key.privateKey.extractable).toBe(false);
    expect(key.privateKey.type).toBe('private');
    expect(key.privateKey.usages).toEqual(['deriveBits']);
    await expect(crypto.subtle.exportKey('pkcs8', key.privateKey)).rejects.toThrow();
    await expect(crypto.subtle.exportKey('jwk', key.privateKey)).rejects.toThrow();

    // The unlock raised the high water to the phone's time.
    expect((await readHeader())?.highWaterDeviceAt).toBe(clock);
  });

  it('hands the banner the timing and the oldest update hydrated, and drops them with the key', async () => {
    const { header } = await enrol();
    await fillCopy(header);
    expect(openCopyFacts('offline')).toBeNull();
    expect((await tap(header)).outcome).toBe('opened');
    const updatedAt = client.getQueryState(APPS_KEY)?.dataUpdatedAt ?? 0;
    expect(updatedAt).toBeGreaterThan(0);
    // The header's timing and nothing else of it: no secret, no key material.
    expect(openCopyFacts('offline')).toEqual({
      timing: {
        lastContactServerAt: NOW,
        lastContactDeviceAt: NOW,
        expiresAt: NOW + 72 * HOUR,
        highWaterDeviceAt: NOW,
        expired: false,
      },
      lastUpdatedAt: updatedAt,
    });
    // Shown only while the copy is open, not under a session.
    expect(openCopyFacts('signedIn')).toBeNull();
    dropCopyKey();
    expect(openCopyFacts('offline')).toBeNull();
  });

  it('a refused unlock hands the banner nothing', async () => {
    const { header } = await enrol();
    await fillCopy(header);
    clock = NOW + 73 * HOUR;
    expect((await tap(header)).outcome).toBe('expired');
    expect(openCopyFacts('offline')).toBeNull();
  });

  it('`unwrapKey` holds the key and changes no status', async () => {
    const { header } = await enrol();
    for (const start of [copyLocked(), signedIn(ME)]) {
      session.dispatch(start);
      const before = session.getState().auth;
      await unwrapKey(await kekFromPrf(PRF.slice(), header.prfSalt as Bytes));
      expect(heldCopyKey()?.privateKey.extractable).toBe(false);
      expect(session.getState().auth).toEqual(before);
      dropCopyKey();
    }
  });

  it('`unwrapKey` refuses a KEK that is not the copy’s, and holds nothing', async () => {
    const { header } = await enrol();
    const wrong = await kekFromPrf(
      crypto.getRandomValues(new Uint8Array(32)),
      header.prfSalt as Bytes,
    );
    await expect(unwrapKey(wrong)).rejects.toBeInstanceOf(CopyCryptoError);
    expect(heldCopyKey()).toBeNull();
  });

  it('`unwrapKey` refuses without a copy', async () => {
    const kek = await kekFromPrf(PRF.slice(), crypto.getRandomValues(new Uint8Array(32)));
    await expect(unwrapKey(kek)).rejects.toBeInstanceOf(CopyStoreError);
  });

  it('calls get() inside the tap, before anything is awaited', async () => {
    const { header } = await enrol();
    const credentials = fakeCredentialsGet();
    // Nothing queued: the prompt is dismissed, which is how the call is seen to be made at once.
    const unlocking = unlockCopy(header, credentials.get, env());
    expect(credentials.calls).toHaveLength(1);
    await expect(unlocking).rejects.toBeInstanceOf(PrfError);
    expect(heldCopyKey()).toBeNull();
  });

  it('is refused for another credential or another account, and nothing is held or shown', async () => {
    const { header } = await enrol();
    await fillCopy(header);
    for (const change of [{ id: 'b3RoZXItY3JlZGVudGlhbA' }, { userId: 'user-2' }]) {
      const credentials = fakeCredentialsGet();
      answerWith(credentials, change);
      await expect(unlockCopy(header, credentials.get, env())).rejects.toMatchObject({
        name: 'PrfError',
      });
      expect(heldCopyKey()).toBeNull();
      expect(status()).toBe('locked');
      expect(queryKeys()).toEqual([]);
    }
  });

  it('opens nothing without a held key, or while the status is not `locked`', async () => {
    const { header } = await enrol();
    await fillCopy(header);
    expect((await openCopy(env())).outcome).toBe('noKey');
    session.dispatch(signedIn(ME));
    await unwrapKey(await kekFromPrf(PRF.slice(), header.prfSalt as Bytes));
    expect((await openCopy(env())).outcome).toBe('notLocked');
    // A session may hold the key (the one touch of the sign-in page); nothing was hydrated.
    expect(heldCopyKey()).not.toBeNull();
    expect(queryKeys()).toEqual([]);
    expect(status()).toBe('signedIn');
  });

  it('keeps the key of a copy already open: it is the open copy’s', async () => {
    const { header } = await enrol();
    await fillCopy(header);
    expect((await tap(header)).outcome).toBe('opened');
    expect((await openCopy(env())).outcome).toBe('notLocked');
    expect(heldCopyKey()).not.toBeNull();
    expect(status()).toBe('offline');
  });

  it('keeps no key when the page was signed out while the prompt was open', async () => {
    const { header } = await enrol();
    await fillCopy(header);
    const credentials = fakeCredentialsGet();
    answerWith(credentials);
    // The tap, then the status moves before the answer is used (a sign-out, another tab's).
    const unlocking = unlockCopy(header, credentials.get, env());
    session.dispatch(signedOut());
    expect((await unlocking).outcome).toBe('notLocked');
    expect(heldCopyKey()).toBeNull();
    expect(queryKeys()).toEqual([]);
    expect(openCopyFacts('offline')).toBeNull();
    expect(status()).toBe('signedOut');
  });

  it('keeps no key while the bootstrap is still resolving (`unknown`)', async () => {
    const { header } = await enrol();
    await fillCopy(header);
    session = makeStore();
    expect(status()).toBe('unknown');
    await unwrapKey(await kekFromPrf(PRF.slice(), header.prfSalt as Bytes));
    expect((await openCopy(env())).outcome).toBe('notLocked');
    expect(heldCopyKey()).toBeNull();
  });

  it('drops the key when the open fails, and the status stays `locked`', async () => {
    const { header } = await enrol();
    await fillCopy(header);
    await unwrapKey(await kekFromPrf(PRF.slice(), header.prfSalt as Bytes));
    const failing: Partial<CopyEnv> = {
      ...env(),
      now: () => {
        throw new Error('the clock could not be read');
      },
    };
    await expect(openCopy(failing)).rejects.toThrow('the clock could not be read');
    expect(heldCopyKey()).toBeNull();
    expect(status()).toBe('locked');
  });

  it('drops the key and what was hydrated when hydration fails part-way', async () => {
    const { header } = await enrol();
    await fillCopy(header);
    // The cache takes the record, then fails (a quota, a bug): the open rejects.
    const cache = client.getQueryCache();
    const build = cache.build.bind(cache);
    cache.build = ((...args: Parameters<typeof build>) => {
      build(...args);
      throw new Error('the cache failed');
    }) as typeof cache.build;
    await expect(tap(header)).rejects.toThrow('the cache failed');
    expect(heldCopyKey()).toBeNull();
    expect(queryKeys()).toEqual([]);
    expect(status()).toBe('locked');
  });

  it('two taps make one unlock', async () => {
    const { header } = await enrol();
    await fillCopy(header);
    await unwrapKey(await kekFromPrf(PRF.slice(), header.prfSalt as Bytes));
    const [first, second] = [openCopy(env()), openCopy(env())];
    expect(first).toBe(second);
    expect((await first).outcome).toBe('opened');
  });
});

describe('the clock rules refuse the unlock (§3.9)', () => {
  it('expired: the reads are deleted, the key wraps, the queue and the drafts kept', async () => {
    const { header } = await enrol();
    await fillCopy(header);
    clock = NOW + 72 * HOUR;
    const opened = await tap(header);
    expect(opened.outcome).toBe('expired');
    expect(status()).toBe('locked');
    expect(heldCopyKey()).toBeNull();
    expect(queryKeys()).toEqual([]);
    const after = await readHeader();
    expect(after?.expired).toBe(true);
    expect(after?.wrappedPrivateKey).toEqual(header.wrappedPrivateKey);
    expect(await readRecord(recordKeys.me)).toBeNull();
    expect(await listRecordKeys('query:')).toEqual([]);
    expect(await listRecordKeys('draft:')).toEqual([DRAFT]);
    // Expired stays expired: a clock set back afterwards opens nothing.
    clock = NOW + HOUR;
    expect((await tap(header)).outcome).toBe('expired');
  });

  it('a suspect clock: refused, and nothing is deleted', async () => {
    const { header } = await enrol();
    await fillCopy(header);
    clock = NOW - 6 * MINUTE;
    const opened = await tap(header);
    expect(opened.outcome).toBe('clock');
    expect(status()).toBe('locked');
    expect(heldCopyKey()).toBeNull();
    expect(queryKeys()).toEqual([]);
    expect((await readHeader())?.expired).toBe(false);
    expect(await readRecord(recordKeys.me)).not.toBeNull();
    expect(await listRecordKeys('query:')).toHaveLength(1);
  });

  it('more than 7 days past expiry: refused, and the reads are deleted', async () => {
    const { header } = await enrol();
    await fillCopy(header);
    clock = NOW + 72 * HOUR + 8 * DAY;
    expect((await tap(header)).outcome).toBe('wipe');
    expect(heldCopyKey()).toBeNull();
    expect((await readHeader())?.expired).toBe(true);
    expect(await readRecord(recordKeys.me)).toBeNull();
  });

  it('a clock that ran forward past expiry and back is still expired', async () => {
    const { header } = await enrol();
    await fillCopy(header);
    await expireCopy();
    clock = NOW + 2 * HOUR;
    expect((await tap(header)).outcome).toBe('expired');
  });
});

describe('what hydration refuses', () => {
  it('no `me` saved: `notSaved`, and the copy stays locked', async () => {
    const { header } = await enrol();
    expect((await tap(header)).outcome).toBe('notSaved');
    expect(status()).toBe('locked');
    expect(heldCopyKey()).toBeNull();
  });

  it('a `me` of a shape this build does not declare: `afterUpdate`, and the copy stays locked', async () => {
    const { header } = await enrol();
    const envelope: RecordEnvelope = await sealRecord(
      header.publicKeyJwk,
      { grantId: GRANT, recordKey: recordKeys.me },
      ME_SHAPE_VERSION + 1,
      ME,
    );
    await writeRecord(recordKeys.me, envelope);
    expect((await tap(header)).outcome).toBe('afterUpdate');
    expect(status()).toBe('locked');
    expect(heldCopyKey()).toBeNull();
  });
});

describe('a lock', () => {
  it('drops the key and the decrypted reads', async () => {
    const { header } = await enrol();
    await fillCopy(header);
    expect((await tap(header)).outcome).toBe('opened');
    expect(heldCopyKey()).not.toBeNull();
    expect(await lockCopy('lockNow', { client, store: session, broadcast: () => undefined })).toBe(
      true,
    );
    expect(heldCopyKey()).toBeNull();
    expect(queryKeys()).toEqual([]);
    expect(session.getState().auth).toEqual({ status: 'locked', me: null });
  });

  it('that comes while the copy is being opened calls the unlock off', async () => {
    const { header } = await enrol();
    await fillCopy(header);
    await unwrapKey(await kekFromPrf(PRF.slice(), header.prfSalt as Bytes));
    const opening = openCopy(env());
    dropCopyKey();
    expect((await opening).outcome).toBe('locked');
    expect(status()).toBe('locked');
    expect(queryKeys()).toEqual([]);
    expect(heldCopyKey()).toBeNull();
  });
});

// ── Never stored ────────────────────────────────────────────────────────────────────────────────

/** Every row of the copy's database, read raw. */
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

/** Every string and byte array in `value`, at any depth. */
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
const kekBytes = async (salt: Bytes): Promise<Uint8Array> => {
  const ikm = await crypto.subtle.importKey('raw', PRF.slice(), 'HKDF', false, ['deriveBits']);
  return new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt,
        info: new TextEncoder().encode('ecms-offline-kek-v1'),
      },
      ikm,
      256,
    ),
  );
};

/** Whether `secret` is anywhere in `value`: as bytes, or as base64, base64url or hex text. */
const carries = (value: unknown, secret: Uint8Array): boolean => {
  const found = { strings: [] as string[], bytes: [] as Uint8Array[] };
  leaves(value, found);
  const texts = [
    Buffer.from(secret).toString('base64'),
    Buffer.from(secret).toString('base64url'),
    Buffer.from(secret).toString('hex'),
  ];
  return (
    found.bytes.some((bytes) => holds(bytes, secret)) ||
    found.strings.some((text) => texts.some((encoded) => text.includes(encoded)))
  );
};

describe('never stored, never handed back (§3.5)', () => {
  it('the PRF result and the KEK reach no storage and no returned object', async () => {
    const { header, prfSalt } = await enrol();
    await fillCopy(header);
    const opened = await tap(header);
    expect(opened.outcome).toBe('opened');
    await lockCopy('lockNow', { client, store: session, broadcast: () => undefined });

    const rows = await rawCopy();
    // Not vacuous: the header, `me`, the query and the draft are there.
    expect(rows).toHaveLength(4);
    const kek = await kekBytes(prfSalt);
    for (const secret of [PRF, kek]) {
      expect(carries(rows, secret)).toBe(false);
      expect(carries(header, secret)).toBe(false);
      expect(carries(opened, secret)).toBe(false);
    }
    // The checks can see a secret where there is one.
    expect(carries({ deep: [PRF.slice().buffer] }, PRF)).toBe(true);
    expect(carries({ text: Buffer.from(kek).toString('base64url') }, kek)).toBe(true);
  });
});
