// The contracts register «العقود» (marketing-module-design §5.5, §10), after the client register and
// Administrative Affairs' purchase requests, in the board frame. It shows no price and no text that may
// state one, so whoever reads contracts reads all of it, and so does its file.
//
// A row opens its contract. Every filter narrows the server's answer; the filters are remembered. The
// services are offered as a filter to whoever may read their list.
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  MARKETING_AGREEMENT_STATUSES,
  MARKETING_CONTRACT_STANDINGS,
  type Locale,
  type MarketingContractDto,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Can, useCan } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { BOARD_FRAME, BOARD_TABLE_FILL } from '../../../shared/ui/board-scroll';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { Pagination } from '../../../shared/ui/Pagination';
import { Button } from '../../../shared/ui/Button';
import { Select } from '../../../shared/ui/form';
import { DownloadIcon, PlusIcon } from '../../../shared/ui/icons';
import { EmptyState } from '../../../shared/ui/states/EmptyState';
import { toast } from '../../../shared/ui/toast/toast-store';
import { errorMessage } from '../../../shared/lib/errors';
import { localized } from '../../../shared/lib/format';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { useExportContracts, useMarketingContracts } from '../api/agreements-queries';
import { useWholeList } from '../api/lists-queries';
import { AgreementStatus } from '../components/AgreementStatus';
import { ContractFormDialog } from '../components/ContractFormDialog';
import { formatDay } from '../lib/agreement-view';
import { joined } from '../lib/price-table';

const P = 'marketing.contracts';

/** Remembered across visits. `page` is derived, never kept. */
const REMEMBERED_FILTERS = ['q', 'service', 'size', 'sort', 'standing', 'status'] as const;

const DEFAULT_PAGE_SIZE = 25;

/** A filter's value, when it is one the list takes; '' otherwise. */
const oneOf = (value: string | null, known: readonly string[]): string =>
  value !== null && known.includes(value) ? value : '';

export const ContractsPage = (): JSX.Element => {
  const t = useT();
  const navigate = useNavigate();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const search = sp.get('q') ?? '';
  const status = oneOf(sp.get('status'), MARKETING_AGREEMENT_STATUSES);
  const standing = oneOf(sp.get('standing'), MARKETING_CONTRACT_STANDINGS);
  // Without the list of services there is no box to show the choice in, nor to undo it, so none counts.
  const service = can('marketingCatalog.view') ? (sp.get('service') ?? '') : '';
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;
  // No sort chosen is the register's own order, which the server keeps when no `sortBy` is sent.
  const sortParam = sp.get('sort') ?? '';
  const [sortByRaw, sortDirRaw] = sortParam.split(':');
  const sort =
    sortParam === '' || sortByRaw === undefined || sortByRaw === ''
      ? null
      : { by: sortByRaw, dir: sortDirRaw === 'desc' ? ('desc' as const) : ('asc' as const) };
  const paramsKey = sp.toString();

  const patch = (updates: Record<string, string | null>, resetPage = true): void => {
    const next = new URLSearchParams(sp);
    for (const [key, val] of Object.entries(updates)) {
      if (val === null || val === '') next.delete(key);
      else next.set(key, val);
    }
    if (resetPage && !('page' in updates)) next.delete('page');
    setSp(next);
  };
  const changeSort = (by: string): void => {
    const dir = sort !== null && sort.by === by && sort.dir === 'asc' ? 'desc' : 'asc';
    patch({ sort: `${by}:${dir}` }, false);
  };
  const hasActiveFilters = search !== '' || status !== '' || standing !== '' || service !== '';

  /** What the list and its file are both narrowed by. */
  const filters = useMemo(
    () => ({
      ...(sort === null ? {} : { sortBy: sort.by, sortDir: sort.dir }),
      search: search.trim() || undefined,
      status: status || undefined,
      standing: standing || undefined,
      serviceId: service || undefined,
    }),
    [paramsKey, service],
  );
  const params = useMemo(() => ({ page, pageSize, ...filters }), [filters, page, pageSize]);
  const { data, isLoading, isError, error, refetch } = useMarketingContracts(params);
  const services = useWholeList('services', can('marketingCatalog.view'));
  const [creating, setCreating] = useState(false);
  const file = useExportContracts();
  const save = async (): Promise<void> => {
    try {
      await file.mutateAsync({ params: filters, locale });
    } catch (failure) {
      toast.error(errorMessage(failure, locale));
    }
  };

  const columns: Column<MarketingContractDto>[] = [
    {
      key: 'code',
      header: t(`${P}.fields.code`),
      sortable: true,
      render: (contract) => (
        <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
          {contract.code}
        </span>
      ),
    },
    {
      key: 'title',
      header: t(`${P}.fields.title`),
      sortable: true,
      render: (contract) => <span dir="auto">{contract.title}</span>,
    },
    {
      key: 'client',
      header: t(`${P}.fields.client`),
      render: (contract) => localized(contract.client.name, locale),
    },
    {
      key: 'services',
      header: t(`${P}.fields.services`),
      render: (contract) =>
        joined(
          contract.services.map((row) => localized(row.name, locale)),
          locale,
        ),
    },
    {
      key: 'startsOn',
      header: t(`${P}.fields.startsOn`),
      sortable: true,
      render: (contract) => (
        <span className="whitespace-nowrap">{formatDay(contract.startsOn, locale)}</span>
      ),
    },
    {
      key: 'termEndsOn',
      header: t(`${P}.fields.termEndsOn`),
      sortable: true,
      render: (contract) => (
        <span className="whitespace-nowrap">{formatDay(contract.termEndsOn, locale)}</span>
      ),
    },
    {
      key: 'status',
      header: t('common.status'),
      render: (contract) => (
        <AgreementStatus status={contract.status} standing={contract.standing} />
      ),
    },
  ];

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME}>
        <PageHeader
          title={t('marketing.nav.contracts')}
          breadcrumbs={[
            { label: t('marketing.module.title') },
            { label: t('marketing.nav.contracts') },
          ]}
          actions={
            <>
              <Can permission="marketingContract.export">
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<DownloadIcon className="h-4 w-4" />}
                  loading={file.isPending}
                  onClick={() => void save()}
                >
                  {t(`${P}.export`)}
                </Button>
              </Can>
              <Can permission="marketingContract.create">
                <Button
                  size="sm"
                  leftIcon={<PlusIcon className="h-4 w-4" />}
                  onClick={() => setCreating(true)}
                >
                  {t(`${P}.create`)}
                </Button>
              </Can>
            </>
          }
        />

        <FilterBar
          hasActiveFilters={hasActiveFilters}
          onClear={() => patch({ q: null, status: null, standing: null, service: null })}
        >
          <SearchInput
            value={search}
            onChange={(value) => patch({ q: value || null })}
            placeholder={t(`${P}.searchPlaceholder`)}
            className="w-80"
          />
          <Select
            aria-label={t('common.status')}
            value={status}
            onChange={(e) => patch({ status: e.target.value || null })}
            className="w-auto"
          >
            <option value="">{t('marketing.status.filterAll')}</option>
            {MARKETING_AGREEMENT_STATUSES.map((value) => (
              <option key={value} value={value}>
                {t(`marketing.agreements.status.${value}`)}
              </option>
            ))}
          </Select>
          <Select
            aria-label={t(`${P}.standing`)}
            value={standing}
            onChange={(e) => patch({ standing: e.target.value || null })}
            className="w-auto"
          >
            <option value="">{t(`${P}.anyStanding`)}</option>
            {MARKETING_CONTRACT_STANDINGS.map((value) => (
              <option key={value} value={value}>
                {t(`marketing.agreements.standing.${value}`)}
              </option>
            ))}
          </Select>
          {services.data !== undefined && (
            <Select
              aria-label={t(`${P}.fields.services`)}
              value={service}
              onChange={(e) => patch({ service: e.target.value || null })}
              className="w-auto"
            >
              <option value="">{t(`${P}.allServices`)}</option>
              {services.data.map((row) => (
                <option key={row.id} value={row.id}>
                  {localized(row.name, locale)}
                </option>
              ))}
            </Select>
          )}
        </FilterBar>

        <div className={BOARD_TABLE_FILL}>
          <DataTable
            columns={columns}
            rows={data?.items ?? []}
            rowKey={(contract) => contract.id}
            loading={isLoading}
            error={isError ? error : undefined}
            onRetry={() => void refetch()}
            {...(sort === null ? {} : { sort })}
            onSortChange={changeSort}
            onRowClick={(contract) => navigate(`/marketing/contracts/${contract.id}`)}
            empty={
              hasActiveFilters ? (
                <EmptyState title={t(`${P}.emptyFiltered`)} />
              ) : (
                <EmptyState title={t(`${P}.empty`)} />
              )
            }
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

      <ContractFormDialog
        open={creating}
        onClose={() => setCreating(false)}
        contract={null}
        onCreated={(contract) => navigate(`/marketing/contracts/${contract.id}`)}
      />
    </PageContainer>
  );
};
