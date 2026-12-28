// Job requisitions — the queue of requests to hire (P-HR-REQ).
//
// TWO COLUMNS CARRY THE WHOLE POINT OF THIS SCREEN. `filled / quantity` says how much of a request
// is still open, and it is the SERVER's count of hire records rather than anything this page adds
// up; and the status pill says where the request stands in one chain, so "approved but not hiring"
// is not a state anybody has to reconstruct from two fields.
//
// The catalog labels (job title, department, branch) are ids on the DTO — a requisition stores the
// reference, not the name, so a renamed department renames itself everywhere rather than leaving
// this list stating what a row used to say.
import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  JOB_REQUISITION_PRIORITIES,
  JOB_REQUISITION_STATUSES,
  MAX_PAGE_SIZE,
  type JobRequisitionDto,
  type JobRequisitionPriority,
  type JobRequisitionStatus,
  type Locale,
  type OrgUnitOptionDto,
} from '@ecms/contracts';
import { useQuery } from '@tanstack/react-query';
import { Can } from '../../../../../platform/rbac/Can';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { PageContainer, PageHeader } from '../../../../../platform/layout/PageContainer';
import { Button, DataTable, Dialog, EmptyState } from '../../../../../shared/ui';
import { FilterBar } from '../../../../../shared/ui/FilterBar';
import { MultiSelect } from '../../../../../shared/ui/MultiSelect';
import { SearchInput } from '../../../../../shared/ui/SearchInput';
import { SEARCH_FITS_TEXT } from '../../job-offers/components/OfferFilters';
import { toast } from '../../../../../shared/ui/toast/toast-store';
import { get } from '../../../../../shared/lib/api-client';
import { readList } from '../../../../../shared/lib/list-param';
import { formatDate, localized, toReaderNumeral } from '../../../../../shared/lib/format';
import { useCreateJobRequisition, useJobRequisitions } from '../api/job-requisition-queries';
import { RequisitionStatusBadge } from '../components/RequisitionStatusBadge';
import {
  RequisitionForm,
  emptyDraft,
  isComplete,
  toCreate,
  type RequisitionDraft,
} from '../components/RequisitionForm';

const orgOptions = (path: string): Promise<OrgUnitOptionDto[]> =>
  get<OrgUnitOptionDto[]>(`/platform/${path}/options`);

/** What a link opened the page with (`?status=pendingManager,pendingHr`), a stray value dropped. */
const statusesIn = (query: string): JobRequisitionStatus[] => {
  const asked = readList(new URLSearchParams(query), 'status');
  return JOB_REQUISITION_STATUSES.filter((status) => asked.includes(status));
};

export const JobRequisitionsListPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  // «هنخلي كل الفلترز multi»: several statuses and priorities, each ORed.
  const { search: query } = useLocation();
  const [statuses, setStatuses] = useState(() => statusesIn(query));
  const [priorities, setPriorities] = useState<JobRequisitionPriority[]>([]);
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState<RequisitionDraft | null>(null);

  const rows = useJobRequisitions({
    pageSize: MAX_PAGE_SIZE,
    ...(statuses.length === 0 ? {} : { status: statuses }),
    ...(priorities.length === 0 ? {} : { priority: priorities }),
    ...(search.trim() === '' ? {} : { search: search.trim() }),
  });
  const departments = useQuery({
    queryKey: ['org', 'departments'],
    queryFn: () => orgOptions('departments'),
  });

  const create = useCreateJobRequisition();

  const departmentName = (id: string): string => {
    const unit = (departments.data ?? []).find((option) => option.id === id);
    return unit === undefined ? '—' : localized(unit.name, locale);
  };

  const save = async (): Promise<void> => {
    if (draft === null || !isComplete(draft)) return;
    try {
      await create.mutateAsync(toCreate(draft));
      toast.success(t('hr.requisitions.created'));
      setDraft(null);
    } catch {
      toast.error(t('hr.requisitions.saveFailed'));
    }
  };

  return (
    <PageContainer>
      <PageHeader
        title={t('hr.requisitions.title')}
        actions={
          <Can permission="jobRequisition.create">
            <Button onClick={() => setDraft(emptyDraft())}>{t('hr.requisitions.new')}</Button>
          </Can>
        }
      />

      {/* The shared filter bar the other HR queues use: the search as wide as its hint, each filter
          as its name, several picks each («العرض بتاع الفلتر … يكون مظبوط ع كلام بظبط»). */}
      <FilterBar
        onClear={() => {
          setSearch('');
          setStatuses([]);
          setPriorities([]);
        }}
        hasActiveFilters={search.trim() !== '' || statuses.length > 0 || priorities.length > 0}
      >
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder={t('hr.requisitions.filters.search')}
          className={SEARCH_FITS_TEXT}
        />
        <MultiSelect
          label={t('hr.requisitions.columns.status')}
          value={statuses}
          onChange={(next) => setStatuses(next as JobRequisitionStatus[])}
          options={JOB_REQUISITION_STATUSES.map((value) => ({
            value,
            label: t(`hr.requisitions.status.${value}`),
          }))}
        />
        <MultiSelect
          label={t('hr.requisitions.columns.priority')}
          value={priorities}
          onChange={(next) => setPriorities(next as JobRequisitionPriority[])}
          options={JOB_REQUISITION_PRIORITIES.map((value) => ({
            value,
            label: t(`hr.requisitions.priority.${value}`),
          }))}
        />
      </FilterBar>

      <DataTable<JobRequisitionDto>
        rows={rows.data?.items ?? []}
        rowKey={(row) => row.id}
        loading={rows.isLoading}
        error={rows.error}
        onRetry={() => void rows.refetch()}
        empty={
          <EmptyState
            title={t('hr.requisitions.empty.title')}
            description={t('hr.requisitions.empty.body')}
          />
        }
        columns={[
          {
            key: 'code',
            header: t('hr.requisitions.columns.code'),
            render: (row) => (
              <Link className="font-medium text-brand-700" to={`/job-requisitions/${row.id}`}>
                {row.code}
              </Link>
            ),
          },
          {
            key: 'department',
            header: t('hr.requisitions.columns.department'),
            render: (row) => departmentName(row.departmentId),
          },
          {
            key: 'filled',
            header: t('hr.requisitions.columns.filled'),
            render: (row) =>
              `${toReaderNumeral(row.filledCount, locale)} / ${toReaderNumeral(row.quantity, locale)}`,
          },
          {
            key: 'priority',
            header: t('hr.requisitions.columns.priority'),
            render: (row) => t(`hr.requisitions.priority.${row.priority}`),
          },
          {
            key: 'neededBy',
            header: t('hr.requisitions.columns.neededBy'),
            render: (row) => (row.neededBy === null ? '—' : formatDate(row.neededBy, locale)),
          },
          {
            key: 'status',
            header: t('hr.requisitions.columns.status'),
            render: (row) => <RequisitionStatusBadge status={row.status} />,
          },
        ]}
      />

      <Dialog
        open={draft !== null}
        onClose={() => setDraft(null)}
        title={t('hr.requisitions.new')}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDraft(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              onClick={() => void save()}
              disabled={draft === null || !isComplete(draft) || create.isPending}
            >
              {t('common.save')}
            </Button>
          </div>
        }
      >
        {draft === null ? null : (
          <RequisitionForm draft={draft} onChange={setDraft} existing={null} />
        )}
      </Dialog>
    </PageContainer>
  );
};
