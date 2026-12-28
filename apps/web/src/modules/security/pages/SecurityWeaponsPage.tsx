// «عهدة السلاح» — the company's weapons and who is holding each one (SEC-7).
//
// NOT THE LICENCE REGISTER NEXT DOOR. «رخص السلاح» answers «is this MAN licensed to carry one?»;
// this page answers «where is this WEAPON?». The owner's two sheets key on different things —
// the licence sheet on a person, «كشف بالقادة المخصص لهم السلاح» on «رقم السلاح» — and merging
// them would force an answer for a weapon in the safe that nobody holds.
//
// «مُسلَّم من» IS A DATE, AND THAT IS DELIBERATE. The register prints the day the weapon went out,
// not «الحالي», because the first sheet it will hold is dated 2021. A column that said «ماسكه»
// with no date would present a five-year-old custody as this morning's; the date lets the reader
// judge for themselves how old the answer is.
//
// THE STATE IS DERIVED, never stored — `held` is "somebody has an open handover", `free` is "it is
// in the safe". The server computes it from the history on every read, so it cannot drift from the
// handovers beside it.
//
// Search is the SERIAL, as typed. Not the holder's name: the name lives in HR and matching it here
// would mean paging the directory first, the same reasoning «رخص السلاح» applies to its own search.
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  WEAPON_CUSTODY_STATES,
  type Locale,
  type SecurityWeaponDto,
  type WeaponCustodyState,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { useAppSelector } from '../../../store';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { Pagination } from '../../../shared/ui/Pagination';
import { BOARD_FRAME, BOARD_TABLE_FILL_LOW } from '../../../shared/ui/board-scroll';
import { Badge } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { Select } from '../../../shared/ui/form';
import { toast } from '../../../shared/ui/toast/toast-store';
import { errorMessage } from '../../../shared/lib/errors';
import { localized } from '../../../shared/lib/format';
import { securityDate } from '../lib/security-date';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import {
  useDeleteWeapon,
  useSecurityBranchOptions,
  useWeaponFilterOptions,
  useWeapons,
} from '../api/security-queries';
import { WeaponDialog } from '../components/WeaponDialog';
import { WeaponHandoverDialog } from '../components/WeaponHandoverDialog';

/** Remembered across visits. `page` is derived, never kept — the register opens at the top. */
const REMEMBERED_FILTERS = ['q', 'model', 'branch', 'state', 'size', 'sort'] as const;

/**
 * A search box in EVERY list, whatever its length — the owner's standing ask on SEC-1b's filters.
 * The component holds its own back until seven options, which is right in general and wrong here.
 */
const ALWAYS_SEARCHABLE = 1;

const DEFAULT_PAGE_SIZE = 25;

/** An absent fact prints as an em dash, never as an empty cell that reads like a bug. */
const DASH = '—';

/** A comma list, as every other register's filters spell theirs in the URL. */
const readList = (raw: string | null): string[] =>
  raw === null ? [] : raw.split(',').filter((part) => part !== '');

export const SecurityWeaponsPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const [editing, setEditing] = useState<SecurityWeaponDto | null>(null);
  const [adding, setAdding] = useState(false);
  const [moving, setMoving] = useState<SecurityWeaponDto | null>(null);

  const search = sp.get('q') ?? '';
  const models = readList(sp.get('model'));
  const branchIds = readList(sp.get('branch'));
  const stateRaw = sp.get('state') ?? '';
  const state = (WEAPON_CUSTODY_STATES as readonly string[]).includes(stateRaw)
    ? (stateRaw as WeaponCustodyState)
    : undefined;
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;
  const [sortByRaw, sortDirRaw] = (sp.get('sort') ?? 'serial:asc').split(':');
  const sort = {
    by: sortByRaw === 'model' || sortByRaw === 'since' ? sortByRaw : 'serial',
    dir: sortDirRaw === 'desc' ? 'desc' : 'asc',
  } as { by: 'serial' | 'model' | 'since'; dir: 'asc' | 'desc' };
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

  // What the register actually holds — the lists the filters offer. One read per screen.
  const held = useWeaponFilterOptions();
  const branches = useSecurityBranchOptions();
  const remove = useDeleteWeapon();

  const params = useMemo(
    () => ({
      page,
      pageSize,
      sortBy: sort.by,
      sortDir: sort.dir,
      search: search || undefined,
      ...(models.length === 0 ? {} : { model: models }),
      ...(branchIds.length === 0 ? {} : { branchId: branchIds }),
      ...(state === undefined ? {} : { state }),
    }),
    [paramsKey],
  );
  const { data, isLoading, isError, error, refetch } = useWeapons(params);

  const branchName = useMemo(() => {
    const map = new Map<string, string>();
    for (const branch of branches.data ?? []) map.set(branch.id, localized(branch.name, locale));
    return map;
  }, [branches.data, locale]);

  /** Only the branches the register actually keeps weapons at — SEC-1b's rule for every filter. */
  const branchPicks = useMemo(() => {
    const present = new Set(held.data?.branchIds ?? []);
    return (branches.data ?? []).filter((branch) => present.has(branch.id));
  }, [branches.data, held.data]);

  const withdraw = async (weapon: SecurityWeaponDto): Promise<void> => {
    try {
      await remove.mutateAsync(weapon.id);
      toast.success(t('security.weapons.withdrawn'));
    } catch (err) {
      toast.error(errorMessage(err, locale));
    }
  };

  const columns: Column<SecurityWeaponDto>[] = [
    {
      key: 'model',
      header: t('security.weapons.columns.model'),
      sortable: true,
      render: (row) => row.model,
    },
    {
      key: 'serial',
      header: t('security.weapons.columns.serial'),
      sortable: true,
      render: (row) => (
        // LTR and tabular: a serial is a number, and a right-to-left run prints its groups in the
        // wrong order.
        <span className="font-mono text-xs tabular-nums" dir="ltr">
          {row.serial}
        </span>
      ),
    },
    {
      key: 'state',
      header: t('security.weapons.columns.state'),
      render: (row) => (
        <Badge tone={row.state === 'held' ? 'warning' : 'neutral'}>
          {t(`security.weapons.state.${row.state}`)}
        </Badge>
      ),
    },
    {
      key: 'holder',
      header: t('security.weapons.columns.holder'),
      render: (row) => (row.holder === null ? DASH : (row.holder.employeeNameAr ?? DASH)),
    },
    {
      // Its own column IMMEDIATELY after the name, as in every security register («خليه عمود
      // لوحده بعد الاسم في كل الجداول», 2026-12-13) — it used to share the holder's cell, which
      // reads as one run of text and cannot be scanned down the page.
      key: 'holderCode',
      header: t('security.weapons.columns.holderCode'),
      render: (row) =>
        row.holder === null ? (
          DASH
        ) : (
          <span className="font-mono text-xs" dir="ltr">
            {row.holder.employeeCode}
          </span>
        ),
    },
    {
      // THE DATE, not «الحالي» — the reader judges how old the answer is (see the header).
      key: 'since',
      header: t('security.weapons.columns.since'),
      sortable: true,
      render: (row) =>
        row.holder === null ? (
          DASH
        ) : (
          <span className="tabular-nums">{securityDate(row.holder.since)}</span>
        ),
    },
    {
      key: 'branch',
      header: t('security.weapons.columns.branch'),
      render: (row) => (row.branchId === null ? DASH : (branchName.get(row.branchId) ?? DASH)),
    },
    {
      key: 'notes',
      header: t('security.weapons.columns.notes'),
      // Free text, so it wraps where every other cell on this row does not.
      className: 'whitespace-normal',
      render: (row) => row.notes ?? DASH,
    },
    {
      key: 'actions',
      header: '',
      render: (row) => (
        <div className="flex items-center gap-1">
          {can('weapon.handover') && (
            <Button size="sm" variant="secondary" onClick={() => setMoving(row)}>
              {row.holder === null ? t('security.weapons.handover') : t('security.weapons.return')}
            </Button>
          )}
          {can('weapon.edit') && (
            <Button size="sm" variant="ghost" onClick={() => setEditing(row)}>
              {t('common.edit')}
            </Button>
          )}
          {can('weapon.delete') && row.holder === null && (
            <Button size="sm" variant="ghost" onClick={() => void withdraw(row)}>
              {t('common.delete')}
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME}>
        <PageHeader
          title={t('security.nav.weapons')}
          breadcrumbs={[
            { label: t('security.module.title'), to: '/security' },
            { label: t('security.nav.weapons') },
          ]}
          actions={
            can('weapon.create') ? (
              <Button onClick={() => setAdding(true)}>{t('security.weapons.add')}</Button>
            ) : undefined
          }
        />
        <FilterBar
          hasActiveFilters={
            search !== '' || models.length > 0 || branchIds.length > 0 || stateRaw !== ''
          }
          onClear={() => patch({ q: null, model: null, branch: null, state: null })}
        >
          <SearchInput
            value={search}
            onChange={(value) => patch({ q: value || null })}
            placeholder={t('security.weapons.searchPlaceholder')}
            aria-label={t('security.weapons.searchPlaceholder')}
            className="w-64"
          />
          {/* Two choices and «الجميع» already means both, so this stays a plain select — the same
              call «الحالة» took on the employee register. */}
          <Select
            aria-label={t('security.weapons.columns.state')}
            value={stateRaw}
            onChange={(e) => patch({ state: e.target.value || null })}
            className="w-auto"
          >
            <option value="">{t('security.weapons.stateAll')}</option>
            <option value="held">{t('security.weapons.state.held')}</option>
            <option value="free">{t('security.weapons.state.free')}</option>
          </Select>
          <MultiSelect
            label={t('security.weapons.columns.model')}
            value={models}
            onChange={(next) => patch({ model: next.join(',') || null })}
            options={(held.data?.models ?? []).map((m) => ({ value: m, label: m }))}
            searchThreshold={ALWAYS_SEARCHABLE}
          />
          <MultiSelect
            label={t('security.weapons.columns.branch')}
            value={branchIds}
            onChange={(next) => patch({ branch: next.join(',') || null })}
            options={branchPicks.map((b) => ({ value: b.id, label: localized(b.name, locale) }))}
            searchThreshold={ALWAYS_SEARCHABLE}
          />
        </FilterBar>

        <div className={BOARD_TABLE_FILL_LOW}>
          <DataTable
            columns={columns}
            rows={data?.items ?? []}
            rowKey={(row) => row.id}
            loading={isLoading}
            error={isError ? error : undefined}
            onRetry={() => void refetch()}
            sort={sort}
            onSortChange={changeSort}
            empty={t('security.weapons.empty')}
            stickyHead
            /* Every cell on one line, each column as wide as what it holds — «كل حاجه تاخد
               مساحتها», 2026-12-13. The columns that hold a sentence say so for themselves. */
            nowrap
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
      <WeaponDialog
        open={adding || editing !== null}
        weapon={editing}
        models={held.data?.models ?? []}
        onClose={() => {
          setAdding(false);
          setEditing(null);
        }}
      />
      <WeaponHandoverDialog
        open={moving !== null}
        weapon={moving}
        onClose={() => setMoving(null)}
      />
    </PageContainer>
  );
};
