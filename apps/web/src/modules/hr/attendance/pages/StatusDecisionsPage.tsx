// «تحديد موقف الموظفين» — the status officer's worklist (attendance-status-officers-design.md §4.9).
//
// The owner: «وطبعاً لما يتضاف شخص كمسئول مجموعة هو بس اللى يظهرله صفحة تحديد موقف موظفين». It lists
// the days the reader's people did not punch and nothing answers — no leave, no decision — from the 1st
// of last month to today, and «تحديد الموقف» settles one. Their people are the members of the groups
// they are an officer of and, once the reporting lines are in use, whoever answers to them on the org
// chart and is in no such group. A settled day leaves the list for everybody who could settle it; one
// older than the direct window says, before anything is sent, that its outcome will wait for HR.
//
// FIVE ENDPOINTS ONLY. An officer holds `attendance.decideAsStatusOfficer` and nothing else, so the
// sheet, the branch options, employee photos and the leave catalog would all answer 403: the
// groups filter comes from `my-groups`, and the dialog's leave types from the officer's own route.
//
// NOT REMEMBERED. The filters live in the address bar, as on the daily sheet, and a visit opens on
// the whole list: the morning notice counts every day waiting, and a remembered narrowing would show
// fewer than it promised, or an empty list while days wait.
import { useEffect, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { isYmd, statusOfficerListingFrom, type StatusOfficerDayDto } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { PageContainer, PageHeader } from '../../../../platform/layout/PageContainer';
import { Button, DataTable, EmptyState, Pagination, type Column } from '../../../../shared/ui';
import { FilterBar } from '../../../../shared/ui/FilterBar';
import { SearchInput } from '../../../../shared/ui/SearchInput';
import { MultiSelect } from '../../../../shared/ui/MultiSelect';
import { Input } from '../../../../shared/ui/form';
import { ClipboardIcon } from '../../../../shared/ui/icons';
import { readList, writeList } from '../../../../shared/lib/list-param';
import { SEARCH_FITS_TEXT } from '../../recruitment/job-offers/components/OfferFilters';
import { formatDate, localized } from '../../../../shared/lib/format';
import { AttendanceDayStatusBadge } from '../components/AttendanceStatusBadge';
import { CorrectionsShortcut } from '../components/CorrectionsShortcut';
import { StatusDecisionDialog } from '../components/StatusDecisionDialog';
import { cairoTime } from '../components/minutes';
import { cairoToday } from '../components/period';
import {
  useMyStatusOfficerDays,
  useMyStatusOfficerGroups,
  usePendingRegularizations,
} from '../api/attendance-queries';

export const STATUS_DECISIONS_PAGE_SIZE = 25;

/**
 * The exact query the page asks — exported so a test seeds the same cache entry. One day is sent
 * as `from` equal to `to` (the query has no date field); none is the whole listing range, which
 * the server clamps to.
 */
export const statusDaysParams = ({
  day = '',
  groupIds = [],
  q = '',
  page = 1,
}: {
  day?: string;
  groupIds?: readonly string[];
  q?: string;
  page?: number;
}): Record<string, string | number | readonly string[]> => ({
  page,
  pageSize: STATUS_DECISIONS_PAGE_SIZE,
  ...(isYmd(day) ? { from: day, to: day } : {}),
  ...(groupIds.length === 0 ? {} : { groupId: groupIds }),
  ...(q.trim() === '' ? {} : { search: q.trim() }),
});

/**
 * The last page, when the page asked for is past it — `?page=2` once its rows were settled, by this
 * officer's save or by another officer between two polls — or `null` while it is in range. A list
 * with nothing in it has no page to go to. The machines directory's rule
 * (atm/lib/machine-directory.ts `pageBeyondEnd`).
 */
export const statusDaysPageBeyondEnd = (
  page: number,
  meta: { totalItems: number; totalPages: number },
): number | null =>
  meta.totalItems > 0 && page > meta.totalPages ? Math.max(1, meta.totalPages) : null;

const Dash = (): JSX.Element => <span className="text-slate-400">—</span>;

export const StatusDecisionsPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);

  // The view lives in the URL, so a reload or a shared link opens the same day, groups and page.
  // Written with `replace`: narrowing a list is a view of this screen, not a place to go Back to.
  const [sp, setSp] = useSearchParams();
  const today = cairoToday();
  const listingFrom = statusOfficerListingFrom(today);
  // A day that is not one (a hand-edited or stale link) is no filter: not asked, not in the date
  // box, and no reset offered for it.
  const dayInUrl = sp.get('day') ?? '';
  const day = isYmd(dayInUrl) ? dayInUrl : '';
  const groupIdsInUrl = readList(sp, 'group');
  const q = sp.get('q') ?? '';
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);

  const patch = (updates: Record<string, string | null>, resetPage = true): void => {
    const next = new URLSearchParams(sp);
    for (const [name, value] of Object.entries(updates)) {
      if (value === null || value === '') next.delete(name);
      else next.set(name, value);
    }
    if (resetPage && !('page' in updates)) next.delete('page');
    setSp(next, { replace: true });
  };
  const setPage = (next: number): void => patch({ page: next <= 1 ? null : String(next) }, false);

  const groups = useMyStatusOfficerGroups();
  const myGroups = groups.data ?? [];
  // Only the reader's own groups are asked. One in the address bar that is not — a link another
  // officer shared, or a group HR has since stopped, deleted or taken this officer off — would have
  // the whole list refused, so it is left out; until the groups are known, the bar's are asked.
  const groupIds =
    groups.data === undefined
      ? groupIdsInUrl
      : groupIdsInUrl.filter((id) => myGroups.some((g) => g.id === id));
  const days = useMyStatusOfficerDays(statusDaysParams({ day, groupIds, q, page }));

  // Their people's punch corrections, decided by relationship as they are; needs no key either.
  const corrections = usePendingRegularizations();

  const [deciding, setDeciding] = useState<StatusOfficerDayDto | null>(null);

  const rows = days.data?.items ?? [];
  const meta = days.data?.meta;
  const narrowed = day !== '' || groupIds.length > 0 || q.trim() !== '';

  // This list empties as it is worked. A page past the last moves to the last page, once the
  // answer for it is in (not the page before standing in for it), and until that page's rows
  // arrive the table shows itself loading: an empty page of a list that still holds days must not
  // say that nothing is waiting.
  const lastPage =
    days.data !== undefined && !days.isPlaceholderData
      ? statusDaysPageBeyondEnd(page, days.data.meta)
      : null;
  useEffect(() => {
    if (lastPage !== null) setPage(lastPage);
  }, [lastPage]);
  const emptiedPage = rows.length === 0 && meta !== undefined && meta.totalItems > 0;

  const placeText = (value: StatusOfficerDayDto['employeeDepartment']): string | null =>
    value === null ? null : localized(value, locale);

  const columns: Column<StatusOfficerDayDto>[] = [
    {
      key: 'date',
      header: t('attendance.days.date'),
      // Not `dir="ltr"`: an Arabic date carries right-to-left marks between its parts, and a
      // left-to-right box reorders them («142026/12/» for 14/12/2026). Isolated, it reads in either.
      render: (r) => <bdi className="text-xs">{formatDate(r.date, locale)}</bdi>,
    },
    {
      key: 'code',
      header: t('attendance.statusDecisions.col.code'),
      render: (r) => (
        <span className="font-mono text-xs" dir="ltr">
          {r.employeeCode}
        </span>
      ),
    },
    {
      key: 'name',
      header: t('attendance.statusDecisions.col.name'),
      render: (r) => r.employeeName,
    },
    {
      key: 'placement',
      header: t('attendance.statusDecisions.col.placement'),
      render: (r) => {
        const parts = [placeText(r.employeeDepartment), placeText(r.employeeSection)].filter(
          (part): part is string => part !== null,
        );
        return parts.length === 0 ? <Dash /> : parts.join(' / ');
      },
    },
    {
      key: 'jobTitle',
      header: t('attendance.statusDecisions.col.jobTitle'),
      render: (r) => placeText(r.employeeJobTitle) ?? <Dash />,
    },
    {
      key: 'branch',
      header: t('attendance.daily.branch'),
      render: (r) => placeText(r.employeeBranch) ?? <Dash />,
    },
    {
      key: 'status',
      header: t('attendance.days.status'),
      // An older day is settled all the same, and waits for HR: said here, before anyone opens it.
      render: (r) => (
        <div>
          <AttendanceDayStatusBadge status={r.status} />
          {r.landsPendingHr && (
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {t('attendance.statusDecisions.oldDay')}
            </p>
          )}
        </div>
      ),
    },
    // Nobody is expected at any hour while working times are off: a column of dashes.
    ...(rows.some((r) => r.expectedStartAt !== null)
      ? [
          {
            key: 'expected',
            header: t('attendance.daily.expected'),
            render: (r: StatusOfficerDayDto) => (
              <span dir="ltr" className="text-xs">
                {cairoTime(r.expectedStartAt, locale)} → {cairoTime(r.expectedEndAt, locale)}
              </span>
            ),
          },
        ]
      : []),
    {
      key: 'actions',
      header: t('common.actions'),
      align: 'end',
      render: (r) => (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => setDeciding(r)}
          data-status-action="decide"
        >
          {t('attendance.statusDecisions.action')}
        </Button>
      ),
    },
  ];

  const empty: ReactNode = narrowed ? (
    <EmptyState title={t('attendance.statusDecisions.empty.filtered')} />
  ) : (
    <EmptyState
      icon={<ClipboardIcon className="h-10 w-10" />}
      title={t('attendance.statusDecisions.empty.none')}
      description={t('attendance.statusDecisions.empty.noneHint')}
    />
  );

  return (
    <PageContainer>
      <PageHeader
        title={t('attendance.statusDecisions.title')}
        breadcrumbs={[
          { label: t('attendance.module.title') },
          { label: t('attendance.statusDecisions.title') },
        ]}
      />
      {/* Whoever settles these days by the org chart decides the same people's punch corrections. */}
      <CorrectionsShortcut waiting={corrections.data?.length ?? 0} />

      <div className="space-y-4">
        {/* The shared filter bar the other HR queues use: the search as wide as its hint, each
            filter as its name («العرض بتاع الفلتر … يكون مظبوط ع كلام بظبط»). */}
        <FilterBar
          hasActiveFilters={narrowed}
          onClear={() => patch({ day: null, group: null, q: null })}
        >
          <SearchInput
            value={q}
            onChange={(value) => patch({ q: value.trim() === '' ? null : value })}
            placeholder={t('attendance.daily.search')}
            ariaLabel={t('attendance.daily.search')}
            className={SEARCH_FITS_TEXT}
          />
          {/* Named beside the box, as the regularizations tab's dates are: the label holds the box
              to its own width (the shared Input is `w-full`, so a class on it cannot). */}
          <label className="flex items-center gap-1.5 text-sm text-slate-500 dark:text-slate-400">
            <span className="hidden whitespace-nowrap sm:inline">
              {t('attendance.statusDecisions.filter.day')}
            </span>
            <Input
              type="date"
              value={day}
              min={listingFrom}
              max={today}
              onChange={(e) => patch({ day: e.target.value })}
              aria-label={t('attendance.statusDecisions.filter.day')}
              dir="ltr"
            />
          </label>
          {/* Only a reader with a choice to make: with one group, the list is that group already. */}
          {myGroups.length >= 2 && (
            <MultiSelect
              label={t('attendance.statusDecisions.filter.groups')}
              value={groupIds}
              onChange={(next) => patch({ group: writeList(next) })}
              options={myGroups.map((g) => ({ value: g.id, label: g.name }))}
            />
          )}
        </FilterBar>

        <DataTable
          hoverable
          columns={columns}
          rows={rows}
          rowKey={(r) => `${r.employeeId}:${r.date}`}
          loading={days.isLoading || emptiedPage}
          error={days.isError ? days.error : undefined}
          onRetry={() => void days.refetch()}
          empty={empty}
        />
        {/* A pager only where there is somewhere to page to. */}
        {meta !== undefined && !emptiedPage && (meta.totalPages > 1 || page > 1) && (
          <Pagination meta={meta} onPageChange={setPage} />
        )}
      </div>

      {deciding !== null && (
        <StatusDecisionDialog
          key={`${deciding.employeeId}:${deciding.date}`}
          row={deciding}
          onClose={() => setDeciding(null)}
        />
      )}
    </PageContainer>
  );
};
