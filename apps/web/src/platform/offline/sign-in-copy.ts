// What the sign-in page does with the copy on this phone (offline-mode design §3.4, §3.8, ADR-043
// decisions 5 and 10). `LoginPage.tsx` asks; this decides, so `sign-in-copy.spec.ts` runs it on
// `fake-indexeddb`.
//
// BEFORE A SIGN-IN (`signInPrfOf`): while a FINGERPRINT copy is on the phone, the page's passkey
// button and its username autofill also ask for the copy's PRF result: its salt, its bound
// credential and its account's passkey user handle (`PasskeySignIn.tsx` `PasskeyPrf`). A PIN copy
// (S3b), or none, asks for nothing, and the sign-in is today's: a PIN copy's key is released only
// by its PIN, after the sign-in (`PendingSendsSheet`, `pin.ts` `unlockKeyWithPin`).
//
// AT A SIGN-IN (`copyAtSignIn`), read from the header as it is then, never as the page found it:
//   · NO COPY: today's sign-in.
//   · THIS ACCOUNT'S: the sign-in goes on, and the copy and its queue stay. With the PRF result of
//     its bound credential (the passkey sign-in's one touch), the KEK is derived from it and the copy
//     key unwrapped into memory, before the session is shown: one touch yields a session and the
//     copy key. The PRF result is zeroed here whatever happens, and a key that does not open (a
//     copy made again meanwhile, under another salt) only means the key is not held. A PIN copy
//     of this account is kept as it is, with no key held (`keyHeld: false`).
//   · ANOTHER ACCOUNT'S: ONE COPY PER PHONE. The page puts `switchAccount` to the person before
//     anything of the new account is shown (`LoginPage.tsx`): confirmed, the previous copy goes,
//     its report sent at once (`wipe.ts` `confirmAccountSwitch`), and only then is the new account
//     signed in; cancelled, the new session is logged out (`useSignOut.ts` `cancelAccountSwitch`).
//     Nothing of the copy is opened for it: no key, no read.
// WHILE THIS PAGE HOLDS THE COPY KEY (the copy open, `offline`, or its one touch under a session),
// whose copy it is comes from the store, never from a read: its `me` is the copy's account. Another
// account's sign-in is then the switch at once, so the key is never left held under its session.
// Otherwise a header that cannot be read in time reads as no copy, so a phone whose storage hangs
// signs in as it does today; with no key held, nothing of a copy it could not see is open for the
// new account, and the switch is asked at its next sign-in.
import { type MeDto } from '@ecms/contracts';
import { store } from '../../store';
import { type PasskeyPrf } from '../auth/PasskeySignIn';
import { heldCopyKey, unwrapKey } from './copy';
import { kekFromPrf } from './copy-crypto';
import { readHeader, type CopyHeader } from './copy-store';
import { passkeyUserHandle } from './prf';
import { within } from './wipe';

/** How long the sign-in waits for the copy's header before it reads as no copy. */
export const SIGN_IN_HEADER_WAIT_MS = 3_000;

/** What the sign-in reads and does. The app's own by default; the specs pass their own. */
export interface SignInCopyEnv {
  readHeader: () => Promise<CopyHeader | null>;
  /** Open the wrapped copy key with a KEK and hold it in memory (`copy.ts` `unwrapKey`). */
  unwrap: (kek: CryptoKey) => Promise<void>;
  /** The account whose copy key this page holds (its `me`), or null when it holds none. */
  keyHolder: () => string | null;
}

/** The copy key is held only while the status is `offline` or `signedIn`, for the copy's account. */
const keyHolderInStore = (): string | null => {
  if (heldCopyKey() === null) return null;
  const { auth } = store.getState();
  return auth.status === 'offline' || auth.status === 'signedIn' ? (auth.me?.id ?? null) : null;
};

const signInEnv = (given: Partial<SignInCopyEnv>): SignInCopyEnv => ({
  readHeader: given.readHeader ?? readHeader,
  unwrap: given.unwrap ?? unwrapKey,
  keyHolder: given.keyHolder ?? keyHolderInStore,
});

/**
 * The `prf` input of the sign-in page's passkey (§3.4): the copy's salt, its bound credential and
 * its account's user handle, for a fingerprint copy; null for any other header, or none.
 */
export const signInPrfOf = async (header: CopyHeader | null): Promise<PasskeyPrf | null> => {
  if (
    header === null ||
    header.unlockMethod !== 'passkey' ||
    header.boundCredentialId === undefined ||
    header.prfSalt === undefined
  ) {
    return null;
  }
  return {
    salt: header.prfSalt,
    credentialId: header.boundCredentialId,
    userHandle: await passkeyUserHandle(header.userId),
  };
};

export type SignInCopy =
  /** No copy on this phone: today's sign-in. */
  | { kind: 'none' }
  /** This account's copy: kept. `keyHeld` when the one touch released its key into memory. */
  | { kind: 'own'; keyHeld: boolean }
  /** Another account's copy: `switchAccount` first; nothing of it was opened. */
  | { kind: 'other' };

/** Overwrite a PRF result in place: it is never kept, whatever it opened. */
const zero = (prfFirst: ArrayBuffer | null): void => {
  if (prfFirst !== null) new Uint8Array(prfFirst).fill(0);
};

/**
 * What a sign-in of `me` finds on this phone (see the top of this file). `prfFirst` is the passkey
 * sign-in's PRF result for the copy's bound credential, or null; it is zeroed before this answers.
 * Never rejects.
 */
export const copyAtSignIn = async (
  me: Pick<MeDto, 'id'>,
  prfFirst: ArrayBuffer | null,
  given: Partial<SignInCopyEnv> = {},
): Promise<SignInCopy> => {
  const env = signInEnv(given);
  try {
    // The copy whose key this page holds is its `me`'s: another account's sign-in is the switch,
    // with nothing read, so a slow or failed read can never leave that key under the new session.
    const holder = env.keyHolder();
    if (holder !== null && holder !== me.id) return { kind: 'other' };
    const header = await within<CopyHeader | null>(env.readHeader, SIGN_IN_HEADER_WAIT_MS, null);
    if (header === null) return { kind: 'none' };
    if (header.userId !== me.id) return { kind: 'other' };
    if (prfFirst === null || header.unlockMethod !== 'passkey' || header.prfSalt === undefined) {
      return { kind: 'own', keyHeld: false };
    }
    try {
      await env.unwrap(await kekFromPrf(new Uint8Array(prfFirst), header.prfSalt));
      return { kind: 'own', keyHeld: true };
    } catch {
      // Not this copy's key (made again meanwhile, under another salt): signed in all the same.
      return { kind: 'own', keyHeld: false };
    }
  } catch {
    return { kind: 'none' };
  } finally {
    zero(prfFirst);
  }
};
