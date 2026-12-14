// Asset registry (design §2.2, §12) — the module's main screen. URL-synced search + filters +
// sort + pagination over the real IT-1 list API, so a filtered view is a shareable link and the
// back button behaves.
//
// Everything on the row is a SERVER fact: `assetCode` comes from the sequence (FR-1) and the
// status pill from the derived value (FR-2). Nothing here recomputes either. Actions are gated
// exactly as the API gates them, and Delete is offered only where FR-5 could allow it — the
// server still decides, but showing a button that can only ever 409 is worse than not showing it.
//
// «اعمل نفس الزرارين في شاشة الأصول» — the custody register's Excel and PDF, here too, before the
// screen's own action: every asset the filters match, in the table's order, not the page on screen
// (`lib/asset-register-export.ts`).
//
// «تزودلى بعد الحالة لو متسلم اسم الشخص اللى متسلمله الحاجة» — the holder right after the status.
//
// «عايز فلتر الأسم يبقي بعد الفئات (فى الفلتر فقط) والبيانات اللى فى فلتر الفئات هي نفسها تتفلتر بناء
// على الفئات وعايز الأتنين دول يبقوا Multiselect» — in the FILTER BAR (the table's columns keep
// their order) the categories come first and the names right after them, both taking several
// answers, and the names offered are the chosen categories' own (`useCategoryNameFilter`).
//
// «الضمان» (`warrantyEndsWithinDays`): the assets whose warranty ends within 30 or 90 days. The
// `/it` dashboard's «ضمان ينتهي خلال ٣٠ يومًا» opens here with it set (`lib/warranty-window.ts`).
//
// «عايز إمكانية نقل أصل … إلى فرع تاني» (2026-11-11) — «كذا حاجة مرة واحدة»: the assets ticked on
// the table go to ONE branch in one step, «نقل إلى فرع (n)» in the selection's bar, under the
// custody grant (`itAsset.assign`) the transfer already rides. The dialog lists what moves and what
// stays, and why (`components/AssetBranchMoveDialog.tsx`).
//
// «في الأصول عايز زرار Bulk Upload للأصول بنفس شكل عهدة الأفرع ويكون فى Preview الأول» (2026-11-16):
// «رفع جماعي» beside «تسجيل أصل», on the same grant — a branch's custody sheet, previewed line by
// line on its own page (`/it/assets/import`) before anything is written.
import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { IT_ASSET_STATUSES, type ItAssetDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Can, useCan } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { BOARD_FRAME, BOARD_TABLE_FILL_LOW } from '../../../shared/ui/board-scroll';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { Pagination } from '../../../shared/ui/Pagination';
import { Dialog } from '../../../shared/ui/Dialog';
import { Button } from '../../../shared/ui/Button';
import { Select } from '../../../shared/ui/form';
import { BulkActionBar } from '../../../shared/ui/BulkActionBar';
import { useTableSelection } from '../../../shared/ui/useTableSelection';
import { toast } from '../../../shared/ui/toast/toast-store';
import {
  BuildingIcon,
  EditIcon,
  EyeIcon,
  PlusIcon,
  QrIcon,
  TrashIcon,
  UploadIcon,
} from '../../../shared/ui/icons';
import { formatDate, formatNumber, localized, withLatinFigures } from '../../../shared/lib/format';
import * as api from '../api/it-api';
import {
  useDeleteItAsset,
  useItAssets,
  useItBranchOptions,
  useItCatalog,
  useItPerson,
} from '../api/it-queries';
import { EmployeePicker } from '../components/EmployeePicker';
import { AssetStatusBadge } from '../components/AssetStatusBadge';
import { AssetFormDialog } from '../components/AssetFormDialog';
import { AssetBranchMoveDialog } from '../components/AssetBranchMoveDialog';
import { AssetNameFilter } from '../components/AssetNameFilter';
import { ItCatalogMultiSelect } from '../components/ItCatalogMultiSelect';
import { useAssetLabels } from '../components/useAssetLabels';
import { useCategoryNameFilter } from '../components/useCategoryNameFilter';
import { categoryQuery, namesQuery } from '../lib/category-name-filter';
import { RegisterExportButtons } from '../components/RegisterExportButtons';
import { saveSheet } from '../../fleet/lib/fleet-sheet';
import {
  assetRegisterFilters,
  assetRegisterHeader,
  assetRegisterLine,
  assetRegisterReport,
  assetRegisterSubtitle,
} from '../lib/asset-register-export';
import { gatherRegister, printItRegister } from '../lib/register-export';
import { warrantyWindowOf, warrantyWindowOptions, warrantyWithin } from '../lib/warranty-window';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { SearchableSelect } from '../../../shared/ui/SearchableSelect';
import { useCustodianFilterOptions } from '../components/useCustodianFilters';
import { holderLink, holderMain, holderOfAsset, locationText } from '../lib/custody-holder';

/** Remembered across visits: this screen's filters and view preferences. `page` is derived, never kept. */
// `names` is the name list; `name` is where the single name filter kept its one name — still
// remembered, so a view saved before the list is restored once, then moved to `names`.
const REMEMBERED_FILTERS = [
  'branch',
  'category',
  'department',
  'holder',
  'holderKind',
  'location',
  'name',
  'names',
  'q',
  'status',
  'size',
  'sort',
  'warrantyEndsWithinDays',
] as const;

const DEFAULT_PAGE_SIZE = 25;

export const AssetsListPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const navigate = useNavigate();
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const search = sp.get('q') ?? '';
  const status = sp.get('status') ?? '';
  const branchId = sp.get('branch') ?? '';
  // Who holds it NOW — an employee id, so the filter survives a rename and can be linked.
  const holderId = sp.get('holder') ?? '';
  // Department custody (2026-11-19): «جهة الاستلام», «الإدارة» and «الموقع» — each the OPEN
  // interval's, like the holder. `location` is what «في عهدته الآن» and a holder cell link to:
  // «إيه اللي في غرفة السيرفرات».
  const holderKindParam = sp.get('holderKind') ?? '';
  const holderKind =
    holderKindParam === 'employee' || holderKindParam === 'department' ? holderKindParam : '';
  const departmentId = sp.get('department') ?? '';
  const locationId = sp.get('location') ?? '';
  // «الضمان»: ends within this many days from today — a window the API would refuse is none.
  const warrantyDays = warrantyWindowOf(sp.get('warrantyEndsWithinDays'));
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;
  const [sortByRaw, sortDirRaw] = (sp.get('sort') ?? 'assetCode:asc').split(':');
  const sort = { by: sortByRaw ?? 'assetCode', dir: sortDirRaw === 'desc' ? 'desc' : 'asc' } as {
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
  const changeSort = (by: string): void => {
    const dir = sort.by === by && sort.dir === 'asc' ? 'desc' : 'asc';
    patch({ sort: `${by}:${dir}` }, false);
  };
  // «الفئة» (`category`, ids) and «الاسم» (`names`, the register's own names, each matched exactly
  // — every asset by that name): both lists, the names narrowed by the categories.
  // The names live in `names`; `name` is where the single name filter kept its one name, raw.
  const nameFilter = useCategoryNameFilter([sp, setSp], 'names', patch, 'name');
  const { categoryIds, names } = nameFilter;
  const hasActiveFilters =
    search !== '' ||
    status !== '' ||
    names.length > 0 ||
    categoryIds.length > 0 ||
    branchId !== '' ||
    holderId !== '' ||
    holderKind !== '' ||
    departmentId !== '' ||
    locationId !== '' ||
    warrantyDays !== null;

  const params = useMemo(
    () => ({
      page,
      pageSize,
      sortBy: sort.by,
      sortDir: sort.dir,
      search: search || undefined,
      status: status || undefined,
      name: namesQuery(names),
      categoryId: categoryQuery(categoryIds),
      branchId: branchId || undefined,
      holderEmployeeId: holderId || undefined,
      holderKind: holderKind || undefined,
      holderDepartmentId: departmentId || undefined,
      locationId: locationId || undefined,
      warrantyEndsWithinDays: warrantyDays ?? undefined,
    }),
    [paramsKey],
  );
  const custodianFilters = useCustodianFilterOptions(branchId);
  // Held while a category change settles its names — see `useCategoryNameFilter`.
  const { data, isLoading, isError, error, refetch } = useItAssets(params, !nameFilter.settling);

  // The holder chip's label: the pick supplies it; arriving on a link or a remembered filter with
  // only an id, the person is resolved by id (ADR-019 rule 5's other half).
  // Kept WITH the id it was picked for, so back/forward — which changes the id underneath — makes
  // the chip follow the URL rather than the last pick.
  const [pickedHolder, setPickedHolder] = useState({ id: '', label: '' });
  const pickedHere = pickedHolder.id === holderId && pickedHolder.label !== '';
  const holderPerson = useItPerson(holderId, !pickedHere);
  const holderLabel = pickedHere
    ? pickedHolder.label
    : holderPerson.data === undefined
      ? ''
      : `${holderPerson.data.fullNameAr} (${holderPerson.data.code})`;
  const rows = data?.items ?? [];

  const categories = useItCatalog('assetCategory');
  const categoryName = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of categories.data?.items ?? []) map.set(item.id, localized(item.name, locale));
    return map;
  }, [categories.data, locale]);

  const branches = useItBranchOptions();
  const branchName = useMemo(() => {
    const map = new Map<string, string>();
    for (const branch of branches.data ?? []) map.set(branch.id, localized(branch.name, locale));
    return map;
  }, [branches.data, locale]);

  const selection = useTableSelection(rows.map((a) => a.id));
  const labels = useAssetLabels();

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ItAssetDto | null>(null);
  const [deleting, setDeleting] = useState<ItAssetDto | null>(null);
  const remove = useDeleteItAsset();
  // «نقل إلى فرع»: the ticked rows as they were when the dialog opened — a refetch underneath
  // (realtime, another tab) must not change the list the reader is looking at.
  const [moving, setMoving] = useState<ItAssetDto[] | null>(null);

  const confirmDelete = async (): Promise<void> => {
    if (deleting === null) return;
    try {
      await remove.mutateAsync(deleting.id);
      toast.success(t('it.assets.deleted'));
      setDeleting(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    }
  };

  // ── The register as a file: Excel and PDF, of everything the filters match ──────────────────
  const exportContext = { t, locale, categoryName, branchName };
  // Every asset the filters match, in the table's order — the table's own params, unpaged.
  const allRows = () => gatherRegister(params, api.listAssets);
  const exportSheet = async (): Promise<void> => {
    const all = await allRows();
    // A file is Latin for everyone, whoever makes it (`withLatinFigures`).
    withLatinFigures(() =>
      saveSheet({
        name: t('it.nav.assets'),
        serialHeader: t('it.export.serial'),
        header: assetRegisterHeader(t),
        rows: all.map((row) => assetRegisterLine(row, exportContext, '')),
      }),
    );
  };
  const exportPdf = (): Promise<boolean> =>
    printItRegister(async () => {
      const all = await allRows();
      return withLatinFigures(() => {
        const subtitle = assetRegisterSubtitle(t, {
          ...assetRegisterFilters({
            search,
            status,
            names,
            categoryIds,
            categoryName,
            branchId,
            branchName,
            holderId,
            holderLabel,
            holderKind,
            departmentId,
            departmentName: custodianFilters.departmentName,
            locationId,
            locationName: custodianFilters.locationName,
            // Built here, inside the file's Latin, not taken from the screen's own label.
            warranty: warrantyDays === null ? '' : warrantyWithin(t, locale, warrantyDays),
            rows: all,
          }),
          asOf: formatDate(new Date().toISOString(), locale),
        });
        return assetRegisterReport(all, exportContext, subtitle);
      });
    }, t('it.export.preparing'));

  const actionButton =
    'rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200';

  const columns: Column<ItAssetDto>[] = [
    {
      key: 'assetCode',
      header: t('it.assets.columns.code'),
      sortable: true,
      render: (a) => (
        <span className="font-mono text-xs" dir="ltr">
          {a.assetCode}
        </span>
      ),
    },
    { key: 'name', header: t('it.assets.columns.name'), sortable: true, render: (a) => a.name },
    {
      key: 'category',
      header: t('it.assets.columns.category'),
      render: (a) => categoryName.get(a.categoryId) ?? '—',
    },
    {
      key: 'serialNumber',
      header: t('it.assets.columns.serial'),
      render: (a) =>
        a.serialNumber === null ? (
          '—'
        ) : (
          <span className="font-mono text-xs" dir="ltr">
            {a.serialNumber}
          </span>
        ),
    },
    {
      key: 'branch',
      header: t('it.assets.columns.branch'),
      render: (a) => branchName.get(a.branchId) ?? '—',
    },
    {
      key: 'status',
      header: t('it.assets.columns.status'),
      sortable: true,
      render: (a) => <AssetStatusBadge status={a.status} />,
    },
    {
      // Right after the status that says it is out: who has it — their name, a link to everything
      // they hold, and their code under it, as the custody register shows a holder. An employee
      // HR cannot name is shown by the id the row carries, never by a guess. A department
      // (2026-11-19): «إدارة …» with its place under it, linking to everything held there.
      key: 'holder',
      header: t('it.custody.holder'),
      render: (a) => {
        if (a.holder === null) return '—';
        const facts = holderOfAsset(a.holder);
        if (facts.kind === 'department') {
          const link = holderLink(facts);
          const main = holderMain(facts, locale, t);
          return (
            <span
              className="flex flex-col leading-tight"
              data-holder-department={facts.departmentId}
            >
              {link === null ? (
                <span>{main}</span>
              ) : (
                <Link to={link} className="hover:underline">
                  {main}
                </Link>
              )}
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {locationText(facts, locale)}
              </span>
            </span>
          );
        }
        const holder = a.holder;
        return (
          <span className="flex flex-col leading-tight">
            <Link to={`/it/employees/${holder.employeeId}`} className="hover:underline">
              {holder.employeeName ?? (
                <span className="font-mono text-xs" dir="ltr">
                  {holder.employeeId}
                </span>
              )}
            </Link>
            {holder.employeeCode === null ? null : (
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400" dir="ltr">
                {holder.employeeCode}
              </span>
            )}
          </span>
        );
      },
    },
    {
      key: 'actions',
      header: t('it.assets.columns.actions'),
      align: 'end',
      render: (a) => (
        <span className="flex items-center justify-end gap-1">
          <button
            type="button"
            className={actionButton}
            aria-label={`${t('it.assets.view')} — ${a.assetCode}`}
            title={t('it.assets.view')}
            onClick={() => navigate(a.id)}
          >
            <EyeIcon className="h-4 w-4" />
          </button>
          {can('itAsset.edit') && a.status !== 'disposed' && (
            <button
              type="button"
              className={actionButton}
              aria-label={`${t('it.assets.edit')} — ${a.assetCode}`}
              title={t('it.assets.edit')}
              onClick={() => {
                setEditing(a);
                setFormOpen(true);
              }}
            >
              <EditIcon className="h-4 w-4" />
            </button>
          )}
          {/* FR-5: only a registered-in-error asset — still in stock, no history — is deletable. */}
          {can('itAsset.delete') && a.status === 'inStock' && (
            <button
              type="button"
              className={actionButton}
              aria-label={`${t('common.delete')} — ${a.assetCode}`}
              title={t('common.delete')}
              onClick={() => setDeleting(a)}
            >
              <TrashIcon className="h-4 w-4" />
            </button>
          )}
        </span>
      ),
    },
  ];

  return (
    <PageContainer fullHeight>
      {/* The board frame (`shared/ui/board-scroll.ts`; for IT «مش عايز كل الصفحة تعمل Scroll !! عايز
          فقط الجدول لكن الزراير والفلتر يبقوا ثابتين», 2026-11-17): on a computer the title and its
          buttons, the filters and the selection's bar keep their place, the pager keeps its place
          below, and only the table's rows scroll, under a head that stays. */}
      <div className={BOARD_FRAME}>
        <PageHeader
          title={t('it.nav.assets')}
          breadcrumbs={[{ label: t('it.module.title'), to: '/it' }, { label: t('it.nav.assets') }]}
          actions={
            <>
              {/* The files first, the form's action after them — for every reader of the list, as
                  the labels are (§4.2). Not offered when the list failed: the file would be short. */}
              {!isError && (
                <RegisterExportButtons name="it-assets" onExcel={exportSheet} onPdf={exportPdf} />
              )}
              <Can permission="itAsset.create">
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<UploadIcon className="h-4 w-4" />}
                  onClick={() => navigate('/it/assets/import')}
                  data-asset-import
                >
                  {t('it.assets.import.action')}
                </Button>
                <Button
                  size="sm"
                  leftIcon={<PlusIcon className="h-4 w-4" />}
                  onClick={() => {
                    setEditing(null);
                    setFormOpen(true);
                  }}
                >
                  {t('it.assets.create')}
                </Button>
              </Can>
            </>
          }
        />

        <FilterBar
          hasActiveFilters={hasActiveFilters}
          onClear={() => {
            setPickedHolder({ id: '', label: '' });
            patch({
              q: null,
              status: null,
              name: null,
              names: null,
              category: null,
              branch: null,
              holder: null,
              holderKind: null,
              department: null,
              location: null,
              warrantyEndsWithinDays: null,
            });
          }}
        >
          <SearchInput
            value={search}
            onChange={(value) => patch({ q: value || null })}
            placeholder={t('it.assets.searchPlaceholder')}
            aria-label={t('it.assets.searchPlaceholder')}
            className="w-64"
          />
          <Select
            aria-label={t('it.assets.columns.status')}
            value={status}
            onChange={(e) => patch({ status: e.target.value || null })}
            className="w-auto"
          >
            <option value="">{t('it.assets.allStatuses')}</option>
            {IT_ASSET_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`it.assets.status.${s}`)}
              </option>
            ))}
          </Select>
          {/* After the statuses: the categories, then — «فلتر الأسم يبقي بعد الفئات» — the names
              those categories hold, both taking several answers. */}
          <ItCatalogMultiSelect
            kind="assetCategory"
            label={t('it.assets.columns.category')}
            value={categoryIds}
            onChange={nameFilter.setCategories}
            fullWidth
            className="w-44"
          />
          <AssetNameFilter
            filter={nameFilter}
            label={t('it.assets.columns.name')}
            fullWidth
            className="w-64"
          />
          <Select
            aria-label={t('it.assets.columns.branch')}
            value={branchId}
            onChange={(e) => patch({ branch: e.target.value || null })}
            className="w-auto"
          >
            <option value="">{t('it.assets.allBranches')}</option>
            {(branches.data ?? []).map((branch) => (
              <option key={branch.id} value={branch.id}>
                {localized(branch.name, locale)}
              </option>
            ))}
          </Select>
          {/* A SEARCH: everybody HR has, leavers included — a leaver may still hold a laptop. */}
          <EmployeePicker
            includeExited
            value={holderId}
            valueLabel={holderLabel}
            ariaLabel={t('it.custody.filterHolder')}
            onChange={(id, label) => {
              setPickedHolder({ id, label });
              patch({ holder: id || null });
            }}
          />
          {/* «جهة الاستلام», «الإدارة», «الموقع» — department custody, each the open interval's. */}
          <Select
            aria-label={t('it.custody.department.receiverKind')}
            data-filter-holder-kind
            value={holderKind}
            onChange={(e) => patch({ holderKind: e.target.value || null })}
            className="w-auto"
          >
            <option value="">{t('it.custody.department.anyKind')}</option>
            <option value="employee">{t('it.custody.department.kind.employee')}</option>
            <option value="department">{t('it.custody.department.kind.department')}</option>
          </Select>
          <SearchableSelect
            value={departmentId}
            options={custodianFilters.departments}
            placeholder={t('it.custody.department.anyDepartment')}
            ariaLabel={t('it.custody.department.department')}
            testId="filter-department"
            onChange={(next) => patch({ department: next || null })}
          />
          <SearchableSelect
            value={locationId}
            options={custodianFilters.places}
            placeholder={t('it.custody.department.anyLocation')}
            ariaLabel={t('it.custody.department.location')}
            testId="filter-location"
            onChange={(next) => patch({ location: next || null })}
          />
          {/* The two windows the bar always offers, and a linked one beside them (the dashboard's
              is the `it.warrantyWarnDays` setting), so a narrowed register never reads «الكل». */}
          <Select
            aria-label={t('it.assets.warranty.label')}
            value={warrantyDays === null ? '' : String(warrantyDays)}
            onChange={(e) => patch({ warrantyEndsWithinDays: e.target.value || null })}
            className="w-auto"
          >
            <option value="">{t('it.assets.warranty.any')}</option>
            {warrantyWindowOptions(warrantyDays).map((days) => (
              <option key={days} value={String(days)}>
                {warrantyWithin(t, locale, days)}
              </option>
            ))}
          </Select>
        </FilterBar>

        {/* Labels ride `itAsset.view` by design (§4.2): a label shows nothing a viewer cannot see. */}
        <BulkActionBar count={selection.count} onClear={selection.clear}>
          <Button
            size="sm"
            leftIcon={<QrIcon className="h-4 w-4" />}
            loading={labels.isPrinting}
            onClick={() => void labels.print(selection.ids)}
          >
            {t('it.assets.printLabels')}
          </Button>
          <Can permission="itAsset.assign">
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<BuildingIcon className="h-4 w-4" />}
              data-bulk-move
              onClick={() => setMoving(rows.filter((a) => selection.selectedIds.has(a.id)))}
            >
              {t('it.assets.move.bulkAction', { n: formatNumber(selection.count, locale) })}
            </Button>
          </Can>
        </BulkActionBar>

        <div className={BOARD_TABLE_FILL_LOW}>
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(a) => a.id}
            loading={isLoading || nameFilter.settling}
            error={isError ? error : undefined}
            onRetry={() => void refetch()}
            sort={sort}
            onSortChange={changeSort}
            selection={selection}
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

      <AssetBranchMoveDialog
        open={moving !== null}
        onClose={() => setMoving(null)}
        assets={moving ?? []}
        onMoved={selection.clear}
      />
      <AssetFormDialog
        open={formOpen}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        asset={editing}
      />
      <Dialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={t('it.assets.deleteTitle')}
        description={deleting === null ? '' : `${deleting.assetCode} — ${deleting.name}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleting(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              loading={remove.isPending}
              onClick={() => void confirmDelete()}
            >
              {t('common.delete')}
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600 dark:text-slate-300">{t('it.assets.deleteBody')}</p>
      </Dialog>
    </PageContainer>
  );
};
