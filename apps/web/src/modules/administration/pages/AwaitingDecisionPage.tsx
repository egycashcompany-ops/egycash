// The purchase requests awaiting a decision «بانتظار القرار» (P2 plan §9.2, §9.5): every request in
// `pendingApproval` that the reader's `.approve` grant reaches, oldest submission first, the order
// they have waited in. Written after the module's purchase-request register, in its board frame
// (OD-83 B): the title keeps its place, the pager keeps its place below, and only the rows scroll.
//
// It is a work list, not "mine to decide now" (P2 plan §4.1): a holder whose own rung is settled
// still sees the request, as does a holder of a higher rung, who may decide early. A row opens the
// record, whose approval panel says whether the reader may decide; every decision is a dialog
// there, never here. The list takes a page and nothing else, so the page offers no filter, sort or
// search. It has no sidebar row and no tile (OD-62 A): the register's action and the home's count
// open it.
import { useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { type AdministrationPurchaseRequestDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { BOARD_FRAME, BOARD_TABLE_FILL } from '../../../shared/ui/board-scroll';
import { Pagination } from '../../../shared/ui/Pagination';
import { formatDate, formatNumber, localized } from '../../../shared/lib/format';
import { usePurchaseRequestsAwaitingDecision } from '../api/purchase-requests-queries';

const DEFAULT_PAGE_SIZE = 25;

const P = 'administration.purchaseRequests';

export const AwaitingDecisionPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;
  const patch = (updates: Record<string, string | null>): void => {
    const next = new URLSearchParams(sp);
    for (const [key, val] of Object.entries(updates)) {
      if (val === null || val === '') next.delete(key);
      else next.set(key, val);
    }
    setSp(next);
  };

  const params = useMemo(() => ({ page, pageSize }), [page, pageSize]);
  const { data, isLoading, isError, error, refetch } = usePurchaseRequestsAwaitingDecision(params);

  // The register's cells, written as the register writes them: a request waiting here always has
  // its number, since it took one on submission.
  const columns: Column<AdministrationPurchaseRequestDto>[] = [
    {
      key: 'number',
      header: t(`${P}.columns.number`),
      render: (request) => (
        <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
          {request.number ?? '—'}
        </span>
      ),
    },
    {
      key: 'requester',
      header: t(`${P}.columns.requester`),
      // Stored in Arabic (D-22): isolated in its cell so an English screen keeps its own side.
      render: (request) => <span dir="auto">{request.requesterName}</span>,
    },
    {
      key: 'department',
      header: t(`${P}.columns.department`),
      render: (request) =>
        request.departmentName === null ? '—' : localized(request.departmentName, locale),
    },
    {
      key: 'branch',
      header: t(`${P}.columns.branch`),
      render: (request) => localized(request.branchName, locale),
    },
    {
      key: 'submittedAt',
      header: t(`${P}.columns.submitted`),
      render: (request) =>
        request.submittedAt === null ? (
          '—'
        ) : (
          <span className="whitespace-nowrap">{formatDate(request.submittedAt, locale)}</span>
        ),
    },
    {
      key: 'lines',
      header: t(`${P}.columns.lines`),
      align: 'end',
      render: (request) => (
        <span className="whitespace-nowrap tabular-nums">
          {formatNumber(request.lineCount, locale)}
        </span>
      ),
    },
  ];

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME}>
        <PageHeader
          title={t(`${P}.awaiting.title`)}
          breadcrumbs={[
            { label: t('administration.module.title'), to: '/administration' },
            // The register opens under `.view`; an approver holding `.approve` alone would meet
            // the forbidden page there, so its crumb is a link only for a `.view` holder.
            can('administrationPurchaseRequest.view')
              ? {
                  label: t('administration.nav.purchaseRequests'),
                  to: '/administration/purchase-requests',
                }
              : { label: t('administration.nav.purchaseRequests') },
            { label: t(`${P}.awaiting.title`) },
          ]}
        />

        <div className={BOARD_TABLE_FILL}>
          <DataTable
            columns={columns}
            rows={data?.items ?? []}
            rowKey={(request) => request.id}
            loading={isLoading}
            error={isError ? error : undefined}
            onRetry={() => void refetch()}
            onRowClick={(request) => navigate(`/administration/purchase-requests/${request.id}`)}
            empty={t(`${P}.awaiting.empty`)}
            stickyHead
          />
        </div>
        {data !== undefined && data.meta.totalItems > 0 && (
          <Pagination
            meta={data.meta}
            onPageChange={(p) => patch({ page: String(p) })}
            onPageSizeChange={(size) => patch({ size: String(size), page: null })}
          />
        )}
      </div>
    </PageContainer>
  );
};
