// «المدير المباشر» on a profile, as the server worked it out from the org chart (P-ORG-4 §4.8): who
// holds the job above, with their job and branch; «شاغر» when nobody does; or why there is nobody to
// name, so an empty line can be put right where it is wrong.
import { type EmployeeReportingDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { localized } from '../../../../../shared/lib/format';
import { pluralKey } from '../../../../../shared/lib/plural';

const NOTE = 'block text-xs text-slate-500 dark:text-slate-400';

export const DirectManager = ({ reporting }: { reporting: EmployeeReportingDto }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { managers, gap, superiorJob } = reporting;

  if (managers.count === 0) {
    return gap === 'vacant' ? (
      <>
        {t('employees.reporting.vacant')}
        {superiorJob !== null && <span className={NOTE}>{localized(superiorJob.job, locale)}</span>}
      </>
    ) : (
      <>—{gap !== null && <span className={NOTE}>{t(`employees.reporting.gap.${gap}`)}</span>}</>
    );
  }
  const more = managers.count - managers.named.length;
  return (
    <ul className="space-y-1">
      {managers.named.map((manager) => (
        <li key={manager.employeeId}>
          {manager.name}
          {reporting.source === 'personal' && (
            <span className="ms-2 rounded-full bg-brand-50 px-2 py-0.5 text-xs text-brand-700 dark:bg-brand-950/50 dark:text-brand-300">
              {t('employees.reporting.personal')}
            </span>
          )}
          <span className={NOTE}>
            {[manager.jobTitle, manager.branch]
              .flatMap((unit) => (unit === null ? [] : [localized(unit, locale)]))
              .join(' · ')}
          </span>
        </li>
      ))}
      {more > 0 && (
        <li className={NOTE}>
          {t(pluralKey('employees.reporting.more', locale, more), { n: more })}
        </li>
      )}
    </ul>
  );
};
