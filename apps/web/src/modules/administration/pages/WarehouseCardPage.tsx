// A store's card «كارت مخزن» (P5 plan §7.13, §9.4): what one store held of each item when some days began,
// what came in and went out over them, and what it held when they ended. Written after the item's card, in the
// board frame (OD-83 B): only the rows scroll. A row opens its item's card there on the same days. The stock's
// header leads here, and each row of the warehouses.
//
// THE STORE COMES FIRST, since the server answers no card without one: until it is chosen nothing is asked, and
// neither the paper nor the file is offered. Clearing the filters keeps it.
//
// AN ITEM HAS A ROW ONCE IT MOVED IN THE STORE BY THE LAST OF THE DAYS, so one that moved before them alone has
// it with nothing in and nothing out: that is a 0, and not a dash. So an empty card speaks of the end of the
// days, and not of the days.
//
// THE PAPER HOLDS EVERY ITEM, whatever page is open, in the columns drawn here. THE FILE is the server's own:
// it goes as far as the export's key does, so it may hold more than the page or less of it, and it has the
// category and each kind of movement beside them.
//
// NO COST IS SAID, to anybody: the answer holds none.
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { cairoYmd, type AdministrationWarehouseCardRowDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Can, useHasAnyPermission } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { Button } from '../../../shared/ui/Button';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { BOARD_FRAME, BOARD_TABLE_FILL_LOW } from '../../../shared/ui/board-scroll';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { Pagination } from '../../../shared/ui/Pagination';
import { DownloadIcon, PrinterIcon, WarehouseIcon } from '../../../shared/ui/icons';
import { EmptyState } from '../../../shared/ui/states/EmptyState';
import { toast } from '../../../shared/ui/toast/toast-store';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber, localized } from '../../../shared/lib/format';
import { useBackToLastPage } from '../../../shared/lib/useBackToLastPage';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import {
  CardChangedError,
  exportWarehouseCard,
  readCategory,
  readWholeWarehouseCard,
} from '../api/reports-api';
import { useWarehouseCard } from '../api/reports-queries';
import { CATEGORY_READ_KEYS, CatalogSelect, categoryLabel } from '../components/CatalogSelect';
import { DayBox } from '../components/DayBox';
import { LinkChip } from '../components/LinkChip';
import { RecordErrorState } from '../components/RecordErrorState';
import { ReferencePicker } from '../components/ReferencePicker';
import {
  CardWarehouse,
  StockCode,
  StockRangeRefused,
  useStockRangeWords,
} from '../components/StockMovementCells';
import { useWarehouseFilter } from '../components/WarehousePicker';
import { printFormAndSay, usePaperPrint } from '../components/paper-print';
import { wasNotFound } from '../lib/refusals';
import { printStockCard, warehouseCardReport } from '../lib/stock-card-print';
import { stockItemCardPath } from '../lib/stock-card-view';
import { defaultStockRange, readStockRange, stockRangeProblem } from '../lib/stock-view';
import { IssuedOnPaperNote } from './StockPage';

/**
 * Remembered across visits: this screen's filters and view preferences. `page` is derived, and the days open
 * on their own: neither is kept.
 */
const REMEMBERED_FILTERS = ['warehouse', 'category', 'size'] as const;

const DEFAULT_PAGE_SIZE = 25;

const P = 'administration.stock';
const C = 'administration.stock.warehouseCard';

export const WarehouseCardPage = (): JSX.Element => {
  const t = useT();
  const canAny = useHasAnyPermission();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const filtersByCategory = canAny(CATEGORY_READ_KEYS);
  const warehouseId = sp.get('warehouse') ?? '';
  // A remembered category is asked for only by a reader who can see the filter that set it.
  const categoryId = filtersByCategory ? (sp.get('category') ?? '') : '';
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;

  const today = cairoYmd(new Date());
  const opensOn = defaultStockRange(today);
  const range = readStockRange({ from: sp.get('from'), to: sp.get('to') }, today);
  const { from, to } = range;
  const problem = stockRangeProblem(range);
  const refusedDays = useStockRangeWords(problem);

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
  const hasActiveFilters = categoryId !== '' || from !== opensOn.from || to !== opensOn.to;

  /** What the card is of, by the server's own names: the page adds its page, and the file sends it alone. */
  const question = {
    warehouseId,
    from,
    to,
    ...(categoryId === '' ? {} : { categoryId }),
  };
  const asked = warehouseId !== '' && problem === null;
  const { data, isLoading, isFetching, isPlaceholderData, isError, error, refetch } =
    useWarehouseCard({ page, pageSize, ...question }, asked);
  const rows = data?.card.rows ?? [];
  const noRow = data !== undefined && rows.length === 0;

  // The card names its own store; the record is asked only where no card is to come.
  const store = useWarehouseFilter({
    id: warehouseId,
    ofRow: data?.card.warehouse.name,
    noRow: data === undefined && (!asked || isError),
  });

  // A link may name a page that the card does not have, or has no more once an item left the category: one past
  // the last would say that nothing moved. Replaced in the address, so that Back does not lead there again.
  useBackToLastPage({
    page,
    rows: rows.length,
    totalPages: data?.meta.totalPages ?? 1,
    settled: data !== undefined && !isPlaceholderData && !isFetching && !isError,
    onPage: (next) => patch({ page: next === 1 ? null : String(next) }, false, { replace: true }),
  });

  const quantity = (qty: number): JSX.Element => (
    <span className="whitespace-nowrap tabular-nums">{formatNumber(qty, locale)}</span>
  );

  const columns: Column<AdministrationWarehouseCardRowDto>[] = [
    {
      key: 'itemCode',
      header: t(`${P}.columns.itemCode`),
      render: (row) => <StockCode value={row.itemCode} />,
    },
    {
      key: 'item',
      header: t(`${P}.columns.item`),
      render: (row) => localized(row.itemName, locale),
    },
    {
      key: 'unit',
      header: t(`${P}.columns.unit`),
      render: (row) => (row.unitName === null ? '—' : localized(row.unitName, locale)),
    },
    {
      key: 'opening',
      header: t(`${C}.opening`),
      align: 'end',
      render: (row) => quantity(row.openingQty),
    },
    {
      key: 'in',
      header: t(`${P}.movements.columns.in`),
      align: 'end',
      render: (row) => quantity(row.inQty),
    },
    {
      key: 'out',
      header: t(`${P}.movements.columns.out`),
      align: 'end',
      render: (row) => quantity(row.outQty),
    },
    {
      key: 'closing',
      header: t(`${C}.closing`),
      align: 'end',
      render: (row) => quantity(row.closingQty),
    },
  ];

  const [exporting, setExporting] = useState(false);
  const runExport = async (): Promise<void> => {
    setExporting(true);
    try {
      // An earlier card is never kept under another store, so the code is the one asked for.
      await exportWarehouseCard(question, data?.card.warehouse.code);
    } catch (failure) {
      toast.error(t(`${C}.exportFailed`), errorMessage(failure, locale));
    } finally {
      setExporting(false);
    }
  };

  const { printing, print } = usePaperPrint(() => void refetch());
  const printCard = (): Promise<{ refused: boolean }> =>
    printFormAndSay(
      ({ waiting }) =>
        printStockCard(waiting, async () => {
          // Its name is one short read, before the long ones.
          const category = categoryId === '' ? null : await readCategory(categoryId);
          return warehouseCardReport(await readWholeWarehouseCard(question), {
            category: category === null ? null : categoryLabel(category, 'ar'),
          });
        }),
      (failure) =>
        failure instanceof CardChangedError ? t(`${P}.cardChanged`) : errorMessage(failure, locale),
      t,
    );
  const refusedHere = refusedDays === undefined ? {} : { disabled: true, title: refusedDays };

  const inTheTablesPlace = (): JSX.Element => {
    if (warehouseId === '') {
      return (
        <EmptyState icon={<WarehouseIcon className="h-10 w-10" />} title={t(`${C}.pickFirst`)} />
      );
    }
    if (refusedDays !== undefined) return <StockRangeRefused words={refusedDays} />;
    if (isError && wasNotFound(error)) {
      return (
        <RecordErrorState error={error} words={t(`${C}.notFound`)} onRetry={() => void refetch()} />
      );
    }
    return (
      // The lower floor, as the stock's: the notice stands over the table too.
      <div className={BOARD_TABLE_FILL_LOW}>
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(row) => row.itemId}
          // An empty answer is said only once it is this page's own, and is not being asked again.
          loading={isLoading || (noRow && (isPlaceholderData || (isFetching && page > 1)))}
          error={isError ? error : undefined}
          onRetry={() => void refetch()}
          onRowClick={({ itemId }) =>
            navigate(stockItemCardPath({ itemId, warehouseId, from, to }, today))
          }
          empty={t(`${C}.${categoryId === '' ? 'empty' : 'emptyCategory'}`)}
          stickyHead
        />
      </div>
    );
  };

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME}>
        <PageHeader
          title={t(`${C}.title`)}
          breadcrumbs={[
            { label: t('administration.module.title'), to: '/administration' },
            { label: t('administration.nav.stock'), to: '/administration/stock' },
            { label: t(`${C}.title`) },
          ]}
          actions={
            warehouseId === '' ? undefined : (
              <>
                {/* The paper has no gate of its own: what it holds is read under this page's key. */}
                <Button
                  size="sm"
                  variant="secondary"
                  loading={printing}
                  {...refusedHere}
                  leftIcon={<PrinterIcon className="h-4 w-4" />}
                  data-warehouse-card-print=""
                  onClick={() => void print(printCard)}
                >
                  {t('common.print')}
                </Button>
                <Can permission="administrationStock.export">
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={exporting}
                    {...refusedHere}
                    leftIcon={<DownloadIcon className="h-4 w-4" />}
                    data-warehouse-card-export=""
                    onClick={() => void runExport()}
                  >
                    {t('administration.rfqs.comparison.export')}
                  </Button>
                </Can>
              </>
            )
          }
        />

        <IssuedOnPaperNote />

        <FilterBar
          hasActiveFilters={hasActiveFilters}
          onClear={() => patch({ category: null, from: null, to: null })}
        >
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
                  patch({ warehouse: id });
                }}
              />
            </div>
          )}
          {filtersByCategory && (
            <div className="w-56">
              <CatalogSelect
                kind="category"
                mode="filter"
                value={categoryId}
                onChange={(id) => patch({ category: id || null })}
                placeholder={t('administration.items.allCategories')}
                ariaLabel={t('administration.items.columns.category')}
              />
            </div>
          )}
          {/* A day the card opens on anyway is not written, so a link to it keeps moving with the calendar. */}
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

        {asked && data !== undefined && <CardWarehouse warehouse={data.card.warehouse} />}
        {inTheTablesPlace()}
        {asked && data !== undefined && data.meta.totalItems > 0 && (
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
