// «بانتظار القرار» — what is waiting on senior management: the requests whose approval has reached
// the company's own rung, and the alerts nobody has been asked to follow
// (docs/12-planning/executive-module-design.md §5).
//
// The requests are paged by the server; the alerts are the overview's own, worked out from today's
// figures. A module that could not be asked is named above the list: a shorter list that says
// nothing would read as «there is nothing else».
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { executiveAlerts, type ExecutiveDecisionDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { useAppSelector } from '../../../store';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { Pagination } from '../../../shared/ui/Pagination';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { useBackToLastPage } from '../../../shared/lib/useBackToLastPage';
import { useExecutiveDecisions, useExecutiveFigures } from '../api/executive-queries';
import { AlertList } from '../components/AlertList';
import {
  DecideDialog,
  DecisionNoteDialog,
  type PendingDecision,
} from '../components/DecisionDialogs';
import { DecisionList } from '../components/DecisionList';
import { ExecutiveTabs } from '../components/ExecutiveTabs';
import { FollowUpDialog, type FollowUpDraft } from '../components/FollowUpDialog';
import { UnreadRequests } from '../components/UnreadRequests';
import { branchNamer } from '../lib/figure-view';
import { patched, readPage } from '../lib/url-params';

const TABS = ['all', 'requests', 'alerts'] as const;
const PAGE_SIZE = 25;

export const ExecutiveDecisionsPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  const page = readPage(sp.get('page'));

  const [pending, setPending] = useState<PendingDecision | null>(null);
  const [noting, setNoting] = useState<ExecutiveDecisionDto | null>(null);
  const [draft, setDraft] = useState<FollowUpDraft | null>(null);

  const requests = useExecutiveDecisions({ page, pageSize: PAGE_SIZE });
  // The alerts are the overview's figures: only for a reader who may open the overview.
  const seesFigures = can('executiveOverview.view');
  const tabs = TABS.filter((key) => seesFigures || key !== 'alerts');
  const tab = tabs.find((key) => key === sp.get('tab')) ?? 'all';
  const figures = useExecutiveFigures({ period: 'day' }, seesFigures);
  const alerts = figures.data === undefined ? [] : executiveAlerts(figures.data);
  const meta = requests.data?.meta;
  const unavailable = meta?.unavailable ?? [];
  const goToPage = (next: number): void =>
    setSp(patched(sp, next <= 1 ? {} : { page: String(next) }), { replace: true });
  useBackToLastPage({
    page,
    rows: requests.data?.data.length ?? 0,
    totalPages: meta?.totalPages ?? 1,
    settled: requests.isSuccess && !requests.isPlaceholderData,
    onPage: goToPage,
  });

  return (
    <PageContainer>
      <PageHeader title={t('executive.nav.decisions')} />
      <div className="space-y-6">
        <ExecutiveTabs
          label={t('executive.nav.decisions')}
          tabs={tabs.map((key) => ({
            key,
            label: t(`executive.decisions.tab.${key}`),
            ...(key === 'requests' && meta !== undefined ? { count: meta.totalItems } : {}),
            ...(key === 'alerts' && figures.data !== undefined ? { count: alerts.length } : {}),
          }))}
          value={tab}
          onChange={(key) =>
            setSp(patched(sp, { tab: key === 'all' ? '' : key }), { replace: true })
          }
        />

        {tab !== 'alerts' && (
          <Card>
            <CardHeader title={t('executive.decisions.requests')} />
            <CardBody>
              {unavailable.length > 0 && <UnreadRequests />}
              {requests.isError && requests.data === undefined ? (
                <ErrorState error={requests.error} onRetry={() => void requests.refetch()} />
              ) : requests.data === undefined ? (
                <Skeleton className="h-32 w-full" />
              ) : (
                <DecisionList
                  rows={requests.data.data}
                  branchName={branchNamer(figures.data, locale)}
                  onDecide={setPending}
                  onNote={setNoting}
                />
              )}
            </CardBody>
            {meta !== undefined && meta.totalPages > 1 && (
              <div className="border-t border-slate-100 px-5 dark:border-slate-800">
                <Pagination meta={meta} onPageChange={goToPage} />
              </div>
            )}
          </Card>
        )}

        {tab !== 'requests' && seesFigures && (
          <Card>
            <CardHeader title={t('executive.decisions.alerts')} />
            <CardBody>
              {figures.isError && figures.data === undefined ? (
                <ErrorState error={figures.error} onRetry={() => void figures.refetch()} />
              ) : figures.data === undefined ? (
                <Skeleton className="h-32 w-full" />
              ) : (
                <AlertList dto={figures.data} alerts={alerts} onFollow={setDraft} />
              )}
            </CardBody>
          </Card>
        )}
      </div>
      <DecideDialog pending={pending} onClose={() => setPending(null)} />
      <DecisionNoteDialog request={noting} onClose={() => setNoting(null)} />
      <FollowUpDialog draft={draft} onClose={() => setDraft(null)} />
    </PageContainer>
  );
};
