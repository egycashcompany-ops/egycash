// The passkey's PRF result, and nothing else of it (offline-mode design §3.3–§3.5, ADR-043
// decision 5): the salt, the local `get()` of the unlock (and of enrolment), the user-handle check,
// and the KEK.
//
// THE PRF RESULT IS A SECRET THE AUTHENTICATOR RELEASES ONLY AFTER THE PHONE'S OWN USER
// VERIFICATION. It is turned into the KEK here (`kekFromPrf`, HKDF-SHA256 under the salt) and
// zeroed, so it never reaches a header, a record, a returned object or the server:
//   · the unlock and enrolment answer a non-extractable KEK, never the result itself;
//   · an answer handed on (S3a.4's passkey sign-in, which posts it) loses `prf` first
//     (`withoutPrf`, `takePrf`): the server reads no extension result, and must never see this one;
//   · a result is kept only for the BOUND credential, and only when the answer's user handle is
//     the account's: any other answer's result is zeroed and dropped. On a shared phone a
//     colleague's passkey never becomes this account's key.
//
// THE USER HANDLE is the one the server stamps on every passkey of the account,
// `SHA-256('ecms-passkey-user:' + userId)` (`apps/api/src/platform/auth/passkey.service.ts`),
// base64url as the browser library carries it. An answer that names another account's handle is
// refused. A discoverable request (enrolment, the sign-in page, `allowCredentials: []`) must carry
// one: CTAP 2.1 makes the authenticator return the user then. The unlock names the bound credential
// alone (`allowCredentials: [boundCredentialId]`), where CTAP 2.1 lets the authenticator leave the
// user out; there an answer with no handle is still the bound credential's (its id is checked, and
// the handle was checked for that credential at enrolment), and one with a handle must name this
// account.
//
// NOTHING RUNS BETWEEN THE TAP AND `get()`. Older iPhones drop a tap's permission across a network
// call (`PasskeySignIn.tsx`), so the request is built and `get()` called synchronously, before the
// first `await`: the caller reads the header before the tap, and the challenge and salt come from
// `crypto.getRandomValues`, which is synchronous. The challenge is made on the phone and never
// leaves it; the assertion's signature is not checked and the assertion is never sent (ADR-035 §6,
// superseded in part by ADR-043).
//
// `get` is `navigator.credentials.get`, passed in, so the specs run with the fakes of
// `test-fakes.ts`. Nothing here runs at import.
import {
  base64URLStringToBuffer,
  bufferToBase64URLString,
  type AuthenticationResponseJSON,
} from '@simplewebauthn/browser';
import { kekFromPrf, type Bytes } from './copy-crypto';
import { type CopyHeader } from './copy-store';

/** The PRF salt, and the challenge of the local `get()`, are 32 random bytes each (§3.3). */
export const PRF_SALT_BYTES = 32;
const CHALLENGE_BYTES = 32;
/** A PRF result (the first output) is 32 bytes. */
const PRF_RESULT_BYTES = 32;

/** What the server hashes into every passkey's user handle (`passkey.service.ts`). */
const USER_HANDLE_PREFIX = 'ecms-passkey-user:';

/** `navigator.credentials.get`, as the copy calls it. */
export type CredentialsGet = (options: CredentialRequestOptions) => Promise<Credential | null>;

/** A fresh PRF salt for a new copy (enrolment, §3.3): 32 random bytes, as a `Uint8Array`. */
export const makePrfSalt = (): Bytes => crypto.getRandomValues(new Uint8Array(PRF_SALT_BYTES));

const makeChallenge = (): Bytes => crypto.getRandomValues(new Uint8Array(CHALLENGE_BYTES));

/** The account's passkey user handle, base64url: `SHA-256('ecms-passkey-user:' + userId)`. */
export const passkeyUserHandle = async (userId: string): Promise<string> =>
  bufferToBase64URLString(
    await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(`${USER_HANDLE_PREFIX}${userId}`),
    ),
  );

/** The credential a copy is bound to, and its account's user handle (base64url). */
export interface PrfBinding {
  credentialId: string;
  userHandle: string;
}

/** What one passkey answer says, as far as the copy reads it. */
export interface PasskeyAnswer {
  /** The credential id, base64url. */
  credentialId: string;
  /** The user handle, base64url; null when the authenticator sent none. */
  userHandle: string | null;
  /** The PRF result's bytes (a view over the answer's own buffer); null when there is none. */
  prfFirst: Bytes | null;
}

export type PrfFailure =
  /** The copy is not a passkey copy: no relying party, no bound credential or no PRF salt. */
  | 'notPasskey'
  /** The person dismissed the prompt or it timed out, or nothing answered. */
  | 'cancelled'
  /** Another credential answered than the bound one. */
  | 'credential'
  /** The answer is another account's: its user handle is not this account's. */
  | 'userHandle'
  /** No usable PRF result: this phone or this passkey gives none. */
  | 'noPrf'
  /** The browser refused the request for another reason (its error is the `cause`). */
  | 'failed';

const FAILURE_MESSAGES: Record<PrfFailure, string> = {
  notPasskey: 'This copy is not unlocked with a passkey.',
  cancelled: 'The passkey prompt was dismissed.',
  credential: 'Another passkey answered.',
  userHandle: 'The passkey belongs to another account.',
  noPrf: 'The passkey gave no PRF result.',
  failed: 'The passkey prompt failed.',
};

export class PrfError extends Error {
  readonly failure: PrfFailure;

  constructor(failure: PrfFailure, options?: { cause?: unknown }) {
    super(FAILURE_MESSAGES[failure], options);
    this.name = 'PrfError';
    this.failure = failure;
  }
}

/**
 * The bytes of a buffer, over the same memory, so zeroing them zeroes the source. (A view of a
 * shared buffer, which WebAuthn never gives, is copied: WebCrypto takes no shared memory.)
 */
const bytesOf = (source: ArrayBuffer | ArrayBufferView): Bytes => {
  if (source instanceof ArrayBuffer) return new Uint8Array(source);
  if (source.buffer instanceof ArrayBuffer) {
    return new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
  }
  return Uint8Array.from(new Uint8Array(source.buffer, source.byteOffset, source.byteLength));
};

/** Overwrite a PRF result in place, once it is turned into the KEK or refused. */
const zero = (bytes: Uint8Array | null): void => {
  bytes?.fill(0);
};

/** The PRF result in client extension results (raw from the browser, or as the library passes it). */
const prfResultIn = (extensions: unknown): Bytes | null => {
  if (typeof extensions !== 'object' || extensions === null) return null;
  const prf = (extensions as { prf?: { results?: { first?: unknown } } }).prf;
  const first = prf?.results?.first;
  if (first instanceof ArrayBuffer || ArrayBuffer.isView(first)) return bytesOf(first);
  if (typeof first === 'string') return new Uint8Array(base64URLStringToBuffer(first));
  return null;
};

/** What a credential `get()` answered says; null for no credential, or one that is no passkey. */
const answerOf = (credential: Credential | null): PasskeyAnswer | null => {
  if (credential === null || credential.type !== 'public-key') return null;
  const passkey = credential as PublicKeyCredential;
  const response = passkey.response as AuthenticatorAssertionResponse;
  const handle = response.userHandle;
  return {
    credentialId: bufferToBase64URLString(passkey.rawId),
    userHandle: handle === null || handle.byteLength === 0 ? null : bufferToBase64URLString(handle),
    prfFirst: prfResultIn(passkey.getClientExtensionResults()),
  };
};

/**
 * Whether an answer releases the copy key: `ok`, or why not, checked in this order: the credential
 * (the bound one only), the user handle (this account's), the PRF result (32 bytes). `handle` is
 * `required` for a discoverable request and `ifPresent` for the unlock (see the top of this file).
 */
export const answerVerdict = (
  answer: PasskeyAnswer,
  binding: PrfBinding,
  handle: 'required' | 'ifPresent',
): 'ok' | 'credential' | 'userHandle' | 'noPrf' => {
  if (answer.credentialId !== binding.credentialId) return 'credential';
  if (answer.userHandle === null ? handle === 'required' : answer.userHandle !== binding.userHandle)
    return 'userHandle';
  if (answer.prfFirst === null || answer.prfFirst.byteLength !== PRF_RESULT_BYTES) return 'noPrf';
  return 'ok';
};

/** The request of a local `get()`: a challenge made here, user verification, and the PRF salt. */
const localRequest = (
  rpId: string,
  allowCredentials: PublicKeyCredentialDescriptor[],
  prfSalt: Bytes,
  signal: AbortSignal | undefined,
): CredentialRequestOptions => ({
  publicKey: {
    challenge: makeChallenge(),
    rpId,
    allowCredentials,
    userVerification: 'required',
    extensions: { prf: { eval: { first: prfSalt } } },
  },
  ...(signal === undefined ? {} : { signal }),
});

/** Call `get` now, before any `await`; a synchronous throw becomes a rejection. */
const askNow = (
  get: CredentialsGet,
  options: CredentialRequestOptions,
): Promise<Credential | null> => {
  try {
    return get(options);
  } catch (error) {
    return Promise.reject(error);
  }
};

const isCancel = (error: unknown): boolean =>
  error instanceof DOMException &&
  (error.name === 'NotAllowedError' || error.name === 'AbortError');

/** The answer, or the refusal it is: cancelled, or failed with the browser's error. */
const answered = async (asked: Promise<Credential | null>): Promise<PasskeyAnswer> => {
  let credential: Credential | null;
  try {
    credential = await asked;
  } catch (error) {
    throw isCancel(error)
      ? new PrfError('cancelled', { cause: error })
      : new PrfError('failed', { cause: error });
  }
  const answer = answerOf(credential);
  if (answer === null) throw new PrfError('cancelled');
  return answer;
};

/** The KEK of an answer that passed, and its PRF result zeroed; any other answer's zeroed too. */
const kekOf = async (
  answer: PasskeyAnswer,
  binding: PrfBinding,
  handle: 'required' | 'ifPresent',
  prfSalt: Bytes,
): Promise<CryptoKey> => {
  try {
    const verdict = answerVerdict(answer, binding, handle);
    if (verdict !== 'ok' || answer.prfFirst === null)
      throw new PrfError(verdict === 'ok' ? 'noPrf' : verdict);
    return await kekFromPrf(answer.prfFirst, prfSalt);
  } finally {
    zero(answer.prfFirst);
  }
};

/** What the unlock reads from the header (§3.5): all of it fixed at enrolment. */
export type UnlockHeader = Pick<
  CopyHeader,
  'unlockMethod' | 'rpId' | 'userId' | 'boundCredentialId' | 'prfSalt'
>;

/**
 * A passkey copy's header, its relying party, bound credential and salt there; otherwise
 * `notPasskey` (a PIN copy holds none of them, S3b).
 */
const passkeyCopy = (
  header: UnlockHeader,
): { rpId: string; userId: string; boundCredentialId: string; prfSalt: Bytes } => {
  const { unlockMethod, rpId, userId, boundCredentialId, prfSalt } = header;
  if (
    unlockMethod !== 'passkey' ||
    rpId === undefined ||
    boundCredentialId === undefined ||
    prfSalt === undefined
  ) {
    throw new PrfError('notPasskey');
  }
  return { rpId, userId, boundCredentialId, prfSalt };
};

/** The request of the unlock's `get()` (§3.4): the bound credential alone, and its salt. */
export const unlockRequest = (
  header: UnlockHeader,
  signal?: AbortSignal,
): CredentialRequestOptions => {
  const copy = passkeyCopy(header);
  return localRequest(
    copy.rpId,
    [{ type: 'public-key', id: base64URLStringToBuffer(copy.boundCredentialId) }],
    copy.prfSalt,
    signal,
  );
};

/**
 * The unlock (§3.4): one local `get()` of the bound credential, called before anything is awaited,
 * then the KEK of its PRF result. Rejects with a `PrfError`: `notPasskey`, `cancelled`, `failed`,
 * `credential` (another credential answered), `userHandle` (another account's answer) or `noPrf`.
 * The KEK opens the copy key (`copy.ts` `unwrapKey`); the PRF result itself is gone by then.
 */
export const unlockKek = (
  header: UnlockHeader,
  get: CredentialsGet,
  signal?: AbortSignal,
): Promise<CryptoKey> => {
  let copy: ReturnType<typeof passkeyCopy>;
  let request: CredentialRequestOptions;
  try {
    copy = passkeyCopy(header);
    request = unlockRequest(header, signal);
  } catch (error) {
    return Promise.reject(error);
  }
  const asked = askNow(get, request);
  return (async () => {
    const answer = await answered(asked);
    try {
      const binding: PrfBinding = {
        credentialId: copy.boundCredentialId,
        userHandle: await passkeyUserHandle(copy.userId),
      };
      return await kekOf(answer, binding, 'ifPresent', copy.prfSalt);
    } finally {
      zero(answer.prfFirst);
    }
  })();
};

/** What enrolment takes from the passkey (§3.3): the copy's bound credential, its salt and KEK. */
export interface EnrolmentKek {
  boundCredentialId: string;
  prfSalt: Bytes;
  kek: CryptoKey;
}

/**
 * Enrolment's local `get()` (§3.3): discoverable (`allowCredentials: []`), with a fresh salt. The
 * answer counts only with a PRF result and this account's user handle, and its credential becomes
 * the bound one. Rejects with a `PrfError` as the unlock does (`noPrf` is `method.noPrf`).
 */
export const enrolmentKek = (
  account: { userId: string; rpId: string },
  get: CredentialsGet,
  signal?: AbortSignal,
): Promise<EnrolmentKek> => {
  const prfSalt = makePrfSalt();
  const asked = askNow(get, localRequest(account.rpId, [], prfSalt, signal));
  return (async () => {
    const answer = await answered(asked);
    try {
      const binding: PrfBinding = {
        credentialId: answer.credentialId,
        userHandle: await passkeyUserHandle(account.userId),
      };
      const kek = await kekOf(answer, binding, 'required', prfSalt);
      return { boundCredentialId: answer.credentialId, prfSalt, kek };
    } finally {
      zero(answer.prfFirst);
    }
  })();
};

// ── An answer handed on ─────────────────────────────────────────────────────────────────────────

/** `response` with no `prf` in its client extension results: what may be handed on, or posted. */
export const withoutPrf = <T extends { clientExtensionResults: object }>(response: T): T => ({
  ...response,
  clientExtensionResults: Object.fromEntries(
    Object.entries(response.clientExtensionResults).filter(([name]) => name !== 'prf'),
  ),
});

/**
 * A passkey sign-in's answer, split (§3.4, for S3a.4's `passkeyAssertion`): the answer with `prf`
 * stripped, which is what is posted, and the PRF result, only when the answer is the bound
 * credential's with this account's user handle (`binding`); otherwise null, and the result is
 * zeroed. The result is a copy the caller turns into the KEK and drops.
 */
export const takePrf = (
  response: AuthenticationResponseJSON,
  binding: PrfBinding | null,
): { response: AuthenticationResponseJSON; prfFirst: ArrayBuffer | null } => {
  const first = prfResultIn(response.clientExtensionResults);
  const answer: PasskeyAnswer = {
    credentialId: response.rawId,
    userHandle: response.response.userHandle ?? null,
    prfFirst: first,
  };
  const kept =
    binding !== null && first !== null && answerVerdict(answer, binding, 'required') === 'ok'
      ? first.slice().buffer
      : null;
  zero(first);
  return { response: withoutPrf(response), prfFirst: kept };
};
