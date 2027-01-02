// The register of the stock issues «أذون الصرف» (P6 plan §9.4; P6.W3a): what each store gave out, for which
// department's request and to whom, the newest first — the server's own order, the only one it answers.
// Written after the goods receipts' register, in the board frame (OD-83 B): only the rows scroll. A row opens
// its record; every act on an issue is there.
//
// NO «NEW» HERE: an issue starts from a request with something left to issue. The header leads whoever may
// issue to those, in the requests' own register, where they may read it; an empty register says so too.
//
// Its filters are the server's, URL-synced and remembered across visits: the start of its number or its
// request's, several statuses at once, a company department (`DepartmentFilter.tsx`, which says when the list
// waits for the names), one store, one item, and the days of the posting. A draft was posted on none, so the
// days leave every draft out, which is why their boxes say the posting. THE REQUEST comes from a link alone:
// it is the link's question, so it is a chip, and is not remembered. A store or an item an address holds is a
// chip too for whoever may not search them, so no list is narrowed unsaid.
//
// THE REQUEST'S NUMBER IS TEXT: the row opens the issue, and the issue's record opens its request.
//
// THE BRANCH IS SHOWN ONLY TO WHOEVER READS MORE THAN ONE (`seesSeveralBranches`), as on the receipts'
// register. No cost stands here for anybody: no screen outside the balances shows one (§9.3).
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ADMINISTRATION_POSTING_STATUSES,
  type AdministrationPostingStatus,
  type AdministrationStockIssueDto,
  type Locale,
  type LocalizedString,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { Badge } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { BOARD_FRAME, BOARD_TABLE_FILL_LOW } from '../../../shared/ui/board-scroll';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { Pagination } from '../../../shared/ui/Pagination';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { InboxIcon } from '../../../shared/ui/icons';
import { getActiveBranch } from '../../../shared/lib/api-client';
import { formatDate, formatNumber, localized } from '../../../shared/lib/format';
import { useBackToLastPage } from '../../../shared/lib/useBackToLastPage';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { useAdministrationItem, useItemFilterSearch } from '../api/catalog-queries';
import { useStockIssues } from '../api/stock-issues-queries';
import { DayBox } from '../components/DayBox';
import { DepartmentFilter, useDepartmentFilter } from '../components/DepartmentFilter';
import { ITEM_PICKER_GRANTS } from '../components/ItemPicker';
import { LinkChip } from '../components/LinkChip';
import { PostingStatusBadge } from '../components/PostingStatusBadge';
import { ReferencePicker } from '../components/ReferencePicker';
import { RequestChip } from '../components/RequestChip';
import { useWarehouseFilter } from '../components/WarehousePicker';
import { awaitingIssuePath } from '../lib/material-request-view';
import { seesSeveralBranches } from '../lib/purchase-order-view';
import { stockAdjustmentUnnumberedKey } from '../lib/stock-adjustment-view';
import { readDay } from '../lib/stock-view';

/**
 * Remembered across visits: this screen's filters and view preferences. `page` is derived, and a request is
 * what one link asked about: neither is kept.
 */
const REMEMBERED_FILTERS = [
  'q',
  'status',
  'dept',
  'warehouse',
  'item',
  'from',
  'to',
  'size',
] as const;

const DEFAULT_PAGE_SIZE = 25;

const P = 'administration.stockIssues';
/** What every stock document says alike is said in the adjustment's words. */
const STOCK = 'administration.stockAdjustments';
/** What any request is called by: a purchase request's own words, which name neither kind. */
const REQUEST = 'administration.purchaseRequests';
/** The days of a posting, as the openings' register words them. */
const DAYS = 'administration.openingBalances.filters';

const isStatus = (value: string): value is AdministrationPostingStatus =>
  (ADMINISTRATION_POSTING_STATUSES as readonly string[]).includes(value);

export const StockIssuesPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const me = useAppSelector((state) => state.auth.me);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const search = sp.get('q') ?? '';
  const status = (sp.get('status') ?? '').split(',').filter(isStatus).join(',');
  const departmentKey = sp.get('dept') ?? '';
  const warehouseId = sp.get('warehouse') ?? '';
  const itemId = sp.get('item') ?? '';
  const from = readDay(sp.get('from'));
  const to = readDay(sp.get('to'));
  const materialRequestId = sp.get('materialRequestId') ?? '';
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
    departmentKey,
    warehouseId,
    itemId,
    from,
    to,
    materialRequestId,
  ].some((value) => value !== '');

  const { data, isLoading, isFetching, isPlaceholderData, isError, error, refetch } =
    useStockIssues(
      {
        page,
        pageSize,
        ...(search === '' ? {} : { search }),
        ...(status === '' ? {} : { status }),
        ...(departmentKey === '' ? {} : { departmentIds }),
        ...(warehouseId === '' ? {} : { warehouseId }),
        ...(materialRequestId === '' ? {} : { materialRequestId }),
        ...(itemId === '' ? {} : { itemId }),
        ...(from === '' ? {} : { from }),
        ...(to === '' ? {} : { to }),
      },
      asked,
    );

  // The page before stays while the next one loads. A row of it still names what the address holds; one
  // with no row leaves the names to the records, and cannot say that this address finds none.
  const rows = data?.items ?? [];
  const noRow = data !== undefined && rows.length === 0;
  const store = useWarehouseFilter({
    id: warehouseId,
    ofRow: rows.find(({ warehouse }) => warehouse.warehouseId === warehouseId)?.warehouse.name,
    noRow,
  });

  // No row says an item: the pick names it, kept WITH the id it was picked for, else its own record. Until
  // one says it, no name is said.
  const maySearchItems = ITEM_PICKER_GRANTS.some((grant) => can(grant));
  const [picked, setPicked] = useState<{ id: string; name: LocalizedString | null }>({
    id: '',
    name: null,
  });
  const pickedName = picked.id === itemId ? picked.name : null;
  const item = useAdministrationItem(pickedName === null && maySearchItems ? itemId : '');
  const itemName = pickedName ?? item.data?.name;
  const itemLabel =
    itemName === undefined ? t('administration.stock.filters.item') : localized(itemName, locale);

  // A page past the last one would say that there are no issues, over a count of them: choosing a branch in
  // the top bar keeps the page and leaves fewer, and a draft once cancelled is not in the list of drafts.
  // Replaced in the address, so that Back does not lead there again. An empty answer kept from before is read
  // again first, and what is kept while nothing is asked is no answer of this page.
  useBackToLastPage({
    page,
    rows: rows.length,
    totalPages: data?.meta.totalPages ?? 1,
    settled: asked && data !== undefined && !isPlaceholderData && !isFetching && !isError,
    onPage: (next) => patch({ page: next === 1 ? null : String(next) }, false, { replace: true }),
  });

  const columns: Column<AdministrationStockIssueDto>[] = [
    {
      key: 'number',
      header: t(`${STOCK}.columns.number`),
      // An issue with no number is said in words, in the page's own direction.
      render: (issue) =>
        issue.number === null ? (
          <span className="whitespace-nowrap text-slate-500 dark:text-slate-400">
            {t(stockAdjustmentUnnumberedKey(issue.status))}
          </span>
        ) : (
          <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
            {issue.number}
          </span>
        ),
    },
    {
      key: 'status',
      header: t(`${STOCK}.columns.status`),
      render: (issue) => <PostingStatusBadge status={issue.status} />,
    },
    {
      key: 'request',
      header: t(`${P}.fields.request`),
      render: (issue) => (
        <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
          {issue.materialRequestNumber}
        </span>
      ),
    },
    {
      key: 'department',
      header: t(`${REQUEST}.columns.department`),
      render: (issue) =>
        issue.departmentName === null ? '—' : localized(issue.departmentName, locale),
    },
    {
      key: 'recipient',
      header: t(`${P}.fields.recipient`),
      // Stored in Arabic (D-22): isolated in its cell so an English screen keeps its own side.
      render: (issue) => <span dir="auto">{issue.recipientName}</span>,
    },
    {
      key: 'warehouse',
      header: t(`${STOCK}.columns.warehouse`),
      // Two stores may share a name, so the code stands under it.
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
    ...(seesSeveralBranches(me, getActiveBranch(), 'administrationStockIssue.view')
      ? [
          {
            key: 'branch',
            header: t(`${STOCK}.columns.branch`),
            render: (issue: AdministrationStockIssueDto) => localized(issue.branchName, locale),
          },
        ]
      : []),
    {
      key: 'lines',
      header: t(`${STOCK}.columns.lines`),
      align: 'end',
      render: (issue) => (
        <span className="whitespace-nowrap tabular-nums">
          {formatNumber(issue.lineCount, locale)}
        </span>
      ),
    },
    {
      key: 'posted',
      header: t(`${STOCK}.fields.postedAt`),
      render: ({ postedAt }) =>
        postedAt === null ? (
          '—'
        ) : (
          <span className="whitespace-nowrap">{formatDate(postedAt, locale)}</span>
        ),
    },
  ];

  // Whoever issues and reads the requests is led to those that wait; the page it opens asks that key too.
  const mayIssue =
    can('administrationStockIssue.create') && can('administrationMaterialRequest.view');

  const empty = hasActiveFilters ? 'filtered' : mayIssue ? 'noneCreate' : 'none';

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME}>
        <PageHeader
          title={t('administration.nav.stockIssues')}
          breadcrumbs={[
            { label: t('administration.module.title'), to: '/administration' },
            { label: t('administration.nav.stockIssues') },
          ]}
          {...(mayIssue
            ? {
                actions: (
                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={<InboxIcon className="h-4 w-4" />}
                    data-awaiting-issue=""
                    onClick={() => navigate(awaitingIssuePath(warehouseId))}
                  >
                    {t('administration.materialRequests.awaitingIssue')}
                  </Button>
                ),
              }
            : {})}
        />

        <FilterBar
          hasActiveFilters={hasActiveFilters}
          onClear={() =>
            patch({
              q: null,
              status: null,
              dept: null,
              warehouse: null,
              item: null,
              from: null,
              to: null,
              materialRequestId: null,
            })
          }
        >
          <SearchInput
            value={search}
            onChange={(value) => patch({ q: value || null })}
            placeholder={t(`${P}.searchPlaceholder`)}
            className="w-64"
          />
          <MultiSelect
            label={t('administration.status.filterAll')}
            options={ADMINISTRATION_POSTING_STATUSES.map((one) => ({
              value: one,
              label: t(`administration.postingStatus.${one}`),
            }))}
            value={status === '' ? [] : status.split(',')}
            onChange={(values) => patch({ status: values.length === 0 ? null : values.join(',') })}
          />
          <DepartmentFilter {...department.box} onPick={(dept) => patch({ dept })} />
          {/* Two SEARCHES, retired ones included: what was issued from a store or of an item stays. */}
          {warehouseId !== '' && !store.allowed ? (
            <LinkChip
              of="warehouse"
              label={store.label}
              clearLabel={t('administration.warehouses.picker.clearPick')}
              onClear={() => patch({ warehouse: null })}
            />
          ) : (
            <div className="w-64">
              <ReferencePicker
                {...store.box}
                searchLabel={t(`${STOCK}.columns.warehouse`)}
                onChange={(id, _label, row) => {
                  store.pick(id, row);
                  patch({ warehouse: id || null });
                }}
              />
            </div>
          )}
          {itemId !== '' && !maySearchItems ? (
            <LinkChip
              of="item"
              label={itemLabel}
              clearLabel={t('administration.items.picker.clearPick')}
              onClear={() => patch({ item: null })}
            />
          ) : (
            <div className="w-64">
              <ReferencePicker
                inBar
                value={itemId}
                valueLabel={itemLabel}
                onChange={(id, _label, row) => {
                  setPicked({ id, name: row?.name ?? null });
                  patch({ item: id || null });
                }}
                allowed={maySearchItems}
                useSearch={useItemFilterSearch}
                searchLabel={t(`${STOCK}.lines.item`)}
                rowId={(one) => one.id}
                rowLabel={(one) => localized(one.name, locale)}
                renderRow={(one) => (
                  <>
                    <span className="flex min-w-0 items-center gap-2">
                      <span>{localized(one.name, locale)}</span>
                      {!one.isActive && (
                        <Badge size="sm">{t('administration.status.inactive')}</Badge>
                      )}
                    </span>
                    <span
                      className="shrink-0 whitespace-nowrap font-mono text-xs text-slate-500 dark:text-slate-400"
                      dir="ltr"
                    >
                      {one.code}
                    </span>
                  </>
                )}
                texts={{
                  placeholder: 'administration.stock.searchPlaceholder',
                  noResults: 'administration.goodsReceipts.filters.itemNone',
                  noAccess: 'administration.stock.filters.itemNoAccess',
                  clearPick: 'administration.items.picker.clearPick',
                }}
              />
            </div>
          )}
          <DayBox
            label={t(`${DAYS}.from`)}
            value={from}
            {...(to === '' ? {} : { max: to })}
            onPick={(day) => patch({ from: day })}
          />
          <DayBox
            label={t(`${DAYS}.to`)}
            name={t(`${DAYS}.toLabel`)}
            value={to}
            {...(from === '' ? {} : { min: from })}
            onPick={(day) => patch({ to: day })}
          />
          <RequestChip
            id={materialRequestId}
            ofRow={
              rows.find((issue) => issue.materialRequestId === materialRequestId)
                ?.materialRequestNumber
            }
            noRow={noRow}
            onClear={() => patch({ materialRequestId: null })}
          />
        </FilterBar>

        {/* The lower floor, as the openings' register: the bar takes more than one line at 1280. */}
        <div className={BOARD_TABLE_FILL_LOW}>
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(issue) => issue.id}
            // An empty answer is said only once it is this page's own, and is not being asked again.
            // Departments not read keep their own error in view.
            loading={
              isLoading ||
              waitingForDepartments ||
              (asked && noRow && (isPlaceholderData || (isFetching && page > 1)))
            }
            error={departmentUnread ? departments.error : isError ? error : undefined}
            onRetry={() => void (departmentUnread ? departments.refetch() : refetch())}
            onRowClick={(issue) => navigate(`/administration/stock-issues/${issue.id}`)}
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
