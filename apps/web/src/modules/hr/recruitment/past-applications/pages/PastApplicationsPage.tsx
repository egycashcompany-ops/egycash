// «المتقدِّمون السابقون» — the people who applied before ECMS, off the company's own sheet. Read
// only: what the sheet says is corrected in the sheet and uploaded again. Filters, search and
// paging live in the URL.
import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  PAST_APPLICATION_OUTCOMES,
  PAST_APPLICATION_PHASES,
  type PastApplicationDto,
} from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { PageContainer, PageHeader } from '../../../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../../../shared/ui/DataTable';
import { FilterBar } from '../../../../../shared/ui/FilterBar';
import { MultiSelect } from '../../../../../shared/ui/MultiSelect';
import { Pagination } from '../../../../../shared/ui/Pagination';
import { SearchInput } from '../../../../../shared/ui/SearchInput';
import { readList, writeList } from '../../../../../shared/lib/list-param';
import { useRememberedFilters } from '../../../../../shared/lib/useRememberedFilters';
import { usePastApplications } from '../api/past-application-queries';
import { PastApplicationsUploadButton } from '../components/PastApplicationsUpload';
import { PastOutcome, PastPhases, PastRemarks } from '../components/PastApplicationFacts';

/** Remembered across visits. `page` is derived, never kept. */
const REMEMBERED_FILTERS = ['q', 'outcome', 'phase', 'size'] as const;

const DEFAULT_PAGE_SIZE = 25;

export const PastApplicationsPage = (): JSX.Element => {
  const t = useT();
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const search = sp.get('q') ?? '';
  const outcome = readList(sp, 'outcome');
  const rejectedAt = readList(sp, 'phase');
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;
  const paramsKey = sp.toString();

  const patch = (updates: Record<string, string | null>): void => {
    const next = new URLSearchParams(sp);
    if (!('page' in updates)) next.delete('page');
    for (const [key, value] of Object.entries(updates)) {
      if (value === null || value === '') next.delete(key);
      else next.set(key, value);
    }
    setSp(next);
  };

  const params = useMemo(
    () => ({ page, pageSize, search, outcome, rejectedAt }),
    // derived entirely from the URL; paramsKey captures every input
    [paramsKey],
  );
  const { data, isLoading, isError, error, refetch } = usePastApplications(params);

  const columns: Column<PastApplicationDto>[] = [
    {
      key: 'name',
      header: t('applicants.columns.name'),
      render: (r) => (
        <span className="font-medium text-slate-800 dark:text-slate-100">{r.fullName}</span>
      ),
    },
    {
      key: 'job',
      header: t('pastApplications.columns.job'),
      render: (r) => [r.jobTitle, r.site].filter((v) => v !== null).join(' · ') || '—',
    },
    {
      key: 'outcome',
      header: t('pastApplications.columns.oldResult'),
      render: (r) => <PastOutcome outcome={r.outcome} rejectedAt={r.rejectedAt} />,
    },
    {
      key: 'phases',
      header: t('pastApplications.columns.phases'),
      render: (r) => (r.phases.length === 0 ? '—' : <PastPhases record={r} />),
    },
    {
      key: 'remarks',
      header: t('pastApplications.columns.remarks'),
      render: (r) => <PastRemarks record={r} />,
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title={t('pastApplications.title')}
        breadcrumbs={[
          { label: t('recruitment.title'), to: '/' },
          { label: t('recruitment.nav.applicants'), to: '/applicants' },
          { label: t('pastApplications.title') },
        ]}
        actions={<PastApplicationsUploadButton />}
      />
      <div className="space-y-4">
        <FilterBar
          onClear={() => patch({ q: null, outcome: null, phase: null })}
          hasActiveFilters={search !== '' || outcome.length > 0 || rejectedAt.length > 0}
        >
          <SearchInput
            value={search}
            onChange={(q) => patch({ q })}
            placeholder={t('pastApplications.filters.search')}
          />
          <MultiSelect
            label={t('pastApplications.columns.oldResult')}
            value={outcome}
            onChange={(next) => patch({ outcome: writeList(next) })}
            options={PAST_APPLICATION_OUTCOMES.map((value) => ({
              value,
              label: t(`pastApplications.outcome.${value}`),
            }))}
          />
          <MultiSelect
            label={t('pastApplications.filters.rejectedAt')}
            value={rejectedAt}
            onChange={(next) => patch({ phase: writeList(next) })}
            options={PAST_APPLICATION_PHASES.map((value) => ({
              value,
              label: t(`pastApplications.phase.${value}`),
            }))}
          />
        </FilterBar>
        <DataTable
          columns={columns}
          rows={data?.items ?? []}
          rowKey={(r) => r.id}
          loading={isLoading}
          error={isError ? error : undefined}
          onRetry={() => void refetch()}
        />
        {data !== undefined && data.meta.totalItems > 0 && (
          <Pagination
            meta={data.meta}
            onPageChange={(p) => patch({ page: String(p) })}
            onPageSizeChange={(size) => patch({ size: String(size) })}
          />
        )}
      </div>
    </PageContainer>
  );
};
