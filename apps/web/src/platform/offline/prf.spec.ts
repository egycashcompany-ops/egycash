// The passkey's PRF result (offline-mode design §3.3–§3.5, §6): the salt is a `Uint8Array`; the
// unlock's local `get()` names the bound credential alone and is called before anything is
// awaited; a user-handle mismatch is refused, and so is another credential's answer; the PRF
// result is kept only for the bound credential, turned into the KEK and zeroed; and an answer
// handed on keeps no `prf`.
//
// `navigator.credentials.get` is `test-fakes.ts`'s; WebCrypto is Node's own.
import { createHash } from 'node:crypto';
import { bufferToBase64URLString, type AuthenticationResponseJSON } from '@simplewebauthn/browser';
import { describe, expect, it } from 'vitest';
import { kekFromPrf, makeCopyKey, unwrapCopyKey, type Bytes } from './copy-crypto';
import {
  PRF_SALT_BYTES,
  PrfError,
  answerVerdict,
  enrolmentKek,
  makePrfSalt,
  passkeyUserHandle,
  takePrf,
  unlockKek,
  unlockRequest,
  withoutPrf,
  type UnlockHeader,
} from './prf';
import { fakeCredentialsGet, fakePasskeyCredential } from './test-fakes';

const USER = 'user-1';
const RP_ID = 'ecms.example.com';
const BOUND = 'Ym91bmQtY3JlZGVudGlhbA';
const OTHER_CREDENTIAL = 'b3RoZXItY3JlZGVudGlhbA';

/** The handle the server stamps, worked out here independently (`passkey.service.ts`). */
const handleBytes = (userId: string): ArrayBuffer =>
  new Uint8Array(createHash('sha256').update(`ecms-passkey-user:${userId}`).digest()).buffer;

const salt = (): Bytes => crypto.getRandomValues(new Uint8Array(32));
const prfBytes = (): Bytes => crypto.getRandomValues(new Uint8Array(32));

const header = (change: Partial<UnlockHeader> = {}): UnlockHeader => ({
  unlockMethod: 'passkey',
  rpId: RP_ID,
  userId: USER,
  boundCredentialId: BOUND,
  prfSalt: salt(),
  ...change,
});

/** The header without one of its optional fields. */
const without = (field: 'prfSalt' | 'boundCredentialId' | 'rpId'): UnlockHeader => {
  const copy = header();
  delete copy[field];
  return copy;
};

/** A KEK opens what another KEK wrapped only when they are the same key. */
const sameKek = async (a: CryptoKey, b: CryptoKey): Promise<boolean> => {
  const { wrapped } = await makeCopyKey(a);
  try {
    await unwrapCopyKey(wrapped, b);
    return true;
  } catch {
    return false;
  }
};

const failureOf = async (promise: Promise<unknown>): Promise<string> => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof PrfError) return error.failure;
    throw error;
  }
  throw new Error('It did not refuse');
};

const isZero = (bytes: Uint8Array): boolean => bytes.every((byte) => byte === 0);

describe('the salt', () => {
  it('is a fresh Uint8Array of 32 random bytes', () => {
    const a = makePrfSalt();
    const b = makePrfSalt();
    expect(a).toBeInstanceOf(Uint8Array);
    expect(a.buffer).toBeInstanceOf(ArrayBuffer);
    expect(a.length).toBe(PRF_SALT_BYTES);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false);
  });
});

describe('the user handle', () => {
  it("is SHA-256('ecms-passkey-user:' + userId), base64url, as the server stamps it", async () => {
    expect(await passkeyUserHandle(USER)).toBe(bufferToBase64URLString(handleBytes(USER)));
    expect(await passkeyUserHandle('user-2')).not.toBe(await passkeyUserHandle(USER));
  });
});

describe('the unlock', () => {
  it('asks for the bound credential alone, with user verification and the PRF salt as a Uint8Array', () => {
    const copy = header();
    const request = unlockRequest(copy);
    const publicKey = request.publicKey;
    expect(publicKey?.rpId).toBe(RP_ID);
    expect(publicKey?.userVerification).toBe('required');
    expect(publicKey?.allowCredentials).toHaveLength(1);
    const allowed = publicKey?.allowCredentials?.[0];
    expect(allowed?.type).toBe('public-key');
    expect(bufferToBase64URLString(allowed?.id as ArrayBuffer)).toBe(BOUND);
    const first = publicKey?.extensions?.prf?.eval?.first;
    expect(first).toBeInstanceOf(Uint8Array);
    expect(first).toBe(copy.prfSalt);
    // The challenge is made on the phone, fresh each time.
    const challenge = publicKey?.challenge as Uint8Array;
    expect(challenge).toBeInstanceOf(Uint8Array);
    expect(challenge.length).toBe(32);
    const again = unlockRequest(copy).publicKey?.challenge as Uint8Array;
    expect(Buffer.from(again).equals(Buffer.from(challenge))).toBe(false);
  });

  it('calls get() before anything is awaited: nothing runs between the tap and the prompt', () => {
    const credentials = fakeCredentialsGet();
    const pending = unlockKek(header(), credentials.get);
    expect(credentials.calls).toHaveLength(1);
    return expect(pending).rejects.toBeInstanceOf(PrfError);
  });

  it("answers the KEK of the bound credential's PRF result: HKDF under the salt, non-extractable", async () => {
    const copy = header();
    const prf = prfBytes();
    const kept = prf.slice();
    const credentials = fakeCredentialsGet();
    credentials.answer(
      fakePasskeyCredential({ id: BOUND, userHandle: handleBytes(USER), prfFirst: prf.buffer }),
    );
    const kek = await unlockKek(copy, credentials.get);
    expect(kek).toBeInstanceOf(CryptoKey);
    expect(kek.extractable).toBe(false);
    expect(await sameKek(await kekFromPrf(kept, copy.prfSalt as Bytes), kek)).toBe(true);
    // Another salt is another KEK.
    expect(await sameKek(await kekFromPrf(kept, salt()), kek)).toBe(false);
  });

  it('zeroes the PRF result once the KEK is made: it is not kept anywhere', async () => {
    const prf = prfBytes();
    const credentials = fakeCredentialsGet();
    credentials.answer(
      fakePasskeyCredential({ id: BOUND, userHandle: handleBytes(USER), prfFirst: prf.buffer }),
    );
    await unlockKek(header(), credentials.get);
    expect(isZero(prf)).toBe(true);
  });

  it('accepts an answer with no user handle: the request named the bound credential alone', async () => {
    const credentials = fakeCredentialsGet();
    credentials.answer(
      fakePasskeyCredential({ id: BOUND, userHandle: null, prfFirst: prfBytes().buffer }),
    );
    expect((await unlockKek(header(), credentials.get)).extractable).toBe(false);
  });

  it('refuses a wrong user handle, even from the bound credential, and drops its PRF result', async () => {
    const prf = prfBytes();
    const credentials = fakeCredentialsGet();
    credentials.answer(
      fakePasskeyCredential({ id: BOUND, userHandle: handleBytes('user-2'), prfFirst: prf.buffer }),
    );
    expect(await failureOf(unlockKek(header(), credentials.get))).toBe('userHandle');
    expect(isZero(prf)).toBe(true);
  });

  it("refuses another credential's answer, even with this account's handle, and drops its PRF result", async () => {
    const prf = prfBytes();
    const credentials = fakeCredentialsGet();
    credentials.answer(
      fakePasskeyCredential({
        id: OTHER_CREDENTIAL,
        userHandle: handleBytes(USER),
        prfFirst: prf.buffer,
      }),
    );
    expect(await failureOf(unlockKek(header(), credentials.get))).toBe('credential');
    expect(isZero(prf)).toBe(true);
  });

  it('refuses an answer with no PRF result, or one that is not 32 bytes', async () => {
    const credentials = fakeCredentialsGet();
    credentials.answer(
      fakePasskeyCredential({ id: BOUND, userHandle: handleBytes(USER), prfFirst: null }),
    );
    credentials.answer(
      fakePasskeyCredential({
        id: BOUND,
        userHandle: handleBytes(USER),
        prfFirst: new ArrayBuffer(16),
      }),
    );
    expect(await failureOf(unlockKek(header(), credentials.get))).toBe('noPrf');
    expect(await failureOf(unlockKek(header(), credentials.get))).toBe('noPrf');
  });

  it('reads a dismissed prompt as cancelled, and any other refusal as failed, with its cause', async () => {
    const credentials = fakeCredentialsGet();
    credentials.refuse('NotAllowedError');
    credentials.refuse('AbortError');
    credentials.answer(null);
    credentials.refuse('SecurityError');
    expect(await failureOf(unlockKek(header(), credentials.get))).toBe('cancelled');
    expect(await failureOf(unlockKek(header(), credentials.get))).toBe('cancelled');
    expect(await failureOf(unlockKek(header(), credentials.get))).toBe('cancelled');
    const failed = await unlockKek(header(), credentials.get).catch((error: unknown) => error);
    expect(failed).toBeInstanceOf(PrfError);
    expect((failed as PrfError).failure).toBe('failed');
    expect(((failed as PrfError).cause as DOMException).name).toBe('SecurityError');
  });

  it('asks nothing of a copy that is not a passkey copy', async () => {
    const credentials = fakeCredentialsGet();
    expect(await failureOf(unlockKek(header({ unlockMethod: 'pin' }), credentials.get))).toBe(
      'notPasskey',
    );
    expect(await failureOf(unlockKek(without('prfSalt'), credentials.get))).toBe('notPasskey');
    expect(await failureOf(unlockKek(without('boundCredentialId'), credentials.get))).toBe(
      'notPasskey',
    );
    // A PIN copy (S3b) names no relying party: a header without one is no passkey copy either.
    expect(await failureOf(unlockKek(without('rpId'), credentials.get))).toBe('notPasskey');
    expect(() => unlockRequest(without('rpId'))).toThrow(PrfError);
    expect(credentials.calls).toHaveLength(0);
  });

  it('passes a signal through, so the prompt can be withdrawn', () => {
    const controller = new AbortController();
    expect(unlockRequest(header(), controller.signal).signal).toBe(controller.signal);
    expect('signal' in unlockRequest(header())).toBe(false);
  });
});

describe('enrolment', () => {
  it('asks any passkey (discoverable), with a fresh salt, and binds the one that answered', async () => {
    const prf = prfBytes();
    const kept = prf.slice();
    const credentials = fakeCredentialsGet();
    credentials.answer(
      fakePasskeyCredential({ id: BOUND, userHandle: handleBytes(USER), prfFirst: prf.buffer }),
    );
    const enrolled = await enrolmentKek({ userId: USER, rpId: RP_ID }, credentials.get);
    const publicKey = credentials.calls[0]?.publicKey;
    expect(publicKey?.allowCredentials).toEqual([]);
    expect(publicKey?.userVerification).toBe('required');
    expect(publicKey?.rpId).toBe(RP_ID);
    expect(publicKey?.extensions?.prf?.eval?.first).toBe(enrolled.prfSalt);
    expect(enrolled.prfSalt).toBeInstanceOf(Uint8Array);
    expect(enrolled.prfSalt.length).toBe(32);
    expect(enrolled.boundCredentialId).toBe(BOUND);
    expect(enrolled.kek.extractable).toBe(false);
    expect(await sameKek(await kekFromPrf(kept, enrolled.prfSalt), enrolled.kek)).toBe(true);
    expect(isZero(prf)).toBe(true);
    // What it answers carries no PRF result.
    expect(Object.keys(enrolled).sort()).toEqual(['boundCredentialId', 'kek', 'prfSalt']);
  });

  it("refuses a colleague's passkey on a shared phone, and an answer with no user handle", async () => {
    const credentials = fakeCredentialsGet();
    credentials.answer(
      fakePasskeyCredential({
        id: OTHER_CREDENTIAL,
        userHandle: handleBytes('user-2'),
        prfFirst: prfBytes().buffer,
      }),
    );
    credentials.answer(
      fakePasskeyCredential({ id: BOUND, userHandle: null, prfFirst: prfBytes().buffer }),
    );
    const account = { userId: USER, rpId: RP_ID };
    expect(await failureOf(enrolmentKek(account, credentials.get))).toBe('userHandle');
    expect(await failureOf(enrolmentKek(account, credentials.get))).toBe('userHandle');
  });

  it('refuses a passkey that gives no PRF result (`method.noPrf`)', async () => {
    const credentials = fakeCredentialsGet();
    credentials.answer(
      fakePasskeyCredential({ id: BOUND, userHandle: handleBytes(USER), prfFirst: null }),
    );
    expect(await failureOf(enrolmentKek({ userId: USER, rpId: RP_ID }, credentials.get))).toBe(
      'noPrf',
    );
  });

  it('calls get() before anything is awaited', () => {
    const credentials = fakeCredentialsGet();
    const pending = enrolmentKek({ userId: USER, rpId: RP_ID }, credentials.get);
    expect(credentials.calls).toHaveLength(1);
    return expect(pending).rejects.toBeInstanceOf(PrfError);
  });
});

describe('the verdict on an answer', () => {
  const binding = { credentialId: BOUND, userHandle: 'aGFuZGxl' };
  const answer = { credentialId: BOUND, userHandle: 'aGFuZGxl', prfFirst: prfBytes() };

  it('checks the credential, then the handle, then the PRF result', () => {
    expect(answerVerdict(answer, binding, 'required')).toBe('ok');
    expect(
      answerVerdict(
        { ...answer, credentialId: OTHER_CREDENTIAL, userHandle: 'b3RoZXI', prfFirst: null },
        binding,
        'required',
      ),
    ).toBe('credential');
    expect(
      answerVerdict({ ...answer, userHandle: 'b3RoZXI', prfFirst: null }, binding, 'required'),
    ).toBe('userHandle');
    expect(answerVerdict({ ...answer, prfFirst: null }, binding, 'required')).toBe('noPrf');
  });

  it('requires the handle on a discoverable answer, and checks it on the unlock only when sent', () => {
    expect(answerVerdict({ ...answer, userHandle: null }, binding, 'required')).toBe('userHandle');
    expect(answerVerdict({ ...answer, userHandle: null }, binding, 'ifPresent')).toBe('ok');
    expect(answerVerdict({ ...answer, userHandle: 'b3RoZXI' }, binding, 'ifPresent')).toBe(
      'userHandle',
    );
  });
});

describe('an answer handed on', () => {
  /** A sign-in's answer as `@simplewebauthn/browser` hands it over: extension results as given. */
  const signInAnswer = (
    credentialId: string,
    userHandle: string | undefined,
    prfFirst: ArrayBuffer | null,
  ): AuthenticationResponseJSON => ({
    id: credentialId,
    rawId: credentialId,
    type: 'public-key',
    response: {
      authenticatorData: 'YXV0aA',
      clientDataJSON: 'Y2xpZW50',
      signature: 'c2ln',
      ...(userHandle === undefined ? {} : { userHandle }),
    },
    clientExtensionResults: {
      credProps: { rk: true },
      ...(prfFirst === null ? {} : { prf: { results: { first: prfFirst } } }),
    } as AuthenticationResponseJSON['clientExtensionResults'],
  });

  it('withoutPrf drops `prf` and keeps every other extension result, leaving the answer given as it was', () => {
    const given = signInAnswer(BOUND, 'aGFuZGxl', prfBytes().buffer);
    const stripped = withoutPrf(given);
    expect(stripped.clientExtensionResults).toEqual({ credProps: { rk: true } });
    expect('prf' in stripped.clientExtensionResults).toBe(false);
    expect('prf' in given.clientExtensionResults).toBe(true);
    expect({ ...stripped, clientExtensionResults: {} }).toEqual({
      ...given,
      clientExtensionResults: {},
    });
  });

  it("takePrf keeps the PRF result of the bound credential, for this account's handle, and posts none", async () => {
    const prf = prfBytes();
    const kept = prf.slice();
    const binding = { credentialId: BOUND, userHandle: await passkeyUserHandle(USER) };
    const { response, prfFirst } = takePrf(
      signInAnswer(BOUND, binding.userHandle, prf.buffer),
      binding,
    );
    expect(prfFirst).not.toBeNull();
    expect(Buffer.from(prfFirst as ArrayBuffer).equals(Buffer.from(kept))).toBe(true);
    expect('prf' in response.clientExtensionResults).toBe(false);
    expect(JSON.stringify(response)).not.toContain('prf');
    // The answer's own buffer is zeroed: only the copy handed over holds it.
    expect(isZero(prf)).toBe(true);
  });

  it('takePrf keeps nothing for another credential, another account, no handle, or no binding (the gold portal)', async () => {
    const binding = { credentialId: BOUND, userHandle: await passkeyUserHandle(USER) };
    const cases: Array<[AuthenticationResponseJSON, typeof binding | null]> = [
      [signInAnswer(OTHER_CREDENTIAL, binding.userHandle, prfBytes().buffer), binding],
      [signInAnswer(BOUND, await passkeyUserHandle('user-2'), prfBytes().buffer), binding],
      [signInAnswer(BOUND, undefined, prfBytes().buffer), binding],
      [signInAnswer(BOUND, binding.userHandle, prfBytes().buffer), null],
      [signInAnswer(BOUND, binding.userHandle, null), binding],
    ];
    for (const [given, bound] of cases) {
      const first = (given.clientExtensionResults as { prf?: { results: { first: ArrayBuffer } } })
        .prf?.results.first;
      const { response, prfFirst } = takePrf(given, bound);
      expect(prfFirst).toBeNull();
      expect('prf' in response.clientExtensionResults).toBe(false);
      if (first !== undefined) expect(isZero(new Uint8Array(first))).toBe(true);
    }
  });
});
