// A record's page when its record could not be read (P3.W2): the shared panel, and one sentence more for
// a record not found while the top bar holds one branch. A notice opens its record under that choice, so
// an RFQ or a purchase request of another branch answers as one that does not exist: the reader is told
// where to look, never that it is there. Choosing another branch reloads the page, which reads it again.
// A card of the stock says in its own `words` what was not found (P5.W6b): it asks for two records at once.
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { ErrorState, panelMessage } from '../../../shared/ui/states/ErrorState';
import { mayBeOfAnotherBranch } from '../lib/refusals';

export const RecordErrorState = ({
  error,
  words,
  onRetry,
}: {
  error: unknown;
  /** In place of the shared message of the error. */
  words?: string;
  onRetry: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  const description = mayBeOfAnotherBranch(error)
    ? `${words ?? panelMessage(error, locale)} ${t('administration.refusals.otherBranch')}`
    : words;
  return (
    <ErrorState
      error={error}
      {...(description === undefined ? {} : { description })}
      onRetry={onRetry}
    />
  );
};
