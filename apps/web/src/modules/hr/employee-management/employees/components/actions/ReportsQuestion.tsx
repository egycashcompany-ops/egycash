// «يجب أن تظهر رساله» — what happens to the people under somebody who moves or leaves (P-ORG-4 §4.5).
//
// Shown by every dialog that takes a manager away from their job: a promotion, a transfer, a change of
// operating branch, an exit and a failed probation. It is about the people the action would leave without
// a manager, which depends on where the employee goes: a colleague keeps the ones they share, and the new
// place may give some back. NOTHING IS CHOSEN FOR THE USER — each answer sends other people's requests
// somewhere, and the server refuses the action without one.
//
// It also says what nobody is asked about: people under OTHER managers who lose theirs, because the job
// comes to be held in a second branch.
import { useId, useState, type ReactNode } from 'react';
import {
  type Locale,
  type ManagerReportsDto,
  type ReportingPeopleDto,
  type ReportsDecision,
} from '@ecms/contracts';
import { useT } from '../../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../../store';
import { cn } from '../../../../../../shared/lib/cn';
import { localized } from '../../../../../../shared/lib/format';
import { pluralKey } from '../../../../../../shared/lib/plural';
import { SearchableSelect } from '../../../../../../shared/ui/SearchableSelect';
import { ErrorState } from '../../../../../../shared/ui/states/ErrorState';
import { type ManagerMove } from '../../api/employee-api';
import { useManagerReports } from '../../api/employee-queries';
import { EmployeeSearch, type PickedEmployee } from './EmployeeSearch';

type Answer = 'follow' | 'sameJob' | 'other' | 'vacant';

/** What the dialog's choices amount to; undefined while one is still to be made. */
export const decisionOf = (
  answer: Answer | null,
  sameJobId: string,
  other: PickedEmployee | null,
): ReportsDecision | undefined => {
  if (answer === 'follow') return { follow: true };
  if (answer === 'vacant') return { leaveVacant: true };
  if (answer === 'sameJob') return sameJobId === '' ? undefined : { toEmployeeId: sameJobId };
  if (answer === 'other') return other === null ? undefined : { toEmployeeId: other.id };
  return undefined;
};

const Choice = ({
  name,
  checked,
  onChoose,
  title,
  body,
  disabled = false,
  children,
}: {
  name: string;
  checked: boolean;
  onChoose: () => void;
  title: string;
  body: string;
  disabled?: boolean;
  children?: ReactNode;
}): JSX.Element => (
  <div
    className={cn(
      'rounded-lg border bg-white p-3 dark:bg-slate-900',
      checked ? 'border-brand-500' : 'border-slate-200 dark:border-slate-700',
      disabled && 'opacity-60',
    )}
  >
    <label className={cn('flex items-start gap-3', !disabled && 'cursor-pointer')}>
      <input
        type="radio"
        name={name}
        className="mt-1"
        checked={checked}
        disabled={disabled}
        onChange={onChoose}
      />
      <span className="min-w-0">
        <span className="block text-sm font-medium text-slate-800 dark:text-slate-100">
          {title}
        </span>
        <span className="block text-xs text-slate-500 dark:text-slate-400">{body}</span>
      </span>
    </label>
    {checked && children !== undefined && <div className="mt-2 ps-6">{children}</div>}
  </div>
);

/**
 * Who answers for them if the job stays vacant: the chart's own answer, never a promise about it. Where
 * their requests go is said by the lines only once those are in use.
 */
const useVacantBody = ({ ifVacant, isInUse }: ManagerReportsDto): string => {
  const { managers, receivers, toHrCount } = ifVacant;
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const names = ({ count, named }: ReportingPeopleDto): string => {
    const more = count - named.length;
    return [
      named.map((person) => person.name).join(` ${t('employees.reporting.or')} `),
      ...(more > 0 ? [t(pluralKey('employees.reporting.more', locale, more), { n: more })] : []),
    ].join(' ');
  };
  const parts: string[] = [];
  if (managers.count > 0) {
    parts.push(t('employees.reports.vacant.managers', { names: names(managers) }));
  }
  if (!isInUse) {
    if (parts.length === 0) parts.push(t('employees.reports.vacant.nobody'));
    return [...parts, t('employees.reports.vacant.byFile')].join(' ');
  }
  if (receivers.count > 0) {
    const key = parts.length === 0 ? 'receivers' : 'restReceivers';
    parts.push(t(`employees.reports.vacant.${key}`, { names: names(receivers) }));
  }
  if (toHrCount > 0) {
    parts.push(t(`employees.reports.vacant.${parts.length === 0 ? 'hr' : 'restHr'}`));
  }
  return parts.join(' ');
};

/** The people under other managers who lose theirs by it. */
const Elsewhere = ({ count, isInUse }: { count: number; isInUse: boolean }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  return (
    <p
      role="note"
      className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"
    >
      {t(pluralKey('employees.reports.elsewhere', locale, count), { n: count })}
      {isInUse && ` ${t('employees.reports.elsewhereUp')}`}
    </p>
  );
};

export const ReportsPanel = ({
  employeeId,
  reports,
  leaving,
  answer,
  onAnswer,
  sameJobId,
  onSameJob,
  other,
  onOther,
}: {
  employeeId: string;
  reports: ManagerReportsDto;
  /** They leave the company: nobody can follow them. */
  leaving: boolean;
  answer: Answer | null;
  onAnswer: (next: Answer) => void;
  sameJobId: string;
  onSameJob: (next: string) => void;
  other: PickedEmployee | null;
  onOther: (next: PickedEmployee | null) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const name = useId();
  const count = reports.asked.length;
  const vacantBody = useVacantBody(reports);
  const about = (person: ManagerReportsDto['asked'][number]): string =>
    [person.jobTitle, person.branch]
      .flatMap((unit) => (unit === null ? [] : [localized(unit, locale)]))
      .join(' · ');
  const choice = (key: Answer): { name: string; checked: boolean; onChoose: () => void } => ({
    name,
    checked: answer === key,
    onChoose: () => onAnswer(key),
  });
  return (
    <div
      role="radiogroup"
      aria-labelledby={`${name}-question`}
      aria-required
      className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/40"
    >
      <div className="text-sm text-amber-900 dark:text-amber-100">
        <p id={`${name}-question`} className="font-medium">
          {t(pluralKey('employees.reports.question', locale, count), { n: count })}
          <span aria-hidden className="text-red-600 dark:text-red-400">
            {' '}
            *
          </span>
        </p>
        <details className="mt-1 text-xs">
          <summary className="cursor-pointer underline">{t('employees.reports.show')}</summary>
          <ul className="mt-1 max-h-40 space-y-1 overflow-y-auto">
            {reports.asked.map((person) => (
              <li key={person.employeeId}>
                {person.name} <span className="opacity-70">{about(person)}</span>
              </li>
            ))}
          </ul>
        </details>
        {reports.keptCount > 0 && (
          <p className="mt-1 text-xs">
            {t(pluralKey('employees.reports.kept', locale, reports.keptCount), {
              n: reports.keptCount,
            })}
          </p>
        )}
        {reports.sharedCount > 0 && (
          <p className="mt-1 text-xs">
            {t(pluralKey('employees.reports.shared', locale, reports.sharedCount), {
              n: reports.sharedCount,
            })}
          </p>
        )}
      </div>
      {!leaving && (
        <Choice
          {...choice('follow')}
          title={t('employees.reports.follow')}
          body={t('employees.reports.followBody')}
        />
      )}
      <Choice
        {...choice('sameJob')}
        title={t('employees.reports.sameJob')}
        body={
          reports.otherHolders.length === 0
            ? t('employees.reports.sameJobNone')
            : t('employees.reports.sameJobBody')
        }
        disabled={reports.otherHolders.length === 0}
      >
        <SearchableSelect
          value={sameJobId}
          onChange={onSameJob}
          options={reports.otherHolders.map((person) => ({
            value: person.employeeId,
            label:
              person.branch === null
                ? person.name
                : `${person.name} — ${localized(person.branch, locale)}`,
          }))}
          ariaLabel={t('employees.reports.sameJob')}
        />
      </Choice>
      <Choice
        {...choice('other')}
        title={t('employees.reports.other')}
        body={t('employees.reports.otherBody')}
      >
        <EmployeeSearch
          value={other}
          onChange={onOther}
          exclude={employeeId}
          label={t('employees.reports.search')}
        />
      </Choice>
      <Choice {...choice('vacant')} title={t('employees.reports.vacant')} body={vacantBody} />
    </div>
  );
};

/**
 * The question for one dialog. `asks` is whether the action, as filled in, takes the employee from
 * their place, and `move` where to: null when they leave. The server decides for good whether an answer
 * was needed.
 */
export const useReportsQuestion = (
  employeeId: string,
  { asks, move }: { asks: boolean; move: ManagerMove | null },
): {
  panel: JSX.Element | null;
  /** Why the action cannot be sent yet: the text to say, or null. */
  problem: string | null;
  decision: ReportsDecision | undefined;
} => {
  const { data, isError, error, refetch } = useManagerReports(asks ? employeeId : '', move);
  const t = useT();
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [sameJobId, setSameJobId] = useState('');
  const [other, setOther] = useState<PickedEmployee | null>(null);
  // A read that failed says so, and does not hold back an action nobody may need to answer for: the
  // server refuses it when somebody does.
  if (asks && data === undefined && isError) {
    return {
      panel: (
        <ErrorState
          title={t('employees.reports.failed')}
          error={error}
          onRetry={() => void refetch()}
        />
      ),
      problem: null,
      decision: undefined,
    };
  }
  if (asks && data === undefined) {
    return { panel: null, problem: 'employees.reports.loading', decision: undefined };
  }
  if (!asks || data === undefined) return { panel: null, problem: null, decision: undefined };
  const elsewhere =
    data.elsewhereCount > 0 ? (
      <Elsewhere count={data.elsewhereCount} isInUse={data.isInUse} />
    ) : null;
  if (data.asked.length === 0) return { panel: elsewhere, problem: null, decision: undefined };
  const decision = decisionOf(answer, sameJobId, other);
  return {
    panel: (
      <>
        <ReportsPanel
          employeeId={employeeId}
          reports={data}
          leaving={move === null}
          answer={answer}
          onAnswer={setAnswer}
          sameJobId={sameJobId}
          onSameJob={setSameJobId}
          other={other}
          onOther={setOther}
        />
        {elsewhere}
      </>
    ),
    problem: decision === undefined ? 'employees.reports.required' : null,
    decision,
  };
};
