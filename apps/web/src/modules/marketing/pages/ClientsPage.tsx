// The client register «العملاء» (marketing-module-design §5.1–§5.2, §10): the banks, companies, funds and
// authorities the company contracts with, and on a second tab, «ربط العملاء», the rows other modules'
// lists hold that belong to no client yet. After Administrative Affairs' supplier register, in the
// board frame: the title, the tabs and the filters keep their place, and only the rows scroll.
//
// A row opens its client's page, where the client is edited: the register's row carries neither its
// address nor its contacts, so no form could be filled from it. Every filter narrows the server's
// answer; each tab is the address's (`?tab=linking`), and the register's filters are remembered.
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  CLIENT_KINDS,
  type ClientKind,
  type Locale,
  type MarketingClientDto,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Can } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { BOARD_FRAME, BOARD_TABLE_FILL } from '../../../shared/ui/board-scroll';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { Pagination } from '../../../shared/ui/Pagination';
import { Badge, StatusBadge } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { Select } from '../../../shared/ui/form';
import { PlusIcon } from '../../../shared/ui/icons';
import { EmptyState } from '../../../shared/ui/states/EmptyState';
import { localized } from '../../../shared/lib/format';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { useMarketingClients } from '../api/clients-queries';
import { ClientFormDialog } from '../components/ClientFormDialog';
import { MarketingTabs } from '../components/MarketingTabs';
import { WaitingRows } from '../components/WaitingRows';

/** Remembered across visits, per tab. `page` is derived, never kept. */
const REMEMBERED_FILTERS = ['active', 'kind', 'q', 'size', 'sort'] as const;

const DEFAULT_PAGE_SIZE = 25;

const TABS = ['register', 'linking'] as const;
type Tab = (typeof TABS)[number];

const isKind = (value: string): value is ClientKind =>
  (CLIENT_KINDS as readonly string[]).includes(value);

export const ClientsPage = (): JSX.Element => {
  const t = useT();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  const tab: Tab = sp.get('tab') === 'linking' ? 'linking' : 'register';
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS, '', tab);

  const search = sp.get('q') ?? '';
  const kindParam = sp.get('kind') ?? '';
  const kind = isKind(kindParam) ? kindParam : '';
  // The active clients by default: a retired one is kept for what already names it, not offered.
  const active = sp.get('active') ?? 'true';
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;
  // No sort chosen is the register's own order, which the server keeps when no `sortBy` is sent.
  const sortParam = sp.get('sort') ?? '';
  const [sortByRaw, sortDirRaw] = sortParam.split(':');
  const sort =
    sortParam === '' || sortByRaw === undefined || sortByRaw === ''
      ? null
      : { by: sortByRaw, dir: sortDirRaw === 'desc' ? ('desc' as const) : ('asc' as const) };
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
    const dir = sort !== null && sort.by === by && sort.dir === 'asc' ? 'desc' : 'asc';
    patch({ sort: `${by}:${dir}` }, false);
  };
  const setTab = (next: Tab): void => patch({ tab: next === 'register' ? null : next });
  const hasActiveFilters = search !== '' || kind !== '' || active !== 'true';

  const params = useMemo(
    () => ({
      page,
      pageSize,
      ...(sort === null ? {} : { sortBy: sort.by, sortDir: sort.dir }),
      search: search.trim() || undefined,
      kind: kind || undefined,
      isActive: active === 'all' ? undefined : active !== 'false',
    }),
    [paramsKey],
  );
  const { data, isLoading, isError, error, refetch } = useMarketingClients(
    params,
    tab === 'register',
  );
  const [creating, setCreating] = useState(false);

  const columns: Column<MarketingClientDto>[] = [
    {
      key: 'code',
      header: t('marketing.clients.fields.code'),
      sortable: true,
      render: (client) => (
        <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
          {client.code}
        </span>
      ),
    },
    {
      key: 'name',
      sortKey: 'name.ar',
      header: t('marketing.clients.fields.name'),
      sortable: true,
      render: (client) => localized(client.name, locale),
    },
    {
      key: 'kind',
      header: t('marketing.clients.fields.kind'),
      render: (client) => t(`marketing.kinds.${client.kind}`),
    },
    {
      key: 'links',
      header: t('marketing.clients.fields.links'),
      render: (client) =>
        client.linkedSources.length === 0 ? (
          '—'
        ) : (
          <span className="flex flex-wrap gap-1">
            {client.linkedSources.map((source) => (
              <Badge key={source} size="sm" tone="neutral">
                {t(`marketing.sources.${source}`)}
              </Badge>
            ))}
          </span>
        ),
    },
    {
      key: 'status',
      header: t('common.status'),
      render: (client) => (
        <StatusBadge
          tone={client.isActive ? 'success' : 'neutral'}
          label={t(client.isActive ? 'marketing.status.active' : 'marketing.status.inactive')}
        />
      ),
    },
  ];

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME}>
        <PageHeader
          title={t('marketing.nav.clients')}
          breadcrumbs={[
            { label: t('marketing.module.title') },
            { label: t('marketing.nav.clients') },
          ]}
          actions={
            <Can permission="marketingClient.create">
              <Button
                size="sm"
                leftIcon={<PlusIcon className="h-4 w-4" />}
                onClick={() => setCreating(true)}
              >
                {t('marketing.clients.create')}
              </Button>
            </Can>
          }
        />

        <MarketingTabs
          tabs={TABS.map((key) => ({ key, label: t(`marketing.clients.tab.${key}`) }))}
          current={tab}
          label={t('marketing.nav.clients')}
          onChange={setTab}
        />

        {tab === 'linking' ? (
          <WaitingRows />
        ) : (
          <>
            <FilterBar
              hasActiveFilters={hasActiveFilters}
              onClear={() => patch({ q: null, kind: null, active: null })}
            >
              <SearchInput
                value={search}
                onChange={(value) => patch({ q: value || null })}
                placeholder={t('marketing.clients.searchPlaceholder')}
                className="w-80"
              />
              <Select
                aria-label={t('marketing.clients.fields.kind')}
                value={kind}
                onChange={(e) => patch({ kind: e.target.value || null })}
                className="w-auto"
              >
                <option value="">{t('marketing.clients.allKinds')}</option>
                {CLIENT_KINDS.map((value) => (
                  <option key={value} value={value}>
                    {t(`marketing.kinds.${value}`)}
                  </option>
                ))}
              </Select>
              <Select
                aria-label={t('common.status')}
                value={active}
                onChange={(e) =>
                  patch({ active: e.target.value === 'true' ? null : e.target.value })
                }
                className="w-auto"
              >
                <option value="true">{t('marketing.status.filterActive')}</option>
                <option value="false">{t('marketing.status.filterInactive')}</option>
                <option value="all">{t('marketing.status.filterAll')}</option>
              </Select>
            </FilterBar>

            <div className={BOARD_TABLE_FILL}>
              <DataTable
                columns={columns}
                rows={data?.items ?? []}
                rowKey={(client) => client.id}
                loading={isLoading}
                error={isError ? error : undefined}
                onRetry={() => void refetch()}
                {...(sort === null ? {} : { sort })}
                onSortChange={changeSort}
                onRowClick={(client) => navigate(`/marketing/clients/${client.id}`)}
                empty={
                  hasActiveFilters ? (
                    <EmptyState title={t('marketing.clients.emptyFiltered')} />
                  ) : (
                    <EmptyState
                      title={t('marketing.clients.empty')}
                      description={t('marketing.clients.emptyHint')}
                      action={
                        <Button size="sm" variant="secondary" onClick={() => setTab('linking')}>
                          {t('marketing.clients.tab.linking')}
                        </Button>
                      }
                    />
                  )
                }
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
          </>
        )}
      </div>

      <ClientFormDialog open={creating} onClose={() => setCreating(false)} client={null} />
    </PageContainer>
  );
};
