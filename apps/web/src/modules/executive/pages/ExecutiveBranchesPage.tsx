// «الفروع» — one branch at a time against the company's average, and all of them together below
// (docs/12-planning/executive-module-design.md §4).
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  EXECUTIVE_MATRIX_FIGURES,
  EXECUTIVE_PERIOD_DAYS,
  companyFigure,
  executiveAlerts,
  figureLevel,
  figureRate,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { formatPercent, localized } from '../../../shared/lib/format';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { useExecutiveFigures } from '../api/executive-queries';
import { AlertList } from '../components/AlertList';
import { AsOf } from '../components/AsOf';
import { BranchBars, type BarRow } from '../components/BranchBars';
import { CompanyMatrix } from '../components/CompanyMatrix';
import { ExecutiveTabs } from '../components/ExecutiveTabs';
import { FigureTile } from '../components/FigureTile';
import { FollowUpDialog, type FollowUpDraft } from '../components/FollowUpDialog';
import { PeriodSwitch } from '../components/PeriodSwitch';
import { branchNamer, countedWith, filedUnder, valueIn } from '../lib/figure-view';
import { patched, readPeriod } from '../lib/url-params';

/** The branch being read: whoever follows one branch follows it tomorrow too. */
const REMEMBERED_FILTERS = ['branch'] as const;

/** The four that are a share, so that a branch can be put against the company. */
const COMPARED = EXECUTIVE_MATRIX_FIGURES.filter((key) => companyFigure(key).unit === 'rate');

export const ExecutiveBranchesPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);
  const period = readPeriod(sp.get('period'));
  const patch = (next: Record<string, string>): void => setSp(patched(sp, next), { replace: true });

  const [draft, setDraft] = useState<FollowUpDraft | null>(null);
  const figures = useExecutiveFigures({ period });
  const dto = figures.data;
  // The period before stays on the screen while the next is on its way, under its own name.
  const shownPeriod = dto?.period ?? period;
  const asked = sp.get('branch') ?? '';
  const branch = dto?.branches.find((b) => b.id === asked) ?? dto?.branches[0];

  const nameOf = branchNamer(dto, locale);
  // Every compared figure keeps its line: one that has no share here says why.
  const bars: BarRow[] =
    dto === undefined || branch === undefined
      ? []
      : dto.figures
          .filter((figure) => COMPARED.some((key) => key === figure.key))
          .map((figure): BarRow => {
            const bar = { key: figure.key, label: t(`executive.figure.${figure.key}`) };
            const without = (text: string): BarRow => ({ ...bar, width: null, text, level: null });
            if (figure.state !== 'ready') return without(t(`executive.figure.${figure.state}`));
            const into = filedUnder(figure, branch.id);
            if (into !== null) return without(countedWith(t, nameOf(into)));
            const own = valueIn(figure, branch.id);
            const rate = own === null ? null : figureRate(own);
            if (own === null || rate === null) return without(t('executive.figure.nothingDue'));
            const average = figureRate(figure.total);
            return {
              ...bar,
              width: rate,
              text: formatPercent(rate, locale),
              level: figureLevel(figure.key, own, dto.runningHour),
              marker: average,
              markerText: t('executive.bars.average', { value: formatPercent(average, locale) }),
            };
          });
  const alerts =
    dto === undefined || branch === undefined
      ? []
      : executiveAlerts(dto).filter((alert) => alert.branchId === branch.id);
  const name = branch === undefined ? '…' : localized(branch.name, locale);

  return (
    <PageContainer>
      <PageHeader
        title={t('executive.nav.branches')}
        figures={<AsOf dto={dto} />}
        actions={
          <PeriodSwitch
            value={period}
            onChange={(next) => patch({ period: next === 'day' ? '' : next })}
          />
        }
      />
      {figures.isError && dto === undefined ? (
        <ErrorState error={figures.error} onRetry={() => void figures.refetch()} />
      ) : (
        <div className="space-y-6" aria-busy={figures.isFetching}>
          {dto === undefined ? (
            <Skeleton className="h-10 w-full" />
          ) : (
            <ExecutiveTabs
              label={t('executive.nav.branches')}
              tabs={dto.branches.map((b) => ({ key: b.id, label: localized(b.name, locale) }))}
              value={branch?.id ?? ''}
              onChange={(id) => patch({ branch: id })}
            />
          )}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {COMPARED.map((key) => (
              <FigureTile
                key={key}
                figureKey={key}
                dto={dto}
                branchId={branch?.id ?? ''}
                failed={false}
              />
            ))}
          </div>
          <div className="grid gap-6 xl:grid-cols-2">
            <Card>
              <CardHeader title={t('executive.bars.againstAverage', { name })} />
              <CardBody>
                {dto === undefined ? (
                  <Skeleton className="h-40 w-full" />
                ) : (
                  <BranchBars rows={bars} markerLabel={t('executive.bars.averageLegend')} />
                )}
              </CardBody>
            </Card>
            <Card>
              <CardHeader title={t('executive.alerts.in', { name })} />
              <CardBody>
                {dto === undefined ? (
                  <Skeleton className="h-40 w-full" />
                ) : (
                  <AlertList dto={dto} alerts={alerts} onFollow={setDraft} namesBranch={false} />
                )}
              </CardBody>
            </Card>
          </div>
          <CompanyMatrix
            title={t(`executive.matrix.title.${shownPeriod}`, {
              days: EXECUTIVE_PERIOD_DAYS[shownPeriod],
            })}
            dto={dto}
            figureKeys={EXECUTIVE_MATRIX_FIGURES}
            onOpenBranch={(id) => patch({ branch: id })}
          />
        </div>
      )}
      <FollowUpDialog draft={draft} onClose={() => setDraft(null)} />
    </PageContainer>
  );
};
