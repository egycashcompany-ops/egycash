// The copy's cryptography (offline-mode design §3.4–§3.5, ADR-043 decision 4): pure WebCrypto,
// no storage, no dependency.
//
// THE COPY KEY is an ECDH P-256 pair made at enrolment. Its private half is wrapped (`pkcs8`,
// AES-GCM-256 under a fresh 12-byte IV, `header.wrapIv`) under the KEK the unlock releases, and is
// only ever held as a NON-EXTRACTABLE `CryptoKey` that derives bits and does nothing else. The
// extractable key `generateKey` has to make (a key is wrapped only if it is extractable) never
// leaves `makeCopyKey`, which also opens its own wrap before handing anything back, so enrolment
// never writes a wrap it cannot open.
//
// THE KEK is a non-extractable AES-GCM-256 key that wraps and unwraps and is never stored, from
// whichever unlock the copy was made with (§3.4, §3.5):
//   · the passkey's: HKDF-SHA256 of its PRF result, salted with `header.prfSalt`, info
//     `ecms-offline-kek-v1` (`kekFromPrf`);
//   · the PIN's (S3b): PBKDF2-SHA256 over the UTF-8 of the six ASCII digits, salted with
//     `header.pinSalt` (32 random bytes), with the iteration count recorded in
//     `header.pbkdf2Iterations` (`kekFromPin`). The PIN's bytes are zeroed once imported. The
//     count is the phone's own, calibrated when the PIN is set (`pin.ts`, the owner's decision of
//     2026-12-06); what it may be is `pin.ts`'s policy, not this file's, so here any whole number
//     of at least 1 derives. `pbkdf2Probe` is that calibration's measure: the same primitive and
//     output size over a random password and salt, never the PIN.
//
// EACH RECORD IS SEALED WITH HPKE (RFC 9180), base mode, single-shot: DHKEM(P-256, HKDF-SHA256),
// HKDF-SHA256, AES-256-GCM. `info` is `ecms-offline-v1` and the associated data is the UTF-8 string
// `ecms-offline:v1:<grantId>:<recordKey>`, so a record moved to another key, grant or account does
// not open. Sealing needs only the public half (the header's `publicKeyJwk`), so the online app
// keeps the copy fresh without an unlock; opening needs the copy key. Base mode authenticates no
// sender: what a record that opens proves is that it was sealed for this key, grant and record
// key, by whoever holds the public half.
//
// What is sealed is the UTF-8 JSON `{"shape":<n>,"value":<record>}`. The envelope also carries the
// shape in the clear (§3.5), so hydration can pass over a record of an undeclared version without
// opening it; the copy inside makes a shape changed in storage fail to open, as a moved record
// does, while the associated data stays the string the design fixes.
//
// HPKE is generic over the AEAD so that both of RFC 9180's published base-mode vectors for
// DHKEM(P-256, HKDF-SHA256), HKDF-SHA256 run through the very KEM, KDF and key schedule the copy
// uses (`copy-crypto.spec.ts`): the copy's own AES-256-GCM, from the JSON Appendix A publishes the
// vectors in, and Appendix A.3's AES-128-GCM. `hpke.deriveKeyPair` exists for those vectors only:
// the copy's own keys and every ephemeral key come from `generateKey`.
//
// Nothing here runs at import beyond building constants.

/** Bytes backed by an `ArrayBuffer`, the form WebCrypto takes. */
export type Bytes = Uint8Array<ArrayBuffer>;

const subtle = (): SubtleCrypto => globalThis.crypto.subtle;

const utf8 = (text: string): Bytes => new TextEncoder().encode(text);

const concat = (...parts: readonly Uint8Array[]): Bytes => {
  const out = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};

/** I2OSP (RFC 8017 §4.1): `value` as `length` big-endian bytes. */
const i2osp = (value: number, length: number): Bytes => {
  if (!Number.isSafeInteger(value) || value < 0 || value >= 256 ** length) {
    throw new RangeError(`${value} does not fit in ${length} bytes`);
  }
  const out = new Uint8Array(length);
  let rest = value;
  for (let index = length - 1; index >= 0; index -= 1) {
    out[index] = rest % 256;
    rest = Math.floor(rest / 256);
  }
  return out;
};

/** OS2IP (RFC 8017 §4.2). */
const os2ip = (bytes: Uint8Array): bigint =>
  bytes.reduce((value, byte) => (value << 8n) | BigInt(byte), 0n);

const EMPTY: Bytes = new Uint8Array(0);

// ── HPKE (RFC 9180) ─────────────────────────────────────────────────────────────────────────────

/** An AEAD of RFC 9180 §7.3 that WebCrypto offers: AES-GCM, with its key length. */
export interface HpkeAead {
  readonly id: number;
  readonly keyLength: number;
}

/** AES-128-GCM (`aead_id` 0x0001): the AEAD of RFC 9180 Appendix A.3's vector. */
export const AES_128_GCM: HpkeAead = { id: 0x0001, keyLength: 16 };
/** AES-256-GCM (`aead_id` 0x0002): the copy's. */
export const AES_256_GCM: HpkeAead = { id: 0x0002, keyLength: 32 };

/** DHKEM(P-256, HKDF-SHA256) and HKDF-SHA256 (RFC 9180 §7.1, §7.2). */
const KEM_ID = 0x0010;
const KDF_ID = 0x0001;
/** HKDF-SHA256's output length. */
const N_H = 32;
/** DHKEM(P-256)'s shared secret, private key and (uncompressed) public key lengths, and its DH. */
const N_SECRET = 32;
const N_SK = 32;
const N_PK = 65;
const N_DH = 32;
/** The AES-GCM nonce. */
const N_N = 12;
const MODE_BASE = 0x00;

const P256 = { name: 'ECDH', namedCurve: 'P-256' } as const;

/** The order of P-256's base point (SEC 2 §2.4.2; FIPS 186-4 §D.1.2.3). */
const P256_ORDER = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;

const LABEL_PREFIX = utf8('HPKE-v1');
const KEM_SUITE_ID = concat(utf8('KEM'), i2osp(KEM_ID, 2));
const hpkeSuiteId = (aead: HpkeAead): Bytes =>
  concat(utf8('HPKE'), i2osp(KEM_ID, 2), i2osp(KDF_ID, 2), i2osp(aead.id, 2));

const hmacSha256 = async (key: Bytes, data: Bytes): Promise<Bytes> => {
  const hmacKey = await subtle().importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  return new Uint8Array(await subtle().sign('HMAC', hmacKey, data));
};

/**
 * HKDF-Extract (RFC 5869 §2.2). An empty salt is read as HashLen zero bytes, as RFC 5869 says:
 * HMAC pads either to the same block, and WebCrypto refuses an empty HMAC key.
 */
const extract = (salt: Bytes, ikm: Bytes): Promise<Bytes> =>
  hmacSha256(salt.length === 0 ? new Uint8Array(N_H) : salt, ikm);

/** HKDF-Expand (RFC 5869 §2.3). */
const expand = async (prk: Bytes, info: Bytes, length: number): Promise<Bytes> => {
  if (length > 255 * N_H) throw new RangeError('HKDF-Expand gives at most 255 blocks');
  const out = new Uint8Array(length);
  let block: Bytes = EMPTY;
  for (let counter = 1, at = 0; at < length; counter += 1, at += N_H) {
    block = await hmacSha256(prk, concat(block, info, i2osp(counter, 1)));
    out.set(block.subarray(0, Math.min(N_H, length - at)), at);
  }
  return out;
};

/** LabeledExtract (RFC 9180 §4). */
const labeledExtract = (suiteId: Bytes, salt: Bytes, label: string, ikm: Bytes): Promise<Bytes> =>
  extract(salt, concat(LABEL_PREFIX, suiteId, utf8(label), ikm));

/** LabeledExpand (RFC 9180 §4). */
const labeledExpand = (
  suiteId: Bytes,
  prk: Bytes,
  label: string,
  info: Bytes,
  length: number,
): Promise<Bytes> =>
  expand(prk, concat(i2osp(length, 2), LABEL_PREFIX, suiteId, utf8(label), info), length);

/** SerializePublicKey: the uncompressed point. */
const serializePublicKey = async (publicKey: CryptoKey): Promise<Bytes> =>
  new Uint8Array(await subtle().exportKey('raw', publicKey));

/** DeserializePublicKey: an uncompressed point on P-256, and nothing else. */
const deserializePublicKey = async (pkXm: Bytes): Promise<CryptoKey> => {
  if (pkXm.length !== N_PK || pkXm[0] !== 0x04) {
    throw new TypeError('Not an uncompressed P-256 point');
  }
  return subtle().importKey('raw', pkXm, P256, true, []);
};

/** DH: the x-coordinate of the shared point (RFC 9180 §7.1.1). */
const dh = async (privateKey: CryptoKey, publicKey: CryptoKey): Promise<Bytes> =>
  new Uint8Array(
    await subtle().deriveBits({ name: 'ECDH', public: publicKey }, privateKey, 8 * N_DH),
  );

/** ExtractAndExpand (RFC 9180 §4.1). */
const extractAndExpand = async (dhBytes: Bytes, kemContext: Bytes): Promise<Bytes> => {
  const eaePrk = await labeledExtract(KEM_SUITE_ID, EMPTY, 'eae_prk', dhBytes);
  return labeledExpand(KEM_SUITE_ID, eaePrk, 'shared_secret', kemContext, N_SECRET);
};

/** Encap (RFC 9180 §4.1). `ephemeral` is given only by the vectors' spec; otherwise it is fresh. */
const encap = async (
  pkRm: Bytes,
  ephemeral: CryptoKeyPair | undefined,
): Promise<{ sharedSecret: Bytes; enc: Bytes }> => {
  const pkR = await deserializePublicKey(pkRm);
  const pair = ephemeral ?? (await subtle().generateKey(P256, false, ['deriveBits']));
  const enc = await serializePublicKey(pair.publicKey);
  const sharedSecret = await extractAndExpand(await dh(pair.privateKey, pkR), concat(enc, pkRm));
  return { sharedSecret, enc };
};

/** Decap (RFC 9180 §4.1). `pkRm` is the recipient's own public key, serialized. */
const decap = async (enc: Bytes, skR: CryptoKey, pkRm: Bytes): Promise<Bytes> => {
  const pkE = await deserializePublicKey(enc);
  return extractAndExpand(await dh(skR, pkE), concat(enc, pkRm));
};

/** What the key schedule gives (RFC 9180 §5.1). */
export interface HpkeKeySchedule {
  keyScheduleContext: Bytes;
  secret: Bytes;
  key: Bytes;
  baseNonce: Bytes;
  exporterSecret: Bytes;
}

/** KeySchedule (RFC 9180 §5.1) in `mode_base`: `psk` and `psk_id` are empty. */
const keySchedule = async (
  aead: HpkeAead,
  sharedSecret: Bytes,
  info: Bytes,
): Promise<HpkeKeySchedule> => {
  const suiteId = hpkeSuiteId(aead);
  const pskIdHash = await labeledExtract(suiteId, EMPTY, 'psk_id_hash', EMPTY);
  const infoHash = await labeledExtract(suiteId, EMPTY, 'info_hash', info);
  const keyScheduleContext = concat(i2osp(MODE_BASE, 1), pskIdHash, infoHash);
  const secret = await labeledExtract(suiteId, sharedSecret, 'secret', EMPTY);
  return {
    keyScheduleContext,
    secret,
    key: await labeledExpand(suiteId, secret, 'key', keyScheduleContext, aead.keyLength),
    baseNonce: await labeledExpand(suiteId, secret, 'base_nonce', keyScheduleContext, N_N),
    exporterSecret: await labeledExpand(suiteId, secret, 'exp', keyScheduleContext, N_H),
  };
};

/** The sender's context of SetupBaseS, with what led to it. */
export interface HpkeSender extends HpkeKeySchedule {
  enc: Bytes;
  sharedSecret: Bytes;
}

/** The recipient's context of SetupBaseR, with what led to it. */
export interface HpkeRecipient extends HpkeKeySchedule {
  sharedSecret: Bytes;
}

interface SetupBaseSInput {
  aead: HpkeAead;
  pkRm: Bytes;
  info: Bytes;
  /** For the published vectors only; every seal of the copy makes a fresh one. */
  ephemeral?: CryptoKeyPair | undefined;
}

interface SetupBaseRInput {
  aead: HpkeAead;
  enc: Bytes;
  skR: CryptoKey;
  pkRm: Bytes;
  info: Bytes;
}

/** SetupBaseS (RFC 9180 §5.1.1). */
const setupBaseS = async ({
  aead,
  pkRm,
  info,
  ephemeral,
}: SetupBaseSInput): Promise<HpkeSender> => {
  const { sharedSecret, enc } = await encap(pkRm, ephemeral);
  return { enc, sharedSecret, ...(await keySchedule(aead, sharedSecret, info)) };
};

/** SetupBaseR (RFC 9180 §5.1.1). */
const setupBaseR = async ({
  aead,
  enc,
  skR,
  pkRm,
  info,
}: SetupBaseRInput): Promise<HpkeRecipient> => {
  const sharedSecret = await decap(enc, skR, pkRm);
  return { sharedSecret, ...(await keySchedule(aead, sharedSecret, info)) };
};

const aeadKey = (aead: HpkeAead, key: Bytes, usage: 'encrypt' | 'decrypt'): Promise<CryptoKey> => {
  if (key.length !== aead.keyLength) throw new RangeError('The AEAD key has the wrong length');
  return subtle().importKey('raw', key, { name: 'AES-GCM' }, false, [usage]);
};

/**
 * The AEAD parameters of the one message a single-shot context sends: sequence number 0, whose
 * nonce is `base_nonce` itself (ComputeNonce, RFC 9180 §5.2: `base_nonce XOR I2OSP(0, Nn)`).
 */
const firstMessage = (baseNonce: Bytes, aad: Bytes): AesGcmParams => ({
  name: 'AES-GCM',
  iv: baseNonce,
  additionalData: aad,
  tagLength: 128,
});

/** Seal in base mode, single-shot (RFC 9180 §6.1): `ct` is the ciphertext and its tag. */
const sealBase = async (
  input: SetupBaseSInput & { aad: Bytes; plaintext: Bytes },
): Promise<{ enc: Bytes; ct: Bytes }> => {
  const sender = await setupBaseS(input);
  const key = await aeadKey(input.aead, sender.key, 'encrypt');
  const ct = await subtle().encrypt(
    firstMessage(sender.baseNonce, input.aad),
    key,
    input.plaintext,
  );
  return { enc: sender.enc, ct: new Uint8Array(ct) };
};

/** Open in base mode, single-shot (RFC 9180 §6.1). Rejects when anything does not match. */
const openBase = async (input: SetupBaseRInput & { aad: Bytes; ct: Bytes }): Promise<Bytes> => {
  const recipient = await setupBaseR(input);
  const key = await aeadKey(input.aead, recipient.key, 'decrypt');
  return new Uint8Array(
    await subtle().decrypt(firstMessage(recipient.baseNonce, input.aad), key, input.ct),
  );
};

/** A P-256 pair with its private scalar and serialized public key. */
export interface DerivedKeyPair extends CryptoKeyPair {
  sk: Bytes;
  pk: Bytes;
}

/** A `pkcs8` P-256 private key holding only the scalar, which follows these 35 bytes. */
const PKCS8_P256_PREFIX = Uint8Array.from(
  '3041020100301306072a8648ce3d020106082a8648ce3d030107042730250201010420'.match(/../g) ?? [],
  (byte) => parseInt(byte, 16),
);

/**
 * The pair of a private scalar: `pk(sk)`. The browser computes the public point from a `pkcs8`
 * key that leaves it out (Node does; a browser need not, which is one reason this serves the
 * vectors only). The private key returned is non-extractable.
 */
const keyPairFromScalar = async (sk: Bytes): Promise<DerivedKeyPair> => {
  if (sk.length !== N_SK) throw new RangeError('A P-256 scalar is 32 bytes');
  const pkcs8 = concat(PKCS8_P256_PREFIX, sk);
  const readable = await subtle().importKey('pkcs8', pkcs8, P256, true, ['deriveBits']);
  const { x, y } = await subtle().exportKey('jwk', readable);
  if (x === undefined || y === undefined) throw new TypeError('The key gave no public point');
  const publicKey = await subtle().importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x, y },
    P256,
    true,
    [],
  );
  return {
    privateKey: await subtle().importKey('pkcs8', pkcs8, P256, false, ['deriveBits']),
    publicKey,
    sk,
    pk: await serializePublicKey(publicKey),
  };
};

/** DeriveKeyPair for P-256 (RFC 9180 §7.1.3; its bitmask, 0xff, clears nothing). */
const deriveKeyPair = async (ikm: Bytes): Promise<DerivedKeyPair> => {
  const dkpPrk = await labeledExtract(KEM_SUITE_ID, EMPTY, 'dkp_prk', ikm);
  for (let counter = 0; counter <= 255; counter += 1) {
    const candidate = await labeledExpand(
      KEM_SUITE_ID,
      dkpPrk,
      'candidate',
      i2osp(counter, 1),
      N_SK,
    );
    const sk = os2ip(candidate);
    if (sk !== 0n && sk < P256_ORDER) return keyPairFromScalar(candidate);
  }
  throw new Error('DeriveKeyPairError');
};

/**
 * RFC 9180 in base mode, single-shot, over DHKEM(P-256, HKDF-SHA256) and HKDF-SHA256, with the
 * AEAD as a parameter. The copy seals and opens through `sealRecord` and `openRecord`; these are
 * exported for the published vectors, which check every step.
 */
export const hpke = {
  setupBaseS,
  setupBaseR,
  sealBase,
  openBase,
  deriveKeyPair,
  keyPairFromScalar,
  p256Order: P256_ORDER,
} as const;

// ── The copy ────────────────────────────────────────────────────────────────────────────────────

/** HPKE's `info` for every record (§3.5). */
export const HPKE_INFO = 'ecms-offline-v1';
/** HKDF's `info` for the KEK from the PRF result (§3.4). */
export const KEK_INFO = 'ecms-offline-kek-v1';
/** The copy's AEAD; its KEM and KDF are the ones above. */
export const COPY_AEAD = AES_256_GCM;
/** The version of the envelope `{ v, shape, enc, ct }` (§3.5). */
export const ENVELOPE_VERSION = 1;

/** A PRF result, and the salt it was evaluated on, are 32 bytes each (§3.3). */
const PRF_BYTES = 32;
const WRAP_IV_BYTES = 12;
/** The PIN's PBKDF2 salt (`header.pinSalt`): 32 random bytes, as the PRF salt is (§3.5). */
export const PIN_SALT_BYTES = 32;
/** What `kekFromPin` derives from: six ASCII digits, folded by the caller (`pin.ts`). */
const PIN_DIGITS = /^[0-9]{6}$/;

export type CopyCryptoFailure =
  /** The KEK did not open the wrapped key: another PRF result (or PIN), or a wrap changed. */
  | 'unwrap'
  /** The record did not open under this copy key and binding, or was changed in storage. */
  | 'open'
  /** Not an envelope this build reads. */
  | 'envelope';

const FAILURE_MESSAGES: Record<CopyCryptoFailure, string> = {
  unwrap: 'The key did not open the saved copy key.',
  open: 'The saved record did not open.',
  envelope: 'The saved record is not one this version reads.',
};

export class CopyCryptoError extends Error {
  readonly failure: CopyCryptoFailure;

  constructor(failure: CopyCryptoFailure) {
    super(FAILURE_MESSAGES[failure]);
    this.name = 'CopyCryptoError';
    this.failure = failure;
  }
}

/** The private half wrapped, and the public half, as the header keeps them (§3.5). */
export interface WrappedCopyKey {
  wrappedPrivateKey: Bytes;
  wrapIv: Bytes;
  publicKeyJwk: JsonWebKey;
}

/**
 * The unlocked copy key, held in memory only: the non-extractable private half, and the public
 * half serialized (`pkRm`), which opening a record needs beside it.
 */
export interface CopyKey {
  readonly privateKey: CryptoKey;
  readonly publicKey: Bytes;
}

/** A record's place: the associated data binds it to both. */
export interface RecordBinding {
  grantId: string;
  recordKey: string;
}

/** What the `records` store holds for each key (§3.5). */
export interface RecordEnvelope {
  v: typeof ENVELOPE_VERSION;
  /** The shape version of the entry that wrote it (§3.6). */
  shape: number;
  /** HPKE's encapsulated key. */
  enc: Bytes;
  /** The sealed bytes. */
  ct: Bytes;
}

const isBytes = (value: unknown): value is Bytes =>
  value instanceof Uint8Array && value.buffer instanceof ArrayBuffer;

const isShape = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/** Whether `value` has the envelope's form (it says nothing of whether it opens). */
export const isRecordEnvelope = (value: unknown): value is RecordEnvelope => {
  if (typeof value !== 'object' || value === null) return false;
  const envelope = value as Record<string, unknown>;
  return (
    envelope.v === ENVELOPE_VERSION &&
    isShape(envelope.shape) &&
    isBytes(envelope.enc) &&
    isBytes(envelope.ct)
  );
};

/** The associated data of a record: `ecms-offline:v1:<grantId>:<recordKey>` (§3.5). */
export const recordAad = ({ grantId, recordKey }: RecordBinding): string => {
  // A grant id is an ObjectId; one with a colon would make two bindings read the same.
  if (grantId === '' || grantId.includes(':')) throw new TypeError('Not a grant id');
  if (recordKey === '') throw new TypeError('Not a record key');
  return `ecms-offline:v1:${grantId}:${recordKey}`;
};

/** The public half as the header keeps it: `kty`, `crv`, `x`, `y`, and never `d`. */
const publicJwkOf = (jwk: JsonWebKey): JsonWebKey => {
  const { kty, crv, x, y } = jwk;
  if (kty !== 'EC' || crv !== 'P-256' || x === undefined || y === undefined) {
    throw new TypeError('Not a P-256 public key');
  }
  return { kty, crv, x, y };
};

/** `pkRm` of the header's public key. */
const serializedPublicKeyOf = async (publicKeyJwk: JsonWebKey): Promise<Bytes> =>
  serializePublicKey(await subtle().importKey('jwk', publicJwkOf(publicKeyJwk), P256, true, []));

/**
 * The KEK from the passkey's PRF result (§3.4): HKDF-SHA256 with the PRF salt as its salt and
 * `ecms-offline-kek-v1` as its info. The same result and salt always give the same KEK; it is
 * non-extractable and only wraps and unwraps.
 */
export const kekFromPrf = async (prfFirst: BufferSource, prfSalt: Bytes): Promise<CryptoKey> => {
  if (prfFirst.byteLength !== PRF_BYTES) throw new TypeError('A PRF result is 32 bytes');
  if (prfSalt.length !== PRF_BYTES) throw new TypeError('The PRF salt is 32 bytes');
  const ikm = await subtle().importKey('raw', prfFirst, 'HKDF', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: prfSalt, info: utf8(KEK_INFO) },
    ikm,
    { name: 'AES-GCM', length: 256 },
    false,
    ['wrapKey', 'unwrapKey'],
  );
};

// ── PBKDF2-SHA256 (the PIN, S3b) ────────────────────────────────────────────────────────────────

const isIterations = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;

/** The PBKDF2 parameters of both the PIN's KEK and the calibration's probe: SHA-256, as given. */
const pbkdf2Params = (salt: Bytes, iterations: number): Pbkdf2Params => ({
  name: 'PBKDF2',
  hash: 'SHA-256',
  salt,
  iterations,
});

/** PBKDF2-SHA256's first `length` bits of `password`, salted with `salt`, after `iterations`. */
const pbkdf2Bits = async (
  password: Bytes,
  salt: Bytes,
  iterations: number,
  length: number,
): Promise<Bytes> => {
  if (!isIterations(iterations)) throw new TypeError('An iteration count is a whole number');
  const base = await subtle().importKey('raw', password, 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await subtle().deriveBits(pbkdf2Params(salt, iterations), base, length));
};

/**
 * PBKDF2-SHA256 as raw bits, exported for RFC 7914 §11's published vector only, which pins the
 * parameters the PIN's KEK and the probe share. The copy never derives the PIN's bits: its KEK
 * comes from `kekFromPin`, as a key that cannot be read.
 */
export const pbkdf2 = { bits: pbkdf2Bits } as const;

/**
 * The calibration's measure (`pin.ts`): one PBKDF2-SHA256 derivation of 256 bits, the KEK's size,
 * with `iterations`, over a fresh random password and salt. It takes nothing else, so it never
 * sees the PIN, and what it derives is dropped.
 */
export const pbkdf2Probe = async (iterations: number): Promise<void> => {
  const password = crypto.getRandomValues(new Uint8Array(PIN_SALT_BYTES));
  const salt = crypto.getRandomValues(new Uint8Array(PIN_SALT_BYTES));
  (await pbkdf2Bits(password, salt, iterations, 256)).fill(0);
};

/**
 * The KEK from the PIN (§3.4, §3.5): PBKDF2-SHA256 over the UTF-8 of `pin` (six ASCII digits:
 * the caller folds what was typed, `pin.ts` `normalizePin`), salted with the 32-byte `pinSalt`,
 * with `iterations` (the count recorded in the header). The same PIN, salt and count always give
 * the same KEK; it is non-extractable and only wraps and unwraps. The PIN's bytes are zeroed once
 * imported. Another PIN, salt or count gives a KEK that does not open the wrap (`unwrap`).
 */
export const kekFromPin = async (
  pin: string,
  pinSalt: Bytes,
  iterations: number,
): Promise<CryptoKey> => {
  if (!PIN_DIGITS.test(pin)) throw new TypeError('A PIN is six ASCII digits');
  if (!isBytes(pinSalt) || pinSalt.length !== PIN_SALT_BYTES) {
    throw new TypeError('The PIN salt is 32 bytes');
  }
  if (!isIterations(iterations)) throw new TypeError('An iteration count is a whole number');
  const digits = utf8(pin);
  let base: CryptoKey;
  try {
    base = await subtle().importKey('raw', digits, 'PBKDF2', false, ['deriveKey']);
  } finally {
    digits.fill(0);
  }
  return subtle().deriveKey(
    pbkdf2Params(pinSalt, iterations),
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['wrapKey', 'unwrapKey'],
  );
};

/**
 * Open the wrapped private half with `kek`: the copy key, non-extractable, usable for
 * `deriveBits` only. A KEK that does not open it rejects with `unwrap`.
 */
export const unwrapCopyKey = async (wrapped: WrappedCopyKey, kek: CryptoKey): Promise<CopyKey> => {
  const publicKey = await serializedPublicKeyOf(wrapped.publicKeyJwk);
  if (!isBytes(wrapped.wrapIv) || wrapped.wrapIv.length !== WRAP_IV_BYTES) {
    throw new CopyCryptoError('unwrap');
  }
  try {
    const privateKey = await subtle().unwrapKey(
      'pkcs8',
      wrapped.wrappedPrivateKey,
      kek,
      { name: 'AES-GCM', iv: wrapped.wrapIv },
      P256,
      false,
      ['deriveBits'],
    );
    return { privateKey, publicKey };
  } catch (error) {
    // The tag did not verify (another KEK, a changed wrap or IV), or what it opened is no key.
    if (error instanceof DOMException && ['OperationError', 'DataError'].includes(error.name)) {
      throw new CopyCryptoError('unwrap');
    }
    throw error;
  }
};

/**
 * Make the copy key under `kek` (enrolment, §3.3): what the header keeps, and the copy key itself,
 * already opened from that wrap.
 */
export const makeCopyKey = async (
  kek: CryptoKey,
): Promise<{ wrapped: WrappedCopyKey; copyKey: CopyKey }> => {
  const pair = await subtle().generateKey(P256, true, ['deriveBits']);
  const wrapIv = crypto.getRandomValues(new Uint8Array(WRAP_IV_BYTES));
  const wrappedPrivateKey = new Uint8Array(
    await subtle().wrapKey('pkcs8', pair.privateKey, kek, { name: 'AES-GCM', iv: wrapIv }),
  );
  const publicKeyJwk = publicJwkOf(await subtle().exportKey('jwk', pair.publicKey));
  const wrapped: WrappedCopyKey = { wrappedPrivateKey, wrapIv, publicKeyJwk };
  return { wrapped, copyKey: await unwrapCopyKey(wrapped, kek) };
};

/**
 * Seal one record to the copy's public half: what `records` keeps under `binding.recordKey`.
 * `value` is the record (JSON); `shape` is its entry's shape version. A key that carries its
 * private half (`d`) is refused: the header keeps only the public one.
 */
export const sealRecord = async (
  publicKeyJwk: JsonWebKey,
  binding: RecordBinding,
  shape: number,
  value: unknown,
): Promise<RecordEnvelope> => {
  if ('d' in publicKeyJwk) throw new TypeError('A record is sealed to the public half only');
  if (!isShape(shape)) throw new TypeError('A shape version is a whole number');
  if (value === undefined) throw new TypeError('A record holds a value');
  const plaintext = utf8(JSON.stringify({ shape, value }));
  const { enc, ct } = await sealBase({
    aead: COPY_AEAD,
    pkRm: await serializedPublicKeyOf(publicKeyJwk),
    info: utf8(HPKE_INFO),
    aad: utf8(recordAad(binding)),
    plaintext,
  });
  return { v: ENVELOPE_VERSION, shape, enc, ct };
};

const sealedShapeAndValue = (plaintext: Bytes): { shape: unknown; value: unknown } | null => {
  try {
    const parsed: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plaintext));
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as { shape: unknown; value: unknown })
      : null;
  } catch {
    return null;
  }
};

/**
 * Open one record with the copy key. It opens only under the key, grant and record key it was
 * sealed for, with its `enc`, `ct` and `shape` as they were written; anything else rejects with
 * `open`, and an envelope of another form with `envelope`.
 */
export const openRecord = async (
  copyKey: CopyKey,
  binding: RecordBinding,
  envelope: RecordEnvelope,
): Promise<{ shape: number; value: unknown }> => {
  if (!isRecordEnvelope(envelope)) throw new CopyCryptoError('envelope');
  const aad = utf8(recordAad(binding));
  let plaintext: Bytes;
  try {
    plaintext = await openBase({
      aead: COPY_AEAD,
      enc: envelope.enc,
      skR: copyKey.privateKey,
      pkRm: copyKey.publicKey,
      info: utf8(HPKE_INFO),
      aad,
      ct: envelope.ct,
    });
  } catch {
    throw new CopyCryptoError('open');
  }
  const sealed = sealedShapeAndValue(plaintext);
  if (sealed === null || sealed.shape !== envelope.shape) throw new CopyCryptoError('open');
  return { shape: envelope.shape, value: sealed.value };
};
