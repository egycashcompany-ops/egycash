// «الفروع اليوم»: who came to each branch today, out of those due, and who joined or left it this
// month. Each number opens its people; the columns are the ones the reader may see.
import { type HrDashboardDayDto, type HrDashboardPeriodDto } from '@ecms/contracts';
import { cn } from '../../../../shared/lib/cn';
import { type SheetPick } from '../../attendance/sheet-buckets';
import {
  attendanceRate,
  employeesLink,
  hiredIn,
  leftIn,
  sheetLink,
  type BranchFigures,
  type FigureOf,
} from '../lib/hr-dashboard';
import { FigureLink } from './parts';
import { useWords, type Words } from './words';

type Part = Exclude<keyof HrDashboardDayDto, 'late' | 'onLeave'>;

/** The bar's parts in their order: together, everybody on the day's sheet. */
const PARTS: readonly { key: Part; show: SheetPick; fill: string }[] = [
  { key: 'came', show: 'came', fill: 'bg-emerald-500 dark:bg-emerald-400' },
  { key: 'off', show: 'off', fill: 'bg-brand-500 dark:bg-brand-400' },
  { key: 'notCome', show: 'notCome', fill: 'bg-amber-500 dark:bg-amber-400' },
  { key: 'unregistered', show: 'notCome', fill: 'bg-slate-300 dark:bg-slate-600' },
  { key: 'noSchedule', show: 'noSchedule', fill: 'bg-slate-500 dark:bg-slate-400' },
];

/** What a part is called: «لم يحضروا بعد» is said only while they still may. */
export const partLabel = (t: Words['t'], key: Part, stillExpected: boolean): string =>
  t(`hrDashboard.day.${key === 'notCome' && !stillExpected ? 'notRecorded' : key}`);

/** The people of one part, on the day's sheet. */
export const partLink = (of: FigureOf, key: Part, show: SheetPick): string =>
  sheetLink(of, show, key === 'notCome' ? 'any' : key === 'unregistered' ? 'none' : undefined);

const HEAD =
  'whitespace-nowrap px-3 py-2 text-start text-xs font-medium text-slate-500 dark:text-slate-400';
const CELL = 'px-3 py-2.5 tabular-nums text-slate-700 dark:text-slate-200';
/** Not on a phone: there only its green start would show, and every branch would look full. */
const BAR = 'max-sm:hidden';

const DayBar = ({
  day,
  label,
  n,
}: {
  day: HrDashboardDayDto;
  label: (key: Part) => string;
  n: Words['n'];
}): JSX.Element => {
  const all = PARTS.reduce((sum, { key }) => sum + day[key], 0);
  return (
    <span className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
      {PARTS.filter(({ key }) => day[key] > 0).map(({ key, fill }) => (
        <span
          key={key}
          data-part={key}
          title={`${label(key)}: ${n(day[key])}`}
          className={cn('block h-full', fill)}
          // A width is the one thing a class cannot say: it is the figure itself.
          style={{ width: `${(day[key] * 100) / all}%` }}
        />
      ))}
    </span>
  );
};

export const BranchTable = ({
  branches,
  whole,
  department,
  month,
  measured,
  stillExpected,
}: {
  branches: readonly BranchFigures[];
  whole: BranchFigures;
  department: FigureOf['department'];
  /** The month hired and left are of; absent where the reader may not see people. */
  month: HrDashboardPeriodDto | undefined;
  /** Hours are in force, so somebody can be late. */
  measured: boolean;
  stillExpected: boolean;
}): JSX.Element => {
  const { t, n, pct, name } = useWords();
  const label = (key: Part): string => partLabel(t, key, stillExpected);
  const day = whole.day;
  const parts = PARTS.filter(({ key }) => key !== 'noSchedule' || (day?.noSchedule ?? 0) > 0);
  const line = (row: BranchFigures): JSX.Element => {
    const everybody = row.branchId === null;
    const of: FigureOf = { branchId: row.branchId ?? undefined, department };
    const title = everybody ? t('hrDashboard.wholeCompany') : name(row.name);
    const figure = (value: number, to: string, what: string, className?: string): JSX.Element => (
      <td className={cn(CELL, className)}>
        <FigureLink to={to} label={`${title} · ${what}`}>
          {n(value)}
        </FigureLink>
      </td>
    );
    return (
      <tr
        key={row.branchId ?? 'whole'}
        data-branch={row.branchId ?? 'whole'}
        className={cn(
          'border-b border-slate-100 last:border-0 dark:border-slate-800',
          everybody && 'bg-slate-50 font-semibold dark:bg-slate-800/40',
        )}
      >
        <th
          scope="row"
          className={cn(
            'px-3 py-2.5 text-start text-slate-800 dark:text-slate-100',
            everybody ? 'font-semibold' : 'font-medium',
          )}
        >
          {title}
        </th>
        {row.people !== undefined &&
          figure(
            row.people.employees,
            employeesLink(of),
            t('hrDashboard.employees'),
            'font-semibold',
          )}
        {row.day !== undefined && (
          <>
            <td className={cn(CELL, 'font-semibold')}>{pct(attendanceRate(row.day))}</td>
            <td className={cn('w-[34%] px-3 py-2.5', BAR)}>
              <DayBar day={row.day} label={label} n={n} />
            </td>
            {figure(row.day.came, partLink(of, 'came', 'came'), label('came'))}
            {measured && figure(row.day.late, sheetLink(of, 'anyLate'), t('hrDashboard.day.late'))}
            {figure(row.day.notCome, partLink(of, 'notCome', 'notCome'), label('notCome'))}
            {figure(
              row.day.unregistered,
              partLink(of, 'unregistered', 'notCome'),
              label('unregistered'),
            )}
          </>
        )}
        {row.people !== undefined && month !== undefined && (
          <>
            {figure(
              row.people.hired,
              employeesLink(of, { movement: hiredIn(month) }),
              t('hrDashboard.hiredThisMonth'),
            )}
            {figure(
              row.people.left,
              employeesLink(of, { movement: leftIn(month) }),
              t('hrDashboard.leftThisMonth'),
            )}
          </>
        )}
      </tr>
    );
  };
  const heads: string[] = [
    t('hrDashboard.branch'),
    ...(whole.people === undefined ? [] : [t('hrDashboard.employees')]),
    ...(day === undefined
      ? []
      : [
          t('hrDashboard.rate'),
          t('hrDashboard.today'),
          label('came'),
          ...(measured ? [t('hrDashboard.day.late')] : []),
          label('notCome'),
          t('hrDashboard.day.unregisteredShort'),
        ]),
    ...(whole.people === undefined
      ? []
      : [t('hrDashboard.hiredThisMonth'), t('hrDashboard.leftThisMonth')]),
  ];
  return (
    <div className="space-y-3">
      {day !== undefined && (
        <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          {parts.map(({ key, show, fill }) => (
            <li key={key} className="flex items-center gap-2" data-legend={key}>
              <span className={cn('h-3 w-3 shrink-0 rounded-sm', fill)} aria-hidden="true" />
              <span className="text-slate-700 dark:text-slate-300">{label(key)}</span>
              <FigureLink
                to={partLink({ department }, key, show)}
                label={label(key)}
                className="font-semibold text-slate-900 dark:text-white"
              >
                {n(day[key])}
              </FigureLink>
            </li>
          ))}
        </ul>
      )}
      {/* The table is wider than a phone: it scrolls inside its own box, never the page. */}
      <div className="overflow-x-auto">
        <table
          className={cn(
            'w-full border-collapse text-sm',
            day !== undefined &&
              (whole.people === undefined ? 'sm:min-w-[40rem]' : 'sm:min-w-[56rem]'),
          )}
        >
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800">
              {heads.map((head) => (
                <th
                  key={head}
                  scope="col"
                  className={cn(HEAD, head === t('hrDashboard.today') && BAR)}
                >
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {branches.map(line)}
            {branches.length > 1 && line(whole)}
          </tbody>
        </table>
      </div>
    </div>
  );
};
