// Applications Management — list. A standalone platform catalog: each application is a navigable
// module (icon + route) grouped by category and ordered by sortOrder. Columns: Order, Name, Category,
// Route, Status, Created, Updated, plus an inline Activate/Deactivate action. Category + status
// filters, free-text search, pagination and sorting are all URL-synchronized.
import { useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { type ApplicationDto, type Locale } from '@ecms/contracts';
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
import { useApplicationCategoryOptions } from '../../application-categories/application-category-queries';
import { useApplications, useUpdateApplication } from '../application-queries';
import { useRememberedFilters } from '../../../../shared/lib/useRememberedFilters';

/** Remembered across visits: this screen's filters and view preferences. `page` is derived, never kept. */
const REMEMBERED_FILTERS = [
  'categoryId',
  'q',
  'status',
  'sort',
  'size',
] as const;

const DEFAULT_PAGE_SIZE = 25;

/** Inline Activate/Deactivate toggle for a single application (version-checked). */
const StatusToggle = ({ application }: { application: ApplicationDto }): JSX.Element => {
  const t = useT();
  const update = useUpdateApplication(application.id);
  const next = application.status === 'active' ? 'inactive' : 'active';
  const toggle = async (): Promise<void> => {
    try {
      await update.mutateAsync({ status: next, version: application.version });
      toast.success(t(`organization.application.${next === 'active' ? 'activated' : 'deactivated'}`));
    } catch {
      // surfaced globally
    }
  };
  return (
    <Can permission="application.edit" fallback={<span className="text-slate-300">—</span>}>
      <Button
        size="sm"
        variant={application.status === 'active' ? 'ghost' : 'secondary'}
        loading={update.isPending}
        onClick={(e) => {
          e.stopPropagation();
          void toggle();
        }}
      >
        {t(
          application.status === 'active'
            ? 'organization.action.deactivate'
            : 'organization.action.activate',
        )}
      </Button>
    </Can>
  );
};

export const ApplicationsListPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const navigate = useNavigate();
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const search = sp.get('q') ?? '';
  const status = sp.get('status') ?? '';
  const categoryId = sp.get('categoryId') ?? '';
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

  const { data: categories = [] } = useApplicationCategoryOptions();
  const categoryName = (id: string): string => {
    const c = categories.find((x) => x.id === id);
    return c === undefined ? id : localized(c.name, locale);
  };

  const params = useMemo(
    () => ({
      page,
      pageSize,
      sortBy: sort.by,
      sortDir: sort.dir,
      search: search || undefined,
      status: status || undefined,
      categoryId: categoryId || undefined,
    }),
    [paramsKey],
  );

  const { data, isLoading, isError, error, refetch } = useApplications(params);
  const rows = data?.items ?? [];

  const columns: Column<ApplicationDto>[] = [
    { key: 'sortOrder', header: t('organization.application.sortOrder'), sortable: true, align: 'end', render: (a) => toReaderNumeral(a.sortOrder, locale) },
    {
      key: 'name',
      header: t('organization.field.name'),
      render: (a) => <span>{localized(a.name, locale)}</span>,
    },
    { key: 'category', header: t('organization.application.category'), render: (a) => <span>{categoryName(a.categoryId)}</span> },
    {
      key: 'route',
      header: t('organization.application.route'),
      render: (a) => (
        <span className="font-mono text-xs" dir="ltr">
          {a.route}
        </span>
      ),
    },
    {
      key: 'status',
      header: t('organization.field.status'),
      sortable: true,
      render: (a) => (
        <StatusBadge
          tone={a.status === 'active' ? 'success' : 'neutral'}
          label={t(`organization.status.${a.status}`)}
        />
      ),
    },
    { key: 'createdAt', header: t('organization.field.created'), sortable: true, render: (a) => formatDate(a.createdAt, locale) },
    { key: 'updatedAt', header: t('organization.field.updated'), render: (a) => formatDate(a.updatedAt, locale) },
    { key: 'actions', header: '', align: 'end', render: (a) => <StatusToggle application={a} /> },
  ];

  return (
    <PageContainer fullHeight>
      {/* The board frame (`shared/ui/board-scroll.ts`, 2026-11-17 «عايز بردو كل الصفحات اللى فى مديول
          الإدارة ميبقاش الصفحات كلها بتعمل Scroll لكن الجداول بس»): on a computer the title, its
          actions and the card's filters keep their place, the card's pager keeps its place below,
          and only the table's rows scroll, under a head that stays. */}
      <div className={BOARD_FRAME}>
        <PageHeader
          title={t('organization.nav.applications')}
          breadcrumbs={[{ label: t('organization.title'), to: '/organization' }, { label: t('organization.nav.applications') }]}
          actions={
            <div className="flex gap-2">
              {/* The same catalog, seen the way the sidebar reads it — grouping and order live
                  there, because both are questions about position rather than about a field. */}
              <Can permission="application.edit">
                <Button size="sm" variant="secondary" onClick={() => navigate('organize')}>
                  {t('organization.sections.open')}
                </Button>
              </Can>
              <Can permission="application.create">
                <Button size="sm" leftIcon={<PlusIcon className="h-4 w-4" />} onClick={() => navigate('new')}>
                  {t('organization.application.create')}
                </Button>
              </Can>
            </div>
          }
        />

        <div className={BOARD_TABLE_FILL}>
          <div className={BOARD_LISTVIEW_FILL}>
            <ListView
              total={data?.meta.totalItems}
              hasActiveFilters={search !== '' || status !== '' || categoryId !== ''}
              onClear={() => setSp(new URLSearchParams())}
              search={
                <SearchInput
                  className="w-full sm:w-64"
                  value={search}
                  onChange={(v) => patch({ q: v || null })}
                  placeholder={t('organization.application.searchPlaceholder')}
                />
              }
              filters={
                <>
                  <Select className="w-48" value={categoryId} onChange={(e) => patch({ categoryId: e.target.value || null })}>
                    <option value="">{t('organization.application.allCategories')}</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {localized(c.name, locale)}
                      </option>
                    ))}
                  </Select>
                  <Select className="w-40" value={status} onChange={(e) => patch({ status: e.target.value || null })}>
                    <option value="">{t('organization.filter.allStatuses')}</option>
                    <option value="active">{t('organization.status.active')}</option>
                    <option value="inactive">{t('organization.status.inactive')}</option>
                  </Select>
                </>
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
                rowKey={(a) => a.id}
                loading={isLoading}
                error={isError ? error : undefined}
                onRetry={() => void refetch()}
                sort={sort}
                onSortChange={(by) =>
                  patch({ sort: `${by}:${sort.by === by && sort.dir === 'asc' ? 'desc' : 'asc'}` }, false)
                }
                onRowClick={(a) => navigate(a.id)}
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
