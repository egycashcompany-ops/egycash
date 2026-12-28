// One item's record (design §2.3.4, §13.6 B): what the catalog knows of it — its identity, where it
// is filed, its unit and its stock levels. Written after IT's `AssetDetailPage`. Opened from the
// register; its edit is the register's own form, opened here, never a route.
//
// The references arrive named on the item itself (`categoryName`, `categoryParentName`,
// `unitName`, resolved by the server, retired ones included), so the page asks nothing more of
// them. An item outside the reader's reach, or one that does not exist, is the API's 404, shown as
// the shared error panel. The item itself carries no stock (ADR-024): what each store in reach holds
// of it is a card of its own, from the stock list's own read, for whoever may read the stock (P5.W1a). They
// open its item card too, over every store (P5.W6b).
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  cairoYmd,
  type AdministrationItemDto,
  type AdministrationStockBalanceDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { Button } from '../../../shared/ui/Button';
import { StatusBadge } from '../../../shared/ui/Badge';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { Pagination } from '../../../shared/ui/Pagination';
import { BoxIcon, EditIcon } from '../../../shared/ui/icons';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { formatNumber, localized } from '../../../shared/lib/format';
import { useBackToLastPage } from '../../../shared/lib/useBackToLastPage';
import { useAdministrationItem } from '../api/catalog-queries';
import { useStockBalances } from '../api/stock-queries';
import { ItemFormDialog, itemCategoryLabel } from '../components/ItemFormDialog';
import { formatYmd } from '../lib/purchase-request-view';
import { stockMovementsPath } from '../lib/stock-view';
import { IssuedOnPaperNote, OnHand } from './StockPage';

/**
 * One label/value row. `value` is already formatted — this only lays it out. A code is set in mono
 * and read left to right; a name in the other language's script keeps its own order (`dir`). Only
 * the value is isolated, never the `<dd>`: the row stays aligned with its label in either language.
 */
const Fact = ({
  label,
  value,
  mono = false,
  dir,
}: {
  label: string;
  value: string | null;
  mono?: boolean;
  dir?: 'ltr' | 'rtl';
}): JSX.Element => {
  const direction = mono ? 'ltr' : dir;
  return (
    <div className="py-2">
      <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
      <dd
        className={`mt-0.5 text-sm text-slate-800 dark:text-slate-100 ${mono ? 'font-mono' : ''}`}
      >
        {value === null || value === '' ? (
          '—'
        ) : direction === undefined ? (
          value
        ) : (
          <span dir={direction}>{value}</span>
        )}
      </dd>
    </div>
  );
};

/**
 * A row for each store in reach that the item ever entered, as the stock's page draws it, under the same
 * headers. A component of its own, so its read is asked only where the card is drawn. One page of the
 * most the server gives is the rule; past it the pager comes, so no store is left out in silence.
 */
const ItemStock = ({ item }: { item: AdministrationItemDto }): JSX.Element => {
  const t = useT();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [page, setPage] = useState(1);
  const { data, isLoading, isFetching, isPlaceholderData, isError, error, refetch } =
    useStockBalances({
      itemId: item.id,
      page,
      pageSize: 100,
    });
  const rows = data?.items ?? [];
  const noRow = data !== undefined && rows.length === 0;
  // A store leaves this list with the reader's reach alone; the rule is one for every paged list of the module.
  useBackToLastPage({
    page,
    rows: rows.length,
    totalPages: data?.meta.totalPages ?? 1,
    settled: data !== undefined && !isPlaceholderData && !isFetching && !isError,
    onPage: setPage,
  });
  const columns: Column<AdministrationStockBalanceDto>[] = [
    {
      key: 'warehouse',
      header: t('administration.stock.columns.warehouse'),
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
      key: 'onHand',
      header: t('administration.stock.columns.onHand'),
      align: 'end',
      render: (row) => <OnHand row={row} />,
    },
    {
      key: 'lastMovement',
      header: t('administration.stock.columns.lastMovement'),
      render: (row) => (
        <span className="whitespace-nowrap">
          {formatYmd(cairoYmd(new Date(row.lastMovementAt)), locale)}
        </span>
      ),
    },
  ];
  return (
    <Card className="lg:col-span-3">
      <CardHeader
        title={t('administration.items.sections.stock')}
        description={t('administration.items.levelsCaption')}
      />
      <CardBody className="space-y-3">
        <IssuedOnPaperNote />
        <DataTable
          embedded
          columns={columns}
          rows={rows}
          rowKey={(row) => row.warehouseId}
          // An empty answer is said only once it is this page's own, and is not being asked again.
          loading={isLoading || (noRow && (isPlaceholderData || (isFetching && page > 1)))}
          error={isError ? error : undefined}
          onRetry={() => void refetch()}
          onRowClick={(row) => navigate(stockMovementsPath(row, cairoYmd(new Date())))}
          empty={t('administration.items.stock.empty')}
        />
        {data !== undefined && data.meta.totalPages > 1 && (
          <Pagination meta={data.meta} onPageChange={setPage} />
        )}
      </CardBody>
    </Card>
  );
};

export const ItemDetailPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const navigate = useNavigate();
  const { id = '' } = useParams<{ id: string }>();
  const { data: item, isPending, isError, error, refetch } = useAdministrationItem(id);
  // The item as it was when its form opened: a re-read underneath (a realtime signal, another
  // screen's save) must not reset what is being typed. A stale save is the form's own to answer —
  // it rebases on the record as it now is, keeping the refusal in view.
  const [editing, setEditing] = useState<AdministrationItemDto | null>(null);

  if (isPending) {
    return (
      <PageContainer>
        <LoadingState />
      </PageContainer>
    );
  }
  if (isError || item === undefined) {
    return (
      <PageContainer>
        <ErrorState error={error} onRetry={() => void refetch()} />
      </PageContainer>
    );
  }

  // A non-stock item never enters a store: a card of it would say that it may.
  const readsStock = can('administrationStock.view') && item.stockTracked;

  const level = (value: number | null): string | null =>
    value === null ? null : formatNumber(value, locale);

  return (
    <PageContainer>
      <PageHeader
        title={localized(item.name, locale)}
        breadcrumbs={[
          { label: t('administration.module.title'), to: '/administration' },
          { label: t('administration.nav.items'), to: '/administration/items' },
          { label: item.code },
        ]}
        actions={
          <>
            {can('administrationItem.edit') && (
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<EditIcon className="h-4 w-4" />}
                onClick={() => setEditing(item)}
              >
                {t('administration.items.edit')}
              </Button>
            )}
            {readsStock && (
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<BoxIcon className="h-4 w-4" />}
                onClick={() => navigate(`/administration/stock/item-card?item=${item.id}`)}
              >
                {t('administration.stock.itemCard.title')}
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title={t('administration.items.sections.identity')} />
          <CardBody>
            <dl className="grid gap-x-6 sm:grid-cols-2">
              <Fact label={t('administration.items.columns.code')} value={item.code} mono />
              <div className="py-2">
                <dt className="text-xs text-slate-500 dark:text-slate-400">{t('common.status')}</dt>
                <dd className="mt-0.5">
                  <StatusBadge
                    tone={item.isActive ? 'success' : 'neutral'}
                    label={t(
                      item.isActive
                        ? 'administration.status.active'
                        : 'administration.status.inactive',
                    )}
                  />
                </dd>
              </div>
              <Fact
                label={t('administration.items.fields.nameAr')}
                value={item.name.ar}
                dir="rtl"
              />
              <Fact
                label={t('administration.items.fields.nameEn')}
                value={item.name.en}
                dir="ltr"
              />
              <Fact label={t('administration.items.fields.barcode')} value={item.barcode} mono />
              <Fact
                label={t('administration.items.fields.category')}
                value={itemCategoryLabel(item, locale) ?? null}
              />
              <Fact
                label={t('administration.items.fields.unit')}
                value={item.unitName === null ? null : localized(item.unitName, locale)}
              />
              <div className="sm:col-span-2">
                <Fact
                  label={t('administration.items.fields.description')}
                  value={item.description}
                />
              </div>
              <div className="sm:col-span-2">
                <Fact label={t('administration.items.fields.notes')} value={item.notes} />
              </div>
            </dl>
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title={t('administration.items.sections.levels')}
            description={t('administration.items.levelsCaption')}
          />
          <CardBody>
            <dl>
              <Fact label={t('administration.items.fields.minQty')} value={level(item.minQty)} />
              <Fact
                label={t('administration.items.fields.reorderPointQty')}
                value={level(item.reorderPointQty)}
              />
              <Fact label={t('administration.items.fields.maxQty')} value={level(item.maxQty)} />
            </dl>
          </CardBody>
        </Card>

        {/* By its id, so the stores of the item opened before never stand under another. */}
        {readsStock && <ItemStock key={item.id} item={item} />}
      </div>

      <ItemFormDialog open={editing !== null} onClose={() => setEditing(null)} item={editing} />
    </PageContainer>
  );
};
