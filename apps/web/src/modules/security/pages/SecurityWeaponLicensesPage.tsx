// «رخص السلاح» — the weapon-licence register (security-module-design §3.2, SEC-3w).
//
// The department's own records, unlike SEC-1b's employee register next door: this page reads AND
// writes, under four separate keys. Whoever may read it is not necessarily whoever may file in it,
// and the toolbar shows only what the caller's keys allow — the server refuses the rest anyway.
//
// THE RENEWAL QUEUE IS THE POINT OF THE DEFAULT SORT. The register opens on the licences that
// lapse first, because that is the question the department asks it: 40 of the company-held licences
// in the live data expire inside one month. «ينتهى قبل» narrows to a date; an expired licence is
// badged, and the badge is computed from the date rather than stored, so it is never stale.
//
// Search is the holder's CODE or the weapon reference, which are this collection's own fields. The
// holder's NAME is printed on every row — resolved by the server for the whole page — but it is
// not searched here, because it lives in HR and matching it would mean paging the directory first
// (§3.2).
import { lazy, Suspense, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  WEAPON_LICENSE_KINDS,
  WEAPON_LICENSE_OWNERSHIPS,
  type Locale,
  type SecurityWeaponLicenseDto,
  type WeaponLicenseKind,
  type WeaponLicenseOwnership,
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
import { Dialog } from '../../../shared/ui/Dialog';
import { Input, Select } from '../../../shared/ui/form';
import { toast } from '../../../shared/ui/toast/toast-store';
import { errorMessage } from '../../../shared/lib/errors';
import { localized } from '../../../shared/lib/format';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { evenGaps } from '../lib/register-columns';
import { securityDate } from '../lib/security-date';
import {
  useDeleteWeaponLicence,
  useSecurityBranchOptions,
  useWeaponLicences,
} from '../api/security-queries';
import { WeaponLicenseDialog } from '../components/WeaponLicenseDialog';
import { HolderDetailsDialog } from '../components/HolderDetailsDialog';
import { UploadIcon } from '../../../shared/ui/icons';

// Loaded on the click, not on the page: the register is opened every day and imported into twice a
// year, so the dialog's own weight — a report, its tables and the upload box — has no business in
// the chunk that draws the table.
const LicenceImportDialog = lazy(() =>
  import('../components/LicenceImportDialog').then((m) => ({ default: m.LicenceImportDialog })),
);

const REMEMBERED_FILTERS = ['branch', 'q', 'own', 'kind', 'before', 'size', 'sort'] as const;
const DEFAULT_PAGE_SIZE = 25;
const DASH = '—';

/** Today in the Cairo calendar, as a `yyyy-mm-dd` — what "expired" is judged against. */
const todayYmd = (): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

export const SecurityWeaponLicensesPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const [editing, setEditing] = useState<SecurityWeaponLicenseDto | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [removing, setRemoving] = useState<SecurityWeaponLicenseDto | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  /** The holder whose details are open, as the licence row knows them. */
  const [holder, setHolder] = useState<{ employeeId: string; code: string } | null>(null);

  const search = sp.get('q') ?? '';
  const ownership = sp.get('own') ?? '';
  const kind = sp.get('kind') ?? '';
  const branchId = sp.get('branch') ?? '';
  const before = sp.get('before') ?? '';
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;
  const [sortByRaw, sortDirRaw] = (sp.get('sort') ?? 'expiresAt:asc').split(':');
  const sort = {
    by: sortByRaw === 'createdAt' ? 'createdAt' : 'expiresAt',
    dir: sortDirRaw === 'desc' ? 'desc' : 'asc',
  } as { by: 'expiresAt' | 'createdAt'; dir: 'asc' | 'desc' };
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
      search: search || undefined,
      ownership: (ownership || undefined) as WeaponLicenseOwnership | undefined,
      // «مؤمنة/مؤقتة» is a company-held licence's field, so the filter only narrows that half.
      kind: (ownership === 'company' && kind ? kind : undefined) as WeaponLicenseKind | undefined,
      branchId: branchId || undefined,
      expiringBefore: before || undefined,
    }),
    [paramsKey],
  );
  const { data, isLoading, isError, error, refetch } = useWeaponLicences(params);
  const remove = useDeleteWeaponLicence();

  const branches = useSecurityBranchOptions();
  const branchName = useMemo(() => {
    const map = new Map<string, string>();
    for (const branch of branches.data ?? []) map.set(branch.id, localized(branch.name, locale));
    return map;
  }, [branches.data, locale]);

  const today = todayYmd();
  const mayEdit = can('weaponLicense.edit');
  const mayDelete = can('weaponLicense.delete');

  const columns: Column<SecurityWeaponLicenseDto>[] = [
    {
      key: 'holder',
      header: t('security.weaponLicenses.columns.holder'),
      // A holder the directory cannot name keeps their row: a licence is a fact about a weapon.
      // The name OPENS the person: «عاوز اعرض ليهم كل حاجتهم مش اسم بس او كود بس» (owner,
      // 2026-12-28). A row whose holder cannot be named is not a button — there is nobody to open.
      render: (row) =>
        row.employeeNameAr === null ? (
          DASH
        ) : (
          <button
            type="button"
            // NO DOTTED UNDERLINE — «و الاسم تحتيه نقط ليه» (the owner, 2026-12-28). A register
            // is read by running down the name column, and a dotted rule under every row is
            // noise in the one column a reader's eye follows. The name is plain until the
            // pointer is on it; then it underlines and takes the brand colour.
            className="cursor-pointer text-start hover:text-brand-700 hover:underline dark:hover:text-brand-300"
            onClick={() => setHolder({ employeeId: row.employeeId, code: row.employeeCode })}
          >
            {row.employeeNameAr}
          </button>
        ),
    },
    {
      // IMMEDIATELY after the name, as in every security register («خليه عمود لوحده بعد الاسم في
      // كل الجداول», 2026-12-13) — and it is the one column that is never empty: the code is
      // stored on the licence, so it answers even for a holder HR can no longer name.
      key: 'employeeCode',
      header: t('security.weaponLicenses.columns.code'),
      render: (row) => (
        <span className="font-mono text-xs" dir="ltr">
          {row.employeeCode}
        </span>
      ),
    },
    {
      // The licence's OWN number, after the person's — the sheet's order, and the order a reader
      // checks a row in: who, then which licence of theirs this is.
      key: 'licenseNumber',
      header: t('security.weaponLicenses.columns.licenseNumber'),
      render: (row) =>
        row.licenseNumber === null ? (
          DASH
        ) : (
          <span className="font-mono text-xs" dir="ltr">
            {row.licenseNumber}
          </span>
        ),
    },
    {
      key: 'ownership',
      header: t('security.weaponLicenses.columns.ownership'),
      render: (row) => (
        <Badge tone={row.ownership === 'company' ? 'info' : 'neutral'}>
          {t(`security.weaponLicenses.ownership.${row.ownership}`)}
        </Badge>
      ),
    },
    {
      key: 'kind',
      header: t('security.weaponLicenses.columns.kind'),
      render: (row) => (row.kind === null ? DASH : t(`security.weaponLicenses.kind.${row.kind}`)),
    },
    {
      key: 'expiresAt',
      header: t('security.weaponLicenses.columns.expiresAt'),
      sortable: true,
      render: (row) =>
        row.expiresAt === null ? (
          DASH
        ) : (
          <span className="flex items-center gap-2">
            {/* `31/01/2027` — see `lib/security-date.ts` for why this is not the shared
                `formatDate`, which renders «312027/01/» in this very cell. */}
            <span className="tabular-nums" dir="ltr">
              {securityDate(row.expiresAt)}
            </span>
            {/* Computed from the date, never stored: a stored "expired" is wrong the moment the
                clock passes midnight and nobody updates it. */}
            {row.expiresAt < today && (
              <Badge tone="danger">{t('security.weaponLicenses.expired')}</Badge>
            )}
          </span>
        ),
    },
    {
      key: 'personal',
      header: t('security.weaponLicenses.columns.personalHalf'),
      render: (row) =>
        row.ownership === 'company' ? (
          DASH
        ) : (
          /* NOT `flex-wrap`: two badges that wrap are «حاجه مكتوبه سطر و تكملتو سطر تحت», which
             is what the owner ruled out (2026-12-28). They stay side by side and the column
             takes the width they need. */
          <span className="flex items-center gap-1">
            {row.militaryExemption === true && (
              <Badge tone="neutral">{t('security.weaponLicenses.militaryExemption')}</Badge>
            )}
            {row.renewed === true && (
              <Badge tone="success">{t('security.weaponLicenses.renewed')}</Badge>
            )}
            {row.militaryExemption !== true && row.renewed !== true && DASH}
          </span>
        ),
    },
    {
      key: 'weaponRef',
      header: t('security.weaponLicenses.columns.weaponRef'),
      render: (row) => row.weaponRef ?? DASH,
    },
    {
      key: 'branch',
      header: t('security.weaponLicenses.columns.branch'),
      render: (row) => (row.branchId === null ? DASH : (branchName.get(row.branchId) ?? DASH)),
    },
    ...(mayEdit || mayDelete
      ? [
          {
            key: 'actions',
            header: '',
            // The buttons sit at the far edge of the row, which is where they have always been
            // and where the owner wants them: «دول لا فالشمال خالص زي مكانو» (2026-12-28).
            align: 'end',
            render: (row: SecurityWeaponLicenseDto) => (
              // `gap-3`, not `gap-2`: two buttons a hair apart read as one tangled control —
              // «زرار التعديل و حذف قريب اوي كدا … و متشابك» (the owner, same day).
              <span className="flex items-center justify-end gap-3">
                {mayEdit && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setEditing(row);
                      setDialogOpen(true);
                    }}
                  >
                    {t('common.edit')}
                  </Button>
                )}
                {mayDelete && (
                  <Button variant="ghost" size="sm" onClick={() => setRemoving(row)}>
                    {t('common.delete')}
                  </Button>
                )}
              </span>
            ),
          } satisfies Column<SecurityWeaponLicenseDto>,
        ]
      : []),
  ];

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME}>
        <PageHeader
          title={t('security.nav.weaponLicenses')}
          breadcrumbs={[
            { label: t('security.module.title'), to: '/security' },
            { label: t('security.nav.weaponLicenses') },
          ]}
          actions={
            // Its own key, not `weaponLicense.edit`: one upload rewrites the register across every
            // branch at once, which is not the same authority as correcting one row.
            can('weaponLicense.import') ? (
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<UploadIcon className="h-4 w-4" />}
                onClick={() => setImportOpen(true)}
              >
                {t('security.licenceImport.action')}
              </Button>
            ) : undefined
          }
        />
        <FilterBar
          hasActiveFilters={
            search !== '' || ownership !== '' || kind !== '' || branchId !== '' || before !== ''
          }
          onClear={() => patch({ q: null, own: null, kind: null, branch: null, before: null })}
        >
          <SearchInput
            value={search}
            onChange={(value) => patch({ q: value || null })}
            placeholder={t('security.weaponLicenses.searchPlaceholder')}
            aria-label={t('security.weaponLicenses.searchPlaceholder')}
            className="w-64"
          />
          <Select
            aria-label={t('security.weaponLicenses.columns.ownership')}
            value={ownership}
            onChange={(e) => patch({ own: e.target.value || null, kind: null })}
            className="w-auto"
          >
            <option value="">{t('security.weaponLicenses.allOwnerships')}</option>
            {WEAPON_LICENSE_OWNERSHIPS.map((own) => (
              <option key={own} value={own}>
                {t(`security.weaponLicenses.ownership.${own}`)}
              </option>
            ))}
          </Select>
          {/* Offered only for the half that has one — see the column's own note. */}
          {ownership === 'company' && (
            <Select
              aria-label={t('security.weaponLicenses.columns.kind')}
              value={kind}
              onChange={(e) => patch({ kind: e.target.value || null })}
              className="w-auto"
            >
              <option value="">{t('security.weaponLicenses.allKinds')}</option>
              {WEAPON_LICENSE_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`security.weaponLicenses.kind.${k}`)}
                </option>
              ))}
            </Select>
          )}
          <Select
            aria-label={t('security.weaponLicenses.columns.branch')}
            value={branchId}
            onChange={(e) => patch({ branch: e.target.value || null })}
            className="w-auto"
          >
            <option value="">{t('security.weaponLicenses.allBranches')}</option>
            {(branches.data ?? []).map((branch) => (
              <option key={branch.id} value={branch.id}>
                {localized(branch.name, locale)}
              </option>
            ))}
          </Select>
          <Input
            type="date"
            aria-label={t('security.weaponLicenses.expiringBefore')}
            value={before}
            onChange={(e) => patch({ before: e.target.value || null })}
            className="w-auto"
            dir="ltr"
          />
        </FilterBar>

        <div className={BOARD_TABLE_FILL_LOW}>
          <DataTable
            /* The last column takes the width the others did not need, so the gap between every
               pair of columns is the same one — «اظبط المسافات», 2026-12-28. */
            columns={evenGaps(columns)}
            rows={data?.items ?? []}
            rowKey={(row) => row.id}
            loading={isLoading}
            error={isError ? error : undefined}
            onRetry={() => void refetch()}
            sort={sort}
            onSortChange={changeSort}
            empty={t('security.weaponLicenses.empty')}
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

      <HolderDetailsDialog
        open={holder !== null}
        onClose={() => setHolder(null)}
        employeeId={holder?.employeeId ?? null}
        fallbackCode={holder?.code}
      />

      <WeaponLicenseDialog
        open={dialogOpen}
        onClose={() => {
          setDialogOpen(false);
          setEditing(null);
        }}
        licence={editing}
        employeeId={editing?.employeeId ?? ''}
        employeeLabel={
          editing === null
            ? undefined
            : `${editing.employeeCode} — ${editing.employeeNameAr ?? DASH}`
        }
      />

      {importOpen && (
        <Suspense fallback={null}>
          <LicenceImportDialog
            register="weapon"
            open
            onClose={() => setImportOpen(false)}
            // An applied import writes rows this page is showing, so the page it was read on is
            // stale the moment it succeeds.
            onApplied={() => void refetch()}
          />
        </Suspense>
      )}

      <Dialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title={t('security.weaponLicenses.deleteTitle')}
        description={t('security.weaponLicenses.deleteHint')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setRemoving(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              loading={remove.isPending}
              onClick={() => {
                void (async () => {
                  if (removing === null) return;
                  try {
                    await remove.mutateAsync(removing.id);
                    toast.success(t('security.weaponLicenses.deleted'));
                    setRemoving(null);
                  } catch (err) {
                    toast.error(errorMessage(err, locale));
                  }
                })();
              }}
            >
              {t('common.delete')}
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {removing === null ? '' : `${removing.employeeCode} — ${removing.employeeNameAr ?? DASH}`}
        </p>
      </Dialog>
    </PageContainer>
  );
};
