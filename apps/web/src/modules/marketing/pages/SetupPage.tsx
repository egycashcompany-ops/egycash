// The reference lists «البيانات المرجعية» (marketing-module-design §5.3, §10): the services the company
// sells, the pricing areas its contracts name, and the kinds of paper — one tab each, after
// Administrative Affairs' `CatalogsPage`, in the board frame: the title, its action, the tabs and the
// filters keep their place, and only the rows scroll.
//
// Rows are retired, never deleted, so the row action is edit alone. The tab is the address's
// (`?tab=areas`; the services are the default and stay off it) and each keeps its own filters.
// Reading takes `marketingCatalog.view`; adding and editing take `.manage`, at organization scope.
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Can, useCan } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { BOARD_FRAME, BOARD_TABLE_FILL } from '../../../shared/ui/board-scroll';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { Pagination } from '../../../shared/ui/Pagination';
import { EmptyState } from '../../../shared/ui/states/EmptyState';
import { StatusBadge } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { RowActions } from '../../../shared/ui/RowActions';
import { Select } from '../../../shared/ui/form';
import { EditIcon, PlusIcon } from '../../../shared/ui/icons';
import { formatNumber, localized } from '../../../shared/lib/format';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { type MarketingRow } from '../api/lists-api';
import { useMarketingRows } from '../api/lists-queries';
import { MARKETING_LISTS, type MarketingList } from '../api/marketing-keys';
import { ListRowDialog } from '../components/ListRowDialog';
import { MarketingTabs } from '../components/MarketingTabs';

/** Remembered across visits, per tab. `page` is derived, never kept. */
const REMEMBERED_FILTERS = ['active', 'q', 'size', 'sort'] as const;

const DEFAULT_PAGE_SIZE = 25;

const isList = (value: string | null): value is MarketingList =>
  (MARKETING_LISTS as readonly (string | null)[]).includes(value);

export const SetupPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  const tabParam = sp.get('tab');
  const tab: MarketingList = isList(tabParam) ? tabParam : 'services';
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS, '', tab);

  const search = sp.get('q') ?? '';
  const active = sp.get('active') ?? '';
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;
  const [sortByRaw, sortDirRaw] = (sp.get('sort') ?? 'sortOrder:asc').split(':');
  const sort = {
    by: sortByRaw === undefined || sortByRaw === '' ? 'sortOrder' : sortByRaw,
    dir: sortDirRaw === 'desc' ? ('desc' as const) : ('asc' as const),
  };
  const paramsKey = sp.toString();

  const patch = (updates: Record<string, string | null>, resetPage = true): void => {
    const next = new URLSearchParams(sp);
    for (const [key, val] of Object.entries(updates)) {
      if (val === null || val === '') next.delete(key);
      else next.set(key, val);
    }
    if (resetPage && !('page' in updates)) next.delete('page');
    setSp(next);
  };
  const changeSort = (by: string): void => {
    const dir = sort.by === by && sort.dir === 'asc' ? 'desc' : 'asc';
    patch({ sort: `${by}:${dir}` }, false);
  };

  const params = useMemo(
    () => ({
      page,
      pageSize,
      sortBy: sort.by,
      sortDir: sort.dir,
      search: search.trim() || undefined,
      isActive: active === '' ? undefined : active === 'true',
    }),
    [paramsKey],
  );
  const { data, isLoading, isError, error, refetch } = useMarketingRows(tab, params);

  // The dialog belongs to the tab it was opened on: Back to another tab closes it, so a row is never
  // saved into another list.
  const [dialog, setDialog] = useState<{ list: MarketingList; row: MarketingRow | null } | null>(
    null,
  );
  const mayManage = can('marketingCatalog.manage');

  const columns: Column<MarketingRow>[] = [
    {
      key: 'sortOrder',
      header: t('marketing.setup.fields.sortOrder'),
      sortable: true,
      render: (row) => <span className="tabular-nums">{formatNumber(row.sortOrder, locale)}</span>,
    },
    {
      key: 'name.ar',
      header: t('marketing.fields.nameAr'),
      sortable: true,
      render: (row) => <span dir="rtl">{row.name.ar}</span>,
    },
    {
      key: 'name.en',
      header: t('marketing.fields.nameEn'),
      render: (row) => <span dir="ltr">{row.name.en}</span>,
    },
    ...(tab === 'services'
      ? [
          {
            key: 'line',
            header: t('marketing.setup.fields.line'),
            render: (row: MarketingRow) =>
              row.line === undefined ? '—' : t(`marketing.lines.${row.line}`),
          } satisfies Column<MarketingRow>,
        ]
      : []),
    ...(tab === 'areas'
      ? [
          {
            key: 'insideArea',
            header: t('marketing.setup.fields.insideArea'),
            render: (row: MarketingRow) =>
              row.insideAreaName == null ? '—' : localized(row.insideAreaName, locale),
          } satisfies Column<MarketingRow>,
        ]
      : []),
    {
      key: 'status',
      header: t('common.status'),
      render: (row) => (
        <StatusBadge
          tone={row.isActive ? 'success' : 'neutral'}
          label={t(row.isActive ? 'marketing.status.active' : 'marketing.status.inactive')}
        />
      ),
    },
    ...(mayManage
      ? [
          {
            key: 'actions',
            header: t('common.actions'),
            align: 'end',
            render: (row: MarketingRow) => (
              <RowActions className="justify-end">
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`${t(`marketing.setup.${tab}.edit`)} — ${localized(row.name, locale)}`}
                  title={t(`marketing.setup.${tab}.edit`)}
                  onClick={() => setDialog({ list: tab, row })}
                >
                  <EditIcon className="h-4 w-4" />
                </Button>
              </RowActions>
            ),
          } satisfies Column<MarketingRow>,
        ]
      : []),
  ];

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME}>
        <PageHeader
          title={t('marketing.nav.setup')}
          breadcrumbs={[
            { label: t('marketing.module.title') },
            { label: t('marketing.nav.setup') },
          ]}
          actions={
            <Can permission="marketingCatalog.manage">
              <Button
                size="sm"
                leftIcon={<PlusIcon className="h-4 w-4" />}
                onClick={() => setDialog({ list: tab, row: null })}
              >
                {t(`marketing.setup.${tab}.add`)}
              </Button>
            </Can>
          }
        />

        <MarketingTabs
          tabs={MARKETING_LISTS.map((key) => ({ key, label: t(`marketing.setup.tab.${key}`) }))}
          current={tab}
          label={t('marketing.nav.setup')}
          onChange={(next) => {
            setDialog(null);
            patch({ tab: next === 'services' ? null : next });
          }}
        />

        <FilterBar
          hasActiveFilters={search !== '' || active !== ''}
          onClear={() => patch({ q: null, active: null })}
        >
          <SearchInput
            value={search}
            onChange={(value) => patch({ q: value || null })}
            placeholder={t('marketing.setup.searchPlaceholder')}
            className="w-64"
          />
          <Select
            aria-label={t('common.status')}
            value={active}
            onChange={(e) => patch({ active: e.target.value || null })}
            className="w-auto"
          >
            <option value="">{t('marketing.status.filterAll')}</option>
            <option value="true">{t('marketing.status.filterActive')}</option>
            <option value="false">{t('marketing.status.filterInactive')}</option>
          </Select>
        </FilterBar>

        <div className={BOARD_TABLE_FILL}>
          <DataTable
            columns={columns}
            rows={data?.items ?? []}
            rowKey={(row) => row.id}
            loading={isLoading}
            error={isError ? error : undefined}
            onRetry={() => void refetch()}
            sort={sort}
            onSortChange={changeSort}
            empty={<EmptyState title={t(`marketing.setup.${tab}.empty`)} />}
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

      <ListRowDialog
        list={tab}
        open={dialog?.list === tab}
        onClose={() => setDialog(null)}
        row={dialog?.row ?? null}
      />
    </PageContainer>
  );
};
