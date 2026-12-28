// «آخر الحركات»: the latest people hired, moved, confirmed or gone, each opening their file.
import { type ComponentProps } from 'react';
import { Link } from 'react-router-dom';
import {
  EMPLOYEE_EXIT_TYPES,
  addDaysYmd,
  cairoYmd,
  type EmployeeExitType,
  type HrDashboardMoveDto,
  type HrDashboardMoveType,
} from '@ecms/contracts';
import { Badge } from '../../../../shared/ui/Badge';
import { formatDate } from '../../../../shared/lib/format';
import { Nothing } from './parts';
import { useWords, type Words } from './words';

/** How somebody left, or `null`. Not passing probation ends the employment as a termination. */
const exitOf = (type: HrDashboardMoveType): EmployeeExitType | null =>
  type === 'probationFail'
    ? 'termination'
    : (EMPLOYEE_EXIT_TYPES.find((exit) => exit === type) ?? null);

const toneOf = (type: HrDashboardMoveType): NonNullable<ComponentProps<typeof Badge>['tone']> => {
  if (exitOf(type) !== null) return 'warning';
  return type === 'hire' || type === 'rehire' ? 'success' : 'info';
};

/** «استقالة · سائق نقل أموال · فرع الجيزة», «من طنطا إلى المنصورة». */
const detail = (move: HrDashboardMoveDto, { t, name }: Words): string => {
  if (move.moved !== null) {
    return t('hrDashboard.moves.fromTo', {
      from: name(move.moved.from),
      to: name(move.moved.to),
    });
  }
  const exit = exitOf(move.type);
  return [
    ...(exit === null ? [] : [t(`employees.exitType.${exit}`)]),
    ...(move.jobTitle === null ? [] : [name(move.jobTitle)]),
    ...(move.branch === null ? [] : [name(move.branch)]),
  ].join(' · ');
};

export const Moves = ({ moves }: { moves: readonly HrDashboardMoveDto[] }): JSX.Element => {
  const words = useWords();
  const { t, locale } = words;
  if (moves.length === 0) return <Nothing>{t('hrDashboard.moves.none')}</Nothing>;
  const today = cairoYmd(new Date());
  const day = (date: string): string => {
    if (date === today) return t('hrDashboard.today');
    if (date === addDaysYmd(today, -1)) return t('hrDashboard.yesterday');
    return formatDate(`${date}T00:00:00.000Z`, locale, { dateStyle: 'medium', timeZone: 'UTC' });
  };
  return (
    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
      {moves.map((move) => (
        <li key={move.id} className="flex items-start gap-3 py-2.5" data-move={move.type}>
          <span className="mt-0.5 w-24 shrink-0">
            <Badge tone={toneOf(move.type)} size="sm">
              {t(`hrDashboard.moves.${exitOf(move.type) === null ? move.type : 'left'}`)}
            </Badge>
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <Link
              to={`/employees/${move.employeeId}`}
              className="truncate text-sm font-medium text-slate-800 hover:text-brand-700 hover:underline dark:text-slate-100 dark:hover:text-brand-300"
            >
              {move.fullNameAr}
            </Link>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {detail(move, words)}
            </span>
          </span>
          <span className="shrink-0 whitespace-nowrap text-xs text-slate-500 dark:text-slate-400">
            {day(move.date)}
          </span>
        </li>
      ))}
    </ul>
  );
};
