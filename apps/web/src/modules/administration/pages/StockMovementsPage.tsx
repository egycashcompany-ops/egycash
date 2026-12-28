// The movements of the stock «حركة المخزون» (P5 plan §9.4): what moved in and out of each store, by which
// document and by whom, the newest first — the server's own order, the only one it answers. Written
// after the module's purchase-order register, in the board frame (OD-83 B): only the rows scroll.
//
// ALWAYS OF A PERIOD. The server answers none without its two days, so each box always holds one: a visit
// opens on the last thirty days, and a box emptied goes back to the day it opens on. The period is not
// remembered, or tomorrow would open on last week; nor is the item, which a balance's row brings. A
// period the server would refuse is refused here first, in the table's place.
//
// THE HEADER WRITES THE MOVEMENTS TO A FILE (P5.W6a): every one the filters find in the period, under the
// export's own key, so it may hold more than the list or less of it, as that key reaches. A period refused
// here is not sent for a file either, and the button says why.
//
// NO RUNNING BALANCE: the ledger stores none, and a page of filtered movements could only guess at one.
// The item's card is the page that works it out, and while one item is asked for the header opens it, on
// the same store and the same days (P5.W6b).
//
// ONE ITEM'S TOTALS stand over the rows, by kind, as the server counts them over every page: the
// quantities of two items do not add up, so without an item there are none.
//
// A UNIT'S COST is a column only while a row carries one. The server sends none to whoever may not see
// it, and a column of dashes would tell them that there is something they are not shown.
//
// A ROW OPENS NOTHING, as a movement has no record: its document's number is the link, where it opens.
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ADMINISTRATION_STOCK_MOVEMENT_KINDS,
  cairoYmd,
  type AdministrationStockMovementDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Can } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { Button } from '../../../shared/ui/Button';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import {
  BOARD_FRAME,
  BOARD_TABLE_FILL,
  BOARD_TABLE_FILL_LOW,
} from '../../../shared/ui/board-scroll';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { Pagination } from '../../../shared/ui/Pagination';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { StatStrip } from '../../../shared/ui/StatStrip';
import { BoxIcon, DownloadIcon } from '../../../shared/ui/icons';
import { toast } from '../../../shared/ui/toast/toast-store';
import { errorMessage } from '../../../shared/lib/errors';
import {
  formatBusinessDateTime,
  formatMoney,
  formatNumber,
  localized,
} from '../../../shared/lib/format';
import { useBackToLastPage } from '../../../shared/lib/useBackToLastPage';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { exportStockMovements } from '../api/stock-api';
import { useStockMovements } from '../api/stock-queries';
import { DayBox } from '../components/DayBox';
import { useStockedItemFilter } from '../components/ItemPicker';
import { LinkChip } from '../components/LinkChip';
import { ReferencePicker } from '../components/ReferencePicker';
import {
  MovedQty,
  MovementDocument,
  MovementKind,
  MovementReason,
  MovementWarehouse,
  StockCode,
  StockRangeRefused,
  useStockRangeWords,
} from '../components/StockMovementCells';
import { useWarehouseFilter } from '../components/WarehousePicker';
import { stockItemCardPath } from '../lib/stock-card-view';
import {
  defaultStockRange,
  isMovementKind,
  readStockRange,
  stockRangeProblem,
  stockTotalCells,
} from '../lib/stock-view';
import { BuyerName } from './PurchaseOrdersPage';

/**
 * Remembered across visits: this screen's filters and view preferences. `page` is derived, the period
 * opens on its own days, and the item is what one link asked about: none of them is kept.
 */
const REMEMBERED_FILTERS = ['q', 'warehouse', 'kind', 'size'] as const;

const DEFAULT_PAGE_SIZE = 25;

const P = 'administration.stock';

export const StockMovementsPage = (): JSX.Element => {
  const t = useT();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const search = sp.get('q') ?? '';
  const warehouseId = sp.get('warehouse') ?? '';
  const itemId = sp.get('item') ?? '';
  const kinds = (sp.get('kind') ?? '').split(',').filter(isMovementKind);
  const kind = kinds.join(',');
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;

  const today = cairoYmd(new Date());
  const opensOn = defaultStockRange(today);
  const { from, to } = readStockRange({ from: sp.get('from'), to: sp.get('to') }, today);
  const problem = stockRangeProblem({ from, to });
  const refusedPeriod = useStockRangeWords(problem);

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
  const hasActiveFilters =
    [search, warehouseId, itemId, kind].some((value) => value !== '') ||
    from !== opensOn.from ||
    to !== opensOn.to;

  /**
   * The filters by the server's own names, the period always among them: the list sends them with its page,
   * and the file alone.
   */
  const filters = {
    ...(search === '' ? {} : { search }),
    ...(warehouseId === '' ? {} : { warehouseId }),
    ...(itemId === '' ? {} : { itemId }),
    ...(kind === '' ? {} : { kinds: kind }),
    from,
    to,
  };
  const { data, isLoading, isFetching, isPlaceholderData, isError, error, refetch } =
    useStockMovements({ page, pageSize, ...filters }, problem === null);
  // `data` stays the answer before this one while the next is out, and while a refused period keeps it
  // from being asked: its rows still name what the address holds, and are not drawn under a refusal. One
  // with no row leaves the names to the records, and cannot say that this address finds none.
  const rows = data?.items ?? [];
  const noRow = rows.length === 0 && (data !== undefined || problem !== null);

  const store = useWarehouseFilter({
    id: warehouseId,
    ofRow: rows.find((movement) => movement.warehouseId === warehouseId)?.warehouseName,
    noRow,
  });

  // Choosing a branch in the top bar keeps the page and leaves fewer: a page past the last one would say that
  // nothing moved. Replaced in the address, so that Back does not lead there again.
  useBackToLastPage({
    page,
    rows: rows.length,
    totalPages: data?.meta.totalPages ?? 1,
    settled: data !== undefined && !isPlaceholderData && !isFetching && !isError,
    onPage: (next) => patch({ page: next === 1 ? null : String(next) }, false, { replace: true }),
  });

  const ofItem = rows.find((movement) => movement.itemId === itemId);
  const item = useStockedItemFilter({ id: itemId, ofRow: ofItem?.itemName, noRow });

  /** A total is said in the item's own unit, by a row of it, else by its record. */
  const unitName = ofItem?.unitName ?? item.record?.unitName ?? null;
  const total = (qty: number): string =>
    unitName === null
      ? formatNumber(qty, locale)
      : `${formatNumber(qty, locale)} ${localized(unitName, locale)}`;

  const columns: Column<AdministrationStockMovementDto>[] = [
    {
      key: 'at',
      header: t(`${P}.movements.columns.at`),
      // Cairo's clock for every reader, as the period is cut by it.
      render: (movement) => (
        <span className="whitespace-nowrap">{formatBusinessDateTime(movement.at, locale)}</span>
      ),
    },
    {
      key: 'document',
      header: t(`${P}.movements.columns.document`),
      render: ({ document }) => <MovementDocument document={document} />,
    },
    {
      key: 'kind',
      header: t(`${P}.movements.columns.kind`),
      render: ({ kind: moved }) => <MovementKind kind={moved} />,
    },
    {
      key: 'itemCode',
      header: t(`${P}.columns.itemCode`),
      render: (movement) => <StockCode value={movement.itemCode} />,
    },
    {
      key: 'item',
      header: t(`${P}.columns.item`),
      render: (movement) =>
        movement.itemName === null ? '—' : localized(movement.itemName, locale),
    },
    {
      key: 'warehouse',
      header: t(`${P}.columns.warehouse`),
      render: ({ warehouseName, warehouseCode }) => (
        <MovementWarehouse warehouseName={warehouseName} warehouseCode={warehouseCode} />
      ),
    },
    {
      key: 'in',
      header: t(`${P}.movements.columns.in`),
      align: 'end',
      render: (movement) => <MovedQty movement={movement} direction="in" />,
    },
    {
      key: 'out',
      header: t(`${P}.movements.columns.out`),
      align: 'end',
      render: (movement) => <MovedQty movement={movement} direction="out" />,
    },
    {
      key: 'by',
      header: t(`${P}.movements.columns.by`),
      render: (movement) => <BuyerName userId={movement.byUserId} />,
    },
    {
      key: 'reason',
      header: t(`${P}.movements.columns.reason`),
      render: ({ kind: moved, reasonCode, reason }) => (
        <MovementReason kind={moved} reasonCode={reasonCode} reason={reason} />
      ),
    },
    ...(rows.some((movement) => movement.unitCost !== null)
      ? [
          {
            key: 'unitCost',
            header: t(`${P}.movements.columns.unitCost`),
            align: 'end' as const,
            render: ({ unitCost, currency }: AdministrationStockMovementDto) =>
              unitCost === null || currency === null ? (
                '—'
              ) : (
                <span className="whitespace-nowrap tabular-nums">
                  {formatMoney(unitCost, currency, locale)}
                </span>
              ),
          },
        ]
      : []),
  ];

  const [exporting, setExporting] = useState(false);
  const runExport = async (): Promise<void> => {
    setExporting(true);
    try {
      await exportStockMovements(filters);
    } catch (failure) {
      toast.error(t(`${P}.movements.exportFailed`), errorMessage(failure, locale));
    } finally {
      setExporting(false);
    }
  };

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME}>
        <PageHeader
          title={t(`${P}.movements.title`)}
          breadcrumbs={[
            { label: t('administration.module.title'), to: '/administration' },
            { label: t('administration.nav.stock'), to: '/administration/stock' },
            { label: t(`${P}.movements.title`) },
          ]}
          actions={
            <>
              {/* The card has no gate of its own: it is read under this page's key. */}
              {itemId !== '' && problem === null && (
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<BoxIcon className="h-4 w-4" />}
                  onClick={() =>
                    navigate(stockItemCardPath({ itemId, warehouseId, from, to }, today))
                  }
                >
                  {t(`${P}.itemCard.title`)}
                </Button>
              )}
              <Can permission="administrationStock.export">
                <Button
                  size="sm"
                  variant="secondary"
                  loading={exporting}
                  disabled={refusedPeriod !== undefined}
                  {...(refusedPeriod === undefined ? {} : { title: refusedPeriod })}
                  leftIcon={<DownloadIcon className="h-4 w-4" />}
                  data-movements-export=""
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
            patch({ q: null, warehouse: null, item: null, kind: null, from: null, to: null })
          }
        >
          <SearchInput
            value={search}
            onChange={(value) => patch({ q: value || null })}
            placeholder={t(`${P}.movements.searchPlaceholder`)}
            className="w-64"
          />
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
                searchLabel={t(`${P}.columns.warehouse`)}
                onChange={(id, _label, row) => {
                  store.pick(id, row);
                  patch({ warehouse: id || null });
                }}
              />
            </div>
          )}
          {itemId !== '' && !item.allowed ? (
            <LinkChip
              of="item"
              label={item.label}
              clearLabel={t('administration.items.picker.clearPick')}
              onClear={() => patch({ item: null })}
            />
          ) : (
            <div className="w-64">
              <ReferencePicker
                {...item.box}
                searchLabel={t(`${P}.columns.item`)}
                onChange={(id, _label, row) => {
                  item.pick(id, row);
                  patch({ item: id || null });
                }}
              />
            </div>
          )}
          <MultiSelect
            label={t(`${P}.movements.allKinds`)}
            options={ADMINISTRATION_STOCK_MOVEMENT_KINDS.map((one) => ({
              value: one,
              label: t(`${P}.kind.${one}`),
            }))}
            value={kinds}
            onChange={(values) => patch({ kind: values.length === 0 ? null : values.join(',') })}
          />
          {/* A day the period opens on anyway is not written, so a link to this list keeps moving
              with the calendar. */}
          <DayBox
            label={t(`${P}.movements.filters.from`)}
            value={from}
            max={to}
            onPick={(day) => patch({ from: day === opensOn.from ? null : day })}
          />
          <DayBox
            label={t(`${P}.movements.filters.to`)}
            value={to}
            min={from}
            onPick={(day) => patch({ to: day === opensOn.to ? null : day })}
          />
        </FilterBar>

        {itemId !== '' && problem === null && (
          <div data-stock-totals="">
            <StatStrip
              columns={6}
              items={stockTotalCells(data?.meta.totals, kinds).map(({ kind: one, qty }) => ({
                key: one,
                label: t(`${P}.kind.${one}`),
                // The answer kept while the next is read may be of another item.
                loading: isLoading || isPlaceholderData,
                ...(qty === undefined ? {} : { value: total(qty) }),
              }))}
            />
          </div>
        )}

        {refusedPeriod === undefined ? (
          // The lower floor, as the purchase orders' register: the bar takes two lines at 1280. Under
          // one item's totals it would leave a single row, so the frame scrolls there instead.
          <div className={itemId === '' ? BOARD_TABLE_FILL_LOW : BOARD_TABLE_FILL}>
            <DataTable
              columns={columns}
              rows={rows}
              rowKey={(movement) => movement.id}
              // An empty answer is said only once it is this page's own, and is not being asked again.
              loading={isLoading || (noRow && (isPlaceholderData || (isFetching && page > 1)))}
              error={isError ? error : undefined}
              onRetry={() => void refetch()}
              empty={t(
                [search, warehouseId, itemId, kind].some((value) => value !== '')
                  ? `${P}.movements.emptyFiltered`
                  : `${P}.movements.empty`,
              )}
              stickyHead
            />
          </div>
        ) : (
          <StockRangeRefused words={refusedPeriod} />
        )}
        {problem === null && data !== undefined && data.meta.totalItems > 0 && (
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
