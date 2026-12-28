// «التوظيف»: who waits at each stage of hiring and for how long, and who was hired this month at the
// end of it. A stage somebody has waited in too long is amber: that is where people are held up.
import { Link } from 'react-router-dom';
import { type HrDashboardStageDto } from '@ecms/contracts';
import { cn } from '../../../../shared/lib/cn';
import { ChevronEndIcon } from '../../../../shared/ui/icons';
import { STAGE_SLOW_DAYS, daysSince, stageLink } from '../lib/hr-dashboard';
import { useWords } from './words';

/** One row from where it holds their names in full, with an arrow between each two; more of them wrap. */
const ONE_ROW: Record<number, { row: string; arrow: string }> = {
  5: { row: 'xl:grid-cols-5', arrow: 'xl:block' },
  6: { row: 'xl:grid-cols-6', arrow: 'xl:block' },
  7: { row: 'xl:grid-cols-4 min-[1400px]:grid-cols-7', arrow: 'min-[1400px]:block' },
  8: { row: 'xl:grid-cols-4 min-[1400px]:grid-cols-8', arrow: 'min-[1400px]:block' },
};

const BOX =
  'block h-full rounded-lg border p-4 transition-colors hover:border-brand-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600/40 dark:hover:border-brand-700';

export const RecruitmentStages = ({
  stages,
  hired,
}: {
  stages: readonly HrDashboardStageDto[];
  /** This month's hires and their list; absent where it is not the stages' own scope. */
  hired: { count: number; to: string } | undefined;
}): JSX.Element => {
  const { t, n, name, oldest } = useWords();
  const boxes = stages.length + (hired === undefined ? 0 : 1);
  const oneRow = ONE_ROW[boxes];
  const label = ({ name: own, kind }: HrDashboardStageDto): string =>
    own === null ? t(`hrDashboard.stage.${kind}`) : name(own);
  return (
    <ol
      className={cn(
        'grid gap-3 max-sm:grid-cols-2 sm:grid-cols-3',
        oneRow?.row ?? 'xl:grid-cols-5',
      )}
    >
      {stages.map((stage, index) => {
        const slow =
          stage.oldestAt !== null && daysSince(stage.oldestAt, new Date()) > STAGE_SLOW_DAYS;
        return (
          <li key={stage.key} className="relative" data-stage={stage.key}>
            <Link
              to={stageLink(stage)}
              className={cn(
                BOX,
                slow
                  ? 'border-amber-300 bg-amber-50 dark:border-amber-500/40 dark:bg-amber-500/10'
                  : 'border-slate-200 dark:border-slate-800',
              )}
            >
              <span
                className="block truncate text-sm text-slate-600 dark:text-slate-300"
                title={label(stage)}
              >
                {label(stage)}
              </span>
              <span className="mt-1 block text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {n(stage.count)}
              </span>
              <span
                className={cn(
                  'mt-1 block text-xs',
                  slow
                    ? 'font-medium text-amber-800 dark:text-amber-300'
                    : 'text-slate-500 dark:text-slate-400',
                )}
              >
                {stage.oldestAt === null ? t('hrDashboard.stage.nobody') : oldest(stage.oldestAt)}
              </span>
            </Link>
            {oneRow !== undefined && index < boxes - 1 && (
              <ChevronEndIcon
                className={cn(
                  'absolute -end-[13px] top-1/2 z-10 hidden h-3.5 w-3.5 -translate-y-1/2 text-slate-400',
                  oneRow.arrow,
                )}
              />
            )}
          </li>
        );
      })}
      {hired !== undefined && (
        <li data-stage="hired">
          <Link
            to={hired.to}
            className={cn(
              BOX,
              'border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/40',
            )}
          >
            <span
              className="block truncate text-sm text-slate-600 dark:text-slate-300"
              title={t('hrDashboard.stage.hired')}
            >
              {t('hrDashboard.stage.hired')}
            </span>
            <span className="mt-1 block text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
              {n(hired.count)}
            </span>
            <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">
              {t('hrDashboard.stage.hiredHint')}
            </span>
          </Link>
        </li>
      )}
    </ol>
  );
};
