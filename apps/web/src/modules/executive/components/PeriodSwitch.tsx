// «اليوم · آخر ٧ أيام · آخر ٣٠ يومًا» — one of three, always one. A switch and not a drop-down: the
// three are the whole question, and the one being read should be seen without opening anything.
import { EXECUTIVE_PERIODS, EXECUTIVE_PERIOD_DAYS, type ExecutivePeriod } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { cn } from '../../../shared/lib/cn';

export const PeriodSwitch = ({
  value,
  onChange,
}: {
  value: ExecutivePeriod;
  onChange: (period: ExecutivePeriod) => void;
}): JSX.Element => {
  const t = useT();
  return (
    <div
      role="group"
      aria-label={t('executive.period.label')}
      className="flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900"
    >
      {EXECUTIVE_PERIODS.map((period) => (
        <button
          key={period}
          type="button"
          aria-pressed={period === value}
          onClick={() => onChange(period)}
          className={cn(
            'h-7 whitespace-nowrap rounded-md px-3 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600/40',
            period === value
              ? 'bg-brand-600 font-medium text-white'
              : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
          )}
        >
          {t(`executive.period.${period}`, { days: EXECUTIVE_PERIOD_DAYS[period] })}
        </button>
      ))}
    </div>
  );
};
