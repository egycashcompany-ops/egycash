// What is still to come to the reader's stores «بانتظار التوريد» (P5 plan §4.1, §9.4; P5.W3a): every line of
// an issued order with something left to deliver to a store the reader receives in, whoever bought it, under
// its order and its store, the earliest delivery day first — the server's own order. Written after the
// module's other list of lines (`AwaitingSourcingPage`), in the board frame (OD-83 B): only the rows scroll.
//
// ONE ROW PER LINE, UNDER A LINE THAT NAMES THE ORDER AND THE STORE: one order may bring goods to two
// stores, and each is a group of its own. A search finds a group, and the group is shown whole. A row opens
// nothing: it is a line, not a record.
//
// IT OPENS UNDER `.create` ALONE, so whoever holds no key of orders reads it: the order's number is text, and
// no price stands here for anybody (§9.3). Whoever may not read the receipts gets neither a link to one nor
// the crumb to their register.
//
// A RECEIPT STARTS HERE, from an order at a store: the button on each group's name opens the form on the two.
// The form asks for `.view` before `.create`, so whoever holds the second alone is not sent to a page that
// would refuse them.
//
// THE DRAFTS already written of an order at a store stand under its name: they hold none of its lines back,
// and a second receipt of the same goods is what they warn of.
//
// Its filters are the server's, URL-synced and remembered across visits. THE ORDER comes from a link alone:
// it is the link's question, so it is a chip, and is not remembered.
import { useMemo } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  type AdministrationReceivableLineDto,
  type AdministrationReceivableOrderDto,
  type Locale,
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
import { Pagination } from '../../../shared/ui/Pagination';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { formatNumber, localized } from '../../../shared/lib/format';
import { useBackToLastPage } from '../../../shared/lib/useBackToLastPage';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { useReceivable } from '../api/goods-receipts-queries';
import { isolatedLabel } from '../components/DocumentAttachments';
import { writerOf } from '../components/GoodsReceiptNotes';
import { LinkChip } from '../components/LinkChip';
import { OrderChip } from '../components/OrderChip';
import { ReferencePicker } from '../components/ReferencePicker';
import { useSupplierFilter } from '../components/SupplierFilter';
import { useWarehouseFilter } from '../components/WarehousePicker';
import { formatYmd } from '../lib/purchase-request-view';

/**
 * Remembered across visits: this screen's filters and view preferences. `page` is derived, and an order is
 * what one link asked about: neither is kept.
 */
const REMEMBERED_FILTERS = ['q', 'warehouse', 'supplier', 'size'] as const;

const DEFAULT_PAGE_SIZE = 25;

const P = 'administration.goodsReceipts';
/** What every stock document says alike is said in the adjustment's words. */
const STOCK = 'administration.stockAdjustments';
const ORDER = 'administration.purchaseOrders';

/** One line still to come, with the order and the store it is of. */
interface ReceivableRow {
  group: AdministrationReceivableOrderDto;
  line: AdministrationReceivableLineDto;
}

/** An order at a store: by the order alone, one that brings goods to two stores would be one group. */
const groupId = ({ purchaseOrderId, warehouse }: AdministrationReceivableOrderDto): string =>
  `${purchaseOrderId}:${warehouse.warehouseId}`;

/**
 * How wide a group's name may grow: the table keeps it at the start edge while the rows scroll sideways,
 * so one wider than a phone's screen would hide its own end. No theme step is that width.
 */
const GROUP_LABEL_WIDTH = 'max-w-[calc(100vw-8rem)]';

/**
 * An order at a store, named over its lines: its number, who brings it, to which store and by when, and the
 * way to record what came of it; and under them, each draft receipt already written of it there.
 */
const GroupLabel = ({ group }: { group: AdministrationReceivableOrderDto }): JSX.Element => {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { warehouse, expectedDeliveryAt } = group;
  const mayRead = can('administrationGoodsReceipt.view');
  return (
    <span className={`inline-flex flex-col gap-y-0.5 ${GROUP_LABEL_WIDTH}`}>
      <span className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <span dir="ltr" className="whitespace-nowrap font-mono text-xs">
          {group.purchaseOrderNumber}
        </span>
        <span dir="auto">{localized(group.supplier.name, locale)}</span>
        {/* Two stores may share a name, so the code stands beside it. */}
        <span>
          {localized(warehouse.name, locale)}{' '}
          <span dir="ltr" className="whitespace-nowrap font-mono text-xs">
            {warehouse.code}
          </span>
        </span>
        {expectedDeliveryAt !== null && (
          <span className="whitespace-nowrap">
            {t(`${ORDER}.columns.delivery`)}: {formatYmd(expectedDeliveryAt, locale)}
          </span>
        )}
        {group.isLate && (
          <Badge size="sm" tone="danger" className="whitespace-nowrap">
            {t(`${P}.receivable.late`)}
          </Badge>
        )}
        {mayRead && can('administrationGoodsReceipt.create') && (
          <Button
            size="sm"
            variant="secondary"
            className="shrink-0"
            // Every group has one, so its name says which order and which store it is of.
            aria-label={t(`${P}.receivable.recordOf`, {
              number: isolatedLabel(group.purchaseOrderNumber),
              store: isolatedLabel(localized(warehouse.name, locale)),
            })}
            onClick={() =>
              navigate(
                `/administration/goods-receipts/new?purchaseOrderId=${group.purchaseOrderId}&warehouseId=${group.warehouse.warehouseId}`,
              )
            }
          >
            {t(`${P}.receivable.record`)}
          </Button>
        )}
      </span>
      {group.drafts.map(({ id, writtenBy, day }) => {
        const name = writerOf(writtenBy);
        const on = { day: formatYmd(day, locale) };
        const words =
          name === null
            ? t(`${P}.receivable.draftOf`, on)
            : t(`${P}.receivable.draftBy`, { name, ...on });
        return (
          <span key={id} data-due-draft="" className="font-normal">
            {mayRead ? (
              <Link
                to={`/administration/goods-receipts/${id}`}
                className="text-brand-700 hover:underline dark:text-brand-300"
              >
                {words}
              </Link>
            ) : (
              words
            )}
          </span>
        );
      })}
    </span>
  );
};

export const ReceivableLinesPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const search = sp.get('q') ?? '';
  const warehouseId = sp.get('warehouse') ?? '';
  const supplierId = sp.get('supplier') ?? '';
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
  /** What the reader asked of the list, beside the order a link asked about. */
  const narrowed = [search, warehouseId, supplierId].some((value) => value !== '');

  const { data, isLoading, isFetching, isPlaceholderData, isError, error, refetch } = useReceivable(
    {
      page,
      pageSize,
      ...(search === '' ? {} : { search }),
      ...(warehouseId === '' ? {} : { warehouseId }),
      ...(supplierId === '' ? {} : { supplierId }),
      ...(purchaseOrderId === '' ? {} : { purchaseOrderId }),
    },
  );
  const rows = useMemo(
    (): ReceivableRow[] =>
      (data?.items ?? []).flatMap((group) => group.lines.map((line) => ({ group, line }))),
    [data],
  );

  // The page before stays while the next one loads. A group of it still names what the address holds; one
  // with none leaves the names to the records, and cannot say that this address finds nothing.
  const groups = data?.items ?? [];
  const noRow = data !== undefined && groups.length === 0;
  const store = useWarehouseFilter({
    id: warehouseId,
    ofRow: groups.find(({ warehouse }) => warehouse.warehouseId === warehouseId)?.warehouse.name,
    noRow,
  });
  const supplier = useSupplierFilter({
    id: supplierId,
    ofRow: groups.find((group) => group.supplier.supplierId === supplierId)?.supplier.name,
    noRow,
    unnamed: t(`${P}.filters.supplier`),
  });

  // The last group of the last page, once everything of it came, would leave a page that says nothing is
  // still to come. Replaced in the address, so that Back does not lead to the emptied page again. An empty
  // answer kept from before is read again first: more may be due there by now.
  useBackToLastPage({
    page,
    rows: groups.length,
    totalPages: data?.meta.totalPages ?? 1,
    settled: data !== undefined && !isPlaceholderData && !isFetching && !isError,
    onPage: (next) => patch({ page: next === 1 ? null : String(next) }, false, { replace: true }),
  });

  const figure = (qty: number): JSX.Element => (
    <span className="whitespace-nowrap tabular-nums">{formatNumber(qty, locale)}</span>
  );
  const columns: Column<ReceivableRow>[] = [
    {
      key: 'itemCode',
      header: t(`${STOCK}.lines.itemCode`),
      render: ({ line }) => (
        <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
          {line.itemCode}
        </span>
      ),
    },
    {
      key: 'item',
      header: t(`${STOCK}.lines.item`),
      render: ({ line }) => localized(line.itemName, locale),
    },
    {
      key: 'unit',
      header: t(`${STOCK}.lines.unit`),
      render: ({ line }) => (line.unitName === null ? '—' : localized(line.unitName, locale)),
    },
    {
      key: 'ordered',
      header: t(`${P}.receivable.ordered`),
      align: 'end',
      // What was cancelled of it is said, or the three figures would not add up.
      render: ({ line }) => (
        <>
          {figure(line.orderedQty)}
          {line.cancelledQty > 0 && (
            <span className="block whitespace-nowrap text-xs text-slate-500 dark:text-slate-400">
              {t(`${ORDER}.lines.cancelled`, { qty: formatNumber(line.cancelledQty, locale) })}
            </span>
          )}
        </>
      ),
    },
    {
      key: 'received',
      header: t(`${P}.receivable.received`),
      align: 'end',
      render: ({ line }) => figure(line.receivedQty),
    },
    {
      key: 'toCome',
      header: t(`${P}.lines.toCome`),
      align: 'end',
      render: ({ line }) => figure(line.toComeQty),
    },
  ];

  const empty = narrowed ? 'emptyFiltered' : purchaseOrderId === '' ? 'empty' : 'emptyOrder';

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME}>
        <PageHeader
          title={t(`${P}.receivable.title`)}
          breadcrumbs={[
            { label: t('administration.module.title'), to: '/administration' },
            // The register opens under `.view`; whoever holds `.create` alone would meet the forbidden
            // page there, so its crumb is a link only for a `.view` holder.
            can('administrationGoodsReceipt.view')
              ? {
                  label: t('administration.nav.goodsReceipts'),
                  to: '/administration/goods-receipts',
                }
              : { label: t('administration.nav.goodsReceipts') },
            { label: t(`${P}.receivable.title`) },
          ]}
        />

        <FilterBar
          hasActiveFilters={narrowed || purchaseOrderId !== ''}
          onClear={() => patch({ q: null, warehouse: null, supplier: null, purchaseOrderId: null })}
        >
          <SearchInput
            value={search}
            onChange={(value) => patch({ q: value || null })}
            placeholder={t(`${P}.receivable.searchPlaceholder`)}
            className="w-64"
          />
          {/* Two SEARCHES, retired ones included: an order issued before still brings its goods. */}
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
          <OrderChip
            id={purchaseOrderId}
            ofRow={
              groups.find((group) => group.purchaseOrderId === purchaseOrderId)?.purchaseOrderNumber
            }
            noRow={noRow}
            onClear={() => patch({ purchaseOrderId: null })}
          />
        </FilterBar>

        {/* The lower floor, as the receipts' register: the bar can take a second line at 1280. */}
        <div className={BOARD_TABLE_FILL_LOW}>
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={({ line }) => line.poLineId}
            // An empty answer is said only once it is this page's own, and is not being asked again.
            loading={isLoading || (noRow && (isPlaceholderData || (isFetching && page > 1)))}
            error={isError ? error : undefined}
            onRetry={() => void refetch()}
            group={{
              of: ({ group }) => groupId(group),
              label: (id) => {
                const group = groups.find((one) => groupId(one) === id);
                return group === undefined ? null : <GroupLabel group={group} />;
              },
              count: (n) => formatNumber(n, locale),
            }}
            empty={t(`${P}.receivable.${empty}`)}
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
