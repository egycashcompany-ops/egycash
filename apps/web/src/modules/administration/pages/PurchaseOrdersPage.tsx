// The register of the purchase orders «أوامر الشراء» (P4 plan §9.4): what was ordered of whom, for how
// much and by when, what has arrived of it and whether it is late, the newest first — the server's own
// order, the only one it answers. Written after the module's RFQ register, in the board frame (OD-83 B):
// only the rows scroll. A row opens its record; every act on an order is there.
//
// Its filters are the server's, URL-synced and remembered across visits: the start of a number or any
// part of the supplier's name, several statuses at once, what has arrived, one supplier, and the days it
// was written.
// THE RFQ AND THE PURCHASE REQUEST come from a link alone: they are the link's question, so each is a
// chip that says which, taken off by its own button, and neither is remembered. A supplier an address
// holds is such a chip too for whoever may not search suppliers, so no list is narrowed unsaid.
//
// THE BRANCH IS SHOWN ONLY TO WHOEVER READS MORE THAN ONE (`seesSeveralBranches`): to anyone else it
// would say their own on every row.
//
// THE SUPPLY IS SAID OF AN ORDER THAT WAS SENT, and is a dash on any other (P5.W5a). Its filter answers as
// the server keeps it, so "nothing has arrived" finds a draft and a cancelled order too, each with its dash.
//
// NO «NEW» HERE: an order starts from an award, on the request for quotation's record. The header's two
// buttons open the orders awaiting a decision, for whoever may decide them, and write the register to a
// file (P4.W4): every order its filters find, under the export's own key, so it may hold more than the
// list or less of it, as that key reaches.
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ADMINISTRATION_PURCHASE_ORDER_RECEIPT_STATUSES,
  ADMINISTRATION_PURCHASE_ORDER_STATUSES,
  type AdministrationPurchaseOrderDto,
  type AdministrationPurchaseOrderReceiptStatus,
  type AdministrationPurchaseOrderStatus,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Can, useCan } from '../../../platform/rbac/Can';
import { useDirectoryProfile } from '../../../platform/directory';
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
import { formatDate, formatMoney, localized } from '../../../shared/lib/format';
import { useBackToLastPage } from '../../../shared/lib/useBackToLastPage';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { exportPurchaseOrders } from '../api/purchase-orders-api';
import { usePurchaseOrders } from '../api/purchase-orders-queries';
import { usePurchaseRequest } from '../api/purchase-requests-queries';
import { useRfq } from '../api/rfqs-queries';
import { DayBox } from '../components/DayBox';
import { LinkChip } from '../components/LinkChip';
import { PurchaseOrderStatusBadge } from '../components/PurchaseOrderStatusBadge';
import { ReferencePicker } from '../components/ReferencePicker';
import { useSupplierFilter } from '../components/SupplierFilter';
import {
  purchaseOrderIsLate,
  purchaseOrderSupplyKey,
  purchaseOrderUnnumberedKey,
  seesSeveralBranches,
} from '../lib/purchase-order-view';
import { formatYmd, nameOf } from '../lib/purchase-request-view';

/**
 * Remembered across visits: this screen's filters and view preferences. `page` is derived, and an RFQ
 * or a purchase request is what one link asked about: none of them is kept.
 */
const REMEMBERED_FILTERS = ['q', 'status', 'supply', 'supplier', 'from', 'to', 'size'] as const;

const DEFAULT_PAGE_SIZE = 25;

const P = 'administration.purchaseOrders';

const isStatus = (value: string): value is AdministrationPurchaseOrderStatus =>
  (ADMINISTRATION_PURCHASE_ORDER_STATUSES as readonly string[]).includes(value);
const isSupply = (value: string): value is AdministrationPurchaseOrderReceiptStatus =>
  (ADMINISTRATION_PURCHASE_ORDER_RECEIPT_STATUSES as readonly string[]).includes(value);

/**
 * A person by name, such as an order's buyer or whoever wrote a stock adjustment: the row keeps the id
 * alone, and the directory reads a page's names at once.
 */
export const BuyerName = ({ userId }: { userId: string | null }): JSX.Element => {
  const name = nameOf(useDirectoryProfile(userId).data);
  return name === null ? <>—</> : <span dir="auto">{name}</span>;
};

export const PurchaseOrdersPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const me = useAppSelector((state) => state.auth.me);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const search = sp.get('q') ?? '';
  const status = (sp.get('status') ?? '').split(',').filter(isStatus).join(',');
  const supply = (sp.get('supply') ?? '').split(',').filter(isSupply).join(',');
  const supplierId = sp.get('supplier') ?? '';
  const from = sp.get('from') ?? '';
  const to = sp.get('to') ?? '';
  const rfqId = sp.get('rfqId') ?? '';
  const purchaseRequestId = sp.get('purchaseRequestId') ?? '';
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
    supply,
    supplierId,
    from,
    to,
    rfqId,
    purchaseRequestId,
  ].some((value) => value !== '');

  /** The filters by the server's own names: the list sends them with its page, and the file alone. */
  const filters = useMemo(
    () => ({
      ...(search === '' ? {} : { search }),
      ...(status === '' ? {} : { status }),
      ...(supply === '' ? {} : { receiptStatus: supply }),
      ...(supplierId === '' ? {} : { supplierId }),
      ...(rfqId === '' ? {} : { rfqId }),
      ...(purchaseRequestId === '' ? {} : { purchaseRequestId }),
      ...(from === '' ? {} : { from }),
      ...(to === '' ? {} : { to }),
    }),
    [search, status, supply, supplierId, rfqId, purchaseRequestId, from, to],
  );
  const params = useMemo(() => ({ page, pageSize, ...filters }), [page, pageSize, filters]);
  const { data, isLoading, isFetching, isPlaceholderData, isError, error, refetch } =
    usePurchaseOrders(params);

  // A chip's words: a link or a remembered filter holds an id alone. A row of it says the name, and with
  // no row its own record is asked, by whoever may read it. Until one says it, no name is said.
  const rows = data?.items ?? [];
  const noRow = data !== undefined && rows.length === 0;
  const supplier = useSupplierFilter({
    id: supplierId,
    ofRow: rows.find((order) => order.supplier.supplierId === supplierId)?.supplier.name,
    noRow,
    unnamed: t(`${P}.filters.supplier`),
  });

  // Choosing a branch in the top bar keeps the page and leaves fewer: a page past the last one would say that
  // there is no order. Replaced in the address, so that Back does not lead there again.
  useBackToLastPage({
    page,
    rows: rows.length,
    totalPages: data?.meta.totalPages ?? 1,
    settled: data !== undefined && !isPlaceholderData && !isFetching && !isError,
    onPage: (next) => patch({ page: next === 1 ? null : String(next) }, false, { replace: true }),
  });

  const rfq = useRfq(noRow && can('administrationRfq.view') ? rfqId : '');
  const rfqNumber = rows.find((order) => order.rfqId === rfqId)?.rfqNumber ?? rfq.data?.number;
  // No row says a request's number: the record is asked, which opens under either key.
  const mayReadRequests =
    can('administrationPurchaseRequest.view') || can('administrationPurchaseRequest.approve');
  const request = usePurchaseRequest(mayReadRequests ? purchaseRequestId : '');
  const requestNumber = request.data?.number;

  const columns: Column<AdministrationPurchaseOrderDto>[] = [
    {
      key: 'number',
      header: t(`${P}.columns.number`),
      // An order with no number is said in words, in the page's own direction.
      render: (order) =>
        order.number === null ? (
          <span className="whitespace-nowrap text-slate-500 dark:text-slate-400">
            {t(purchaseOrderUnnumberedKey(order.status))}
          </span>
        ) : (
          <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
            {order.number}
          </span>
        ),
    },
    {
      key: 'status',
      header: t(`${P}.columns.status`),
      render: (order) => <PurchaseOrderStatusBadge status={order.status} />,
    },
    {
      key: 'supply',
      header: t(`${P}.columns.supply`),
      // In words alone: the status keeps the row's one colour.
      render: (order) => {
        const key = purchaseOrderSupplyKey(order);
        return key === null ? '—' : t(key);
      },
    },
    {
      key: 'supplier',
      header: t(`${P}.columns.supplier`),
      render: (order) => <span dir="auto">{localized(order.supplier.name, locale)}</span>,
    },
    ...(seesSeveralBranches(me, getActiveBranch())
      ? [
          {
            key: 'branch',
            header: t(`${P}.columns.branch`),
            render: (order: AdministrationPurchaseOrderDto) => localized(order.branchName, locale),
          },
        ]
      : []),
    {
      key: 'rfq',
      header: t(`${P}.columns.rfq`),
      render: (order) =>
        order.rfqNumber === null ? (
          '—'
        ) : (
          <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
            {order.rfqNumber}
          </span>
        ),
    },
    {
      key: 'finalTotal',
      header: t(`${P}.columns.finalTotal`),
      align: 'end',
      render: (order) => (
        <span className="whitespace-nowrap tabular-nums">
          {formatMoney(order.finalTotal, order.currency, locale)}
        </span>
      ),
    },
    {
      key: 'delivery',
      header: t(`${P}.columns.delivery`),
      render: (order) =>
        order.expectedDeliveryAt === null ? (
          '—'
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="whitespace-nowrap">{formatYmd(order.expectedDeliveryAt, locale)}</span>
            {purchaseOrderIsLate(order, new Date()) && (
              <Badge size="sm" tone="danger" className="whitespace-nowrap">
                {t('administration.goodsReceipts.receivable.late')}
              </Badge>
            )}
          </div>
        ),
    },
    {
      key: 'buyer',
      header: t(`${P}.columns.buyer`),
      render: (order) => <BuyerName userId={order.createdByUserId} />,
    },
    {
      key: 'created',
      header: t(`${P}.columns.created`),
      render: (order) => (
        <span className="whitespace-nowrap">{formatDate(order.createdAt, locale)}</span>
      ),
    },
  ];

  const [exporting, setExporting] = useState(false);
  const runExport = async (): Promise<void> => {
    setExporting(true);
    try {
      await exportPurchaseOrders(filters);
    } catch (failure) {
      toast.error(t(`${P}.exportFailed`), errorMessage(failure, locale));
    } finally {
      setExporting(false);
    }
  };

  /** Whoever may write an order is told where one starts: at an award, on its RFQ. */
  const startsOne = can('administrationPurchaseOrder.create') && can('administrationRfq.view');
  const empty = t(
    `${P}.empty.${hasActiveFilters ? 'filtered' : startsOne ? 'noneCreate' : 'none'}`,
  );

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME}>
        <PageHeader
          title={t('administration.nav.purchaseOrders')}
          breadcrumbs={[
            { label: t('administration.module.title'), to: '/administration' },
            { label: t('administration.nav.purchaseOrders') },
          ]}
          actions={
            <>
              <Can permission="administrationPurchaseOrder.approve">
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<InboxIcon className="h-4 w-4" />}
                  onClick={() => navigate('/administration/purchase-orders/awaiting-decision')}
                >
                  {t('administration.purchaseRequests.awaiting.title')}
                </Button>
              </Can>
              <Can permission="administrationPurchaseOrder.export">
                <Button
                  size="sm"
                  variant="secondary"
                  loading={exporting}
                  leftIcon={<DownloadIcon className="h-4 w-4" />}
                  data-orders-export=""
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
              supply: null,
              supplier: null,
              from: null,
              to: null,
              rfqId: null,
              purchaseRequestId: null,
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
            options={ADMINISTRATION_PURCHASE_ORDER_STATUSES.map((one) => ({
              value: one,
              label: t(`${P}.status.${one}`),
            }))}
            value={status === '' ? [] : status.split(',')}
            onChange={(values) => patch({ status: values.length === 0 ? null : values.join(',') })}
          />
          <MultiSelect
            label={t(`${P}.columns.supply`)}
            options={ADMINISTRATION_PURCHASE_ORDER_RECEIPT_STATUSES.map((one) => ({
              value: one,
              label: t(`${P}.receiptStatus.${one}`),
            }))}
            value={supply === '' ? [] : supply.split(',')}
            onChange={(values) => patch({ supply: values.length === 0 ? null : values.join(',') })}
          />
          {/* A SEARCH, retired suppliers included: the orders placed with one stay. */}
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
                searchLabel={t(`${P}.columns.supplier`)}
                onChange={(id, _label, row) => {
                  supplier.pick(id, row);
                  patch({ supplier: id || null });
                }}
              />
            </div>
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
          {rfqId !== '' && (
            <LinkChip
              of="rfq"
              {...(rfqNumber == null
                ? { label: t(`${P}.filters.rfq`) }
                : { label: t(`${P}.filters.rfqIs`), number: rfqNumber })}
              clearLabel={t(`${P}.filters.clearRfq`)}
              onClear={() => patch({ rfqId: null })}
            />
          )}
          {purchaseRequestId !== '' && (
            <LinkChip
              of="request"
              {...(requestNumber == null
                ? { label: t(`${P}.filters.request`) }
                : { label: t(`${P}.filters.requestIs`), number: requestNumber })}
              clearLabel={t(`${P}.filters.clearRequest`)}
              onClear={() => patch({ purchaseRequestId: null })}
            />
          )}
        </FilterBar>

        {/* The lower floor, as the purchase requests' register: the bar takes two lines at 1280. */}
        <div className={BOARD_TABLE_FILL_LOW}>
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(order) => order.id}
            // An empty answer is said only once it is this page's own, and is not being asked again.
            loading={isLoading || (noRow && (isPlaceholderData || (isFetching && page > 1)))}
            error={isError ? error : undefined}
            onRetry={() => void refetch()}
            onRowClick={(order) => navigate(`/administration/purchase-orders/${order.id}`)}
            empty={empty}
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
