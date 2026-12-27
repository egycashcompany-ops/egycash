// The register of the requests for quotation «طلبات عروض الأسعار» (P3 plan §9.4): what suppliers are
// asked to price, and where each request stands, the newest first — the server's own order, the only
// one it answers. Written after the module's purchase-request register, in the board frame (OD-83
// B): only the rows scroll. A row opens its record; every act on an RFQ is a dialog there.
//
// Two filters, both the server's, URL-synced and remembered across visits: the start of a number or
// any part of a subject, and several statuses at once.
//
// NO «NEW» HERE: a draft starts from the lines still to buy, so the header opens «بانتظار الشراء» for
// whoever may read purchase requests, and an empty register points a creator there.
import { useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ADMINISTRATION_RFQ_STATUSES,
  type AdministrationRfqDto,
  type AdministrationRfqStatus,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Can, useCan } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { BOARD_FRAME, BOARD_TABLE_FILL } from '../../../shared/ui/board-scroll';
import { Button } from '../../../shared/ui/Button';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { Pagination } from '../../../shared/ui/Pagination';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { BoxIcon } from '../../../shared/ui/icons';
import {
  formatBusinessDateTime,
  formatDate,
  formatNumber,
  localized,
} from '../../../shared/lib/format';
import { useBackToLastPage } from '../../../shared/lib/useBackToLastPage';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { useRfqs } from '../api/rfqs-queries';
import { RfqStatusBadge } from '../components/RfqStatusBadge';
import { rfqUnnumberedKey } from '../lib/rfq-view';

/** Remembered across visits: this screen's filters and view preferences. `page` is derived, never kept. */
const REMEMBERED_FILTERS = ['q', 'status', 'size'] as const;

const DEFAULT_PAGE_SIZE = 25;

const P = 'administration.rfqs';

const isStatus = (value: string): value is AdministrationRfqStatus =>
  (ADMINISTRATION_RFQ_STATUSES as readonly string[]).includes(value);

export const RfqsPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const search = sp.get('q') ?? '';
  const status = (sp.get('status') ?? '').split(',').filter(isStatus).join(',');
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;

  const patch = (
    updates: Record<string, string | null>,
    resetPage = true,
    options?: { replace: boolean },
  ): void => {
    const next = new URLSearchParams(sp);
    for (const [key, val] of Object.entries(updates)) {
      if (val === null || val === '') next.delete(key);
      else next.set(key, val);
    }
    if (resetPage && !('page' in updates)) next.delete('page');
    setSp(next, options);
  };
  const hasActiveFilters = search !== '' || status !== '';

  const params = useMemo(
    () => ({
      page,
      pageSize,
      ...(search === '' ? {} : { search }),
      ...(status === '' ? {} : { status }),
    }),
    [page, pageSize, search, status],
  );
  const { data, isLoading, isFetching, isPlaceholderData, isError, error, refetch } =
    useRfqs(params);
  const rows = data?.items ?? [];
  const noRow = data !== undefined && rows.length === 0;
  // A draft once issued leaves the list of drafts, and a page it was alone on would say that there is none.
  // Replaced in the address, so that Back does not lead there again.
  useBackToLastPage({
    page,
    rows: rows.length,
    totalPages: data?.meta.totalPages ?? 1,
    settled: data !== undefined && !isPlaceholderData && !isFetching && !isError,
    onPage: (next) => patch({ page: next === 1 ? null : String(next) }, false, { replace: true }),
  });

  const count = (value: number): JSX.Element => (
    <span className="whitespace-nowrap tabular-nums">{formatNumber(value, locale)}</span>
  );
  const columns: Column<AdministrationRfqDto>[] = [
    {
      key: 'number',
      header: t(`${P}.columns.number`),
      // An RFQ with no number is said in words, in the page's own direction.
      render: (rfq) =>
        rfq.number === null ? (
          <span className="whitespace-nowrap text-slate-500 dark:text-slate-400">
            {t(rfqUnnumberedKey(rfq.status))}
          </span>
        ) : (
          <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
            {rfq.number}
          </span>
        ),
    },
    {
      key: 'status',
      header: t(`${P}.columns.status`),
      render: (rfq) => <RfqStatusBadge status={rfq.status} />,
    },
    {
      key: 'subject',
      header: t(`${P}.columns.subject`),
      render: (rfq) => (rfq.subject === null ? '—' : <span dir="auto">{rfq.subject}</span>),
    },
    {
      key: 'branch',
      header: t(`${P}.columns.branch`),
      render: (rfq) => localized(rfq.branchName, locale),
    },
    {
      key: 'responseDue',
      header: t(`${P}.columns.responseDue`),
      // Cairo's clock for every reader: the bidding is closed by it, and the paper prints it.
      render: (rfq) =>
        rfq.responseDueAt === null ? (
          '—'
        ) : (
          <span className="whitespace-nowrap">
            {formatBusinessDateTime(rfq.responseDueAt, locale)}
          </span>
        ),
    },
    {
      key: 'lines',
      header: t(`${P}.columns.lines`),
      align: 'end',
      render: (rfq) => count(rfq.lineCount),
    },
    {
      key: 'suppliers',
      header: t(`${P}.columns.suppliers`),
      align: 'end',
      render: (rfq) => count(rfq.supplierCount),
    },
    {
      key: 'created',
      header: t(`${P}.columns.created`),
      render: (rfq) => (
        <span className="whitespace-nowrap">{formatDate(rfq.createdAt, locale)}</span>
      ),
    },
    {
      key: 'issued',
      header: t(`${P}.columns.issued`),
      render: (rfq) =>
        rfq.issuedAt === null ? (
          '—'
        ) : (
          <span className="whitespace-nowrap">{formatDate(rfq.issuedAt, locale)}</span>
        ),
    },
  ];

  const empty = hasActiveFilters
    ? t(`${P}.empty.filtered`)
    : can('administrationRfq.create') && can('administrationPurchaseRequest.view')
      ? t(`${P}.empty.noneCreate`)
      : t(`${P}.empty.none`);

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME}>
        <PageHeader
          title={t('administration.nav.rfqs')}
          breadcrumbs={[
            { label: t('administration.module.title'), to: '/administration' },
            { label: t('administration.nav.rfqs') },
          ]}
          actions={
            <Can permission="administrationPurchaseRequest.view">
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<BoxIcon className="h-4 w-4" />}
                onClick={() => navigate('/administration/purchase-requests/awaiting-sourcing')}
              >
                {t('administration.purchaseRequests.sourcing.title')}
              </Button>
            </Can>
          }
        />

        <FilterBar
          hasActiveFilters={hasActiveFilters}
          onClear={() => patch({ q: null, status: null })}
        >
          <SearchInput
            value={search}
            onChange={(value) => patch({ q: value || null })}
            placeholder={t(`${P}.searchPlaceholder`)}
            className="w-64"
          />
          <MultiSelect
            label={t('administration.status.filterAll')}
            options={ADMINISTRATION_RFQ_STATUSES.map((one) => ({
              value: one,
              label: t(`${P}.status.${one}`),
            }))}
            value={status === '' ? [] : status.split(',')}
            onChange={(values) => patch({ status: values.length === 0 ? null : values.join(',') })}
          />
        </FilterBar>

        <div className={BOARD_TABLE_FILL}>
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(rfq) => rfq.id}
            // An empty answer is said only once it is this page's own, and is not being asked again.
            loading={isLoading || (noRow && (isPlaceholderData || (isFetching && page > 1)))}
            error={isError ? error : undefined}
            onRetry={() => void refetch()}
            onRowClick={(rfq) => navigate(`/administration/rfqs/${rfq.id}`)}
            empty={empty}
            stickyHead
          />
        </div>
        {data !== undefined && data.meta.totalItems > 0 && (
          <Pagination
            meta={data.meta}
            onPageChange={(p) => patch({ page: String(p) }, false)}
            onPageSizeChange={(size) => patch({ size: String(size), page: null }, false)}
          />
        )}
      </div>
    </PageContainer>
  );
};
