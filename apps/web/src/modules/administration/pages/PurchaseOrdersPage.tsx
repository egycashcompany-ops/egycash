// The register of the purchase orders «أوامر الشراء» (P4 plan §9.4): what was ordered of whom, for how
// much and by when, the newest first — the server's own order, the only one it answers. Written after
// the module's RFQ register, in the board frame (OD-83 B): only the rows scroll. A row opens its
// record; every act on an order is there.
//
// Its filters are the server's, URL-synced and remembered across visits: the start of a number or any
// part of the supplier's name, several statuses at once, one supplier, and the days it was written.
// THE RFQ AND THE PURCHASE REQUEST come from a link alone: they are the link's question, so each is a
// chip that says which, taken off by its own button, and neither is remembered. A supplier an address
// holds is such a chip too for whoever may not search suppliers, so no list is narrowed unsaid.
//
// THE BRANCH IS SHOWN ONLY TO WHOEVER READS MORE THAN ONE (`seesSeveralBranches`): to anyone else it
// would say their own on every row.
//
// NO «NEW» HERE: an order starts from an award, on the request for quotation's record. The header's two
// buttons open the orders awaiting a decision, for whoever may decide them, and write the register to a
// file (P4.W4): every order its filters find, under the export's own key, so it may hold more than the
// list or less of it, as that key reaches.
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ADMINISTRATION_PURCHASE_ORDER_STATUSES,
  type AdministrationPurchaseOrderDto,
  type AdministrationPurchaseOrderStatus,
  type Locale,
  type LocalizedString,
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
import { Input } from '../../../shared/ui/form';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { Pagination } from '../../../shared/ui/Pagination';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { CloseIcon, DownloadIcon, InboxIcon } from '../../../shared/ui/icons';
import { toast } from '../../../shared/ui/toast/toast-store';
import { getActiveBranch } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatDate, formatMoney, localized } from '../../../shared/lib/format';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { exportPurchaseOrders } from '../api/purchase-orders-api';
import { usePurchaseOrders } from '../api/purchase-orders-queries';
import { usePurchaseRequest } from '../api/purchase-requests-queries';
import { useRfq } from '../api/rfqs-queries';
import { useAdministrationSupplier, useSupplierFilterSearch } from '../api/suppliers-queries';
import { PurchaseOrderStatusBadge } from '../components/PurchaseOrderStatusBadge';
import { ReferencePicker } from '../components/ReferencePicker';
import { SUPPLIER_PICKER_GRANT } from '../components/SupplierPicker';
import { purchaseOrderUnnumberedKey, seesSeveralBranches } from '../lib/purchase-order-view';
import { formatYmd, nameOf } from '../lib/purchase-request-view';

/**
 * Remembered across visits: this screen's filters and view preferences. `page` is derived, and an RFQ
 * or a purchase request is what one link asked about: none of them is kept.
 */
const REMEMBERED_FILTERS = ['q', 'status', 'supplier', 'from', 'to', 'size'] as const;

const DEFAULT_PAGE_SIZE = 25;

const P = 'administration.purchaseOrders';

const isStatus = (value: string): value is AdministrationPurchaseOrderStatus =>
  (ADMINISTRATION_PURCHASE_ORDER_STATUSES as readonly string[]).includes(value);

/** The buyer, by name: the row keeps the id alone, and the directory reads a page's names at once. */
export const BuyerName = ({ userId }: { userId: string | null }): JSX.Element => {
  const name = nameOf(useDirectoryProfile(userId).data);
  return name === null ? <>—</> : <span dir="auto">{name}</span>;
};

/** What the link that opened the register asked for, and the way to stop asking. */
const LinkChip = ({
  of,
  label,
  number,
  clearLabel,
  onClear,
}: {
  of: 'request' | 'rfq' | 'supplier';
  label: string;
  /** The document's number after the label, kept whole where a phone breaks the line. */
  number?: string;
  clearLabel: string;
  onClear: () => void;
}): JSX.Element => (
  <span
    data-order-chip={of}
    className="inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 py-1 pe-1 ps-3 text-sm text-brand-800 dark:border-brand-900 dark:bg-brand-950/40 dark:text-brand-200"
  >
    <span className="min-w-0">
      {label}
      {number !== undefined && (
        <>
          {' '}
          <span dir="ltr" className="whitespace-nowrap">
            {number}
          </span>
        </>
      )}
    </span>
    <button
      type="button"
      onClick={onClear}
      aria-label={clearLabel}
      title={clearLabel}
      className="rounded-md p-1 text-brand-700 hover:bg-brand-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 dark:text-brand-300 dark:hover:bg-brand-900/60"
    >
      <CloseIcon className="h-3.5 w-3.5" />
    </button>
  </span>
);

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
  const supplierId = sp.get('supplier') ?? '';
  const from = sp.get('from') ?? '';
  const to = sp.get('to') ?? '';
  const rfqId = sp.get('rfqId') ?? '';
  const purchaseRequestId = sp.get('purchaseRequestId') ?? '';
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;

  const patch = (updates: Record<string, string | null>, resetPage = true): void => {
    const next = new URLSearchParams(sp);
    for (const [key, val] of Object.entries(updates)) {
      if (val === null || val === '') next.delete(key);
      else next.set(key, val);
    }
    if (resetPage && !('page' in updates)) next.delete('page');
    setSp(next);
  };
  const hasActiveFilters = [search, status, supplierId, from, to, rfqId, purchaseRequestId].some(
    (value) => value !== '',
  );

  /** The filters by the server's own names: the list sends them with its page, and the file alone. */
  const filters = useMemo(
    () => ({
      ...(search === '' ? {} : { search }),
      ...(status === '' ? {} : { status }),
      ...(supplierId === '' ? {} : { supplierId }),
      ...(rfqId === '' ? {} : { rfqId }),
      ...(purchaseRequestId === '' ? {} : { purchaseRequestId }),
      ...(from === '' ? {} : { from }),
      ...(to === '' ? {} : { to }),
    }),
    [search, status, supplierId, rfqId, purchaseRequestId, from, to],
  );
  const params = useMemo(() => ({ page, pageSize, ...filters }), [page, pageSize, filters]);
  const { data, isLoading, isError, error, refetch } = usePurchaseOrders(params);

  // A chip's words: the pick supplies the supplier's name, kept WITH the id it was picked for, so back
  // and forward name the address and not the last pick, and in both languages, as the top bar changes
  // them over an open page. A link or a remembered filter holds the id alone: a row of it says the name,
  // and with no row its own record is asked, by whoever may read it. Until one says it, no name is said.
  const rows = data?.items ?? [];
  const noRow = data !== undefined && rows.length === 0;
  const maySearchSuppliers = can(SUPPLIER_PICKER_GRANT);
  const [picked, setPicked] = useState<{ id: string; name: LocalizedString | null }>({
    id: '',
    name: null,
  });
  const pickedName = picked.id === supplierId ? picked.name : null;
  const ofRow = rows.find((order) => order.supplier.supplierId === supplierId);
  const supplier = useAdministrationSupplier(
    noRow && pickedName === null && maySearchSuppliers ? supplierId : '',
  );
  const supplierName = pickedName ?? ofRow?.supplier.name ?? supplier.data?.name;
  const supplierLabel =
    supplierName === undefined ? t(`${P}.filters.supplier`) : localized(supplierName, locale);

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
          <span className="whitespace-nowrap">{formatYmd(order.expectedDeliveryAt, locale)}</span>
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
          {/* A SEARCH, retired suppliers included: the orders placed with one stay. */}
          {supplierId !== '' && !maySearchSuppliers ? (
            <LinkChip
              of="supplier"
              label={supplierLabel}
              clearLabel={t('administration.rfqs.suppliers.clearPick')}
              onClear={() => patch({ supplier: null })}
            />
          ) : (
            <div className="w-64">
              <ReferencePicker
                inBar
                value={supplierId}
                valueLabel={supplierLabel}
                onChange={(id, _label, row) => {
                  setPicked({ id, name: row?.name ?? null });
                  patch({ supplier: id || null });
                }}
                allowed={maySearchSuppliers}
                useSearch={useSupplierFilterSearch}
                searchLabel={t(`${P}.columns.supplier`)}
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
                  placeholder: `${P}.filters.supplierPlaceholder`,
                  noResults: `${P}.filters.supplierNone`,
                  noAccess: `${P}.filters.supplierNoAccess`,
                  clearPick: 'administration.rfqs.suppliers.clearPick',
                }}
              />
            </div>
          )}
          <label className="flex items-center gap-1.5 text-sm text-slate-500">
            <span className="hidden whitespace-nowrap sm:inline">{t(`${P}.filters.from`)}</span>
            <Input
              type="date"
              dir="ltr"
              aria-label={t(`${P}.filters.from`)}
              value={from}
              {...(to === '' ? {} : { max: to })}
              onChange={(e) => patch({ from: e.target.value || null })}
              className="w-auto"
            />
          </label>
          <label className="flex items-center gap-1.5 text-sm text-slate-500">
            <span className="hidden whitespace-nowrap sm:inline">{t(`${P}.filters.to`)}</span>
            <Input
              type="date"
              dir="ltr"
              aria-label={t(`${P}.filters.toLabel`)}
              value={to}
              {...(from === '' ? {} : { min: from })}
              onChange={(e) => patch({ to: e.target.value || null })}
              className="w-auto"
            />
          </label>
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
            loading={isLoading}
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
