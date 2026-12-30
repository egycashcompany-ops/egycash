// «حركة الزوار» — the visitor gate log (SEC-5, design §3.3, §5.4).
//
// A GATE SCREEN, not an office one. The person using it is standing at a door with somebody
// waiting, so the three things it has to do fast are: write a name down, see who is still inside,
// and let somebody out. Everything else — the serial, the Cairo day, the times, the branch — the
// server fills in, because a form that asked a guard for a running number would get a guess.
//
// «من بالداخل الآن» IS A FILTER, not a screen of its own (§3.3): the open rows. A tab rather than
// a second page, so the guard who has just logged somebody out watches the name leave the list.
//
// «رفع البطاقة» IS A TICK (§9 Q4). The guard takes the card and gives it back on the way out, so
// the column is a mark and the exit asks whether it was returned. No scan is stored anywhere —
// photographs of visitors' identity cards would be the largest personal-data exposure in the
// product, for a need a checkbox already meets.
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { type Locale, type SecurityVisitorVisitDto } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { useAppSelector } from '../../../store';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { Pagination } from '../../../shared/ui/Pagination';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { Checkbox, Field, Input, Select } from '../../../shared/ui/form';
import { toast } from '../../../shared/ui/toast/toast-store';
import { localized } from '../../../shared/lib/format';
import { securityDateTime } from '../lib/security-date';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import {
  useExitVisitorVisit,
  useOpenVisitorVisit,
  useSecurityBranchOptions,
  useSecurityDepartmentOptions,
  useVisitorVisits,
} from '../api/security-queries';

/** Remembered across visits; `page` is derived and never kept. */
const REMEMBERED_FILTERS = ['view', 'branch', 'dept', 'q', 'size'] as const;

const DEFAULT_PAGE_SIZE = 25;
const DASH = '—';

/** The three ways a guard reads this book. */
const VIEWS = ['inside', 'held', 'all'] as const;
type View = (typeof VIEWS)[number];

const isView = (value: string): value is View => (VIEWS as readonly string[]).includes(value);

export const SecurityVisitorsPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const raw = sp.get('view') ?? 'inside';
  const view: View = isView(raw) ? raw : 'inside';
  const search = sp.get('q') ?? '';
  const branchId = sp.get('branch') ?? '';
  const departmentId = sp.get('dept') ?? '';
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;

  const mayWrite = can('visitorVisit.create');
  const mayEdit = can('visitorVisit.edit');

  const [form, setForm] = useState({ visitorName: '', reason: '', cardHeld: false });

  const branches = useSecurityBranchOptions();
  const departments = useSecurityDepartmentOptions();
  const open = useOpenVisitorVisit();
  const exit = useExitVisitorVisit();

  const list = useVisitorVisits({
    page,
    pageSize,
    sortBy: 'enteredAt',
    sortDir: 'desc',
    ...(search === '' ? {} : { search }),
    ...(branchId === '' ? {} : { branchId }),
    ...(departmentId === '' ? {} : { departmentId }),
    // «من بالداخل الآن» and «البطاقات المحتجزة» are the same collection read two ways (§3.3).
    ...(view === 'inside' ? { inside: true } : {}),
    ...(view === 'held' ? { cardHeld: true } : {}),
  });

  const patch = (next: Record<string, string>): void => {
    const params = new URLSearchParams(sp);
    for (const [key, value] of Object.entries(next)) {
      if (value === '') params.delete(key);
      else params.set(key, value);
    }
    // Any filter change puts the reader back on the first page: page 4 of the new answer is a
    // different set of rows, and usually an empty one.
    // Back to the first page when a FILTER changes — but NOT when the caller is changing the page
    // itself. Deleting it unconditionally set «التالي»'s page number and threw it away in the same
    // call, so the button did nothing at all (owner, 2026-12-30).
    if (!('page' in next)) params.delete('page');
    setSp(params, { replace: true });
  };

  const write = async (): Promise<void> => {
    if (form.visitorName.trim() === '') return;
    try {
      await open.mutateAsync({
        visitorName: form.visitorName.trim(),
        cardHeld: form.cardHeld,
        ...(form.reason.trim() === '' ? {} : { reason: form.reason.trim() }),
        ...(branchId === '' ? {} : { branchId }),
        ...(departmentId === '' ? {} : { departmentId }),
      });
      setForm({ visitorName: '', reason: '', cardHeld: false });
      toast.success(t('security.visitors.logged'));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('common.error'));
    }
  };

  const letOut = async (row: SecurityVisitorVisitDto, cardReturned: boolean): Promise<void> => {
    try {
      await exit.mutateAsync({
        id: row.id,
        body: { version: row.version, cardHeld: !cardReturned },
      });
      toast.success(t('security.visitors.exited'));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('common.error'));
    }
  };

  const rows = list.data?.items ?? [];

  const columns: Column<SecurityVisitorVisitDto>[] = [
    {
      key: 'serial',
      header: t('security.visitors.serial'),
      render: (row) => <span className="tabular-nums">{row.serial}</span>,
    },
    {
      key: 'visitorName',
      header: t('security.visitors.visitor'),
      render: (row) => row.visitorName,
    },
    {
      key: 'enteredAt',
      header: t('security.visitors.enteredAt'),
      render: (row) => <span className="tabular-nums">{securityDateTime(row.enteredAt)}</span>,
    },
    {
      key: 'exitedAt',
      header: t('security.visitors.exitedAt'),
      render: (row) =>
        row.exitedAt === null ? (
          <span className="font-medium text-emerald-700 dark:text-emerald-400">
            {t('security.visitors.inside')}
          </span>
        ) : (
          <span className="tabular-nums">{securityDateTime(row.exitedAt)}</span>
        ),
    },
    {
      key: 'reason',
      header: t('security.visitors.reason'),
      // Free text a guard typed, so it wraps where every other cell on this row does not.
      className: 'whitespace-normal',
      render: (row) => row.reason ?? DASH,
    },
    {
      key: 'departmentName',
      header: t('security.visitors.department'),
      render: (row) => row.departmentName ?? DASH,
    },
    {
      key: 'cardHeld',
      header: t('security.visitors.cardHeld'),
      align: 'center',
      render: (row) =>
        row.cardHeld ? (
          <span role="img" aria-label={t('security.visitors.cardHeld')} data-card-held={row.id}>
            ●
          </span>
        ) : (
          <span className="text-slate-300 dark:text-slate-600">○</span>
        ),
    },
    {
      key: 'guardName',
      header: t('security.visitors.guard'),
      render: (row) => row.guardName ?? DASH,
    },
    {
      key: 'guardCode',
      header: t('security.visitors.guardCode'),
      render: (row) =>
        row.guardCode === null ? (
          DASH
        ) : (
          <span className="font-mono text-xs" dir="ltr">
            {row.guardCode}
          </span>
        ),
    },
    {
      key: 'actions',
      header: t('common.actions'),
      align: 'end',
      render: (row) =>
        row.exitedAt === null && mayEdit ? (
          <span className="flex items-center justify-end gap-1">
            <button
              type="button"
              data-let-out={row.id}
              disabled={exit.isPending}
              className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-800"
              onClick={() => void letOut(row, true)}
            >
              {row.cardHeld ? t('security.visitors.outWithCard') : t('security.visitors.out')}
            </button>
          </span>
        ) : (
          DASH
        ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader title={t('security.visitors.title')} />

      {mayWrite && (
        <section
          className="rounded-lg border border-slate-200 p-3 dark:border-slate-700"
          data-log-visitor
        >
          <h2 className="mb-2 text-sm font-semibold">{t('security.visitors.logOne')}</h2>
          <div className="grid gap-2 sm:grid-cols-4">
            <Field label={t('security.visitors.visitor')}>
              <Input
                data-visitor-name
                value={form.visitorName}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, visitorName: event.target.value }))
                }
              />
            </Field>
            <Field label={t('security.visitors.reason')}>
              <Input
                data-visitor-reason
                value={form.reason}
                onChange={(event) => setForm((prev) => ({ ...prev, reason: event.target.value }))}
              />
            </Field>
            <div className="flex items-end">
              <Checkbox
                label={t('security.visitors.cardHeld')}
                checked={form.cardHeld}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, cardHeld: event.target.checked }))
                }
              />
            </div>
            <div className="flex items-end">
              <button
                type="button"
                data-log-in
                disabled={open.isPending || form.visitorName.trim() === ''}
                className="rounded bg-brand-600 px-3 py-1.5 text-sm text-white hover:bg-brand-700 disabled:opacity-50"
                onClick={() => void write()}
              >
                {t('security.visitors.logIn')}
              </button>
            </div>
          </div>
          {/* The branch and the department come from the filters above, so a guard on one gate
              sets them once and every row they write that night lands in the right book. */}
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            {t('security.visitors.filtersApply')}
          </p>
        </section>
      )}

      <FilterBar>
        <Select
          data-view
          value={view}
          onChange={(event) => patch({ view: event.target.value })}
          aria-label={t('security.visitors.view')}
        >
          <option value="inside">{t('security.visitors.viewInside')}</option>
          <option value="held">{t('security.visitors.viewHeld')}</option>
          <option value="all">{t('security.visitors.viewAll')}</option>
        </Select>
        <SearchInput value={search} onChange={(value) => patch({ q: value })} />
        <Select
          value={branchId}
          onChange={(event) => patch({ branch: event.target.value })}
          aria-label={t('security.visitors.branch')}
        >
          <option value="">{t('security.visitors.allBranches')}</option>
          {(branches.data ?? []).map((option) => (
            <option key={option.id} value={option.id}>
              {localized(option.name, locale)}
            </option>
          ))}
        </Select>
        <Select
          value={departmentId}
          onChange={(event) => patch({ dept: event.target.value })}
          aria-label={t('security.visitors.department')}
        >
          <option value="">{t('security.visitors.allDepartments')}</option>
          {(departments.data ?? []).map((option) => (
            <option key={option.id} value={option.id}>
              {localized(option.name, locale)}
            </option>
          ))}
        </Select>
      </FilterBar>

      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(row) => row.id}
        loading={list.isLoading}
        error={list.error}
        empty={t('security.visitors.none')}
        /* Every cell on one line, each column as wide as what it holds — «كل حاجه تاخد
           مساحتها», 2026-12-13. The columns that hold a sentence say so for themselves. */
        nowrap
      />
      <Pagination
        meta={list.data?.meta ?? { page, pageSize, totalItems: 0, totalPages: 1 }}
        onPageChange={(next) => patch({ page: String(next) })}
        onPageSizeChange={(next) => patch({ size: String(next) })}
      />
    </PageContainer>
  );
};
