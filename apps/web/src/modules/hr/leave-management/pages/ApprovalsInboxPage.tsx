// Approvals inbox (frozen design §11): the union of the caller's MANAGER queue (their direct
// reports, matched by relationship) and the HR queue (leave.approve in scope). Decisions
// happen on the detail page — the inbox is the worklist. Above it, only when there are any, the
// requests that name the reader as the substitute and wait for their answer (leave design §17).
import { useT } from '../../../../platform/localization/useT';
import { PageContainer, PageHeader } from '../../../../platform/layout/PageContainer';
import { EmptyState } from '../../../../shared/ui';
import { useLeaveSubstituteAsks, usePendingApprovals } from '../api/leave-queries';
import { RequestsTable } from '../components/RequestsTable';

export const ApprovalsInboxPage = (): JSX.Element => {
  const t = useT();
  const { data, isLoading, isError, error, refetch } = usePendingApprovals();
  const asks = useLeaveSubstituteAsks();
  const asked = asks.isError || (asks.data?.length ?? 0) > 0;
  return (
    <PageContainer>
      <PageHeader
        title={t('leave.approvals.title')}
        breadcrumbs={[{ label: t('leave.module.title'), to: '/leave' }, { label: t('leave.approvals.title') }]}
      />
      {asked && (
        <section className="mb-6 space-y-2">
          <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            {t('leave.approvals.substituteTitle')}
          </h2>
          <RequestsTable
            rows={asks.data ?? []}
            error={asks.isError ? asks.error : undefined}
            onRetry={() => void asks.refetch()}
            showEmployee
          />
        </section>
      )}
      <section className="space-y-2">
        {/* Named only beside the list above: alone, it is what the page's title says. */}
        {asked && (
          <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            {t('leave.approvals.subtitle')}
          </h2>
        )}
        <RequestsTable
          rows={data ?? []}
          loading={isLoading}
          error={isError ? error : undefined}
          onRetry={() => void refetch()}
          showEmployee
          empty={<EmptyState title={t('leave.approvals.empty')} />}
        />
      </section>
    </PageContainer>
  );
};
