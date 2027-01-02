// An item's card «كارت صنف» (P5 plan §7.13, §9.4): every movement of one item over some days, the oldest
// first, between the balance they began from and the one they came to. In one store, or over every store
// within the reader's reach. Written after the movements' register, in the board frame (OD-83 B): only the
// rows scroll. The stock's rows, the item's record and the movements lead here.
//
// THE ITEM COMES FIRST, since the server answers no card without one: until it is chosen nothing is asked, and
// neither the paper nor the file is offered. Clearing the filters keeps it.
//
// THE BALANCES ARE THE ANSWER'S, the whole range's on every page, and are never worked out from the rows of
// one. A page of many says how many movements stand on the others, so that its first row is not read as
// following from the opening. The pages are counted by the movements, never by the lines drawn.
//
// THE DAYS open on the last thirty. In one store the start may be left empty for the item's whole history
// there, which the address keeps by a word (`lib/stock-card-view.ts`).
//
// THE PAPER HOLDS EVERY MOVEMENT OF THE DAYS, whatever page is open, and THE FILE is the server's own: it goes
// as far as the export's key does, so it may hold more than the page or less of it.
//
// NO COST IS SAID, to anybody: the answer holds none.
import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  cairoYmd,
  type AdministrationItemCardRowDto,
  type Locale,
  type LocalizedString,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Can } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { Button } from '../../../shared/ui/Button';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { BOARD_FRAME, BOARD_TABLE_FILL_LOW } from '../../../shared/ui/board-scroll';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { Pagination } from '../../../shared/ui/Pagination';
import { BoxIcon, DownloadIcon, PrinterIcon } from '../../../shared/ui/icons';
import { EmptyState } from '../../../shared/ui/states/EmptyState';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { toast } from '../../../shared/ui/toast/toast-store';
import { getActiveBranch } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatBusinessDateTime, formatNumber, localized } from '../../../shared/lib/format';
import { useBackToLastPage } from '../../../shared/lib/useBackToLastPage';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import {
  CardChangedError,
  exportItemCard,
  readBranchName,
  readWholeItemCard,
} from '../api/reports-api';
import { useItemCard } from '../api/reports-queries';
import { DayBox } from '../components/DayBox';
import { useStockedItemFilter } from '../components/ItemPicker';
import { LinkChip } from '../components/LinkChip';
import { RecordErrorState } from '../components/RecordErrorState';
import { ReferencePicker } from '../components/ReferencePicker';
import {
  CardWarehouse,
  MovedQty,
  MovementDocument,
  MovementKind,
  MovementReason,
  MovementWarehouse,
  StockRangeRefused,
  useStockRangeWords,
} from '../components/StockMovementCells';
import { useWarehouseFilter } from '../components/WarehousePicker';
import { printFormAndSay, usePaperPrint } from '../components/paper-print';
import { holdsOrgWide, narrowingBranch } from '../lib/purchase-order-view';
import { wasNotFound } from '../lib/refusals';
import { itemCardReport, printStockCard } from '../lib/stock-card-print';
import {
  WHOLE_HISTORY,
  itemCardDaysProblem,
  itemCardLineKey,
  itemCardLines,
  itemCardNotMovedKey,
  itemCardParty,
  movementsAround,
  readItemCardDays,
  type ItemCardLine,
} from '../lib/stock-card-view';
import { defaultStockRange } from '../lib/stock-view';
import { IssuedOnPaperNote } from './StockPage';

/**
 * Remembered across visits: this screen's filters and view preferences. `page` is derived, the days open on
 * their own, and the item is what one link asked about: none of them is kept.
 */
const REMEMBERED_FILTERS = ['warehouse', 'size'] as const;

const DEFAULT_PAGE_SIZE = 25;

/** The key that this page and its paper are read under. */
const STOCK_VIEW = 'administrationStock.view';

const P = 'administration.stock';
const K = 'administration.stock.itemCard';

const isBalance = (
  line: ItemCardLine,
): line is Extract<ItemCardLine, { is: 'closing' | 'opening' }> =>
  line.is === 'opening' || line.is === 'closing';

/** Whom the goods came from or went to, else why they were counted or written off. */
const OtherParty = ({ movement }: { movement: AdministrationItemCardRowDto }): JSX.Element => {
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const party = itemCardParty(movement);
  if (party === null) return <>—</>;
  if ('supplier' in party) return <span dir="auto">{localized(party.supplier, locale)}</span>;
  if ('department' in party) return <>{localized(party.department, locale)}</>;
  return <MovementReason {...movement} />;
};

export const ItemCardPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const me = useAppSelector((state) => state.auth.me);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const itemId = sp.get('item') ?? '';
  const warehouseId = sp.get('warehouse') ?? '';
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;

  const today = cairoYmd(new Date());
  const opensOn = defaultStockRange(today);
  const days = readItemCardDays({ from: sp.get('from'), to: sp.get('to'), warehouseId }, today);
  const { from, to } = days;
  const problem = itemCardDaysProblem(days, warehouseId);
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
  /** The whole history is one store's, so it goes with the store. */
  const patchStore = (id: string): void =>
    patch({ warehouse: id, ...(id === '' && from === null ? { from: null } : {}) });
  const hasActiveFilters = warehouseId !== '' || from !== opensOn.from || to !== opensOn.to;

  /** What the card is of, by the server's own names: the page adds its page, and the file sends it alone. */
  const question = {
    itemId,
    ...(warehouseId === '' ? {} : { warehouseId }),
    ...(from === null ? {} : { from }),
    to,
  };
  const asked = itemId !== '' && problem === null;
  const { data, isLoading, isFetching, isPlaceholderData, isError, error, refetch } = useItemCard(
    { page, pageSize, ...question },
    asked,
  );
  const card = data?.card;
  const noMovement = card !== undefined && card.rows.length === 0;

  // The card names its own item and store; the records are asked only where no card is to come.
  const noRow = card === undefined && (!asked || isError);
  const store = useWarehouseFilter({ id: warehouseId, ofRow: card?.warehouse?.name, noRow });
  const item = useStockedItemFilter({ id: itemId, ofRow: card?.item.name, noRow });

  // Choosing a branch in the top bar keeps the page and leaves fewer: a page past the last one would hold the
  // two balances and none of the movements between them. Replaced in the address, so that Back does not lead
  // there again.
  useBackToLastPage({
    page,
    rows: card?.rows.length ?? 0,
    totalPages: data?.meta.totalPages ?? 1,
    settled: data !== undefined && !isPlaceholderData && !isFetching && !isError,
    onPage: (next) => patch({ page: next === 1 ? null : String(next) }, false, { replace: true }),
  });

  /** A cell of the movements' own, empty on the lines between which they stand. */
  const ofMovement =
    (draw: (movement: AdministrationItemCardRowDto) => ReactNode) =>
    (line: ItemCardLine): ReactNode =>
      line.is === 'movement' ? draw(line.movement) : null;
  const quantity = (qty: number, unitName: LocalizedString | null = null): JSX.Element => (
    <span className="whitespace-nowrap tabular-nums">
      {formatNumber(qty, locale)}
      {unitName !== null && ` ${localized(unitName, locale)}`}
    </span>
  );
  /** What a line that is no movement says of itself, where a movement says its kind. */
  const said = (line: Exclude<ItemCardLine, { is: 'movement' }>): string => {
    switch (line.is) {
      case 'opening':
      case 'closing':
        return t(`${K}.${line.is}`);
      case 'before':
      case 'after':
        return t(`${K}.${line.is}`, { count: formatNumber(line.count, locale) });
      case 'notMoved':
        return card === undefined ? '' : t(`${K}.${itemCardNotMovedKey(card, today)}`);
    }
  };

  const columns: Column<ItemCardLine>[] = [
    {
      key: 'at',
      header: t(`${P}.movements.columns.at`),
      // Cairo's clock for every reader, as the days are cut by it.
      render: ofMovement(({ at }) => (
        <span className="whitespace-nowrap">{formatBusinessDateTime(at, locale)}</span>
      )),
    },
    {
      key: 'document',
      header: t(`${P}.movements.columns.document`),
      render: ofMovement(({ document }) => <MovementDocument document={document} />),
    },
    {
      key: 'kind',
      header: t(`${P}.movements.columns.kind`),
      render: (line) =>
        line.is === 'movement' ? <MovementKind kind={line.movement.kind} /> : said(line),
    },
    {
      key: 'party',
      header: t(`${K}.party`),
      render: ofMovement((movement) => <OtherParty movement={movement} />),
    },
    // The card of one store says it over the table.
    ...(warehouseId === ''
      ? [
          {
            key: 'warehouse',
            header: t(`${P}.columns.warehouse`),
            render: (line: ItemCardLine): ReactNode => {
              if (line.is === 'movement') return <MovementWarehouse {...line.movement} />;
              return isBalance(line) ? t(`${K}.allWarehouses`) : null;
            },
          },
        ]
      : []),
    {
      key: 'in',
      header: t(`${P}.movements.columns.in`),
      align: 'end',
      render: ofMovement((movement) => <MovedQty movement={movement} direction="in" />),
    },
    {
      key: 'out',
      header: t(`${P}.movements.columns.out`),
      align: 'end',
      render: ofMovement((movement) => <MovedQty movement={movement} direction="out" />),
    },
    {
      key: 'balance',
      header: t(`${K}.balance`),
      align: 'end',
      render: (line) => {
        if (line.is === 'movement') return quantity(line.movement.balanceAfter);
        return isBalance(line) ? quantity(line.qty, card?.item.unitName) : null;
      },
    },
  ];

  const [exporting, setExporting] = useState(false);
  const runExport = async (): Promise<void> => {
    setExporting(true);
    try {
      // An earlier card is never kept under another item, so the code is the one asked for.
      await exportItemCard(question, data?.card.item.code);
    } catch (failure) {
      toast.error(t(`${K}.exportFailed`), errorMessage(failure, locale));
    } finally {
      setExporting(false);
    }
  };

  const { printing, print } = usePaperPrint(() => void refetch());
  const printCard = (): Promise<{ refused: boolean }> =>
    printFormAndSay(
      ({ waiting }) =>
        printStockCard(waiting, async () => {
          // It narrows the card of every store alone, and its name is one short read before the long ones.
          const branchId =
            warehouseId === '' ? narrowingBranch(me, getActiveBranch(), STOCK_VIEW) : null;
          const branchName = branchId === null ? null : await readBranchName(branchId);
          return itemCardReport(await readWholeItemCard(question), {
            wholeCompany: holdsOrgWide(me, STOCK_VIEW),
            branchName,
            today,
          });
        }),
      (failure) =>
        failure instanceof CardChangedError ? t(`${P}.cardChanged`) : errorMessage(failure, locale),
      t,
    );
  const refusedHere = refusedDays === undefined ? {} : { disabled: true, title: refusedDays };

  const inTheTablesPlace = (): JSX.Element => {
    if (itemId === '') {
      return <EmptyState icon={<BoxIcon className="h-10 w-10" />} title={t(`${K}.pickFirst`)} />;
    }
    if (refusedDays !== undefined) return <StockRangeRefused words={refusedDays} />;
    if (isError && wasNotFound(error)) {
      // An item is of no branch, so only a store may be one of another.
      return warehouseId === '' ? (
        <ErrorState
          error={error}
          description={t(`${K}.itemNotFound`)}
          onRetry={() => void refetch()}
        />
      ) : (
        <RecordErrorState error={error} words={t(`${K}.notFound`)} onRetry={() => void refetch()} />
      );
    }
    return (
      // The lower floor, as the stock's: the notice and the days' line stand over the table too.
      <div className={BOARD_TABLE_FILL_LOW}>
        <DataTable
          columns={columns}
          rows={
            data === undefined
              ? []
              : itemCardLines(data.card, movementsAround(data.meta, data.card.rows.length))
          }
          rowKey={itemCardLineKey}
          rowClassName={(line) =>
            isBalance(line) ? 'bg-slate-50 font-semibold dark:bg-slate-800/60' : undefined
          }
          // That nothing moved is said only by this page's own answer, and not while it is asked again.
          loading={isLoading || (noMovement && (isPlaceholderData || (isFetching && page > 1)))}
          error={isError ? error : undefined}
          onRetry={() => void refetch()}
          stickyHead
        />
      </div>
    );
  };

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME}>
        <PageHeader
          title={t(`${K}.title`)}
          breadcrumbs={[
            { label: t('administration.module.title'), to: '/administration' },
            { label: t('administration.nav.stock'), to: '/administration/stock' },
            { label: t(`${K}.title`) },
          ]}
          actions={
            itemId === '' ? undefined : (
              <>
                {/* The paper has no gate of its own: what it holds is read under this page's key. */}
                <Button
                  size="sm"
                  variant="secondary"
                  loading={printing}
                  {...refusedHere}
                  leftIcon={<PrinterIcon className="h-4 w-4" />}
                  data-item-card-print=""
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
                    data-item-card-export=""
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
          onClear={() => patch({ warehouse: null, from: null, to: null })}
        >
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
                // No filter here but the whole page, so the box says what it needs in its own words.
                texts={{ ...item.box.texts, noAccess: `${K}.itemNoAccess` }}
                searchLabel={t(`${P}.columns.item`)}
                onChange={(id, _label, row) => {
                  item.pick(id, row);
                  patch({ item: id });
                }}
              />
            </div>
          )}
          {warehouseId !== '' && !store.allowed ? (
            <LinkChip
              of="warehouse"
              label={store.label}
              clearLabel={t('administration.warehouses.picker.clearPick')}
              onClear={() => patchStore('')}
            />
          ) : (
            <div className="w-64">
              <ReferencePicker
                {...store.box}
                searchLabel={t(`${P}.columns.warehouse`)}
                onChange={(id, _label, row) => {
                  store.pick(id, row);
                  patchStore(id);
                }}
              />
            </div>
          )}
          {/* A day the card opens on anyway is not written, so a link to it keeps moving with the calendar. */}
          <DayBox
            label={t(`${P}.movements.filters.from`)}
            value={from ?? ''}
            max={to}
            onPick={(day) => {
              if (day === '') patch({ from: warehouseId === '' ? null : WHOLE_HISTORY });
              else patch({ from: day === opensOn.from ? null : day });
            }}
          />
          <DayBox
            label={t(`${P}.movements.filters.to`)}
            value={to}
            {...(from === null ? {} : { min: from })}
            onPick={(day) => patch({ to: day === opensOn.to ? null : day })}
          />
        </FilterBar>
        {warehouseId !== '' && (
          <p className="text-xs text-slate-500 dark:text-slate-400" data-item-card-from-start="">
            {t(`${K}.fromStart`)}
          </p>
        )}

        {asked && card !== undefined && card.warehouse !== null && (
          <CardWarehouse warehouse={card.warehouse} />
        )}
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
