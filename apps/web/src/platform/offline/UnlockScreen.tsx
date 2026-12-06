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
//     The PIN's (S3b): `unlock.pin`, the six digits (`PinPad.tsx`) and [`unlock.pinAction`]
//     (`pin.ts` `unlockCopyWithPin`). The tries are the header's, shared with `PendingSendsSheet`
//     and every tab: a wrong PIN says `unlock.wrongPin` with the tries left; the 3rd starts a
//     30-second wait (`pin.wait`), during which the field is disabled, enabled again by a timer
//     when it ends; with one try left `unlock.lastTry` says the next wrong PIN deletes the copy
//     and its unsent forms (their count), also on a screen opened after four (after five already
//     counted, a 5th cut short, `unlock.spent`: the next try deletes them even with the right
//     code); and the 5th wipes the copy (`pin.ts`), signs the page out and leaves the PIN limit's
//     notice (`WipeNotice`, drawn by App over the sign-in page). No iPhone hint: no prompt opens.
//   · the count of forms waiting in the send queue (S4), from the plain header (`queueCount`), as
//     `queue.chip`; under `expiry.ended`, when forms wait, `expiry.endedQueue` (they are kept, and
//     sent after the next sign-in); and in the last 6 hours `expiry.last`, which counts them, in
//     place of `expiry.soon`.
//
// What an unlock can answer, said here: the clock rules (`clock`; `expiry.ended`, after which no
// unlock is offered, by either method), a copy whose `me` was not saved (`notSaved`) or was saved by
// a build this one does not read (`afterUpdate`), a phone whose passkey gives no PRF result
// (`method.noPrf`), and anything else the device refused (`platform.auth.passkey.deviceFailed`). A
// dismissed prompt says nothing, and so does a PIN that is not six digits (it is not a try). An open that succeeds sets the status `offline`, and `RequireAuth` then draws the route.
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
import { PinError, pinGate, unlockCopyWithPin, type PinGate, type PinOpen } from './pin';
import { PinUnlockFields, afterPinTry } from './PinPad';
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
  /** A PIN copy's wrong tries so far (S3b); none when not given. */
  failedPinAttempts?: number | undefined;
  /** When a PIN copy's wait ends, on the phone's clock (S3b); none when not given. */
  pinRetryNotBefore?: number | null | undefined;
}

/** Where a PIN copy's tries stand at `now` (`pin.ts` `pinGate`), from what the screen was given. */
export const gateOf = (facts: UnlockFacts, now: number): PinGate =>
  pinGate(
    {
      failedPinAttempts: facts.failedPinAttempts ?? 0,
      pinRetryNotBefore: facts.pinRetryNotBefore ?? null,
    },
    now,
  );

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
  pin = '',
  wrongPin = false,
  onPinChange = () => undefined,
  onPinUnlock = () => undefined,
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
  /** A PIN copy's field: what is typed so far. */
  pin?: string | undefined;
  /** The last PIN tried was wrong (`unlock.wrongPin`). */
  wrongPin?: boolean | undefined;
  onPinChange?: ((pin: string) => void) | undefined;
  onPinUnlock?: ((pin: string) => void) | undefined;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const reading = facts === null ? null : readClock(facts.timing, now);
  const blocked = reading === null ? null : blockingNotice(reading.verdict);
  const shown = notice ?? blocked;
  const until =
    reading === null ? null : formatCopyTime(reading.untilDeviceAt, now, locale, timeZone);
  const offersPasskey = facts?.unlockMethod === 'passkey' && blocked === null;
  // A PIN copy the clock rules do not block: where its tries stand.
  const gate = facts?.unlockMethod === 'pin' && blocked === null ? gateOf(facts, now) : null;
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
        {gate !== null && (
          <PinUnlockFields
            id="offline-unlock-pin"
            value={pin}
            gate={gate}
            wrong={wrongPin}
            count={queued}
            busy={busy}
            onChange={onPinChange}
            onSubmit={onPinUnlock}
          />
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

/**
 * What a refused PIN try says: nothing for a PIN that is not six digits (not a try); `signOut` when
 * the copy has gone (or was made again meanwhile); the device's failure otherwise.
 */
export const noticeOfPinError = (error: unknown): UnlockNotice | 'signOut' | null => {
  if (error instanceof PinError && error.failure === 'shape') return null;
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
  const [pin, setPin] = useState('');
  const [wrongPin, setWrongPin] = useState(false);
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
      setWrongPin(false);
      read();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      mounted.current = false;
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [dispatch]);

  // A PIN copy's wait: the field is enabled again when it ends, by the phone's clock.
  const waitEnds =
    header?.unlockMethod === 'pin' && header.pinRetryNotBefore !== null
      ? header.pinRetryNotBefore
      : null;
  useEffect(() => {
    if (waitEnds === null) return undefined;
    const left = waitEnds - Date.now();
    if (left <= 0) return undefined;
    const timer = setTimeout(() => {
      if (mounted.current) setNow(Date.now());
    }, left + 50);
    return () => clearTimeout(timer);
  }, [waitEnds]);

  /** The header read again, where an answer changed it in ways the screen cannot tell. */
  const readAgain = (): void => {
    void readHeader().then(
      (found) => {
        if (mounted.current && found !== null) setHeader(found);
      },
      () => undefined,
    );
  };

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
    if (said === 'expired') readAgain();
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

  /** What a PIN try came to: the tries said and the header kept as it left them, or the open's. */
  const settlePin = (answer: PinOpen): void => {
    if (!mounted.current) return;
    if ('outcome' in answer) {
      // The PIN was right, so its tries start again, whatever the open then answered.
      setWrongPin(false);
      setHeader((kept) => (kept === null ? kept : afterPinTry(kept, { kind: 'held' })));
      settle(noticeOfOutcome(answer.outcome));
      return;
    }
    if (answer.kind === 'wiped') {
      // The 5th wrong PIN (or a try after a 5th cut short) wiped the copy, and left the PIN
      // limit's notice (drawn by App).
      dispatch(signedOut());
      return;
    }
    setBusy(false);
    setNow(Date.now());
    setNotice(null);
    setWrongPin(answer.kind === 'wrong');
    setHeader((kept) => (kept === null ? kept : afterPinTry(kept, answer)));
  };

  const onPinUnlock = (typed: string): void => {
    if (header === null || busy) return;
    setBusy(true);
    setNotice(null);
    // Typed again after every try, right or wrong.
    setPin('');
    void unlockCopyWithPin(typed).then(settlePin, (error: unknown) => {
      if (!mounted.current) return;
      setWrongPin(false);
      const said = noticeOfPinError(error);
      settle(said);
      // A failure after the try was counted, or after a right PIN started the count again (an open
      // that failed): the tries are read again from the header.
      if (said === 'failed') readAgain();
    });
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
              failedPinAttempts: header.failedPinAttempts,
              pinRetryNotBefore: header.pinRetryNotBefore,
            }
      }
      now={now}
      notice={notice}
      busy={busy}
      iosHint={typeof navigator !== 'undefined' && isAppleMobile(navigator)}
      onUnlock={onUnlock}
      pin={pin}
      wrongPin={wrongPin}
      onPinChange={setPin}
      onPinUnlock={onPinUnlock}
    />
  );
};
