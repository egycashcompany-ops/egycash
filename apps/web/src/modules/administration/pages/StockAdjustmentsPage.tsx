// The register of the stock adjustments «التسويات المخزنية» (P5 plan §9.4): what puts a store's figures
// right, in which store and by whom, the newest first — the server's own order, the only one it answers.
// Written after the module's purchase-order register, in the board frame (OD-83 B): only the rows
// scroll. A row opens its record; every act on an adjustment is there.
//
// Its filters are the server's, URL-synced and remembered across visits: the start of a number, several
// statuses at once, one store, and the days it was written. A store an address holds is a chip for
// whoever may not search the warehouses, so no list is narrowed unsaid.
//
// THE BRANCH IS SHOWN ONLY TO WHOEVER READS MORE THAN ONE (`seesSeveralBranches`), as on the orders'
// register. The store's code stands under its name, since two stores may share one.
//
// THE HEADER opens those awaiting a decision, for whoever may decide them, and the editor of a new one,
// for whoever may write one (P5.W1c).
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES,
  type AdministrationStockAdjustmentDto,
  type AdministrationStockAdjustmentStatus,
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
import { InboxIcon, PlusIcon } from '../../../shared/ui/icons';
import { getActiveBranch } from '../../../shared/lib/api-client';
import { formatDate, formatNumber, localized } from '../../../shared/lib/format';
import { useBackToLastPage } from '../../../shared/lib/useBackToLastPage';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { useStockAdjustments } from '../api/stock-adjustments-queries';
import { DayBox } from '../components/DayBox';
import { LinkChip } from '../components/LinkChip';
import { ReferencePicker } from '../components/ReferencePicker';
import { StockAdjustmentStatusBadge } from '../components/StockAdjustmentStatusBadge';
import { useWarehouseFilter } from '../components/WarehousePicker';
import { seesSeveralBranches } from '../lib/purchase-order-view';
import { stockAdjustmentUnnumberedKey } from '../lib/stock-adjustment-view';
import { readDay } from '../lib/stock-view';
import { BuyerName } from './PurchaseOrdersPage';

/** Remembered across visits: this screen's filters and view preferences. `page` is derived, so it is not. */
const REMEMBERED_FILTERS = ['q', 'status', 'warehouse', 'from', 'to', 'size'] as const;

const DEFAULT_PAGE_SIZE = 25;

const P = 'administration.stockAdjustments';

const isStatus = (value: string): value is AdministrationStockAdjustmentStatus =>
  (ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES as readonly string[]).includes(value);

export const StockAdjustmentsPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const me = useAppSelector((state) => state.auth.me);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const search = sp.get('q') ?? '';
  const status = (sp.get('status') ?? '').split(',').filter(isStatus).join(',');
  const warehouseId = sp.get('warehouse') ?? '';
  const from = readDay(sp.get('from'));
  const to = readDay(sp.get('to'));
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;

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
  const hasActiveFilters = [search, status, warehouseId, from, to].some((value) => value !== '');

  const { data, isLoading, isFetching, isPlaceholderData, isError, error, refetch } =
    useStockAdjustments({
      page,
      pageSize,
      ...(search === '' ? {} : { search }),
      ...(status === '' ? {} : { status }),
      ...(warehouseId === '' ? {} : { warehouseId }),
      ...(from === '' ? {} : { from }),
      ...(to === '' ? {} : { to }),
    });

  // The page before stays while the next one loads. A row of it still names the store; one with no row
  // leaves the name to the store's record, and cannot say that this address finds none.
  const rows = data?.items ?? [];
  const noRow = data !== undefined && rows.length === 0;
  const store = useWarehouseFilter({
    id: warehouseId,
    ofRow: rows.find(({ warehouse }) => warehouse.warehouseId === warehouseId)?.warehouse.name,
    noRow,
  });

  // Choosing a branch in the top bar keeps the page and leaves fewer, and a draft once cancelled is not in the
  // list of drafts: a page past the last one would say that there is none. Replaced in the address, so that
  // Back does not lead there again.
  useBackToLastPage({
    page,
    rows: rows.length,
    totalPages: data?.meta.totalPages ?? 1,
    settled: data !== undefined && !isPlaceholderData && !isFetching && !isError,
    onPage: (next) => patch({ page: next === 1 ? null : String(next) }, false, { replace: true }),
  });

  const columns: Column<AdministrationStockAdjustmentDto>[] = [
    {
      key: 'number',
      header: t(`${P}.columns.number`),
      // An adjustment with no number is said in words, in the page's own direction.
      render: (adjustment) =>
        adjustment.number === null ? (
          <span className="whitespace-nowrap text-slate-500 dark:text-slate-400">
            {t(stockAdjustmentUnnumberedKey(adjustment.status))}
          </span>
        ) : (
          <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
            {adjustment.number}
          </span>
        ),
    },
    {
      key: 'status',
      header: t(`${P}.columns.status`),
      render: (adjustment) => <StockAdjustmentStatusBadge status={adjustment.status} />,
    },
    {
      key: 'warehouse',
      header: t(`${P}.columns.warehouse`),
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
    ...(seesSeveralBranches(me, getActiveBranch(), 'administrationStockAdjustment.view')
      ? [
          {
            key: 'branch',
            header: t(`${P}.columns.branch`),
            render: (adjustment: AdministrationStockAdjustmentDto) =>
              localized(adjustment.branchName, locale),
          },
        ]
      : []),
    {
      key: 'lines',
      header: t(`${P}.columns.lines`),
      align: 'end',
      render: (adjustment) => (
        <span className="whitespace-nowrap tabular-nums">
          {formatNumber(adjustment.lineCount, locale)}
        </span>
      ),
    },
    {
      key: 'writtenBy',
      header: t(`${P}.columns.writtenBy`),
      render: (adjustment) => <BuyerName userId={adjustment.createdByUserId} />,
    },
    {
      key: 'created',
      header: t(`${P}.columns.created`),
      render: (adjustment) => (
        <span className="whitespace-nowrap">{formatDate(adjustment.createdAt, locale)}</span>
      ),
    },
  ];

  const empty = hasActiveFilters
    ? 'filtered'
    : can('administrationStockAdjustment.create')
      ? 'noneCreate'
      : 'none';

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME}>
        <PageHeader
          title={t('administration.nav.stockAdjustments')}
          breadcrumbs={[
            { label: t('administration.module.title'), to: '/administration' },
            { label: t('administration.nav.stockAdjustments') },
          ]}
          actions={
            <>
              <Can permission="administrationStockAdjustment.approve">
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<InboxIcon className="h-4 w-4" />}
                  onClick={() => navigate('/administration/stock-adjustments/awaiting-decision')}
                >
                  {t('administration.purchaseRequests.awaiting.title')}
                </Button>
              </Can>
              <Can permission="administrationStockAdjustment.create">
                <Button
                  size="sm"
                  leftIcon={<PlusIcon className="h-4 w-4" />}
                  onClick={() => navigate('/administration/stock-adjustments/new')}
                >
                  {t(`${P}.create`)}
                </Button>
              </Can>
            </>
          }
        />

        <FilterBar
          hasActiveFilters={hasActiveFilters}
          onClear={() => patch({ q: null, status: null, warehouse: null, from: null, to: null })}
        >
          <SearchInput
            value={search}
            onChange={(value) => patch({ q: value || null })}
            placeholder={t(`${P}.searchPlaceholder`)}
            className="w-64"
          />
          <MultiSelect
            label={t('administration.status.filterAll')}
            options={ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES.map((one) => ({
              value: one,
              label: t(`${P}.status.${one}`),
            }))}
            value={status === '' ? [] : status.split(',')}
            onChange={(values) => patch({ status: values.length === 0 ? null : values.join(',') })}
          />
          {/* A SEARCH, retired warehouses included: the adjustments of one stay. */}
          {store.allowed || warehouseId === '' ? (
            <div className="w-64">
              <ReferencePicker
                {...store.box}
                searchLabel={t(`${P}.columns.warehouse`)}
                onChange={(id, _label, row) => {
                  store.pick(id, row);
                  patch({ warehouse: id || null });
                }}
              />
            </div>
          ) : (
            <LinkChip
              of="warehouse"
              label={store.label}
              clearLabel={t('administration.warehouses.picker.clearPick')}
              onClear={() => patch({ warehouse: null })}
            />
          )}
          <DayBox
            label={t(`${P}.filters.from`)}
            value={from}
            {...(to === '' ? {} : { max: to })}
            onPick={(day) => patch({ from: day })}
          />
          <DayBox
            label={t(`${P}.filters.to`)}
            name={t(`${P}.filters.toLabel`)}
            value={to}
            {...(from === '' ? {} : { min: from })}
            onPick={(day) => patch({ to: day })}
          />
        </FilterBar>

        {/* The lower floor, as the orders' register: a filtered bar takes a second line at 1280. */}
        <div className={BOARD_TABLE_FILL_LOW}>
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(adjustment) => adjustment.id}
            // An empty answer is said only once it is this page's own, and is not being asked again.
            loading={isLoading || (noRow && (isPlaceholderData || (isFetching && page > 1)))}
            error={isError ? error : undefined}
            onRetry={() => void refetch()}
            onRowClick={(adjustment) =>
              navigate(`/administration/stock-adjustments/${adjustment.id}`)
            }
            empty={t(`${P}.empty.${empty}`)}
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
