// The Employees Ready queue (A6/RW15) — candidates who ACCEPTED an offer and have not been
// converted into an Employee yet. It is read from a fact on the offer (`accepted` with no
// `hiredEmployeeId`) rather than from the absence of an Employee row, which is why the stage
// counter and this page can never disagree.
//
// Hiring copies the terms from the offer's immutable accepted snapshot, so this page only has to
// get HR to the right offer — on «عقد جديد», where the papers print and the hire follows (A28).
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { joinNameList, splitNameList, type JobOfferDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { Can, useCan } from '../../../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../../../platform/layout/PageContainer';
import { readList, writeList } from '../../../../../shared/lib/list-param';
import { useHealedGroupKeys } from '../../../../../shared/lib/useHealedGroupKeys';
import { groupChoicesOf } from '../lib/placement-filters';
import { DataTable, type Column } from '../../../../../shared/ui/DataTable';
import { Pagination } from '../../../../../shared/ui/Pagination';
import { Button } from '../../../../../shared/ui/Button';
import { formatDate } from '../../../../../shared/lib/format';
import {
  EmployeesReadyFilters,
  type EmployeesReadyFiltersState,
} from '../components/EmployeesReadyFilters';
import { useJobOffers } from '../../../recruitment/job-offers/api/job-offer-queries';
import {
  NO_MATCH,
  departmentIdsOf,
} from '../../../recruitment/job-offers/components/OfferFilters';
import { useOfferPlacementNames } from '../../../recruitment/job-offers/components/OfferPlacement';
import { useDepartmentReferenceOptions } from '../../../../organization/shared/references';
import { useRememberedFilters } from '../../../../../shared/lib/useRememberedFilters';
import { useTableSelection } from '../../../../../shared/ui/useTableSelection';
import { BulkActionBar } from '../../../../../shared/ui/BulkActionBar';
import { CandidateCodeDialog } from '../../../contracts/components/CandidateCodeDialog';
import { BulkPrintDialog } from '../../../contracts/components/BulkPrintDialog';
import { ReadyHeaderActions } from '../components/ReadyHeaderActions';

/** Remembered across visits: this screen's filters and view preferences. `page` is derived, never kept. */
const REMEMBERED_FILTERS = [
  'af',
  'at',
  'branch',
  'department',
  'job',
  'q',
  'size',
  'sort',
] as const;

const DEFAULT_PAGE_SIZE = 25;

/** Pure: the next order by code — smallest first, then largest first, then the list's own order. */
export const nextCodeSort = (current: 'asc' | 'desc' | null): 'asc' | 'desc' | null =>
  current === null ? 'asc' : current === 'asc' ? 'desc' : null;

export const EmployeesReadyPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const navigate = useNavigate();
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  // Every filter round-trips through the URL: deep-linkable, and a refresh restores the view.
  const filters: EmployeesReadyFiltersState = {
    search: sp.get('q') ?? '',
    branchId: readList(sp, 'branch'),
    // Group keys can be a unit's own name, which may hold a comma: a name list, commas escaped.
    department: splitNameList(sp.get('department') ?? ''),
    job: readList(sp, 'job'),
    acceptedFrom: sp.get('af') ?? '',
    acceptedTo: sp.get('at') ?? '',
  };
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;

  const sortParam = sp.get('sort');
  const codeSort = sortParam === 'employeeCode:asc' ? 'asc' : sortParam === 'employeeCode:desc' ? 'desc' : null;

  const patch = (updates: Record<string, string | null>, resetPage = false): void => {
    const next = new URLSearchParams(sp);
    for (const [key, val] of Object.entries(updates)) {
      if (val === null || val === '') next.delete(key);
      else next.set(key, val);
    }
    if (resetPage && !('page' in updates)) next.delete('page');
    setSp(next);
  };

  // Narrowing the result set moves the rows, so page 3 of the old set is meaningless — back to 1.
  const changeFilters = (nf: EmployeesReadyFiltersState): void =>
    patch(
      {
        q: nf.search || null,
        branch: writeList(nf.branchId),
        department: nf.department.length === 0 ? null : joinNameList(nf.department),
        job: writeList(nf.job),
        af: nf.acceptedFrom || null,
        at: nf.acceptedTo || null,
      },
      true,
    );

  // `hired: false` is a SERVER-side predicate — the same one the stage counter counts. Filtering
  // client-side would page over already-hired offers and make the page's totals disagree with the
  // badge, which is exactly the drift this queue exists to avoid.
  // Keyed on the whole query string, so every filter is part of the React Query key and two
  // different filter sets can never share a cache entry.
  const paramsKey = sp.toString();
  // A company department stands for its branch copies, in the branches picked when any are — the
  // job offers screen's own rule. The server filters the accepted terms by them.
  const { data: departmentOptions = [] } = useDepartmentReferenceOptions();
  // A department remembered from before it was linked to the company list, re-keyed.
  useHealedGroupKeys(
    [sp, setSp],
    [{ param: 'department', choices: groupChoicesOf(departmentOptions), read: splitNameList, write: joinNameList }],
  );
  const departmentIds = departmentIdsOf(filters.department, departmentOptions, filters.branchId);
  const placementNames = useOfferPlacementNames();
  const params = useMemo(
    () => ({
      page,
      pageSize,
      status: 'accepted',
      hired: false,
      search: filters.search,
      branchId: filters.branchId,
      // Until a department's branch copies are known, one that matches nothing — never everything.
      departmentId:
        filters.department.length === 0
          ? undefined
          : departmentIds.length > 0
            ? departmentIds
            : [NO_MATCH],
      jobTitleId: filters.job,
      respondedFrom: filters.acceptedFrom,
      respondedTo: filters.acceptedTo,
      // By the server, over everybody and not this page alone; no code comes last either way.
      sortBy: codeSort === null ? 'respondedAt' : 'employeeCode',
      sortDir: codeSort ?? ('desc' as const),
    }),
    [paramsKey, page, pageSize, departmentIds.join(',')],
  );
  const { data, isLoading, isError, error, refetch } = useJobOffers(params);
  const rows = data?.items ?? [];
  // A28 — «اعمل check box للناس … يظهرلي حاجه زي طباعه لكل المحدد»: tick people (or all on the
  // page), then print their papers in one go, each by their own job.
  const can = useCan();
  const selection = useTableSelection(rows.map((o) => o.id));
  const [printing, setPrinting] = useState(false);
  const [coding, setCoding] = useState<{ offerId: string; applicantName: string } | null>(null);

  const columns: Column<JobOfferDto>[] = [
    {
      key: 'applicant',
      header: t('employees.ready.columns.applicant'),
      render: (o) => (
        <span>{o.applicantName}</span>
      ),
    },
    // The code of «عقد جديد», typed here in a popup or there in its box: one record, one code.
    {
      key: 'employeeCode',
      header: t('contracts.candidate.employeeCode'),
      sortable: true,
      // «if someone already has code display the code and behind it make edit button».
      render: (o) => {
        const none = o.employeeCode == null;
        const mayType = can('contract.print');
        return (
          <span className="inline-flex items-center gap-2">
            {(!none || !mayType) && (
              <span className="font-mono text-xs" dir="ltr">
                {o.employeeCode ?? '—'}
              </span>
            )}
            {mayType && (
              <Button
                size="sm"
                variant="secondary"
                onClick={(e) => {
                  e.stopPropagation();
                  setCoding({ offerId: o.id, applicantName: o.applicantName });
                }}
                data-employee-code={o.id}
              >
                {t(none ? 'employees.ready.addCode' : 'common.edit')}
              </Button>
            )}
          </span>
        );
      },
    },
    {
      key: 'offer',
      header: t('employees.ready.columns.offer'),
      render: (o) => (
        <span className="font-mono text-xs" dir="ltr">
          {o.code ?? '—'}
        </span>
      ),
    },
    // «هنزودهها تحت جمب العرض و تاريخ القبول»: the department and job the person accepted.
    {
      key: 'department',
      header: t('offers.filters.department'),
      render: (o) => placementNames.department(o),
    },
    {
      key: 'job',
      header: t('offers.filters.job'),
      render: (o) => placementNames.job(o),
    },
    {
      key: 'acceptedAt',
      header: t('employees.ready.columns.acceptedAt'),
      render: (o) => (o.respondedAt === null ? '—' : formatDate(o.respondedAt, locale)),
    },
    {
      key: 'startDate',
      header: t('employees.ready.columns.startDate'),
      render: (o) =>
        o.acceptedSnapshot === null ? '—' : formatDate(o.acceptedSnapshot.terms.startDate, locale),
    },
    {
      key: 'actions',
      header: '',
      align: 'end',
      // A28 — the hire is no longer here: the candidate's papers are printed first, on «عقد جديد»,
      // and «تعيين» sits there beside the print, off until something was printed.
      render: (o) => (
        <Can permission="contract.print">
          <Button
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              navigate(`/contracts/new?offerId=${o.id}`);
            }}
            data-print-candidate={o.id}
          >
            {t('employees.ready.printPapers')}
          </Button>
        </Can>
      ),
    },
  ];

  // «ميكنش … السطر تكملتو تحت»: every cell and header on one line; a narrow screen scrolls sideways.
  const oneLineColumns = columns.map((c) => ({
    ...c,
    className: c.className ?? 'whitespace-nowrap',
    headerClassName: c.headerClassName ?? 'whitespace-nowrap',
  }));

  return (
    <PageContainer>
      <PageHeader
        title={t('employees.ready.title')}
        breadcrumbs={[{ label: t('employees.title'), to: '/employees' }, { label: t('employees.ready.title') }]}
        actions={<ReadyHeaderActions />}
      />

      <div className="space-y-4">
        <EmployeesReadyFilters value={filters} onChange={changeFilters} />

        <BulkActionBar count={selection.count} onClear={selection.clear}>
          <Can permission="contract.print">
            <Button size="sm" onClick={() => setPrinting(true)} data-bulk-print>
              {t('employees.ready.printSelected')}
            </Button>
          </Can>
        </BulkActionBar>

        <DataTable
          columns={oneLineColumns}
          rows={rows}
          rowKey={(o) => o.id}
          {...(can('contract.print') ? { selection } : {})}
          loading={isLoading}
          error={isError ? error : undefined}
          onRetry={() => void refetch()}
          {...(codeSort === null ? {} : { sort: { by: 'employeeCode', dir: codeSort } })}
          onSortChange={() => {
            const next = nextCodeSort(codeSort);
            const order = next === null ? null : `employeeCode:${next}`;
            patch({ sort: order }, true);
          }}
          empty={t('employees.ready.empty')}
          onRowClick={(o) => navigate(`/job-offers/${o.id}`)}
        />
        {data !== undefined && data.meta.totalItems > 0 && (
          <Pagination
            meta={data.meta}
            onPageChange={(p) => patch({ page: String(p) })}
            onPageSizeChange={(size) => patch({ size: String(size), page: null })}
          />
        )}
      </div>

      <CandidateCodeDialog person={coding} onClose={() => setCoding(null)} />

      <BulkPrintDialog
        ids={selection.ids}
        source="candidates"
        open={printing}
        onClose={() => setPrinting(false)}
        onPrinted={selection.clear}
      />
    </PageContainer>
  );
};
