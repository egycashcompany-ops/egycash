// «كان {n} موظفًا يتبعون هذه الوظيفة. هل يعودون إليها؟» (P-ORG-4 §4.5, Q-RL-3).
//
// On the profile of whoever holds a job again whose people were given to somebody else when it was left:
// the page a promotion or a hire is recorded on, and the one HR's notice opens. It stands there until it
// is answered. Either answer is final, so neither is drawn as the one to press.
import { type Locale, type ReturningReportsDto } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { Button } from '../../../../../shared/ui/Button';
import { toast } from '../../../../../shared/ui/toast/toast-store';
import { localized } from '../../../../../shared/lib/format';
import { pluralKey } from '../../../../../shared/lib/plural';
import { useAnswerReturningReports, useReturningReports } from '../api/employee-queries';

export const ReturningQuestion = ({
  reports,
  pending,
  onAnswer,
}: {
  reports: ReturningReportsDto;
  pending: boolean;
  onAnswer: (back: boolean) => void;
}): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { people, managers } = reports;
  if (people.length === 0) return null;
  return (
    <section
      aria-label={t('employees.returning.label')}
      className="mb-4 space-y-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"
    >
      <p className="font-medium">
        {t(pluralKey('employees.returning.question', locale, people.length), { n: people.length })}
      </p>
      <p className="text-xs">
        {t('employees.returning.now', {
          managers: managers.named.map((manager) => manager.name).join('، '),
        })}
      </p>
      <details className="text-xs">
        <summary className="cursor-pointer underline">{t('employees.reports.show')}</summary>
        <ul className="mt-1 max-h-40 space-y-1 overflow-y-auto">
          {people.map((person) => (
            <li key={person.employeeId}>
              {person.name}{' '}
              <span className="opacity-70">
                {[person.jobTitle, person.branch]
                  .flatMap((name) => (name === null ? [] : [localized(name, locale)]))
                  .join(' · ')}
              </span>
            </li>
          ))}
        </ul>
      </details>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" disabled={pending} onClick={() => onAnswer(true)}>
          {t('employees.returning.yes')}
        </Button>
        <Button size="sm" variant="secondary" disabled={pending} onClick={() => onAnswer(false)}>
          {t('employees.returning.no')}
        </Button>
      </div>
    </section>
  );
};

/** Shown to whoever may answer it (`<Can>` on the page); the server asks the key again. */
export const ReturningReports = ({ employeeId }: { employeeId: string }): JSX.Element | null => {
  const t = useT();
  const reports = useReturningReports(employeeId);
  const answer = useAnswerReturningReports(employeeId);
  if (reports.data === undefined) return null;
  return (
    <ReturningQuestion
      reports={reports.data}
      pending={answer.isPending}
      onAnswer={(back) =>
        answer.mutate(back, {
          onSuccess: ({ count }) =>
            toast.success(
              t(
                count === 0
                  ? 'employees.returning.answered'
                  : back
                    ? 'employees.returning.returned'
                    : 'employees.returning.kept',
              ),
            ),
        })
      }
    />
  );
};
