// The purchase-request register «طلبات الشراء» (P2 plan §9.5): what the departments' focal points
// have raised, and where each request stands. Written after the module's supplier register, in the
// board frame (OD-83 B): on a computer the title, its action and the filters keep their place, the
// pager keeps its place below, and only the rows scroll — down to the lower floor, so a laptop's
// short screen shrinks the rows before the frame moves. A row opens its record; every act on a
// request is a dialog on that record, never here.
//
// Every filter narrows the SERVER's answer, URL-synced and remembered across visits: the number's
// start, several statuses at once, a company department — every branch copy of it, since a
// request is filed on its requester's copy (P2 plan §9.4) — the reader's own requests, and the
// Cairo days the request was created between. «Mine» sends the reader's own login as the
// requester; no person is picked (P2 plan §14). While the department names are on their way a
// remembered department is not guessed at: the list waits, and a department no copy carries any
// more answers nobody, never everybody. Names that could not be read at all say so, as the
// module's catalog selects do (`CatalogSelect`): the select reads «تعذّر التحميل» in red, and a
// department held there is not asked for, since it cannot be turned into its copies — the table
// shows the shared error panel, whose retry reads the names again.
//
// Above the rows, the set those filters leave is counted (P2.W2): the total and each status, the
// status cells also views of the list, and behind «الأرقام» each company department's and each
// month's count. The counts wait while the rows wait, and are not asked while the rows are not:
// unread names leave the band dashed and the figures a line saying so, with the table's retry. The
// departments' figures fold copies by those names, so they wait for them too. A holder of the
// approve key is offered what awaits a decision in their reach, and every reader what is still to be
// bought (P3.W1).
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ADMINISTRATION_PURCHASE_REQUEST_ORDER_STATUSES,
  ADMINISTRATION_PURCHASE_REQUEST_SORTS,
  ADMINISTRATION_PURCHASE_REQUEST_STATUSES,
  type AdministrationPurchaseRequestDto,
  type AdministrationPurchaseRequestOrderStatus,
  type AdministrationPurchaseRequestStatus,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Can, useCan } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { BOARD_FRAME, BOARD_TABLE_FILL_LOW } from '../../../shared/ui/board-scroll';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { Pagination } from '../../../shared/ui/Pagination';
import { Button } from '../../../shared/ui/Button';
import { Select } from '../../../shared/ui/form';
import { BoxIcon, ChartIcon, InboxIcon, PlusIcon } from '../../../shared/ui/icons';
import { formatDate, formatNumber, localized } from '../../../shared/lib/format';
import { useBackToLastPage } from '../../../shared/lib/useBackToLastPage';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { usePurchaseRequests } from '../api/purchase-requests-queries';
import { useDepartmentNames } from '../api/warehouses-queries';
import { DayBox } from '../components/DayBox';
import { PurchaseRequestStatusBadge } from '../components/PurchaseRequestStatusBadge';
import { PurchaseRequestSummary } from '../components/PurchaseRequestSummary';
import {
  departmentChoices,
  departmentIdsFor,
  formatYmd,
  unnumberedKey,
} from '../lib/purchase-request-view';

/** Remembered across visits: this screen's filters and view preferences. `page` is derived, never kept. */
const REMEMBERED_FILTERS = [
  'q',
  'status',
  'ordering',
  'dept',
  'mine',
  'from',
  'to',
  'size',
  'sort',
] as const;

const DEFAULT_PAGE_SIZE = 25;

const isStatus = (value: string): value is AdministrationPurchaseRequestStatus =>
  (ADMINISTRATION_PURCHASE_REQUEST_STATUSES as readonly string[]).includes(value);

const isOrderStatus = (value: string): value is AdministrationPurchaseRequestOrderStatus =>
  (ADMINISTRATION_PURCHASE_REQUEST_ORDER_STATUSES as readonly string[]).includes(value);

const isSort = (value: string): boolean =>
  (ADMINISTRATION_PURCHASE_REQUEST_SORTS as readonly string[]).includes(value);

export const PurchaseRequestsPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const me = useAppSelector((state) => state.auth.me);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const search = sp.get('q') ?? '';
  const statuses = (sp.get('status') ?? '').split(',').filter(isStatus);
  const orderStatuses = (sp.get('ordering') ?? '').split(',').filter(isOrderStatus);
  const departmentKey = sp.get('dept') ?? '';
  const mine = sp.get('mine') === '1';
  const from = sp.get('from') ?? '';
  const to = sp.get('to') ?? '';
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;
  // No sort chosen is the register's own order, the newest created first, which the server keeps
  // when no `sortBy` is sent; a remembered sort the list does not take is dropped.
  const sortParam = sp.get('sort') ?? '';
  const [sortByRaw, sortDirRaw] = sortParam.split(':');
  const sort =
    sortByRaw === undefined || !isSort(sortByRaw)
      ? null
      : { by: sortByRaw, dir: sortDirRaw === 'desc' ? ('desc' as const) : ('asc' as const) };

  // Every copy, retired ones too: the grouping reads the whole population, and a request filed on
  // a copy since retired is still found by its department.
  const departments = useDepartmentNames();
  const choices = useMemo(() => departmentChoices(departments.data ?? []), [departments.data]);
  const departmentIds =
    departmentKey === '' ? [] : departmentIdsFor(departments.data ?? [], departmentKey);
  // A remembered or linked key no choice carries still narrows the list, to nobody: the select
  // says it is held, rather than showing «All departments» above an empty table.
  const departmentUnlisted =
    departmentKey !== '' && !choices.some((choice) => choice.key === departmentKey);
  const waitingForDepartments = departmentKey !== '' && departments.isPending;
  // Names never read (a refetch that fails keeps the ones it had): a held key is neither unlisted
  // nor answered by nobody — it is unknown, so the list is not asked.
  const departmentsFailed = departments.data === undefined && departments.isError;
  const departmentUnread = departmentKey !== '' && departmentsFailed;
  const paramsKey = `${sp.toString()}|${departmentIds.join(',')}|${mine ? (me?.id ?? '') : ''}`;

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
  const changeSort = (by: string): void => {
    const dir = sort !== null && sort.by === by && sort.dir === 'asc' ? 'desc' : 'asc';
    patch({ sort: `${by}:${dir}` }, false);
  };
  const hasActiveFilters =
    search !== '' ||
    statuses.length > 0 ||
    orderStatuses.length > 0 ||
    departmentKey !== '' ||
    mine ||
    from !== '' ||
    to !== '';

  // The filters alone, which the grouped counts read too, so the figures and the rows agree.
  const filters = useMemo(
    () => ({
      search: search.trim() || undefined,
      status: statuses,
      orderStatus: orderStatuses,
      departmentIds,
      requesterUserId: mine ? me?.id : undefined,
      from: from || undefined,
      to: to || undefined,
    }),
    [paramsKey],
  );
  const params = useMemo(
    () => ({
      page,
      pageSize,
      ...(sort === null ? {} : { sortBy: sort.by, sortDir: sort.dir }),
      ...filters,
    }),
    [paramsKey, filters],
  );
  // The figures open from the header, closed on the way in.
  const [figuresOpen, setFiguresOpen] = useState(false);
  const asked = !waitingForDepartments && !departmentUnread;
  const { data, isLoading, isFetching, isPlaceholderData, isError, error, refetch } =
    usePurchaseRequests(params, asked);
  const rows = data?.items ?? [];
  const noRow = data !== undefined && rows.length === 0;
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

  const columns: Column<AdministrationPurchaseRequestDto>[] = [
    {
      key: 'number',
      header: t('administration.purchaseRequests.columns.number'),
      sortable: true,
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
      header: t('administration.purchaseRequests.columns.status'),
      render: (request) => <PurchaseRequestStatusBadge status={request.status} />,
    },
    {
      key: 'requester',
      header: t('administration.purchaseRequests.columns.requester'),
      // Stored in Arabic (D-22): isolated in its cell so an English screen keeps its own side.
      render: (request) => <span dir="auto">{request.requesterName}</span>,
    },
    {
      key: 'department',
      header: t('administration.purchaseRequests.columns.department'),
      render: (request) =>
        request.departmentName === null ? '—' : localized(request.departmentName, locale),
    },
    {
      key: 'branch',
      header: t('administration.purchaseRequests.columns.branch'),
      render: (request) => localized(request.branchName, locale),
    },
    {
      key: 'neededBy',
      header: t('administration.purchaseRequests.columns.neededBy'),
      sortable: true,
      render: (request) =>
        request.neededBy === null ? (
          '—'
        ) : (
          <span className="whitespace-nowrap">{formatYmd(request.neededBy, locale)}</span>
        ),
    },
    {
      key: 'lines',
      header: t('administration.purchaseRequests.columns.lines'),
      align: 'end',
      render: (request) => (
        <span className="whitespace-nowrap tabular-nums">
          {formatNumber(request.lineCount, locale)}
        </span>
      ),
    },
    {
      key: 'submittedAt',
      header: t('administration.purchaseRequests.columns.submitted'),
      sortable: true,
      render: (request) =>
        request.submittedAt === null ? (
          '—'
        ) : (
          <span className="whitespace-nowrap">{formatDate(request.submittedAt, locale)}</span>
        ),
    },
    {
      key: 'createdAt',
      header: t('administration.purchaseRequests.columns.created'),
      sortable: true,
      render: (request) => (
        <span className="whitespace-nowrap">{formatDate(request.createdAt, locale)}</span>
      ),
    },
  ];

  const empty = hasActiveFilters
    ? t('administration.purchaseRequests.empty.filtered')
    : can('administrationPurchaseRequest.create')
      ? t('administration.purchaseRequests.empty.noneCreate')
      : t('administration.purchaseRequests.empty.none');

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME}>
        <PageHeader
          title={t('administration.nav.purchaseRequests')}
          breadcrumbs={[
            { label: t('administration.module.title'), to: '/administration' },
            { label: t('administration.nav.purchaseRequests') },
          ]}
          actions={
            <>
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<ChartIcon className="h-4 w-4" />}
                aria-expanded={figuresOpen}
                data-request-figures-toggle=""
                onClick={() => setFiguresOpen((open) => !open)}
              >
                {t('administration.purchaseRequests.summary.open')}
              </Button>
              <Can permission="administrationPurchaseRequest.approve">
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<InboxIcon className="h-4 w-4" />}
                  onClick={() => navigate('/administration/purchase-requests/awaiting-decision')}
                >
                  {t('administration.purchaseRequests.awaiting.title')}
                </Button>
              </Can>
              {/* No gate of its own: what is still to be bought is read under this page's key. */}
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<BoxIcon className="h-4 w-4" />}
                onClick={() => navigate('/administration/purchase-requests/awaiting-sourcing')}
              >
                {t('administration.purchaseRequests.sourcing.title')}
              </Button>
              <Can permission="administrationPurchaseRequest.create">
                <Button
                  size="sm"
                  leftIcon={<PlusIcon className="h-4 w-4" />}
                  onClick={() => navigate('/administration/purchase-requests/new')}
                >
                  {t('administration.purchaseRequests.create')}
                </Button>
              </Can>
            </>
          }
        />

        <PurchaseRequestSummary
          filters={filters}
          enabled={!waitingForDepartments}
          unread={departmentUnread ? { onRetry: () => void departments.refetch() } : undefined}
          statuses={statuses}
          onStatus={(status) => patch({ status })}
          figuresOpen={figuresOpen}
          departments={departments.data}
          departmentsFailed={
            departmentsFailed
              ? { error: departments.error, onRetry: () => void departments.refetch() }
              : undefined
          }
        />

        <FilterBar
          hasActiveFilters={hasActiveFilters}
          onClear={() =>
            patch({
              q: null,
              status: null,
              ordering: null,
              dept: null,
              mine: null,
              from: null,
              to: null,
            })
          }
        >
          <SearchInput
            value={search}
            onChange={(value) => patch({ q: value || null })}
            placeholder={t('administration.purchaseRequests.searchPlaceholder')}
            className="w-64"
          />
          <MultiSelect
            label={t('administration.status.filterAll')}
            options={ADMINISTRATION_PURCHASE_REQUEST_STATUSES.map((status) => ({
              value: status,
              label: t(`administration.purchaseRequests.status.${status}`),
            }))}
            value={statuses}
            onChange={(values) => patch({ status: values.length === 0 ? null : values.join(',') })}
          />
          <MultiSelect
            label={t('administration.purchaseRequests.filters.orderStatus')}
            options={ADMINISTRATION_PURCHASE_REQUEST_ORDER_STATUSES.map((status) => ({
              value: status,
              label: t(`administration.purchaseRequests.orderStatus.${status}`),
            }))}
            value={orderStatuses}
            onChange={(values) =>
              patch({ ordering: values.length === 0 ? null : values.join(',') })
            }
          />
          <Select
            aria-label={t('administration.purchaseRequests.columns.department')}
            value={departmentKey}
            onChange={(e) => patch({ dept: e.target.value || null })}
            error={departmentsFailed}
            className="w-auto"
          >
            {/* The box's face says the names could not be loaded, whichever option it shows; «All
                departments» stays a choice beneath a held key. */}
            <option value="">
              {departmentsFailed && departmentKey === ''
                ? t('common.error.title')
                : t('administration.purchaseRequests.filters.allDepartments')}
            </option>
            {departmentUnlisted && (
              <option value={departmentKey}>
                {departments.isPending
                  ? t('common.loading')
                  : departmentsFailed
                    ? t('common.error.title')
                    : t('administration.purchaseRequests.filters.unknownDepartment')}
              </option>
            )}
            {choices.map((choice) => (
              <option key={choice.key} value={choice.key}>
                {localized(choice.name, locale)}
              </option>
            ))}
          </Select>
          {/* Named by the column it narrows: an option's own word would contradict the other. */}
          <Select
            aria-label={t('administration.purchaseRequests.columns.requester')}
            value={mine ? '1' : ''}
            onChange={(e) => patch({ mine: e.target.value || null })}
            className="w-auto"
          >
            <option value="">{t('administration.purchaseRequests.filters.everyone')}</option>
            <option value="1">{t('administration.purchaseRequests.filters.mine')}</option>
          </Select>
          <DayBox
            label={t('administration.purchaseRequests.filters.from')}
            value={from}
            {...(to === '' ? {} : { max: to })}
            onPick={(day) => patch({ from: day })}
          />
          <DayBox
            label={t('administration.purchaseRequests.filters.to')}
            name={t('administration.purchaseRequests.filters.toLabel')}
            value={to}
            {...(from === '' ? {} : { min: from })}
            onPick={(day) => patch({ to: day })}
          />
        </FilterBar>

        {/* The lower floor, unlike the module's other registers: under the band and a filter bar
            that takes two lines in English at 1280 by 720, the 14rem floor made the whole frame
            scroll, the title and the filters with the rows. The shared piece's answer to a tall
            bar on a short screen, as IT's boards and System Administration's audit log take it. */}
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
            {...(sort === null ? {} : { sort })}
            onSortChange={changeSort}
            onRowClick={(request) => navigate(`/administration/purchase-requests/${request.id}`)}
            empty={empty}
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
