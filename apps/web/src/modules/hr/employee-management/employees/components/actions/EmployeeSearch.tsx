// One employee found by name or code — the manager a personnel action names. It offers whom the server
// accepts as one: somebody serving, so not suspended, and nobody of the outside people («موظفين
// خارجيين»), who are registered for custody only.
import { useState } from 'react';
import { EMPLOYEE_ORIGINS, SERVING_STATUSES } from '@ecms/contracts';
import { useT } from '../../../../../../platform/localization/useT';
import { SearchInput } from '../../../../../../shared/ui/SearchInput';
import { useEmployees } from '../../api/employee-queries';

const MANAGERS = {
  status: [...SERVING_STATUSES],
  origin: EMPLOYEE_ORIGINS.filter((origin) => origin !== 'external'),
  pageSize: 8,
};

/** The employee chosen, with what the dialog shows of them. */
export interface PickedEmployee {
  id: string;
  code: string;
  name: string;
}

export const EmployeeSearch = ({
  value,
  onChange,
  exclude,
  label,
}: {
  value: PickedEmployee | null;
  onChange: (next: PickedEmployee | null) => void;
  /** Somebody who cannot be the answer: the employee the action is about. */
  exclude: string;
  label: string;
}): JSX.Element => {
  const t = useT();
  const [term, setTerm] = useState('');
  const searching = term.trim().length >= 2;
  const found = useEmployees({ search: term.trim(), ...MANAGERS }, searching);
  if (value !== null) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900">
        <span className="min-w-0">
          {value.name}{' '}
          <span className="font-mono text-xs text-slate-500" dir="ltr">
            {value.code}
          </span>
        </span>
        <button
          type="button"
          className="shrink-0 text-xs text-red-600 hover:underline dark:text-red-400"
          onClick={() => onChange(null)}
        >
          {t('common.remove')}
        </button>
      </div>
    );
  }
  const items = (found.data?.items ?? []).filter((employee) => employee.id !== exclude);
  return (
    <div className="space-y-2">
      <SearchInput value={term} onChange={setTerm} placeholder={label} />
      {searching && found.data !== undefined && (
        <ul className="max-h-40 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-700 dark:bg-slate-900">
          {items.length === 0 && (
            <li className="px-3 py-2 text-sm text-slate-500">{t('common.noResults')}</li>
          )}
          {items.map((employee) => (
            <li key={employee.id}>
              <button
                type="button"
                className="w-full px-3 py-2 text-start text-sm hover:bg-slate-50 dark:hover:bg-slate-800"
                onClick={() => {
                  onChange({
                    id: employee.id,
                    code: employee.code,
                    name: employee.personal.fullNameAr,
                  });
                  setTerm('');
                }}
              >
                {employee.personal.fullNameAr}{' '}
                <span className="font-mono text-xs text-slate-500" dir="ltr">
                  {employee.code}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
