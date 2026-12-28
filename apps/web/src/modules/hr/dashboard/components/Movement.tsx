// The last twelve months: who was hired and who left in each, why they left, after how long, and
// from which departments.
import { Link } from 'react-router-dom';
import { type HrDashboardTurnoverDto } from '@ecms/contracts';
import { cn } from '../../../../shared/lib/cn';
import { formatDate } from '../../../../shared/lib/format';
import {
  employeesLink,
  hiredIn,
  leftIn,
  monthDays,
  share,
  type DepartmentFigures,
  type FigureOf,
} from '../lib/hr-dashboard';
import { FigureLink, Nothing } from './parts';
import { useWords } from './words';

const HIRED = 'bg-brand-600 dark:bg-brand-400';
const LEFT = 'bg-amber-600';
/** A phone is wide enough for the last six months. */
const PHONE_MONTHS = 6;
/** The tallest bar's part of the plot; the rest is its number's. */
const PLOT = 86;

/** Hired and left, a pair of bars a month, the oldest first as time runs on every chart. */
export const MovementChart = ({
  data,
  department,
}: {
  data: HrDashboardTurnoverDto;
  department: FigureOf['department'];
}): JSX.Element => {
  const { t, n, locale } = useWords();
  const top = Math.max(1, ...data.months.flatMap(({ hired, left }) => [hired, left]));
  const early = data.months.length - PHONE_MONTHS;
  const monthName = (month: string, style: 'short' | 'long'): string =>
    formatDate(`${month}-01T00:00:00.000Z`, locale, {
      month: style,
      ...(style === 'long' ? { year: 'numeric' } : {}),
      timeZone: 'UTC',
    });
  return (
    <div>
      <ul className="mb-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
        <li className="text-slate-500 dark:text-slate-400">
          <span className="max-sm:hidden">{t('hrDashboard.movement.year')}</span>
          <span className="sm:hidden">{t('hrDashboard.movement.halfYear')}</span>
        </li>
        {(
          [
            ['hired', HIRED, hiredIn(data.period)],
            ['left', LEFT, leftIn(data.period)],
          ] as const
        ).map(([key, fill, movement]) => (
          <li key={key} className="flex items-center gap-2">
            <span className={cn('h-3 w-3 rounded-sm', fill)} aria-hidden="true" />
            <span className="text-slate-700 dark:text-slate-300">{t(`hrDashboard.${key}`)}</span>
            {/* The year's total; a phone shows half the year. */}
            <FigureLink
              to={employeesLink({ department }, { movement })}
              label={t(`hrDashboard.${key}`)}
              className="font-semibold text-slate-900 dark:text-white max-sm:hidden"
            >
              {n(data[key])}
            </FigureLink>
          </li>
        ))}
      </ul>
      <div
        dir="ltr"
        className="flex h-52 items-end border-b border-slate-300 dark:border-slate-600"
      >
        {data.months.map((line, index) => {
          const days = monthDays(line.month, data.period);
          return (
            <div
              key={line.month}
              data-month={line.month}
              className={cn(
                'flex h-full min-w-0 flex-1 items-end justify-center gap-0.5',
                index < early && 'max-sm:hidden',
              )}
            >
              {(
                [
                  ['hired', HIRED, hiredIn(days)],
                  ['left', LEFT, leftIn(days)],
                ] as const
              ).map(([key, fill, movement]) => {
                const label = `${monthName(line.month, 'long')} · ${t(`hrDashboard.${key}`)}: ${n(line[key])}`;
                return (
                  <Link
                    key={key}
                    to={employeesLink({ department }, { movement })}
                    title={label}
                    aria-label={label}
                    className="group flex h-full w-full max-w-[22px] flex-col items-center justify-end rounded-t focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600/40"
                  >
                    <span className="mb-1 text-[11px] font-medium tabular-nums text-slate-600 dark:text-slate-300">
                      {n(line[key])}
                    </span>
                    <span
                      className={cn(
                        'block w-full rounded-t transition-opacity group-hover:opacity-80',
                        fill,
                      )}
                      // A height is the one thing a class cannot say: it is the figure itself.
                      style={{ height: `${(line[key] / top) * PLOT}%` }}
                    />
                  </Link>
                );
              })}
            </div>
          );
        })}
      </div>
      <div dir="ltr" className="flex pt-1.5 text-center text-xs">
        {data.months.map((line, index) => {
          const net = line.hired - line.left;
          return (
            <span
              key={line.month}
              className={cn('min-w-0 flex-1', index < early && 'max-sm:hidden')}
            >
              <span
                dir="auto"
                className={cn(
                  'block truncate',
                  index === data.months.length - 1
                    ? 'font-semibold text-slate-900 dark:text-white'
                    : 'text-slate-500 dark:text-slate-400',
                )}
              >
                {monthName(line.month, 'short')}
              </span>
              <span className="mt-0.5 block font-medium tabular-nums text-slate-700 dark:text-slate-200">
                {net > 0 ? '+' : ''}
                {n(net)}
              </span>
            </span>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{t('hrDashboard.netNote')}</p>
    </div>
  );
};

/** One question about those who left, each answer with its share. */
const Split = ({
  title,
  rows,
  note,
}: {
  title: string;
  rows: readonly { key: string; label: string; people: number; to: string }[];
  note?: string | undefined;
}): JSX.Element => {
  const { n, pct } = useWords();
  const all = rows.reduce((sum, row) => sum + row.people, 0);
  return (
    <div>
      <h4 className="mb-2 text-xs font-medium text-slate-500 dark:text-slate-400">{title}</h4>
      <ul className="space-y-2">
        {rows.map(({ key, label, people, to }) => (
          <li key={key} className="text-sm" data-split={key}>
            <span className="flex items-baseline justify-between gap-2">
              <span className="text-slate-800 dark:text-slate-100">{label}</span>
              <span className="tabular-nums text-slate-500 dark:text-slate-400">
                <FigureLink
                  to={to}
                  label={label}
                  className="font-semibold text-slate-900 dark:text-white"
                >
                  {n(people)}
                </FigureLink>{' '}
                · {pct(share(people, all))}
              </span>
            </span>
            <span
              className="mt-1 block h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
              aria-hidden="true"
            >
              <span
                className={cn('block h-full rounded-full', LEFT)}
                style={{ width: `${share(people, all) ?? 0}%` }}
              />
            </span>
          </li>
        ))}
      </ul>
      {note !== undefined && (
        <p className="mt-2.5 rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
          {note}
        </p>
      )}
    </div>
  );
};

/** Why they left, and after how long. */
export const Leavers = ({
  data,
  department,
}: {
  data: HrDashboardTurnoverDto;
  department: FigureOf['department'];
}): JSX.Element => {
  const { t, pct } = useWords();
  if (data.left === 0) return <Nothing>{t('hrDashboard.nobodyLeft')}</Nothing>;
  const days = leftIn(data.period);
  const all = data.service.reduce((sum, { people }) => sum + people, 0);
  const underAYear = data.service
    .filter(({ band }) => band !== 'over1Year')
    .reduce((sum, { people }) => sum + people, 0);
  return (
    <div className="space-y-5">
      <Split
        title={t('hrDashboard.reason')}
        rows={data.reasons.map(({ type, people }) => ({
          key: type,
          label: t(`employees.exitType.${type}`),
          people,
          to: employeesLink({ department }, { movement: { ...days, exitTypes: [type] } }),
        }))}
      />
      <Split
        title={t('hrDashboard.served')}
        rows={data.service.map(({ band, people }) => ({
          key: band,
          label: t(`employees.serviceBand.${band}`),
          people,
          to: employeesLink({ department }, { movement: { ...days, service: [band] } }),
        }))}
        note={
          underAYear === 0
            ? undefined
            : t('hrDashboard.underAYear', { share: pct(share(underAYear, all)) })
        }
      />
    </div>
  );
};

const HEAD = 'px-2 py-2 text-start text-xs font-medium text-slate-500 dark:text-slate-400';

/** The departments most people left, beside how many work there now. */
export const LeftDepartments = ({
  rows,
  period,
}: {
  rows: readonly DepartmentFigures[];
  period: HrDashboardTurnoverDto['period'];
}): JSX.Element => {
  const { t, n, pct, name } = useWords();
  if (rows.length === 0) return <Nothing>{t('hrDashboard.nobodyLeft')}</Nothing>;
  const most = Math.max(...rows.map(({ left }) => left));
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[24rem] border-collapse text-sm">
        <thead>
          <tr className="border-b border-slate-200 dark:border-slate-800">
            <th scope="col" className={HEAD}>
              {t('hrDashboard.department')}
            </th>
            <th scope="col" className={HEAD}>
              {t('hrDashboard.employeesNow')}
            </th>
            <th scope="col" className={cn(HEAD, 'w-2/5')}>
              {t('hrDashboard.left')}
            </th>
            <th scope="col" className={HEAD}>
              {t('hrDashboard.turnover')}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ key, name: own, employees, left, listed }) => {
            const figure = (value: number, what: string, to: (of: FigureOf) => string) =>
              listed === null ? (
                n(value)
              ) : (
                <FigureLink to={to({ department: listed })} label={`${name(own)} · ${what}`}>
                  {n(value)}
                </FigureLink>
              );
            return (
              <tr
                key={key}
                data-department={key}
                className="border-b border-slate-100 last:border-0 dark:border-slate-800"
              >
                <th
                  scope="row"
                  className="px-2 py-2.5 text-start font-medium text-slate-800 dark:text-slate-100"
                >
                  {name(own)}
                </th>
                <td className="px-2 py-2.5 tabular-nums text-slate-700 dark:text-slate-200">
                  {figure(employees, t('hrDashboard.employeesNow'), (of) => employeesLink(of))}
                </td>
                <td className="px-2 py-2.5">
                  <span className="flex items-center gap-2">
                    <span
                      className="flex h-2 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
                      aria-hidden="true"
                    >
                      <span
                        className={cn('block h-full rounded-full', LEFT)}
                        style={{ width: `${(left * 100) / most}%` }}
                      />
                    </span>
                    <span className="w-8 font-semibold tabular-nums text-slate-900 dark:text-white">
                      {figure(left, t('hrDashboard.left'), (of) =>
                        employeesLink(of, { movement: leftIn(period) }),
                      )}
                    </span>
                  </span>
                </td>
                <td className="px-2 py-2.5 tabular-nums text-slate-700 dark:text-slate-200">
                  {pct(share(left, employees))}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
