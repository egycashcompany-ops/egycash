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
import {
  EDUCATION_LEVELS,
  MILITARY_STATUSES,
  joinNameList,
  splitNameList,
  type EducationLevel,
  type Locale,
  type MilitaryStatus,
  type SecurityEmployeeDto,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { useAppSelector } from '../../../store';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { Pagination } from '../../../shared/ui/Pagination';
import { BOARD_FRAME, BOARD_TABLE_FILL_LOW } from '../../../shared/ui/board-scroll';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { Input, Select } from '../../../shared/ui/form';
import { localized } from '../../../shared/lib/format';
import { securityDate } from '../lib/security-date';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import {
  useSecurityBranchOptions,
  useSecurityDepartmentOptions,
  useSecurityEmployeeFilterOptions,
  useSecurityEmployees,
  useSecurityJobTitleOptions,
} from '../api/security-queries';
import { departmentChoices, departmentIdsFor, optionsPresent } from '../lib/employee-filters';
import { SecurityStatusBadge } from '../components/SecurityStatusBadge';

/** Remembered across visits. `page` is derived, never kept — the register opens at the top. */
const REMEMBERED_FILTERS = [
  'branch',
  'dept',
  'job',
  'edu',
  'mil',
  'hiredFrom',
  'hiredTo',
  'q',
  'status',
  'size',
  'sort',
] as const;

/**
 * The search box shows in EVERY list, not only the long ones.
 *
 * The component's own default holds it back until seven options («only when the list is long
 * enough to earn its space»), which is right for a filter bar in general and wrong here: the owner
 * asked for a search in all of them, and the shortest list on this screen — five military states —
 * is still five words to read when you already know which one you want.
 */
const ALWAYS_SEARCHABLE = 1;

/** A comma list of ids or enum values. Names go through `splitNameList`, which escapes commas. */
const readList = (raw: string | null): string[] =>
  raw === null ? [] : raw.split(',').filter((part) => part !== '');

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
  // Every placement and identity filter takes SEVERAL answers. The department is remembered by
  // NAME (its group key) rather than by id, so a link kept from last month still asks for
  // «الصراف الآلى» after a branch copy of it was added, split or closed.
  const branchIds = readList(sp.get('branch'));
  const departmentKeys = splitNameList(sp.get('dept') ?? '');
  const jobTitleIds = readList(sp.get('job'));
  const educationLevels = readList(sp.get('edu')) as EducationLevel[];
  const militaryStatuses = readList(sp.get('mil')) as MilitaryStatus[];
  // The one RANGE on the bar: «تاريخ التعيين من / إلى». Spelled in the URL as the query spells
  // them, because a register with a birth date on it must not claim the bare `from`/`to`.
  const hiredFrom = sp.get('hiredFrom') ?? '';
  const hiredTo = sp.get('hiredTo') ?? '';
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

  // What the register actually holds — the lists the filters offer. One read per screen: they do
  // not move as the reader filters, by design (options that shrank under a filter would take away
  // the pick somebody is reading), so there is nothing to refetch on a page turn.
  const held = useSecurityEmployeeFilterOptions();
  const departments = useSecurityDepartmentOptions();
  const branches = useSecurityBranchOptions();
  const jobTitles = useSecurityJobTitleOptions();

  const departmentPicks = useMemo(
    () => departmentChoices(departments.data ?? [], held.data?.departmentIds ?? []),
    [departments.data, held.data],
  );
  const branchPicks = useMemo(
    () => optionsPresent(branches.data ?? [], held.data?.branchIds ?? []),
    [branches.data, held.data],
  );
  const jobPicks = useMemo(
    () => optionsPresent(jobTitles.data ?? [], held.data?.jobTitleIds ?? []),
    [jobTitles.data, held.data],
  );

  // A company department is one record per branch, so the picks expand to every copy behind them.
  const departmentIds = useMemo(
    () => departmentIdsFor(departments.data ?? [], held.data?.departmentIds ?? [], departmentKeys),
    [departments.data, held.data, sp.get('dept')],
  );

  const params = useMemo(
    () => ({
      page,
      pageSize,
      sortBy: sort.by,
      sortDir: sort.dir,
      search: search || undefined,
      status: (status === 'employed' || status === 'exited' ? status : 'all') as
        'employed' | 'exited' | 'all',
      ...(branchIds.length === 0 ? {} : { branchId: branchIds }),
      ...(departmentIds.length === 0 ? {} : { departmentId: departmentIds }),
      ...(jobTitleIds.length === 0 ? {} : { jobTitleId: jobTitleIds }),
      ...(educationLevels.length === 0 ? {} : { educationLevel: educationLevels }),
      ...(militaryStatuses.length === 0 ? {} : { militaryStatus: militaryStatuses }),
      ...(hiredFrom === '' ? {} : { hiredFrom }),
      ...(hiredTo === '' ? {} : { hiredTo }),
    }),
    [paramsKey, departmentIds],
  );
  const { data, isLoading, isError, error, refetch } = useSecurityEmployees(params);

  const branchName = useMemo(() => {
    const map = new Map<string, string>();
    for (const branch of branches.data ?? []) map.set(branch.id, localized(branch.name, locale));
    return map;
  }, [branches.data, locale]);

  // Every branch copy by its own id — the column prints the person's OWN department, which is
  // «الصراف الآلى» of their branch, not the company group the filter folds them into.
  const departmentName = useMemo(() => {
    const map = new Map<string, string>();
    for (const unit of departments.data ?? []) map.set(unit.id, localized(unit.name, locale));
    return map;
  }, [departments.data, locale]);

  const jobTitleName = useMemo(() => {
    const map = new Map<string, string>();
    for (const title of jobTitles.data ?? []) map.set(title.id, localized(title.name, locale));
    return map;
  }, [jobTitles.data, locale]);

  const columns: Column<SecurityEmployeeDto>[] = [
    {
      key: 'name',
      header: t('security.employees.columns.name'),
      sortable: true,
      render: (row) => row.fullNameAr,
    },
    {
      // The code sits IMMEDIATELY after the name, here and in every other security register
      // («خليه عمود لوحده بعد الاسم في كل الجداول», 2026-12-13): the name is what a reader looks
      // for and the code is what they check it against, so the two have to be read together.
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
      key: 'status',
      header: t('security.employees.columns.status'),
      render: (row) => <SecurityStatusBadge status={row.status} />,
    },
    {
      // «الإدارة» before «الوظيفة», as the owner asked: the two read together — an employee's
      // place in the company, then what they do in it.
      key: 'department',
      header: t('security.employees.columns.department'),
      render: (row) =>
        row.departmentId === null ? DASH : (departmentName.get(row.departmentId) ?? DASH),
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
          <span className="tabular-nums">{securityDate(row.birthDate)}</span>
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
      // A written address, so it wraps where every other cell on this row does not.
      className: 'whitespace-normal',
      render: (row) => row.address ?? DASH,
    },
    {
      // LAST, as the owner asked. The table keeps its per-column floor (`DataTable`'s 7.5rem),
      // so the twelfth column widens the table and scrolls rather than squeezing the eleven
      // beside it — which is «مع المحافظة على المسافات بين كل عمود و عمود».
      key: 'hiredAt',
      header: t('security.employees.columns.hiredAt'),
      render: (row) =>
        row.hiredAt === null ? (
          DASH
        ) : (
          <span className="tabular-nums">{securityDate(row.hiredAt)}</span>
        ),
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
          hasActiveFilters={
            search !== '' ||
            status !== '' ||
            branchIds.length > 0 ||
            departmentKeys.length > 0 ||
            jobTitleIds.length > 0 ||
            educationLevels.length > 0 ||
            militaryStatuses.length > 0 ||
            hiredFrom !== '' ||
            hiredTo !== ''
          }
          onClear={() =>
            patch({
              q: null,
              status: null,
              branch: null,
              dept: null,
              job: null,
              edu: null,
              mil: null,
              hiredFrom: null,
              hiredTo: null,
            })
          }
        >
          <SearchInput
            value={search}
            onChange={(value) => patch({ q: value || null })}
            placeholder={t('security.employees.searchPlaceholder')}
            aria-label={t('security.employees.searchPlaceholder')}
            className="w-64"
          />
          {/* The one single-value filter on the bar: three choices, and «الجميع» is already every
              state, so a list of ticks would offer the same question twice. */}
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
          <MultiSelect
            label={t('security.employees.columns.branch')}
            value={branchIds}
            onChange={(next) => patch({ branch: next.join(',') || null })}
            options={branchPicks.map((b) => ({ value: b.id, label: localized(b.name, locale) }))}
            searchThreshold={ALWAYS_SEARCHABLE}
          />
          {/* Remembered by NAME, and a pick stands for every branch copy of that department. */}
          <MultiSelect
            label={t('security.employees.columns.department')}
            value={departmentKeys}
            onChange={(next) => patch({ dept: next.length === 0 ? null : joinNameList(next) })}
            options={departmentPicks.map((d) => ({
              value: d.key,
              label: localized(d.name, locale),
            }))}
            searchThreshold={ALWAYS_SEARCHABLE}
          />
          <MultiSelect
            label={t('security.employees.columns.jobTitle')}
            value={jobTitleIds}
            onChange={(next) => patch({ job: next.join(',') || null })}
            options={jobPicks.map((j) => ({ value: j.id, label: localized(j.name, locale) }))}
            searchThreshold={ALWAYS_SEARCHABLE}
          />
          {/* The two identity lists are enums, so they are offered in the DECLARED order the
              server sends them in — a qualification is a ladder and reads wrong alphabetically. */}
          <MultiSelect
            label={t('security.employees.columns.education')}
            value={educationLevels}
            onChange={(next) => patch({ edu: next.join(',') || null })}
            options={(held.data?.educationLevels ?? EDUCATION_LEVELS).map((level) => ({
              value: level,
              label: t(`applicants.education.${level}`),
            }))}
            searchThreshold={ALWAYS_SEARCHABLE}
          />
          <MultiSelect
            label={t('security.employees.columns.military')}
            value={militaryStatuses}
            onChange={(next) => patch({ mil: next.join(',') || null })}
            options={(held.data?.militaryStatuses ?? MILITARY_STATUSES).map((state) => ({
              value: state,
              label: t(`applicants.military.${state}`),
            }))}
            searchThreshold={ALWAYS_SEARCHABLE}
          />
          {/* The hire date is a SPAN, so it is two boxes rather than a list of ticks — the days
              between the bounds are not values anybody picks. Each box in its own label, as this
              app's other registers write theirs: the label sizes to the box rather than the box
              taking the bar's width, and names itself on screen from `sm`.

              Each box CAPS THE OTHER (`max`/`min`), so the picker itself refuses a range that runs
              backwards and the reader never sends one. */}
          <label className="flex items-center gap-1.5 text-sm text-slate-500">
            <span className="hidden whitespace-nowrap sm:inline">
              {t('security.employees.filters.hiredFrom')}
            </span>
            <Input
              type="date"
              dir="ltr"
              aria-label={t('security.employees.filters.hiredFrom')}
              value={hiredFrom}
              {...(hiredTo === '' ? {} : { max: hiredTo })}
              onChange={(e) => patch({ hiredFrom: e.target.value || null })}
              className="w-auto"
            />
          </label>
          <label className="flex items-center gap-1.5 text-sm text-slate-500">
            <span className="hidden whitespace-nowrap sm:inline">
              {t('security.employees.filters.hiredTo')}
            </span>
            <Input
              type="date"
              dir="ltr"
              aria-label={t('security.employees.filters.hiredTo')}
              value={hiredTo}
              {...(hiredFrom === '' ? {} : { min: hiredFrom })}
              onChange={(e) => patch({ hiredTo: e.target.value || null })}
              className="w-auto"
            />
          </label>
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
            /* Every cell on one line, each column as wide as what it holds — «كل حاجه تاخد
               مساحتها», 2026-12-13. The columns that hold a sentence say so for themselves. */
            nowrap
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
