// «الحسابات والبصمة» — the employees' logins, which were activated, and who punched on a day.
//
// The owner, 2026-12-24: «عايز شاشة للـ HR تظهر فيها مين عمل حساب ولسه مفعلش ومين عمل وفعل وكام واحد
// بصم وكام واحد مبصمش / وبيانات الحسابات دي بدون أى Action عليهم». So nothing on this page writes:
// no row opens an account, and there is no button on one. What to do about an account is on
// «المستخدمون», for those who hold its permissions.
//
// The figures are the server's, over everybody the branch and the search match. Four of the five
// are also views of the list; the two pairs are separate questions, so one of each can be on
// together («مُفعّلة» and «لم يبصموا»).
import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  cairoYmd,
  EmployeeAccountPunchSchema,
  EmployeeAccountSortSchema,
  EmployeeAccountStateSchema,
  type EmployeeAccountRowDto,
  type EmployeeAccountsDto,
  type Locale,
  type OwnPunchSource,
} from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { PageContainer, PageHeader } from '../../../../../platform/layout/PageContainer';
import {
  DataTable,
  EmptyState,
  Input,
  ListView,
  Pagination,
  SearchInput,
  StatStrip,
  StatusBadge,
  type Column,
  type StatStripItem,
} from '../../../../../shared/ui';
import { FingerprintIcon } from '../../../../../shared/ui/icons';
import { MultiSelect } from '../../../../../shared/ui/MultiSelect';
import { Portrait } from '../../../../../shared/ui/Portrait';
import { cn } from '../../../../../shared/lib/cn';
import {
  formatDate,
  formatDateTime,
  localized,
  toReaderNumeral,
} from '../../../../../shared/lib/format';
import { readList, writeList } from '../../../../../shared/lib/list-param';
import { useRememberedFilters } from '../../../../../shared/lib/useRememberedFilters';
import { useBranchOptions } from '../../../../organization/shared/references';
import { useEmployeePhotoUrl } from '../../../employee-management/employees/api/employee-photo';
import { useEmployeeAccounts } from '../employee-accounts-api';

export const EMPLOYEE_ACCOUNTS_PAGE_SIZE = 25;

/**
 * Remembered across visits. The day is not (the page opens on today), nor the search: the figures
 * follow it, and one person's would be read as the company's on the next visit.
 */
const REMEMBERED_FILTERS = ['branch', 'account', 'punch', 'sort'] as const;

const DATE: Intl.DateTimeFormatOptions = {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Africa/Cairo',
};
const CLOCK: Intl.DateTimeFormatOptions = {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Africa/Cairo',
};

type Translate = ReturnType<typeof useT>;

/** Literal keys, so the module's i18n scan can see every one of them. */
const punchSourceLabel = (source: OwnPunchSource, t: Translate): string => {
  if (source === 'mobile') return t('attendance.mobile.origin.mobile');
  if (source === 'device') return t('attendance.mobile.origin.device');
  return t('attendance.accounts.origin.web');
};

const Dash = (): JSX.Element => <span className="text-slate-400">—</span>;

/** A fact and what it means, one above the other — every cell of this table that has two lines. */
const TwoLines = ({
  first,
  second,
}: {
  first: JSX.Element | string;
  second?: JSX.Element | string | null;
}): JSX.Element => (
  <div className="min-w-0 text-sm">
    <div className="text-slate-800 dark:text-slate-100">{first}</div>
    {second !== undefined && second !== null && (
      <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{second}</div>
    )}
  </div>
);

/** An instant in Cairo: the date, and the time under it. */
const When = ({ iso }: { iso: string | null }): JSX.Element => {
  const locale = useAppSelector((state): Locale => state.locale.locale);
  if (iso === null) return <Dash />;
  return (
    <TwoLines
      first={
        <span className="whitespace-nowrap tabular-nums">{formatDate(iso, locale, DATE)}</span>
      }
      second={<span className="tabular-nums">{formatDateTime(iso, locale, CLOCK)}</span>}
    />
  );
};

/** Green only for a login that opens: a suspended one was activated, and is shut. */
const toneOf = (row: EmployeeAccountRowDto): 'success' | 'warning' | 'neutral' => {
  if (row.state === 'notActivated') return 'warning';
  return row.accountStatus === 'locked' ? 'neutral' : 'success';
};

const Face = ({ row, name }: { row: EmployeeAccountRowDto; name: string }): JSX.Element => {
  const photo = useEmployeePhotoUrl(row.employeeId, row.photoFileId);
  return <Portrait url={photo.url} name={name} size="sm" decorative />;
};

export const EmployeeAccountsPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const today = cairoYmd(new Date());
  const requestedDay = sp.get('day') ?? '';
  const day =
    /^\d{4}-\d{2}-\d{2}$/.test(requestedDay) && requestedDay <= today ? requestedDay : today;
  const search = sp.get('q') ?? '';
  const branchIds = readList(sp, 'branch');
  const account = EmployeeAccountStateSchema.safeParse(sp.get('account')).data ?? null;
  const punch = EmployeeAccountPunchSchema.safeParse(sp.get('punch')).data ?? null;
  const [sortByRaw, sortDirRaw] = (sp.get('sort') ?? 'createdAt:desc').split(':');
  const sortBy = EmployeeAccountSortSchema.safeParse(sortByRaw).data ?? 'createdAt';
  const sortDir = sortDirRaw === 'asc' ? ('asc' as const) : ('desc' as const);
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);

  const patch = (updates: Record<string, string | null>, resetPage = true): void => {
    const next = new URLSearchParams(sp);
    for (const [key, value] of Object.entries(updates)) {
      if (value === null || value === '') next.delete(key);
      else next.set(key, value);
    }
    if (resetPage && !('page' in updates)) next.delete('page');
    setSp(next, { replace: true });
  };

  const params = useMemo(
    () => ({
      page,
      pageSize: EMPLOYEE_ACCOUNTS_PAGE_SIZE,
      sortBy,
      sortDir,
      // Today is left to the server, whose clock decides which day it is.
      ...(day === today ? {} : { day }),
      ...(search.trim() === '' ? {} : { search: search.trim() }),
      ...(branchIds.length === 0 ? {} : { branchId: branchIds }),
      ...(account === null ? {} : { account }),
      ...(punch === null ? {} : { punch }),
    }),
    [page, sortBy, sortDir, day, today, search, branchIds.join(','), account, punch],
  );
  const list = useEmployeeAccounts(params);
  const branches = useBranchOptions();
  const totals = list.data?.totals;
  const meta = list.data?.meta;

  const tile = (
    key: keyof EmployeeAccountsDto['totals'],
    label: string,
    view?: { param: 'account' | 'punch'; applied: string | null },
  ): StatStripItem => ({
    key,
    label,
    ...(totals === undefined ? {} : { value: toReaderNumeral(totals[key], locale) }),
    loading: list.isLoading,
    ...(view === undefined
      ? {}
      : {
          active: view.applied === key,
          // Pressing the applied figure again shows everybody.
          onClick: () => patch({ [view.param]: view.applied === key ? null : key }),
        }),
  });
  const accountView = { param: 'account' as const, applied: account };
  const punchView = { param: 'punch' as const, applied: punch };
  const stats: StatStripItem[] = [
    tile('accounts', t('attendance.accounts.totals.accounts')),
    tile('notActivated', t('attendance.accounts.totals.notActivated'), accountView),
    tile('activated', t('attendance.accounts.totals.activated'), accountView),
    tile(
      'punched',
      day === today
        ? t('attendance.accounts.totals.punchedToday')
        : t('attendance.accounts.totals.punched'),
      punchView,
    ),
    tile(
      'notPunched',
      day === today
        ? t('attendance.accounts.totals.notPunchedToday')
        : t('attendance.accounts.totals.notPunched'),
      punchView,
    ),
  ];

  // The two answers the page is opened for come first: on a phone the rest is scrolled to.
  const columns: Column<EmployeeAccountRowDto>[] = [
    {
      key: 'employee',
      header: t('attendance.accounts.col.employee'),
      sortable: true,
      render: (row) => {
        const name = locale === 'en' ? row.name.en?.trim() || row.name.ar : row.name.ar;
        const job = row.jobTitle === null ? '' : localized(row.jobTitle, locale);
        return (
          <div className="flex min-w-0 items-center gap-3">
            <Face row={row} name={name} />
            <div className="min-w-0">
              <p className="font-medium text-slate-900 dark:text-slate-100">
                <bdi>{name}</bdi>
              </p>
              <p className="mt-0.5 flex flex-col items-start gap-x-1.5 text-xs text-slate-500 dark:text-slate-400 sm:flex-row sm:flex-wrap sm:items-center">
                <span dir="ltr" className="font-mono">
                  {row.code}
                </span>
                {job !== '' && (
                  <>
                    {/* On a phone the job is on a line of its own, with nothing to divide. */}
                    <span aria-hidden="true" className="hidden sm:inline">
                      ·
                    </span>
                    <bdi>{job}</bdi>
                  </>
                )}
              </p>
            </div>
          </div>
        );
      },
    },
    {
      key: 'account',
      header: t('attendance.accounts.col.account'),
      render: (row) => (
        <TwoLines
          first={
            <span className="whitespace-nowrap">
              <StatusBadge
                tone={toneOf(row)}
                label={
                  row.state === 'activated'
                    ? t('attendance.accounts.state.activated')
                    : t('attendance.accounts.state.notActivated')
                }
              />
            </span>
          }
          // Why somebody cannot sign in, in the words their HR file uses for it.
          second={
            row.accountStatus === 'activated'
              ? null
              : t(`employees.account.status.${row.accountStatus}`)
          }
        />
      ),
    },
    {
      key: 'punchedAt',
      header: t('attendance.accounts.col.punch'),
      sortable: true,
      render: ({ punches }) => {
        if (punches === null) {
          return (
            <span className="whitespace-nowrap">
              <StatusBadge tone="neutral" label={t('attendance.accounts.punch.notPunched')} />
            </span>
          );
        }
        const first = formatDateTime(punches.firstAt, locale, CLOCK);
        const last = formatDateTime(punches.lastAt, locale, CLOCK);
        return (
          <TwoLines
            first={
              <span className="flex flex-col items-start gap-x-2 tabular-nums sm:flex-row sm:items-center sm:whitespace-nowrap">
                <StatusBadge tone="success" label={t('attendance.accounts.punch.punched')} />
                {punches.count === 1
                  ? first
                  : t('attendance.accounts.punch.between', { first, last })}
              </span>
            }
            second={punches.sources.map((source) => punchSourceLabel(source, t)).join(' · ')}
          />
        );
      },
    },
    {
      key: 'branch',
      header: t('attendance.accounts.col.branch'),
      render: (row) =>
        row.branch === null ? (
          <Dash />
        ) : (
          <TwoLines
            first={localized(row.branch, locale)}
            second={row.department === null ? null : localized(row.department, locale)}
          />
        ),
    },
    {
      key: 'login',
      header: t('attendance.accounts.col.login'),
      render: (row) =>
        row.username === null && row.phone === null ? (
          <Dash />
        ) : (
          <TwoLines
            first={row.username === null ? <Dash /> : <bdi dir="ltr">{row.username}</bdi>}
            second={row.phone === null ? null : <bdi dir="ltr">{row.phone}</bdi>}
          />
        ),
    },
    {
      key: 'createdAt',
      header: t('attendance.accounts.col.createdAt'),
      sortable: true,
      render: (row) => <When iso={row.createdAt} />,
    },
    {
      key: 'activatedAt',
      header: t('attendance.accounts.col.activatedAt'),
      sortable: true,
      render: (row) => <When iso={row.activatedAt} />,
    },
    {
      key: 'lastLoginAt',
      header: t('attendance.accounts.col.lastLoginAt'),
      sortable: true,
      render: (row) => <When iso={row.lastLoginAt} />,
    },
  ];

  // The day chooses whose punches are read, never who is listed.
  const narrowed = search !== '' || branchIds.length > 0 || account !== null || punch !== null;

  return (
    <PageContainer>
      <PageHeader
        title={t('attendance.accounts.title')}
        breadcrumbs={[
          { label: t('attendance.module.title') },
          { label: t('attendance.accounts.title') },
        ]}
      />

      <ListView
        summary={<StatStrip items={stats} columns={5} />}
        search={
          <SearchInput
            className="w-full sm:w-72"
            value={search}
            onChange={(value) => patch({ q: value.trim() === '' ? null : value })}
            placeholder={t('attendance.accounts.search')}
          />
        }
        filters={
          <>
            <MultiSelect
              label={t('attendance.accounts.col.branch')}
              value={branchIds}
              onChange={(next) => patch({ branch: writeList(next) })}
              options={(branches.data ?? []).map((branch) => ({
                value: branch.id,
                label: localized(branch.name, locale),
              }))}
            />
            {/* A fixed width: a date is ten characters, and a full-width box would take a row. */}
            <div className="w-40 shrink-0">
              <Input
                type="date"
                value={day}
                max={today}
                onChange={(event) =>
                  patch({ day: event.target.value === today ? null : event.target.value || null })
                }
                aria-label={t('attendance.accounts.day')}
              />
            </div>
          </>
        }
        total={list.isPlaceholderData ? undefined : meta?.totalItems}
        hasActiveFilters={narrowed || day !== today}
        onClear={() => patch({ q: null, branch: null, account: null, punch: null, day: null })}
        {...(meta !== undefined && (meta.totalPages > 1 || page > 1)
          ? {
              pagination: (
                <Pagination
                  meta={meta}
                  onPageChange={(next) => patch({ page: next <= 1 ? null : String(next) }, false)}
                />
              ),
            }
          : {})}
      >
        {/* The last answer stays while a filter loads, dimmed: it is not yet the answer asked for. */}
        <div
          aria-busy={list.isPlaceholderData}
          className={cn(
            'transition-opacity',
            list.isPlaceholderData && 'pointer-events-none opacity-60',
          )}
        >
          <DataTable
            embedded
            hoverable
            columns={columns}
            rows={list.data?.rows ?? []}
            rowKey={(row) => row.employeeId}
            loading={list.isLoading}
            error={list.isError ? list.error : undefined}
            onRetry={() => void list.refetch()}
            sort={{ by: sortBy, dir: sortDir }}
            onSortChange={(by) =>
              patch({ sort: `${by}:${sortBy === by && sortDir === 'asc' ? 'desc' : 'asc'}` })
            }
            empty={
              narrowed ? (
                <EmptyState title={t('attendance.accounts.empty.filtered')} />
              ) : (
                <EmptyState
                  icon={<FingerprintIcon className="h-10 w-10" />}
                  title={t('attendance.accounts.empty.none')}
                  description={t('attendance.accounts.empty.noneHint')}
                />
              )
            }
          />
        </div>
      </ListView>
    </PageContainer>
  );
};
