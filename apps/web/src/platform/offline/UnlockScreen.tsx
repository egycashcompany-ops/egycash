// «النسخة المحفوظة على هذا الهاتف» — what every protected route shows while the copy is locked
// (offline-mode design §3.4, ADR-043 decisions 2 and 5). `RequireAuth` draws it for the status
// `locked`, which is only ever set while the server cannot be reached (§3.1).
//
// IT NAMES NO ONE. It is drawn from the plain header, which holds no name and no photo (§3.5), so
// it shows only:
//   · `unlock.title`;
//   · when the copy was last updated: its last AUTHENTICATED contact, `expiresAt − 72 h` (every
//     issue and renew sets `expiresAt` to the server's time plus 72 hours, and the anonymous check
//     moves neither), read on the phone's clock; the records that would date it exactly are sealed
//     until the unlock. Amber after 24 hours, as every page's line (`LastUpdated`);
//   · `unlock.until`, and `expiry.soon` in amber, then red, near the end (§3.9);
//   · one action, by the copy's method. The passkey's: [`unlock.passkey`], which waits for the tap
//     and calls `navigator.credentials.get` from inside it, before anything is awaited
//     (`copy.ts` `unlockCopy` → `prf.ts` `unlockKek`): older iPhones drop a tap's permission
//     across an await. The header it needs is read when the screen mounts, never after the tap.
//     The PIN's is slice S3b's.
//   · the count of forms waiting in the send queue (S4), from the plain header (`queueCount`), as
//     `queue.chip`; under `expiry.ended`, when forms wait, `expiry.endedQueue` (they are kept, and
//     sent after the next sign-in); and in the last 6 hours `expiry.last`, which counts them, in
//     place of `expiry.soon`.
//
// What an unlock can answer, said here: the clock rules (`clock`; `expiry.ended`, after which no
// unlock is offered), a copy whose `me` was not saved (`notSaved`) or was saved by a build this one
// does not read (`afterUpdate`), a phone whose passkey gives no PRF result (`method.noPrf`), and
// anything else the device refused (`platform.auth.passkey.deviceFailed`). A dismissed prompt says
// nothing. An open that succeeds sets the status `offline`, and `RequireAuth` then draws the route.
// A phone whose copy has gone (wiped from another tab) is signed out: the sign-in page is the screen.
import { useEffect, useRef, useState } from 'react';
import { OFFLINE_MAX_HOURS, type Locale } from '@ecms/contracts';
import { useAppDispatch, useAppSelector } from '../../store';
import { signedOut } from '../../store/authSlice';
import { BrandMark } from '../../shared/ui/BrandMark';
import { Button } from '../../shared/ui/Button';
import { FingerprintIcon, LockIcon } from '../../shared/ui/icons';
import { cn } from '../../shared/lib/cn';
import { useT } from '../localization/useT';
import { readClock, type ClockVerdict, type CopyTiming } from './clock';
import { unlockCopy, type OpenOutcome } from './copy';
import { CopyStoreError, readHeader, type CopyHeader } from './copy-store';
import { LastUpdatedView, formatCopyTime } from './LastUpdated';
import { PrfError } from './prf';

/** Something the screen says after an unlock, or before one. */
export type UnlockNotice = 'clock' | 'expired' | 'notSaved' | 'afterUpdate' | 'noPrf' | 'failed';

const NOTICE_KEYS: Record<UnlockNotice, string> = {
  clock: 'platform.offline.clock',
  expired: 'platform.offline.expiry.ended',
  notSaved: 'platform.offline.notSaved',
  afterUpdate: 'platform.offline.afterUpdate',
  noPrf: 'platform.offline.method.noPrf',
  failed: 'platform.auth.passkey.deviceFailed',
};

const HOUR_MS = 60 * 60_000;

/** The copy's last authenticated contact on the phone's clock: `expiresAt − 72 h`, as read there. */
export const lastAuthenticatedAt = (untilDeviceAt: number): number =>
  untilDeviceAt - OFFLINE_MAX_HOURS * HOUR_MS;

/** What the screen draws of the header: the method, the timing and the queue's count. */
export interface UnlockFacts {
  unlockMethod: CopyHeader['unlockMethod'];
  timing: CopyTiming;
  /** How many forms wait in the send queue (S4); none when not given. */
  queueCount?: number | undefined;
}

/** The clock rules' verdict before a tap: an expired copy, or a suspect clock, offers no unlock. */
const blockingNotice = (verdict: ClockVerdict): UnlockNotice | null => {
  if (verdict === 'expired' || verdict === 'wipe') return 'expired';
  if (verdict === 'clock') return 'clock';
  return null;
};

/** The screen, drawn from what it is given. */
export const UnlockScreenView = ({
  facts,
  now,
  notice,
  busy,
  iosHint,
  onUnlock,
  timeZone,
}: {
  /** Null while the header is being read. */
  facts: UnlockFacts | null;
  /** The phone's clock, ms since the epoch. */
  now: number;
  notice: UnlockNotice | null;
  busy: boolean;
  /** Whether the phone's prompt will read «Sign in» (iOS), which `unlock.iosHint` explains. */
  iosHint: boolean;
  onUnlock: () => void;
  timeZone?: string | undefined;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const reading = facts === null ? null : readClock(facts.timing, now);
  const blocked = reading === null ? null : blockingNotice(reading.verdict);
  const shown = notice ?? blocked;
  const until =
    reading === null ? null : formatCopyTime(reading.untilDeviceAt, now, locale, timeZone);
  const offersPasskey = facts?.unlockMethod === 'passkey' && blocked === null;
  const queued = facts?.queueCount ?? 0;
  return (
    <div
      data-unlock-screen="true"
      className="flex min-h-screen flex-col items-center justify-center gap-6 bg-slate-50 p-6 text-center dark:bg-slate-950"
    >
      <BrandMark size="sm" />
      <div className="w-full max-w-sm space-y-4">
        <LockIcon className="mx-auto h-8 w-8 text-slate-400 dark:text-slate-500" />
        <h1 className="text-lg font-semibold text-slate-800 dark:text-slate-100">
          {t('platform.offline.unlock.title')}
        </h1>
        {reading !== null && until !== null && (
          <>
            <LastUpdatedView
              at={lastAuthenticatedAt(reading.untilDeviceAt)}
              now={now}
              timeZone={timeZone}
            />
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {t('platform.offline.unlock.until', { until })}
            </p>
            {queued > 0 && (
              <p
                data-unlock-queued={queued}
                className="text-sm font-medium text-amber-800 dark:text-amber-200"
              >
                {t('platform.offline.queue.chip', { count: queued })}
              </p>
            )}
            {blocked === null && reading.tone !== 'plain' && (
              <p
                data-expiry={reading.tone}
                className={cn(
                  'rounded-md px-3 py-2 text-sm font-semibold',
                  reading.tone === 'red'
                    ? 'bg-red-600 text-white dark:bg-red-700'
                    : 'bg-amber-100 text-amber-950 dark:bg-amber-900 dark:text-amber-50',
                )}
              >
                {reading.tone === 'red' && queued > 0
                  ? t('platform.offline.expiry.last', { until, count: queued })
                  : t('platform.offline.expiry.soon', { until })}
              </p>
            )}
          </>
        )}
        {shown !== null && (
          <div
            role="alert"
            data-unlock-notice={shown}
            className="space-y-1 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/60 dark:text-red-100"
          >
            <p>{t(NOTICE_KEYS[shown])}</p>
            {/* The 72 hours are over, and the forms waiting are kept for the next sign-in. */}
            {shown === 'expired' && queued > 0 && (
              <p data-ended-queue="true">{t('platform.offline.expiry.endedQueue')}</p>
            )}
          </div>
        )}
        {offersPasskey && (
          <div className="space-y-2">
            <Button
              className="w-full"
              loading={busy}
              leftIcon={<FingerprintIcon className="h-4 w-4" />}
              onClick={onUnlock}
            >
              {t('platform.offline.unlock.passkey')}
            </Button>
            {iosHint && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t('platform.offline.unlock.iosHint')}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

/** iOS and iPadOS, whose passkey prompt reads «Sign in» even for this local unlock. */
export const isAppleMobile = (nav: {
  userAgent: string;
  platform?: string;
  maxTouchPoints?: number;
}): boolean =>
  /iPad|iPhone|iPod/.test(nav.userAgent) ||
  (nav.platform === 'MacIntel' && (nav.maxTouchPoints ?? 0) > 1);

/** What an unlock's answer says on the screen; `signOut` when the copy has gone. */
export const noticeOfOutcome = (
  outcome: OpenOutcome['outcome'],
): UnlockNotice | 'signOut' | null => {
  switch (outcome) {
    case 'clock':
      return 'clock';
    case 'expired':
    case 'wipe':
      return 'expired';
    case 'notSaved':
      return 'notSaved';
    case 'afterUpdate':
      return 'afterUpdate';
    case 'noCopy':
      return 'signOut';
    default:
      // Opened (the route is drawn next), or a race that changes nothing: another tap may follow.
      return null;
  }
};

/** What a refused unlock says: nothing for a dismissed prompt; `signOut` when the copy has gone. */
export const noticeOfError = (error: unknown): UnlockNotice | 'signOut' | null => {
  if (error instanceof PrfError) {
    if (error.failure === 'cancelled') return null;
    return error.failure === 'noPrf' ? 'noPrf' : 'failed';
  }
  if (error instanceof CopyStoreError && error.failure === 'noCopy') return 'signOut';
  return 'failed';
};

const credentialsGet = (options: CredentialRequestOptions): Promise<Credential | null> =>
  navigator.credentials.get(options);

/** The screen as `RequireAuth` draws it: the header read at mount, the unlock on the tap. */
export const UnlockScreen = (): JSX.Element => {
  const dispatch = useAppDispatch();
  const [header, setHeader] = useState<CopyHeader | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [notice, setNotice] = useState<UnlockNotice | null>(null);
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    const read = (): void => {
      void readHeader().then(
        (found) => {
          if (!mounted.current) return;
          // No copy on the phone any more: nothing here can be unlocked.
          if (found === null) dispatch(signedOut());
          else setHeader(found);
        },
        () => {
          if (mounted.current) setNotice('failed');
        },
      );
    };
    read();
    // Back in view: the clock is read again (a clock put right offers the unlock again), and so
    // is the header (another tab may have expired the copy meanwhile); what the last tap answered
    // is read from them again, not kept.
    const onVisibility = (): void => {
      if (document.visibilityState !== 'visible') return;
      setNow(Date.now());
      setNotice(null);
      read();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      mounted.current = false;
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [dispatch]);

  const settle = (said: UnlockNotice | 'signOut' | null): void => {
    if (!mounted.current) return;
    setBusy(false);
    setNow(Date.now());
    if (said === 'signOut') {
      dispatch(signedOut());
      return;
    }
    setNotice(said);
    // An expired copy's header now says so: read it again, so no unlock is offered any more.
    if (said === 'expired') {
      void readHeader().then(
        (found) => {
          if (mounted.current && found !== null) setHeader(found);
        },
        () => undefined,
      );
    }
  };

  const onUnlock = (): void => {
    if (header === null || busy) return;
    // The passkey's prompt is asked for here, inside the tap, before anything is awaited.
    const unlocking = unlockCopy(header, credentialsGet);
    setBusy(true);
    setNotice(null);
    void unlocking.then(
      ({ outcome }) => settle(noticeOfOutcome(outcome)),
      (error: unknown) => settle(noticeOfError(error)),
    );
  };

  return (
    <UnlockScreenView
      facts={
        header === null
          ? null
          : {
              unlockMethod: header.unlockMethod,
              timing: header,
              queueCount: header.queueCount,
            }
      }
      now={now}
      notice={notice}
      busy={busy}
      iosHint={typeof navigator !== 'undefined' && isAppleMobile(navigator)}
      onUnlock={onUnlock}
    />
  );
};
