// Who sees a folder — «مين من الشركة ليه الأحقية أنه يشوف الفولدر دا». Written after Administrative
// Affairs' `EmployeePicker` (a search box over the module's OWN endpoint, results as buttons, the
// pick as a chip), for several people at once: every chosen person is a chip, and a pick leaves the
// search open for the next.
//
// It searches the server — `/compliance/people`, every employee who works for the company — and the
// browser never holds the staff list. Beside every name, whether they can sign in: «كل الموظفين
// يظهروا .. واللى ملهوش حساب مفعل يظهر جنبه ليس لديه حساب مفعل بالأحمر واللى ليه حساب مفعل جنبه لديه
// حساب مفعل بالأخضر». One with no active account may still be chosen: the folder reaches them once
// their account is active. The badge sits after the name and the code at the far end, as IT's
// `TechnicianPicker` writes a person's state in its rows; a chip carries the code too, since two
// employees can share a name.
//
// And each person's job title — «عايز أزود المسمي الوظيفى لكل أسم بيظهر»: on a result row a second
// line under the name, as IT's `EmployeePicker` writes where a person works; on a chip, after the
// name in the chip's quieter tone, so a chip stays one line. Where names are joined into a sentence
// (a folder's «مشارك مع») `personLabel` writes each as «الاسم (المسمى)».
import { useState } from 'react';
import { type CompliancePersonDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Badge } from '../../../shared/ui/Badge';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { Spinner } from '../../../shared/ui/Spinner';
import { CheckIcon, CloseIcon } from '../../../shared/ui/icons';
import { usePeopleSearch } from '../api/compliance-queries';

export const personName = (person: CompliancePersonDto): string => person.name;

/** The person's job title in the reader's language — Arabic when the English is blank. */
export const jobTitleName = (person: CompliancePersonDto, locale: Locale): string | null => {
  if (person.jobTitle === null) return null;
  return locale === 'en' && person.jobTitle.en.trim() !== ''
    ? person.jobTitle.en
    : person.jobTitle.ar;
};

/**
 * A name as a sentence lists it among others: «الاسم (المسمى)», as the family writes one fact after
 * each name of a list joined by «، » (HR announcements' preview sample); the name alone with no
 * title on file.
 */
export const personLabel = (person: CompliancePersonDto, locale: Locale): string => {
  const title = jobTitleName(person, locale);
  return title === null ? personName(person) : `${personName(person)} (${title})`;
};

/** Green when the person can sign in now, red when they cannot — on a row and on a chip alike. */
export const AccountBadge = ({ person }: { person: CompliancePersonDto }): JSX.Element => {
  const t = useT();
  return person.hasActiveAccount ? (
    <Badge size="sm" tone="success">
      {t('compliance.people.accountActive')}
    </Badge>
  ) : (
    <Badge size="sm" tone="danger">
      {t('compliance.people.accountInactive')}
    </Badge>
  );
};

const Code = ({ person, className }: { person: CompliancePersonDto; className: string }) => (
  <span className={`font-mono text-xs ${className}`} dir="ltr">
    {person.code}
  </span>
);

/** The person's job title, or nothing when none is on file. */
const JobTitle = ({
  person,
  className,
}: {
  person: CompliancePersonDto;
  className: string;
}): JSX.Element | null => {
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const title = jobTitleName(person, locale);
  return title === null ? null : <span className={`text-xs ${className}`}>{title}</span>;
};

export const PeoplePicker = ({
  value,
  onChange,
}: {
  value: CompliancePersonDto[];
  onChange: (next: CompliancePersonDto[]) => void;
}): JSX.Element => {
  const t = useT();
  const [search, setSearch] = useState('');
  const results = usePeopleSearch(search, true);
  const rows = results.data?.items ?? [];
  const chosen = new Set(value.map((person) => person.employeeId));

  const toggle = (person: CompliancePersonDto): void => {
    onChange(
      chosen.has(person.employeeId)
        ? value.filter((p) => p.employeeId !== person.employeeId)
        : [...value, person],
    );
  };

  return (
    <div className="space-y-2">
      {value.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400" data-people-none="">
          {t('compliance.people.none')}
        </p>
      ) : (
        <ul className="flex flex-wrap gap-2" aria-label={t('compliance.people.chosen')}>
          {value.map((person) => (
            <li
              key={person.employeeId}
              className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 py-1 pe-1 ps-2.5 text-sm text-brand-800 dark:border-brand-900 dark:bg-brand-950/40 dark:text-brand-200"
            >
              <span>{personName(person)}</span>
              <JobTitle person={person} className="text-brand-700/80 dark:text-brand-300/80" />
              <Code person={person} className="text-brand-700/80 dark:text-brand-300/80" />
              {person.isEmployed ? (
                <AccountBadge person={person} />
              ) : (
                <Badge size="sm">{t('compliance.people.exited')}</Badge>
              )}
              <button
                type="button"
                onClick={() => toggle(person)}
                aria-label={`${t('common.remove')} — ${personName(person)}`}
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
        placeholder={t('compliance.people.placeholder')}
      />
      {search.trim() !== '' && (
        <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800">
          {results.isPending ? (
            <div className="grid place-items-center p-4">
              <Spinner />
            </div>
          ) : rows.length === 0 ? (
            <p className="p-4 text-sm text-slate-500 dark:text-slate-400">
              {t('compliance.people.noResults')}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((person) => {
                const picked = chosen.has(person.employeeId);
                return (
                  <li key={person.employeeId}>
                    <button
                      type="button"
                      aria-pressed={picked}
                      onClick={() => toggle(person)}
                      className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-start text-sm hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 dark:hover:bg-slate-800/60 ${
                        picked
                          ? 'bg-brand-50 font-medium text-brand-700 dark:bg-brand-950/40 dark:text-brand-300'
                          : 'text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        {picked && <CheckIcon className="h-4 w-4 shrink-0" />}
                        <span className="flex min-w-0 flex-col gap-0.5">
                          <span className="flex items-center gap-2">
                            <span>{personName(person)}</span>
                            <AccountBadge person={person} />
                          </span>
                          <JobTitle
                            person={person}
                            className="text-slate-500 dark:text-slate-400"
                          />
                        </span>
                      </span>
                      <Code person={person} className="text-slate-500 dark:text-slate-400" />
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
