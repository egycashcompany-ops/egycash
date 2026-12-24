// The employment half of the story: hired, left, hired again, and why they left.
import { Link } from 'react-router-dom';
import { type EmployeeDto } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { formatDate } from '../../../../shared/lib/format';
import { EmploymentView } from '../../employee-management/employees/components/EmploymentView';
import { Chapter, type Stop } from './Road';

export const EmployeeStory = ({ employee }: { employee: EmployeeDto }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((s) => s.locale.locale);
  const periods =
    employee.employmentPeriods.length > 0
      ? employee.employmentPeriods
      : [{ hiredAt: employee.hiredAt, exitedAt: null, exitType: null }];
  const stops = periods.flatMap((period, index): Stop[] => {
    const last = index === periods.length - 1;
    const exitedAt = period.exitedAt ?? (last ? (employee.exit?.effectiveDate ?? null) : null);
    const exitType = period.exitType ?? (last ? (employee.exit?.type ?? null) : null);
    return [
      {
        id: `hired-${String(index)}`,
        title: t(index === 0 ? 'inquiry.hired' : 'inquiry.rehired'),
        tone: 'ok',
        at: formatDate(period.hiredAt, locale),
      },
      ...(exitedAt === null
        ? []
        : [
            {
              id: `left-${String(index)}`,
              title: t('employees.exit.title'),
              tone: 'off' as const,
              result: exitType === null ? undefined : t(`employees.exitType.${exitType}`),
              at: formatDate(exitedAt, locale),
              reason: last ? (employee.exit?.reason ?? null) : null,
            },
          ]),
    ];
  });
  return (
    <Chapter
      of="employees"
      actions={
        <Link to={`/employees/${employee.id}`} className="iq-link">
          {t('inquiry.openFile')}
        </Link>
      }
      stops={stops}
    >
      <div className="iq-body border-t border-slate-200 dark:border-slate-700">
        <EmploymentView
          employment={employee.employment}
          placement={employee.placement}
          reporting={employee.reporting}
          compensationVisible={employee.compensationVisible}
        />
      </div>
    </Chapter>
  );
};
