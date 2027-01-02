// «المواقف الأمنية» — the security incident log (SEC-5b, design §3.5, §9 Q2).
//
// THE SCREEN THAT EXISTS BECAUSE A REPORT HAD NO SOURCE. The owner's report list named «إجمالى عدد
// المواقف الأمنية» and nothing could answer it; §9 Q2 settled what the words meant — a security
// INCIDENT, not a guard post — and this is where they are recorded.
//
// IT OPENS ON WHAT IS NOT SETTLED, because that is the only thing anybody can act on. A closed
// incident is history; an open one is somebody's job, and «تحت المراجعة» is how a supervisor tells
// «nobody has picked this up» from «somebody is on it».
//
// THE DATE IS WHEN IT HAPPENED, not when it was typed. A break-in at three in the morning written
// up at nine belongs to the night it happened — the period count reads that date, so a form that
// only recorded the filing time would answer the owner's report wrongly every time somebody was
// late with the paperwork.
//
// FILING AND CLOSING ARE DIFFERENT KEYS. A guard on a gate files; a supervisor closes, with a
// resolution the server insists on. The buttons follow the grants, so nobody is offered a step
// they would be refused.
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  SECURITY_INCIDENT_KINDS,
  SECURITY_INCIDENT_STATUSES,
  mayMoveIncidentTo,
  type Locale,
  type SecurityIncidentDto,
  type SecurityIncidentKind,
  type SecurityIncidentStatus,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { useAppSelector } from '../../../store';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { Pagination } from '../../../shared/ui/Pagination';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { Field, Input, Select, Textarea } from '../../../shared/ui/form';
import { toast } from '../../../shared/ui/toast/toast-store';
import { localized } from '../../../shared/lib/format';
import { securityDateTime } from '../lib/security-date';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import {
  useMoveSecurityIncident,
  useOpenSecurityIncident,
  useSecurityBranchOptions,
  useSecurityIncidents,
} from '../api/security-queries';

const REMEMBERED_FILTERS = ['status', 'kind', 'branch', 'q', 'from', 'to', 'size'] as const;

const DEFAULT_PAGE_SIZE = 25;
const DASH = '—';

/** `other` needs a sentence — the server refuses a bare one, and this is where the hint lives. */
const OTHER_MIN = 10;

export const SecurityIncidentsPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const search = sp.get('q') ?? '';
  const status = sp.get('status') ?? '';
  const kind = sp.get('kind') ?? '';
  const branchId = sp.get('branch') ?? '';
  const from = sp.get('from') ?? '';
  const to = sp.get('to') ?? '';
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;

  const mayFile = can('securityIncident.create');
  const mayEdit = can('securityIncident.edit');

  const [form, setForm] = useState<{ kind: SecurityIncidentKind; description: string }>({
    kind: 'theft',
    description: '',
  });
  /** The incident being closed, and the resolution the server insists on. */
  const [closing, setClosing] = useState<{ id: string; version: number; text: string } | null>(
    null,
  );

  const branches = useSecurityBranchOptions();
  const file = useOpenSecurityIncident();
  const move = useMoveSecurityIncident();

  const list = useSecurityIncidents({
    page,
    pageSize,
    sortBy: 'occurredAt',
    sortDir: 'desc',
    ...(search === '' ? {} : { search }),
    ...(branchId === '' ? {} : { branchId }),
    ...(kind === '' ? {} : { kind: kind as SecurityIncidentKind }),
    ...(status === '' ? {} : { status: status as SecurityIncidentStatus }),
    ...(from === '' ? {} : { from }),
    ...(to === '' ? {} : { to }),
  });

  const patch = (next: Record<string, string>): void => {
    const params = new URLSearchParams(sp);
    for (const [key, value] of Object.entries(next)) {
      if (value === '') params.delete(key);
      else params.set(key, value);
    }
    // Back to the first page when a FILTER changes — but NOT when the caller is changing the page
    // itself. Deleting it unconditionally set «التالي»'s page number and threw it away in the same
    // call, so the button did nothing at all (owner, 2026-12-30).
    if (!('page' in next)) params.delete('page');
    setSp(params, { replace: true });
  };

  const tooShort = form.kind === 'other' && form.description.trim().length < OTHER_MIN;

  const submit = async (): Promise<void> => {
    if (form.description.trim() === '' || tooShort) return;
    try {
      await file.mutateAsync({
        kind: form.kind,
        description: form.description.trim(),
        ...(branchId === '' ? {} : { branchId }),
      });
      setForm({ kind: 'theft', description: '' });
      toast.success(t('security.incidents.filed'));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('common.error'));
    }
  };

  const step = async (
    row: SecurityIncidentDto,
    next: SecurityIncidentStatus,
    resolution?: string,
  ): Promise<void> => {
    try {
      await move.mutateAsync({
        id: row.id,
        body: {
          status: next,
          version: row.version,
          ...(resolution === undefined ? {} : { resolution }),
        },
      });
      setClosing(null);
      toast.success(t('security.incidents.moved'));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('common.error'));
    }
  };

  const rows = list.data?.items ?? [];

  const columns: Column<SecurityIncidentDto>[] = [
    {
      key: 'serial',
      header: t('security.incidents.serial'),
      render: (row) => <span className="tabular-nums">{row.serial}</span>,
    },
    {
      key: 'occurredAt',
      header: t('security.incidents.occurredAt'),
      render: (row) => <span className="tabular-nums">{securityDateTime(row.occurredAt)}</span>,
    },
    {
      key: 'kind',
      header: t('security.incidents.kind'),
      render: (row) => t(`security.incidents.kind.${row.kind}`),
    },
    {
      key: 'description',
      header: t('security.incidents.description'),
      render: (row) => <span className="whitespace-pre-wrap">{row.description}</span>,
    },
    {
      key: 'status',
      header: t('security.incidents.status'),
      render: (row) => (
        <span
          data-incident-status={row.id}
          className={
            row.status === 'closed'
              ? 'text-slate-500 dark:text-slate-400'
              : row.status === 'open'
                ? 'font-medium text-amber-700 dark:text-amber-400'
                : 'font-medium text-brand-700 dark:text-brand-300'
          }
        >
          {t(`security.incidents.status.${row.status}`)}
        </span>
      ),
    },
    {
      key: 'resolution',
      header: t('security.incidents.resolution'),
      // A sentence, so it wraps where every other cell on this row does not.
      className: 'whitespace-normal',
      render: (row) => row.resolution ?? DASH,
    },
    {
      key: 'branchName',
      header: t('security.incidents.branch'),
      render: (row) => row.branchName ?? DASH,
    },
    {
      key: 'reportedByName',
      header: t('security.incidents.reportedBy'),
      render: (row) => row.reportedByName ?? DASH,
    },
    {
      key: 'reportedByCode',
      header: t('security.incidents.reportedByCode'),
      render: (row) =>
        row.reportedByCode === null ? (
          DASH
        ) : (
          <span className="font-mono text-xs" dir="ltr">
            {row.reportedByCode}
          </span>
        ),
    },
    {
      key: 'actions',
      header: t('common.actions'),
      align: 'end',
      render: (row) =>
        !mayEdit ? (
          DASH
        ) : (
          <span className="flex items-center justify-end gap-1">
            {/* Only the steps the transition map allows — the same rule the server checks, so
                nobody is offered a move that would come back 422. */}
            {mayMoveIncidentTo(row.status, 'underReview') && (
              <button
                type="button"
                data-review={row.id}
                className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50 dark:border-slate-600 dark:hover:bg-slate-800"
                onClick={() => void step(row, 'underReview')}
              >
                {t('security.incidents.review')}
              </button>
            )}
            {mayMoveIncidentTo(row.status, 'closed') && (
              <button
                type="button"
                data-close={row.id}
                className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50 dark:border-slate-600 dark:hover:bg-slate-800"
                onClick={() => setClosing({ id: row.id, version: row.version, text: '' })}
              >
                {t('security.incidents.close')}
              </button>
            )}
          </span>
        ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader title={t('security.incidents.title')} />

      {mayFile && (
        <section
          className="rounded-lg border border-slate-200 p-3 dark:border-slate-700"
          data-file-incident
        >
          <h2 className="mb-2 text-sm font-semibold">{t('security.incidents.fileOne')}</h2>
          <div className="grid gap-2 sm:grid-cols-4">
            <Field label={t('security.incidents.kind')}>
              <Select
                data-incident-kind
                value={form.kind}
                onChange={(event) =>
                  setForm((prev) => ({
                    ...prev,
                    kind: event.target.value as SecurityIncidentKind,
                  }))
                }
              >
                {SECURITY_INCIDENT_KINDS.map((value) => (
                  <option key={value} value={value}>
                    {t(`security.incidents.kind.${value}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="sm:col-span-2">
              <Field
                label={t('security.incidents.description')}
                hint={form.kind === 'other' ? t('security.incidents.otherHint') : undefined}
                error={tooShort ? t('security.incidents.otherHint') : undefined}
              >
                <Textarea
                  data-incident-description
                  rows={2}
                  value={form.description}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, description: event.target.value }))
                  }
                />
              </Field>
            </div>
            <div className="flex items-end">
              <button
                type="button"
                data-file-now
                disabled={file.isPending || form.description.trim() === '' || tooShort}
                className="rounded bg-brand-600 px-3 py-1.5 text-sm text-white hover:bg-brand-700 disabled:opacity-50"
                onClick={() => void submit()}
              >
                {t('security.incidents.file')}
              </button>
            </div>
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            {t('security.incidents.occurredNow')}
          </p>
        </section>
      )}

      {/* Closing needs a resolution — «how it ended» is what makes a closed incident readable a
          year later, and the server refuses a close without one. */}
      {closing !== null && (
        <section
          className="rounded-lg border border-brand-300 p-3 dark:border-brand-800"
          data-closing-panel
        >
          <Field label={t('security.incidents.resolution')}>
            <Textarea
              data-resolution
              rows={2}
              value={closing.text}
              onChange={(event) => setClosing({ ...closing, text: event.target.value })}
            />
          </Field>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              data-confirm-close
              disabled={closing.text.trim() === '' || move.isPending}
              className="rounded bg-brand-600 px-3 py-1.5 text-sm text-white hover:bg-brand-700 disabled:opacity-50"
              onClick={() => {
                const row = rows.find((candidate) => candidate.id === closing.id);
                if (row !== undefined) void step(row, 'closed', closing.text.trim());
              }}
            >
              {t('security.incidents.confirmClose')}
            </button>
            <button
              type="button"
              className="rounded border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50 dark:border-slate-600 dark:hover:bg-slate-800"
              onClick={() => setClosing(null)}
            >
              {t('common.cancel')}
            </button>
          </div>
        </section>
      )}

      <FilterBar>
        <Select
          data-status-filter
          value={status}
          onChange={(event) => patch({ status: event.target.value })}
          aria-label={t('security.incidents.status')}
        >
          <option value="">{t('security.incidents.allStatuses')}</option>
          {SECURITY_INCIDENT_STATUSES.map((value) => (
            <option key={value} value={value}>
              {t(`security.incidents.status.${value}`)}
            </option>
          ))}
        </Select>
        <Select
          value={kind}
          onChange={(event) => patch({ kind: event.target.value })}
          aria-label={t('security.incidents.kind')}
        >
          <option value="">{t('security.incidents.allKinds')}</option>
          {SECURITY_INCIDENT_KINDS.map((value) => (
            <option key={value} value={value}>
              {t(`security.incidents.kind.${value}`)}
            </option>
          ))}
        </Select>
        <SearchInput value={search} onChange={(value) => patch({ q: value })} />
        <Field label={t('security.incidents.from')}>
          <Input
            type="date"
            value={from}
            onChange={(event) => patch({ from: event.target.value })}
          />
        </Field>
        <Field label={t('security.incidents.to')}>
          <Input type="date" value={to} onChange={(event) => patch({ to: event.target.value })} />
        </Field>
        <Select
          value={branchId}
          onChange={(event) => patch({ branch: event.target.value })}
          aria-label={t('security.incidents.branch')}
        >
          <option value="">{t('security.incidents.allBranches')}</option>
          {(branches.data ?? []).map((option) => (
            <option key={option.id} value={option.id}>
              {localized(option.name, locale)}
            </option>
          ))}
        </Select>
      </FilterBar>

      {/* The period count — the seventh report's number, read off the rows this filter returns. */}
      <p className="text-sm text-slate-500 dark:text-slate-400" data-incident-count>
        {t('security.incidents.total', { count: list.data?.meta.totalItems ?? 0 })}
      </p>

      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(row) => row.id}
        loading={list.isLoading}
        error={list.error}
        empty={t('security.incidents.none')}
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
