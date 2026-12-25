// The movements of the stock «حركة المخزون» (P5 plan §9.4): what moved in and out of each store, by which
// document and by whom, the newest first — the server's own order, the only one it answers. Written
// after the module's purchase-order register, in the board frame (OD-83 B): only the rows scroll.
//
// ALWAYS OF A PERIOD. The server answers none without its two days, so each box always holds one: a visit
// opens on the last thirty days, and a box emptied goes back to the day it opens on. The period is not
// remembered, or tomorrow would open on last week; nor is the item, which a balance's row brings. A
// period the server would refuse is refused here first, in the table's place.
//
// NO RUNNING BALANCE: the ledger stores none, and a page of filtered movements could only guess at one.
// The item card is the page that works it out (P5.W6).
//
// ONE ITEM'S TOTALS stand over the rows, by kind, as the server counts them over every page: the
// quantities of two items do not add up, so without an item there are none.
//
// A UNIT'S COST is a column only while a row carries one. The server sends none to whoever may not see
// it, and a column of dashes would tell them that there is something they are not shown.
//
// A ROW OPENS NOTHING, as a movement has no record: its document's number is the link, where it opens.
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ADMINISTRATION_STOCK_MOVEMENT_KINDS,
  ADMINISTRATION_STOCK_RANGE_MAX_DAYS,
  cairoYmd,
  type AdministrationStockDirection,
  type AdministrationStockMovementDto,
  type Locale,
  type LocalizedString,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { Badge } from '../../../shared/ui/Badge';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import {
  BOARD_FRAME,
  BOARD_TABLE_FILL,
  BOARD_TABLE_FILL_LOW,
} from '../../../shared/ui/board-scroll';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { Input } from '../../../shared/ui/form';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { Pagination } from '../../../shared/ui/Pagination';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { StatStrip } from '../../../shared/ui/StatStrip';
import {
  formatBusinessDateTime,
  formatMoney,
  formatNumber,
  localized,
} from '../../../shared/lib/format';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { useAdministrationItem, useStockedItemSearch } from '../api/catalog-queries';
import { useStockMovements } from '../api/stock-queries';
import { ITEM_PICKER_GRANTS } from '../components/ItemPicker';
import { LinkChip } from '../components/LinkChip';
import { ReferencePicker } from '../components/ReferencePicker';
import { useWarehouseFilter } from '../components/WarehousePicker';
import {
  STOCK_MOVEMENT_TONE,
  defaultStockRange,
  isMovementKind,
  readStockRange,
  stockDocumentPath,
  stockRangeProblem,
  stockReasonKey,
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

/**
 * One end of the period. A browser gives a date still being typed as '', or as a day of the year 2, 20
 * and 202, and the address would answer each with another day under the reader's hands: so the box keeps
 * what is typed until it is left, and hands over a day once its year is whole, or '' when left empty.
 */
const DayBox = ({
  label,
  value,
  onPick,
  ...bounds
}: {
  label: string;
  value: string;
  min?: string;
  max?: string;
  onPick: (day: string) => void;
}): JSX.Element => {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <label className="flex items-center gap-1.5 text-sm text-slate-500">
      <span className="hidden whitespace-nowrap sm:inline">{label}</span>
      <Input
        type="date"
        dir="ltr"
        aria-label={label}
        value={typed ?? value}
        {...bounds}
        onChange={(e) => {
          setTyped(e.target.value);
          if (e.target.value >= '1000') onPick(e.target.value);
        }}
        onBlur={(e) => {
          setTyped(null);
          if (e.target.value === '') onPick('');
        }}
        className="w-auto"
      />
    </label>
  );
};

export const StockMovementsPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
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

  const patch = (updates: Record<string, string | null>, resetPage = true): void => {
    const next = new URLSearchParams(sp);
    for (const [key, val] of Object.entries(updates)) {
      if (val === null || val === '') next.delete(key);
      else next.set(key, val);
    }
    if (resetPage && !('page' in updates)) next.delete('page');
    setSp(next);
  };
  const hasActiveFilters =
    [search, warehouseId, itemId, kind].some((value) => value !== '') ||
    from !== opensOn.from ||
    to !== opensOn.to;

  /** The filters by the server's own names, the period always among them. */
  const params = useMemo(
    () => ({
      page,
      pageSize,
      ...(search === '' ? {} : { search }),
      ...(warehouseId === '' ? {} : { warehouseId }),
      ...(itemId === '' ? {} : { itemId }),
      ...(kind === '' ? {} : { kinds: kind }),
      from,
      to,
    }),
    [page, pageSize, search, warehouseId, itemId, kind, from, to],
  );
  const { data, isLoading, isPlaceholderData, isError, error, refetch } = useStockMovements(
    params,
    problem === null,
  );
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

  // The item's name, as the store's: the pick supplies it, kept WITH the id it was picked for, else a
  // row of it, else, with no row, its own record. Until one says it, no name is said.
  const maySearchItems = ITEM_PICKER_GRANTS.some((grant) => can(grant));
  const [picked, setPicked] = useState<{ id: string; name: LocalizedString | null }>({
    id: '',
    name: null,
  });
  const pickedName = picked.id === itemId ? picked.name : null;
  const ofItem = rows.find((movement) => movement.itemId === itemId);
  const item = useAdministrationItem(noRow && maySearchItems ? itemId : '');
  const itemName = pickedName ?? ofItem?.itemName ?? item.data?.name;
  const itemLabel = itemName === undefined ? t(`${P}.filters.item`) : localized(itemName, locale);

  /** A total is said in the item's own unit, by a row of it, else by its record. */
  const unitName = ofItem?.unitName ?? item.data?.unitName ?? null;
  const total = (qty: number): string =>
    unitName === null
      ? formatNumber(qty, locale)
      : `${formatNumber(qty, locale)} ${localized(unitName, locale)}`;

  const code = (value: string | null): JSX.Element | string =>
    value === null ? (
      '—'
    ) : (
      <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
        {value}
      </span>
    );
  const moved =
    (direction: AdministrationStockDirection) =>
    (movement: AdministrationStockMovementDto): JSX.Element | string =>
      movement.direction === direction ? (
        <span className="whitespace-nowrap tabular-nums">{formatNumber(movement.qty, locale)}</span>
      ) : (
        '—'
      );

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
      render: ({ document }) => {
        const path = stockDocumentPath(document);
        return path === null ? (
          code(document.number)
        ) : (
          <Link
            to={path}
            dir="ltr"
            className="whitespace-nowrap font-mono text-xs text-brand-700 hover:underline dark:text-brand-300"
          >
            {document.number}
          </Link>
        );
      },
    },
    {
      key: 'kind',
      header: t(`${P}.movements.columns.kind`),
      render: (movement) => (
        <Badge size="sm" tone={STOCK_MOVEMENT_TONE[movement.kind]} className="whitespace-nowrap">
          {t(`${P}.kind.${movement.kind}`)}
        </Badge>
      ),
    },
    {
      key: 'itemCode',
      header: t(`${P}.columns.itemCode`),
      render: (movement) => code(movement.itemCode),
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
      // Two stores may share a name, so the code stands under it.
      render: ({ warehouseName, warehouseCode }) =>
        warehouseName === null ? (
          '—'
        ) : (
          <>
            <span className="block min-w-36">{localized(warehouseName, locale)}</span>
            <span className="block text-xs text-slate-500 dark:text-slate-400">
              <span dir="ltr" className="whitespace-nowrap font-mono">
                {warehouseCode}
              </span>
            </span>
          </>
        ),
    },
    {
      key: 'in',
      header: t(`${P}.movements.columns.in`),
      align: 'end',
      render: moved('in'),
    },
    {
      key: 'out',
      header: t(`${P}.movements.columns.out`),
      align: 'end',
      render: moved('out'),
    },
    {
      key: 'by',
      header: t(`${P}.movements.columns.by`),
      render: (movement) => <BuyerName userId={movement.byUserId} />,
    },
    {
      key: 'reason',
      header: t(`${P}.movements.columns.reason`),
      render: ({ reasonCode, reason }) => {
        const word = stockReasonKey(reasonCode);
        if (word === null && reason === null) return '—';
        return (
          <span className="flex max-w-xs flex-col gap-0.5 leading-tight">
            {word !== null && <span>{t(word)}</span>}
            {reason !== null && (
              <span className="text-xs text-slate-500 dark:text-slate-400">
                <span dir="auto">{reason}</span>
              </span>
            )}
          </span>
        );
      },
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
          {/* A SEARCH of the stocked items, retired ones included: what moved of one stays. */}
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
                useSearch={useStockedItemSearch}
                searchLabel={t(`${P}.columns.item`)}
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
                  placeholder: `${P}.searchPlaceholder`,
                  noResults: 'administration.items.picker.noStocked',
                  noAccess: `${P}.filters.itemNoAccess`,
                  clearPick: 'administration.items.picker.clearPick',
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

        {problem === null ? (
          // The lower floor, as the purchase orders' register: the bar takes two lines at 1280. Under
          // one item's totals it would leave a single row, so the frame scrolls there instead.
          <div className={itemId === '' ? BOARD_TABLE_FILL_LOW : BOARD_TABLE_FILL}>
            <DataTable
              columns={columns}
              rows={rows}
              rowKey={(movement) => movement.id}
              loading={isLoading || (isPlaceholderData && noRow)}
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
          <p
            role="alert"
            className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300"
          >
            {problem === 'order'
              ? t(`${P}.movements.rangeOrder`)
              : t(`${P}.movements.rangeTooLong`, {
                  max: formatNumber(ADMINISTRATION_STOCK_RANGE_MAX_DAYS, locale),
                })}
          </p>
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
