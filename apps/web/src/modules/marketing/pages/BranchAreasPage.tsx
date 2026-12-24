// «تعيين المناطق» (marketing-module-design §5.4): which pricing area each branch of a bank is in — the
// page the price of a shipment reads a place from. By bank, not by client: a route's other end may be
// a branch of a bank that is no client. In the board frame, a hundred branches to a page.
//
// WHAT IS CHOSEN WAITS FOR ONE SAVE (`lib/branch-area-draft.ts`): the choices stay while the reader
// moves between the bank's pages and filters, one save carries only the branches changed, at most two
// hundred, and leaving the bank or the page with choices unsaved asks first (`useUnsavedGuard`).
//
// A SAVE IS ALL OR NOTHING. When a branch was given another area meanwhile, or is gone, or a chosen
// area was retired, nothing is saved: the choices the refusal names are dropped, the page says how
// many, and reads again — the next Save sends the rest.
//
// THE SUGGESTION is the area the branch's own text names. It is a button on a branch with no area,
// one by one or for all the ticked ones, and sets nothing by itself.
//
// Reading takes `marketingCatalog.view`, choosing `.manage`, at organization scope.
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  MARKETING_BRANCH_AREA_MAX_CHANGES,
  MARKETING_BRANCH_AREA_STATES,
  type Locale,
  type MarketingBranchAreaDto,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { Badge, StatusBadge } from '../../../shared/ui/Badge';
import { BulkActionBar } from '../../../shared/ui/BulkActionBar';
import { Button } from '../../../shared/ui/Button';
import { BOARD_FRAME, BOARD_TABLE_FILL } from '../../../shared/ui/board-scroll';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { Dialog } from '../../../shared/ui/Dialog';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { Pagination } from '../../../shared/ui/Pagination';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { SearchableSelect } from '../../../shared/ui/SearchableSelect';
import { Select } from '../../../shared/ui/form';
import { EmptyState } from '../../../shared/ui/states/EmptyState';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useTableSelection } from '../../../shared/ui/useTableSelection';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber, localized } from '../../../shared/lib/format';
import { pluralKey } from '../../../shared/lib/plural';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { useUnsavedGuard } from '../../../shared/lib/useUnsavedGuard';
import {
  useBranchAreaBanks,
  useBranchAreas,
  useSaveBranchAreas,
} from '../api/branch-areas-queries';
import { useWholeList } from '../api/lists-queries';
import {
  EMPTY_DRAFT,
  areaShown,
  isFull,
  saveBody,
  withAreas,
  withoutRefused,
  type AreaDraft,
} from '../lib/branch-area-draft';
import { areaRefusal, type AreaRefusal } from '../lib/refusals';

/** Remembered across visits: this screen's filters and view preferences. `page` is derived, never kept. */
const REMEMBERED_FILTERS = ['area', 'bank', 'q', 'size', 'sort', 'state'] as const;

const DEFAULT_PAGE_SIZE = 100;

/** Why the last save was refused: what it named, how many choices went and are left, or the error. */
type Refusal = { bankId: string } & (
  { why: AreaRefusal; dropped: number; left: number } | { error: unknown }
);

export const BranchAreasPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const mayManage = can('marketingCatalog.manage');
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const bankId = sp.get('bank') ?? '';
  const search = sp.get('q') ?? '';
  const stateParam = sp.get('state') ?? '';
  const state = MARKETING_BRANCH_AREA_STATES.find((value) => value === stateParam) ?? '';
  const areaId = sp.get('area') ?? '';
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;
  const [sortByRaw, sortDirRaw] = (sp.get('sort') ?? 'name:asc').split(':');
  const sort = {
    by: sortByRaw === 'code' ? 'code' : 'name',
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
      state: state || undefined,
      areaId: areaId || undefined,
    }),
    [paramsKey],
  );
  const banks = useBranchAreaBanks();
  const areas = useWholeList('areas');
  const { data, isLoading, isError, error, refetch, isPlaceholderData } = useBranchAreas(
    bankId,
    params,
  );
  // A save under «بلا منطقة» shortens the list: past its new end, the last page it has is shown.
  const lastPage =
    data === undefined || isPlaceholderData ? page : Math.max(1, data.meta.totalPages);
  useEffect(() => {
    if (page <= lastPage) return;
    setSp(
      (current) => {
        const next = new URLSearchParams(current);
        if (lastPage === 1) next.delete('page');
        else next.set('page', String(lastPage));
        return next;
      },
      { replace: true },
    );
  }, [page, lastPage, setSp]);
  const rows = useMemo(() => data?.items ?? [], [data]);
  const active = useMemo(() => (areas.data ?? []).filter((area) => area.isActive), [areas.data]);
  // A list that did not load says so in its boxes, never an empty list of areas.
  const areasFailed = areas.isError && areas.data === undefined;
  const areaBox = (placeholder: string) => ({
    loading: areas.isLoading,
    error: areasFailed,
    placeholder: areasFailed ? t('common.error.title') : placeholder,
  });

  // The choices belong to the bank they were made on. The browser's Back can leave that bank without
  // asking: they are then still counted in the header, under their bank's name, and still saved there.
  const [held, setHeld] = useState<{ bankId: string; draft: AreaDraft }>({
    bankId: '',
    draft: EMPTY_DRAFT,
  });
  const draft = held.bankId === bankId ? held.draft : EMPTY_DRAFT;
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const discard = (): void => {
    setHeld({ bankId: '', draft: EMPTY_DRAFT });
    setRefusal(null);
  };
  const dirty = held.draft.size > 0;
  /** «بنك النيل: » before what is said of a bank other than the one on the page. */
  const ofBank = (id: string): string => {
    const bank = banks.data?.find((item) => item.id === id);
    return id === bankId || bank === undefined ? '' : `${localized(bank.name, locale)}: `;
  };
  const guard = useUnsavedGuard({ dirty, onLeave: discard });
  /** The question before choices are dropped; `then` is the choice that would replace them. */
  const [discarding, setDiscarding] = useState<{ then?: () => void } | null>(null);

  const selection = useTableSelection(useMemo(() => rows.map((row) => row.branchId), [rows]));
  const [bulkArea, setBulkArea] = useState('');
  const ticked = rows.filter((row) => selection.selectedIds.has(row.branchId));
  const suggested = ticked.flatMap((row) =>
    areaShown(draft, row) === null && row.suggestion !== null
      ? [{ row, areaId: row.suggestion.id }]
      : [],
  );

  /**
   * Give these branches these areas, unless one save could not carry them all. Choices still held for
   * another bank are asked about first: a save carries one bank's. `then` runs once they are given.
   */
  const choose = (
    chosen: readonly { row: MarketingBranchAreaDto; areaId: string | null }[],
    then?: () => void,
  ): void => {
    const next = withAreas(draft, chosen);
    if (next === null) {
      toast.warning(
        t('marketing.branchAreas.fullTitle'),
        t('marketing.branchAreas.full', {
          max: formatNumber(MARKETING_BRANCH_AREA_MAX_CHANGES, locale),
        }),
      );
      return;
    }
    const give = (): void => {
      setRefusal(null);
      setHeld({ bankId, draft: next });
      then?.();
    };
    if (dirty && held.bankId !== bankId) setDiscarding({ then: give });
    else give();
  };

  const saveAreas = useSaveBranchAreas();
  const save = async (): Promise<void> => {
    setRefusal(null);
    try {
      const { saved } = await saveAreas.mutateAsync({
        bankId: held.bankId,
        body: saveBody(held.draft),
      });
      toast.success(
        `${ofBank(held.bankId)}${t(pluralKey('marketing.branchAreas.saved', locale, saved), {
          count: formatNumber(saved, locale),
        })}`,
      );
      setHeld({ bankId: '', draft: EMPTY_DRAFT });
    } catch (failure) {
      const named = areaRefusal(failure);
      if (named === null) {
        setRefusal({ bankId: held.bankId, error: failure });
        return;
      }
      const rest = withoutRefused(held.draft, named);
      setHeld({ bankId: held.bankId, draft: rest });
      setRefusal({
        bankId: held.bankId,
        why: named.why,
        dropped: held.draft.size - rest.size,
        left: rest.size,
      });
    }
  };

  const areaSelect = (row: MarketingBranchAreaDto): JSX.Element => {
    const shown = areaShown(draft, row);
    // An area retired since still names what it is on, and is offered nowhere else. Until the areas
    // are read, a branch's own is only its name.
    const kept =
      row.areaId !== null && !active.some((area) => area.id === row.areaId) ? row.areaId : null;
    const keptName = row.areaName === null ? '—' : localized(row.areaName, locale);
    return (
      <span className="flex flex-wrap items-center gap-2">
        <Select
          value={shown ?? ''}
          disabled={saveAreas.isPending || areas.data === undefined}
          onChange={(e) => choose([{ row, areaId: e.target.value || null }])}
          className="w-56"
          aria-label={`${t('marketing.branchAreas.columns.area')} — ${row.name}`}
          data-branch-area={row.branchId}
        >
          <option value="">{t('marketing.branchAreas.none')}</option>
          {kept !== null && (
            <option value={kept}>
              {areas.data === undefined
                ? keptName
                : t('marketing.branchAreas.retiredArea', { area: keptName })}
            </option>
          )}
          {active.map((area) => (
            <option key={area.id} value={area.id}>
              {localized(area.name, locale)}
            </option>
          ))}
        </Select>
        {draft.has(row.branchId) && (
          <Badge size="sm" tone="warning">
            {t('marketing.branchAreas.unsavedRow')}
          </Badge>
        )}
        {shown === null && row.suggestion !== null && (
          <Button
            size="sm"
            variant="secondary"
            disabled={saveAreas.isPending || areas.data === undefined}
            aria-label={`${t('marketing.branchAreas.suggested', { area: localized(row.suggestion.name, locale) })} — ${row.name}`}
            onClick={() => choose([{ row, areaId: row.suggestion?.id ?? null }])}
            data-branch-suggestion={row.branchId}
          >
            {t('marketing.branchAreas.suggested', {
              area: localized(row.suggestion.name, locale),
            })}
          </Button>
        )}
      </span>
    );
  };

  const columns: Column<MarketingBranchAreaDto>[] = [
    {
      key: 'code',
      header: t('marketing.branchAreas.columns.code'),
      sortable: true,
      render: (row) => (
        <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
          {row.code}
        </span>
      ),
    },
    {
      key: 'name',
      header: t('marketing.branchAreas.columns.branch'),
      sortable: true,
      render: (row) => row.name,
    },
    {
      key: 'areaText',
      header: t('marketing.branchAreas.columns.areaText'),
      render: (row) => row.areaText ?? '—',
    },
    {
      key: 'area',
      header: t('marketing.branchAreas.columns.area'),
      render: (row) =>
        mayManage
          ? areaSelect(row)
          : row.areaName === null
            ? t('marketing.branchAreas.none')
            : localized(row.areaName, locale),
    },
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
  ];

  const counted = (key: string, count: number): string =>
    t(pluralKey(key, locale, count), { count: formatNumber(count, locale) });

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME}>
        <PageHeader
          title={t('marketing.nav.branchAreas')}
          breadcrumbs={[
            { label: t('marketing.module.title') },
            { label: t('marketing.nav.branchAreas') },
          ]}
          actions={
            dirty ? (
              <>
                <span
                  className="text-sm text-slate-600 dark:text-slate-300"
                  role="status"
                  data-branch-areas-unsaved=""
                >
                  {ofBank(held.bankId)}
                  {counted('marketing.branchAreas.unsaved', held.draft.size)}
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={saveAreas.isPending}
                  onClick={() => setDiscarding({})}
                >
                  {t('marketing.branchAreas.discard')}
                </Button>
                <Button size="sm" loading={saveAreas.isPending} onClick={() => void save()}>
                  {t('common.save')}
                </Button>
              </>
            ) : undefined
          }
        />

        <FilterBar
          hasActiveFilters={bankId !== '' && (search !== '' || state !== '' || areaId !== '')}
          onClear={() => patch({ q: null, state: null, area: null })}
          trailing={
            data !== undefined && (
              <Badge tone={data.meta.unset === 0 ? 'success' : 'warning'}>
                {data.meta.unset === 0
                  ? t('marketing.branchAreas.allSet')
                  : counted('marketing.branchAreas.unset', data.meta.unset)}
              </Badge>
            )
          }
        >
          <div className="w-64">
            <SearchableSelect
              value={bankId}
              onChange={(next) => {
                if (next === bankId) return;
                // Another bank's branches: the search was for this one's.
                const go = (): void => patch({ bank: next || null, q: null });
                // Going back to the bank the choices are held for drops nothing.
                if (next === held.bankId) go();
                else {
                  guard.confirmLeave(() => {
                    setRefusal(null);
                    go();
                  });
                }
              }}
              options={(banks.data ?? []).map((bank) => ({
                value: bank.id,
                label: `${localized(bank.name, locale)}${
                  bank.isActive ? '' : ` (${t('marketing.status.inactive')})`
                }`,
              }))}
              placeholder={t('marketing.branchAreas.chooseBank')}
              loading={banks.isLoading}
              ariaLabel={t('marketing.branchAreas.bank')}
              testId="branch-areas-bank"
            />
          </div>
          {bankId !== '' && (
            <>
              <SearchInput
                value={search}
                onChange={(value) => patch({ q: value || null })}
                placeholder={t('marketing.branchAreas.searchPlaceholder')}
                className="w-72"
              />
              <Select
                aria-label={t('marketing.branchAreas.state')}
                value={state}
                onChange={(e) => patch({ state: e.target.value || null })}
                className="w-auto"
              >
                <option value="">{t('marketing.branchAreas.states.all')}</option>
                <option value="unset">{t('marketing.branchAreas.states.unset')}</option>
                <option value="set">{t('marketing.branchAreas.states.set')}</option>
              </Select>
              <div className="w-56">
                <SearchableSelect
                  value={areaId}
                  onChange={(next) => patch({ area: next || null })}
                  options={(areas.data ?? []).map((area) => ({
                    value: area.id,
                    label: area.isActive
                      ? localized(area.name, locale)
                      : t('marketing.branchAreas.retiredArea', {
                          area: localized(area.name, locale),
                        }),
                  }))}
                  {...areaBox(t('marketing.branchAreas.allAreas'))}
                  ariaLabel={t('marketing.branchAreas.columns.area')}
                  testId="branch-areas-area"
                />
              </div>
            </>
          )}
        </FilterBar>

        {refusal !== null && (
          <p
            role="alert"
            data-branch-areas-refusal=""
            className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300"
          >
            {ofBank(refusal.bankId)}
            {'error' in refusal
              ? errorMessage(refusal.error, locale)
              : [
                  t(`marketing.branchAreas.refused.${refusal.why}`),
                  t('marketing.branchAreas.dropped', {
                    count: formatNumber(refusal.dropped, locale),
                  }),
                  ...(refusal.left === 0 ? [] : [t('marketing.branchAreas.saveRest')]),
                ].join(' ')}
          </p>
        )}
        {mayManage && isFull(draft) && (
          <p
            role="status"
            data-branch-areas-full=""
            className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
          >
            {t('marketing.branchAreas.full', {
              max: formatNumber(MARKETING_BRANCH_AREA_MAX_CHANGES, locale),
            })}
          </p>
        )}
        {mayManage && areas.data !== undefined && active.length === 0 && (
          <p
            role="status"
            data-branch-areas-no-areas=""
            className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
          >
            {t('marketing.branchAreas.noAreas')}
          </p>
        )}

        {mayManage && (
          <BulkActionBar count={selection.count} onClear={selection.clear}>
            <div className="w-56">
              <SearchableSelect
                value={bulkArea}
                onChange={setBulkArea}
                options={active.map((area) => ({
                  value: area.id,
                  label: localized(area.name, locale),
                }))}
                {...areaBox(t('marketing.branchAreas.chooseArea'))}
                ariaLabel={t('marketing.branchAreas.chooseArea')}
                testId="branch-areas-bulk"
              />
            </div>
            <Button
              size="sm"
              disabled={bulkArea === '' || saveAreas.isPending}
              onClick={() =>
                choose(
                  ticked.map((row) => ({ row, areaId: bulkArea })),
                  selection.clear,
                )
              }
            >
              {t('marketing.branchAreas.setTicked')}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={suggested.length === 0 || saveAreas.isPending || areas.data === undefined}
              onClick={() => choose(suggested, selection.clear)}
            >
              {t('marketing.branchAreas.takeSuggested')}
            </Button>
          </BulkActionBar>
        )}

        {banks.isError ? (
          <ErrorState error={banks.error} onRetry={() => void banks.refetch()} />
        ) : bankId === '' ? (
          <EmptyState
            title={t('marketing.branchAreas.chooseBankTitle')}
            description={t('marketing.branchAreas.chooseBankHint')}
          />
        ) : mayManage && areasFailed ? (
          <ErrorState error={areas.error} onRetry={() => void areas.refetch()} />
        ) : (
          <>
            <div className={BOARD_TABLE_FILL}>
              <DataTable
                columns={columns}
                rows={rows}
                rowKey={(row) => row.branchId}
                loading={isLoading}
                error={isError ? error : undefined}
                onRetry={() => void refetch()}
                sort={sort}
                onSortChange={changeSort}
                {...(mayManage ? { selection } : {})}
                empty={<EmptyState title={t('marketing.branchAreas.empty')} />}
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

      <Dialog
        open={guard.leaveOpen}
        onClose={guard.cancel}
        title={t('marketing.branchAreas.leaveTitle')}
        footer={
          <>
            <Button variant="secondary" onClick={guard.cancel}>
              {t('marketing.branchAreas.leaveStay')}
            </Button>
            <Button variant="danger" onClick={guard.confirm}>
              {t('marketing.branchAreas.leaveConfirm')}
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {ofBank(held.bankId)}
          {counted('marketing.branchAreas.leaveBody', held.draft.size)}
        </p>
      </Dialog>
      <Dialog
        open={discarding !== null}
        onClose={() => setDiscarding(null)}
        title={t('marketing.branchAreas.discard')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDiscarding(null)}>
              {t('marketing.branchAreas.discardKeep')}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                setDiscarding(null);
                discard();
                discarding?.then?.();
              }}
            >
              {t('marketing.branchAreas.discard')}
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {ofBank(held.bankId)}
          {discarding?.then === undefined
            ? t('marketing.branchAreas.discardBody')
            : `${counted('marketing.branchAreas.unsaved', held.draft.size)}. ${t(
                'marketing.branchAreas.replaceBody',
              )}`}
        </p>
      </Dialog>
    </PageContainer>
  );
};
