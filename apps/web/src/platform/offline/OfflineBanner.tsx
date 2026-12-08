// «أنت تعمل دون اتصال» — said once, on every screen, while the page is not online
// (offline-mode design §3.8, `platform.offline.bannerPlain`).
//
// It replaces the toasts. Without a network every screen's refetch would fail on its own and say so
// in its own red toast; the query cache keeps quiet while not online (`shared/lib/query-client.ts`)
// and this strip says it instead, under the console's top bar (`AppShell`) and the phone frame's
// header (`PhoneShell`). `unreachable` and `offline` read the same here: either way the screen
// shows what it last fetched, and nothing new can be sent.
//
// Before any saved copy exists (S1) it says only that much, and so it still does for everyone with
// no copy open. While the copy is open (the status `offline`, S3a.3) it says more (§3.4, §3.9):
//   · `banner`, the time of the copy's last update: the oldest of what the unlock hydrated;
//   · `unlock.until`, always, until when the copy opens offline;
//   · `expiry.soon` in the last 24 hours, amber, and red in the last 6 (`clock.ts`'s tone);
//   · «قفل الآن» (`lockNow`), which locks the copy in every tab (`offline-lock.ts`).
// The copy's strip shows whatever the connectivity: the copy is open until it locks or the session
// comes back, and the network may return before either.
//
// THE SEND QUEUE (S4, §3.7). While forms wait on the phone for the account shown, the banner says
// so and opens the pending-sends sheet (`send-queue/PendingSendsSheet.tsx`): on the open copy's
// strip as `queue.chip`; with a session, on a line of its own, online as well, as `queue.chip`, or
// as `queue.unlockToSend` when some of them can be sent only once the copy is unlocked (after a
// reload or a password sign-in). In the last 6 hours of the copy, with forms waiting, the red
// warning is `expiry.last`, which counts them, in place of `expiry.soon`.
import { useEffect, useState } from 'react';
import { type Locale } from '@ecms/contracts';
import { useAppSelector, type RootState } from '../../store';
import { useT } from '../localization/useT';
import { cn } from '../../shared/lib/cn';
import { Button } from '../../shared/ui/Button';
import { LockIcon, UploadIcon, WifiOffIcon } from '../../shared/ui/icons';
import { readClock } from './clock';
import { useConnectivity, type Connectivity } from './connectivity';
import { formatCopyTime } from './LastUpdated';
import { lockNow } from './offline-lock';
import { useOpenCopy, type OpenCopyFacts } from './open-copy';
import { PendingSendsSheet } from './send-queue/PendingSendsSheet';
import { useQueue } from './send-queue/queue';

/** The strip, drawn from the state it is given: nothing while online. */
export const OfflineBannerView = ({
  state,
  className,
}: {
  state: Connectivity;
  className?: string | undefined;
}): JSX.Element | null => {
  const t = useT();
  if (state === 'online') return null;
  return (
    <div
      role="status"
      data-offline-banner={state}
      className={cn(
        'flex items-center justify-center gap-2 bg-amber-50 px-4 py-1.5 text-center text-sm font-medium text-amber-900 dark:bg-amber-950/60 dark:text-amber-100',
        className,
      )}
    >
      <WifiOffIcon className="h-4 w-4 shrink-0" />
      <span>{t('platform.offline.bannerPlain')}</span>
    </div>
  );
};

/** How often the open copy's strip reads the clock again: its tone moves by the hour. */
export const COPY_BANNER_TICK_MS = 60_000;

/** The strip while the copy is open, drawn from the facts and the moment it is given. */
export const OpenCopyBannerView = ({
  facts,
  now,
  onLockNow,
  queued = 0,
  onQueue,
  className,
  timeZone,
}: {
  facts: OpenCopyFacts;
  /** The phone's clock, ms since the epoch. */
  now: number;
  onLockNow: () => void;
  /** How many forms wait in the copy's send queue (S4). */
  queued?: number | undefined;
  /** Open the pending-sends sheet. */
  onQueue?: (() => void) | undefined;
  className?: string | undefined;
  timeZone?: string | undefined;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const reading = readClock(facts.timing, now);
  const until = formatCopyTime(reading.untilDeviceAt, now, locale, timeZone);
  // In the last 6 hours, forms still waiting are named in the warning (§3.9).
  const lastHours = reading.tone === 'red' && queued > 0;
  return (
    <div
      role="status"
      data-offline-banner="copy"
      data-expiry-tone={reading.tone}
      className={cn(
        'bg-amber-50 px-4 py-1.5 text-center text-sm font-medium text-amber-900 dark:bg-amber-950/60 dark:text-amber-100',
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
        <WifiOffIcon className="h-4 w-4 shrink-0" />
        <span>
          {facts.lastUpdatedAt === null
            ? t('platform.offline.bannerPlain')
            : t('platform.offline.banner', {
                at: formatCopyTime(facts.lastUpdatedAt, now, locale, timeZone),
              })}
        </span>
        <span aria-hidden="true">·</span>
        <span>{t('platform.offline.unlock.until', { until })}</span>
        {queued > 0 && (
          <Button
            size="sm"
            variant="ghost-warning"
            leftIcon={<UploadIcon className="h-4 w-4" />}
            onClick={onQueue}
            data-queue-chip="true"
          >
            {t('platform.offline.queue.chip', { count: queued })}
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost-warning"
          leftIcon={<LockIcon className="h-4 w-4" />}
          onClick={onLockNow}
          data-lock-now="true"
        >
          {t('platform.offline.lockNow')}
        </Button>
      </div>
      {reading.tone !== 'plain' && (
        <p
          data-expiry={reading.tone}
          className={cn(
            'mt-1 rounded-md px-2 py-1 font-semibold',
            reading.tone === 'red'
              ? 'bg-red-600 text-white dark:bg-red-700'
              : 'bg-amber-200 text-amber-950 dark:bg-amber-800 dark:text-amber-50',
          )}
        >
          {lastHours
            ? t('platform.offline.expiry.last', { until, count: queued })
            : t('platform.offline.expiry.soon', { until })}
        </p>
      )}
    </div>
  );
};

/**
 * The send queue's own line, with a session and no copy open (S4): the forms waiting, or, when
 * some can be sent only once the copy is unlocked, `queue.unlockToSend`; each opens the sheet.
 * Nothing when no form waits.
 */
export const QueueStripView = ({
  count,
  sealed,
  onOpen,
  className,
}: {
  /** The forms waiting in the copy of the signed-in account. */
  count: number;
  /** Those this page cannot read without the unlock. */
  sealed: number;
  onOpen: () => void;
  className?: string | undefined;
}): JSX.Element | null => {
  const t = useT();
  if (count === 0) return null;
  const unlock = sealed > 0;
  return (
    <div
      role="status"
      data-queue-strip={unlock ? 'unlockToSend' : 'chip'}
      className={cn(
        'flex items-center justify-center gap-2 bg-amber-50 px-4 py-1.5 text-center text-sm font-medium text-amber-900 dark:bg-amber-950/60 dark:text-amber-100',
        className,
      )}
    >
      <Button
        size="sm"
        variant="ghost-warning"
        leftIcon={<UploadIcon className="h-4 w-4" />}
        onClick={onOpen}
      >
        {unlock
          ? t('platform.offline.queue.unlockToSend', { count })
          : t('platform.offline.queue.chip', { count })}
      </Button>
    </div>
  );
};

/** The open copy's strip, its clock read again every minute. */
const OpenCopyBanner = ({
  facts,
  queued,
  onQueue,
  className,
}: {
  facts: OpenCopyFacts;
  queued: number;
  onQueue: () => void;
  className?: string | undefined;
}): JSX.Element => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), COPY_BANNER_TICK_MS);
    return () => window.clearInterval(id);
  }, []);
  return (
    <OpenCopyBannerView
      facts={facts}
      now={now}
      onLockNow={() => void lockNow().catch(() => undefined)}
      queued={queued}
      onQueue={onQueue}
      className={className}
    />
  );
};

/** The account shown, and whether a session is live: read also where the store holds no session. */
const shownSession = (state: RootState): { userId: string | null; signedIn: boolean } => {
  const auth = (state as Partial<RootState>).auth;
  return { userId: auth?.me?.id ?? null, signedIn: auth?.status === 'signedIn' };
};

/**
 * The strip as the shells mount it: the open copy's while one is open, the page's otherwise; the
 * send queue's line with a session (S4); and the pending-sends sheet they open.
 */
export const OfflineBanner = ({
  className,
}: {
  className?: string | undefined;
}): JSX.Element | null => {
  const copy = useOpenCopy();
  const queue = useQueue();
  const userId = useAppSelector((state) => shownSession(state).userId);
  const signedIn = useAppSelector((state) => shownSession(state).signedIn);
  const [sheet, setSheet] = useState(false);
  // Only the shown account's own forms: another account's copy is never spoken of.
  const mine = userId !== null && queue.userId === userId;
  const openSheet = (): void => setSheet(true);
  return (
    <>
      {copy !== null ? (
        <OpenCopyBanner
          facts={copy}
          queued={mine ? queue.count : 0}
          onQueue={openSheet}
          className={className}
        />
      ) : (
        <ConnectivityBanner className={className} />
      )}
      {copy === null && signedIn && mine && (
        <QueueStripView
          count={queue.count}
          sealed={queue.sealed}
          onOpen={openSheet}
          className={className}
        />
      )}
      {sheet && <PendingSendsSheet onClose={() => setSheet(false)} />}
    </>
  );
};

/** S1's strip: it follows the page's connectivity. */
const ConnectivityBanner = ({
  className,
}: {
  className?: string | undefined;
}): JSX.Element | null => {
  const state = useConnectivity();
  return <OfflineBannerView state={state} className={className} />;
};
