// The phone's own key — the half of the device binding that lives on the phone.
//
// A web page cannot read the SIM or the MAC address, so «this is the employee's phone» is a key
// the browser makes on that phone and keeps there: an ECDSA P-256 pair created NON-EXTRACTABLE, so
// the private half can sign but can never be read out, copied to another phone or sent anywhere.
// HR approves its public half in person; every punch then carries a signature from it.
//
// Where it lives. IndexedDB stores a CryptoKey as itself (structured clone), not as bytes, which is
// the only way a non-extractable key survives a reload. One slot per person (`user:<id>`), so two
// employees who share a phone each hold their own key and never sign for each other.
//
// What can take it away: the person clearing the site's data, or the browser evicting storage it
// was not asked to keep. Creating a key therefore asks for persistent storage, and a phone whose
// key is gone simply has to be registered again — the server sees an unknown key, never a forged
// one.
//
// Nothing here runs at import: every function reads browser globals and is called from effects and
// handlers only.
import { bufferToBase64URLString } from '@simplewebauthn/browser';
import { type DevicePublicKey } from '@ecms/contracts';

const DB_NAME = 'ecms-attendance';
const DB_VERSION = 1;
const STORE = 'device-keys';
/** 16 random bytes: 22 characters of unpadded base64url, inside the contract's 16–64. */
const KEY_ID_BYTES = 16;
const KEY_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

const ALGORITHM: EcKeyGenParams = { name: 'ECDSA', namedCurve: 'P-256' };
const SIGNING: EcdsaParams = { name: 'ECDSA', hash: 'SHA-256' };

export interface DeviceKeyInfo {
  keyId: string;
  publicKey: DevicePublicKey;
}

/** What one slot holds. `keyPair.privateKey` is the non-extractable CryptoKey itself. */
interface StoredDeviceKey {
  keyId: string;
  publicKey: DevicePublicKey;
  keyPair: CryptoKeyPair;
  createdAt: string;
}

/** Signing was asked of a phone that holds no key for this person (never made, or wiped). */
export class DeviceKeyMissingError extends Error {
  constructor() {
    super('This phone holds no attendance key for this person.');
    this.name = 'DeviceKeyMissingError';
  }
}

const slot = (userId: string): string => `user:${userId}`;

// ── Storage ─────────────────────────────────────────────────────────────────

const openDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('This browser offers no storage for an attendance key.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => {
      const db = request.result;
      // A newer version opened in another tab after an update must not wait on this connection.
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(request.error ?? new Error('Opening the key storage failed.'));
  });

/** One request in its own transaction, settled when the transaction is (so a write is durable). */
const inStore = async <T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> => {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = run(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () =>
        reject(tx.error ?? request.error ?? new Error('The key storage refused the request.'));
      tx.onabort = () => reject(tx.error ?? new Error('The key storage request was aborted.'));
    });
  } finally {
    db.close();
  }
};

const isPublicKey = (value: unknown): value is DevicePublicKey => {
  if (typeof value !== 'object' || value === null) return false;
  const key = value as Record<string, unknown>;
  return (
    key['kty'] === 'EC' &&
    key['crv'] === 'P-256' &&
    typeof key['x'] === 'string' &&
    typeof key['y'] === 'string'
  );
};

/** A slot written by an older build, or damaged, reads as no key rather than as a broken one. */
const isStoredDeviceKey = (value: unknown): value is StoredDeviceKey => {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  const pair = record['keyPair'];
  return (
    typeof record['keyId'] === 'string' &&
    KEY_ID_PATTERN.test(record['keyId']) &&
    isPublicKey(record['publicKey']) &&
    typeof pair === 'object' &&
    pair !== null &&
    typeof (pair as Record<string, unknown>)['privateKey'] === 'object' &&
    (pair as Record<string, unknown>)['privateKey'] !== null
  );
};

const readRecord = async (userId: string): Promise<StoredDeviceKey | null> => {
  const value = await inStore<unknown>('readonly', (store) => store.get(slot(userId)));
  return isStoredDeviceKey(value) ? value : null;
};

// ── Crypto ──────────────────────────────────────────────────────────────────

const subtle = (): SubtleCrypto => {
  // Undefined outside a secure context (plain http), which the deployed app never is.
  if (typeof crypto === 'undefined' || typeof crypto.subtle === 'undefined') {
    throw new Error('This browser cannot make an attendance key here.');
  }
  return crypto.subtle;
};

const randomKeyId = (): string =>
  bufferToBase64URLString(crypto.getRandomValues(new Uint8Array(KEY_ID_BYTES)).buffer);

/** Only the four members the contract carries; `ext`, `key_ops` are the browser's own. */
const toDevicePublicKey = (jwk: JsonWebKey): DevicePublicKey => {
  const candidate = { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y };
  if (!isPublicKey(candidate)) throw new Error('The browser exported an unexpected public key.');
  return { kty: candidate.kty, crv: candidate.crv, x: candidate.x, y: candidate.y };
};

/**
 * Ask the browser to keep this site's storage through cleanup. Never awaited: Firefox answers with
 * a prompt, and the key is usable whatever the answer — it only decides how safe it is from
 * eviction.
 */
const askToPersist = (): void => {
  try {
    const storage = typeof navigator === 'undefined' ? undefined : navigator.storage;
    if (typeof storage?.persist !== 'function') return;
    storage.persist().catch(() => undefined);
  } catch {
    // Not offered here: the key is kept all the same, only less firmly.
  }
};

// ── The four calls ──────────────────────────────────────────────────────────

/** The key this phone holds for this person, or null — none, unreadable storage, or a damaged slot. */
export const loadDeviceKey = async (userId: string): Promise<DeviceKeyInfo | null> => {
  try {
    const record = await readRecord(userId);
    return record === null ? null : { keyId: record.keyId, publicKey: record.publicKey };
  } catch {
    return null;
  }
};

/** A new key for this person on this phone, replacing any they held here before. */
export const createDeviceKey = async (userId: string): Promise<DeviceKeyInfo> => {
  const webCrypto = subtle();
  // `false`: the private half can never be exported. The public half of a generated pair is always
  // exportable, which is what lets the server hold it.
  const keyPair = await webCrypto.generateKey(ALGORITHM, false, ['sign', 'verify']);
  const publicKey = toDevicePublicKey(await webCrypto.exportKey('jwk', keyPair.publicKey));
  const record: StoredDeviceKey = {
    keyId: randomKeyId(),
    publicKey,
    keyPair,
    createdAt: new Date().toISOString(),
  };
  await inStore('readwrite', (store) => store.put(record, slot(userId)));
  askToPersist();
  return { keyId: record.keyId, publicKey };
};

/**
 * This person's key signs `payload` (UTF-8): ECDSA P-256 over SHA-256. WebCrypto already answers
 * in the raw r‖s form (IEEE P1363, 64 bytes), which is what the server verifies — base64url here.
 * Throws `DeviceKeyMissingError` when the phone holds no key for them.
 */
export const signWithDeviceKey = async (userId: string, payload: string): Promise<string> => {
  const record = await readRecord(userId);
  if (record === null) throw new DeviceKeyMissingError();
  const signature = await subtle().sign(
    SIGNING,
    record.keyPair.privateKey,
    new TextEncoder().encode(payload),
  );
  return bufferToBase64URLString(signature);
};

/** Drop this person's key from this phone (a withdrawn request, a phone handed on). */
export const forgetDeviceKey = async (userId: string): Promise<void> => {
  await inStore('readwrite', (store) => store.delete(slot(userId)));
};
