// «نظرة عامة» — the whole company on one screen (docs/12-planning/executive-module-design.md §4).
//
// ONE READ. The figures come from the server as the whole company with a row per branch, so the
// branch filter only chooses which of them to show; the department and the period ask again.
//
// WHAT IS WORST IS SAID FIRST: under the tiles stand the branches with only the problems coloured,
// and beside the chart the three things that cannot wait — with the oldest request awaiting a
// decision among them, because a request is held up by a person and not by a figure.
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  COMPANY_DEPARTMENTS,
  EXECUTIVE_CHART_DAYS,
  EXECUTIVE_HEADLINE_FIGURES,
  EXECUTIVE_MATRIX_FIGURES,
  EXECUTIVE_PERIOD_DAYS,
  companyFigure,
  companyFiguresOf,
  executiveAlerts,
  type CompanyFigureKey,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { useAppSelector } from '../../../store';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { Select } from '../../../shared/ui/form';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { formatNumber, localized } from '../../../shared/lib/format';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import {
  useExecutiveDecisions,
  useExecutiveFigures,
  useShipmentTrend,
} from '../api/executive-queries';
import { AlertList } from '../components/AlertList';
import { AsOf } from '../components/AsOf';
import { CompanyMatrix } from '../components/CompanyMatrix';
import { FigureTile } from '../components/FigureTile';
import { FollowUpDialog, type FollowUpDraft } from '../components/FollowUpDialog';
import { PeriodSwitch } from '../components/PeriodSwitch';
import { ShipmentTrendChart } from '../components/ShipmentTrendChart';
import { UnreadRequests } from '../components/UnreadRequests';
import { decisionTitle, waitedFor } from '../lib/decision-view';
import { branchNamer } from '../lib/figure-view';
import { answerFor } from '../lib/judged';
import { patched, readPeriod } from '../lib/url-params';

/** The branch and the department; the period opens on «اليوم» every time. */
const REMEMBERED_FILTERS = ['branch', 'department'] as const;

/** «أهم ما يحتاج إلى متابعة» is three lines: the rest are one link away. */
const URGENT = 3;

export const ExecutiveOverviewPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);
  const period = readPeriod(sp.get('period'));
  const askedBranch = sp.get('branch') ?? '';
  const department = COMPANY_DEPARTMENTS.find((d) => d === sp.get('department'));
  const patch = (next: Record<string, string>): void => setSp(patched(sp, next), { replace: true });

  const [draft, setDraft] = useState<FollowUpDraft | null>(null);
  const figures = useExecutiveFigures({
    period,
    ...(department === undefined ? {} : { department }),
  });
  // A branch closed since it was last picked is not in the answer: the whole company is shown.
  const branchId =
    figures.data?.branches.some((branch) => branch.id === askedBranch) === false ? '' : askedBranch;
  const showsShipments = department === undefined || department === 'operations';
  const trend = useShipmentTrend(showsShipments);
  const seesDecisions = can('executiveDecision.view');
  const decisions = useExecutiveDecisions({ page: 1, pageSize: 1 }, seesDecisions);

  // The department before stays on hand while the next is on its way: only the asked one is drawn.
  const dto = answerFor(figures.data, department);
  const failed = figures.isError && dto === undefined;
  // The period before stays too, under its own name.
  const shownPeriod = dto?.period ?? period;
  const tiles: readonly CompanyFigureKey[] =
    department === undefined ? EXECUTIVE_HEADLINE_FIGURES : companyFiguresOf(department);
  const matrix = (
    department === undefined ? EXECUTIVE_MATRIX_FIGURES : companyFiguresOf(department)
  ).filter((key) => companyFigure(key).byBranch);

  const alerts =
    dto === undefined
      ? []
      : executiveAlerts(dto).filter((alert) => branchId === '' || alert.branchId === branchId);
  // The requests are the whole company's: they stand here while the card is about all of it.
  const isWhole = branchId === '' && department === undefined;
  const oldest = isWhole ? decisions.data?.data[0] : undefined;
  const shown = alerts.slice(0, oldest === undefined ? URGENT : URGENT - 1);
  const unread =
    seesDecisions &&
    isWhole &&
    ((decisions.isError && decisions.data === undefined) ||
      (decisions.data?.meta?.unavailable ?? []).length > 0);
  // «عرض الكل» opens today's list for the whole company: it is counted only while this card shows
  // the same.
  const total = decisions.data?.meta?.totalItems;
  const all =
    isWhole && period === 'day' && dto !== undefined && total !== undefined && !unread
      ? t('executive.tab.counted', {
          label: t('executive.urgent.all'),
          count: formatNumber(alerts.length + total, locale),
        })
      : t('executive.urgent.all');

  return (
    <PageContainer>
      <PageHeader
        title={t('executive.nav.overview')}
        figures={<AsOf dto={dto} />}
        actions={
          <>
            <PeriodSwitch
              value={period}
              onChange={(next) => patch({ period: next === 'day' ? '' : next })}
            />
            <div className="w-44">
              <Select
                aria-label={t('executive.filter.branch')}
                value={branchId}
                onChange={(e) => patch({ branch: e.target.value })}
              >
                <option value="">{t('executive.filter.allBranches')}</option>
                {(figures.data?.branches ?? []).map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {localized(branch.name, locale)}
                  </option>
                ))}
              </Select>
            </div>
            <div className="w-44">
              <Select
                aria-label={t('executive.filter.department')}
                value={department ?? ''}
                onChange={(e) => patch({ department: e.target.value })}
              >
                <option value="">{t('executive.filter.allDepartments')}</option>
                {COMPANY_DEPARTMENTS.map((key) => (
                  <option key={key} value={key}>
                    {t(`executive.department.${key}`)}
                  </option>
                ))}
              </Select>
            </div>
          </>
        }
      />

      <div className="space-y-6" aria-busy={figures.isFetching}>
        {failed && <ErrorState error={figures.error} onRetry={() => void figures.refetch()} />}

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-headline="">
          {tiles.map((key) => (
            <FigureTile key={key} figureKey={key} dto={dto} branchId={branchId} failed={failed} />
          ))}
        </div>

        {matrix.length > 0 && !failed && (
          <CompanyMatrix
            title={t(`executive.matrix.title.${shownPeriod}`, {
              days: EXECUTIVE_PERIOD_DAYS[shownPeriod],
            })}
            dto={dto}
            figureKeys={matrix}
            branchId={branchId}
            onOpenBranch={(id) => void navigate(`/executive/branches?branch=${id}`)}
          />
        )}

        <div className="grid gap-6 xl:grid-cols-2">
          <Card>
            <CardHeader
              title={t('executive.urgent.title')}
              actions={
                <Link
                  to={seesDecisions ? '/executive/decisions' : '/executive/branches'}
                  className="text-sm font-medium text-brand-700 hover:underline dark:text-brand-300"
                >
                  {all}
                </Link>
              }
            />
            <CardBody>
              {unread && <UnreadRequests />}
              {oldest !== undefined && (
                <p className="mb-3 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3 text-sm dark:border-slate-800">
                  <span className="font-medium text-slate-800 dark:text-slate-100">
                    {decisionTitle(t, locale, oldest)}{' '}
                    <span className="font-normal text-slate-500 dark:text-slate-400">
                      · {waitedFor(oldest.waitingSince, new Date(), locale)}
                    </span>
                  </span>
                  <Link
                    to="/executive/decisions"
                    className="font-medium text-brand-700 hover:underline dark:text-brand-300"
                  >
                    {t('executive.urgent.openDecisions')}
                  </Link>
                </p>
              )}
              {dto === undefined ? (
                failed ? null : (
                  <Skeleton className="h-24 w-full" />
                )
              ) : (
                <AlertList dto={dto} alerts={shown} onFollow={setDraft} />
              )}
            </CardBody>
          </Card>

          {showsShipments && (
            <Card>
              <CardHeader
                title={t('executive.trend.title', { days: EXECUTIVE_CHART_DAYS })}
                {...(branchId === ''
                  ? {}
                  : { description: branchNamer(figures.data, locale)(branchId) ?? '' })}
              />
              <CardBody>
                {trend.isError && trend.data === undefined ? (
                  <ErrorState error={trend.error} onRetry={() => void trend.refetch()} />
                ) : trend.data === undefined ? (
                  <Skeleton className="h-52 w-full" />
                ) : trend.data.days === null ? (
                  <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
                    {t('executive.figure.unavailable')}
                  </p>
                ) : (
                  <ShipmentTrendChart days={trend.data.days} branchId={branchId} />
                )}
              </CardBody>
            </Card>
          )}
        </div>
      </div>
      <FollowUpDialog draft={draft} onClose={() => setDraft(null)} />
    </PageContainer>
  );
};
