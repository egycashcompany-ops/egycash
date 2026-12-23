// A record's page when its record could not be read (P3.W2): the shared panel, and one sentence more for
// a record not found while the top bar holds one branch. A notice opens its record under that choice, so
// an RFQ or a purchase request of another branch answers as one that does not exist: the reader is told
// where to look, never that it is there. Choosing another branch reloads the page, which reads it again.
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { ErrorState, panelMessage } from '../../../shared/ui/states/ErrorState';
import { mayBeOfAnotherBranch } from '../lib/refusals';

export const RecordErrorState = ({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  return (
    <ErrorState
      error={error}
      {...(mayBeOfAnotherBranch(error)
        ? {
            description: `${panelMessage(error, locale)} ${t('administration.refusals.otherBranch')}`,
          }
        : {})}
      onRetry={onRetry}
    />
  );
};
