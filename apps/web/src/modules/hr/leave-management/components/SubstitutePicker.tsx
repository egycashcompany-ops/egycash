// The colleague the manager names as the substitute (leave design §17): the ones of the employee's
// branch who are free on those days, under their departments. With nobody free it says so, and that
// the leave can be approved as it is.
import { type LeaveSubstituteCandidateDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { Field } from '../../../../shared/ui/form';
import { SearchableSelect } from '../../../../shared/ui/SearchableSelect';
import { ErrorState } from '../../../../shared/ui/states/ErrorState';
import { LoadingState } from '../../../../shared/ui/states/LoadingState';
import { leaveRefusalText } from '../lib/leave-refusal';
import { candidateHeading, candidateOptions } from '../lib/leave-substitute';

export const SubstitutePicker = ({
  candidates,
  value,
  onChange,
}: {
  candidates: {
    data: LeaveSubstituteCandidateDto[] | undefined;
    isError: boolean;
    error: unknown;
    refetch: () => unknown;
  };
  value: string;
  onChange: (employeeId: string) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { data } = candidates;
  if (data === undefined) {
    return candidates.isError ? (
      <ErrorState
        description={leaveRefusalText(candidates.error, locale)}
        onRetry={() => void candidates.refetch()}
      />
    ) : (
      <LoadingState />
    );
  }
  if (data.length === 0) {
    return (
      <p className="text-sm text-amber-700 dark:text-amber-400">
        {t('leave.substitute.nobodyFree')}
      </p>
    );
  }
  return (
    <Field label={t('leave.request.substitute')}>
      <SearchableSelect
        value={data.some((c) => c.employeeId === value) ? value : ''}
        onChange={onChange}
        options={candidateOptions(data, locale)}
        placeholder={t('leave.request.selectSubstitute')}
        optionHeading={candidateHeading(data, locale)}
      />
    </Field>
  );
};
