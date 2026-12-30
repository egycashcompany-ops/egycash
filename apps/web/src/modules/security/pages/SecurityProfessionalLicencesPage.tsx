// «رخص مزاولة المهنة» — the professional-licence register (SEC-2, design §3.1/§5.2).
//
// THE PAGE ANSWERS ONE QUESTION: «فين رخصة فلان؟». So the stage is the column a reader looks at
// first, and the toolbar counts the cycles sitting at each one — a licence stuck at «مقدَّمة للقسم»
// for two months is the thing this register exists to make visible.
//
// THE RENEWAL QUEUE IS THE DEFAULT ORDER, as the weapon register's is: what lapses first, because
// that is the other question the department asks. «منتهية» is a badge computed from the date rather
// than a stored status (§9 Q3), so it is never stale.
//
// Two acts, two dialogs: «نقل» moves the licence one step along its chain, and «تعديل» records what
// the station said — the dates, which licence was issued, where it was filed. They are separate
// because only one of them has a rule about what may follow what.
import { lazy, Suspense, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  PROFESSIONAL_LICENCE_KINDS,
  PROFESSIONAL_LICENCE_STATUSES,
  type Locale,
  type ProfessionalLicenceKind,
  type ProfessionalLicenceStatus,
  type SecurityProfessionalLicenceDto,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { localized } from '../../../shared/lib/format';
import { useCan } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { Pagination } from '../../../shared/ui/Pagination';
import { BOARD_FRAME, BOARD_TABLE_FILL_LOW } from '../../../shared/ui/board-scroll';
import { Badge } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { Input, Select } from '../../../shared/ui/form';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { useProfessionalLicences, useSecurityBranchOptions } from '../api/security-queries';
import { LicenceEditDialog } from '../components/LicenceEditDialog';
import { HolderDetailsDialog } from '../components/HolderDetailsDialog';
import { LicenceStepDialog } from '../components/LicenceStepDialog';
import { useReaderNumeral } from '../../../shared/lib/figure-scope';
import { evenGaps } from '../lib/register-columns';
import { securityDate } from '../lib/security-date';
import { UploadIcon } from '../../../shared/ui/icons';

// Loaded on the click — see the weapon register's copy of this: the dialog is opened twice a year
// and the table every day.
const LicenceImportDialog = lazy(() =>
  import('../components/LicenceImportDialog').then((m) => ({ default: m.LicenceImportDialog })),
);

const REMEMBERED_FILTERS = ['q', 'status', 'kind', 'branch', 'before', 'size', 'sort'] as const;
const DEFAULT_PAGE_SIZE = 25;
const DASH = '—';

/** The stage's colour — what a reader takes in before any word. */
const STATUS_TONE: Record<
  ProfessionalLicenceStatus,
  'neutral' | 'info' | 'warning' | 'success' | 'danger'
> = {
  notStarted: 'neutral',
  documentsGenerated: 'info',
  filedWithStation: 'info',
  underCriminalCheck: 'warning',
  issued: 'success',
  rejected: 'danger',
};

export const SecurityProfessionalLicencesPage = (): JSX.Element => {
  const t = useT();
  const numeral = useReaderNumeral();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const branches = useSecurityBranchOptions();
  const can = useCan();
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);
  const [stepping, setStepping] = useState<SecurityProfessionalLicenceDto | null>(null);
  const [editing, setEditing] = useState<SecurityProfessionalLicenceDto | null>(null);
  /** The holder whose details are open, as the licence row knows them. */
  const [holder, setHolder] = useState<{ employeeId: string; code: string } | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const page = Number(sp.get('page') ?? '1');
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE));
  const search = sp.get('q') ?? '';
  const statusParam = sp.get('status');
  const status = (PROFESSIONAL_LICENCE_STATUSES as readonly string[]).includes(statusParam ?? '')
    ? (statusParam as ProfessionalLicenceStatus)
    : undefined;
  const kindParam = sp.get('kind');
  const kind = (PROFESSIONAL_LICENCE_KINDS as readonly string[]).includes(kindParam ?? '')
    ? (kindParam as ProfessionalLicenceKind)
    : undefined;
  const before = sp.get('before') ?? '';
  // The register is read branch by branch — «رخص مزاولة المهنة» holds 877 rows across seven of them,
  // and the weapon register next door has been filtered this way since it shipped. Everything behind
  // it already existed: `branchId` is in the query schema, the repository and the web's own params
  // type. Only the control was missing (owner, 2026-12-30).
  const branchId = sp.get('branch') ?? '';

  const licences = useProfessionalLicences({
    page,
    pageSize,
    // What lapses first — the renewal queue, as the weapon register opens.
    sortBy: 'expiresAt',
    sortDir: 'asc',
    ...(search.trim() === '' ? {} : { search: search.trim() }),
    ...(status === undefined ? {} : { status }),
    ...(kind === undefined ? {} : { kind }),
    ...(branchId === '' ? {} : { branchId }),
    ...(before === '' ? {} : { expiringBefore: before }),
  });

  const rows = licences.data?.items ?? [];
  const branchName = useMemo(
    () => new Map((branches.data ?? []).map((one) => [one.id, localized(one.name, locale)])),
    [branches.data, locale],
  );
  /** How many of the rows ON THIS PAGE sit at each stage — a reader's sense of the queue. */
  const atStage = useMemo(() => {
    const counts = new Map<ProfessionalLicenceStatus, number>();
    for (const row of rows) counts.set(row.status, (counts.get(row.status) ?? 0) + 1);
    return counts;
  }, [rows]);

  const patch = (updates: Record<string, string | null>): void => {
    const next = new URLSearchParams(sp);
    for (const [name, value] of Object.entries(updates)) {
      if (value === null || value === '') next.delete(name);
      else next.set(name, value);
    }
    // Back to the first page when a FILTER changes — but NOT when the caller is changing the page
    // itself. Deleting it unconditionally set «التالي»'s page number and threw it away in the same
    // call, so the button did nothing at all (owner, 2026-12-30).
    if (!('page' in updates)) next.delete('page');
    setSp(next, { replace: true });
  };

  const columns: Column<SecurityProfessionalLicenceDto>[] = [
    {
      key: 'holder',
      header: t('security.professionalLicences.columns.holder'),
      // The name OPENS the person: «عاوز اعرض ليهم كل حاجتهم مش اسم بس او كود بس» (owner,
      // 2026-12-28). A row whose holder HR cannot name is not a button — there is nobody to open.
      //
      // THE NAME IS NEVER CLIPPED. It used to carry `min-w-0 truncate`, which lets the browser
      // shrink this column and end a three-word name in «…» — the one thing the owner ruled out
      // when he asked for these columns: «لا خلي الكلمه مفروده عادي متتضغطش العمود لا خليها تاخد
      // مساحتها» (2026-12-13). The column takes the width the name needs and the board scrolls.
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
      // Its own column IMMEDIATELY after the name, as in every security register («خليه عمود
      // لوحده بعد الاسم في كل الجداول», 2026-12-13) — it used to sit UNDER the name in grey,
      // which is a caption rather than a field a reader can sort or scan.
      key: 'holderCode',
      header: t('security.professionalLicences.columns.holderCode'),
      render: (row) => (
        <span className="font-mono text-xs" dir="ltr">
          {row.employeeCode}
        </span>
      ),
    },
    {
      // The licence's OWN number, after the person's — the sheet's order, and the order a reader
      // checks a row in: who, then which licence of theirs this is.
      key: 'licenceNumber',
      header: t('security.professionalLicences.columns.licenceNumber'),
      render: (row) =>
        row.licenceNumber === null ? (
          DASH
        ) : (
          <span className="font-mono text-xs" dir="ltr">
            {row.licenceNumber}
          </span>
        ),
    },
    {
      key: 'status',
      header: t('security.professionalLicences.columns.status'),
      render: (row) => (
        <Badge tone={STATUS_TONE[row.status]} size="sm">
          {t(`security.professionalLicences.status.${row.status}`)}
        </Badge>
      ),
    },
    {
      key: 'kind',
      header: t('security.professionalLicences.columns.kind'),
      render: (row) =>
        row.kind === null ? (
          <span className="text-slate-300 dark:text-slate-600">{DASH}</span>
        ) : (
          t(`security.professionalLicences.kind.${row.kind}`)
        ),
    },
    {
      key: 'expiresAt',
      header: t('security.professionalLicences.columns.expiresAt'),
      render: (row) =>
        row.expiresAt === null ? (
          <span className="text-slate-300 dark:text-slate-600">{DASH}</span>
        ) : (
          <span className="flex items-center gap-1.5">
            {/* `31/01/2027` — see `lib/security-date.ts` for why this is not the shared
                `formatDate`, which renders «312027/01/» in this very cell. */}
            <span className="tabular-nums" dir="ltr">
              {securityDate(row.expiresAt)}
            </span>
            {/* Computed from the date, never stored — so it cannot be stale (§9 Q3). */}
            {row.expired && (
              <Badge tone="danger" size="sm">
                {t('security.professionalLicences.expired')}
              </Badge>
            )}
          </span>
        ),
    },
    {
      key: 'branch',
      header: t('security.professionalLicences.columns.branch'),
      // Named from the branch list rather than the row: the DTO carries the id, and resolving it
      // here is what the weapon register already does — no second field on the wire for a name the
      // page is holding anyway.
      render: (row) => (row.branchId === null ? DASH : (branchName.get(row.branchId) ?? DASH)),
    },
    {
      key: 'policeStation',
      header: t('security.professionalLicences.columns.policeStation'),
      render: (row) => row.policeStation ?? <span className="text-slate-300">{DASH}</span>,
    },
    {
      key: 'documents',
      header: t('security.professionalLicences.columns.documents'),
      align: 'center',
      render: (row) => <span className="tabular-nums">{numeral(row.documents.length)}</span>,
    },
    {
      key: 'actions',
      header: '',
      // The buttons sit at the far edge of the row, which is where they have always been and
      // where the owner wants them: «دول لا فالشمال خالص زي مكانو» (2026-12-28).
      align: 'end',
      render: (row) =>
        can('professionalLicence.edit') ? (
          // `gap-3`, not `gap-1.5`: two buttons a hair apart read as one tangled control —
          // «زرار التعديل و حذف قريب اوي كدا … و متشابك» (the owner, same day).
          <span className="flex items-center justify-end gap-3">
            <Button variant="secondary" size="sm" onClick={() => setStepping(row)}>
              {t('security.professionalLicences.move')}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setEditing(row)}>
              {t('common.edit')}
            </Button>
          </span>
        ) : null,
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title={t('security.professionalLicences.title')}
        actions={
          // Its own key, not `professionalLicence.edit`: one upload rewrites the register across
          // every branch at once, which is not the same authority as correcting one row.
          can('professionalLicence.import') ? (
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
        toolbar={
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            {PROFESSIONAL_LICENCE_STATUSES.map((one) => (
              <span key={one} className="flex items-center gap-1">
                <Badge tone={STATUS_TONE[one]} size="sm">
                  {t(`security.professionalLicences.status.${one}`)}
                </Badge>
                <span className="tabular-nums text-slate-500">
                  {numeral(atStage.get(one) ?? 0)}
                </span>
              </span>
            ))}
          </div>
        }
      />

      <div className={BOARD_FRAME} data-professional-licences-page="true">
        <FilterBar>
          <SearchInput
            value={search}
            onChange={(next) => patch({ q: next })}
            placeholder={t('security.professionalLicences.searchHint')}
          />
          <Select
            value={status ?? ''}
            aria-label={t('security.professionalLicences.columns.status')}
            onChange={(e) => patch({ status: e.target.value })}
          >
            <option value="">{t('security.professionalLicences.allStatuses')}</option>
            {PROFESSIONAL_LICENCE_STATUSES.map((one) => (
              <option key={one} value={one}>
                {t(`security.professionalLicences.status.${one}`)}
              </option>
            ))}
          </Select>
          <Select
            value={kind ?? ''}
            aria-label={t('security.professionalLicences.columns.kind')}
            onChange={(e) => patch({ kind: e.target.value })}
          >
            <option value="">{t('security.professionalLicences.allKinds')}</option>
            {PROFESSIONAL_LICENCE_KINDS.map((one) => (
              <option key={one} value={one}>
                {t(`security.professionalLicences.kind.${one}`)}
              </option>
            ))}
          </Select>
          <Select
            aria-label={t('security.professionalLicences.columns.branch')}
            value={branchId}
            onChange={(e) => patch({ branch: e.target.value })}
            className="w-auto"
          >
            <option value="">{t('security.professionalLicences.allBranches')}</option>
            {(branches.data ?? []).map((branch) => (
              <option key={branch.id} value={branch.id}>
                {localized(branch.name, locale)}
              </option>
            ))}
          </Select>
          <Input
            type="date"
            value={before}
            dir="ltr"
            aria-label={t('security.professionalLicences.expiringBefore')}
            onChange={(e) => patch({ before: e.target.value })}
          />
        </FilterBar>

        <div className={BOARD_TABLE_FILL_LOW}>
          <DataTable
            /* The last column takes the width the others did not need, so the gap between every
               pair of columns is the same one — «اظبط المسافات», 2026-12-28. */
            columns={evenGaps(columns)}
            rows={rows}
            rowKey={(row) => row.id}
            loading={licences.isLoading}
            error={licences.error}
            empty={t('security.professionalLicences.empty')}
            /* Every cell on one line, each column as wide as what it holds — «كل حاجه تاخد
               مساحتها», 2026-12-13. The columns that hold a sentence say so for themselves. */
            nowrap
          />
        </div>

        {licences.data !== undefined && (
          <Pagination
            meta={licences.data.meta}
            onPageChange={(next) => patch({ page: String(next) })}
            onPageSizeChange={(next) => patch({ size: String(next) })}
          />
        )}
      </div>

      <HolderDetailsDialog
        open={holder !== null}
        onClose={() => setHolder(null)}
        employeeId={holder?.employeeId ?? null}
        fallbackCode={holder?.code}
      />

      {importOpen && (
        <Suspense fallback={null}>
          <LicenceImportDialog
            register="practice"
            open
            onClose={() => setImportOpen(false)}
            // An applied import writes rows this page is showing, and the stage counts in the
            // header with them.
            onApplied={() => void licences.refetch()}
          />
        </Suspense>
      )}

      <LicenceStepDialog
        open={stepping !== null}
        onClose={() => setStepping(null)}
        licence={stepping}
      />
      <LicenceEditDialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        licence={editing}
      />
    </PageContainer>
  );
};
