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
import { useMemo, useState } from 'react';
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
import { useProfessionalLicences } from '../api/security-queries';
import { LicenceEditDialog } from '../components/LicenceEditDialog';
import { HolderDetailsDialog } from '../components/HolderDetailsDialog';
import { LicenceStepDialog } from '../components/LicenceStepDialog';
import { useReaderNumeral } from '../../../shared/lib/figure-scope';
import { formatDate } from '../../../shared/lib/format';
import { useAppSelector } from '../../../store';

const REMEMBERED_FILTERS = ['q', 'status', 'kind', 'before', 'size', 'sort'] as const;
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
  const can = useCan();
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);
  const [stepping, setStepping] = useState<SecurityProfessionalLicenceDto | null>(null);
  const [editing, setEditing] = useState<SecurityProfessionalLicenceDto | null>(null);
  /** The holder whose details are open, as the licence row knows them. */
  const [holder, setHolder] = useState<{ employeeId: string; code: string } | null>(null);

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

  const licences = useProfessionalLicences({
    page,
    pageSize,
    // What lapses first — the renewal queue, as the weapon register opens.
    sortBy: 'expiresAt',
    sortDir: 'asc',
    ...(search.trim() === '' ? {} : { search: search.trim() }),
    ...(status === undefined ? {} : { status }),
    ...(kind === undefined ? {} : { kind }),
    ...(before === '' ? {} : { expiringBefore: before }),
  });

  const rows = licences.data?.items ?? [];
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
    next.delete('page');
    setSp(next, { replace: true });
  };

  const columns: Column<SecurityProfessionalLicenceDto>[] = [
    {
      key: 'holder',
      header: t('security.professionalLicences.columns.holder'),
      // The name OPENS the person: «عاوز اعرض ليهم كل حاجتهم مش اسم بس او كود بس» (owner,
      // 2026-12-28). A row whose holder HR cannot name is not a button — there is nobody to open.
      render: (row) =>
        row.employeeNameAr === null ? (
          <span className="block min-w-0 truncate">{DASH}</span>
        ) : (
          <button
            type="button"
            className="block min-w-0 truncate text-start underline decoration-dotted underline-offset-4 hover:text-brand-700 dark:hover:text-brand-300"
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
            {/* Written in the reader's language and digits, as every other register's dates are.
                It printed the stored `2027-01-31` for a while, which reads backwards in Arabic and
                is the one thing a clerk checking an expiry must not have to decode (owner,
                2026-12-28: «لما حد يجي يشوفها ع سيستم بتكون ملغبطه بس تاريخ نفسو صح»). */}
            <span className="tabular-nums" dir="ltr">
              {formatDate(row.expiresAt, locale)}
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
      align: 'end',
      render: (row) =>
        can('professionalLicence.edit') ? (
          <span className="flex items-center justify-end gap-1.5">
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
            columns={columns}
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
