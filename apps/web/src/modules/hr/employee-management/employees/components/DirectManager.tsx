// «المدير المباشر» on a profile, as the server worked it out from the org chart (P-ORG-4 §4.8): who
// holds the jobs above, with their job and branch; «شاغر» when nobody does; or why there is nobody to
// name, so an empty line can be put right where it is wrong. Under it, once requests go by the chart,
// who receives them when it is not the manager: a vacant job or one with no account passes them up.
import { type EmployeeReportingDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { localized } from '../../../../../shared/lib/format';
import { pluralKey } from '../../../../../shared/lib/plural';

const NOTE = 'block text-xs text-slate-500 dark:text-slate-400';

/** «يستقبل طلباته»: null when the managers themselves do, or the lines are not in use. */
const HandledBy = ({
  handledBy,
}: {
  handledBy: EmployeeReportingDto['handledBy'];
}): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  if (handledBy === null) return null;
  const more = handledBy.count - handledBy.named.length;
  // Any of them may decide, as the chart's preview words it.
  const names = handledBy.named
    .map((person) => person.name)
    .join(` ${t('employees.reporting.or')} `);
  return (
    <span className={NOTE}>
      {handledBy.count === 0
        ? t('employees.reporting.handledByHr')
        : t('employees.reporting.handledBy', { names })}
      {more > 0 && ` ${t(pluralKey('employees.reporting.more', locale, more), { n: more })}`}
    </span>
  );
};

export const DirectManager = ({ reporting }: { reporting: EmployeeReportingDto }): JSX.Element => (
  <>
    <Managers reporting={reporting} />
    <HandledBy handledBy={reporting.handledBy} />
  </>
);

const Managers = ({ reporting }: { reporting: EmployeeReportingDto }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { managers, gap, superiorJobs } = reporting;

  if (managers.count === 0) {
    return gap === 'vacant' ? (
      <>
        {t('employees.reporting.vacant')}
        {/* Two of the jobs above may share a title, in two sections: it is said once. */}
        {[...new Set(superiorJobs.map(({ job }) => localized(job, locale)))].map((job) => (
          <span key={job} className={NOTE}>
            {job}
          </span>
        ))}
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
