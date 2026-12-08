// The copy's cryptography (offline-mode design §3.4–§3.5, §6), on real Node WebCrypto:
// - HPKE against RFC 9180's published base-mode vectors for DHKEM(P-256, HKDF-SHA256), HKDF-SHA256,
//   every step (DeriveKeyPair, Encap and Decap, the key schedule, the first encryption): the
//   copy's own suite, AES-256-GCM, and Appendix A.3's AES-128-GCM;
// - a record's round trip, sealed with the public half only, under `ecms-offline-v1` and its
//   associated data;
// - a record that does not open: another grant, another record key, a changed `enc`, `ct` or
//   `shape`, another copy key;
// - the copy key's wrap: a round trip, a KEK that is not the one (another PRF result: what a wrong
//   PIN will be in S3b) refused, a changed wrap refused, and the unwrapped key non-extractable;
// - the PRF KEK deterministic, and HKDF-SHA256 of the PRF result under `ecms-offline-kek-v1`;
// - the PIN KEK (S3b): deterministic; PBKDF2-SHA256 over the PIN's UTF-8 with the salt and the
//   count, as an independent derivation gives it, whose parameters RFC 7914 §11's published
//   PBKDF2-SHA256 vectors pin; another PIN, salt or count does not unwrap; non-extractable, wrap
//   and unwrap only; a PIN, salt or count of the wrong shape refused. Counts are small here, to
//   keep the suite fast: the floor is `pin.ts`'s policy, not this file's;
// - the calibration's probe: PBKDF2 over random bytes, with the count it is given.
import { describe, expect, it, vi } from 'vitest';
import {
  AES_128_GCM,
  COPY_AEAD,
  CopyCryptoError,
  ENVELOPE_VERSION,
  HPKE_INFO,
  KEK_INFO,
  PIN_SALT_BYTES,
  hpke,
  isRecordEnvelope,
  kekFromPin,
  kekFromPrf,
  makeCopyKey,
  openRecord,
  pbkdf2,
  pbkdf2Probe,
  recordAad,
  sealRecord,
  unwrapCopyKey,
  type Bytes,
  type RecordEnvelope,
} from './copy-crypto';
import { PIN, SHORT_PIN } from './pin-fixtures';

const hex = (text: string): Bytes =>
  Uint8Array.from(text.match(/../g) ?? [], (b) => parseInt(b, 16));
const toHex = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
const utf8 = (text: string): Bytes => new TextEncoder().encode(text);

const failureOf = async (promise: Promise<unknown>): Promise<unknown> =>
  promise.then(
    () => {
      throw new Error('expected a rejection');
    },
    (error: unknown) => error,
  );

const expectFailure = async (promise: Promise<unknown>, failure: string): Promise<void> => {
  const error = await failureOf(promise);
  expect(error).toBeInstanceOf(CopyCryptoError);
  expect((error as CopyCryptoError).failure).toBe(failure);
};

// RFC 9180, Appendix A.3: DHKEM(P-256, HKDF-SHA256), HKDF-SHA256, AES-128-GCM; mode 0 (base);
// the setup and the encryption with sequence number 0. Copied byte for byte from the JSON the
// appendix publishes its vectors in ([TestVectors]: cfrg/draft-irtf-cfrg-hpke, commit 5f503c5,
// `test-vectors.json`), not typed.
const A3 = {
  info: '4f6465206f6e2061204772656369616e2055726e',
  ikmE: '4270e54ffd08d79d5928020af4686d8f6b7d35dbe470265f1f5aa22816ce860e',
  pkEm:
    '04a92719c6195d5085104f469a8b9814d5838ff72b60501e2c4466e5e67b325a' +
    'c98536d7b61a1af4b78e5b7f951c0900be863c403ce65c9bfcb9382657222d18' +
    'c4',
  skEm: '4995788ef4b9d6132b249ce59a77281493eb39af373d236a1fe415cb0c2d7beb',
  ikmR: '668b37171f1072f3cf12ea8a236a45df23fc13b82af3609ad1e354f6ef817550',
  pkRm:
    '04fe8c19ce0905191ebc298a9245792531f26f0cece2460639e8bc39cb7f706a' +
    '826a779b4cf969b8a0e539c7f62fb3d30ad6aa8f80e30f1d128aafd68a2ce72e' +
    'a0',
  skRm: 'f3ce7fdae57e1a310d87f1ebbde6f328be0a99cdbcadf4d6589cf29de4b8ffd2',
  enc:
    '04a92719c6195d5085104f469a8b9814d5838ff72b60501e2c4466e5e67b325a' +
    'c98536d7b61a1af4b78e5b7f951c0900be863c403ce65c9bfcb9382657222d18' +
    'c4',
  sharedSecret: 'c0d26aeab536609a572b07695d933b589dcf363ff9d93c93adea537aeabb8cb8',
  keyScheduleContext:
    '00b88d4e6d91759e65e87c470e8b9141113e9ad5f0c8ceefc1e088c82e698050' +
    '0798e486f9c9c09c9b5c753ac72d6005de254c607d1b534ed11d493ae1c1d9ac' +
    '85',
  secret: '2eb7b6bf138f6b5aff857414a058a3f1750054a9ba1f72c2cf0684a6f20b10e1',
  key: '868c066ef58aae6dc589b6cfdd18f97e',
  baseNonce: '4e0bc5018beba4bf004cca59',
  exporterSecret: '14ad94af484a7ad3ef40e9f3be99ecc6fa9036df9d4920548424df127ee0d99f',
  seq0: {
    pt: '4265617574792069732074727574682c20747275746820626561757479',
    aad: '436f756e742d30',
    nonce: '4e0bc5018beba4bf004cca59',
    ct:
      '5ad590bb8baa577f8619db35a36311226a896e7342a6d836d8b7bcd2f20b6c7f' +
      '9076ac232e3ab2523f39513434',
  },
} as const;

describe('HPKE: RFC 9180 Appendix A.3, base mode', () => {
  it('DeriveKeyPair gives the published sender and recipient pairs', async () => {
    const sender = await hpke.deriveKeyPair(hex(A3.ikmE));
    const recipient = await hpke.deriveKeyPair(hex(A3.ikmR));
    expect(toHex(sender.sk)).toBe(A3.skEm);
    expect(toHex(sender.pk)).toBe(A3.pkEm);
    expect(toHex(recipient.sk)).toBe(A3.skRm);
    expect(toHex(recipient.pk)).toBe(A3.pkRm);
  });

  it('SetupBaseS gives the published enc, shared secret and key schedule', async () => {
    const ephemeral = await hpke.deriveKeyPair(hex(A3.ikmE));
    const sender = await hpke.setupBaseS({
      aead: AES_128_GCM,
      pkRm: hex(A3.pkRm),
      info: hex(A3.info),
      ephemeral,
    });
    expect(toHex(sender.enc)).toBe(A3.enc);
    expect(toHex(sender.sharedSecret)).toBe(A3.sharedSecret);
    expect(toHex(sender.keyScheduleContext)).toBe(A3.keyScheduleContext);
    expect(toHex(sender.secret)).toBe(A3.secret);
    expect(toHex(sender.key)).toBe(A3.key);
    expect(toHex(sender.baseNonce)).toBe(A3.baseNonce);
    expect(toHex(sender.exporterSecret)).toBe(A3.exporterSecret);
    // Sequence number 0's nonce is the base nonce itself.
    expect(A3.seq0.nonce).toBe(A3.baseNonce);
  });

  it('SetupBaseR, from the published enc and recipient key, reaches the same context', async () => {
    const recipient = await hpke.keyPairFromScalar(hex(A3.skRm));
    const context = await hpke.setupBaseR({
      aead: AES_128_GCM,
      enc: hex(A3.enc),
      skR: recipient.privateKey,
      pkRm: hex(A3.pkRm),
      info: hex(A3.info),
    });
    expect(toHex(context.sharedSecret)).toBe(A3.sharedSecret);
    expect(toHex(context.key)).toBe(A3.key);
    expect(toHex(context.baseNonce)).toBe(A3.baseNonce);
    expect(toHex(context.exporterSecret)).toBe(A3.exporterSecret);
  });

  it('the first encryption seals to the published ciphertext and opens back', async () => {
    const ephemeral = await hpke.deriveKeyPair(hex(A3.ikmE));
    const sealed = await hpke.sealBase({
      aead: AES_128_GCM,
      pkRm: hex(A3.pkRm),
      info: hex(A3.info),
      ephemeral,
      aad: hex(A3.seq0.aad),
      plaintext: hex(A3.seq0.pt),
    });
    expect(toHex(sealed.enc)).toBe(A3.enc);
    expect(toHex(sealed.ct)).toBe(A3.seq0.ct);

    const recipient = await hpke.keyPairFromScalar(hex(A3.skRm));
    const opened = await hpke.openBase({
      aead: AES_128_GCM,
      enc: hex(A3.enc),
      skR: recipient.privateKey,
      pkRm: hex(A3.pkRm),
      info: hex(A3.info),
      aad: hex(A3.seq0.aad),
      ct: hex(A3.seq0.ct),
    });
    expect(toHex(opened)).toBe(A3.seq0.pt);
  });

  it('the published ciphertext does not open with another aad or info', async () => {
    const recipient = await hpke.keyPairFromScalar(hex(A3.skRm));
    const open = (aad: Bytes, info: Bytes) =>
      hpke.openBase({
        aead: AES_128_GCM,
        enc: hex(A3.enc),
        skR: recipient.privateKey,
        pkRm: hex(A3.pkRm),
        info,
        aad,
        ct: hex(A3.seq0.ct),
      });
    await expect(open(utf8('Count-1'), hex(A3.info))).rejects.toThrow();
    await expect(open(hex(A3.seq0.aad), utf8('another info'))).rejects.toThrow();
  });

  it("DeriveKeyPair's bound is P-256's order: (n - 1)·G is -G", async () => {
    const scalar = (value: bigint): Bytes => hex(value.toString(16).padStart(64, '0'));
    const one = await hpke.keyPairFromScalar(scalar(1n));
    const minusOne = await hpke.keyPairFromScalar(scalar(hpke.p256Order - 1n));
    expect(toHex(minusOne.pk.subarray(1, 33))).toBe(toHex(one.pk.subarray(1, 33)));
    expect(toHex(minusOne.pk.subarray(33))).not.toBe(toHex(one.pk.subarray(33)));
  });

  it('refuses an enc that is not an uncompressed P-256 point', async () => {
    const recipient = await hpke.keyPairFromScalar(hex(A3.skRm));
    const open = (enc: Bytes) =>
      hpke.openBase({
        aead: AES_128_GCM,
        enc,
        skR: recipient.privateKey,
        pkRm: hex(A3.pkRm),
        info: hex(A3.info),
        aad: hex(A3.seq0.aad),
        ct: hex(A3.seq0.ct),
      });
    await expect(open(hex(A3.enc).subarray(0, 33))).rejects.toThrow(TypeError);
    const notOnCurve = hex(A3.enc);
    notOnCurve[64] = (notOnCurve[64] ?? 0) ^ 0x01;
    await expect(open(notOnCurve)).rejects.toThrow();
  });
});

// The copy's own suite: DHKEM(P-256, HKDF-SHA256), HKDF-SHA256, AES-256-GCM (`aead_id` 0x0002);
// mode 0 (base); the setup and the encryption with sequence number 0. RFC 9180's text prints no
// vector for this suite, but the JSON its Appendix A publishes the vectors in ([TestVectors],
// commit 5f503c5, the entry `mode 0, kem_id 16, kdf_id 1, aead_id 2`) holds one. Copied byte for
// byte from that entry, not typed. It pins what A.3 cannot: the AEAD's id inside the suite id, and
// Nk = 32 in the key schedule's `key`.
const A256 = {
  info: '4f6465206f6e2061204772656369616e2055726e',
  ikmE: 'a90d3417c3da9cb6c6ae19b4b5dd6cc9529a4cc24efb7ae0ace1f31887a8cd6c',
  pkEm:
    '04c06b4f6bebc7bb495cb797ab753f911aff80aefb86fd8b6fcc35525f3ab5f0' +
    '3e0b21bd31a86c6048af3cb2d98e0d3bf01da5cc4c39ff5370d331a4f1f7d5a4' +
    'e0',
  skEm: '90345e3a1d116c1dd39ae76d95ab858c142223a63e44f8f85318cfa91a84858e',
  ikmR: 'a0ce15d49e28bd47a18a97e147582d814b08cbe00109fed5ec27d1b4e9f6f5e3',
  pkRm:
    '04abc7e49a4c6b3566d77d0304addc6ed0e98512ffccf505e6a8e3eb25c68513' +
    '6f853148544876de76c0f2ef99cdc3a05ccf5ded7860c7c021238f9e2073d235' +
    '6c',
  skRm: '317f915db7bc629c48fe765587897e01e282d3e8445f79f27f65d031a88082b2',
  enc:
    '04c06b4f6bebc7bb495cb797ab753f911aff80aefb86fd8b6fcc35525f3ab5f0' +
    '3e0b21bd31a86c6048af3cb2d98e0d3bf01da5cc4c39ff5370d331a4f1f7d5a4' +
    'e0',
  sharedSecret: '48893fecd82f7c3456af6a42d8f56325d21e08c10fa81299986aaff54cde7b49',
  keyScheduleContext:
    '008fc3aeb832490a4b5ab3e42023287db29a1f4bc7c222c0df228727b70a4021' +
    '127f1ff3fd1aa97af7e5d473e1cb01ba74831133d9659b6c26b03a038a49a840' +
    '74',
  secret: '520da82c752ee6e0be7aafbad57a62535d266b6333513d3eb94cb497dceaf94e',
  key: 'ee16802a936d5f544771131900ee6973d0551de9e852ece2ef34bf0d5f9e1d1d',
  baseNonce: '9bc50980832a7b4b58c40161',
  exporterSecret: 'a8e9a7e62621879fdc89cea7da8e6153458f463e2851baaf009a7461d699cfb6',
  seq0: {
    pt: '4265617574792069732074727574682c20747275746820626561757479',
    aad: '436f756e742d30',
    nonce: '9bc50980832a7b4b58c40161',
    ct:
      '58c61a45059d0c5704560e9d88b564a8b63f1364b8d1fcb3c4c6ddc1d2917424' +
      '65e902cd216f8908da49f8f96f',
  },
} as const;

describe('HPKE: the copy’s own suite, AES-256-GCM, against the published vector', () => {
  it('is the suite the copy seals with: aead_id 0x0002, a 32-byte key', () => {
    expect(COPY_AEAD).toEqual({ id: 0x0002, keyLength: 32 });
  });

  it('DeriveKeyPair gives the published sender and recipient pairs', async () => {
    const sender = await hpke.deriveKeyPair(hex(A256.ikmE));
    const recipient = await hpke.deriveKeyPair(hex(A256.ikmR));
    expect(toHex(sender.sk)).toBe(A256.skEm);
    expect(toHex(sender.pk)).toBe(A256.pkEm);
    expect(toHex(recipient.sk)).toBe(A256.skRm);
    expect(toHex(recipient.pk)).toBe(A256.pkRm);
  });

  it('SetupBaseS gives the published enc, shared secret and key schedule', async () => {
    const ephemeral = await hpke.deriveKeyPair(hex(A256.ikmE));
    const sender = await hpke.setupBaseS({
      aead: COPY_AEAD,
      pkRm: hex(A256.pkRm),
      info: hex(A256.info),
      ephemeral,
    });
    expect(toHex(sender.enc)).toBe(A256.enc);
    expect(toHex(sender.sharedSecret)).toBe(A256.sharedSecret);
    expect(toHex(sender.keyScheduleContext)).toBe(A256.keyScheduleContext);
    expect(toHex(sender.secret)).toBe(A256.secret);
    expect(toHex(sender.key)).toBe(A256.key);
    expect(sender.key).toHaveLength(32);
    expect(toHex(sender.baseNonce)).toBe(A256.baseNonce);
    expect(toHex(sender.exporterSecret)).toBe(A256.exporterSecret);
    expect(A256.seq0.nonce).toBe(A256.baseNonce);
  });

  it('SetupBaseR, from the published enc and recipient key, reaches the same context', async () => {
    const recipient = await hpke.keyPairFromScalar(hex(A256.skRm));
    const context = await hpke.setupBaseR({
      aead: COPY_AEAD,
      enc: hex(A256.enc),
      skR: recipient.privateKey,
      pkRm: hex(A256.pkRm),
      info: hex(A256.info),
    });
    expect(toHex(context.sharedSecret)).toBe(A256.sharedSecret);
    expect(toHex(context.key)).toBe(A256.key);
    expect(toHex(context.baseNonce)).toBe(A256.baseNonce);
    expect(toHex(context.exporterSecret)).toBe(A256.exporterSecret);
  });

  it('the first encryption seals to the published ciphertext and opens back', async () => {
    const ephemeral = await hpke.deriveKeyPair(hex(A256.ikmE));
    const sealed = await hpke.sealBase({
      aead: COPY_AEAD,
      pkRm: hex(A256.pkRm),
      info: hex(A256.info),
      ephemeral,
      aad: hex(A256.seq0.aad),
      plaintext: hex(A256.seq0.pt),
    });
    expect(toHex(sealed.enc)).toBe(A256.enc);
    expect(toHex(sealed.ct)).toBe(A256.seq0.ct);

    const recipient = await hpke.keyPairFromScalar(hex(A256.skRm));
    const opened = await hpke.openBase({
      aead: COPY_AEAD,
      enc: hex(A256.enc),
      skR: recipient.privateKey,
      pkRm: hex(A256.pkRm),
      info: hex(A256.info),
      aad: hex(A256.seq0.aad),
      ct: hex(A256.seq0.ct),
    });
    expect(toHex(opened)).toBe(A256.seq0.pt);
  });

  it('the published ciphertext does not open as AES-128-GCM', async () => {
    const recipient = await hpke.keyPairFromScalar(hex(A256.skRm));
    await expect(
      hpke.openBase({
        aead: AES_128_GCM,
        enc: hex(A256.enc),
        skR: recipient.privateKey,
        pkRm: hex(A256.pkRm),
        info: hex(A256.info),
        aad: hex(A256.seq0.aad),
        ct: hex(A256.seq0.ct),
      }),
    ).rejects.toThrow();
  });
});

// ── The copy ───────────────────────────────────────────────────────────────────────────────────

const GRANT = '65f0c0ffee0000000000abcd';
const OTHER_GRANT = '65f0c0ffee0000000000abce';
const prfResult = (fill: number): Bytes => new Uint8Array(32).fill(fill);
const SALT = new Uint8Array(32).fill(7);
const kekOf = (fill: number, salt: Bytes = SALT) => kekFromPrf(prfResult(fill), salt);

const ME_RECORD = { id: 'u1', employeeId: 'e1', permissions: { 'attendance.view': 'own' } };

const sealedMe = async () => {
  const { wrapped, copyKey } = await makeCopyKey(await kekOf(1));
  const envelope = await sealRecord(
    wrapped.publicKeyJwk,
    { grantId: GRANT, recordKey: 'me' },
    3,
    ME_RECORD,
  );
  return { wrapped, copyKey, envelope };
};

describe('a record', () => {
  it('round-trips: sealed with the public half, opened with the copy key', async () => {
    const { copyKey, envelope } = await sealedMe();
    expect(envelope.v).toBe(ENVELOPE_VERSION);
    expect(envelope.shape).toBe(3);
    expect(envelope.enc).toHaveLength(65);
    expect(isRecordEnvelope(envelope)).toBe(true);
    await expect(
      openRecord(copyKey, { grantId: GRANT, recordKey: 'me' }, envelope),
    ).resolves.toEqual({ shape: 3, value: ME_RECORD });
  });

  it('is HPKE with AES-256-GCM, info ecms-offline-v1 and the record’s associated data', async () => {
    expect(HPKE_INFO).toBe('ecms-offline-v1');
    expect(COPY_AEAD.id).toBe(0x0002);
    expect(recordAad({ grantId: GRANT, recordKey: 'query:["me","applications"]' })).toBe(
      `ecms-offline:v1:${GRANT}:query:["me","applications"]`,
    );
    const { copyKey, envelope } = await sealedMe();
    const open = (info: string) =>
      hpke.openBase({
        aead: COPY_AEAD,
        enc: envelope.enc,
        skR: copyKey.privateKey,
        pkRm: copyKey.publicKey,
        info: utf8(info),
        aad: utf8(`ecms-offline:v1:${GRANT}:me`),
        ct: envelope.ct,
      });
    const plaintext = new TextDecoder().decode(await open('ecms-offline-v1'));
    expect(JSON.parse(plaintext)).toEqual({ shape: 3, value: ME_RECORD });
    await expect(open('ecms-offline-v2')).rejects.toThrow();
  });

  it('needs only the public half to be sealed, and refuses a key carrying the private half', async () => {
    const { copyKey, wrapped } = await sealedMe();
    expect(Object.keys(wrapped.publicKeyJwk).sort()).toEqual(['crv', 'kty', 'x', 'y']);
    const publicOnly: JsonWebKey = { ...wrapped.publicKeyJwk };
    const envelope = await sealRecord(publicOnly, { grantId: GRANT, recordKey: 'draft:x' }, 1, 'a');
    await expect(
      openRecord(copyKey, { grantId: GRANT, recordKey: 'draft:x' }, envelope),
    ).resolves.toEqual({ shape: 1, value: 'a' });

    const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
      'deriveBits',
    ]);
    const privateJwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
    await expect(
      sealRecord(privateJwk, { grantId: GRANT, recordKey: 'me' }, 1, 'a'),
    ).rejects.toThrow(TypeError);
  });

  it('is sealed afresh each time: a new encapsulated key and ciphertext', async () => {
    const { wrapped } = await sealedMe();
    const binding = { grantId: GRANT, recordKey: 'me' };
    const first = await sealRecord(wrapped.publicKeyJwk, binding, 3, ME_RECORD);
    const second = await sealRecord(wrapped.publicKeyJwk, binding, 3, ME_RECORD);
    expect(toHex(first.enc)).not.toBe(toHex(second.enc));
    expect(toHex(first.ct)).not.toBe(toHex(second.ct));
  });

  it('does not open under another grant or another record key', async () => {
    const { copyKey, envelope } = await sealedMe();
    await expectFailure(
      openRecord(copyKey, { grantId: OTHER_GRANT, recordKey: 'me' }, envelope),
      'open',
    );
    await expectFailure(
      openRecord(copyKey, { grantId: GRANT, recordKey: 'query:["me","applications"]' }, envelope),
      'open',
    );
  });

  it('does not open with its enc, ct or shape changed', async () => {
    const { copyKey, envelope } = await sealedMe();
    const binding = { grantId: GRANT, recordKey: 'me' };
    const flipped = (bytes: Bytes, at: number): Bytes => {
      const copy = new Uint8Array(bytes);
      copy[at] = (copy[at] ?? 0) ^ 0x01;
      return copy;
    };
    await expectFailure(
      openRecord(copyKey, binding, { ...envelope, enc: flipped(envelope.enc, 40) }),
      'open',
    );
    await expectFailure(
      openRecord(copyKey, binding, { ...envelope, ct: flipped(envelope.ct, 0) }),
      'open',
    );
    await expectFailure(
      openRecord(copyKey, binding, {
        ...envelope,
        ct: flipped(envelope.ct, envelope.ct.length - 1),
      }),
      'open',
    );
    await expectFailure(openRecord(copyKey, binding, { ...envelope, shape: 4 }), 'open');
    await expectFailure(
      openRecord(copyKey, binding, { ...envelope, v: 2 } as unknown as RecordEnvelope),
      'envelope',
    );
  });

  it('does not open with another copy key', async () => {
    const { envelope } = await sealedMe();
    const other = await makeCopyKey(await kekOf(1));
    await expectFailure(
      openRecord(other.copyKey, { grantId: GRANT, recordKey: 'me' }, envelope),
      'open',
    );
  });

  it('refuses a binding that would read as another', () => {
    expect(() => recordAad({ grantId: `${GRANT}:me`, recordKey: 'x' })).toThrow(TypeError);
    expect(() => recordAad({ grantId: '', recordKey: 'me' })).toThrow(TypeError);
    expect(() => recordAad({ grantId: GRANT, recordKey: '' })).toThrow(TypeError);
  });
});

describe('the copy key', () => {
  it('round-trips through its wrap: what one copy key seals, its unwrapped self opens', async () => {
    const kek = await kekOf(1);
    const { wrapped } = await makeCopyKey(kek);
    expect(wrapped.wrapIv).toHaveLength(12);
    const envelope = await sealRecord(
      wrapped.publicKeyJwk,
      { grantId: GRANT, recordKey: 'me' },
      1,
      {
        a: 1,
      },
    );
    const reopened = await unwrapCopyKey(wrapped, kek);
    await expect(
      openRecord(reopened, { grantId: GRANT, recordKey: 'me' }, envelope),
    ).resolves.toEqual({ shape: 1, value: { a: 1 } });
  });

  it('is non-extractable once unwrapped, and only derives bits', async () => {
    const kek = await kekOf(1);
    const { wrapped, copyKey } = await makeCopyKey(kek);
    for (const key of [copyKey.privateKey, (await unwrapCopyKey(wrapped, kek)).privateKey]) {
      expect(key.extractable).toBe(false);
      expect(key.type).toBe('private');
      expect(key.usages).toEqual(['deriveBits']);
      await expect(crypto.subtle.exportKey('pkcs8', key)).rejects.toThrow();
      await expect(crypto.subtle.exportKey('jwk', key)).rejects.toThrow();
    }
  });

  it('is wrapped afresh each time it is made: another IV and another key', async () => {
    const kek = await kekOf(1);
    const first = await makeCopyKey(kek);
    const second = await makeCopyKey(kek);
    expect(toHex(first.wrapped.wrapIv)).not.toBe(toHex(second.wrapped.wrapIv));
    expect(first.wrapped.publicKeyJwk.x).not.toBe(second.wrapped.publicKeyJwk.x);
  });

  it('does not unwrap under another KEK: another PRF result or another salt', async () => {
    const { wrapped } = await makeCopyKey(await kekOf(1));
    await expectFailure(unwrapCopyKey(wrapped, await kekOf(2)), 'unwrap');
    await expectFailure(
      unwrapCopyKey(wrapped, await kekOf(1, new Uint8Array(32).fill(8))),
      'unwrap',
    );
  });

  it('does not unwrap with its wrap or IV changed', async () => {
    const kek = await kekOf(1);
    const { wrapped } = await makeCopyKey(kek);
    const changedWrap = new Uint8Array(wrapped.wrappedPrivateKey);
    changedWrap[10] = (changedWrap[10] ?? 0) ^ 0x01;
    await expectFailure(
      unwrapCopyKey({ ...wrapped, wrappedPrivateKey: changedWrap }, kek),
      'unwrap',
    );
    const changedIv = new Uint8Array(wrapped.wrapIv);
    changedIv[0] = (changedIv[0] ?? 0) ^ 0x01;
    await expectFailure(unwrapCopyKey({ ...wrapped, wrapIv: changedIv }, kek), 'unwrap');
    await expectFailure(unwrapCopyKey({ ...wrapped, wrapIv: new Uint8Array(16) }, kek), 'unwrap');
  });
});

describe('the KEK from the PRF result', () => {
  it('is deterministic: the same result and salt give a KEK that opens the wrap', async () => {
    const { wrapped } = await makeCopyKey(await kekOf(5));
    const again = await kekFromPrf(prfResult(5).buffer, new Uint8Array(SALT));
    await expect(unwrapCopyKey(wrapped, again)).resolves.toBeDefined();
  });

  it('is HKDF-SHA256 of the PRF result, salted with the PRF salt, info ecms-offline-kek-v1', async () => {
    expect(KEK_INFO).toBe('ecms-offline-kek-v1');
    // The KEK derived here on its own, as bytes, and imported as the AES-GCM key it must be: it
    // opens the wrap `kekFromPrf`'s KEK made, so a changed info, hash or salt fails here.
    const ikm = await crypto.subtle.importKey('raw', prfResult(5), 'HKDF', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: SALT, info: utf8('ecms-offline-kek-v1') },
      ikm,
      256,
    );
    const independent = await crypto.subtle.importKey('raw', bits, { name: 'AES-GCM' }, false, [
      'unwrapKey',
    ]);
    const { wrapped } = await makeCopyKey(await kekOf(5));
    await expect(unwrapCopyKey(wrapped, independent)).resolves.toBeDefined();
  });

  it('is non-extractable and only wraps and unwraps', async () => {
    const kek = await kekOf(5);
    expect(kek.extractable).toBe(false);
    expect(kek.algorithm).toMatchObject({ name: 'AES-GCM', length: 256 });
    expect([...kek.usages].sort()).toEqual(['unwrapKey', 'wrapKey']);
    await expect(crypto.subtle.exportKey('raw', kek)).rejects.toThrow();
  });

  it('takes a 32-byte result and a 32-byte salt', async () => {
    await expect(kekFromPrf(new Uint8Array(16), SALT)).rejects.toThrow(TypeError);
    await expect(kekFromPrf(prfResult(1), new Uint8Array(16))).rejects.toThrow(TypeError);
  });
});

// ── The PIN (S3b) ───────────────────────────────────────────────────────────────────────────────

// RFC 7914 §11, "Test Vectors for PBKDF2 with HMAC-SHA-256": P, S, c, dkLen = 64, and the 64 bytes
// it publishes. The second is computed with c = 80000, as the RFC prints it.
const RFC7914_PBKDF2 = [
  {
    password: 'passwd',
    salt: 'salt',
    iterations: 1,
    derived:
      '55ac046e56e3089fec1691c22544b605f94185216dde0465e68b9d57c20dacbc' +
      '49ca9cccf179b645991664b39d77ef317c71b845b1e30bd509112041d3a19783',
  },
  {
    password: 'Password',
    salt: 'NaCl',
    iterations: 80000,
    derived:
      '4ddcd8f60b98be21830cee5ef22701f9641a4418d04c0414aeff08876b34ab56' +
      'a1d425a1225833549adb841b51c9b3176a272bdebba1d078478f62b397f33c8d',
  },
] as const;

const PIN_SALT = new Uint8Array(32).fill(5);
/** A small count: the derivation is the same at any count, and the suite stays fast. */
const COUNT = 1_000;

/** The PIN's KEK derived here on its own, as bits, then imported as the AES-GCM key it must be. */
const independentPinKek = async (pin: string, salt: Bytes, iterations: number) => {
  const base = await crypto.subtle.importKey('raw', utf8(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    256,
  );
  return crypto.subtle.importKey('raw', bits, { name: 'AES-GCM' }, false, ['unwrapKey']);
};

describe('PBKDF2-SHA256: RFC 7914 §11', () => {
  it.each(RFC7914_PBKDF2)(
    'derives the published bytes of P=$password, S=$salt, c=$iterations',
    async ({ password, salt, iterations, derived }) => {
      expect(toHex(await pbkdf2.bits(utf8(password), utf8(salt), iterations, 512))).toBe(derived);
    },
  );

  it('the independent derivation this spec checks the PIN KEK against gives them too', async () => {
    const [first] = RFC7914_PBKDF2;
    const base = await crypto.subtle.importKey('raw', utf8(first.password), 'PBKDF2', false, [
      'deriveBits',
    ]);
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: utf8(first.salt), iterations: first.iterations },
      base,
      512,
    );
    expect(toHex(new Uint8Array(bits))).toBe(first.derived);
  });
});

describe('the KEK from the PIN', () => {
  it('is deterministic: the same PIN, salt and count give a KEK that opens the wrap', async () => {
    const { wrapped } = await makeCopyKey(await kekFromPin(PIN, PIN_SALT, COUNT));
    const again = await kekFromPin(PIN, new Uint8Array(PIN_SALT), COUNT);
    await expect(unwrapCopyKey(wrapped, again)).resolves.toBeDefined();
  });

  it('is PBKDF2-SHA256 of the PIN’s UTF-8, with the salt and the count, as 256 AES-GCM bits', async () => {
    // Derived here on its own: it opens the wrap `kekFromPin`'s KEK made, so a changed hash, salt,
    // count, length or encoding fails here.
    const { wrapped } = await makeCopyKey(await kekFromPin(PIN, PIN_SALT, COUNT));
    await expect(
      unwrapCopyKey(wrapped, await independentPinKek(PIN, PIN_SALT, COUNT)),
    ).resolves.toBeDefined();
    // And the other way: what the independent key wraps, the PIN's KEK opens.
    const base = await crypto.subtle.importKey('raw', utf8(PIN), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: PIN_SALT, iterations: COUNT },
      base,
      256,
    );
    const wrapping = await crypto.subtle.importKey('raw', bits, { name: 'AES-GCM' }, false, [
      'wrapKey',
      'unwrapKey',
    ]);
    const { wrapped: theirs } = await makeCopyKey(wrapping);
    await expect(
      unwrapCopyKey(theirs, await kekFromPin(PIN, PIN_SALT, COUNT)),
    ).resolves.toBeDefined();
  });

  it('does not unwrap under another PIN, another salt or another count', async () => {
    const { wrapped } = await makeCopyKey(await kekFromPin(PIN, PIN_SALT, COUNT));
    await expectFailure(
      unwrapCopyKey(wrapped, await kekFromPin('402918', PIN_SALT, COUNT)),
      'unwrap',
    );
    await expectFailure(
      unwrapCopyKey(wrapped, await kekFromPin(PIN, new Uint8Array(32).fill(6), COUNT)),
      'unwrap',
    );
    await expectFailure(
      unwrapCopyKey(wrapped, await kekFromPin(PIN, PIN_SALT, COUNT + 1)),
      'unwrap',
    );
  });

  it('is non-extractable and only wraps and unwraps', async () => {
    const kek = await kekFromPin(PIN, PIN_SALT, COUNT);
    expect(kek.extractable).toBe(false);
    expect(kek.algorithm).toMatchObject({ name: 'AES-GCM', length: 256 });
    expect([...kek.usages].sort()).toEqual(['unwrapKey', 'wrapKey']);
    await expect(crypto.subtle.exportKey('raw', kek)).rejects.toThrow();
  });

  it('zeroes the PIN’s bytes once they are imported, and keeps none', async () => {
    const imported: Uint8Array[] = [];
    const importKey = crypto.subtle.importKey.bind(crypto.subtle);
    const spy = vi
      .spyOn(crypto.subtle, 'importKey')
      .mockImplementation((format, keyData, algorithm, extractable, usages) => {
        if (keyData instanceof Uint8Array) imported.push(keyData);
        return importKey(
          format as 'raw',
          keyData as BufferSource,
          algorithm as Algorithm,
          extractable,
          usages as KeyUsage[],
        );
      });
    try {
      await kekFromPin(PIN, PIN_SALT, COUNT);
    } finally {
      spy.mockRestore();
    }
    expect(imported).toHaveLength(1);
    expect(imported[0]?.every((byte) => byte === 0)).toBe(true);
  });

  it('takes six ASCII digits, a 32-byte salt and a whole count of at least 1', async () => {
    expect(PIN_SALT_BYTES).toBe(32);
    // Folding Arabic-Indic digits is the caller's (`pin.ts`): here they are not a PIN.
    for (const pin of [SHORT_PIN, '4029170', '40291a', '٤٠٢٩١٧', ' 402917', '']) {
      await expect(kekFromPin(pin, PIN_SALT, COUNT)).rejects.toThrow(TypeError);
    }
    await expect(kekFromPin(PIN, new Uint8Array(16), COUNT)).rejects.toThrow(TypeError);
    await expect(kekFromPin(PIN, new Array(32).fill(1) as unknown as Bytes, COUNT)).rejects.toThrow(
      TypeError,
    );
    for (const count of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(kekFromPin(PIN, PIN_SALT, count)).rejects.toThrow(TypeError);
    }
    // No floor here: a count of 1 derives (the unlock always uses the count recorded).
    await expect(kekFromPin(PIN, PIN_SALT, 1)).resolves.toBeDefined();
  });
});

describe('the calibration’s probe', () => {
  it('derives 256 bits with the count it is given, over a fresh random password and salt', async () => {
    const asked: Array<{
      password: Uint8Array;
      salt: Uint8Array;
      iterations: number;
      length: number;
    }> = [];
    const importKey = crypto.subtle.importKey.bind(crypto.subtle);
    const deriveBits = crypto.subtle.deriveBits.bind(crypto.subtle);
    const passwords: Uint8Array[] = [];
    const importing = vi
      .spyOn(crypto.subtle, 'importKey')
      .mockImplementation((format, keyData, algorithm, extractable, usages) => {
        if (keyData instanceof Uint8Array) passwords.push(new Uint8Array(keyData));
        return importKey(
          format as 'raw',
          keyData as BufferSource,
          algorithm as Algorithm,
          extractable,
          usages as KeyUsage[],
        );
      });
    const deriving = vi
      .spyOn(crypto.subtle, 'deriveBits')
      .mockImplementation((algorithm, baseKey, length) => {
        const params = algorithm as Pbkdf2Params;
        asked.push({
          password: passwords.at(-1) ?? new Uint8Array(),
          salt: new Uint8Array(params.salt as ArrayBuffer),
          iterations: params.iterations,
          length: length ?? 0,
        });
        return deriveBits(algorithm, baseKey, length);
      });
    try {
      await pbkdf2Probe(COUNT);
      await pbkdf2Probe(COUNT * 2);
    } finally {
      importing.mockRestore();
      deriving.mockRestore();
    }
    expect(asked.map(({ iterations, length }) => ({ iterations, length }))).toEqual([
      { iterations: COUNT, length: 256 },
      { iterations: COUNT * 2, length: 256 },
    ]);
    const [first, second] = asked;
    expect(first?.password).toHaveLength(32);
    expect(first?.salt).toHaveLength(32);
    expect(toHex(first?.password ?? new Uint8Array())).not.toBe(
      toHex(second?.password ?? new Uint8Array()),
    );
    expect(toHex(first?.salt ?? new Uint8Array())).not.toBe(
      toHex(second?.salt ?? new Uint8Array()),
    );
  });

  it('refuses a count that is not a whole number of at least 1', async () => {
    for (const count of [0, -5, 2.5, Number.NaN]) {
      await expect(pbkdf2Probe(count)).rejects.toThrow(TypeError);
    }
  });
});
