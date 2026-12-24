// The phone's punch key, kept through `shared/lib/idb.ts` (offline-mode design §3.5, S3a.1, §6).
//
// Phones in use already hold a key that the code before the move wrote: the database
// `ecms-attendance` at version 1, the store `device-keys` (keys out of line), the slot `phone`, the
// record `{ keyId, publicKey, keyPair, createdAt }` with the non-extractable CryptoKey in it as
// itself. A phone that no longer finds it has to be registered again, so the first cases write that
// record with the browser's own calls, exactly as the old code did, and read it back through the
// new code; the next pin that a key made now is written the same way.
//
// IndexedDB is `fake-indexeddb`, a fresh factory per test; the keys are real Node WebCrypto keys,
// cloned into storage as the browser clones them.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { base64URLStringToBuffer } from '@simplewebauthn/browser';
import { type DevicePublicKey } from '@ecms/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DeviceKeyMissingError,
  ensureDeviceKey,
  forgetDeviceKey,
  loadDeviceKey,
  signWithDeviceKey,
} from './device-key';

const DB_NAME = 'ecms-attendance';
const STORE = 'device-keys';
const SLOT = 'phone';

const ALGORITHM: EcKeyGenParams = { name: 'ECDSA', namedCurve: 'P-256' };
const SIGNING: EcdsaParams = { name: 'ECDSA', hash: 'SHA-256' };

interface OldRecord {
  keyId: string;
  publicKey: DevicePublicKey;
  keyPair: CryptoKeyPair;
  createdAt: string;
}

let persist: ReturnType<typeof vi.fn<() => Promise<boolean>>>;

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  persist = vi.fn(() => Promise.resolve(true));
  vi.stubGlobal('navigator', { storage: { persist } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks().restoreAllMocks();
});

// ── The browser's own calls, as the code before the move made them ──────────

const request = <T>(req: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

/** `openDb` before the move: version 1, the store made only when missing. */
const oldOpen = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const oldWrite = async (value: unknown): Promise<void> => {
  const db = await oldOpen();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(value, SLOT);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
};

/** The database as the phone holds it: its version, its stores, and the slot's raw record. */
const onThePhone = async (): Promise<{
  version: number;
  stores: string[];
  keyPath: string | string[] | null;
  autoIncrement: boolean;
  record: unknown;
}> => {
  const db = await oldOpen();
  try {
    const tx = db.transaction(STORE, 'readonly');
    const store = tx.objectStore(STORE);
    const record = await request(store.get(SLOT));
    return {
      version: db.version,
      stores: [...db.objectStoreNames],
      keyPath: store.keyPath,
      autoIncrement: store.autoIncrement,
      record,
    };
  } finally {
    db.close();
  }
};

const makeOldRecord = async (keyId: string): Promise<OldRecord> => {
  const keyPair = await crypto.subtle.generateKey(ALGORITHM, false, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  return {
    keyId,
    publicKey: { kty: 'EC', crv: 'P-256', x: String(jwk.x), y: String(jwk.y) },
    keyPair,
    createdAt: '2026-11-29T07:58:03.120Z',
  };
};

/** The server's side of a punch: the registered public key checks the signature. */
const verifies = async (
  publicKey: DevicePublicKey,
  signature: string,
  payload: string,
): Promise<boolean> => {
  const key = await crypto.subtle.importKey('jwk', publicKey, ALGORITHM, true, ['verify']);
  return crypto.subtle.verify(
    SIGNING,
    key,
    base64URLStringToBuffer(signature),
    new TextEncoder().encode(payload),
  );
};

const failureOf = async (promise: Promise<unknown>): Promise<unknown> =>
  promise.then(
    () => {
      throw new Error('expected a rejection');
    },
    (error: unknown) => error,
  );

const KEY_ID = 'AbCdEfGhIjKlMnOpQrStUv';
const PAYLOAD = 'Y2hhbGxlbmdl|in|30.04442|31.235712|12.3|2026-11-29T07:58:03.120Z';

// ── A key a phone already holds ─────────────────────────────────────────────

describe('a key written before the move', () => {
  it('is the key this phone holds, and signs as the one the server registered', async () => {
    const old = await makeOldRecord(KEY_ID);
    await oldWrite(old);

    expect(await loadDeviceKey()).toEqual({ keyId: KEY_ID, publicKey: old.publicKey });
    const signature = await signWithDeviceKey(PAYLOAD);
    expect(base64URLStringToBuffer(signature).byteLength).toBe(64);
    expect(await verifies(old.publicKey, signature, PAYLOAD)).toBe(true);
  });

  it('is kept by a registration, which makes no new key and asks the browser to keep it', async () => {
    const old = await makeOldRecord(KEY_ID);
    await oldWrite(old);
    const generate = vi.spyOn(crypto.subtle, 'generateKey');

    expect(await ensureDeviceKey()).toEqual({ keyId: KEY_ID, publicKey: old.publicKey });
    expect(generate).not.toHaveBeenCalled();
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('is left where it was: no upgrade, the same store, the same record', async () => {
    const old = await makeOldRecord(KEY_ID);
    await oldWrite(old);

    await loadDeviceKey();
    await ensureDeviceKey();
    await signWithDeviceKey(PAYLOAD);

    const phone = await onThePhone();
    expect(phone).toMatchObject({
      version: 1,
      stores: [STORE],
      keyPath: null,
      autoIncrement: false,
    });
    expect(phone.record).toMatchObject({
      keyId: KEY_ID,
      publicKey: old.publicKey,
      createdAt: old.createdAt,
    });
  });
});

// ── A key made now ──────────────────────────────────────────────────────────

describe('a key made now', () => {
  it('is written where, and as, the code before the move kept it', async () => {
    const made = await ensureDeviceKey();

    const phone = await onThePhone();
    expect(phone).toMatchObject({
      version: 1,
      stores: [STORE],
      keyPath: null,
      autoIncrement: false,
    });
    const record = phone.record as OldRecord;
    expect(Object.keys(record).sort()).toEqual(['createdAt', 'keyId', 'keyPair', 'publicKey']);
    expect(record.keyId).toBe(made.keyId);
    expect(record.keyId).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(record.publicKey).toEqual(made.publicKey);
    expect(Object.keys(record.publicKey).sort()).toEqual(['crv', 'kty', 'x', 'y']);
    expect(Number.isNaN(Date.parse(record.createdAt))).toBe(false);
  });

  it('round-trips as a CryptoKey that signs and can never be read out', async () => {
    const made = await ensureDeviceKey();

    const { record } = await onThePhone();
    const { privateKey } = (record as OldRecord).keyPair;
    expect(privateKey).toBeInstanceOf(CryptoKey);
    expect(privateKey.extractable).toBe(false);
    expect(privateKey.type).toBe('private');
    expect(privateKey.usages).toEqual(['sign']);
    await expect(crypto.subtle.exportKey('jwk', privateKey)).rejects.toThrow();

    expect(await loadDeviceKey()).toEqual(made);
    const signature = await signWithDeviceKey(PAYLOAD);
    expect(await verifies(made.publicKey, signature, PAYLOAD)).toBe(true);
  });

  it('is the same key every time after', async () => {
    const first = await ensureDeviceKey();
    expect(await ensureDeviceKey()).toEqual(first);
    expect(await loadDeviceKey()).toEqual(first);
  });

  it('asks for persistent storage each time, without waiting for the answer', async () => {
    persist.mockImplementation(() => new Promise<boolean>(() => undefined));
    await ensureDeviceKey();
    expect(persist).toHaveBeenCalledTimes(1);

    // A browser that refused the first time may agree once the site is in use.
    await ensureDeviceKey();
    expect(persist).toHaveBeenCalledTimes(2);
  });

  it('is kept whatever the browser answers about persistence, a failure included', async () => {
    persist.mockImplementation(() => Promise.reject(new Error('refused')));
    const made = await ensureDeviceKey();
    expect(await loadDeviceKey()).toEqual(made);
  });

  it('of two made at once, is the first for both', async () => {
    const generate = vi.spyOn(crypto.subtle, 'generateKey');
    const [one, two] = await Promise.all([ensureDeviceKey(), ensureDeviceKey()]);

    // Both found the slot empty and made a key; only one was kept, and both answer it.
    expect(generate).toHaveBeenCalledTimes(2);
    expect(two).toEqual(one);
    expect(await loadDeviceKey()).toEqual(one);
    const signature = await signWithDeviceKey(PAYLOAD);
    expect(await verifies(one.publicKey, signature, PAYLOAD)).toBe(true);
  });
});

describe('a storage read that fails', () => {
  /** The browser refuses the next `times` opens, then opens as it should. */
  const refuseOpens = (times: number): { count: () => number } => {
    const factory = indexedDB;
    let left = times;
    let opens = 0;
    vi.stubGlobal('indexedDB', {
      open: (name: string, version?: number) => {
        opens += 1;
        if (left > 0) {
          left -= 1;
          throw new DOMException('Internal error opening backing store', 'UnknownError');
        }
        return factory.open(name, version);
      },
    });
    return { count: () => opens };
  };

  it('is asked again before it is believed: the phone keeps its key', async () => {
    const made = await ensureDeviceKey();
    refuseOpens(2);
    expect(await loadDeviceKey()).toEqual(made);
  });

  it('is asked again before a confirmation too, which then keeps the same key', async () => {
    const made = await ensureDeviceKey();
    refuseOpens(1);
    expect(await ensureDeviceKey()).toEqual(made);
  });

  it('reads as no key only when it keeps failing', async () => {
    await ensureDeviceKey();
    const storage = refuseOpens(Number.POSITIVE_INFINITY);
    expect(await loadDeviceKey()).toBeNull();
    expect(storage.count()).toBe(3);
  });

  it('an empty slot is an answer, not a failure: asked once', async () => {
    const storage = refuseOpens(0);
    expect(await loadDeviceKey()).toBeNull();
    expect(storage.count()).toBe(1);
  });
});

// ── Forgetting, damage, and what goes wrong ─────────────────────────────────

describe('forgetDeviceKey', () => {
  it('empties the slot; signing then says the key is missing, and the next make is a new key', async () => {
    const before = await ensureDeviceKey();
    await forgetDeviceKey();

    expect(await loadDeviceKey()).toBeNull();
    expect((await onThePhone()).record).toBeUndefined();
    expect(await failureOf(signWithDeviceKey(PAYLOAD))).toBeInstanceOf(DeviceKeyMissingError);
    const after = await ensureDeviceKey();
    expect(after.keyId).not.toBe(before.keyId);
  });
});

describe('a damaged slot', () => {
  it('reads as no key, and a make replaces it', async () => {
    await oldWrite({ keyId: 'short', publicKey: { kty: 'EC' } });

    expect(await loadDeviceKey()).toBeNull();
    expect(await failureOf(signWithDeviceKey(PAYLOAD))).toBeInstanceOf(DeviceKeyMissingError);
    const made = await ensureDeviceKey();
    expect(await loadDeviceKey()).toEqual(made);
  });
});

describe('errors, as before the move', () => {
  it('without IndexedDB: no key to load, and every other call says the browser has no storage', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const message = 'This browser offers no storage for an attendance key.';

    expect(await loadDeviceKey()).toBeNull();
    for (const call of [ensureDeviceKey, () => signWithDeviceKey(PAYLOAD), forgetDeviceKey]) {
      const error = await failureOf(call());
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(DeviceKeyMissingError);
      expect(error).toMatchObject({ name: 'Error', message });
    }
  });

  it('passes the browser’s own error as it is', async () => {
    // A database already at a newer version: the browser refuses version 1 with `VersionError`.
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 2);
      req.onsuccess = () => {
        req.result.close();
        resolve();
      };
      req.onerror = () => reject(req.error);
    });

    expect(await loadDeviceKey()).toBeNull();
    for (const call of [ensureDeviceKey, () => signWithDeviceKey(PAYLOAD), forgetDeviceKey]) {
      const error = await failureOf(call());
      expect(error).toBeInstanceOf(DOMException);
      expect(error).toMatchObject({ name: 'VersionError' });
    }
  });

  it('without WebCrypto: a make says the browser cannot make a key here', async () => {
    vi.stubGlobal('crypto', undefined);
    const error = await failureOf(ensureDeviceKey());
    expect(error).toMatchObject({
      name: 'Error',
      message: 'This browser cannot make an attendance key here.',
    });
  });
});
