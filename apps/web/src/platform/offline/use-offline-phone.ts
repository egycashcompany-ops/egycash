// This phone and offline use, for the welcome page's card (`OfflineEnrolCard.tsx`) and the Security
// page's section (`OfflineSecuritySection.tsx`) (offline-mode design §3.3, §3.5). Both mount it only
// while `me.offlineEnabled` is true, so with the switch off for the account (off, and the account
// not in `auth.offline.pilotAccounts`) nothing here runs: no header read, no request, nothing
// drawn.
//
// It reads, once mounted: the copy on this phone (the header, never a record); eligibility, read
// from the browser once; and, only once the header says this phone holds no copy and eligibility
// offers turning it on here (`offer`; `installFirst` asks nothing more), whether the phone has a
// platform authenticator, the account's passkeys and whether passkeys are on, and then, only where
// the fingerprint path is offered, the passkeys' relying party (`POST
// /auth/passkeys/authentication/options`, before any tap, its challenge left to expire unused,
// §3.3). A phone that holds a copy offers nothing, so it asks the server nothing here.
//
// THE PIN (S3b) is offered where the fingerprint path is unavailable (`enrol.ts` `enrolOffer`'s
// `offerPin`: passkeys off, or no platform authenticator), and also here: where the relying party
// is not the page's address, and after a passkey that gave no PRF result (`pinFallback`:
// `method.noPrf`, then `method.noPrfPin` and the PIN's form). While the relying party is still
// being read, nothing is offered. A request for it that fails says nothing of the phone (a
// network blip, a deploy's `5xx`, an office's shared address past its renewal ceiling): it is
// asked once more after `RELYING_PARTY_RETRY_MS`, and if that fails too nothing is offered on this
// page (`unknown`, as before S3b), never the PIN in the fingerprint's place, which would lock the
// copy by a PIN for its whole life on a phone the fingerprint could unlock (§4: the PIN only where
// PRF is unavailable). The next page asks again.
//
// `enable` is the fingerprint's tap: `enrol.ts` `enrolThisPhone` calls the passkey's `get()` before
// anything is awaited. `enablePin` is the PIN's form sent (`enrolThisPhoneWithPin`). What either
// turned on (`enabled`) is said only while that copy is still on the phone. Why one did not is
// worded by `enrolNotice`: the step-up's refusals (a wrong password or code, a locked account, too
// many tries, the server's fault) as the sign-in words them (`login-failure.ts`).
import { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type Locale, type MeDto, type PasskeyAuthenticationOptionsDto } from '@ecms/contracts';
import { errorMessage } from '../../shared/lib/errors';
import { ApiError } from '../../shared/lib/api-client';
import { passkeyAuthenticationOptionsRequest, listPasskeysRequest } from '../auth/api';
import { loginFailure } from '../auth/login-failure';
import { detectPasskeySupport, pageMatchesRelyingParty } from '../auth/passkeys';
import { readClock } from './clock';
import { readHeader, type CopyHeader } from './copy-store';
import { browserOfflineEnvironment, offlineOffer, type OfflineOffer } from './eligibility';
import {
  enrolOffer,
  enrolThisPhone,
  enrolThisPhoneWithPin,
  type EnrolOffer,
  type EnrolOutcome,
  type PinEnrolInput,
} from './enrol';
import { formatCopyTime } from './LastUpdated';

/** The account's passkeys, as the Security page's passkey card keys them (`PasskeysCard.tsx`). */
const PASSKEYS_QUERY_KEY = ['platform', 'auth', 'passkeys'] as const;

/** The person's phones holding a copy (`GET /auth/offline/grants`). */
export const OFFLINE_GRANTS_QUERY_KEY = ['platform', 'auth', 'offline', 'grants'] as const;

/** The copy on this phone: still being read, none, or its header. */
export type PhoneCopy =
  { state: 'unknown' } | { state: 'none' } | { state: 'present'; header: CopyHeader };

/** The time a copy lasts until, as the phone's clock will read it (`unlock.until`'s rule). */
export const copyUntil = (
  header: CopyHeader,
  now: number,
  locale: Locale,
  timeZone?: string,
): string => formatCopyTime(readClock(header, now).untilDeviceAt, now, locale, timeZone);

/** A translator with `{{name}}` values, as `useT` gives. */
export type Translate = (key: string, params?: Record<string, string | number>) => string;

/**
 * The PIN's step-up refusals (§3.11), which the sign-in has its own words for (`login-failure.ts`):
 * a wrong password or code, a locked or suspended account, and too many tries.
 */
const STEP_UP_CODES: ReadonlySet<string> = new Set([
  'AUTH_INVALID_CREDENTIALS',
  'AUTH_TOTP_INVALID',
  'AUTH_TOTP_REQUIRED',
  'AUTH_ACCOUNT_LOCKED',
  'AUTH_ACCOUNT_NOT_ACTIVE',
  'RATE_LIMITED',
]);

/**
 * The words of an enrolment that did not turn offline use on; null when nothing is to be said.
 * `method` is the path that answered: a PIN's request carried the password, so its refusals, and
 * the server's own fault, are worded as the sign-in words them.
 */
export const enrolNotice = (
  outcome: EnrolOutcome,
  t: Translate,
  locale: Locale,
  method: 'passkey' | 'pin' = 'passkey',
): string | null => {
  switch (outcome.kind) {
    case 'enabled':
    case 'cancelled':
    case 'exists':
      return null;
    case 'noPrf':
      return t('platform.offline.method.noPrf');
    case 'weakPin':
      return t('platform.offline.pin.weak');
    case 'otherAccount':
      // A colleague's passkey on a shared phone: not this account's sign-in device.
      return errorMessage(new ApiError('AUTH_OFFLINE_CREDENTIAL_UNKNOWN', '', 400), locale);
    case 'failed': {
      // The server's refusal, or a request that met no answer, in the app's own words; anything
      // else (the device's prompt, the phone's storage) is the device's.
      const { error } = outcome;
      if (
        method === 'pin' &&
        error instanceof ApiError &&
        (STEP_UP_CODES.has(error.code) || error.status >= 500)
      ) {
        const failure = loginFailure(error, true);
        return t(failure.key, failure.params);
      }
      if (error instanceof ApiError || error instanceof TypeError)
        return errorMessage(error, locale);
      // A PIN that is not six digits: the form never sends one, and it is chosen again.
      if (error instanceof RangeError) return t('platform.offline.pin.choose');
      return t('platform.auth.passkey.deviceFailed');
    }
  }
};

/**
 * The copy a tap turned on, while it is still the one on this phone: turned off since, or wiped
 * (and the header read again), it is no longer said to be on.
 */
export const shownEnabled = (enabled: CopyHeader | null, copy: PhoneCopy): CopyHeader | null =>
  enabled !== null && copy.state === 'present' && copy.header.grantId === enabled.grantId
    ? enabled
    : null;

/**
 * The passkeys' relying party, as read before any tap: its id and whether it is this page's address;
 * `unknown` when it could not be had, even asked twice; null while it is being read.
 */
export type RelyingParty = { rpId: string; matches: boolean } | 'unknown' | null;

/** How long after a failed request for the relying party it is asked once more. */
export const RELYING_PARTY_RETRY_MS = 3_000;

/** What reading the relying party acts on. The app's own by default; the specs pass their own. */
export interface RelyingPartyEnv {
  /** `POST /auth/passkeys/authentication/options`, its challenge left to expire unused. */
  ask: () => Promise<PasskeyAuthenticationOptionsDto>;
  /** Whether the options are this page's address (`passkeys.ts` `pageMatchesRelyingParty`). */
  matches: (options: PasskeyAuthenticationOptionsDto) => boolean;
  wait: (ms: number) => Promise<void>;
  /** The screen still wants it (still mounted, still offering the fingerprint path). */
  wanted: () => boolean;
}

/**
 * The relying party, read before any tap: asked, and asked once more `RELYING_PARTY_RETRY_MS` after
 * a failure while it is still wanted; `unknown` when that fails too (or is no longer wanted). A
 * failed request says nothing of the phone, so it is never read as the fingerprint path being
 * unavailable. Never rejects.
 */
export const readRelyingParty = async (env: RelyingPartyEnv): Promise<RelyingParty> => {
  for (let asked = 1; ; asked += 1) {
    try {
      const options = await env.ask();
      return { rpId: options.rpId, matches: env.matches(options) };
    } catch {
      if (asked >= 2 || !env.wanted()) return 'unknown';
    }
    await env.wait(RELYING_PARTY_RETRY_MS);
    if (!env.wanted()) return 'unknown';
  }
};

/**
 * What is shown, from what `enrolOffer` offers (see the top of this file): the fingerprint path
 * (`offer`) becomes the PIN (`offerPin`) where its relying party is not this page's address, or
 * after a passkey that gave no PRF result (`pinFallback`); nothing is offered while the relying
 * party is still being read, nor where it could not be had (`unknown`): a failed request says
 * nothing of the phone, so it never puts the PIN in the fingerprint's place.
 */
export const shownOffer = (
  offer: EnrolOffer,
  relyingParty: RelyingParty,
  pinFallback: boolean,
): EnrolOffer => {
  if (offer !== 'offer') return offer;
  if (pinFallback) return 'offerPin';
  if (relyingParty === null || relyingParty === 'unknown') return 'none';
  return relyingParty.matches ? 'offer' : 'offerPin';
};

export interface OfflinePhone {
  copy: PhoneCopy;
  /** What is offered here (`shownOffer`), `none` while anything is still unknown. */
  offer: EnrolOffer;
  /**
   * A passkey that gave no PRF result answered the last tap: the PIN is offered in its place
   * (`method.noPrf`, then `method.noPrfPin` and the PIN's form).
   */
  pinFallback: boolean;
  busy: boolean;
  /** Why the last tap did not turn it on, worded; null otherwise. */
  notice: string | null;
  /**
   * The header of the copy this phone's last tap made, while the screen that made it is open and
   * that copy is still here (`shownEnabled`).
   */
  enabled: CopyHeader | null;
  /** The tap. `revokeFirst`: an evicted copy's grant, revoked before the new one (§3.5). */
  enable: (options?: { revokeFirst?: string | undefined }) => void;
  /**
   * The PIN's form sent (`enrol.ts` `enrolThisPhoneWithPin`), with `revokeFirst` as `enable`'s. Its
   * outcome, or null when another enrolment is under way.
   */
  enablePin: (
    input: PinEnrolInput,
    options?: { revokeFirst?: string | undefined },
  ) => Promise<EnrolOutcome | null>;
  /** Read the header again (after turning off, or a wipe elsewhere). */
  refreshCopy: () => void;
}

export const useOfflinePhone = (me: MeDto, t: Translate, locale: Locale): OfflinePhone => {
  const client = useQueryClient();
  // Read once: whether the app is installed does not change while a page is open.
  const [eligibility] = useState<OfflineOffer>(() => offlineOffer(me, browserOfflineEnvironment()));
  const [copy, setCopy] = useState<PhoneCopy>({ state: 'unknown' });
  // Only a phone that holds no copy, where eligibility offers turning it on here, asks anything:
  // `installFirst` is said from eligibility alone.
  const asks = eligibility === 'offer' && copy.state === 'none';
  const [platform, setPlatform] = useState<boolean | null>(null);
  const [relyingParty, setRelyingParty] = useState<RelyingParty>(null);
  const [pinFallback, setPinFallback] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [enabled, setEnabled] = useState<CopyHeader | null>(null);
  const [reads, setReads] = useState(0);

  useEffect(() => {
    let live = true;
    void readHeader()
      .catch(() => null)
      .then((header) => {
        if (live) setCopy(header === null ? { state: 'none' } : { state: 'present', header });
      });
    return () => {
      live = false;
    };
  }, [reads]);

  useEffect(() => {
    if (!asks) return undefined;
    let live = true;
    void detectPasskeySupport().then((found) => {
      if (live) setPlatform(found.platform);
    });
    return () => {
      live = false;
    };
  }, [asks]);

  const passkeys = useQuery({
    queryKey: PASSKEYS_QUERY_KEY,
    queryFn: listPasskeysRequest,
    enabled: asks,
  });

  const offer = enrolOffer({
    me,
    eligibility,
    passkeys:
      passkeys.data === undefined
        ? null
        : { enabled: passkeys.data.enabled, count: passkeys.data.items.length },
    platform,
  });

  // The relying party, before any tap; only where the fingerprint path is offered. A failed request
  // is asked once more; failed twice, nothing is offered on this page (`unknown`), never the PIN.
  useEffect(() => {
    if (offer !== 'offer' || relyingParty !== null) return undefined;
    let live = true;
    void readRelyingParty({
      ask: passkeyAuthenticationOptionsRequest,
      matches: pageMatchesRelyingParty,
      wait: (ms) =>
        new Promise((resolve) => {
          setTimeout(resolve, ms);
        }),
      wanted: () => live,
    }).then((read) => {
      if (live) setRelyingParty(read);
    });
    return () => {
      live = false;
    };
  }, [offer, relyingParty]);

  // A page that is not the address passkeys answer on could only fail: the PIN is offered there.
  const shown = shownOffer(offer, relyingParty, pinFallback);

  /** What an enrolment came to, on this screen. */
  const settle = useCallback(
    (outcome: EnrolOutcome, method: 'passkey' | 'pin'): void => {
      setBusy(false);
      if (outcome.kind === 'noPrf') {
        // The PIN in its place: `method.noPrf` is said with it, by the screen.
        setPinFallback(true);
        setNotice(null);
      } else {
        setNotice(enrolNotice(outcome, t, locale, method));
      }
      if (outcome.kind === 'enabled') {
        setEnabled(outcome.header);
        setCopy({ state: 'present', header: outcome.header });
      } else if (outcome.kind !== 'weakPin') {
        setReads((count) => count + 1);
      }
      // A PIN refused as easy to guess sent nothing.
      if (outcome.kind !== 'weakPin') {
        void client.invalidateQueries({ queryKey: OFFLINE_GRANTS_QUERY_KEY });
      }
    },
    [client, locale, t],
  );

  const enable = useCallback(
    (options: { revokeFirst?: string | undefined } = {}): void => {
      if (busy || relyingParty === null || relyingParty === 'unknown') return;
      if (!relyingParty.matches) return;
      setBusy(true);
      setNotice(null);
      // The passkey's `get()` runs inside this call, before anything is awaited.
      const run = enrolThisPhone(me, relyingParty.rpId, options);
      void run.then((outcome) => settle(outcome, 'passkey'));
    },
    [busy, me, relyingParty, settle],
  );

  const enablePin = useCallback(
    async (
      input: PinEnrolInput,
      options: { revokeFirst?: string | undefined } = {},
    ): Promise<EnrolOutcome | null> => {
      if (busy) return null;
      setBusy(true);
      setNotice(null);
      const outcome = await enrolThisPhoneWithPin(me, input, options);
      settle(outcome, 'pin');
      return outcome;
    },
    [busy, me, settle],
  );

  const refreshCopy = useCallback(() => setReads((count) => count + 1), []);

  return {
    copy,
    offer: shown,
    pinFallback,
    busy,
    notice,
    enabled: shownEnabled(enabled, copy),
    enable,
    enablePin,
    refreshCopy,
  };
};
