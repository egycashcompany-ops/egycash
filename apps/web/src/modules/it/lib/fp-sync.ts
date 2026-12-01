// «مزامنة» on IT › Fingerprint machines, pressed once. Every sync makes the machine's branch server
// read the whole machine (about a minute for 68k records), so the button stays off from the press
// until that sync has ended, and the bar under it shows where the sync is — the stage the branch
// server reports, never a made-up percentage (it reports none). The API folds a second press into
// the open sync and refuses one right after a sync ended (`IT_FP_COOLDOWN`, 429); this is the
// screen's half of the same rule. React-free, so the rules are tested on their own.
import {
  ErrorCodes,
  type ItFpMachineDto,
  type ItFpSyncRequestDto,
  type Locale,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { formatNumber } from '../../../shared/lib/format';

type T = (key: string, params?: Record<string, string | number>) => string;

const OPEN: readonly string[] = ['waiting', 'sent', 'queued', 'running'];

/** waiting = still with ECMS or queued on the branch server; running = it is reading the machine. */
export type SyncStage = 'waiting' | 'running' | 'done' | 'failed';

export const syncOpen = (r: ItFpSyncRequestDto | null | undefined): r is ItFpSyncRequestDto =>
  r != null && OPEN.includes(r.status);

export const syncStage = (r: ItFpSyncRequestDto): SyncStage =>
  r.status === 'running'
    ? 'running'
    : OPEN.includes(r.status)
      ? 'waiting'
      : r.status === 'succeeded'
        ? 'done'
        : 'failed';

/**
 * The sync button is off while a press is on its way, while anything is still open on the machine
 * (`busy`), and while its sync is open — also after a page refresh, which reads both from the API.
 */
export const syncBlocked = (
  m: Pick<ItFpMachineDto, 'busy' | 'syncRequest'>,
  pressing: boolean,
): boolean => pressing || m.busy > 0 || syncOpen(m.syncRequest);

/**
 * Of two readings of the same machine's sync (the network's, refreshed every few seconds, and the
 * one followed every two), the later: a newer press first, then the further-along of the same one.
 */
export const laterSync = (
  a: ItFpSyncRequestDto | null | undefined,
  b: ItFpSyncRequestDto | null | undefined,
): ItFpSyncRequestDto | null => {
  if (a == null) return b ?? null;
  if (b == null) return a;
  if (a.id !== b.id) return Date.parse(b.createdAt) > Date.parse(a.createdAt) ? b : a;
  const rank = (r: ItFpSyncRequestDto) =>
    OPEN.includes(r.status) ? OPEN.indexOf(r.status) : OPEN.length;
  return rank(b) > rank(a) ? b : a;
};

/** How long an ended sync stays under its button («Synced 14:05»), after which the line above says it. */
export const SYNC_SHOWN_MS = 2 * 60_000;

export const syncShown = (
  r: ItFpSyncRequestDto | null | undefined,
  now: number,
): r is ItFpSyncRequestDto => {
  if (r == null) return false;
  return (
    OPEN.includes(r.status) ||
    (r.finishedAt !== null && now - Date.parse(r.finishedAt) < SYNC_SHOWN_MS)
  );
};

const clock = (iso: string, locale: Locale): string =>
  new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));

/** The words under the bar: the stage, «Synced HH:MM», or the branch server's own message. */
export const syncLine = (r: ItFpSyncRequestDto, t: T, locale: Locale): string => {
  const stage = syncStage(r);
  if (stage === 'waiting') return t('it.fp.syncing.waiting');
  if (stage === 'running') return t('it.fp.syncing.running');
  if (stage === 'done')
    return t('it.fp.syncing.done', { time: clock(r.finishedAt ?? r.createdAt, locale) });
  // The branch server's words are its own language (English): isolated, so an Arabic line keeps
  // their order and punctuation where they belong (U+2068 … U+2069).
  const message = r.message?.trim();
  return message
    ? t('it.fp.syncing.failed', { message: `\u2068${message}\u2069` })
    : t('it.fp.syncing.failedPlain', { status: t(`it.fp.status.${r.status}`) });
};

/** «in 25 seconds», with the plural each language says it in. */
const waitFor = (seconds: number, t: T, locale: Locale): string => {
  const form = new Intl.PluralRules(locale === 'ar' ? 'ar' : 'en').select(seconds);
  return t(`it.fp.cooldown.wait.${form}`, { n: formatNumber(seconds, locale) });
};

/**
 * The API's «not yet» after a sync (or a clock set) that just ended, in the reader's language with
 * the seconds left; null for any other failure, which keeps its own words.
 */
export const cooldownText = (e: unknown, t: T, locale: Locale): string | null => {
  if (!(e instanceof ApiError) || e.code !== ErrorCodes.IT_FP_COOLDOWN) return null;
  const detail = e.details?.[0];
  const seconds = Number(detail?.message);
  if (detail === undefined || !Number.isFinite(seconds) || seconds < 1) return null;
  const kind = detail.field === 'set_time' ? 'set_time' : 'sync';
  const outcome = detail.code === 'failed' ? 'failed' : 'succeeded';
  return t(`it.fp.cooldown.${kind}.${outcome}`, { wait: waitFor(Math.ceil(seconds), t, locale) });
};
