// «آخر تحديث الساعة …» — when the data a page draws from the open copy was last updated
// (offline-mode design §3.6, OM3, ADR-043 decision 3).
//
// Each offline page passes the keys it draws, and the line shows the OLDEST of their
// `dataUpdatedAt`: a page is only as current as its least current part. The day is added when it
// is not today. More than 24 hours old, the line turns amber and adds `stale`. This amber is about
// the age of the data; the expiry warning of §3.9 is the banner's, and separate.
//
// Pages draw it only while the copy is open (`offline`); a signed-in page, whose data was fetched
// under a live session, draws nothing of it. A page whose keys hold no data draws no line: what it
// lacks it says itself (`notSaved`).
//
// Times are the phone's own clock, in the phone's own zone, as everything else the copy shows.
import { useCallback, useSyncExternalStore } from 'react';
import { useQueryClient, type QueryClient, type QueryKey } from '@tanstack/react-query';
import { type Locale } from '@ecms/contracts';
import { useAppSelector } from '../../store';
import { cn } from '../../shared/lib/cn';
import { readerDateTimeFormat } from '../../shared/lib/format';
import { useT } from '../localization/useT';

/** Older than this, the data reads as possibly not current. */
export const STALE_AFTER_MS = 24 * 60 * 60_000;

// In the reader's digits («الأرقام»), from the shared formatter's cache.
const dayOf = (at: number, locale: Locale, timeZone: string | undefined): string =>
  readerDateTimeFormat(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    ...(timeZone === undefined ? {} : { timeZone }),
  }).format(at);

/**
 * A moment of the copy as the phone shows it: the time alone when it falls today, and the day
 * before it otherwise (`at` and `now` are ms since the epoch). `timeZone` is the phone's own unless
 * given (the specs pin one).
 */
export const formatCopyTime = (
  at: number,
  now: number,
  locale: Locale,
  timeZone?: string,
): string => {
  const zone = timeZone === undefined ? {} : { timeZone };
  const today = dayOf(at, locale, timeZone) === dayOf(now, locale, timeZone);
  return readerDateTimeFormat(locale, {
    ...(today ? {} : { weekday: 'short', day: 'numeric', month: 'short' }),
    hour: 'numeric',
    minute: '2-digit',
    ...zone,
  }).format(at);
};

/** The oldest `dataUpdatedAt` of these keys in `client`; null when none holds data. */
export const oldestUpdateOf = (
  client: QueryClient,
  queryKeys: readonly QueryKey[],
): number | null => {
  let oldest: number | null = null;
  for (const queryKey of queryKeys) {
    const at = client.getQueryState(queryKey)?.dataUpdatedAt ?? 0;
    if (at > 0 && (oldest === null || at < oldest)) oldest = at;
  }
  return oldest;
};

/** The line, drawn from the time it is given. */
export const LastUpdatedView = ({
  at,
  now,
  note,
  timeZone,
}: {
  at: number;
  now: number;
  /** A page's own word under the line (My Attendance's `attendanceNote`). */
  note?: string | undefined;
  timeZone?: string | undefined;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const stale = now - at > STALE_AFTER_MS;
  return (
    <div
      data-last-updated={stale ? 'stale' : 'current'}
      className={cn(
        'mb-4 rounded-lg border px-3 py-2 text-sm',
        stale
          ? 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-100'
          : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
      )}
    >
      <p>
        {t('platform.offline.lastUpdated', { time: formatCopyTime(at, now, locale, timeZone) })}
      </p>
      {/* A sentence of its own, never run on from the line above. */}
      {stale && <p className="mt-1 font-medium">{t('platform.offline.stale')}</p>}
      {note !== undefined && <p className="mt-1 text-xs opacity-80">{note}</p>}
    </div>
  );
};

/** The line for the keys a page draws, as the cache holds them; nothing when none holds data. */
export const LastUpdated = ({
  queryKeys,
  note,
}: {
  queryKeys: readonly QueryKey[];
  note?: string | undefined;
}): JSX.Element | null => {
  const client = useQueryClient();
  const read = useCallback(() => oldestUpdateOf(client, queryKeys), [client, queryKeys]);
  const subscribe = useCallback(
    (listener: () => void) => client.getQueryCache().subscribe(listener),
    [client],
  );
  const at = useSyncExternalStore(subscribe, read, read);
  if (at === null) return null;
  return <LastUpdatedView at={at} now={Date.now()} note={note} />;
};
