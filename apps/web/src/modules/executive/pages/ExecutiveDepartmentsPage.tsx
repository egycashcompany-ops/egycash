// «الإدارات» — one department at a time: its figures, one of them split over the branches, and
// what of it is past its limit (docs/12-planning/executive-module-design.md §4).
//
// THE TILES CHOOSE THE SPLIT. A figure a department keeps by branch is a button; one it does not
// (the gold vaults stand in one place) is only a tile.
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  COMPANY_DEPARTMENTS,
  companyFigure,
  companyFiguresOf,
  executiveAlerts,
  figureLevel,
  figureRate,
  type CompanyFigureKey,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { useAppSelector } from '../../../store';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { cn } from '../../../shared/lib/cn';
import { localized } from '../../../shared/lib/format';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { useExecutiveFigures } from '../api/executive-queries';
import { AlertList } from '../components/AlertList';
import { AsOf } from '../components/AsOf';
import { BranchBars, type BarRow } from '../components/BranchBars';
import { ExecutiveTabs } from '../components/ExecutiveTabs';
import { FigureTile } from '../components/FigureTile';
import { FollowUpDialog, type FollowUpDraft } from '../components/FollowUpDialog';
import { PeriodSwitch } from '../components/PeriodSwitch';
import { DEPARTMENT_SCREEN } from '../lib/department-view';
import { branchNamer, countedWith, filedUnder, shareText, valueIn } from '../lib/figure-view';
import { answerFor, notJudgedYet } from '../lib/judged';
import { patched, readPeriod } from '../lib/url-params';

/** A link that reads as the header's secondary buttons do. */
const LINK_BUTTON =
  'inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700';

/** The department being read, for the next visit. */
const REMEMBERED_FILTERS = ['department'] as const;

export const ExecutiveDepartmentsPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);
  const period = readPeriod(sp.get('period'));
  const department =
    COMPANY_DEPARTMENTS.find((d) => d === sp.get('department')) ?? COMPANY_DEPARTMENTS[0];
  const patch = (next: Record<string, string>): void => setSp(patched(sp, next), { replace: true });

  const [draft, setDraft] = useState<FollowUpDraft | null>(null);
  const [picked, setPicked] = useState<CompanyFigureKey | null>(null);
  const figures = useExecutiveFigures({ period, department });
  const keys = companyFiguresOf(department);
  // The department before stays on hand while the next is on its way: only the asked one is drawn.
  const dto = answerFor(figures.data, department);
  const failed = figures.isError && dto === undefined;
  const split = keys.filter((key) => companyFigure(key).byBranch);
  const shownKey = split.find((key) => key === picked) ?? split[0];
  const shown = dto?.figures.find((figure) => figure.key === shownKey);
  const waitsForItsHour =
    dto !== undefined &&
    shown !== undefined &&
    notJudgedYet({ figures: [shown], runningHour: dto.runningHour });
  const name = t(`executive.department.${department}`);

  const nameOf = branchNamer(dto, locale);
  const rows = (): BarRow[] => {
    if (dto === undefined || shown === undefined || shown.state !== 'ready') return [];
    const isRate = companyFigure(shown.key).unit === 'rate';
    const most = Math.max(1, ...(shown.byBranch ?? []).map((row) => row.value));
    return dto.branches.flatMap((branch): BarRow[] => {
      const into = filedUnder(shown, branch.id);
      if (into !== null) {
        const label = localized(branch.name, locale);
        return [
          { key: branch.id, label, width: null, text: countedWith(t, nameOf(into)), level: null },
        ];
      }
      const value = valueIn(shown, branch.id);
      if (value === null || value.of === 0) return [];
      return [
        {
          key: branch.id,
          label: localized(branch.name, locale),
          width: isRate ? (figureRate(value) ?? 0) : (value.value / most) * 100,
          text: shareText(t, locale, value),
          level: figureLevel(shown.key, value, dto.runningHour),
        },
      ];
    });
  };

  const screen = DEPARTMENT_SCREEN[department];
  return (
    <PageContainer>
      <PageHeader
        title={t('executive.nav.departments')}
        figures={<AsOf dto={dto} />}
        actions={
          <>
            <PeriodSwitch
              value={period}
              onChange={(next) => patch({ period: next === 'day' ? '' : next })}
            />
            {can(screen.permission) && (
              <Link to={screen.to} className={LINK_BUTTON}>
                {t('executive.departments.open', { name })}
              </Link>
            )}
          </>
        }
      />
      <div className="space-y-6" aria-busy={figures.isFetching}>
        <ExecutiveTabs
          label={t('executive.nav.departments')}
          tabs={COMPANY_DEPARTMENTS.map((key) => ({
            key,
            label: t(`executive.department.${key}`),
          }))}
          value={department}
          onChange={(next) => patch({ department: next })}
        />
        {failed && <ErrorState error={figures.error} onRetry={() => void figures.refetch()} />}
        {/* Two a row until the names have room: the tile cuts a name that does not fit. A fifth figure
            goes three a row, as on the overview, or it would stand alone under four. */}
        <div
          className={cn(
            'grid gap-4 sm:grid-cols-2',
            keys.length > 4 ? 'xl:grid-cols-3' : '2xl:grid-cols-4',
          )}
        >
          {keys.map((key) => (
            <FigureTile
              key={key}
              figureKey={key}
              dto={dto}
              branchId=""
              failed={failed}
              {...(companyFigure(key).byBranch
                ? { onClick: () => setPicked(key), active: key === shownKey }
                : {})}
            />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          <Card>
            <CardHeader
              title={
                shownKey === undefined
                  ? t('executive.departments.byBranch')
                  : t('executive.departments.figureByBranch', {
                      figure: t(`executive.figure.${shownKey}`),
                    })
              }
              {...(waitsForItsHour ? { description: t('executive.asOf.running') } : {})}
            />
            <CardBody>
              {shownKey === undefined ? (
                <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
                  {t('executive.departments.noSplit')}
                </p>
              ) : dto === undefined ? (
                failed ? null : (
                  <Skeleton className="h-40 w-full" />
                )
              ) : shown !== undefined && shown.state !== 'ready' ? (
                <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
                  {t(`executive.figure.${shown.state}`)}
                </p>
              ) : (
                <BranchBars rows={rows()} />
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={t('executive.alerts.in', { name })} />
            <CardBody>
              {dto === undefined ? (
                failed ? null : (
                  <Skeleton className="h-40 w-full" />
                )
              ) : (
                <AlertList dto={dto} alerts={executiveAlerts(dto)} onFollow={setDraft} />
              )}
            </CardBody>
          </Card>
        </div>
      </div>
      <FollowUpDialog draft={draft} onClose={() => setDraft(null)} />
    </PageContainer>
  );
};
