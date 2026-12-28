// Employees list — the registry's daily view. Defaults to EMPLOYED people (probation / active /
// on leave / suspended); exited employees appear via the explicit view filter (frozen design
// §8). Search covers employee code, applicant code, and name. Entry points: hire from an
// accepted offer + Direct Registration (D4).
import { lazy, Suspense, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  cairoYmd,
  joinNameList,
  splitNameList,
  EMPLOYEE_ACCOUNT_FILTERS,
  EMPLOYEE_ACTIVATION_FILTERS,
  EMPLOYEE_ATTENTION_FILTERS,
  EMPLOYEE_ID_CARD_FILTERS,
  EMPLOYEE_ORIGINS,
  EMPLOYEE_STATUSES,
  type EmployeeAccountFilter,
  type EmployeeActivationFilter,
  type EmployeeIdCardFilter,
  type EmployeeOrigin,
  type EmployeeStatus,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { Can, useCan } from '../../../../../platform/rbac/Can';
import { LoadingState } from '../../../../../shared/ui/states/LoadingState';
import { PageContainer, PageHeader } from '../../../../../platform/layout/PageContainer';
import { DataTable } from '../../../../../shared/ui/DataTable';
import { Pagination } from '../../../../../shared/ui/Pagination';
import { Button } from '../../../../../shared/ui/Button';
import { FilterBar } from '../../../../../shared/ui/FilterBar';
import { SearchInput } from '../../../../../shared/ui/SearchInput';
import { Select } from '../../../../../shared/ui/form';
import { MultiSelect } from '../../../../../shared/ui/MultiSelect';
import { readList, writeList } from '../../../../../shared/lib/list-param';
import { useHealedGroupKeys } from '../../../../../shared/lib/useHealedGroupKeys';
import { SEARCH_FITS_TEXT } from '../../../recruitment/job-offers/components/OfferFilters';
import { DownloadIcon, PlusIcon, UploadIcon } from '../../../../../shared/ui/icons';
import { toast } from '../../../../../shared/ui/toast/toast-store';
import { errorMessage } from '../../../../../shared/lib/errors';
import { saveBlob } from '../../../../../shared/lib/api-client';
import { buildXlsx, xlsxFilename } from '../../../../../shared/lib/xlsx-writer';
import { useEmployees } from '../api/employee-queries';
import { IdCardDialog } from '../id-card/IdCardDialog';
import { type EmployeeDto } from '@ecms/contracts';
// Its own chunk: the dialog pulls in the whole report renderer, and nobody who never uploads a
// roster should pay for it on every visit to the list.
const RosterImportDialog = lazy(() =>
  import('../components/RosterImportDialog').then((m) => ({ default: m.RosterImportDialog })),
);
// The face search behind it is loaded only when the dialog opens.
const BulkPhotoUploadDialog = lazy(() =>
  import('../components/BulkPhotoUploadDialog').then((m) => ({ default: m.BulkPhotoUploadDialog })),
);
import { employeeColumns } from '../lib/employee-columns';
import { employeesExcelOf } from '../lib/employees-excel';
import {
  NO_MOVEMENT,
  attentionOf,
  hasMovement,
  movementOf,
  movementParams,
  movementQuery,
} from '../lib/follow-up-filters';
import { MovementFilterFields } from '../components/MovementFilterFields';
import {
  departmentGroupsIn,
  departmentIdsFor,
  groupChoicesOf,
  hasPlacementFilter,
  jobTitlesIn,
  keepJobTitlesAfter,
  prunePlacement,
  sectionGroupsIn,
  sectionIdsFor,
  type PlacementSelection,
} from '../lib/placement-filters';
import {
  useBranchOptions,
  useDepartmentReferenceOptions,
  useJobTitleReferenceOptions,
  useSectionReferenceOptions,
} from '../../../../organization/shared/references';
import { exportEmployees, type EmployeeListParams } from '../api/employee-api';
import { useRememberedFilters } from '../../../../../shared/lib/useRememberedFilters';

/** The ID card states, in the order the filter offers them. */
const ID_CARD_ORDER: readonly EmployeeIdCardFilter[] = ['received', 'awaiting', 'receipt', 'never'];
const ID_CARD_LABEL: Record<EmployeeIdCardFilter, string> = {
  received: 'employees.filters.idCardReceived',
  awaiting: 'employees.filters.idCardAwaiting',
  receipt: 'employees.filters.idCardWaitingEmployee',
  never: 'employees.filters.idCardNever',
};

/** The account's two filters, in the words their columns print (`AccountState`). */
const ACCOUNT_LABEL: Record<EmployeeAccountFilter, string> = {
  hasAccount: 'employees.accountState.hasAccount',
  noAccount: 'employees.accountState.noAccount',
};
const ACTIVATION_LABEL: Record<EmployeeActivationFilter, string> = {
  activated: 'employees.account.status.activated',
  notActivated: 'employees.accountState.notActivated',
};

/** The picks of a list param that the vocabulary carries — an old link's stray value is dropped. */
const known = <T extends string>(picked: readonly string[], vocabulary: readonly T[]): T[] =>
  picked.filter((v): v is T => (vocabulary as readonly string[]).includes(v));

/** Remembered across visits: this screen's filters and view preferences. `page` is derived, never kept. */
const REMEMBERED_FILTERS = [
  'q',
  'status',
  'branch',
  'opbranch',
  'dept',
  'section',
  'job',
  'origin',
  'size',
  'sort',
  'view',
  'account',
  'activation',
  'idcard',
  'attention',
] as const;

const DEFAULT_PAGE_SIZE = 25;
/**
 * `toSettle` (P-HR-17) is a fourth VIEW rather than a fourth screen.
 *
 * It asks the same question this page exists for — which people? — narrowed to leavers whose
 * settlement has not happened, and it is gated by the compensation key. A page of its own would
 * have needed either a new permission or `employee.viewCompensation` re-pointed away from the
 * employee file, where compensation is actually administered.
 */
type View = 'employed' | 'exited' | 'all' | 'toSettle';

// Its own chunk, like every additive surface: nobody who never opens it pays for it.
const SettlementQueueTable = lazy(() =>
  import('../../../settlement/components/SettlementQueueTable').then((m) => ({
    default: m.SettlementQueueTable,
  })),
);

export const EmployeesListPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const navigate = useNavigate();
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const canSettle = can('employee.viewCompensation');
  const [importOpen, setImportOpen] = useState(false);
  const [photosOpen, setPhotosOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [cardOf, setCardOf] = useState<EmployeeDto | null>(null);
  // «هنخلي كل الفلترز multi زي checkbox كدا اقدر اختار اكتر من حاجه»: every filter is a comma list
  // in the URL, its picks ORed. A value the vocabulary does not carry (an old link) is dropped
  // rather than emptying the table.
  const idCards = known(readList(sp, 'idcard'), EMPLOYEE_ID_CARD_FILTERS);
  const accounts = known(readList(sp, 'account'), EMPLOYEE_ACCOUNT_FILTERS);
  const activations = known(readList(sp, 'activation'), EMPLOYEE_ACTIVATION_FILTERS);
  // «زود فلتر للموظفين الخارجيين» — how the person entered the registry, external among them.
  const origins = known(readList(sp, 'origin'), EMPLOYEE_ORIGINS);
  const attention = attentionOf(readList(sp, 'attention'));
  // When somebody came or left is what one figure of the HR home page asks about: not remembered.
  const movement = movementOf({
    hiredFrom: sp.get('hiredfrom'),
    hiredTo: sp.get('hiredto'),
    leftFrom: sp.get('leftfrom'),
    leftTo: sp.get('leftto'),
    exitTypes: readList(sp, 'exittype'),
    service: readList(sp, 'service'),
  });
  const search = sp.get('q') ?? '';
  // «فرع التشغيل»: where the people work today, apart from the branch they are appointed to. Its own
  // filter, outside the placement cascade — departments and sections belong to the appointment.
  const operatingBranchIds = readList(sp, 'opbranch');
  const statuses = known(readList(sp, 'status'), EMPLOYEE_STATUSES);
  // `dept` and `section` hold GROUP keys — a company-wide department, not one branch's copy of it.
  const placement: PlacementSelection = {
    branchIds: readList(sp, 'branch'),
    // A GROUP key can be a unit's own name (`groupKeyOf`), and a name may hold a comma — so these two
    // travel as a name list, commas escaped, rather than a plain comma list.
    departmentKeys: splitNameList(sp.get('dept') ?? ''),
    sectionKeys: splitNameList(sp.get('section') ?? ''),
    jobTitleIds: readList(sp, 'job'),
  };
  const viewRaw = sp.get('view');
  // A caller without the compensation key falls back to the default view rather than seeing an
  // empty table they cannot be told the reason for — the server would refuse the read anyway.
  const view: View =
    viewRaw === 'exited' || viewRaw === 'all'
      ? viewRaw
      : viewRaw === 'toSettle' && canSettle
        ? 'toSettle'
        : 'employed';
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;
  const [sortByRaw, sortDirRaw] = (sp.get('sort') ?? 'hiredAt:desc').split(':');
  const sort = { by: sortByRaw ?? 'hiredAt', dir: sortDirRaw === 'asc' ? 'asc' : 'desc' } as {
    by: string;
    dir: 'asc' | 'desc';
  };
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

  const { data: branchOptions = [] } = useBranchOptions();
  const { data: departmentOptions = [] } = useDepartmentReferenceOptions();
  const { data: sectionOptions = [] } = useSectionReferenceOptions();
  // A department or section remembered from before it was linked to the company list, re-keyed.
  useHealedGroupKeys(
    [sp, setSp],
    [
      {
        param: 'dept',
        choices: groupChoicesOf(departmentOptions),
        read: splitNameList,
        write: joinNameList,
      },
      {
        param: 'section',
        choices: groupChoicesOf(sectionOptions),
        read: splitNameList,
        write: joinNameList,
      },
    ],
  );
  const { data: jobTitleOptions = [] } = useJobTitleReferenceOptions();

  // The ids a chosen group stands for, narrowed to the chosen site. Memoised so the query key does
  // not change on every render — the list would refetch for nothing.
  const branchKey = placement.branchIds.join(',');
  const departmentKey = placement.departmentKeys.join(',');
  const sectionKey = placement.sectionKeys.join(',');
  const departmentIds = useMemo(
    () => departmentIdsFor(departmentOptions, placement),
    [departmentOptions, branchKey, departmentKey],
  );
  const sectionIds = useMemo(
    () => sectionIdsFor(sectionOptions, departmentOptions, placement),
    [sectionOptions, departmentOptions, branchKey, departmentKey, sectionKey],
  );

  const params = useMemo<EmployeeListParams>(
    () => ({
      page,
      pageSize,
      sortBy: sort.by,
      sortDir: sort.dir,
      search,
      // The view filter: employed (default) / exited / all — status narrows within the view.
      ...(view === 'employed' ? { employed: true } : view === 'exited' ? { employed: false } : {}),
      ...(statuses.length === 0 ? {} : { status: statuses }),
      // The registry already filters on all four (`ListEmployeesQuery`), so narrowing is one query,
      // not a client-side pass over a page — the count under the bar stays the server's own.
      //
      // A department is one record per branch, so «الأمن» company-wide is every branch copy of it:
      // the chosen groups are expanded to their ids here, narrowed to the chosen sites when any are.
      ...(placement.branchIds.length === 0 ? {} : { branchId: placement.branchIds }),
      ...(operatingBranchIds.length === 0 ? {} : { operatingBranchId: operatingBranchIds }),
      ...(departmentIds.length === 0 ? {} : { departmentId: departmentIds }),
      ...(sectionIds.length === 0 ? {} : { sectionId: sectionIds }),
      ...(placement.jobTitleIds.length === 0 ? {} : { jobTitleId: placement.jobTitleIds }),
      ...(origins.length === 0 ? {} : { origin: origins }),
      ...(accounts.length === 0 ? {} : { account: accounts }),
      ...(activations.length === 0 ? {} : { activation: activations }),
      ...(idCards.length === 0 ? {} : { idCard: idCards }),
      ...(attention.length === 0 ? {} : { attention }),
      ...movementQuery(movement),
    }),
    [paramsKey, departmentIds, sectionIds],
  );

  // The queue is served by its own endpoint, so the employees read stands down while it is open.
  const { data, isLoading, isError, error, refetch } = useEmployees(params, view !== 'toSettle');
  const rows = data?.items ?? [];

  /** «استخراج البيانات Excel»: everybody the filters match, in the screen's order, not one page. */
  const exportExcel = async (): Promise<void> => {
    if (exporting) return;
    setExporting(true);
    try {
      const { rows: people } = await exportEmployees({
        ...params,
        page: undefined,
        pageSize: undefined,
      });
      saveBlob(
        buildXlsx(employeesExcelOf(people, t, locale)),
        xlsxFilename(t('employees.module.title'), cairoYmd(new Date())),
      );
    } catch (failure) {
      toast.error(errorMessage(failure, locale));
    } finally {
      setExporting(false);
    }
  };

  /** The queue takes only the filters it actually supports — search and paging, nothing invented. */
  const queueParams = useMemo(
    () => ({ page, pageSize, ...(search === '' ? {} : { search }) }),
    [paramsKey],
  );

  const columns = useMemo(() => employeeColumns(t, locale, setCardOf), [t, locale]);

  // "Active" means anything a reader changed from how the screen opens: the default view is not a
  // filter to them, it is the screen. Clearing puts every remembered parameter back to that.
  const hasActiveFilters =
    search !== '' ||
    statuses.length > 0 ||
    view !== 'employed' ||
    hasPlacementFilter(placement) ||
    operatingBranchIds.length > 0 ||
    origins.length > 0 ||
    accounts.length > 0 ||
    activations.length > 0 ||
    idCards.length > 0 ||
    attention.length > 0 ||
    hasMovement(movement);
  const clearFilters = (): void =>
    patch({
      q: null,
      status: null,
      view: null,
      branch: null,
      opbranch: null,
      dept: null,
      section: null,
      job: null,
      origin: null,
      account: null,
      activation: null,
      idcard: null,
      attention: null,
      ...movementParams(NO_MOVEMENT),
    });

  // One fetch of each catalog, narrowed in the browser. All four endpoints are authenticated but
  // NOT gated by the unit's `view` permission, so the filters populate for anybody who may read the
  // employee list — and they are paged to exhaustion server-side, so a deployment with 142 job
  // titles offers 142 of them.

  const departments = useMemo(
    () => departmentGroupsIn(departmentOptions, placement.branchIds),
    [departmentOptions, branchKey],
  );
  const sections = useMemo(
    () => sectionGroupsIn(sectionOptions, departmentOptions, placement),
    [sectionOptions, departmentOptions, branchKey, departmentKey],
  );
  // The jobs placed under the chosen departments and sections (ADR-038) — every job when neither
  // is chosen.
  const jobTitles = useMemo(
    () => jobTitlesIn(jobTitleOptions, placement, placement.jobTitleIds),
    [jobTitleOptions, departmentKey, sectionKey, placement.jobTitleIds.join(',')],
  );

  /**
   * Change one placement filter and drop whatever no longer sits under it.
   *
   * Pruning happens HERE and not on render: the catalogs load asynchronously, and pruning against a
   * list that has not arrived would erase a selection restored from the URL the moment the page
   * opened.
   */
  const setPlacement = (part: Partial<PlacementSelection>): void => {
    const pruned = prunePlacement({ ...placement, ...part }, departmentOptions, sectionOptions);
    // A job pick is dropped only when the departments or sections moved — never by ticking a job.
    const before = prunePlacement(placement, departmentOptions, sectionOptions);
    const next = { ...pruned, jobTitleIds: keepJobTitlesAfter(before, pruned, jobTitleOptions) };
    patch({
      branch: writeList(next.branchIds),
      dept: next.departmentKeys.length === 0 ? null : joinNameList(next.departmentKeys),
      section: next.sectionKeys.length === 0 ? null : joinNameList(next.sectionKeys),
      job: writeList(next.jobTitleIds),
    });
  };

  // The row count the table is standing on: the whole list when nothing is narrowed, the narrowed
  // total otherwise. It is the server's count for this exact query, so it never disagrees with
  // the pagination beneath it. The settlement queue is another endpoint with its own count, so
  // the number is withheld there rather than shown wrong.
  const rowCount =
    view !== 'toSettle' && data !== undefined ? (
      <span className="whitespace-nowrap text-xs tabular-nums text-slate-500 dark:text-slate-400">
        {t('employees.list.count', { count: data.meta.totalItems })}
      </span>
    ) : undefined;

  return (
    <PageContainer>
      <PageHeader
        title={t('employees.module.title')}
        breadcrumbs={[{ label: t('employees.module.title') }]}
        actions={
          <div className="flex flex-wrap items-center justify-end gap-2">
            {/* Not over the settlement queue: another endpoint, whose rows this file does not hold. */}
            {view !== 'toSettle' && (
              <Can permission="employee.export">
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<DownloadIcon className="h-4 w-4" />}
                  title={t('employees.export.hint')}
                  loading={exporting}
                  onClick={() => void exportExcel()}
                >
                  {t('employees.export.action')}
                </Button>
              </Can>
            )}
            {/* Next to Direct Registration, because both answer "how do people get into the
                registry" — one person at a time, or the whole roster at once. */}
            <Can permission="employee.importRoster">
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<UploadIcon className="h-4 w-4" />}
                onClick={() => setImportOpen(true)}
              >
                {t('employees.roster.action')}
              </Button>
            </Can>
            {/* «عايز أرفعهم دفع واحده»: every photo at once, by the code in each file's name. The
                photo write's own key, as on the profile. */}
            <Can permission="employee.editPersonal">
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<UploadIcon className="h-4 w-4" />}
                onClick={() => setPhotosOpen(true)}
              >
                {t('employees.photoBatch.action')}
              </Button>
            </Can>
            <Can permission="employee.registerDirect">
              <Button size="sm" variant="secondary" onClick={() => navigate('register')}>
                {t('employees.actions.registerDirect')}
              </Button>
            </Can>
            <Can permission="employee.create">
              <Button
                size="sm"
                leftIcon={<PlusIcon className="h-4 w-4" />}
                onClick={() => navigate('new')}
              >
                {t('employees.actions.create')}
              </Button>
            </Can>
          </div>
        }
      />

      <div className="space-y-4">
        <FilterBar onClear={clearFilters} hasActiveFilters={hasActiveFilters} trailing={rowCount}>
          {/* «العرض بتاع الفلتر و اللي جوه الفلتر يكون مظبوط ع كلام بظبط»: every control below is as
              wide as its own words — the search as its hint, the view as the view shown, each
              filter as its name (and the count once picked) — and none of them wraps. */}
          <SearchInput
            value={search}
            onChange={(v) => patch({ q: v || null })}
            placeholder={t('employees.list.searchPlaceholder')}
            className={SEARCH_FITS_TEXT}
          />
          {/* A VIEW, not a filter: it changes what the screen is — one answer at a time. */}
          <Select
            value={view}
            onChange={(e) =>
              patch({ view: e.target.value === 'employed' ? null : e.target.value, status: null })
            }
            className="[field-sizing:content]"
          >
            <option value="employed">{t('employees.view.employed')}</option>
            <option value="exited">{t('employees.view.exited')}</option>
            <option value="all">{t('employees.view.all')}</option>
            {/* Offered only to somebody who may read pay — it is a compensation surface. */}
            {canSettle && <option value="toSettle">{t('employees.view.toSettle')}</option>}
          </Select>
          {view !== 'exited' && view !== 'toSettle' && (
            <MultiSelect
              label={t('employees.filters.status')}
              value={statuses}
              onChange={(next) => patch({ status: writeList(next) })}
              options={EMPLOYEE_STATUSES.filter((s) =>
                view === 'employed' ? s !== 'exited' : true,
              ).map((s: EmployeeStatus) => ({ value: s, label: t(`employees.status.${s}`) }))}
            />
          )}
          {/*
            Placement, in the order the columns read: site → department → section, then job title.
            Each narrows the next: the job title offers the jobs placed under the chosen departments
            and sections (ADR-038).

            Withheld in the settlement queue, which is a different endpoint and takes none of them —
            offering a filter that would be ignored is worse than not offering it.
          */}
          {view !== 'toSettle' && (
            <>
              <MultiSelect
                label={t('employees.columns.branch')}
                value={placement.branchIds}
                onChange={(branchIds) => setPlacement({ branchIds })}
                options={branchOptions.map((b) => ({ value: b.id, label: b.name[locale] }))}
              />
              <MultiSelect
                label={t('employees.columns.operatingBranch')}
                value={operatingBranchIds}
                onChange={(ids) => patch({ opbranch: writeList(ids) })}
                options={branchOptions.map((b) => ({ value: b.id, label: b.name[locale] }))}
              />
              <MultiSelect
                label={t('employees.columns.department')}
                value={placement.departmentKeys}
                onChange={(departmentKeys) => setPlacement({ departmentKeys })}
                options={departments.map((d) => ({ value: d.key, label: d.name[locale] }))}
              />
              <MultiSelect
                label={t('employees.columns.section')}
                value={placement.sectionKeys}
                onChange={(sectionKeys) => setPlacement({ sectionKeys })}
                options={sections.map((sec) => ({ value: sec.key, label: sec.name[locale] }))}
              />
              <MultiSelect
                label={t('employees.columns.jobTitle')}
                value={placement.jobTitleIds}
                onChange={(jobTitleIds) => setPlacement({ jobTitleIds })}
                options={jobTitles.map((j) => ({ value: j.id, label: j.name[locale] }))}
              />
              {/* How the person entered the registry — «تعيين خارجي» is the external employees. */}
              <MultiSelect
                label={t('employees.columns.origin')}
                value={origins}
                onChange={(next) => patch({ origin: writeList(next) })}
                options={EMPLOYEE_ORIGINS.map((o: EmployeeOrigin) => ({
                  value: o,
                  label: t(`employees.origin.${o}`),
                }))}
              />
              {/* «حساب» and «التفعيل», before «الكارنيه» as their columns are (owner, 2026-12-28). */}
              <MultiSelect
                label={t('employees.columns.account')}
                value={accounts}
                onChange={(next) => patch({ account: writeList(next) })}
                options={EMPLOYEE_ACCOUNT_FILTERS.map((a) => ({
                  value: a,
                  label: t(ACCOUNT_LABEL[a]),
                }))}
              />
              <MultiSelect
                label={t('employees.columns.activation')}
                value={activations}
                onChange={(next) => patch({ activation: writeList(next) })}
                options={EMPLOYEE_ACTIVATION_FILTERS.map((a) => ({
                  value: a,
                  label: t(ACTIVATION_LABEL[a]),
                }))}
              />
              {/* The company ID card: received, waiting for its handover, never received. Ordering
                  by the cards received is the column's own sort, not a filter. */}
              <MultiSelect
                label={t('employees.columns.idCard')}
                value={idCards}
                onChange={(next) => patch({ idcard: writeList(next) })}
                options={ID_CARD_ORDER.map((c) => ({ value: c, label: t(ID_CARD_LABEL[c]) }))}
              />
              <MultiSelect
                label={t('employees.filters.attention')}
                value={attention}
                onChange={(next) => patch({ attention: writeList(next) })}
                options={EMPLOYEE_ATTENTION_FILTERS.map((state) => ({
                  value: state,
                  label: t(`employees.attention.${state}`),
                }))}
              />
              {(view !== 'employed' || hasMovement(movement)) && (
                <MovementFilterFields
                  value={movement}
                  onChange={(next) => patch(movementParams(next))}
                />
              )}
            </>
          )}
        </FilterBar>
        {view === 'toSettle' ? (
          <Suspense fallback={<LoadingState />}>
            <SettlementQueueTable
              params={queueParams}
              // A row is a person: opening it lands on their settlement tab, which is where the
              // figures this list deliberately omits are read.
              onOpen={(employeeId) => navigate(`${employeeId}?tab=settlement`)}
              onPageChange={(p) => patch({ page: String(p) }, false)}
              onPageSizeChange={(size) => patch({ size: String(size), page: null }, false)}
            />
          </Suspense>
        ) : (
          <>
            <DataTable
              columns={columns}
              rows={rows}
              rowKey={(e) => e.id}
              loading={isLoading}
              error={isError ? error : undefined}
              onRetry={() => void refetch()}
              sort={sort}
              onSortChange={changeSort}
              // Twelve columns at the default floor scroll the status off a laptop's screen. This is
              // the width ten of them asked for, before the account's two (2026-12-28).
              minColumnWidth={6.25}
              onRowClick={(e) => navigate(e.id)}
            />
            {data !== undefined && data.meta.totalItems > 0 && (
              <Pagination
                meta={data.meta}
                onPageChange={(p) => patch({ page: String(p) }, false)}
                onPageSizeChange={(size) => patch({ size: String(size), page: null }, false)}
              />
            )}
          </>
        )}
      </div>

      <IdCardDialog employee={cardOf} onClose={() => setCardOf(null)} />

      {photosOpen && (
        <Suspense fallback={null}>
          <BulkPhotoUploadDialog onClose={() => setPhotosOpen(false)} />
        </Suspense>
      )}
      {importOpen && (
        <Suspense fallback={null}>
          <RosterImportDialog
            open
            onClose={() => setImportOpen(false)}
            // An applied import changes rows this page is showing, so the list is stale the moment
            // it succeeds — and the row count under the filters with it.
            onApplied={() => void refetch()}
          />
        </Suspense>
      )}
    </PageContainer>
  );
};
