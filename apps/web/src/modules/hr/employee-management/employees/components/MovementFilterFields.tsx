// When somebody was hired and when they left, by what kind of exit, and after how long: offered where
// the list holds people who left, and wherever one of them is already narrowing it.
import {
  EMPLOYEE_EXIT_TYPES,
  EMPLOYEE_SERVICE_BANDS,
  type EmployeeExitType,
  type EmployeeServiceBand,
} from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { Input } from '../../../../../shared/ui/form';
import { MultiSelect } from '../../../../../shared/ui/MultiSelect';
import { type MovementFilters } from '../lib/follow-up-filters';

const Between = ({
  label,
  from,
  to,
  onFrom,
  onTo,
}: {
  label: string;
  from: string;
  to: string;
  onFrom: (day: string) => void;
  onTo: (day: string) => void;
}): JSX.Element => {
  const t = useT();
  return (
    <div
      role="group"
      aria-label={label}
      className="flex items-center gap-1.5 max-sm:w-full max-sm:flex-wrap text-sm text-slate-500 dark:text-slate-400"
    >
      <span className="whitespace-nowrap">{label}</span>
      <Input
        type="date"
        value={from}
        onChange={(e) => onFrom(e.target.value)}
        aria-label={`${label}: ${t('employees.filters.from')}`}
        dir="ltr"
        className="w-auto"
      />
      <span>{t('employees.filters.to')}</span>
      <Input
        type="date"
        value={to}
        onChange={(e) => onTo(e.target.value)}
        aria-label={`${label}: ${t('employees.filters.to')}`}
        dir="ltr"
        className="w-auto"
      />
    </div>
  );
};

export const MovementFilterFields = ({
  value,
  onChange,
}: {
  value: MovementFilters;
  onChange: (next: MovementFilters) => void;
}): JSX.Element => {
  const t = useT();
  return (
    <>
      <Between
        label={t('employees.filters.hiredBetween')}
        from={value.hiredFrom}
        to={value.hiredTo}
        onFrom={(hiredFrom) => onChange({ ...value, hiredFrom })}
        onTo={(hiredTo) => onChange({ ...value, hiredTo })}
      />
      <Between
        label={t('employees.filters.leftBetween')}
        from={value.leftFrom}
        to={value.leftTo}
        onFrom={(leftFrom) => onChange({ ...value, leftFrom })}
        onTo={(leftTo) => onChange({ ...value, leftTo })}
      />
      <MultiSelect
        label={t('employees.filters.exitType')}
        value={value.exitTypes}
        onChange={(next) => onChange({ ...value, exitTypes: next as EmployeeExitType[] })}
        options={EMPLOYEE_EXIT_TYPES.map((type) => ({
          value: type,
          label: t(`employees.exitType.${type}`),
        }))}
      />
      <MultiSelect
        label={t('employees.filters.service')}
        value={value.service}
        onChange={(next) => onChange({ ...value, service: next as EmployeeServiceBand[] })}
        options={EMPLOYEE_SERVICE_BANDS.map((band) => ({
          value: band,
          label: t(`employees.serviceBand.${band}`),
        }))}
      />
    </>
  );
};
