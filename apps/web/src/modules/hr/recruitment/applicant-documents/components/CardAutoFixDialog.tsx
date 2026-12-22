// «Fix every ID card photo»: one run over every National-ID card photo already on applicants'
// files, each found by its print, cut out whole and stood upright (new cards are fixed by
// themselves when they are filed; this is for the ones filed before).
//
// The run is the SERVER's: it goes on with this window closed, and it is picked up again after a
// restart. The window only shows it — polled every few seconds while it runs — and starts or stops it.
// Behind its own key (`applicantDocument.fixAllCards`): fixing one card is a reviewer's act,
// changing everybody's at once is not.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type CardAutoFixRunDto } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { Can } from '../../../../../platform/rbac/Can';
import { Button } from '../../../../../shared/ui/Button';
import { Dialog } from '../../../../../shared/ui/Dialog';
import { Spinner } from '../../../../../shared/ui/Spinner';
import { toast } from '../../../../../shared/ui/toast/toast-store';
import { WandIcon } from '../../../../../shared/ui/icons';
import { formatDateTime } from '../../../../../shared/lib/format';
import {
  cardAutoFixOverview,
  startCardAutoFixRun,
  stopCardAutoFixRun,
} from '../api/applicant-document-api';

const OVERVIEW_KEY = ['hr', 'cardAutoFix'] as const;
/** How often a running run is looked at: often enough to see it move, rarely enough to cost nothing. */
const POLL_MS = 3_000;

const COUNTS = ['fixed', 'alreadyFine', 'alreadyDone', 'notFound', 'failed', 'notWhole'] as const;

const RunProgress = ({ run }: { run: CardAutoFixRunDto }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  // Cards filed while it runs can take it past the count it started with.
  const total = Math.max(run.total, run.checked);
  const percent = total === 0 ? 100 : Math.min(100, Math.round((run.checked / total) * 100));
  const tone =
    run.status === 'running'
      ? 'bg-brand-600'
      : run.status === 'done'
        ? 'bg-emerald-500'
        : 'bg-amber-500';
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-sm">
        <span className="flex items-center gap-2 font-medium text-slate-800 dark:text-slate-100">
          {run.status === 'running' && <Spinner />}
          {t(`hr.applicantDocuments.cardFix.status.${run.status}`)}
        </span>
        <span className="text-slate-500">
          {t('hr.applicantDocuments.cardFix.progress', { checked: run.checked, total })}
        </span>
      </div>
      <div
        className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <div
          className={`h-full rounded-full transition-all ${tone}`}
          style={{ width: `${percent}%` }}
        />
      </div>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {COUNTS.map((name) => (
          <div
            key={name}
            className={`rounded-lg px-3 py-2 ${
              name === 'notWhole' && run.notWhole > 0
                ? 'bg-amber-50 dark:bg-amber-950/40'
                : 'bg-slate-50 dark:bg-slate-800/60'
            }`}
          >
            <dt className="text-xs text-slate-500">
              {t(`hr.applicantDocuments.cardFix.count.${name}`)}
            </dt>
            <dd className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              {run[name]}
            </dd>
          </div>
        ))}
      </dl>
      {run.status === 'stopped' && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          {run.stopReason === 'readerNotSetUp'
            ? t('hr.applicantDocuments.cardFix.readerNotSetUp')
            : run.stopReason === 'readerDown'
              ? t('hr.applicantDocuments.cardFix.readerDown')
              : t('hr.applicantDocuments.cardFix.stoppedByUser')}
        </p>
      )}
      {run.status === 'running' && (
        <p className="text-xs text-slate-500">{t('hr.applicantDocuments.cardFix.background')}</p>
      )}
      {run.startedByName !== null && (
        <p className="text-xs text-slate-400">
          {t('hr.applicantDocuments.cardFix.startedBy', {
            name: run.startedByName,
            at: formatDateTime(run.startedAt, locale),
          })}
        </p>
      )}
    </div>
  );
};

export const CardAutoFixDialog = ({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<'start' | 'stop' | null>(null);
  const overview = useQuery({
    queryKey: OVERVIEW_KEY,
    queryFn: cardAutoFixOverview,
    enabled: open,
    refetchInterval: (query) => (query.state.data?.lastRun?.status === 'running' ? POLL_MS : false),
  });
  const data = overview.data;
  const run = data?.lastRun ?? null;

  const act = async (what: 'start' | 'stop'): Promise<void> => {
    setBusy(what);
    try {
      if (what === 'start') await startCardAutoFixRun();
      else await stopCardAutoFixRun();
      await qc.invalidateQueries({ queryKey: OVERVIEW_KEY });
    } catch {
      toast.error(t('hr.applicantDocuments.cardFix.startFailed'));
    } finally {
      setBusy(null);
    }
  };

  const startLabel =
    run === null
      ? t('hr.applicantDocuments.cardFix.start')
      : run.status === 'stopped'
        ? t('hr.applicantDocuments.cardFix.resume')
        : t('hr.applicantDocuments.cardFix.runAgain');

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={t('hr.applicantDocuments.cardFix.title')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.close')}
          </Button>
          {run !== null && run.status === 'running' ? (
            <Button variant="danger" loading={busy === 'stop'} onClick={() => void act('stop')}>
              {t('hr.applicantDocuments.cardFix.stop')}
            </Button>
          ) : (
            <Button
              loading={busy === 'start'}
              disabled={data === undefined || !data.available}
              onClick={() => void act('start')}
            >
              {startLabel}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {t('hr.applicantDocuments.cardFix.intro')}
        </p>
        {overview.isPending ? (
          <Spinner />
        ) : data === undefined ? null : (
          <>
            <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
              {t('hr.applicantDocuments.cardFix.cardImages', { n: data.cardImages })}
            </p>
            {!data.available && (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                {t('hr.applicantDocuments.cardFix.unavailable')}
              </p>
            )}
            {run !== null && <RunProgress run={run} />}
          </>
        )}
      </div>
    </Dialog>
  );
};

/** The page's «fix ID card photos» button, for whoever holds the key. */
export const CardAutoFixButton = (): JSX.Element => {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <Can permission="applicantDocument.fixAllCards">
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <WandIcon className="h-4 w-4" />
        {t('hr.applicantDocuments.cardFix.open')}
      </Button>
      <CardAutoFixDialog open={open} onClose={() => setOpen(false)} />
    </Can>
  );
};
