// The register of the stock returns «مرتجعات الصرف» (P6 plan §9.4; P6.W4a): what came back of each posted
// issue, from which department's request and brought by whom, the newest first — the server's own order, the
// only one it answers. Written after the stock issues' register, in the board frame (OD-83 B): only the rows
// scroll. A row opens its record; every act on a return is there.
//
// NO «NEW» HERE: a return starts from a posted issue. The header leads whoever may write one to those, in the
// issues' own register, where they may read it; an empty register says so too.
//
// Its filters are the server's, URL-synced and remembered across visits: the start of its number or its
// issue's, several statuses at once, the department that had asked for the goods (`DepartmentFilter.tsx`, which
// says when the list waits for the names), one store, and the days of the posting. A draft was posted on none,
// so the days leave every draft out, which is why their boxes say the posting. THE ISSUE comes from a link
// alone: it is the link's question, so it is a chip, and is not remembered. A store an address holds is a chip
// too for whoever may not search them, so no list is narrowed unsaid.
//
// THE ISSUE'S NUMBER IS TEXT: the row opens the return, and the return's record opens its issue.
//
// THAT SOME OF IT IS DAMAGED IS SAID ON THE ROW: such goods stand on the store's balance until a write-off
// takes them off, and this list is where they are looked for.
//
// THE BRANCH IS SHOWN ONLY TO WHOEVER READS MORE THAN ONE (`seesSeveralBranches`), as on the issues' register.
// No cost stands here for anybody: no screen outside the balances shows one (§9.3).
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ADMINISTRATION_POSTING_STATUSES,
  type AdministrationPostingStatus,
  type AdministrationStockReturnDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { Button } from '../../../shared/ui/Button';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { BOARD_FRAME, BOARD_TABLE_FILL_LOW } from '../../../shared/ui/board-scroll';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { Pagination } from '../../../shared/ui/Pagination';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { UploadIcon } from '../../../shared/ui/icons';
import { getActiveBranch } from '../../../shared/lib/api-client';
import { formatDate, formatNumber, localized } from '../../../shared/lib/format';
import { useBackToLastPage } from '../../../shared/lib/useBackToLastPage';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { useStockReturns } from '../api/stock-returns-queries';
import { DamagedMark } from '../components/DamagedMark';
import { DayBox } from '../components/DayBox';
import { DepartmentFilter, useDepartmentFilter } from '../components/DepartmentFilter';
import { IssueChip } from '../components/IssueChip';
import { LinkChip } from '../components/LinkChip';
import { PostingStatusBadge } from '../components/PostingStatusBadge';
import { ReferencePicker } from '../components/ReferencePicker';
import { useWarehouseFilter } from '../components/WarehousePicker';
import { seesSeveralBranches } from '../lib/purchase-order-view';
import { postedIssuesPath } from '../lib/stock-return-view';
import { stockAdjustmentUnnumberedKey } from '../lib/stock-adjustment-view';
import { readDay } from '../lib/stock-view';

/**
 * Remembered across visits: this screen's filters and view preferences. `page` is derived, and an issue is
 * what one link asked about: neither is kept.
 */
const REMEMBERED_FILTERS = ['q', 'status', 'dept', 'warehouse', 'from', 'to', 'size'] as const;

const DEFAULT_PAGE_SIZE = 25;

const P = 'administration.stockReturns';
/** What every stock document says alike is said in the adjustment's words. */
const STOCK = 'administration.stockAdjustments';
/** The days of a posting, as the openings' register words them. */
const DAYS = 'administration.openingBalances.filters';

const isStatus = (value: string): value is AdministrationPostingStatus =>
  (ADMINISTRATION_POSTING_STATUSES as readonly string[]).includes(value);

export const StockReturnsPage = (): JSX.Element => {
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
  const from = readDay(sp.get('from'));
  const to = readDay(sp.get('to'));
  const stockIssueId = sp.get('stockIssueId') ?? '';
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
    from,
    to,
    stockIssueId,
  ].some((value) => value !== '');

  const { data, isLoading, isFetching, isPlaceholderData, isError, error, refetch } =
    useStockReturns(
      {
        page,
        pageSize,
        ...(search === '' ? {} : { search }),
        ...(status === '' ? {} : { status }),
        ...(departmentKey === '' ? {} : { departmentIds }),
        ...(warehouseId === '' ? {} : { warehouseId }),
        ...(stockIssueId === '' ? {} : { stockIssueId }),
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

  // A page past the last one would say that there are no returns, over a count of them: choosing a branch in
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

  const columns: Column<AdministrationStockReturnDto>[] = [
    {
      key: 'number',
      header: t(`${STOCK}.columns.number`),
      // A return with no number is said in words, in the page's own direction.
      render: (stockReturn) =>
        stockReturn.number === null ? (
          <span className="whitespace-nowrap text-slate-500 dark:text-slate-400">
            {t(stockAdjustmentUnnumberedKey(stockReturn.status))}
          </span>
        ) : (
          <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
            {stockReturn.number}
          </span>
        ),
    },
    {
      key: 'status',
      header: t(`${STOCK}.columns.status`),
      render: (stockReturn) => <PostingStatusBadge status={stockReturn.status} />,
    },
    {
      key: 'issue',
      header: t(`${P}.fields.issue`),
      render: (stockReturn) => (
        <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
          {stockReturn.stockIssueNumber}
        </span>
      ),
    },
    {
      key: 'department',
      header: t('administration.stockIssues.fields.department'),
      render: (stockReturn) =>
        stockReturn.departmentName === null ? '—' : localized(stockReturn.departmentName, locale),
    },
    {
      key: 'returnedBy',
      header: t(`${P}.fields.returnedBy`),
      // Stored in Arabic (D-22): isolated in its cell so an English screen keeps its own side.
      render: (stockReturn) => <span dir="auto">{stockReturn.returnedByName}</span>,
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
    ...(seesSeveralBranches(me, getActiveBranch(), 'administrationStockReturn.view')
      ? [
          {
            key: 'branch',
            header: t(`${STOCK}.columns.branch`),
            render: (stockReturn: AdministrationStockReturnDto) =>
              localized(stockReturn.branchName, locale),
          },
        ]
      : []),
    {
      key: 'lines',
      header: t(`${STOCK}.columns.lines`),
      align: 'end',
      // The mark stands under the count, for it is of the lines: a tenth column would not fit at 1280.
      render: (stockReturn) => (
        <>
          <span className="block whitespace-nowrap tabular-nums">
            {formatNumber(stockReturn.lineCount, locale)}
          </span>
          {stockReturn.hasDamaged && <DamagedMark />}
        </>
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

  // Whoever writes returns and reads the issues is led to the posted ones; the page it opens asks that key too.
  const mayReturn = can('administrationStockReturn.create') && can('administrationStockIssue.view');

  const empty = hasActiveFilters ? 'filtered' : mayReturn ? 'noneCreate' : 'none';

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME}>
        <PageHeader
          title={t('administration.nav.stockReturns')}
          breadcrumbs={[
            { label: t('administration.module.title'), to: '/administration' },
            { label: t('administration.nav.stockReturns') },
          ]}
          {...(mayReturn
            ? {
                actions: (
                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={<UploadIcon className="h-4 w-4" />}
                    data-posted-issues=""
                    onClick={() => navigate(postedIssuesPath(warehouseId))}
                  >
                    {t(`${P}.postedIssues`)}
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
              from: null,
              to: null,
              stockIssueId: null,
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
          {/* A SEARCH, retired ones included: what came back to a store stays. */}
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
          <IssueChip
            id={stockIssueId}
            ofRow={rows.find((row) => row.stockIssueId === stockIssueId)?.stockIssueNumber}
            noRow={noRow}
            onClear={() => patch({ stockIssueId: null })}
          />
        </FilterBar>

        {/* The lower floor, as the openings' register: the bar takes more than one line at 1280. */}
        <div className={BOARD_TABLE_FILL_LOW}>
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(stockReturn) => stockReturn.id}
            // An empty answer is said only once it is this page's own, and is not being asked again.
            // Departments not read keep their own error in view.
            loading={
              isLoading ||
              waitingForDepartments ||
              (asked && noRow && (isPlaceholderData || (isFetching && page > 1)))
            }
            error={departmentUnread ? departments.error : isError ? error : undefined}
            onRetry={() => void (departmentUnread ? departments.refetch() : refetch())}
            onRowClick={(stockReturn) =>
              navigate(`/administration/stock-returns/${stockReturn.id}`)
            }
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
