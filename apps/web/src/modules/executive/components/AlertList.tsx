// What is past its limit, worst first — `executiveAlerts`' answer, a line each. An alert is never
// ticked off: it goes when its figure does. What can be done about it is to have somebody follow it.
import { type ExecutiveAlert, type ExecutiveFiguresDto, type Locale } from '@ecms/contracts';
import { Link } from 'react-router-dom';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { useAppSelector } from '../../../store';
import { Badge } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { cn } from '../../../shared/lib/cn';
import { alertText, branchNamer } from '../lib/figure-view';
import { allJudged, unreadLimits } from '../lib/judged';
import { type FollowUpDraft } from './FollowUpDialog';
import { LevelIcon } from './LevelMark';

export const AlertList = ({
  dto,
  alerts,
  onFollow,
  namesBranch = true,
}: {
  dto: Pick<ExecutiveFiguresDto, 'branches' | 'figures' | 'runningHour'>;
  alerts: readonly ExecutiveAlert[];
  onFollow: (draft: FollowUpDraft) => void;
  /** False on a branch's own page, which already says whose alerts these are. */
  namesBranch?: boolean;
}): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const nameOf = branchNamer(dto, locale);
  const missing = unreadLimits(dto);
  const unread = missing.length > 0 && (
    <p role="status" className="mb-3 text-sm text-slate-500 dark:text-slate-400">
      {t('executive.alerts.unread', {
        names: missing
          .map((key) => t(`executive.figure.${key}`))
          .join(t('common.validation.separator')),
      })}
    </p>
  );
  if (alerts.length === 0) {
    return (
      <>
        {unread}
        <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
          {t(allJudged(dto) ? 'executive.alerts.none' : 'executive.alerts.noneSoFar')}
        </p>
      </>
    );
  }
  return (
    <>
      {unread}
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {alerts.map((alert) => {
          const full = alertText(t, locale, alert, nameOf(alert.branchId));
          return (
            <li
              key={`${alert.figure}:${alert.branchId ?? ''}`}
              data-alert={alert.figure}
              className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0"
            >
              <LevelIcon
                level={alert.level}
                className={cn(
                  'h-5 w-5 shrink-0',
                  alert.level === 'critical'
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-amber-600 dark:text-amber-400',
                )}
              />
              <div className="min-w-0 flex-1 basis-48">
                <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                  {namesBranch ? full : alertText(t, locale, alert, null)}
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {t(`executive.level.${alert.level}`)}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2 ps-8 sm:ps-0">
                {namesBranch && alert.branchId !== null && (
                  <Link
                    to={`/executive/branches?branch=${alert.branchId}`}
                    aria-label={`${t('executive.alerts.openBranch')}: ${nameOf(alert.branchId) ?? ''}`}
                    className="text-sm font-medium text-brand-700 hover:underline dark:text-brand-300"
                  >
                    {t('executive.alerts.openBranch')}
                  </Link>
                )}
                {alert.followed ? (
                  <Badge tone="info">{t('executive.alerts.followed')}</Badge>
                ) : (
                  can('executiveDiary.create') && (
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={`${t('executive.alerts.follow')}: ${full}`}
                      onClick={() =>
                        onFollow({
                          followUp: null,
                          title: full,
                          source: { figure: alert.figure, branchId: alert.branchId },
                        })
                      }
                    >
                      {t('executive.alerts.follow')}
                    </Button>
                  )
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
};
