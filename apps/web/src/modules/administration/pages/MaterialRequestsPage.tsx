// The material requests' register «طلبات الصرف» (P6 plan §9.4): what the departments ask of a store, the
// newest first — the server's own order, the only one it answers. Written after the purchase requests'
// register, in the board frame (OD-83 B): only the rows scroll. A row opens its record; every act on a
// request is there.
//
// ITS TWO STATES STAND APART (design D-4): where the request is, and, once it is approved, how much of it
// the store gave. The second finds only the requests whose row says it, as the server reads it.
//
// Its filters are the server's, URL-synced and remembered across visits: the start of a number, several of
// either state at once, a company department (`DepartmentFilter.tsx`, which says when the list waits for
// the names), one store, the reader's own requests, and the days it was written. «Mine» is asked as such:
// the server reads whose.
//
// WHOEVER MAY NOT SEARCH THE WAREHOUSES HAS NO BOX FOR THEM, and is not told so on every visit, as the
// stores' own registers tell it: here they are most readers, a department's. A store that an address holds
// is still a chip of theirs, so no list is narrowed unsaid.
//
// THE BRANCH IS SHOWN ONLY TO WHOEVER READS MORE THAN ONE (`seesSeveralBranches`), as on the stock
// adjustments' register. The store's code stands under its name, since two stores may share one.
//
// THE HEADER opens those awaiting a decision, for whoever may decide them; those awaiting issue, for whoever
// issues goods (P6.W3a): this same register, of the chosen store, with both states set; and a new request,
// for whoever writes them.
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ADMINISTRATION_MATERIAL_REQUEST_ISSUE_STATUSES,
  ADMINISTRATION_MATERIAL_REQUEST_STATUSES,
  type AdministrationMaterialRequestDto,
  type AdministrationMaterialRequestIssueStatus,
  type AdministrationMaterialRequestStatus,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Can, useCan } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { Button } from '../../../shared/ui/Button';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { BOARD_FRAME, BOARD_TABLE_FILL_LOW } from '../../../shared/ui/board-scroll';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { Pagination } from '../../../shared/ui/Pagination';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { Select } from '../../../shared/ui/form';
import { InboxIcon, PlusIcon } from '../../../shared/ui/icons';
import { getActiveBranch } from '../../../shared/lib/api-client';
import { formatDate, formatNumber, localized } from '../../../shared/lib/format';
import { useBackToLastPage } from '../../../shared/lib/useBackToLastPage';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { useMaterialRequests } from '../api/material-requests-queries';
import { DayBox } from '../components/DayBox';
import { DepartmentFilter, useDepartmentFilter } from '../components/DepartmentFilter';
import { LinkChip } from '../components/LinkChip';
import { PurchaseRequestStatusBadge } from '../components/PurchaseRequestStatusBadge';
import { ReferencePicker } from '../components/ReferencePicker';
import { useWarehouseFilter } from '../components/WarehousePicker';
import { awaitingIssuePath, issueStatusKey, showsIssue } from '../lib/material-request-view';
import { seesSeveralBranches } from '../lib/purchase-order-view';
import { unnumberedKey } from '../lib/purchase-request-view';
import { readDay } from '../lib/stock-view';

/** Remembered across visits: this screen's filters and view preferences. `page` is derived, so it is not. */
const REMEMBERED_FILTERS = [
  'q',
  'status',
  'issue',
  'dept',
  'warehouse',
  'mine',
  'from',
  'to',
  'size',
] as const;

const DEFAULT_PAGE_SIZE = 25;

const P = 'administration.materialRequests';
/** What any request is called by: a purchase request's own words, which name neither kind. */
const ANY = 'administration.purchaseRequests';

const isStatus = (value: string): value is AdministrationMaterialRequestStatus =>
  (ADMINISTRATION_MATERIAL_REQUEST_STATUSES as readonly string[]).includes(value);

const isIssueStatus = (value: string): value is AdministrationMaterialRequestIssueStatus =>
  (ADMINISTRATION_MATERIAL_REQUEST_ISSUE_STATUSES as readonly string[]).includes(value);

export const MaterialRequestsPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const me = useAppSelector((state) => state.auth.me);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const search = sp.get('q') ?? '';
  const status = (sp.get('status') ?? '').split(',').filter(isStatus).join(',');
  const issueStatus = (sp.get('issue') ?? '').split(',').filter(isIssueStatus).join(',');
  const departmentKey = sp.get('dept') ?? '';
  const warehouseId = sp.get('warehouse') ?? '';
  const mine = sp.get('mine') === '1' ? '1' : '';
  const from = readDay(sp.get('from'));
  const to = readDay(sp.get('to'));
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;

  const department = useDepartmentFilter(departmentKey);
  const { departments, departmentIds, departmentUnread, waitingForDepartments } = department;
  const asked = !waitingForDepartments && !departmentUnread;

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
  const hasActiveFilters = [
    search,
    status,
    issueStatus,
    departmentKey,
    warehouseId,
    mine,
    from,
    to,
  ].some((value) => value !== '');

  const { data, isLoading, isFetching, isPlaceholderData, isError, error, refetch } =
    useMaterialRequests(
      {
        page,
        pageSize,
        ...(search === '' ? {} : { search }),
        ...(status === '' ? {} : { status }),
        ...(issueStatus === '' ? {} : { issueStatus }),
        ...(departmentKey === '' ? {} : { departmentIds }),
        ...(warehouseId === '' ? {} : { warehouseId }),
        ...(mine === '' ? {} : { mine: true }),
        ...(from === '' ? {} : { from }),
        ...(to === '' ? {} : { to }),
      },
      asked,
    );

  // The page before stays while the next one loads. A row of it still names the store; one with no row
  // leaves the name to the store's record, and cannot say that this address finds none.
  const rows = data?.items ?? [];
  const noRow = data !== undefined && rows.length === 0;
  const store = useWarehouseFilter({
    id: warehouseId,
    ofRow: rows.find(({ warehouse }) => warehouse.warehouseId === warehouseId)?.warehouse.name,
    noRow,
  });

  // Choosing a branch in the top bar keeps the page and leaves fewer: a page past the last one would say that
  // there is no request. Replaced in the address, so that Back does not lead there again. What is kept while
  // nothing is asked is no answer of this page.
  useBackToLastPage({
    page,
    rows: rows.length,
    totalPages: data?.meta.totalPages ?? 1,
    settled: asked && data !== undefined && !isPlaceholderData && !isFetching && !isError,
    onPage: (next) => patch({ page: next === 1 ? null : String(next) }, false, { replace: true }),
  });

  const columns: Column<AdministrationMaterialRequestDto>[] = [
    {
      key: 'number',
      header: t(`${ANY}.columns.number`),
      // A request with no number is said in words, in the page's own direction.
      render: (request) =>
        request.number === null ? (
          <span className="whitespace-nowrap text-slate-500 dark:text-slate-400">
            {t(unnumberedKey(request.status))}
          </span>
        ) : (
          <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
            {request.number}
          </span>
        ),
    },
    {
      key: 'status',
      header: t(`${ANY}.columns.status`),
      render: (request) => <PurchaseRequestStatusBadge status={request.status} />,
    },
    {
      key: 'issueStatus',
      header: t(`${P}.fields.issueStatus`),
      render: (request) =>
        showsIssue(request) ? (
          <span className="whitespace-nowrap">{t(issueStatusKey(request.issueStatus))}</span>
        ) : (
          '—'
        ),
    },
    {
      key: 'requester',
      header: t(`${ANY}.columns.requester`),
      // Stored in Arabic (D-22): isolated in its cell so an English screen keeps its own side.
      render: (request) => <span dir="auto">{request.requesterName}</span>,
    },
    {
      key: 'department',
      header: t(`${ANY}.columns.department`),
      render: (request) =>
        request.departmentName === null ? '—' : localized(request.departmentName, locale),
    },
    {
      key: 'warehouse',
      header: t('administration.stockAdjustments.columns.warehouse'),
      render: ({ warehouse }) => (
        <>
          <span className="block">{localized(warehouse.name, locale)}</span>
          <span className="block text-xs text-slate-500 dark:text-slate-400">
            <span dir="ltr" className="whitespace-nowrap font-mono">
              {warehouse.code}
            </span>
          </span>
        </>
      ),
    },
    ...(seesSeveralBranches(me, getActiveBranch(), 'administrationMaterialRequest.view')
      ? [
          {
            key: 'branch',
            header: t(`${ANY}.columns.branch`),
            render: (request: AdministrationMaterialRequestDto) =>
              localized(request.branchName, locale),
          },
        ]
      : []),
    {
      key: 'lines',
      header: t(`${ANY}.columns.lines`),
      align: 'end',
      render: (request) => (
        <span className="whitespace-nowrap tabular-nums">
          {formatNumber(request.lineCount, locale)}
        </span>
      ),
    },
    {
      key: 'created',
      header: t(`${ANY}.columns.created`),
      render: (request) => (
        <span className="whitespace-nowrap">{formatDate(request.createdAt, locale)}</span>
      ),
    },
  ];

  const empty = hasActiveFilters
    ? 'filtered'
    : can('administrationMaterialRequest.create')
      ? 'noneCreate'
      : 'none';

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME}>
        <PageHeader
          title={t('administration.nav.materialRequests')}
          breadcrumbs={[
            { label: t('administration.module.title'), to: '/administration' },
            { label: t('administration.nav.materialRequests') },
          ]}
          actions={
            <>
              <Can permission="administrationMaterialRequest.approve">
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<InboxIcon className="h-4 w-4" />}
                  onClick={() => navigate('/administration/material-requests/awaiting-decision')}
                >
                  {t(`${ANY}.awaiting.title`)}
                </Button>
              </Can>
              <Can permission="administrationStockIssue.create">
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<InboxIcon className="h-4 w-4" />}
                  data-awaiting-issue=""
                  onClick={() => navigate(awaitingIssuePath(warehouseId))}
                >
                  {t(`${P}.awaitingIssue`)}
                </Button>
              </Can>
              <Can permission="administrationMaterialRequest.create">
                <Button
                  size="sm"
                  leftIcon={<PlusIcon className="h-4 w-4" />}
                  onClick={() => navigate('/administration/material-requests/new')}
                >
                  {t(`${P}.create`)}
                </Button>
              </Can>
            </>
          }
        />

        <FilterBar
          hasActiveFilters={hasActiveFilters}
          onClear={() =>
            patch({
              q: null,
              status: null,
              issue: null,
              dept: null,
              warehouse: null,
              mine: null,
              from: null,
              to: null,
            })
          }
        >
          <SearchInput
            value={search}
            onChange={(value) => patch({ q: value || null })}
            placeholder={t(`${ANY}.searchPlaceholder`)}
            className="w-64"
          />
          <MultiSelect
            label={t('administration.status.filterAll')}
            options={ADMINISTRATION_MATERIAL_REQUEST_STATUSES.map((one) => ({
              value: one,
              label: t(`${ANY}.status.${one}`),
            }))}
            value={status === '' ? [] : status.split(',')}
            onChange={(values) => patch({ status: values.length === 0 ? null : values.join(',') })}
          />
          <MultiSelect
            label={t(`${P}.filters.issueStatus`)}
            options={ADMINISTRATION_MATERIAL_REQUEST_ISSUE_STATUSES.map((one) => ({
              value: one,
              label: t(issueStatusKey(one)),
            }))}
            value={issueStatus === '' ? [] : issueStatus.split(',')}
            onChange={(values) => patch({ issue: values.length === 0 ? null : values.join(',') })}
          />
          <DepartmentFilter {...department.box} onPick={(dept) => patch({ dept })} />
          {/* A SEARCH, retired warehouses included: the requests of one stay. */}
          {store.allowed && (
            <div className="w-64">
              <ReferencePicker
                {...store.box}
                searchLabel={t('administration.stockAdjustments.columns.warehouse')}
                onChange={(id, _label, row) => {
                  store.pick(id, row);
                  patch({ warehouse: id || null });
                }}
              />
            </div>
          )}
          {!store.allowed && warehouseId !== '' && (
            <LinkChip
              of="warehouse"
              label={store.label}
              clearLabel={t('administration.warehouses.picker.clearPick')}
              onClear={() => patch({ warehouse: null })}
            />
          )}
          {/* Named by the column it narrows: an option's own word would contradict the other. */}
          <Select
            aria-label={t(`${ANY}.columns.requester`)}
            value={mine}
            onChange={(e) => patch({ mine: e.target.value || null })}
            className="w-auto"
          >
            <option value="">{t(`${ANY}.filters.everyone`)}</option>
            <option value="1">{t(`${ANY}.filters.mine`)}</option>
          </Select>
          <DayBox
            label={t(`${ANY}.filters.from`)}
            value={from}
            {...(to === '' ? {} : { max: to })}
            onPick={(day) => patch({ from: day })}
          />
          <DayBox
            label={t(`${ANY}.filters.to`)}
            name={t(`${ANY}.filters.toLabel`)}
            value={to}
            {...(from === '' ? {} : { min: from })}
            onPick={(day) => patch({ to: day })}
          />
        </FilterBar>

        {/* The lower floor, as the purchase requests' register: the bar takes a second line at 1280. */}
        <div className={BOARD_TABLE_FILL_LOW}>
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(request) => request.id}
            // An empty answer is said only once it is this page's own, and is not being asked again.
            // Departments not read keep their own error in view.
            loading={
              isLoading ||
              waitingForDepartments ||
              (asked && noRow && (isPlaceholderData || (isFetching && page > 1)))
            }
            error={departmentUnread ? departments.error : isError ? error : undefined}
            onRetry={() => void (departmentUnread ? departments.refetch() : refetch())}
            onRowClick={(request) => navigate(`/administration/material-requests/${request.id}`)}
            empty={t(`${P}.empty.${empty}`)}
            stickyHead
          />
        </div>
        {data !== undefined && !departmentUnread && data.meta.totalItems > 0 && (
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
