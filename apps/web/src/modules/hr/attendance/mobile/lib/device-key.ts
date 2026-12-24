// The phone's own key — the half of the device binding that lives on the phone.
//
// A web page cannot read the SIM or the MAC address, so «this is the employee's phone» is a key
// the browser makes on that phone and keeps there: an ECDSA P-256 pair created NON-EXTRACTABLE, so
// the private half can sign but can never be read out, copied to another phone or sent anywhere.
// The server keeps its public half from the registration; every punch then carries a signature
// from it.
//
// Where it lives. IndexedDB stores a CryptoKey as itself (structured clone), not as bytes, which is
// the only way a non-extractable key survives a reload. It is reached through `shared/lib/idb.ts`
// (offline-mode design §3.5, S3a.1), and what every registered phone already holds is fixed: the
// database `ecms-attendance` at version 1, its store `device-keys` with keys given out of line, and
// the record in the slot `phone`. A change to any of them, or an upgrade that makes the store again,
// loses every phone's key (`device-key.spec.ts` pins them against a record written before the move).
//
// ONE KEY A PHONE, NOT A PERSON. The key names the phone, whoever signs in on it: one slot for the
// browser (`phone`), made the first time a registration needs it and reused by every registration
// after — the owner's own after HR removed the old one, and anybody else's. The server holds a key
// to one ACTIVE registration at a time (`ux_active_keyId`), so a colleague signed in on somebody's
// registered phone, in the browser it was registered in, cannot register it as theirs too
// (`MOBILE_DEVICE_TAKEN`).
//
// THE KEY IS THE BROWSER'S, THE FINGERPRINT IS THE PHONE'S. The same phone holds no key in another
// browser, in a private tab, or in the iPhone's home-screen app beside Safari; and a browser that
// held one loses it when the person clears the site's data or the browser evicts storage it was not
// asked to keep. In December 2026 about one registered phone in seven was in that place, told it
// was not the person's phone. Such a phone makes a key here and confirms itself with the
// fingerprint credential of its registration (`confirmThisPhone`), and this key takes the old
// one's place — HR is needed only for another phone.
//
// Persistent storage is asked for whenever a key is made or named, and after a punch
// (`punch-flow.ts`): a browser that refuses on the first day may agree once the site is in use.
//
// Nothing here runs at import: every function reads browser globals and is called from effects and
// handlers only.
import { bufferToBase64URLString } from '@simplewebauthn/browser';
import { type DevicePublicKey } from '@ecms/contracts';
import {
  IdbError,
  inTransaction,
  openDatabase,
  requestPersist,
  type IdbFailure,
} from '../../../../../shared/lib/idb';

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

/** Signing was asked of a phone that holds no key (never made, or wiped). */
export class DeviceKeyMissingError extends Error {
  constructor() {
    super('This phone holds no attendance key.');
    this.name = 'DeviceKeyMissingError';
  }
}

/** The browser's one slot: the key is the phone's, whoever is signed in. */
const SLOT = 'phone';

// ── Storage ─────────────────────────────────────────────────────────────────

/**
 * The helper's `IdbError`s, in the words this file has always used for them. A browser error the
 * helper hands on (a `DOMException`: an open's, an abort's, a read's whose request `run` returns)
 * passes unchanged; a failed `get` or `put` inside `keepFirst`, whose `run` returns no request,
 * arrives as `refused`, as it did before the helper.
 */
const STORAGE_FAILURES: Record<IdbFailure, string> = {
  unavailable: 'This browser offers no storage for an attendance key.',
  open: 'Opening the key storage failed.',
  refused: 'The key storage refused the request.',
  aborted: 'The key storage request was aborted.',
};

const inOurWords = (error: unknown): unknown =>
  error instanceof IdbError ? new Error(STORAGE_FAILURES[error.failure]) : error;

/** Version 1's one store, made with the database; an existing store is never touched. */
const createStore = (db: IDBDatabase): void => {
  if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
};

/**
 * One transaction on the key store, in a connection of its own that is closed after; settled when
 * the transaction is (so a write is durable).
 */
const inStore = async <T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => T,
): Promise<T> => {
  try {
    const db = await openDatabase(DB_NAME, DB_VERSION, createStore);
    try {
      return await inTransaction(db, STORE, mode, (tx) => run(tx.objectStore(STORE)));
    } finally {
      db.close();
    }
  } catch (error) {
    throw inOurWords(error);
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

const readRecord = async (): Promise<StoredDeviceKey | null> => {
  const read = await inStore('readonly', (store) => store.get(SLOT));
  const value: unknown = read.result;
  return isStoredDeviceKey(value) ? value : null;
};

/**
 * Write `record` unless the slot already holds a key, in ONE transaction, and answer the key the
 * slot holds afterwards: of two tabs making a key at the same moment, both end up with the first.
 */
const keepFirst = async (record: StoredDeviceKey): Promise<StoredDeviceKey> => {
  const held = await inStore('readwrite', (store) => {
    const outcome = { kept: record };
    const read = store.get(SLOT);
    read.onsuccess = () => {
      if (isStoredDeviceKey(read.result)) outcome.kept = read.result;
      else store.put(record, SLOT);
    };
    return outcome;
  });
  return held.kept;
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

// ── The four calls ──────────────────────────────────────────────────────────

/** The waits before a failed read of the storage is asked again. */
const READ_AGAIN_MS = [200, 800] as const;

/**
 * The slot, asked again when a read FAILS: a failure says nothing about the key. Taken at its word,
 * one failed read told the person their own phone was not theirs.
 */
const readRecordPatiently = async (): Promise<StoredDeviceKey | null> => {
  for (const wait of READ_AGAIN_MS) {
    try {
      return await readRecord();
    } catch {
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
  return readRecord();
};

/** The key this phone holds, or null — none, storage that stays unreadable, or a damaged slot. */
export const loadDeviceKey = async (): Promise<DeviceKeyInfo | null> => {
  try {
    const record = await readRecordPatiently();
    return record === null ? null : { keyId: record.keyId, publicKey: record.publicKey };
  } catch {
    return null;
  }
};

/**
 * This phone's key, made the first time it is asked for and the same one every time after: a
 * registration names the phone it is made on, never a new key for the same phone.
 */
export const ensureDeviceKey = async (): Promise<DeviceKeyInfo> => {
  // Ask the browser to keep this site's storage through cleanup. Never awaited: Firefox answers
  // with a prompt, and the key is usable whatever the answer — it only decides how safe it is from
  // eviction.
  void requestPersist();
  const held = await readRecordPatiently();
  if (held !== null) return { keyId: held.keyId, publicKey: held.publicKey };
  const webCrypto = subtle();
  // `false`: the private half can never be exported. The public half of a generated pair is always
  // exportable, which is what lets the server hold it.
  const keyPair = await webCrypto.generateKey(ALGORITHM, false, ['sign', 'verify']);
  const publicKey = toDevicePublicKey(await webCrypto.exportKey('jwk', keyPair.publicKey));
  const kept = await keepFirst({
    keyId: randomKeyId(),
    publicKey,
    keyPair,
    createdAt: new Date().toISOString(),
  });
  return { keyId: kept.keyId, publicKey: kept.publicKey };
};

/**
 * This phone's key signs `payload` (UTF-8): ECDSA P-256 over SHA-256. WebCrypto already answers
 * in the raw r‖s form (IEEE P1363, 64 bytes), which is what the server verifies — base64url here.
 * Throws `DeviceKeyMissingError` when the phone holds no key.
 */
export const signWithDeviceKey = async (payload: string): Promise<string> => {
  const record = await readRecord();
  if (record === null) throw new DeviceKeyMissingError();
  const signature = await subtle().sign(
    SIGNING,
    record.keyPair.privateKey,
    new TextEncoder().encode(payload),
  );
  return bufferToBase64URLString(signature);
};

/** Drop this phone's key (a phone handed on): the next registration on it makes a new one. */
export const forgetDeviceKey = async (): Promise<void> => {
  await inStore('readwrite', (store) => store.delete(SLOT));
};
