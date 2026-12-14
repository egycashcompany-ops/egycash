// Application Categories — list. A standalone catalog grouping Applications in the sidebar. Columns:
// Order, Name, Icon, Status, Created, Updated, plus an inline Activate/Deactivate action. Search +
// status filter + pagination + sorting are URL-synchronized.
import { useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { type ApplicationCategoryDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { Can } from '../../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../../shared/ui/DataTable';
import { Pagination } from '../../../../shared/ui/Pagination';
import { Button } from '../../../../shared/ui/Button';
import { ListView } from '../../../../shared/ui/ListView';
import { BOARD_FRAME, BOARD_LISTVIEW_FILL, BOARD_TABLE_FILL } from '../../../../shared/ui/board-scroll';
import { SearchInput } from '../../../../shared/ui/SearchInput';
import { Select } from '../../../../shared/ui/form';
import { StatusBadge } from '../../../../shared/ui/Badge';
import { PlusIcon } from '../../../../shared/ui/icons';
import { toast } from '../../../../shared/ui/toast/toast-store';
import { formatDate, localized, toReaderNumeral } from '../../../../shared/lib/format';
import { useApplicationCategories, useUpdateApplicationCategory } from '../application-category-queries';
import { useRememberedFilters } from '../../../../shared/lib/useRememberedFilters';

/** Remembered across visits: this screen's filters and view preferences. `page` is derived, never kept. */
const REMEMBERED_FILTERS = [
  'q',
  'status',
  'sort',
  'size',
] as const;

const DEFAULT_PAGE_SIZE = 25;

const StatusToggle = ({ category }: { category: ApplicationCategoryDto }): JSX.Element => {
  const t = useT();
  const update = useUpdateApplicationCategory(category.id);
  const next = category.status === 'active' ? 'inactive' : 'active';
  const toggle = async (): Promise<void> => {
    try {
      await update.mutateAsync({ status: next, version: category.version });
      toast.success(t(`organization.applicationCategory.${next === 'active' ? 'activated' : 'deactivated'}`));
    } catch {
      // surfaced globally
    }
  };
  return (
    <Can permission="applicationCategory.edit" fallback={<span className="text-slate-300">—</span>}>
      <Button
        size="sm"
        variant={category.status === 'active' ? 'ghost' : 'secondary'}
        loading={update.isPending}
        onClick={(e) => {
          e.stopPropagation();
          void toggle();
        }}
      >
        {t(category.status === 'active' ? 'organization.action.deactivate' : 'organization.action.activate')}
      </Button>
    </Can>
  );
};

export const ApplicationCategoriesListPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const navigate = useNavigate();
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const search = sp.get('q') ?? '';
  const status = sp.get('status') ?? '';
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;
  const [sortByRaw, sortDirRaw] = (sp.get('sort') ?? 'sortOrder:asc').split(':');
  const sort = { by: sortByRaw ?? 'sortOrder', dir: sortDirRaw === 'desc' ? 'desc' : 'asc' } as {
    by: string;
    dir: 'asc' | 'desc';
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

  const params = useMemo(
    () => ({
      page,
      pageSize,
      sortBy: sort.by,
      sortDir: sort.dir,
      search: search || undefined,
      status: status || undefined,
    }),
    [paramsKey],
  );

  const { data, isLoading, isError, error, refetch } = useApplicationCategories(params);
  const rows = data?.items ?? [];

  const columns: Column<ApplicationCategoryDto>[] = [
    { key: 'sortOrder', header: t('organization.application.sortOrder'), sortable: true, align: 'end', render: (c) => toReaderNumeral(c.sortOrder, locale) },
    { key: 'name', header: t('organization.field.name'), render: (c) => <span>{localized(c.name, locale)}</span> },
    {
      key: 'icon',
      header: t('organization.application.icon'),
      render: (c) =>
        c.icon === null ? (
          <span className="text-slate-300">—</span>
        ) : (
          <span className="font-mono text-xs" dir="ltr">
            {c.icon}
          </span>
        ),
    },
    {
      key: 'status',
      header: t('organization.field.status'),
      sortable: true,
      render: (c) => (
        <StatusBadge tone={c.status === 'active' ? 'success' : 'neutral'} label={t(`organization.status.${c.status}`)} />
      ),
    },
    { key: 'createdAt', header: t('organization.field.created'), sortable: true, render: (c) => formatDate(c.createdAt, locale) },
    { key: 'updatedAt', header: t('organization.field.updated'), render: (c) => formatDate(c.updatedAt, locale) },
    { key: 'actions', header: '', align: 'end', render: (c) => <StatusToggle category={c} /> },
  ];

  return (
    <PageContainer fullHeight>
      {/* The board frame (`shared/ui/board-scroll.ts`, 2026-11-17 «عايز بردو كل الصفحات اللى فى
          مديول الإدارة ميبقاش الصفحات كلها بتعمل Scroll لكن الجداول بس»): on a computer the title,
          its action and the card's filters keep their place, the card's pager keeps its place
          below, and only the table's rows scroll, under a head that stays. */}
      <div className={BOARD_FRAME}>
        <PageHeader
          title={t('organization.nav.applicationCategories')}
          breadcrumbs={[{ label: t('organization.title'), to: '/organization' }, { label: t('organization.nav.applicationCategories') }]}
          actions={
            <Can permission="applicationCategory.create">
              <Button size="sm" leftIcon={<PlusIcon className="h-4 w-4" />} onClick={() => navigate('new')}>
                {t('organization.applicationCategory.create')}
              </Button>
            </Can>
          }
        />

        <div className={BOARD_TABLE_FILL}>
          <div className={BOARD_LISTVIEW_FILL}>
            <ListView
              total={data?.meta.totalItems}
              hasActiveFilters={search !== '' || status !== ''}
              onClear={() => setSp(new URLSearchParams())}
              search={
                <SearchInput
                  className="w-full sm:w-64"
                  value={search}
                  onChange={(v) => patch({ q: v || null })}
                  placeholder={t('organization.filter.search')}
                />
              }
              filters={
                <Select className="w-40" value={status} onChange={(e) => patch({ status: e.target.value || null })}>
                  <option value="">{t('organization.filter.allStatuses')}</option>
                  <option value="active">{t('organization.status.active')}</option>
                  <option value="inactive">{t('organization.status.inactive')}</option>
                </Select>
              }
              pagination={
                data !== undefined && data.meta.totalItems > 0 ? (
                  <Pagination
                    meta={data.meta}
                    onPageChange={(p) => patch({ page: String(p) }, false)}
                    onPageSizeChange={(size) => patch({ size: String(size), page: null }, false)}
                  />
                ) : undefined
              }
            >
              <DataTable
                columns={columns}
                rows={rows}
                rowKey={(c) => c.id}
                loading={isLoading}
                error={isError ? error : undefined}
                onRetry={() => void refetch()}
                sort={sort}
                onSortChange={(by) =>
                  patch(
                    { sort: `${by}:${sort.by === by && sort.dir === 'asc' ? 'desc' : 'asc'}` },
                    false,
                  )
                }
                onRowClick={(c) => navigate(c.id)}
                embedded
                stickyHead
              />
            </ListView>
          </div>
        </div>
      </div>
    </PageContainer>
  );
};
