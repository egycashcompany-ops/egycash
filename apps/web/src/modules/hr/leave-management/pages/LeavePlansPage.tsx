// «الإجازات المتوقعة»: what the reader's people propose to take of this year's annual leave, for the
// manager on the org chart or the officer of «مسؤولو المواقف والإجازات». It is read and nothing more:
// a proposal waits for no decision. The list says each person's periods over the year; the calendar
// lays one month out, a line a person, and counts who would be away on each day.
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { cairoYmd, type Locale, type PageMeta, type TeamLeavePlanDto } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { PageContainer, PageHeader } from '../../../../platform/layout/PageContainer';
import { Badge, Button, Card, DataTable, EmptyState, type Column } from '../../../../shared/ui';
import { FilterBar } from '../../../../shared/ui/FilterBar';
import { SearchInput } from '../../../../shared/ui/SearchInput';
import { Pagination } from '../../../../shared/ui/Pagination';
import { ChevronEndIcon, ChevronStartIcon } from '../../../../shared/ui/icons';
import { cn } from '../../../../shared/lib/cn';
import { useRememberedFilters } from '../../../../shared/lib/useRememberedFilters';
import { columnSearchMatches } from '../../../../shared/lib/column-filter';
import { localized, readerDateTimeFormat } from '../../../../shared/lib/format';
import { useReaderNumeral } from '../../../../shared/lib/figure-scope';
import { useTeamLeavePlans, useWorkCalendar } from '../api/leave-queries';
import { usePlanWords } from '../components/LeavePlanPeriod';
import { isoWeekday, monthsBetween, planPeriods } from '../lib/leave-plan';

const VIEWS = ['list', 'month'] as const;

/** Filters this screen keeps for the reader between visits. `view` is a way of looking, not a filter. */
const REMEMBERED_FILTERS = ['q'] as const;

/** One month, a line per person on this page of the list. The count of a day is over everybody listed. */
const MonthBoard = ({
  people,
  everybody,
  days,
  isOff,
}: {
  people: readonly TeamLeavePlanDto[];
  everybody: readonly TeamLeavePlanDto[];
  days: readonly string[];
  isOff: (date: string) => boolean;
}): JSX.Element => {
  const t = useT();
  const numeral = useReaderNumeral();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const weekday = readerDateTimeFormat(locale, { weekday: 'narrow', timeZone: 'UTC' });
  const marks = people.map((p) => ({ planned: new Set(p.dates), taken: new Set(p.taken) }));
  // A day is proposed or taken, never both: the server leaves a filed day out of the proposal.
  const awayOn = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of everybody)
      for (const d of [...p.dates, ...p.taken]) counts.set(d, (counts.get(d) ?? 0) + 1);
    return counts;
  }, [everybody]);
  const away = days.map((d) => awayOn.get(d) ?? 0);
  const name = 'sticky start-0 z-10 bg-white px-4 py-2 text-start dark:bg-slate-900';

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <th className={cn(name, 'font-medium')}>{t('leave.plans.employee')}</th>
            {days.map((d) => (
              <th
                key={d}
                className={cn(
                  'min-w-8 py-2 text-center font-medium tabular-nums',
                  isOff(d) && 'bg-slate-100 dark:bg-slate-800',
                )}
              >
                <span className="block text-[11px] font-normal">{weekday.format(new Date(d))}</span>
                {numeral(Number(d.slice(8)))}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {people.map((p, i) => (
            <tr key={p.employeeId} className="border-b border-slate-100 dark:border-slate-800">
              <th scope="row" className={cn(name, 'whitespace-nowrap font-normal')}>
                {p.employeeName}
              </th>
              {days.map((d) => {
                const planned = marks[i]!.planned.has(d);
                const taken = marks[i]!.taken.has(d);
                const said = t(`leave.plan.day.${planned ? 'picked' : 'taken'}`);
                return (
                  <td key={d} className={cn('p-0.5', isOff(d) && 'bg-slate-100 dark:bg-slate-800')}>
                    {(planned || taken) && (
                      <span
                        role="img"
                        aria-label={said}
                        title={said}
                        className={cn(
                          'block h-6 rounded',
                          planned ? 'bg-brand-600' : 'bg-emerald-400 dark:bg-emerald-600',
                        )}
                      />
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
          <tr className="text-xs text-slate-500 dark:text-slate-400">
            <th scope="row" className={cn(name, 'whitespace-nowrap font-medium')}>
              {t('leave.plans.perDay')}
            </th>
            {days.map((d, i) => (
              <td
                key={d}
                className={cn(
                  'py-2 text-center tabular-nums',
                  isOff(d) && 'bg-slate-100 dark:bg-slate-800',
                  away[i]! > 1 && 'font-semibold text-slate-900 dark:text-slate-100',
                )}
              >
                {away[i] === 0 ? '' : numeral(away[i]!)}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
};

export const LeavePlansPage = (): JSX.Element => {
  const t = useT();
  const numeral = useReaderNumeral();
  const words = usePlanWords();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);
  const view = sp.get('view') === 'month' ? 'month' : 'list';
  const q = sp.get('q') ?? '';
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const [pageSize, setPageSize] = useState(25);
  // Replaces rather than pushes: these are views of one screen, not places to go Back to.
  const patch = (updates: Record<string, string>): void => {
    const next = new URLSearchParams(sp);
    for (const [key, value] of Object.entries(updates)) {
      if (value === '') next.delete(key);
      else next.set(key, value);
    }
    setSp(next, { replace: true });
  };
  const { data, isLoading, isError, error, refetch } = useTeamLeavePlans();
  const from = data?.from ?? '';
  const to = data?.to ?? '';
  const { data: work } = useWorkCalendar(from, to, data !== undefined);
  const holidays = useMemo(() => new Set((work?.holidays ?? []).map((h) => h.date)), [work]);
  const rest = work?.weekendDays ?? [5, 6];
  const isOff = (date: string): boolean => holidays.has(date) || rest.includes(isoWeekday(date));

  const months = useMemo(() => (from === '' ? [] : monthsBetween(from, to)), [from, to]);
  const today = cairoYmd(new Date()).slice(0, 7);
  const [picked, setPicked] = useState<number | null>(null);
  const month =
    picked ??
    Math.max(
      0,
      months.findIndex((m) => m.key === today),
    );
  const days = months[month]?.days ?? [];
  const monthName = readerDateTimeFormat(locale, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

  const everyone = useMemo(() => data?.people ?? [], [data]);
  const matched = useMemo(
    () => everyone.filter((p) => columnSearchMatches(`${p.employeeName} ${p.employeeCode}`, q)),
    [everyone, q],
  );
  const answered = everyone.filter((p) => p.proposedAt !== null).length;
  // Everybody is in hand, for the count of a day; the page is cut here.
  const totalPages = Math.max(1, Math.ceil(matched.length / pageSize));
  const meta: PageMeta = {
    page: Math.min(page, totalPages),
    pageSize,
    totalItems: matched.length,
    totalPages,
  };
  const people = matched.slice((meta.page - 1) * pageSize, meta.page * pageSize);

  const columns: Column<TeamLeavePlanDto>[] = [
    {
      key: 'employee',
      header: t('leave.plans.employee'),
      render: (p) => (
        <span>
          {p.employeeName}{' '}
          <span className="font-mono text-xs text-slate-500" dir="ltr">
            {p.employeeCode}
          </span>
          <span className="block text-xs text-slate-500">
            {[p.jobTitle, p.branch]
              .flatMap((part) => (part === null ? [] : localized(part, locale)))
              .join(' · ')}
          </span>
        </span>
      ),
    },
    {
      key: 'periods',
      header: t('leave.plans.periods'),
      render: (p) =>
        p.dates.length === 0 ? (
          <span className="text-sm text-slate-500">
            {t(p.proposedAt === null ? 'leave.plans.none' : 'leave.plans.noneAhead')}
          </span>
        ) : (
          <span className="flex flex-wrap gap-1.5">
            {planPeriods(p.dates, isOff).map((period) => (
              <Badge key={period.from} tone="brand">
                {words.span(period)} · {words.days(period.days)}
              </Badge>
            ))}
          </span>
        ),
    },
    { key: 'available', header: t('leave.plans.available'), render: (p) => numeral(p.available) },
    {
      key: 'proposed',
      header: t('leave.plans.proposed'),
      render: (p) => (p.proposedAt === null ? '—' : numeral(p.dates.length)),
    },
    {
      key: 'after',
      header: t('leave.plans.after'),
      render: (p) =>
        p.proposedAt === null ? (
          '—'
        ) : (
          <span
            className={cn(
              'font-semibold',
              p.dates.length > p.available && 'text-red-600 dark:text-red-400',
            )}
          >
            {numeral(p.available - p.dates.length)}
          </span>
        ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title={t('leave.plans.title')}
        breadcrumbs={[
          { label: t('leave.module.title'), to: '/leave' },
          { label: t('leave.plans.title') },
        ]}
        actions={
          <div
            className="flex rounded-lg border border-slate-200 p-0.5 dark:border-slate-700"
            role="tablist"
          >
            {VIEWS.map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={view === key}
                onClick={() => patch({ view: key === 'list' ? '' : key })}
                className={
                  view === key
                    ? 'rounded-md bg-brand-600 px-3 py-1 text-xs font-medium text-white'
                    : 'rounded-md px-3 py-1 text-xs font-medium text-slate-500 hover:text-slate-700 dark:text-slate-400'
                }
              >
                {t(`leave.plans.view.${key}`)}
              </button>
            ))}
          </div>
        }
      />
      <div className="space-y-4">
        <FilterBar
          hasActiveFilters={q !== ''}
          onClear={() => patch({ q: '', page: '' })}
          trailing={
            everyone.length > 0 && (
              <span className="text-sm text-slate-500 dark:text-slate-400">
                {t('leave.plans.answered', { done: answered, all: everyone.length })}
              </span>
            )
          }
        >
          <SearchInput
            value={q}
            onChange={(next) => patch({ q: next, page: '' })}
            placeholder={t('leave.plans.search')}
            ariaLabel={t('leave.plans.search')}
          />
        </FilterBar>
        {view === 'list' || matched.length === 0 ? (
          <DataTable
            columns={columns}
            rows={people}
            rowKey={(p) => p.employeeId}
            loading={isLoading}
            error={isError ? error : undefined}
            onRetry={() => void refetch()}
            empty={<EmptyState title={t(q === '' ? 'leave.plans.empty' : 'common.noResults')} />}
          />
        ) : (
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Button
                  size="icon"
                  variant="secondary"
                  disabled={month === 0}
                  aria-label={t('leave.calendar.previousMonth')}
                  title={t('leave.calendar.previousMonth')}
                  onClick={() => setPicked(month - 1)}
                >
                  <ChevronStartIcon />
                </Button>
                <span className="min-w-32 text-center text-sm font-medium">
                  {days[0] === undefined ? '' : monthName.format(new Date(days[0]))}
                </span>
                <Button
                  size="icon"
                  variant="secondary"
                  disabled={month >= months.length - 1}
                  aria-label={t('leave.calendar.nextMonth')}
                  title={t('leave.calendar.nextMonth')}
                  onClick={() => setPicked(month + 1)}
                >
                  <ChevronEndIcon />
                </Button>
              </div>
              <ul className="flex flex-wrap gap-4 text-xs text-slate-500 dark:text-slate-400">
                <li className="flex items-center gap-1.5">
                  <span className="h-3 w-5 rounded bg-brand-600" />
                  {t('leave.plan.day.picked')}
                </li>
                <li className="flex items-center gap-1.5">
                  <span className="h-3 w-5 rounded bg-emerald-400 dark:bg-emerald-600" />
                  {t('leave.plan.day.taken')}
                </li>
              </ul>
            </div>
            <MonthBoard people={people} everybody={matched} days={days} isOff={isOff} />
          </Card>
        )}
        {matched.length > 0 && (
          <Pagination
            meta={meta}
            onPageChange={(next) => patch({ page: String(next) })}
            onPageSizeChange={(size) => {
              setPageSize(size);
              patch({ page: '' });
            }}
          />
        )}
      </div>
    </PageContainer>
  );
};
