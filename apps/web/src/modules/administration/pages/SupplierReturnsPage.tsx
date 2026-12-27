// The register of the supplier returns «مرتجعات المشتريات» (P5 plan §9.4; P5.W4a): what went back to each
// supplier, or was entered wrongly on a receipt and put right, the newest first — the server's own order,
// the only one it answers. Written after the goods receipts' register, in the board frame (OD-83 B): only
// the rows scroll. A row opens its record; every act on a return is there.
//
// NO «NEW» HERE: a return is written on one posted receipt, and a list names none. An empty register says so
// to whoever may write one.
//
// Its filters are the server's, URL-synced and remembered across visits: the start of a return's number or
// of its receipt's, several statuses at once, one store, one supplier, and the days of the posting. A draft
// was posted on none, so the days leave every draft out, which is why their boxes say the posting. THE
// RECEIPT comes from a link alone: it is the link's question, so it is a chip, and is not remembered. A store
// or a supplier an address holds is a chip too for whoever may not search them, so no list is narrowed
// unsaid. The server narrows it by no item, so there is no box for one.
//
// THE RECEIPT'S NUMBER IS TEXT, as the order's is on the receipts' register: the row opens the return.
//
// THE BRANCH IS SHOWN ONLY TO WHOEVER READS MORE THAN ONE (`seesSeveralBranches`), as on the receipts'
// register. No price stands here for anybody (§9.3).
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ADMINISTRATION_POSTING_STATUSES,
  type AdministrationPostingStatus,
  type AdministrationSupplierReturnDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { BOARD_FRAME, BOARD_TABLE_FILL_LOW } from '../../../shared/ui/board-scroll';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { Pagination } from '../../../shared/ui/Pagination';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { getActiveBranch } from '../../../shared/lib/api-client';
import { formatDate, formatNumber, localized } from '../../../shared/lib/format';
import { useBackToLastPage } from '../../../shared/lib/useBackToLastPage';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { useSupplierReturns } from '../api/supplier-returns-queries';
import { DayBox } from '../components/DayBox';
import { LinkChip } from '../components/LinkChip';
import { PostingStatusBadge } from '../components/PostingStatusBadge';
import { ReceiptChip } from '../components/ReceiptChip';
import { ReferencePicker } from '../components/ReferencePicker';
import { useSupplierFilter } from '../components/SupplierFilter';
import { useWarehouseFilter } from '../components/WarehousePicker';
import { seesSeveralBranches } from '../lib/purchase-order-view';
import { stockAdjustmentUnnumberedKey } from '../lib/stock-adjustment-view';
import { readDay } from '../lib/stock-view';
import { returnReasonWords } from '../lib/supplier-return-view';

/**
 * Remembered across visits: this screen's filters and view preferences. `page` is derived, and a receipt is
 * what one link asked about: neither is kept.
 */
const REMEMBERED_FILTERS = ['q', 'status', 'warehouse', 'supplier', 'from', 'to', 'size'] as const;

const DEFAULT_PAGE_SIZE = 25;

const P = 'administration.supplierReturns';
/** What every stock document says alike is said in the adjustment's words. */
const STOCK = 'administration.stockAdjustments';
const ORDER = 'administration.purchaseOrders';
/** The days of a posting, as the openings' register words them. */
const DAYS = 'administration.openingBalances.filters';

const isStatus = (value: string): value is AdministrationPostingStatus =>
  (ADMINISTRATION_POSTING_STATUSES as readonly string[]).includes(value);

export const SupplierReturnsPage = (): JSX.Element => {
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
  const supplierId = sp.get('supplier') ?? '';
  const from = readDay(sp.get('from'));
  const to = readDay(sp.get('to'));
  const goodsReceiptId = sp.get('goodsReceiptId') ?? '';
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
  const hasActiveFilters = [search, status, warehouseId, supplierId, from, to, goodsReceiptId].some(
    (value) => value !== '',
  );

  const { data, isLoading, isFetching, isPlaceholderData, isError, error, refetch } =
    useSupplierReturns({
      page,
      pageSize,
      ...(search === '' ? {} : { search }),
      ...(status === '' ? {} : { status }),
      ...(warehouseId === '' ? {} : { warehouseId }),
      ...(supplierId === '' ? {} : { supplierId }),
      ...(goodsReceiptId === '' ? {} : { goodsReceiptId }),
      ...(from === '' ? {} : { from }),
      ...(to === '' ? {} : { to }),
    });

  // The page before stays while the next one loads. A row of it still names what the address holds; one
  // with no row leaves the names to the records, and cannot say that this address finds none.
  const rows = data?.items ?? [];
  const noRow = data !== undefined && rows.length === 0;
  const store = useWarehouseFilter({
    id: warehouseId,
    ofRow: rows.find(({ warehouse }) => warehouse.warehouseId === warehouseId)?.warehouse.name,
    noRow,
  });
  const supplier = useSupplierFilter({
    id: supplierId,
    ofRow: rows.find((row) => row.supplier.supplierId === supplierId)?.supplier.name,
    noRow,
    unnamed: t('administration.goodsReceipts.filters.supplier'),
  });

  // A page past the last one would say that there are no returns, over a count of them: choosing a branch in
  // the top bar keeps the page and leaves fewer, and a draft once posted is not in the list of drafts.
  // Replaced in the address, so that Back does not lead there again. An empty answer kept from before is read
  // again first.
  useBackToLastPage({
    page,
    rows: rows.length,
    totalPages: data?.meta.totalPages ?? 1,
    settled: data !== undefined && !isPlaceholderData && !isFetching && !isError,
    onPage: (next) => patch({ page: next === 1 ? null : String(next) }, false, { replace: true }),
  });

  const columns: Column<AdministrationSupplierReturnDto>[] = [
    {
      key: 'number',
      header: t(`${STOCK}.columns.number`),
      // A return with no number is said in words, in the page's own direction.
      render: (row) =>
        row.number === null ? (
          <span className="whitespace-nowrap text-slate-500 dark:text-slate-400">
            {t(stockAdjustmentUnnumberedKey(row.status))}
          </span>
        ) : (
          <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
            {row.number}
          </span>
        ),
    },
    {
      key: 'status',
      header: t(`${STOCK}.columns.status`),
      render: (row) => <PostingStatusBadge status={row.status} />,
    },
    {
      key: 'receipt',
      header: t(`${P}.fields.receipt`),
      render: (row) => (
        <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
          {row.goodsReceiptNumber}
        </span>
      ),
    },
    {
      key: 'supplier',
      header: t(`${ORDER}.columns.supplier`),
      render: (row) => <span dir="auto">{localized(row.supplier.name, locale)}</span>,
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
    ...(seesSeveralBranches(me, getActiveBranch(), 'administrationSupplierReturn.view')
      ? [
          {
            key: 'branch',
            header: t(`${STOCK}.columns.branch`),
            render: (row: AdministrationSupplierReturnDto) => localized(row.branchName, locale),
          },
        ]
      : []),
    {
      key: 'reasons',
      header: t(`${P}.columns.reasons`),
      // A draft may hold no line yet, and then gives none.
      render: ({ reasons }) =>
        reasons.length === 0 ? (
          '—'
        ) : (
          <span className="block max-w-xs">{returnReasonWords(reasons, t)}</span>
        ),
    },
    {
      key: 'lines',
      header: t(`${STOCK}.columns.lines`),
      align: 'end',
      render: (row) => (
        <span className="whitespace-nowrap tabular-nums">
          {formatNumber(row.lineCount, locale)}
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

  const empty = hasActiveFilters
    ? 'filtered'
    : can('administrationSupplierReturn.create')
      ? 'noneCreate'
      : 'none';

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME}>
        <PageHeader
          title={t('administration.nav.supplierReturns')}
          breadcrumbs={[
            { label: t('administration.module.title'), to: '/administration' },
            { label: t('administration.nav.supplierReturns') },
          ]}
        />

        <FilterBar
          hasActiveFilters={hasActiveFilters}
          onClear={() =>
            patch({
              q: null,
              status: null,
              warehouse: null,
              supplier: null,
              from: null,
              to: null,
              goodsReceiptId: null,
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
          {/* Two SEARCHES, retired ones included: what went back from a store or to a supplier stays. */}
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
          {supplierId !== '' && !supplier.allowed ? (
            <LinkChip
              of="supplier"
              label={supplier.label}
              clearLabel={t('administration.rfqs.suppliers.clearPick')}
              onClear={() => patch({ supplier: null })}
            />
          ) : (
            <div className="w-64">
              <ReferencePicker
                {...supplier.box}
                searchLabel={t(`${ORDER}.columns.supplier`)}
                onChange={(id, _label, row) => {
                  supplier.pick(id, row);
                  patch({ supplier: id || null });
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
          <ReceiptChip
            id={goodsReceiptId}
            ofRow={rows.find((row) => row.goodsReceiptId === goodsReceiptId)?.goodsReceiptNumber}
            noRow={noRow}
            onClear={() => patch({ goodsReceiptId: null })}
          />
        </FilterBar>

        {/* The lower floor, as the receipts' register: the bar takes more than one line at 1280. */}
        <div className={BOARD_TABLE_FILL_LOW}>
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
            // An empty answer is said only once it is this page's own, and is not being asked again.
            loading={isLoading || (noRow && (isPlaceholderData || (isFetching && page > 1)))}
            error={isError ? error : undefined}
            onRetry={() => void refetch()}
            onRowClick={(row) => navigate(`/administration/supplier-returns/${row.id}`)}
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
