// This phone and offline use, for the welcome page's card (`OfflineEnrolCard.tsx`) and the Security
// page's section (`OfflineSecuritySection.tsx`) (offline-mode design §3.3, §3.5). Both mount it only
// while `me.offlineEnabled` is true, so with the switch off for the account (off, and the account
// not in `auth.offline.pilotAccounts`) nothing here runs: no header read, no request, nothing
// drawn.
//
// It reads, once mounted: the copy on this phone (the header, never a record); eligibility, read
// from the browser once; and, only once the header says this phone holds no copy and eligibility
// offers something, whether the phone has a platform authenticator, the account's passkeys and
// whether passkeys are on, and then, only where turning it on is offered, the passkeys' relying
// party (`POST /auth/passkeys/authentication/options`, before any tap, its challenge left to expire
// unused, §3.3). A phone that holds a copy offers nothing, so it asks the server nothing here.
// `enable` is the tap: `enrol.ts` `enrolThisPhone` calls the passkey's `get()` before anything is
// awaited. What a tap turned on (`enabled`) is said only while that copy is still on the phone.
import { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type Locale, type MeDto } from '@ecms/contracts';
import { errorMessage } from '../../shared/lib/errors';
import { ApiError } from '../../shared/lib/api-client';
import { passkeyAuthenticationOptionsRequest, listPasskeysRequest } from '../auth/api';
import { detectPasskeySupport, pageMatchesRelyingParty } from '../auth/passkeys';
import { readClock } from './clock';
import { readHeader, type CopyHeader } from './copy-store';
import { browserOfflineEnvironment, offlineOffer, type OfflineOffer } from './eligibility';
import { enrolOffer, enrolThisPhone, type EnrolOffer, type EnrolOutcome } from './enrol';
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

/** The words of an enrolment that did not turn offline use on; null when nothing is to be said. */
export const enrolNotice = (
  outcome: EnrolOutcome,
  t: (key: string) => string,
  locale: Locale,
): string | null => {
  switch (outcome.kind) {
    case 'enabled':
    case 'cancelled':
    case 'exists':
      return null;
    case 'noPrf':
      return t('platform.offline.method.noPrf');
    case 'otherAccount':
      // A colleague's passkey on a shared phone: not this account's sign-in device.
      return errorMessage(new ApiError('AUTH_OFFLINE_CREDENTIAL_UNKNOWN', '', 400), locale);
    case 'failed': {
      // The server's refusal, or a request that met no answer, in the app's own words; anything
      // else (the device's prompt, the phone's storage) is the device's.
      const { error } = outcome;
      if (error instanceof ApiError || error instanceof TypeError)
        return errorMessage(error, locale);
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

export interface OfflinePhone {
  copy: PhoneCopy;
  /** What is offered here (`enrol.ts` `enrolOffer`), `none` while anything is still unknown. */
  offer: EnrolOffer;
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
  /** Read the header again (after turning off, or a wipe elsewhere). */
  refreshCopy: () => void;
}

export const useOfflinePhone = (
  me: MeDto,
  t: (key: string) => string,
  locale: Locale,
): OfflinePhone => {
  const client = useQueryClient();
  // Read once: whether the app is installed does not change while a page is open.
  const [eligibility] = useState<OfflineOffer>(() => offlineOffer(me, browserOfflineEnvironment()));
  const [copy, setCopy] = useState<PhoneCopy>({ state: 'unknown' });
  // Only a phone that holds no copy, where eligibility offers something, has anything to offer.
  const asks = eligibility !== 'none' && copy.state === 'none';
  const [platform, setPlatform] = useState<boolean | null>(null);
  const [relyingParty, setRelyingParty] = useState<{ rpId: string; matches: boolean } | null>(null);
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

  // The relying party, before any tap; only where turning it on is offered.
  useEffect(() => {
    if (offer !== 'offer' || relyingParty !== null) return undefined;
    let live = true;
    void passkeyAuthenticationOptionsRequest()
      .then((options) => {
        if (live) {
          setRelyingParty({ rpId: options.rpId, matches: pageMatchesRelyingParty(options) });
        }
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [offer, relyingParty]);

  // A page that is not the address passkeys answer on could only fail: nothing is offered there.
  const shown: EnrolOffer =
    offer === 'offer' && (relyingParty === null || !relyingParty.matches) ? 'none' : offer;

  const enable = useCallback(
    (options: { revokeFirst?: string | undefined } = {}): void => {
      if (busy || relyingParty === null || !relyingParty.matches) return;
      setBusy(true);
      setNotice(null);
      // The passkey's `get()` runs inside this call, before anything is awaited.
      const run = enrolThisPhone(me, relyingParty.rpId, options);
      void run.then((outcome) => {
        setBusy(false);
        setNotice(enrolNotice(outcome, t, locale));
        if (outcome.kind === 'enabled') {
          setEnabled(outcome.header);
          setCopy({ state: 'present', header: outcome.header });
        } else {
          setReads((count) => count + 1);
        }
        void client.invalidateQueries({ queryKey: OFFLINE_GRANTS_QUERY_KEY });
      });
    },
    [busy, client, locale, me, relyingParty, t],
  );

  const refreshCopy = useCallback(() => setReads((count) => count + 1), []);

  return {
    copy,
    offer: shown,
    busy,
    notice,
    enabled: shownEnabled(enabled, copy),
    enable,
    refreshCopy,
  };
};
