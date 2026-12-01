// Keeping the copy fresh (offline-mode design §3.6): run every registered prefetch, so the copy
// holds what the offline pages show even where the person did not open them that day (both
// attendance months, the balances, the catalog that labels them).
//
// Every fetch here is a request even when the cache holds fresh data (`fetchForCopy`), so each
// key's record is written again. The nine GETs are the ones the offline pages make when opened.
//
// IT ASKS FOR NOTHING WITHOUT A COPY. A phone that is not enrolled makes no new request: with no
// copy on the phone, a copy of another account's, an expired copy (its reads are rebuilt only once
// the flag is cleared, §3.8 step 3b), or offline use off for this account, nothing is fetched.
//
// ONE MOMENT. The prefetch reads the clock once as it starts (`startedAt`), and every read fetches
// the keys the allow-list claims at that moment (`OfflineRead.prefetch`'s `now`), never at the
// clock after its chunk has loaded.
//
// THE SWEEP. Once every prefetch has succeeded, the records the allow-list no longer claims (a
// month that has left the window) are deleted (`sweepRecords`), but only after what replaces them
// is written. At the end (`at`) the prefetch writes, itself, the record of each key that succeeded
// during the run and that the allow-list claims at `startedAt` or at `at` (`writeQueryRecordNow`),
// without waiting for the persister's 2 s, which a page closed, a session ended or a failed write
// would never reach; the persister writes the same data again when its debounce ends. Only once
// every one of those records is written does the sweep run, at that same moment. A key claimed at
// `startedAt` and no longer at `at` (the Cairo day turned after the months were worked out) is not
// written, so nothing is swept; a key claimed at `at` only (worked out from a clock read after the
// day turned) is written like any other, and is what replaces yesterday's month. So nothing is
// deleted this time when a prefetch fails, when a record is not written, or when the Cairo day
// turned during the prefetch before what replaces the month was written: the record it would have
// replaced stays, so the copy is never left without the current month, and the next prefetch that
// succeeds sweeps it.
//
// When it runs is `start.ts`'s (S3a.4): after each move to `signedIn` with a copy, and at most every
// `PREFETCH_EVERY_MS` while online and visible. Enrolment runs it once after writing the header.
import { type MeDto } from '@ecms/contracts';
import { type QueryClient, type QueryKey } from '@tanstack/react-query';
import { isAllowed, offlineReads } from './allow-list';
import { readHeader, type RecordKey } from './copy-store';
import { sweepRecords, writeQueryRecordNow } from './persist';

/** At most this often while online and visible (§3.6). */
export const PREFETCH_EVERY_MS = 15 * 60_000;

export interface PrefetchOutcome {
  /** False when nothing was asked for (see IT ASKS FOR NOTHING WITHOUT A COPY, above). */
  ran: boolean;
  /** The reads whose prefetch failed. */
  failed: string[];
  /** The records the sweep deleted. */
  deleted: RecordKey[];
}

export interface PrefetchOptions {
  /** The clock, read at the start and at the end (see ONE MOMENT), ms since the epoch. */
  now?: () => number;
  /** A record write that failed for another reason than a missing copy; nothing is swept then. */
  onError?: (error: unknown) => void;
}

const NOTHING: PrefetchOutcome = { ran: false, failed: [], deleted: [] };

/** Run every registered prefetch for `me`, write what it fetched, then sweep (see above). */
export const prefetchCopy = async (
  client: QueryClient,
  me: MeDto,
  options: PrefetchOptions = {},
): Promise<PrefetchOutcome> => {
  const now = options.now ?? Date.now;
  const onError = options.onError ?? (() => undefined);
  if (me.offlineEnabled !== true) return NOTHING;
  const header = await readHeader();
  if (header === null || header.userId !== me.id || header.expired) return NOTHING;

  // Every key that succeeded during the run, by hash; the allow-list is asked about each at the end
  // (see THE SWEEP).
  const startedAt = now();
  const fetched = new Map<string, QueryKey>();
  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success') return;
    fetched.set(event.query.queryHash, event.query.queryKey);
  });
  const reads = offlineReads();
  let results: PromiseSettledResult<void>[];
  try {
    results = await Promise.allSettled(
      reads.map(async (read) => {
        await read.prefetch(client, me, startedAt);
      }),
    );
  } finally {
    unsubscribe();
  }
  const failed = reads.filter((_, at) => results[at]?.status === 'rejected').map((read) => read.id);
  if (failed.length > 0) return { ran: true, failed, deleted: [] };

  // What the allow-list claims at either moment; one claimed at `startedAt` only is not written.
  const at = now();
  const claimed = [...fetched]
    .filter(([, key]) => isAllowed(key, me, startedAt) || isAllowed(key, me, at))
    .map(([queryHash]) => queryHash);
  const writes = await Promise.allSettled(
    claimed.map((queryHash) => writeQueryRecordNow(client, queryHash, me, at)),
  );
  for (const write of writes) if (write.status === 'rejected') onError(write.reason);
  const allWritten = writes.every((write) => write.status === 'fulfilled' && write.value);
  return { ran: true, failed, deleted: allWritten ? await sweepRecords(me, at) : [] };
};
