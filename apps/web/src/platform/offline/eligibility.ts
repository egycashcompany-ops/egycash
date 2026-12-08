// Who is offered offline use, and where (offline-mode design §3.2, ADR-043 decision 1).
//
// Three conditions:
//   1. `me.offlineEnabled === true`: the server's word that the switch is on and the account has
//      an employee and no external identity (absent reads as false);
//   2. the installed app on a touch device: `(display-mode: standalone)` or iOS's
//      `navigator.standalone`, and `(pointer: coarse)`;
//   3. Web Locks, IndexedDB and WebCrypto: `navigator.locks`, `idbAvailable()` and `crypto.subtle`
//      with the calls the copy makes (ECDH, HKDF, PBKDF2 and AES-GCM are reached through them;
//      whether an algorithm is supported is not knowable without calling it).
//
// All three hold: `offer`. The first and third hold on a touch device where the app is not
// installed (iOS in a Safari tab): `installFirst`, because a Home Screen app keeps its own storage.
// Otherwise `none`: a desktop browser is not asked to install anything.
//
// The server enforces the first condition itself, when it issues a grant and at every contact; it
// cannot see the other two, which only shape the offer. Everything the browser says comes in one
// environment argument, so the rules run in the node suite (`eligibility.spec.ts`), and
// `browserOfflineEnvironment()` reads the real one when it is called, never at import.
import { type MeDto } from '@ecms/contracts';
import { idbAvailable } from '../../shared/lib/idb';

export type OfflineOffer = 'offer' | 'installFirst' | 'none';

/** What eligibility reads from the browser. `undefined` is a browser without it. */
export interface OfflineEnvironment {
  matchMedia: ((query: string) => { readonly matches: boolean }) | undefined;
  /** iOS's `navigator.standalone`: true in a Home Screen app. */
  standalone: boolean | undefined;
  locks: Pick<LockManager, 'request'> | undefined;
  idbAvailable: () => boolean;
  subtle: SubtleCrypto | undefined;
}

/** The WebCrypto calls the copy makes (`copy-crypto.ts`; the PIN's PBKDF2 goes through deriveKey). */
const SUBTLE_CALLS = [
  'generateKey',
  'importKey',
  'exportKey',
  'deriveBits',
  'deriveKey',
  'encrypt',
  'decrypt',
  'sign',
  'wrapKey',
  'unwrapKey',
] as const satisfies ReadonlyArray<keyof SubtleCrypto>;

const matches = (env: OfflineEnvironment, query: string): boolean => {
  try {
    return env.matchMedia?.(query).matches === true;
  } catch {
    return false;
  }
};

const hasStorageAndCrypto = (env: OfflineEnvironment): boolean => {
  const { locks, subtle } = env;
  return (
    typeof locks?.request === 'function' &&
    env.idbAvailable() &&
    subtle !== undefined &&
    SUBTLE_CALLS.every((call) => typeof subtle[call] === 'function')
  );
};

/** What the welcome card and the Security section offer (§3.2, §3.3). */
export const offlineOffer = (
  me: Pick<MeDto, 'offlineEnabled'> | null | undefined,
  env: OfflineEnvironment,
): OfflineOffer => {
  if (me?.offlineEnabled !== true || !hasStorageAndCrypto(env)) return 'none';
  if (!matches(env, '(pointer: coarse)')) return 'none';
  const installed = matches(env, '(display-mode: standalone)') || env.standalone === true;
  return installed ? 'offer' : 'installFirst';
};

/** The browser's own environment, read when called. */
export const browserOfflineEnvironment = (): OfflineEnvironment => {
  const nav =
    typeof navigator === 'undefined'
      ? undefined
      : (navigator as Navigator & { standalone?: boolean; locks?: LockManager });
  return {
    matchMedia:
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? (query) => window.matchMedia(query)
        : undefined,
    standalone: nav?.standalone,
    locks: nav?.locks,
    idbAvailable,
    subtle: typeof crypto === 'undefined' ? undefined : crypto.subtle,
  };
};
