// Choosing people by name — a group's officers (employees), the direct managers its filter names
// (logins), and the employees it adds or excludes one by one.
//
// Written after Compliance's `PeoplePicker` (a search box over the module's OWN endpoint, results as
// buttons, every pick a chip), and kept as ONE box for both kinds so the editor's four pickers look
// and behave alike. Both search on the server, under the screen's own key and company-wide, so the
// browser never holds the staff list and a holder of the key needs nothing more to use them. A
// login chosen earlier and suspended since stays a chip, marked as such, until removed — a group
// whose officer quietly vanished from the editor would be saved without anybody deciding it.
//
// The officers picker lists every serving employee, with an account or without one: «كل الموظفين
// يظهروا .. واللى ملهوش حساب مفعل يظهر جنبه ليس لديه حساب مفعل بالأحمر واللى ليه حساب مفعل جنبه لديه
// حساب مفعل بالأخضر». One with no active account may still be named; the key reaches them once their
// account is active. The badge follows the name, as Compliance's picker writes it, and an officer
// who has stopped serving since is marked instead, until removed. Every person's job title is
// written too, in all three pickers — «عايز أزود المسمي الوظيفى لكل أسم بيظهر»: on a result row a
// second line under the name, as IT's `EmployeePicker` writes where a person works; on a chip,
// after the name in the chip's quieter tone, so a chip stays one line. A manager's is the one on
// the employee file their login is linked to. Where names are joined into a sentence (the group
// card, the editor's preview) `personLabel` writes each as «الاسم (المسمى)».
import { useState } from 'react';
import { useQuery, type QueryKey } from '@tanstack/react-query';
import {
  type Locale,
  type LocalizedString,
  type Paginated,
  type StatusOfficerNamedEmployeeDto,
  type StatusOfficerOfficerDto,
  type StatusOfficerPersonDto,
} from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { Badge } from '../../../../shared/ui/Badge';
import { SearchInput } from '../../../../shared/ui/SearchInput';
import { Spinner } from '../../../../shared/ui/Spinner';
import { CheckIcon, CloseIcon } from '../../../../shared/ui/icons';
import {
  searchStatusOfficerEmployees,
  searchStatusOfficerOfficers,
  searchStatusOfficerPeople,
  statusOfficerKeys,
} from '../api/status-officer-api';

const nameIn = (name: LocalizedString, locale: Locale): string =>
  locale === 'en' && name.en.trim() !== '' ? name.en : name.ar;

export const personName = (
  person: Pick<StatusOfficerPersonDto | StatusOfficerOfficerDto, 'name'>,
  locale: Locale,
): string => nameIn(person.name, locale);

type Titled = Pick<
  StatusOfficerPersonDto | StatusOfficerOfficerDto | StatusOfficerNamedEmployeeDto,
  'name' | 'jobTitle'
>;

/** The person's job title in the reader's language, Arabic when the English is empty; else null. */
export const jobTitleName = (person: Titled, locale: Locale): string | null =>
  person.jobTitle === null ? null : nameIn(person.jobTitle, locale);

/**
 * A name as a sentence lists it among others: «الاسم (المسمى)», as the family writes one fact after
 * each name of a list joined by «، » (HR announcements' preview sample); the name alone with no
 * title on file.
 */
export const personLabel = (person: Titled, locale: Locale): string => {
  const title = jobTitleName(person, locale);
  const name = nameIn(person.name, locale);
  return title === null ? name : `${name} (${title})`;
};

/** Green when the officer can sign in now, red when they cannot — on a row and on a chip alike. */
const AccountBadge = ({ officer }: { officer: StatusOfficerOfficerDto }): JSX.Element => {
  const t = useT();
  return officer.hasActiveAccount ? (
    <Badge size="sm" tone="success">
      {t('hr.statusOfficers.officers.accountActive')}
    </Badge>
  ) : (
    <Badge size="sm" tone="danger">
      {t('hr.statusOfficers.officers.accountInactive')}
    </Badge>
  );
};

interface Common<T> {
  value: T[];
  onChange: (next: T[]) => void;
  /** What the box says while nobody is chosen. */
  emptyText: string;
  /** The most the list may hold; further picks are not offered. */
  max: number;
}

interface Kind<T> {
  idOf: (item: T) => string;
  nameOf: (item: T, locale: Locale) => string;
  /** The second fact on a result row — a username, an employee code — written left to right. */
  detailOf: (item: T) => string | null;
  /** Whether a chip carries that fact too: two employees can share a name, two logins cannot. */
  detailOnChip: boolean;
  /** A chosen person no longer active, marked on their chip. */
  inactive: (item: T) => boolean;
  /** What that mark says. */
  inactiveText: string;
  /** A state written after the name, on a result row and on a chip (an officer's account). */
  badgeOf?: (item: T) => JSX.Element | null;
  /**
   * Who the person is, under the name on a result row and after it on a chip (their job title).
   * Null writes nothing.
   */
  subtitleOf: (item: T, locale: Locale) => string | null;
  keyOf: (term: string) => QueryKey;
  search: (term: string) => Promise<Paginated<T>>;
  placeholder: string;
  noResults: string;
}

const SearchPicker = <T,>({
  value,
  onChange,
  emptyText,
  max,
  idOf,
  nameOf,
  detailOf,
  detailOnChip,
  inactive,
  inactiveText,
  badgeOf,
  subtitleOf,
  keyOf,
  search: fetchPage,
  placeholder,
  noResults,
}: Common<T> & Kind<T>): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [search, setSearch] = useState('');
  const term = search.trim();
  const results = useQuery({
    queryKey: keyOf(term),
    queryFn: () => fetchPage(term),
    enabled: term !== '',
    staleTime: 30_000,
  });
  const rows = results.data?.items ?? [];
  const chosen = new Set(value.map(idOf));
  const full = value.length >= max;

  const toggle = (item: T): void => {
    const id = idOf(item);
    if (chosen.has(id)) onChange(value.filter((other) => idOf(other) !== id));
    else if (!full) onChange([...value, item]);
  };

  return (
    <div className="space-y-2">
      {value.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">{emptyText}</p>
      ) : (
        <ul className="flex flex-wrap gap-2" aria-label={t('hr.statusOfficers.people.chosen')}>
          {value.map((item) => {
            const detail = detailOnChip ? detailOf(item) : null;
            const subtitle = subtitleOf(item, locale);
            return (
              <li
                key={idOf(item)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 py-1 pe-1 ps-2.5 text-sm text-brand-800 dark:border-brand-900 dark:bg-brand-950/40 dark:text-brand-200"
              >
                <span>{nameOf(item, locale)}</span>
                {subtitle !== null && (
                  <span className="text-xs text-brand-700/80 dark:text-brand-300/80">
                    {subtitle}
                  </span>
                )}
                {detail !== null && (
                  <span
                    className="font-mono text-xs text-brand-700/80 dark:text-brand-300/80"
                    dir="ltr"
                  >
                    {detail}
                  </span>
                )}
                {inactive(item) ? <Badge size="sm">{inactiveText}</Badge> : badgeOf?.(item)}
                <button
                  type="button"
                  onClick={() => toggle(item)}
                  aria-label={`${t('common.remove')} — ${nameOf(item, locale)}`}
                  title={t('common.remove')}
                  className="rounded-md p-1 text-brand-700 hover:bg-brand-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 dark:text-brand-300 dark:hover:bg-brand-900/60"
                >
                  <CloseIcon className="h-3.5 w-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <SearchInput value={search} onChange={setSearch} placeholder={placeholder} />
      {term !== '' && (
        <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800">
          {results.isPending ? (
            <div className="grid place-items-center p-4">
              <Spinner />
            </div>
          ) : rows.length === 0 ? (
            <p className="p-4 text-sm text-slate-500 dark:text-slate-400">{noResults}</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((item) => {
                const id = idOf(item);
                const picked = chosen.has(id);
                const detail = detailOf(item);
                const subtitle = subtitleOf(item, locale);
                return (
                  <li key={id}>
                    <button
                      type="button"
                      aria-pressed={picked}
                      disabled={!picked && full}
                      onClick={() => toggle(item)}
                      className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-start text-sm hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-slate-800/60 ${
                        picked
                          ? 'bg-brand-50 font-medium text-brand-700 dark:bg-brand-950/40 dark:text-brand-300'
                          : 'text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        {picked && <CheckIcon className="h-4 w-4 shrink-0" />}
                        <span className="flex min-w-0 flex-col gap-0.5">
                          <span className="flex items-center gap-2">
                            <span>{nameOf(item, locale)}</span>
                            {badgeOf?.(item)}
                          </span>
                          {subtitle !== null && (
                            <span className="text-xs text-slate-500 dark:text-slate-400">
                              {subtitle}
                            </span>
                          )}
                        </span>
                      </span>
                      {detail !== null && (
                        <span
                          className="font-mono text-xs text-slate-500 dark:text-slate-400"
                          dir="ltr"
                        >
                          {detail}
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

/** Serving employees, with or without an account: a group's officers. */
export const OfficersPicker = (props: Common<StatusOfficerOfficerDto>): JSX.Element => {
  const t = useT();
  return (
    <SearchPicker
      {...props}
      idOf={(officer) => officer.employeeId}
      nameOf={personName}
      detailOf={(officer) => officer.code}
      detailOnChip
      inactive={(officer) => !officer.isServing}
      inactiveText={t('hr.statusOfficers.officers.notServing')}
      badgeOf={(officer) => <AccountBadge officer={officer} />}
      subtitleOf={jobTitleName}
      keyOf={statusOfficerKeys.officers}
      search={searchStatusOfficerOfficers}
      placeholder={t('hr.statusOfficers.employees.placeholder')}
      noResults={t('hr.statusOfficers.employees.noResults')}
    />
  );
};

/** Active employee logins: the managers a group's filter names. */
export const PeoplePicker = (props: Common<StatusOfficerPersonDto>): JSX.Element => {
  const t = useT();
  return (
    <SearchPicker
      {...props}
      idOf={(person) => person.userId}
      nameOf={personName}
      detailOf={(person) => person.username}
      detailOnChip={false}
      inactive={(person) => !person.isActive}
      inactiveText={t('hr.statusOfficers.people.suspended')}
      subtitleOf={jobTitleName}
      keyOf={statusOfficerKeys.people}
      search={searchStatusOfficerPeople}
      placeholder={t('hr.statusOfficers.people.placeholder')}
      noResults={t('hr.statusOfficers.people.noResults')}
    />
  );
};

/** Employed staff: the employees a group adds or excludes by name. */
export const EmployeesPicker = (props: Common<StatusOfficerNamedEmployeeDto>): JSX.Element => {
  const t = useT();
  return (
    <SearchPicker
      {...props}
      idOf={(employee) => employee.id}
      nameOf={(employee, locale) => nameIn(employee.name, locale)}
      detailOf={(employee) => employee.code}
      detailOnChip
      inactive={() => false}
      inactiveText=""
      subtitleOf={jobTitleName}
      keyOf={statusOfficerKeys.employees}
      search={searchStatusOfficerEmployees}
      placeholder={t('hr.statusOfficers.employees.placeholder')}
      noResults={t('hr.statusOfficers.employees.noResults')}
    />
  );
};
