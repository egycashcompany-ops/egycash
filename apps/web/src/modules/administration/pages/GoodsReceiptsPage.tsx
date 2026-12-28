// The register of the goods receipts «أذون الاستلام» (P5 plan §9.4; P5.W3a): what came to each store, on
// which purchase order and by which of the supplier's papers, the newest first — the server's own order, the
// only one it answers. Written after the opening balances' register, in the board frame (OD-83 B): only the
// rows scroll. A row opens its record; every act on a receipt is there.
//
// NO «NEW» HERE: a receipt starts from an order and a store, so from what is still to come. The header's two
// buttons open that, for whoever may receive, and write the register to a file (P5.W6a): every receipt its
// filters find, under the export's own key, so it may hold more than the list or less of it, as that key
// reaches. An empty register sends whoever may receive to what is still to come too.
//
// Its filters are the server's, URL-synced and remembered across visits: the start of a number, several
// statuses at once, one store, one supplier, one item, and the days of the posting. A draft was posted on
// none, so the days leave every draft out, which is why their boxes say the posting. THE ORDER comes from a
// link alone: it is the link's question, so it is a chip, and is not remembered. A store, a supplier or an
// item an address holds is a chip too for whoever may not search them, so no list is narrowed unsaid.
//
// THE ORDER'S NUMBER IS TEXT: whoever keeps a store holds no key of orders, and may not open one.
//
// THE BRANCH IS SHOWN ONLY TO WHOEVER READS MORE THAN ONE (`seesSeveralBranches`), as on the openings'
// register. No price stands here for anybody (§9.3).
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ADMINISTRATION_POSTING_STATUSES,
  type AdministrationGoodsReceiptDto,
  type AdministrationPostingStatus,
  type Locale,
  type LocalizedString,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Can, useCan } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { Badge } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { BOARD_FRAME, BOARD_TABLE_FILL_LOW } from '../../../shared/ui/board-scroll';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { Pagination } from '../../../shared/ui/Pagination';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { DownloadIcon, InboxIcon } from '../../../shared/ui/icons';
import { toast } from '../../../shared/ui/toast/toast-store';
import { getActiveBranch } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatDate, formatNumber, localized } from '../../../shared/lib/format';
import { useBackToLastPage } from '../../../shared/lib/useBackToLastPage';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { useAdministrationItem, useItemFilterSearch } from '../api/catalog-queries';
import { exportGoodsReceipts } from '../api/goods-receipts-api';
import { useGoodsReceipts } from '../api/goods-receipts-queries';
import { DayBox } from '../components/DayBox';
import { ITEM_PICKER_GRANTS } from '../components/ItemPicker';
import { LinkChip } from '../components/LinkChip';
import { OrderChip } from '../components/OrderChip';
import { PostingStatusBadge } from '../components/PostingStatusBadge';
import { ReferencePicker } from '../components/ReferencePicker';
import { useSupplierFilter } from '../components/SupplierFilter';
import { useWarehouseFilter } from '../components/WarehousePicker';
import { seesSeveralBranches } from '../lib/purchase-order-view';
import { stockAdjustmentUnnumberedKey } from '../lib/stock-adjustment-view';
import { readDay } from '../lib/stock-view';

/**
 * Remembered across visits: this screen's filters and view preferences. `page` is derived, and an order is
 * what one link asked about: neither is kept.
 */
const REMEMBERED_FILTERS = [
  'q',
  'status',
  'warehouse',
  'supplier',
  'item',
  'from',
  'to',
  'size',
] as const;

const DEFAULT_PAGE_SIZE = 25;

const P = 'administration.goodsReceipts';
/** What every stock document says alike is said in the adjustment's words. */
const STOCK = 'administration.stockAdjustments';
const ORDER = 'administration.purchaseOrders';
/** The days of a posting, as the openings' register words them. */
const DAYS = 'administration.openingBalances.filters';

const isStatus = (value: string): value is AdministrationPostingStatus =>
  (ADMINISTRATION_POSTING_STATUSES as readonly string[]).includes(value);

export const GoodsReceiptsPage = (): JSX.Element => {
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
  const itemId = sp.get('item') ?? '';
  const from = readDay(sp.get('from'));
  const to = readDay(sp.get('to'));
  const purchaseOrderId = sp.get('purchaseOrderId') ?? '';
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
  const hasActiveFilters = [
    search,
    status,
    warehouseId,
    supplierId,
    itemId,
    from,
    to,
    purchaseOrderId,
  ].some((value) => value !== '');

  /** The filters by the server's own names: the list sends them with its page, and the file alone. */
  const filters = {
    ...(search === '' ? {} : { search }),
    ...(status === '' ? {} : { status }),
    ...(warehouseId === '' ? {} : { warehouseId }),
    ...(supplierId === '' ? {} : { supplierId }),
    ...(purchaseOrderId === '' ? {} : { purchaseOrderId }),
    ...(itemId === '' ? {} : { itemId }),
    ...(from === '' ? {} : { from }),
    ...(to === '' ? {} : { to }),
  };
  const { data, isLoading, isFetching, isPlaceholderData, isError, error, refetch } =
    useGoodsReceipts({ page, pageSize, ...filters });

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
    ofRow: rows.find((receipt) => receipt.supplier.supplierId === supplierId)?.supplier.name,
    noRow,
    unnamed: t(`${P}.filters.supplier`),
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

  // A page past the last one would say that there are no receipts, over a count of them: choosing a branch in
  // the top bar keeps the page and leaves fewer, and a draft once cancelled is not in the list of drafts.
  // Replaced in the address, so that Back does not lead there again. An empty answer kept from before is read
  // again first.
  useBackToLastPage({
    page,
    rows: rows.length,
    totalPages: data?.meta.totalPages ?? 1,
    settled: data !== undefined && !isPlaceholderData && !isFetching && !isError,
    onPage: (next) => patch({ page: next === 1 ? null : String(next) }, false, { replace: true }),
  });

  const columns: Column<AdministrationGoodsReceiptDto>[] = [
    {
      key: 'number',
      header: t(`${STOCK}.columns.number`),
      // A receipt with no number is said in words, in the page's own direction.
      render: (receipt) =>
        receipt.number === null ? (
          <span className="whitespace-nowrap text-slate-500 dark:text-slate-400">
            {t(stockAdjustmentUnnumberedKey(receipt.status))}
          </span>
        ) : (
          <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
            {receipt.number}
          </span>
        ),
    },
    {
      key: 'status',
      header: t(`${STOCK}.columns.status`),
      render: (receipt) => (
        <span className="flex flex-wrap items-center gap-1.5">
          <PostingStatusBadge status={receipt.status} />
          {receipt.hasRejected && (
            <Badge size="sm" tone="warning" className="whitespace-nowrap">
              {t(`${P}.rejected`)}
            </Badge>
          )}
        </span>
      ),
    },
    {
      key: 'order',
      header: t(`${ORDER}.sections.order`),
      render: (receipt) => (
        <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
          {receipt.purchaseOrderNumber}
        </span>
      ),
    },
    {
      key: 'supplier',
      header: t(`${ORDER}.columns.supplier`),
      render: (receipt) => <span dir="auto">{localized(receipt.supplier.name, locale)}</span>,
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
    ...(seesSeveralBranches(me, getActiveBranch(), 'administrationGoodsReceipt.view')
      ? [
          {
            key: 'branch',
            header: t(`${STOCK}.columns.branch`),
            render: (receipt: AdministrationGoodsReceiptDto) =>
              localized(receipt.branchName, locale),
          },
        ]
      : []),
    {
      key: 'deliveryNoteNo',
      header: t(`${P}.fields.deliveryNoteNo`),
      render: ({ deliveryNoteNo }) =>
        deliveryNoteNo === null ? '—' : <span dir="auto">{deliveryNoteNo}</span>,
    },
    {
      key: 'lines',
      header: t(`${STOCK}.columns.lines`),
      align: 'end',
      render: (receipt) => (
        <span className="whitespace-nowrap tabular-nums">
          {formatNumber(receipt.lineCount, locale)}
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

  const [exporting, setExporting] = useState(false);
  const runExport = async (): Promise<void> => {
    setExporting(true);
    try {
      await exportGoodsReceipts(filters);
    } catch (failure) {
      toast.error(t(`${P}.exportFailed`), errorMessage(failure, locale));
    } finally {
      setExporting(false);
    }
  };

  const empty = hasActiveFilters
    ? 'filtered'
    : can('administrationGoodsReceipt.create')
      ? 'noneCreate'
      : 'none';

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME}>
        <PageHeader
          title={t('administration.nav.goodsReceipts')}
          breadcrumbs={[
            { label: t('administration.module.title'), to: '/administration' },
            { label: t('administration.nav.goodsReceipts') },
          ]}
          actions={
            <>
              <Can permission="administrationGoodsReceipt.create">
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<InboxIcon className="h-4 w-4" />}
                  onClick={() => navigate('/administration/goods-receipts/receivable')}
                >
                  {t(`${P}.receivable.title`)}
                </Button>
              </Can>
              <Can permission="administrationGoodsReceipt.export">
                <Button
                  size="sm"
                  variant="secondary"
                  loading={exporting}
                  leftIcon={<DownloadIcon className="h-4 w-4" />}
                  data-receipts-export=""
                  onClick={() => void runExport()}
                >
                  {t('administration.rfqs.comparison.export')}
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
              warehouse: null,
              supplier: null,
              item: null,
              from: null,
              to: null,
              purchaseOrderId: null,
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
          {/* Three SEARCHES, retired ones included: what was received at a store, of a supplier or of an
              item stays. */}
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
                // One that no store keeps is received too (OD-14 C).
                useSearch={useItemFilterSearch}
                searchLabel={t(`${STOCK}.lines.item`)}
                rowId={(one) => one.id}
                rowLabel={(one) => localized(one.name, locale)}
                renderRow={(one) => (
                  <>
                    <span className="flex min-w-0 items-center gap-2">
                      <span>{localized(one.name, locale)}</span>
                      {!one.stockTracked && (
                        <Badge size="sm">{t('administration.items.picker.nonStock')}</Badge>
                      )}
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
                  noResults: `${P}.filters.itemNone`,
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
          <OrderChip
            id={purchaseOrderId}
            ofRow={
              rows.find((receipt) => receipt.purchaseOrderId === purchaseOrderId)
                ?.purchaseOrderNumber
            }
            noRow={noRow}
            onClear={() => patch({ purchaseOrderId: null })}
          />
        </FilterBar>

        {/* The lower floor, as the openings' register: the bar takes more than one line at 1280. */}
        <div className={BOARD_TABLE_FILL_LOW}>
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(receipt) => receipt.id}
            // An empty answer is said only once it is this page's own, and is not being asked again.
            loading={isLoading || (noRow && (isPlaceholderData || (isFetching && page > 1)))}
            error={isError ? error : undefined}
            onRetry={() => void refetch()}
            onRowClick={(receipt) => navigate(`/administration/goods-receipts/${receipt.id}`)}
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
