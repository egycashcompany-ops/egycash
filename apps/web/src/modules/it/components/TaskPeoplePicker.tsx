// Who a task goes to — «وطبعاً بختار الموظف اللى بيقوم بالدور دا او اكتر من واحد». Written after
// compliance's `PeoplePicker` (itself a per-module copy of Administrative Affairs' `EmployeePicker`):
// a search box over the module's OWN endpoint, results as buttons, every chosen person a chip, and a
// pick leaves the search open for the next (docs/12-planning/it-employee-tasks-design.md §3.5, §5.2).
//
// It searches the server — `GET /it/employee-tasks/people`, the active employee logins the reader's
// assign key reaches, never the reader — and shows each with their employee code, so two people of
// one name can be told apart. The browser never holds the staff list. Someone already on the task
// whose login was since suspended stays a chip, marked «الحساب موقوف», until taken off.
import { useState } from 'react';
import {
  IT_EMPLOYEE_TASK_ASSIGNEES_MAX,
  type ItEmployeeTaskPersonDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Badge } from '../../../shared/ui/Badge';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { Spinner } from '../../../shared/ui/Spinner';
import { CheckIcon, CloseIcon } from '../../../shared/ui/icons';
import { formatNumber } from '../../../shared/lib/format';
import { useEmployeeTaskPeople } from '../api/employee-tasks-api';
import { personName } from '../lib/employee-tasks';

/** One chosen person: the picker's row, and «الحساب موقوف» for a login no longer active. */
export interface TaskPerson extends ItEmployeeTaskPersonDto {
  suspended?: boolean;
}

export const TaskPeoplePicker = ({
  value,
  onChange,
  invalid = false,
}: {
  value: TaskPerson[];
  onChange: (next: TaskPerson[]) => void;
  invalid?: boolean;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [search, setSearch] = useState('');
  const results = useEmployeeTaskPeople(search, true);
  const rows = results.data?.items ?? [];
  const chosen = new Set(value.map((person) => person.userId));
  const full = value.length >= IT_EMPLOYEE_TASK_ASSIGNEES_MAX;

  const toggle = (person: TaskPerson): void => {
    if (chosen.has(person.userId)) {
      onChange(value.filter((p) => p.userId !== person.userId));
    } else if (!full) {
      onChange([...value, person]);
    }
  };

  return (
    <div className="space-y-2" data-task-people="">
      {value.length === 0 ? (
        <p
          className={`text-sm ${invalid ? 'text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-slate-400'}`}
          data-task-people-none=""
        >
          {t('it.employeeTasks.people.none')}
        </p>
      ) : (
        <ul className="flex flex-wrap gap-2" aria-label={t('it.employeeTasks.people.chosen')}>
          {value.map((person) => (
            <li
              key={person.userId}
              data-task-person={person.userId}
              className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 py-1 pe-1 ps-2.5 text-sm text-brand-800 dark:border-brand-900 dark:bg-brand-950/40 dark:text-brand-200"
            >
              <span>{personName(person.name, locale)}</span>
              {person.code !== null && (
                <span
                  className="font-mono text-xs text-brand-700/80 dark:text-brand-300/80"
                  dir="ltr"
                >
                  {person.code}
                </span>
              )}
              {person.suspended === true && (
                <Badge size="sm" tone="danger">
                  {t('it.employeeTasks.suspended')}
                </Badge>
              )}
              <button
                type="button"
                onClick={() => toggle(person)}
                aria-label={`${t('common.remove')} — ${personName(person.name, locale)}`}
                title={t('common.remove')}
                className="rounded-md p-1 text-brand-700 hover:bg-brand-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 dark:text-brand-300 dark:hover:bg-brand-900/60"
              >
                <CloseIcon className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <SearchInput
        value={search}
        onChange={setSearch}
        ariaLabel={t('it.employeeTasks.people.placeholder')}
        placeholder={t('it.employeeTasks.people.placeholder')}
      />
      <p className="text-xs text-slate-500 dark:text-slate-400" data-task-people-hint="">
        {t('it.employeeTasks.pickerHint')}
        {' · '}
        {t('it.employeeTasks.people.max', {
          count: formatNumber(IT_EMPLOYEE_TASK_ASSIGNEES_MAX, locale),
        })}
      </p>
      {search.trim() !== '' && (
        <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800">
          {results.isPending ? (
            <div className="grid place-items-center p-4">
              <Spinner />
            </div>
          ) : rows.length === 0 ? (
            <p className="p-4 text-sm text-slate-500 dark:text-slate-400">
              {t('it.employeeTasks.people.noResults')}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((person) => {
                const picked = chosen.has(person.userId);
                return (
                  <li key={person.userId}>
                    <button
                      type="button"
                      aria-pressed={picked}
                      disabled={!picked && full}
                      onClick={() => toggle(person)}
                      className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-start text-sm hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-slate-800/60 ${
                        picked
                          ? 'bg-brand-50 font-medium text-brand-700 dark:bg-brand-950/40 dark:text-brand-300'
                          : 'text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        {picked && <CheckIcon className="h-4 w-4" />}
                        {personName(person.name, locale)}
                      </span>
                      {person.code !== null && (
                        <span
                          className="font-mono text-xs text-slate-500 dark:text-slate-400"
                          dir="ltr"
                        >
                          {person.code}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
