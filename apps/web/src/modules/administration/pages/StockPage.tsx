// The stock «المخزون» (P5 plan §9.4): what each store holds of each item that ever moved in it. Written
// after the module's purchase-order register, in the board frame (OD-83 B): only the rows scroll. A row
// opens the item's movements in that store, and its button the item's card there on the same days (P5.W6b).
// The header opens all the movements, the opening balances each store began with (P5.W2), a store's card, and
// the integrity report (P5.W6b): that one to whoever holds this page's key for the whole company, since the
// server gives it to no other and `can()` knows no scope. Nothing is changed here: a balance moves when a
// document is posted.
//
// THE HEADER WRITES THE BALANCES TO A FILE TOO (P5.W6a): every one the filters find, under the export's own
// key, so it may hold more than the list or less of it, as that key reaches.
//
// THE BALANCE IS SHORT OF WHAT WAS ISSUED ON PAPER until issues are recorded here (P6, P5Q-9). That is
// said above the filters whatever the list holds, since any figure on it would mislead without it.
//
// LOW IS THE SERVER'S WORD (`belowMin`), true at the minimum as under it, in colour and in words. An item
// with no minimum is never low.
//
// «قيد التوريد» COMES WITH A LEVEL, for whoever may see orders: the API sends null otherwise, and the
// column then goes. A dash in it would read as "nothing on order".
//
// Its filters are the server's, URL-synced and remembered across visits: any part of the item's code or
// name, one store, a category with its subcategories, and one level. THE ITEM comes from the address alone,
// where no page writes one yet, so it is a chip that says which, taken off by its own button, and is not
// remembered. A store an address
// holds is such a chip too for whoever may not search the warehouses. The category's filter needs the
// categories' read, which the stock's key does not open, so a reader without it sees no such filter.
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ADMINISTRATION_STOCK_BALANCE_LEVELS,
  cairoYmd,
  type AdministrationStockBalanceDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Can, useHasAnyPermission } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { Badge } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { BOARD_FRAME, BOARD_TABLE_FILL_LOW } from '../../../shared/ui/board-scroll';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { Select } from '../../../shared/ui/form';
import { Pagination } from '../../../shared/ui/Pagination';
import { RowActions } from '../../../shared/ui/RowActions';
import { SearchInput } from '../../../shared/ui/SearchInput';
import {
  BoxIcon,
  ClipboardIcon,
  DownloadIcon,
  HistoryIcon,
  ShieldIcon,
  WarehouseIcon,
} from '../../../shared/ui/icons';
import { toast } from '../../../shared/ui/toast/toast-store';
import { cn } from '../../../shared/lib/cn';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber, localized } from '../../../shared/lib/format';
import { useBackToLastPage } from '../../../shared/lib/useBackToLastPage';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { useAdministrationItem } from '../api/catalog-queries';
import { exportStockBalances } from '../api/stock-api';
import { useStockBalances } from '../api/stock-queries';
import { CATEGORY_READ_KEYS, CatalogSelect } from '../components/CatalogSelect';
import { ITEM_PICKER_GRANTS } from '../components/ItemPicker';
import { LinkChip } from '../components/LinkChip';
import { ReferencePicker } from '../components/ReferencePicker';
import { useWarehouseFilter } from '../components/WarehousePicker';
import { holdsOrgWide } from '../lib/purchase-order-view';
import { formatYmd } from '../lib/purchase-request-view';
import { stockItemCardPath } from '../lib/stock-card-view';
import { daysOfBalance, isStockLevel, stockEmptyKey, stockMovementsPath } from '../lib/stock-view';

/**
 * Remembered across visits: this screen's filters and view preferences. `page` is derived, and the item
 * is what one link asked about: neither is kept.
 */
const REMEMBERED_FILTERS = ['q', 'warehouse', 'category', 'level', 'size'] as const;

const DEFAULT_PAGE_SIZE = 25;

const P = 'administration.stock';

/** What a store holds of an item, marked where it is at its minimum or under it. */
export const OnHand = ({
  row,
}: {
  row: Pick<AdministrationStockBalanceDto, 'belowMin' | 'onHandQty'>;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  return (
    <span className="flex flex-wrap items-center justify-end gap-1.5" data-below-min={row.belowMin}>
      <span
        className={cn(
          'whitespace-nowrap tabular-nums',
          row.belowMin && 'font-semibold text-amber-700 dark:text-amber-400',
        )}
      >
        {formatNumber(row.onHandQty, locale)}
      </span>
      {row.belowMin && (
        <Badge size="sm" tone="warning" className="whitespace-nowrap">
          {t(`${P}.belowMin`)}
        </Badge>
      )}
    </span>
  );
};

/** What every balance leaves out until issues are recorded here (P5Q-9), wherever one is read. */
export const IssuedOnPaperNote = (): JSX.Element => {
  const t = useT();
  return (
    <p
      role="note"
      data-stock-limit=""
      className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
    >
      {t(`${P}.issuedOnPaper`)}
    </p>
  );
};

export const StockPage = (): JSX.Element => {
  const t = useT();
  const canAny = useHasAnyPermission();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const me = useAppSelector((state) => state.auth.me);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const filtersByCategory = canAny(CATEGORY_READ_KEYS);
  const search = sp.get('q') ?? '';
  const warehouseId = sp.get('warehouse') ?? '';
  // A remembered category is asked for only by a reader who can see the filter that set it.
  const categoryId = filtersByCategory ? (sp.get('category') ?? '') : '';
  const itemId = sp.get('item') ?? '';
  const levelParam = sp.get('level') ?? '';
  const level = isStockLevel(levelParam) ? levelParam : '';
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
  const hasActiveFilters = [search, warehouseId, categoryId, itemId, level].some(
    (value) => value !== '',
  );

  /** The filters by the server's own names: the list sends them with its page, and the file alone. */
  const filters = {
    ...(search === '' ? {} : { search }),
    ...(warehouseId === '' ? {} : { warehouseId }),
    ...(categoryId === '' ? {} : { categoryId }),
    ...(itemId === '' ? {} : { itemId }),
    ...(level === '' ? {} : { level }),
  };
  const { data, isLoading, isFetching, isPlaceholderData, isError, error, refetch } =
    useStockBalances({ page, pageSize, ...filters });

  // The page before stays while the next one loads. Its rows still name what the address holds; one with
  // no row leaves the names to the records, and cannot say that this address finds none.
  const rows = data?.items ?? [];
  const noRow = data !== undefined && rows.length === 0;
  const store = useWarehouseFilter({
    id: warehouseId,
    ofRow: rows.find((row) => row.warehouseId === warehouseId)?.warehouseName,
    noRow,
  });
  const item = useAdministrationItem(noRow && canAny([...ITEM_PICKER_GRANTS]) ? itemId : '');
  const itemCode = rows.find((row) => row.itemId === itemId)?.itemCode ?? item.data?.code;

  // An item that came in leaves the list of those at their minimum, and choosing a branch in the top bar keeps
  // the page and leaves fewer: a page past the last one would say that nothing is there. Replaced in the
  // address, so that Back does not lead there again.
  useBackToLastPage({
    page,
    rows: rows.length,
    totalPages: data?.meta.totalPages ?? 1,
    settled: data !== undefined && !isPlaceholderData && !isFetching && !isError,
    onPage: (next) => patch({ page: next === 1 ? null : String(next) }, false, { replace: true }),
  });

  const openCard = (row: AdministrationStockBalanceDto): void => {
    const today = cairoYmd(new Date());
    navigate(stockItemCardPath({ ...row, ...daysOfBalance(row, today) }, today));
  };

  const quantity = (qty: number | null): JSX.Element => (
    <span className="whitespace-nowrap tabular-nums">{formatNumber(qty, locale)}</span>
  );

  const columns: Column<AdministrationStockBalanceDto>[] = [
    {
      key: 'itemCode',
      header: t(`${P}.columns.itemCode`),
      render: (row) => (
        <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
          {row.itemCode}
        </span>
      ),
    },
    {
      key: 'item',
      header: t(`${P}.columns.item`),
      render: (row) => localized(row.itemName, locale),
    },
    {
      key: 'warehouse',
      header: t(`${P}.columns.warehouse`),
      // The code too: no branch is shown, and stores of two branches may share a name.
      render: (row) => (
        <>
          <span className="block">{localized(row.warehouseName, locale)}</span>
          <span className="block text-xs text-slate-500 dark:text-slate-400">
            <span dir="ltr" className="whitespace-nowrap font-mono">
              {row.warehouseCode}
            </span>
          </span>
        </>
      ),
    },
    {
      key: 'unit',
      header: t(`${P}.columns.unit`),
      render: (row) => (row.unitName === null ? '—' : localized(row.unitName, locale)),
    },
    {
      key: 'onHand',
      header: t(`${P}.columns.onHand`),
      align: 'end',
      render: (row) => <OnHand row={row} />,
    },
    {
      key: 'minQty',
      header: t(`${P}.columns.minQty`),
      align: 'end',
      render: (row) => quantity(row.minQty),
    },
    {
      key: 'lastMovement',
      header: t(`${P}.columns.lastMovement`),
      // Cairo's day for every reader, as the movements' days are.
      render: (row) => (
        <span className="whitespace-nowrap">
          {formatYmd(cairoYmd(new Date(row.lastMovementAt)), locale)}
        </span>
      ),
    },
    // By the rows and not by the address: a page kept from before the level was chosen says none.
    ...(rows.some((row) => row.onOrderQty !== null)
      ? [
          {
            key: 'onOrder',
            header: t(`${P}.columns.onOrder`),
            align: 'end' as const,
            render: (row: AdministrationStockBalanceDto) => quantity(row.onOrderQty),
          },
        ]
      : []),
    {
      key: 'actions',
      header: t(`${P}.columns.actions`),
      align: 'end',
      render: (row) => (
        // The row opens the movements; its own button must not also open them.
        <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
          <RowActions>
            <Button
              size="icon"
              variant="ghost"
              aria-label={`${t(`${P}.itemCard.title`)} — ${localized(row.itemName, locale)}`}
              title={t(`${P}.itemCard.title`)}
              onClick={() => openCard(row)}
            >
              <BoxIcon className="h-4 w-4" />
            </Button>
          </RowActions>
        </span>
      ),
    },
  ];

  const [exporting, setExporting] = useState(false);
  const runExport = async (): Promise<void> => {
    setExporting(true);
    try {
      await exportStockBalances(filters);
    } catch (failure) {
      toast.error(t(`${P}.exportFailed`), errorMessage(failure, locale));
    } finally {
      setExporting(false);
    }
  };

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME}>
        <PageHeader
          title={t('administration.nav.stock')}
          breadcrumbs={[
            { label: t('administration.module.title'), to: '/administration' },
            { label: t('administration.nav.stock') },
          ]}
          actions={
            // The first three have no gate of their own: what they open is read under this page's key.
            <>
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<HistoryIcon className="h-4 w-4" />}
                onClick={() => navigate('/administration/stock/movements')}
              >
                {t(`${P}.movements.title`)}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<ClipboardIcon className="h-4 w-4" />}
                onClick={() => navigate('/administration/stock/opening-balances')}
              >
                {t('administration.openingBalances.title')}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<WarehouseIcon className="h-4 w-4" />}
                onClick={() =>
                  navigate(
                    `/administration/stock/warehouse-card${warehouseId === '' ? '' : `?warehouse=${warehouseId}`}`,
                  )
                }
              >
                {t(`${P}.warehouseCard.title`)}
              </Button>
              {holdsOrgWide(me, 'administrationStock.view') && (
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<ShieldIcon className="h-4 w-4" />}
                  onClick={() => navigate('/administration/reports/stock-integrity')}
                >
                  {t(`${P}.integrity.title`)}
                </Button>
              )}
              <Can permission="administrationStock.export">
                <Button
                  size="sm"
                  variant="secondary"
                  loading={exporting}
                  leftIcon={<DownloadIcon className="h-4 w-4" />}
                  data-stock-export=""
                  onClick={() => void runExport()}
                >
                  {t('administration.rfqs.comparison.export')}
                </Button>
              </Can>
            </>
          }
        />

        <IssuedOnPaperNote />

        <FilterBar
          hasActiveFilters={hasActiveFilters}
          onClear={() =>
            patch({ q: null, warehouse: null, category: null, item: null, level: null })
          }
        >
          <SearchInput
            value={search}
            onChange={(value) => patch({ q: value || null })}
            placeholder={t(`${P}.searchPlaceholder`)}
            className="w-64"
          />
          {/* A SEARCH, retired warehouses included: what is left in one stays in the list. */}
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
          <Select
            aria-label={t(`${P}.filters.level`)}
            value={level}
            onChange={(e) => patch({ level: e.target.value || null })}
            className="w-auto"
          >
            <option value="">{t(`${P}.level.all`)}</option>
            {ADMINISTRATION_STOCK_BALANCE_LEVELS.map((one) => (
              <option key={one} value={one}>
                {t(`${P}.level.${one}`)}
              </option>
            ))}
          </Select>
          {itemId !== '' && (
            <LinkChip
              of="item"
              {...(itemCode === undefined
                ? { label: t(`${P}.filters.item`) }
                : { label: t(`${P}.filters.itemIs`), number: itemCode })}
              clearLabel={t('administration.items.picker.clearPick')}
              onClear={() => patch({ item: null })}
            />
          )}
        </FilterBar>

        {/* The lower floor, as the orders' register: a filtered bar takes a second line at 1280 by 720,
            and under the notice the higher floor would then scroll the whole frame. */}
        <div className={BOARD_TABLE_FILL_LOW}>
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(row) => `${row.warehouseId}:${row.itemId}`}
            // An empty answer is said only once it is this page's own, and is not being asked again.
            loading={isLoading || (noRow && (isPlaceholderData || (isFetching && page > 1)))}
            error={isError ? error : undefined}
            onRetry={() => void refetch()}
            onRowClick={(row) => navigate(stockMovementsPath(row, cairoYmd(new Date())))}
            empty={t(
              `${P}.empty.${stockEmptyKey({ level, search, categoryId, itemId, warehouseId })}`,
            )}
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
