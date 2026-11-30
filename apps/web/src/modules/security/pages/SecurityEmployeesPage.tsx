// «بيانات الموظف الرئيسية» — the security department's register of the company's people
// (security-module-design §2.1, SEC-1b).
//
// The nine columns of the owner's sheet, minus one: «موقف السلاح» is answered by the weapon
// licences SEC-3 introduces, and a column that always said «—» would teach the reader to ignore
// it. Everything else here is HR's, read through the security department's own grant — a security
// clerk needs no HR permission to see the people they extract licences for.
//
// THE NATIONAL ID IS THE REASON THIS SCREEN IS NOT AN HR SCREEN. It arrives masked
// (`290*******4567`) for whoever holds `securityEmployee.view`, and in full only for
// `securityEmployee.viewSensitive`. The server decides which; this page never unmasks anything
// and never asks whether it may — it prints what it was handed and marks the full ones so the
// reader knows what they are looking at.
//
// Read-only, like the endpoint behind it: a person is changed in HR, never from here.
import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { type Locale, type SecurityEmployeeDto } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { useAppSelector } from '../../../store';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { Pagination } from '../../../shared/ui/Pagination';
import { BOARD_FRAME, BOARD_TABLE_FILL_LOW } from '../../../shared/ui/board-scroll';
import { Select } from '../../../shared/ui/form';
import { formatDate, localized } from '../../../shared/lib/format';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import {
  useSecurityBranchOptions,
  useSecurityEmployees,
  useSecurityJobTitleOptions,
} from '../api/security-queries';
import { SecurityStatusBadge } from '../components/SecurityStatusBadge';

/** Remembered across visits. `page` is derived, never kept — the register opens at the top. */
const REMEMBERED_FILTERS = ['branch', 'q', 'status', 'size', 'sort'] as const;

const DEFAULT_PAGE_SIZE = 25;

/** An absent fact prints as an em dash, never as an empty cell that reads like a bug. */
const DASH = '—';

export const SecurityEmployeesPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const search = sp.get('q') ?? '';
  // Everybody by default: a licence outlives the employment, so the leavers belong on this
  // register as much as the current guards do.
  const status = sp.get('status') ?? '';
  const branchId = sp.get('branch') ?? '';
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;
  const [sortByRaw, sortDirRaw] = (sp.get('sort') ?? 'name:asc').split(':');
  const sort = {
    by: sortByRaw === 'code' ? 'code' : 'name',
    dir: sortDirRaw === 'desc' ? 'desc' : 'asc',
  } as { by: 'name' | 'code'; dir: 'asc' | 'desc' };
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
    const dir = sort.by === by && sort.dir === 'asc' ? 'desc' : 'asc';
    patch({ sort: `${by}:${dir}` }, false);
  };

  const params = useMemo(
    () => ({
      page,
      pageSize,
      sortBy: sort.by,
      sortDir: sort.dir,
      search: search || undefined,
      status: (status === 'employed' || status === 'exited' ? status : 'all') as
        | 'employed'
        | 'exited'
        | 'all',
      branchId: branchId || undefined,
    }),
    [paramsKey],
  );
  const { data, isLoading, isError, error, refetch } = useSecurityEmployees(params);

  const branches = useSecurityBranchOptions();
  const branchName = useMemo(() => {
    const map = new Map<string, string>();
    for (const branch of branches.data ?? []) map.set(branch.id, localized(branch.name, locale));
    return map;
  }, [branches.data, locale]);

  const jobTitles = useSecurityJobTitleOptions();
  const jobTitleName = useMemo(() => {
    const map = new Map<string, string>();
    for (const title of jobTitles.data ?? []) map.set(title.id, localized(title.name, locale));
    return map;
  }, [jobTitles.data, locale]);

  const columns: Column<SecurityEmployeeDto>[] = [
    {
      key: 'code',
      header: t('security.employees.columns.code'),
      sortable: true,
      render: (row) => (
        <span className="font-mono text-xs" dir="ltr">
          {row.code}
        </span>
      ),
    },
    {
      key: 'name',
      header: t('security.employees.columns.name'),
      sortable: true,
      render: (row) => row.fullNameAr,
    },
    {
      key: 'status',
      header: t('security.employees.columns.status'),
      render: (row) => <SecurityStatusBadge status={row.status} />,
    },
    {
      key: 'jobTitle',
      header: t('security.employees.columns.jobTitle'),
      render: (row) =>
        row.jobTitleId === null ? DASH : (jobTitleName.get(row.jobTitleId) ?? DASH),
    },
    {
      key: 'educationLevel',
      header: t('security.employees.columns.education'),
      render: (row) =>
        row.educationLevel === null ? DASH : t(`applicants.education.${row.educationLevel}`),
    },
    {
      key: 'nationalId',
      header: t('security.employees.columns.nationalId'),
      render: (row) =>
        row.nationalId === null ? (
          DASH
        ) : (
          // Always LTR and tabular: a national ID is a number, and a right-to-left run would
          // print its digit groups in the wrong order.
          <span
            className={
              row.nationalIdUnmasked
                ? 'font-mono text-xs tabular-nums'
                : 'font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400'
            }
            dir="ltr"
            title={
              row.nationalIdUnmasked ? undefined : t('security.employees.nationalIdMaskedHint')
            }
          >
            {row.nationalId}
          </span>
        ),
    },
    {
      key: 'birthDate',
      header: t('security.employees.columns.birthDate'),
      render: (row) =>
        row.birthDate === null ? (
          DASH
        ) : (
          <span className="tabular-nums">{formatDate(row.birthDate, locale)}</span>
        ),
    },
    {
      key: 'military',
      header: t('security.employees.columns.military'),
      render: (row) =>
        row.militaryStatus === null ? DASH : t(`applicants.military.${row.militaryStatus}`),
    },
    {
      key: 'branch',
      header: t('security.employees.columns.branch'),
      render: (row) => (row.branchId === null ? DASH : (branchName.get(row.branchId) ?? DASH)),
    },
    {
      key: 'address',
      header: t('security.employees.columns.address'),
      render: (row) => row.address ?? DASH,
    },
  ];

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME}>
        <PageHeader
          title={t('security.nav.employees')}
          breadcrumbs={[
            { label: t('security.module.title'), to: '/security' },
            { label: t('security.nav.employees') },
          ]}
        />
        {/* Said once, above the table, rather than on every masked cell: the reader is told why
            the column looks the way it does, and whoever may read it in full is not nagged. */}
        {!can('securityEmployee.viewSensitive') && (
          <p className="px-4 pb-2 text-xs text-slate-500 dark:text-slate-400">
            {t('security.employees.nationalIdMaskedHint')}
          </p>
        )}
        <FilterBar
          hasActiveFilters={search !== '' || status !== '' || branchId !== ''}
          onClear={() => patch({ q: null, status: null, branch: null })}
        >
          <SearchInput
            value={search}
            onChange={(value) => patch({ q: value || null })}
            placeholder={t('security.employees.searchPlaceholder')}
            aria-label={t('security.employees.searchPlaceholder')}
            className="w-64"
          />
          <Select
            aria-label={t('security.employees.columns.status')}
            value={status}
            onChange={(e) => patch({ status: e.target.value || null })}
            className="w-auto"
          >
            <option value="">{t('security.employees.filterAll')}</option>
            <option value="employed">{t('security.employees.filterEmployed')}</option>
            <option value="exited">{t('security.employees.filterExited')}</option>
          </Select>
          <Select
            aria-label={t('security.employees.columns.branch')}
            value={branchId}
            onChange={(e) => patch({ branch: e.target.value || null })}
            className="w-auto"
          >
            <option value="">{t('security.employees.allBranches')}</option>
            {(branches.data ?? []).map((branch) => (
              <option key={branch.id} value={branch.id}>
                {localized(branch.name, locale)}
              </option>
            ))}
          </Select>
        </FilterBar>

        <div className={BOARD_TABLE_FILL_LOW}>
          <DataTable
            columns={columns}
            rows={data?.items ?? []}
            rowKey={(row) => row.employeeId}
            loading={isLoading}
            error={isError ? error : undefined}
            onRetry={() => void refetch()}
            sort={sort}
            onSortChange={changeSort}
            empty={t('security.employees.empty')}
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
