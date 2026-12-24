// IT › Fingerprint machines › Leavers check — how far each machine is, «Stop» and «Retry all failed».
//
// Everything here is read from the server: the removals are carried out there, a few people at a
// time on each machine, so a page that is closed, refreshed or opened by somebody else shows the
// same numbers.
import {
  IT_FP_REMOVALS_AT_ONCE,
  type ItFpMachineQueueDto,
  type ItFpRemovalsRetryDto,
  type ItFpRetrySkip,
  type Locale,
} from '@ecms/contracts';
import { Button } from '../../../shared/ui/Button';
import { Dialog } from '../../../shared/ui/Dialog';
import { formatDateTime, formatNumber } from '../../../shared/lib/format';
import { duration } from './fp-schedule';
import { Details, StateCell, branchText, twoLines } from './fp-leavers';

type T = (key: string, params?: Record<string, string | number>) => string;

/** One machine of the board. A machine whose failed ones are older than this run has no queue. */
export interface QueueCard {
  key: string;
  name: string;
  branch: string;
  queue: ItFpMachineQueueDto | null;
  /** The failed ones still on that machine's list, by id: what «Retry all failed» sends. */
  failed: string[];
}

/** The machines with something to say, the ones at work first. */
export const queueCards = (
  machines: readonly ItFpMachineQueueDto[],
  failed: ReadonlyMap<string, { name: string; branch: string; ids: string[] }>,
  locale: Locale,
): QueueCard[] => {
  const cards = machines.map(
    (q): QueueCard => ({
      key: q.machineKey,
      name: q.machineName,
      branch: branchText(q, locale),
      queue: q,
      failed: failed.get(q.machineKey)?.ids ?? [],
    }),
  );
  const seen = new Set(cards.map((c) => c.key));
  for (const [key, f] of failed) {
    if (!seen.has(key)) cards.push({ key, name: f.name, branch: f.branch, queue: null, failed: f.ids });
  }
  const working = (c: QueueCard): number => ((c.queue?.waiting ?? 0) + (c.queue?.inProgress ?? 0) > 0 ? 0 : 1);
  return cards.sort((a, b) => working(a) - working(b));
};

const Progress = ({ q, t, locale }: { q: ItFpMachineQueueDto; t: T; locale: Locale }): JSX.Element => {
  const n = (v: number) => formatNumber(v, locale);
  const over = q.removed + q.failed;
  const total = over + q.waiting + q.inProgress;
  const active = q.waiting + q.inProgress > 0;
  return (
    <>
      {/* Stopped before anybody was reached: there is nothing for a bar to measure. */}
      {total > 0 && (
      <span
        className="fpo-track block"
        role="progressbar"
        aria-label={t('it.fp.lv.q.bar', { machine: q.machineName })}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={over}
        aria-valuetext={t('it.fp.lv.ofPeople', { n: n(over), total: n(total) })}
      >
        <span className="fpo-fill block" {...(q.paused !== null && active ? { 'data-t': 'warn' } : {})} style={{ width: `${String((over / total) * 100)}%` }} />
      </span>
      )}
      <div className="lv-run-foot">
        <span className="lv-nums">
          {(
            [
              ['waiting', q.waiting],
              ['inProgress', q.inProgress],
              ['removed', q.removed],
              ['failed', q.failed],
            ] as const
          ).map(([key, value]) => (
            <span key={key} data-bad={key === 'failed' && value > 0}>
              {t(`it.fp.lv.q.${key}`)} <b>{n(value)}</b>
            </span>
          ))}
          {q.stopped > 0 && (
            <span>
              {t('it.fp.lv.q.stopped')} <b>{n(q.stopped)}</b>
            </span>
          )}
        </span>
        {!active ? (
          q.finishedAt !== null && <span className="lv-left">{t('it.fp.lv.q.finished', { at: formatDateTime(q.finishedAt, locale) })}</span>
        ) : q.paused === null ? (
          <span className="lv-left">
            {q.secondsLeft === null ? t('it.fp.lv.q.estimating') : t('it.fp.lv.q.left', { time: duration(q.secondsLeft, t, locale) })}
          </span>
        ) : null}
      </div>
      {active && q.paused !== null && (
        <StateCell lamp="warn" {...twoLines(t(`it.fp.lv.q.paused.${q.paused.reason}`))}>
          <Details text={q.paused.detail} t={t} />
        </StateCell>
      )}
    </>
  );
};

export const QueueBoard = ({
  cards,
  canManage,
  onStop,
  onRetry,
  t,
  locale,
}: {
  cards: QueueCard[];
  canManage: boolean;
  /** Every machine with people still waiting, or one of them. */
  onStop: (machines: ItFpMachineQueueDto[]) => void;
  onRetry: (card: QueueCard) => void;
  t: T;
  locale: Locale;
}): JSX.Element | null => {
  const n = (v: number) => formatNumber(v, locale);
  if (cards.length === 0) return null;
  const waiting = cards.flatMap((c) => (c.queue !== null && c.queue.waiting > 0 ? [c.queue] : []));
  return (
    <section aria-label={t('it.fp.lv.q.title')} className="border-b border-[color:var(--ln)]">
      <div className="flex min-h-[52px] flex-wrap items-center gap-3 px-5 py-2.5">
        <h3 className="fpo-h2">{t('it.fp.lv.q.title')}</h3>
        {canManage && waiting.length > 1 && (
          <Button variant="secondary" size="sm" className="ms-auto" onClick={() => onStop(waiting)}>
            {t('it.fp.lv.q.stopAll')}
          </Button>
        )}
      </div>
      <ul className="lv-runs">
        {cards.map((c) => (
          <li key={c.key} className="lv-run">
            <div className="lv-run-head">
              <span className="min-w-0 flex-[1_1_15rem]">
                <span className="lv-who block truncate">{c.name}</span>
                <span className="lv-2">
                  {[
                    c.branch,
                    c.queue === null ? null : t('it.fp.lv.q.atOnce', { n: n(c.queue.atOnce) }),
                    // An older branch program is given fewer at once. Updating it is what makes it faster.
                    c.queue === null || c.queue.atOnce >= IT_FP_REMOVALS_AT_ONCE
                      ? null
                      : t('it.fp.lv.q.oldServer', { version: c.queue.serverVersion ?? '—' }),
                  ]
                    .filter((x) => x !== null)
                    .join(' · ')}
                </span>
              </span>
              {canManage && c.failed.length > 0 && (
                <Button
                  variant="secondary"
                  size="sm"
                  aria-label={`${t('it.fp.lv.retryAll', { n: n(c.failed.length) })}: ${c.name}`}
                  onClick={() => onRetry(c)}
                >
                  {t('it.fp.lv.retryAll', { n: n(c.failed.length) })}
                </Button>
              )}
              {canManage && c.queue !== null && c.queue.waiting > 0 && (
                <Button
                  variant="secondary"
                  size="sm"
                  aria-label={`${t('it.fp.lv.q.stop')}: ${c.name}`}
                  onClick={() => onStop(c.queue === null ? [] : [c.queue])}
                >
                  {t('it.fp.lv.q.stop')}
                </Button>
              )}
            </div>
            {c.queue !== null && <Progress q={c.queue} t={t} locale={locale} />}
            {c.failed.length > (c.queue?.failed ?? 0) && (
              <p className="lv-2">{t('it.fp.lv.q.oldFailed', { n: n(c.failed.length - (c.queue?.failed ?? 0)) })}</p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
};

/** «Stop»: who stays, who finishes, before it is pressed. */
export const StopDialog = ({
  machines,
  onClose,
  onConfirm,
  busy,
  t,
  locale,
}: {
  machines: ItFpMachineQueueDto[] | null;
  onClose: () => void;
  onConfirm: () => void;
  busy: boolean;
  t: T;
  locale: Locale;
}): JSX.Element => {
  const sum = (of: 'waiting' | 'inProgress'): string => formatNumber((machines ?? []).reduce((a, m) => a + m[of], 0), locale);
  return (
    <Dialog
      open={machines !== null}
      onClose={onClose}
      title={t('it.fp.lv.stop.title')}
      description={(machines ?? []).map((m) => m.machineName).join(' · ')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button loading={busy} onClick={onConfirm}>
            {t('it.fp.lv.q.stop')}
          </Button>
        </>
      }
    >
      <div className="space-y-2 text-sm text-slate-700 dark:text-slate-200">
        <p>{t('it.fp.lv.stop.waiting', { n: sum('waiting') })}</p>
        <p>{t('it.fp.lv.stop.inProgress', { n: sum('inProgress') })}</p>
      </div>
    </Dialog>
  );
};

const SKIP_IS_BLOCKER: ReadonlySet<ItFpRetrySkip> = new Set(['admin', 'employedNow', 'liveRecord', 'recentScan', 'machineOff', 'neverSynced']);
/** Why one of them is left as it is: the row's own words where a rule holds it. */
const skipText = (reason: ItFpRetrySkip, t: T): string =>
  SKIP_IS_BLOCKER.has(reason) ? twoLines(t(`it.fp.lv.block.${reason}`)).text : t(`it.fp.lv.retryAll.${reason}`);

export interface RetryAsk {
  /** The machine it is for, or null for the rows on screen. */
  name: string | null;
  total: number;
  /** Null while the server is still working it out. */
  answer: ItFpRemovalsRetryDto | null;
  error: string | null;
}

/** «Retry all failed»: how many will really go, and why the others will not, before anything starts. */
export const RetryDialog = ({
  ask,
  onClose,
  onConfirm,
  busy,
  t,
  locale,
}: {
  ask: RetryAsk | null;
  onClose: () => void;
  onConfirm: (ids: string[]) => void;
  busy: boolean;
  t: T;
  locale: Locale;
}): JSX.Element => {
  const n = (v: number) => formatNumber(v, locale);
  const answer = ask?.answer ?? null;
  const go = answer?.ids.length ?? 0;
  return (
    <Dialog
      open={ask !== null}
      onClose={onClose}
      title={t('it.fp.lv.retryAll.title')}
      description={ask?.name ?? t('it.fp.lv.retryAll.shown')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button loading={busy || (ask !== null && answer === null && ask.error === null)} disabled={go === 0} onClick={() => onConfirm(answer?.ids ?? [])}>
            {answer === null ? t('it.fp.lv.retry') : t('it.fp.lv.retryAll.go', { n: n(go) })}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-slate-700 dark:text-slate-200" aria-live="polite">
        {ask === null ? null : ask.error !== null ? (
          <p className="fp-box rounded-lg px-3 py-2" data-t="bad">
            {ask.error}
          </p>
        ) : answer === null ? (
          <p>{t('it.fp.lv.retryAll.checking')}</p>
        ) : (
          <>
            <p>{go === 0 ? t('it.fp.lv.retryAll.none') : t('it.fp.lv.retryAll.body', { n: n(go), total: n(ask.total) })}</p>
            {answer.skipped.length > 0 && (
              <div>
                <p className="font-semibold">{t('it.fp.lv.retryAll.left')}</p>
                <ul className="mt-1 space-y-1">
                  {answer.skipped.map((s) => (
                    <li key={s.reason}>
                      {skipText(s.reason, t)} ({n(s.count)})
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
};
